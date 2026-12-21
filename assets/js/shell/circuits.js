"use strict"

/**
 * Host de circuitos (Etapa IV-A): nodos de señal por coordenada, tick lógico
 * de 100 ms por hook `frame/after` con acumulador (patrón shell/farms.js),
 * cola de sucios con presupuesto de 1500 evaluaciones/tick (el resto difiere
 * al siguiente; un ciclo realimentado quema su presupuesto y el juego sigue)
 * y orden determinista (y, x, canal/puerto) por rondas de propagación.
 *
 * Descubrimiento de nodos (sin recorrer el mundo por frame):
 *  - persistencia `mcp.world.circuits.<id>` v1 `{nodes:{'x,y':{type,facing,
 *    state}}, inspect}` vía shell/storage.js (debounce 700 ms + flush);
 *  - `map.onSet` encadenado (colocar/romper un bloque crea o borra su nodo);
 *  - un barrido único de `map.cords` al instalar (bloques previos a la
 *    instalación, p. ej. fixtures o un mod recién registrado).
 *
 * Radio activa: solo tickean nodos a ≤64 teselas (Chebyshev) del jugador;
 * fuera quedan suspendidos con su último nivel y reanudan recomputando al
 * entrar (la transición se detecta al cambiar la tesela del jugador).
 * Tope duro: 20000 nodos; al superarlo se avisa una vez y no se crean más.
 *
 * Sensores por `env` (opcional, cableado por el orquestador en game-shell):
 * `{lightAt(x,y), timePhase(), measureAt(x,y), farms, furnaceAt(x,y),
 * furnaces, entities, player, lighting, plateAt?, creatureCount?,
 * cropMatureAt?}`. Todo método ausente ⇒ el sensor lee 0 (defensivo).
 * `measureAt` lo aporta B (game/containers.js); aquí no se importa.
 *
 * Bloques de comandos: nodo virtual por tile `bloque-comandos` — lee la
 * potencia de cualquier lado adyacente y expone 15 por su puerto trasero
 * (detrás de su facing) durante UN tick tras una ejecución con éxito
 * (`noteCommandSuccess`, que la shell del bloque invoca vía onExecuted).
 *
 * Fachada `__game.shell.circuits`:
 * `{host, powerAt, levelAt, powerInto, roseSince, inspect, setInspect, at,
 * list, placeAt, removeAt, rotateAt, interactAt, noteCommandSuccess, step,
 * setAutoTick, stats, warnings, save, dispose, tick}`.
 * `powerAt` = nivel del nodo en la tesela exacta; `powerInto` = entrega
 * direccional desde las vecinas (semántica completa junto a levelAtFn).
 *
 * Cableado para game-shell (orquestador, NO aplicado aquí):
 *   import { installCircuits } from './circuits.js'
 *   const circuits = installCircuits({ map, player, camera, world, worldId, env: {
 *     lightAt: (x, y) => lighting.levelAt(x, y),
 *     timePhase: () => getWorldTime() / 24000,
 *     farms, furnaceAt: (x, y) => furnace.at(x, y),
 *     entities, player,
 *     // measureAt: (x, y) => containerMeasureAt(x, y),   // lo aporta B
 *   } })
 *   // y `circuits` en la facade; commandBlock lee __game.shell.circuits solo.
 */
import {
    api as modApi, getRegistries, setCurrentMod, addHook, removeHook, onChange,
} from '../mods/api.js'
import { idOf } from '../game/blocks.js'
import { keys } from '../inputs.js'
import { blockForId } from './edits.js'
import { readVersioned, writeVersioned, registerSchema } from './storage.js'
import {
    SIGNAL_TICK_MS, SIGNAL_BUDGET_PER_TICK, SIGNAL_MAX_NODES, SIGNAL_ACTIVE_RADIUS,
    FACING_NAMES, facingToNum, rotateOffset, clampLevel, channelsOf, channelAllows,
    registerCoreSignalComponents,
} from '../game/signals.js'

const COMMAND_BLOCK_ID = 'bloque-comandos'
const SAVE_DEBOUNCE_MS = 700
const VOLATILE_STATE_KEYS = new Set([
    'wakeAt', 'nextPollTick', 'queue', 'prevIn', 'prevClk', 'pulseTick', 'pulseUntil', 'startTick',
])
const CABLE_FAMILY = ['cable', 'cable-h', 'cable-v', 'cable-x']

// Nodo virtual del bloque de comandos (no se registra en la API de mods ni
// se persiste en circuits: su estado vive en mcp.world.cmdblocks.*).
const VIRTUAL_DEF = {
    id: 'bloque-comandos-virtual',
    blockId: COMMAND_BLOCK_ID,
    kind: 'actuator',
    orientable: true,
    portsIn: [
        { name: 'in-e', dx: 1, dy: 0 }, { name: 'in-w', dx: -1, dy: 0 },
        { name: 'in-n', dx: 0, dy: 1 }, { name: 'in-s', dx: 0, dy: -1 },
    ],
    portsOut: [{ name: 'out', dx: -1, dy: 0 }],
}

const coordKeyOf = (x, y) => `${Math.floor(x)},${Math.floor(y)}`
const nodeKeyOf = (x, y, channel) => channel ? `${coordKeyOf(x, y)}:${channel}` : coordKeyOf(x, y)

function parseCoordKey(key) {
    const [xs, ys] = String(key).split(',')
    const x = Number(xs)
    const y = Number(ys)
    return Number.isFinite(x) && Number.isFinite(y) ? { x: Math.floor(x), y: Math.floor(y) } : null
}

/** Clona limpiando: sin claves volátiles, sin no-finitos, profundidad ≤3. */
function cleanState(value, depth = 0) {
    if (depth > 3)
        return undefined
    if (Array.isArray(value)) {
        const out = []
        for (const item of value) {
            const clean = cleanState(item, depth + 1)
            if (clean !== undefined)
                out.push(clean)
        }
        return out
    }
    if (value && typeof value === 'object') {
        const out = {}
        for (const [key, item] of Object.entries(value)) {
            if (VOLATILE_STATE_KEYS.has(key) || item === undefined || typeof item === 'function')
                continue
            if (typeof item === 'number' && !Number.isFinite(item))
                continue
            const clean = cleanState(item, depth + 1)
            if (clean !== undefined)
                out[key] = clean
        }
        return out
    }
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : undefined
    if (typeof value === 'string' || typeof value === 'boolean' || value === null)
        return value
    return undefined
}

function registerCoreDefs() {
    const registries = getRegistries()
    const pending = []
    // registerCoreSignalComponents (signals.js) pasa por registerFn; el dueño
    // es 'core' (setCurrentMod lo fija por registro, el invariante del API).
    try {
        for (const defId of Object.keys(registries.signalComponents ?? {})) {
            if (registries.signalComponentOwners?.[defId] === 'core')
                pending.push(defId)
        }
    } catch {}
    setCurrentMod('core')
    registerCoreSignalComponents(def => {
        if (registries.signalComponents?.[def.id])
            return registries.signalComponents[def.id]
        return modApi.registerSignalComponent(def)
    })
}

export function installCircuits(options = {}) {
    const shellAtBoot = (() => { try { return globalThis.__game?.shell ?? null } catch { return null } })()
    if (shellAtBoot?.circuits && typeof shellAtBoot.circuits === 'object')
        return shellAtBoot.circuits

    registerCoreDefs()

    const map = options.map ?? null
    const player = options.player ?? null
    const camera = options.camera ?? null
    const world = options.world ?? null
    const worldId = options.worldId ?? null
    const userEnv = options.env && typeof options.env === 'object' ? options.env : {}
    const commandBlocksOpt = options.commandBlocks ?? options.cmdblocks ?? null

    const warnings = []
    const warn = message => {
        const entry = { message: String(message) }
        warnings.push(entry)
        if (warnings.length > 50)
            warnings.splice(0, warnings.length - 50)
        try { console.warn(`[circuits] ${entry.message}`) } catch {}
    }

    const stub = {
        host: null, tick: 0,
        powerAt: () => 0, levelAt: () => 0, powerInto: () => 0, roseSince: () => false,
        inspect: () => false, setInspect: () => false,
        at: () => null, list: () => [],
        placeAt: () => false, removeAt: () => false, rotateAt: () => false,
        interactAt: () => false, noteCommandSuccess: () => false,
        step: () => 0, setAutoTick: () => false,
        stats: () => ({ tick: 0, nodes: 0, records: 0, pending: 0 }),
        warnings, save: () => false, dispose() {},
    }
    if (!map || typeof map.getXY !== 'function')
        return stub

    // --- env de sensores (resolución perezosa de fachadas) ------------------
    const shellNow = () => { try { return globalThis.__game?.shell ?? null } catch { return null } }
    const resolvePlayer = () => userEnv.player ?? player ?? shellNow()?.player ?? null
    const effectiveEnv = {
        get player() { return resolvePlayer() },
        get entities() { return userEnv.entities ?? options.entities ?? shellNow()?.entities ?? null },
        get farms() { return userEnv.farms ?? options.farms ?? shellNow()?.farms ?? null },
        get furnaces() { return userEnv.furnaces ?? options.furnaces ?? shellNow()?.furnace ?? null },
        get lighting() { return userEnv.lighting ?? options.lighting ?? shellNow()?.lighting ?? null },
        lightAt(x, y) {
            if (typeof userEnv.lightAt === 'function')
                return userEnv.lightAt(x, y)
            const lighting = effectiveEnv.lighting
            return lighting?.levelAt?.(x, y) ?? lighting?.lightAt?.(x, y)
        },
        timePhase() {
            if (typeof userEnv.timePhase === 'function')
                return userEnv.timePhase()
            const t = shellNow()?.time
            const v = t?.value ?? t?.getWorldTime?.() ?? t?.get?.()
            return Number.isFinite(Number(v)) ? Number(v) / 24000 : 0
        },
        furnaceAt(x, y) {
            if (typeof userEnv.furnaceAt === 'function')
                return userEnv.furnaceAt(x, y)
            const furnaces = effectiveEnv.furnaces
            try { return furnaces?.at?.(x, y) ?? furnaces?.get?.(x, y) ?? null } catch { return null }
        },
    }
    for (const key of Object.keys(userEnv)) {
        if (!(key in effectiveEnv))
            effectiveEnv[key] = userEnv[key]
    }

    const blockIdAt = (x, y) => {
        try {
            const block = typeof map.getXY === 'function' ? map.getXY(x, y) : map.get?.({ x, y })
            return idOf(block)
        } catch {
            return null
        }
    }

    // --- Estado interno ------------------------------------------------------
    let tick = 0
    let disposed = false
    let autoTick = options.autoTick !== false
    let inspectOn = false
    let lastTickEvals = 0
    let totalEvals = 0
    let capWarned = false

    const records = new Map()   // "x,y" -> {x,y,type,facing,state,_active,_nodes:[]}
    const virtuals = new Map()  // "x,y" -> {x,y,_active,_nodes:[],cmdNoteTick}
    const nodes = new Map()     // nodeKey -> runtime
    const tileIndex = new Map() // "x,y" -> Set<nodeKey>
    const dependents = new Map() // "x,y" (leído) -> Set<nodeKey que lo lee>
    const pending = new Set()   // nodeKeys sucios entre ticks
    const wakeMap = new Map()   // nodeKey -> tick de despertar
    const pollNodes = new Set() // nodeKeys con pollEvery

    const defById = id => getRegistries()?.signalComponents?.[id] ?? null
    const defForBlock = blockId => {
        if (!blockId)
            return null
        for (const def of Object.values(getRegistries()?.signalComponents ?? {})) {
            if ((def.blockId ?? def.id) === blockId)
                return def
        }
        return null
    }

    function playerTile() {
        const pos = resolvePlayer()?.position ?? resolvePlayer()?.pos ?? null
        if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y)))
            return { x: Math.floor(Number(pos.x)), y: Math.floor(Number(pos.y)) }
        return null
    }

    function isActiveAt(x, y) {
        const p = playerTile()
        if (!p)
            return true
        return Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= SIGNAL_ACTIVE_RADIUS
    }

    // --- Persistencia ---------------------------------------------------------
    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.circuits.${worldId}` : null
    let saveTimer = null

    function initialState(def, persisted) {
        const st = {}
        try { def?.init?.(st) } catch {}
        const clean = persisted && typeof persisted === 'object' ? cleanState(persisted) : null
        if (clean && typeof clean === 'object' && !Array.isArray(clean))
            Object.assign(st, clean)
        for (const volatile of VOLATILE_STATE_KEYS)
            delete st[volatile]
        return st
    }

    function save() {
        if (!persist || disposed)
            return false
        saveTimer = null
        const out = {}
        for (const rec of records.values()) {
            const clean = cleanState(rec.state)
            out[coordKeyOf(rec.x, rec.y)] = {
                type: rec.type,
                facing: rec.facing,
                state: clean && typeof clean === 'object' ? clean : {},
            }
        }
        return writeVersioned(key, 1, { nodes: out, inspect: inspectOn === true, savedAt: Date.now() })
    }

    function scheduleSave() {
        if (!persist || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, SAVE_DEBOUNCE_MS)
    }

    // --- Nodos ------------------------------------------------------------------
    function nodeChannels(def) {
        if (!def)
            return [null]
        if (def.kind === 'wire')
            return channelsOf(def)
        return [null]
    }

    function readTilesOf(node) {
        const tiles = []
        const def = node.def
        if (!def)
            return tiles
        if (def.kind === 'wire' && node.channelDef) {
            for (const [dx, dy] of node.channelDef.dirs)
                tiles.push(coordKeyOf(node.x + dx, node.y + dy))
            return tiles
        }
        const facingNum = facingNumOf(node)
        for (const port of def.portsIn ?? []) {
            const [dx, dy] = rotateOffset(port.dx, port.dy, facingNum)
            tiles.push(coordKeyOf(node.x + dx, node.y + dy))
        }
        return tiles
    }

    function addToIndex(map, key, nodeKey) {
        let set = map.get(key)
        if (!set)
            map.set(key, set = new Set())
        set.add(nodeKey)
    }

    function createRuntime(rec, channelDef, defResolved) {
        const channel = channelDef ? channelDef.name : null
        const nodeKey = nodeKeyOf(rec.x, rec.y, channel)
        const node = {
            key: nodeKey, x: rec.x, y: rec.y, channel, channelDef,
            type: rec.type, virtual: false, rec, virtualObj: null,
            def: defResolved ?? defById(rec.type),
            out: {}, in: {}, level: 0, riseTick: null,
            pollEvery: 0, nextPoll: 0, readTiles: [],
        }
        nodes.set(nodeKey, node)
        addToIndex(tileIndex, coordKeyOf(rec.x, rec.y), nodeKey)
        node.readTiles = readTilesOf(node)
        for (const tile of node.readTiles)
            addToIndex(dependents, tile, nodeKey)
        const pollEvery = node.def?.pollEvery
        if (Number.isFinite(Number(pollEvery)) && Number(pollEvery) >= 2) {
            node.pollEvery = Math.floor(Number(pollEvery))
            const stagger = ((Math.abs(rec.x) * 31 + Math.abs(rec.y) * 17) % node.pollEvery) + 1
            node.nextPoll = tick + stagger
            pollNodes.add(nodeKey)
        }
        pending.add(nodeKey)
        return node
    }

    function createVirtualRuntime(vobj) {
        const nodeKey = nodeKeyOf(vobj.x, vobj.y, null)
        const node = {
            key: nodeKey, x: vobj.x, y: vobj.y, channel: null, channelDef: null,
            type: VIRTUAL_DEF.id, virtual: true, rec: null, virtualObj: vobj,
            def: VIRTUAL_DEF,
            out: {}, in: {}, level: 0, riseTick: null,
            pollEvery: 0, nextPoll: 0, readTiles: [],
        }
        nodes.set(nodeKey, node)
        addToIndex(tileIndex, coordKeyOf(vobj.x, vobj.y), nodeKey)
        node.readTiles = readTilesOf(node)
        for (const tile of node.readTiles)
            addToIndex(dependents, tile, nodeKey)
        pending.add(nodeKey)
        return node
    }

    function removeRuntime(nodeKey) {
        const node = nodes.get(nodeKey)
        if (!node)
            return
        for (const tile of node.readTiles)
            dependents.get(tile)?.delete(nodeKey)
        tileIndex.get(coordKeyOf(node.x, node.y))?.delete(nodeKey)
        nodes.delete(nodeKey)
        pending.delete(nodeKey)
        wakeMap.delete(nodeKey)
        pollNodes.delete(nodeKey)
    }

    function recreateRuntimes(rec) {
        for (const nodeKey of [...(rec._nodes ?? [])])
            removeRuntime(nodeKey)
        rec._nodes = []
        const def = defById(rec.type)
        for (const channelDef of nodeChannels(def)) {
            const node = createRuntime(rec, channelDef, def)
            rec._nodes.push(node.key)
        }
    }

    function removeRecordAt(x, y) {
        const rec = records.get(coordKeyOf(x, y))
        if (!rec)
            return false
        const readers = [...(dependents.get(coordKeyOf(x, y)) ?? [])]
        for (const nodeKey of [...rec._nodes])
            removeRuntime(nodeKey)
        records.delete(coordKeyOf(x, y))
        for (const reader of readers)
            pending.add(reader)
        return true
    }

    function removeVirtualAt(x, y) {
        const vobj = virtuals.get(coordKeyOf(x, y))
        if (!vobj)
            return false
        const readers = [...(dependents.get(coordKeyOf(x, y)) ?? [])]
        for (const nodeKey of [...vobj._nodes])
            removeRuntime(nodeKey)
        virtuals.delete(coordKeyOf(x, y))
        for (const reader of readers)
            pending.add(reader)
        return true
    }

    function ensureVirtual(x, y) {
        const key = coordKeyOf(x, y)
        let vobj = virtuals.get(key)
        if (!vobj) {
            vobj = { x, y, _active: isActiveAt(x, y), _nodes: [], cmdNoteTick: null }
            virtuals.set(key, vobj)
            vobj._nodes = [createVirtualRuntime(vobj).key]
        }
        return vobj
    }

    function projectedNodes(type) {
        const def = defById(type)
        return nodes.size + nodeChannels(def).length
    }

    function checkCap() {
        if (nodes.size >= SIGNAL_MAX_NODES) {
            if (!capWarned) {
                capWarned = true
                warn(`tope de ${SIGNAL_MAX_NODES} nodos alcanzado: no se crean más (aviso sin throw)`)
            }
            return false
        }
        return true
    }

    function upsertRecord(x, y, type, facing, statePatch, { fresh = false } = {}) {
        const key = coordKeyOf(x, y)
        const facingName = FACING_NAMES[facingToNum(facing, 0)]
        let rec = records.get(key)
        if (rec && rec.type !== type) {
            removeRecordAt(x, y)
            rec = null
        }
        if (!rec) {
            if (!checkCap() || projectedNodes(type) > SIGNAL_MAX_NODES) {
                checkCap()
                return null
            }
            const def = defById(type)
            rec = {
                x, y, type, facing: facingName,
                state: initialState(def, statePatch),
                _active: isActiveAt(x, y), _nodes: [],
            }
            records.set(key, rec)
            recreateRuntimes(rec)
            return rec
        }
        const facingChanged = rec.facing !== facingName
        rec.facing = facingName
        if (fresh) {
            rec.state = initialState(defById(type), statePatch)
        } else if (statePatch && typeof statePatch === 'object') {
            const clean = cleanState(statePatch)
            if (clean && typeof clean === 'object')
                Object.assign(rec.state, clean)
        }
        if (facingChanged)
            recreateRuntimes(rec)
        else
            for (const nodeKey of rec._nodes)
                pending.add(nodeKey)
        return rec
    }

    const nodesAt = (x, y) => {
        const set = tileIndex.get(coordKeyOf(x, y))
        if (!set)
            return []
        const out = []
        for (const nodeKey of set) {
            const node = nodes.get(nodeKey)
            if (node)
                out.push(node)
        }
        return out
    }

    function facingNumOf(node) {
        if (node.virtual) {
            let facing = 'east'
            try {
                const facade = commandBlocksOpt ?? shellNow()?.commandBlock ?? null
                facing = facade?.get?.(node.x, node.y)?.facing ?? facing
            } catch {}
            return facingToNum(facing, 0)
        }
        return facingToNum(node.rec?.facing, 0)
    }

    function virtualFacingNum(vobj) {
        let facing = 'east'
        try {
            const facade = commandBlocksOpt ?? shellNow()?.commandBlock ?? null
            facing = facade?.get?.(vobj.x, vobj.y)?.facing ?? facing
        } catch {}
        return facingToNum(facing, 0)
    }

    function makeCtx(x, y, facingNum) {
        return {
            x, y,
            facing: FACING_NAMES[facingNum] ?? 'east',
            facingNum,
            env: effectiveEnv,
            tick,
            services: {
                blockIdAt,
                powerAt: (px, py) => powerAtFn(px, py),
                registries: getRegistries(),
            },
        }
    }

    /** ¿Desde `from` hay un puerto que conduzca a la tesela (toX,toY)? Devuelve el puerto o null; los wires devuelven 'wire'. */
    function drivesTo(from, toX, toY) {
        const dx = toX - from.x
        const dy = toY - from.y
        if (from.def?.kind === 'wire' && from.channelDef)
            return channelAllows(from.channelDef, dx, dy) ? 'wire' : null
        const def = from.virtual ? VIRTUAL_DEF : from.def
        if (!def)
            return null
        const facingNum = from.virtual ? virtualFacingNum(from.virtualObj) : facingToNum(from.rec?.facing, 0)
        for (const port of def.portsOut ?? []) {
            const [ox, oy] = rotateOffset(port.dx, port.dy, facingNum)
            if (ox === dx && oy === dy)
                return port.name
        }
        return null
    }

    function computeInputs(node) {
        const def = node.virtual ? VIRTUAL_DEF : node.def
        const result = {}
        if (!def)
            return result
        const facingNum = node.virtual ? virtualFacingNum(node.virtualObj) : facingToNum(node.rec?.facing, 0)
        for (const port of def.portsIn ?? []) {
            const [dx, dy] = rotateOffset(port.dx, port.dy, facingNum)
            const tx = node.x + dx
            const ty = node.y + dy
            let level = 0
            for (const candidate of nodesAt(tx, ty)) {
                if (candidate.key === node.key)
                    continue
                const drives = drivesTo(candidate, node.x, node.y)
                if (!drives)
                    continue
                if (drives === 'wire')
                    level = Math.max(level, candidate.level)
                else
                    level = Math.max(level, candidate.out?.[drives] ?? 0)
            }
            result[port.name] = clampLevel(level)
        }
        return result
    }

    function computeWire(node) {
        let level = 0
        for (const [dx, dy] of node.channelDef?.dirs ?? []) {
            const tx = node.x + dx
            const ty = node.y + dy
            for (const candidate of nodesAt(tx, ty)) {
                if (candidate.key === node.key)
                    continue
                const drives = drivesTo(candidate, node.x, node.y)
                if (!drives)
                    continue
                if (drives === 'wire')
                    level = Math.max(level, candidate.level - 1)
                else
                    level = Math.max(level, candidate.out?.[drives] ?? 0)
            }
        }
        return clampLevel(level)
    }

    function markDownstream(node) {
        const readers = dependents.get(coordKeyOf(node.x, node.y))
        if (!readers)
            return
        for (const reader of readers) {
            if (reader !== node.key)
                pending.add(reader)
        }
    }

    function normalizeOut(node, def, result) {
        const out = {}
        const ports = def?.portsOut ?? []
        if (typeof result === 'number') {
            const name = ports[0]?.name ?? 'out'
            out[name] = clampLevel(result)
            return out
        }
        if (result && typeof result === 'object') {
            for (const port of ports) {
                const raw = result[port.name] ?? (ports.length === 1 ? result.out : undefined)
                out[port.name] = clampLevel(raw ?? 0)
            }
            return out
        }
        for (const port of ports)
            out[port.name] = 0
        return out
    }

    function scheduleWake(node) {
        const at = Number(node.rec?.state?.wakeAt ?? node._wakeAt)
        if (Number.isFinite(at) && at > tick)
            wakeMap.set(node.key, Math.floor(at))
        else if (wakeMap.get(node.key) === at)
            wakeMap.delete(node.key)
    }

    const evalWarned = new Set()

    function evalNode(node) {
        if (!isActiveAt(node.x, node.y))
            return false
        if (!node.virtual) {
            // Def ausente (mod desactivado): el nodo no evalúa y vale nivel 0,
            // pero su registro/estado se conservan hasta reactivar.
            const current = defById(node.type)
            if (!current) {
                const changed = node.level !== 0 || Object.values(node.out).some(v => v !== 0)
                node.def = null
                node.level = 0
                node.out = {}
                node.in = {}
                if (changed)
                    markDownstream(node)
                return changed
            }
            node.def = current
        }
        if (node.def?.kind === 'wire' && !node.virtual) {
            const prevLevel = node.level
            const next = computeWire(node)
            const changed = next !== node.level
            node.level = next
            if (prevLevel === 0 && next > 0)
                node.riseTick = tick
            node.in = {}
            if (changed)
                markDownstream(node)
            return changed
        }
        const def = node.virtual ? VIRTUAL_DEF : (defById(node.type) ?? null)
        node.def = def
        const inVals = computeInputs(node)
        node.in = inVals
        let result = null
        if (!def) {
            result = null
        } else if (node.virtual) {
            const vobj = node.virtualObj
            const note = vobj.cmdNoteTick
            const active = note !== null && note !== undefined &&
                tick > note && tick <= note + 1
            if (note !== null && note !== undefined && tick > note + 1)
                vobj.cmdNoteTick = null
            // Sin un despertar, el 15 quedaría pegado hasta la próxima suciedad.
            node._wakeAt = active ? note + 2 : null
            result = { out: active ? 15 : 0 }
        } else if (typeof def.eval === 'function') {
            const facingNum = facingToNum(node.rec?.facing, 0)
            try {
                result = def.eval(node.rec.state, inVals, makeCtx(node.x, node.y, facingNum))
            } catch (error) {
                const tag = `${node.key}:${error?.message ?? error}`
                if (!evalWarned.has(tag)) {
                    evalWarned.add(tag)
                    warn(`eval en ${node.type} (${node.x}, ${node.y}): ${error?.message ?? error}`)
                }
                result = null
            }
        }
        const nextOut = normalizeOut(node, def, result)
        let changed = false
        const keys = new Set([...Object.keys(node.out), ...Object.keys(nextOut)])
        for (const port of keys) {
            if ((node.out[port] ?? 0) !== (nextOut[port] ?? 0)) {
                changed = true
                break
            }
        }
        node.out = nextOut
        const prevLevel = node.level
        if (def && (def.portsOut?.length ?? 0) > 0)
            node.level = clampLevel(Math.max(0, ...Object.values(nextOut)))
        else
            node.level = clampLevel(node.rec?.state?.level ?? Math.max(0, ...Object.values(inVals)))
        if (prevLevel === 0 && node.level > 0)
            node.riseTick = tick
        scheduleWake(node)
        if (changed)
            markDownstream(node)
        return changed
    }

    // --- Tick lógico -------------------------------------------------------------
    let lastPlayerTileKey = null

    function scanRadiusTransitions() {
        const p = playerTile()
        const key = p ? coordKeyOf(p.x, p.y) : ''
        if (key === lastPlayerTileKey)
            return
        lastPlayerTileKey = key
        for (const rec of records.values()) {
            const active = isActiveAt(rec.x, rec.y)
            if (active && !rec._active)
                for (const nodeKey of rec._nodes)
                    pending.add(nodeKey)
            rec._active = active
        }
        for (const vobj of virtuals.values()) {
            const active = isActiveAt(vobj.x, vobj.y)
            if (active && !vobj._active)
                for (const nodeKey of vobj._nodes)
                    pending.add(nodeKey)
            vobj._active = active
        }
    }

    function step() {
        if (disposed)
            return tick
        tick++
        for (const [nodeKey, at] of [...wakeMap]) {
            if (at <= tick) {
                wakeMap.delete(nodeKey)
                if (nodes.has(nodeKey))
                    pending.add(nodeKey)
            }
        }
        for (const nodeKey of [...pollNodes]) {
            const node = nodes.get(nodeKey)
            if (!node)
                continue
            if (tick >= node.nextPoll) {
                pending.add(nodeKey)
                node.nextPoll = tick + node.pollEvery
            }
        }
        scanRadiusTransitions()

        let budget = SIGNAL_BUDGET_PER_TICK
        let evals = 0
        let anyChanged = false
        while (budget > 0 && pending.size) {
            const round = [...pending].sort((a, b) => {
                const na = nodes.get(a)
                const nb = nodes.get(b)
                const ax = na?.x ?? 0, ay = na?.y ?? 0, bx = nb?.x ?? 0, by = nb?.y ?? 0
                if (ay !== by) return ay - by
                if (ax !== bx) return ax - bx
                return String(a).localeCompare(String(b))
            })
            pending.clear()
            for (const nodeKey of round) {
                if (budget <= 0) {
                    pending.add(nodeKey)
                    continue
                }
                budget--
                evals++
                const node = nodes.get(nodeKey)
                if (!node)
                    continue
                let changed = false
                try {
                    changed = evalNode(node)
                } catch (error) {
                    warn(`eval en (${node.x}, ${node.y}): ${error?.message ?? error}`)
                }
                if (changed)
                    anyChanged = true
            }
        }
        lastTickEvals = evals
        totalEvals += evals
        if (anyChanged)
            scheduleSave()
        return tick
    }

    // --- Consultas / fachada ------------------------------------------------------
    function powerAtFn(x, y) {
        const list = nodesAt(Math.floor(Number(x)), Math.floor(Number(y)))
        let level = 0
        for (const node of list)
            level = Math.max(level, node.level ?? 0)
        return clampLevel(level)
    }

    /**
     * Semántica de lecturas:
     *  - powerAt(x,y): nivel del nodo EN esa tesela (0 si no hay nodo).
     *  - levelAt(x,y): igual que powerAt. Con port/canal concreto: nivel de
     *    ESE puerto de salida (componente) o de ESE canal (cable: 'all',
     *    'h', 'v'); un cable-x devuelve el nivel de su canal pedido (0 si el
     *    canal no coincide con ningún nodo de la tesela).
     *  - powerInto(x,y): potencia que las teselas VECINAS entregan HACIA
     *    (x,y) respetando dirección: un componente vecino solo entrega si
     *    tiene un portOut orientado hacia (x,y) según su facing; un cable
     *    vecino entrega su nivel si su canal permite la dirección hacia
     *    (x,y) (cable-x: canal h para E/O, canal v para N/S). Los drivers
     *    simétricos (fuente, palanca, sensores…) entregan a los 4 lados. 0
     *    sin nodos vecinos que conduzcan hacia (x,y).
     *  - roseSince(x,y,tick): true si algún nodo de (x,y) registró un
     *    flanco ascendente (nivel 0→>0, en `riseTick`) con tick posterior
     *    al dado. Permite detectar pulsos de 1 tick entre muestreos.
     */
    function levelAtFn(x, y, port) {
        const list = nodesAt(Math.floor(Number(x)), Math.floor(Number(y)))
        if (port !== undefined) {
            for (const node of list) {
                if (node.channel !== null && node.channel !== undefined) {
                    if (node.channel === port)
                        return clampLevel(node.level)
                    continue
                }
                if (node.out && port in node.out)
                    return clampLevel(node.out[port])
            }
            return 0
        }
        return powerAtFn(x, y)
    }

    function powerIntoFn(x, y) {
        const tx = Math.floor(Number(x))
        const ty = Math.floor(Number(y))
        if (!Number.isFinite(tx) || !Number.isFinite(ty))
            return 0
        let best = 0
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            for (const node of nodesAt(tx + dx, ty + dy)) {
                const drives = drivesTo(node, tx, ty)
                if (!drives)
                    continue
                best = Math.max(best, drives === 'wire' ? (node.level ?? 0) : (node.out?.[drives] ?? 0))
            }
        }
        return clampLevel(best)
    }

    function roseSinceFn(x, y, sinceTick) {
        const since = Number(sinceTick)
        // Entrada inválida (NaN, undefined, negativa…) NO es «desde el origen»:
        // devolver false evita flancos fantasma sobre históricos lejanos.
        if (!Number.isFinite(since) || since < 0)
            return false
        const from = Math.floor(since)
        for (const node of nodesAt(Math.floor(Number(x)), Math.floor(Number(y)))) {
            if (node.riseTick !== null && node.riseTick !== undefined && node.riseTick > from)
                return true
        }
        return false
    }

    function atFn(x, y) {
        const key = coordKeyOf(x, y)
        const rec = records.get(key)
        if (rec) {
            const outs = {}
            const ins = {}
            for (const nodeKey of rec._nodes) {
                const node = nodes.get(nodeKey)
                if (!node)
                    continue
                Object.assign(outs, node.out)
                Object.assign(ins, node.in)
            }
            return {
                x: rec.x, y: rec.y, type: rec.type, facing: rec.facing,
                state: cleanState(rec.state) ?? {},
                in: ins, out: outs, level: powerAtFn(rec.x, rec.y),
            }
        }
        const vobj = virtuals.get(key)
        if (vobj) {
            const node = vobj._nodes.map(k => nodes.get(k)).find(Boolean)
            return {
                x: vobj.x, y: vobj.y, type: COMMAND_BLOCK_ID,
                facing: FACING_NAMES[virtualFacingNum(vobj)],
                state: {}, in: node?.in ?? {}, out: node?.out ?? {},
                level: powerAtFn(vobj.x, vobj.y), virtual: true,
            }
        }
        return null
    }

    function listFn() {
        const out = []
        const seen = new Set()
        for (const rec of records.values()) {
            out.push(atFn(rec.x, rec.y))
            seen.add(coordKeyOf(rec.x, rec.y))
        }
        for (const vobj of virtuals.values()) {
            if (!seen.has(coordKeyOf(vobj.x, vobj.y)))
                out.push(atFn(vobj.x, vobj.y))
        }
        return out.filter(Boolean).sort((a, b) => a.y - b.y || a.x - b.x)
    }

    function dirtyRecordNodes(rec) {
        for (const nodeKey of rec?._nodes ?? [])
            pending.add(nodeKey)
    }

    function placeAt(xInput, yInput, typeInput, facingInput, statePatch) {
        let x = xInput, y = yInput, type = typeInput, facing = facingInput
        if (x && typeof x === 'object') {
            const spec = x
            x = spec.x; y = spec.y; type = spec.type ?? spec.id
            facing = spec.facing
            statePatch = spec.state ?? statePatch
        }
        x = Math.floor(Number(x)); y = Math.floor(Number(y))
        if (!Number.isFinite(x) || !Number.isFinite(y) || typeof type !== 'string')
            return false
        const def = defById(type) ?? defForBlock(type)
        if (!def) {
            warn(`placeAt: componente no registrado «${type}» en (${x}, ${y})`)
            return false
        }
        const existing = records.get(coordKeyOf(x, y))
        const rec = upsertRecord(x, y, def.id, facing ?? existing?.facing ?? 'east', statePatch)
        if (!rec)
            return false
        dirtyRecordNodes(rec)
        try {
            const block = blockForId(def.blockId ?? def.id)
            if (block && typeof map.set_map === 'function')
                map.set_map({ x, y }, block, 'mod')
        } catch {}
        scheduleSave()
        return atFn(x, y)
    }

    function removeAt(xInput, yInput, options = {}) {
        const { x, y } = xInput && typeof xInput === 'object'
            ? { x: Math.floor(xInput.x), y: Math.floor(xInput.y) }
            : { x: Math.floor(Number(xInput)), y: Math.floor(Number(yInput)) }
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return false
        const existed = removeRecordAt(x, y) || removeVirtualAt(x, y)
        if (options.setTile !== false) {
            try {
                const id = blockIdAt(x, y)
                if (id && (defForBlock(id) || id === COMMAND_BLOCK_ID)) {
                    const air = blockForId('air')
                    if (air && typeof map.set_map === 'function')
                        map.set_map({ x, y }, air, 'mod')
                }
            } catch {}
        }
        if (existed)
            scheduleSave()
        return existed
    }

    function rotateAt(xInput, yInput) {
        const { x, y } = xInput && typeof xInput === 'object'
            ? { x: Math.floor(xInput.x), y: Math.floor(xInput.y) }
            : { x: Math.floor(Number(xInput)), y: Math.floor(Number(yInput)) }
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return false
        const rec = records.get(coordKeyOf(x, y))
        if (rec) {
            if (rec.def?.kind === 'wire' || defById(rec.type)?.kind === 'wire') {
                const idx = CABLE_FAMILY.indexOf(rec.type)
                if (idx >= 0) {
                    const nextType = CABLE_FAMILY[(idx + 1) % CABLE_FAMILY.length]
                    const placed = placeAt(x, y, nextType, rec.facing, cleanState(rec.state))
                    return placed || false
                }
            }
            const nextFacing = FACING_NAMES[(facingToNum(rec.facing, 0) + 1) % 4]
            const placed = placeAt(x, y, rec.type, nextFacing)
            return placed || false
        }
        const vobj = virtuals.get(coordKeyOf(x, y))
        if (vobj) {
            try {
                const facade = commandBlocksOpt ?? shellNow()?.commandBlock ?? null
                const state = facade?.get?.(x, y)
                if (state && typeof facade.configure === 'function') {
                    const next = FACING_NAMES[(facingToNum(state.facing, 0) + 1) % 4]
                    facade.configure(x, y, { facing: next })
                    for (const nodeKey of vobj._nodes)
                        pending.add(nodeKey)
                    return atFn(x, y)
                }
            } catch {}
            return false
        }
        return false
    }

    function interactAt(xInput, yInput) {
        const { x, y } = xInput && typeof xInput === 'object'
            ? { x: Math.floor(xInput.x), y: Math.floor(xInput.y) }
            : { x: Math.floor(Number(xInput)), y: Math.floor(Number(yInput)) }
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return false
        const rec = records.get(coordKeyOf(x, y))
        if (!rec)
            return false
        const def = defById(rec.type)
        if (!def)
            return false
        let acted = false
        const ctx = makeCtx(x, y, facingToNum(rec.facing, 0))
        if (typeof def.onInteract === 'function') {
            try {
                acted = def.onInteract(rec.state, ctx) === true
            } catch (error) {
                warn(`interact en ${rec.type} (${x}, ${y}): ${error?.message ?? error}`)
                return false
            }
        } else if (def.orientable) {
            rec.facing = FACING_NAMES[(facingToNum(rec.facing, 0) + 1) % 4]
            recreateRuntimes(rec)
            acted = true
        }
        if (!acted)
            return false
        dirtyRecordNodes(rec)
        scheduleSave()
        return true
    }

    function noteCommandSuccess(xInput, yInput) {
        const x = Math.floor(Number(xInput?.x ?? xInput))
        const y = Math.floor(Number(xInput?.y ?? yInput))
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return false
        let vobj = virtuals.get(coordKeyOf(x, y))
        if (!vobj && blockIdAt(x, y) === COMMAND_BLOCK_ID)
            vobj = ensureVirtual(x, y)
        if (!vobj)
            return false
        vobj.cmdNoteTick = tick
        for (const nodeKey of vobj._nodes)
            pending.add(nodeKey)
        return true
    }

    function setInspect(value) {
        inspectOn = value === true
        scheduleSave()
        return inspectOn
    }

    function inspectFn(value) {
        if (typeof value === 'boolean')
            return setInspect(value)
        return inspectOn
    }

    function statsFn() {
        return {
            tick,
            nodes: nodes.size,
            records: records.size,
            virtuals: virtuals.size,
            pending: pending.size,
            deferred: pending.size,
            lastTickEvals,
            totalEvals,
            budgetPerTick: SIGNAL_BUDGET_PER_TICK,
            maxNodes: SIGNAL_MAX_NODES,
            activeRadius: SIGNAL_ACTIVE_RADIUS,
            inspect: inspectOn,
            warnings: warnings.length,
        }
    }

    // --- Carga inicial ------------------------------------------------------------
    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' ? data : { nodes: {} },
            },
            validate: value => value && typeof value === 'object' ? null
                : new Error('estado de circuitos inválido'),
        })
        const read = readVersioned(key)
        if (read.status === 'ok' || read.status === 'migrated') {
            inspectOn = read.value?.inspect === true
            const saved = read.value?.nodes
            if (saved && typeof saved === 'object') {
                for (const [coord, record] of Object.entries(saved)) {
                    const at = parseCoordKey(coord)
                    if (!at || !record || typeof record !== 'object' || typeof record.type !== 'string')
                        continue
                    const def = defById(record.type) ?? defForBlock(record.type)
                    const tileId = blockIdAt(at.x, at.y)
                    const tileDef = defForBlock(tileId)
                    if (!tileDef) {
                        // Sin def (mod off): conservar el registro ignorado si
                        // la tesela sigue siendo ese bloque (freezeUnknown).
                        if (!def && tileId !== record.type)
                            continue
                        if (!def && !tileId)
                            continue
                    }
                    // La tesela manda sobre el registro: si cambió el bloque,
                    // se adopta el tipo actual con el facing guardado. Sin
                    // tileDef se conserva el tipo guardado (mod off).
                    const type = tileDef?.id ?? record.type
                    const sameType = !tileDef || type === def?.id
                    upsertRecord(at.x, at.y, type, record.facing,
                        sameType ? record.state : undefined, { fresh: true })
                }
            }
        } else if (read.status === 'corrupt' || read.status === 'future') {
            warn(`carga en ${key}: estado ${read.status}; se empieza vacío sin tocar lo guardado`)
        }
    }

    function scanCords() {
        const cords = map.cords
        if (!cords)
            return
        const entries = cords instanceof Map ? cords.entries() : Object.entries(cords)
        for (const [coord, block] of entries) {
            const at = parseCoordKey(coord) ??
                (block && Number.isFinite(Number(block.x)) ? { x: Math.floor(Number(block.x)), y: Math.floor(Number(block.y)) } : null)
            if (!at)
                continue
            const id = idOf(block)
            if (id === COMMAND_BLOCK_ID) {
                if (!virtuals.has(coordKeyOf(at.x, at.y)))
                    ensureVirtual(at.x, at.y)
                continue
            }
            const def = defForBlock(id)
            if (!def)
                continue
            if (!records.has(coordKeyOf(at.x, at.y)))
                upsertRecord(at.x, at.y, def.id, 'east', undefined)
        }
    }
    try { scanCords() } catch {}

    // --- onSet encadenado ------------------------------------------------------------
    const prevOnSet = typeof map.onSet === 'function' ? map.onSet : null

    function dirtyNeighbourSensors(x, y) {
        for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
            for (const node of nodesAt(x + dx, y + dy)) {
                if (node.def?.kind === 'sensor' || node.pollEvery > 0)
                    pending.add(node.key)
            }
        }
    }

    function handleSet(cord, block, origin) {
        if (disposed)
            return
        const x = Math.floor(Number(cord?.x))
        const y = Math.floor(Number(cord?.y))
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return
        const id = idOf(block)
        const def = defForBlock(id)
        const isCmd = id === COMMAND_BLOCK_ID
        const key = coordKeyOf(x, y)
        const hasRec = records.has(key)
        const hasVirtual = virtuals.has(key)
        const generated = origin === 'generate' || origin === 'hydrate'
        if (!def && !isCmd) {
            if (hasRec) {
                removeRecordAt(x, y)
                scheduleSave()
            } else if (hasVirtual) {
                removeVirtualAt(x, y)
            } else if (!generated) {
                const readers = dependents.get(key)
                if (readers)
                    for (const reader of readers)
                        pending.add(reader)
                dirtyNeighbourSensors(x, y)
            }
            return
        }
        if (generated && !hasRec && !hasVirtual && !def) {
            // (def ya filtrado arriba: un circuito generado sí se registra)
        }
        if (isCmd) {
            if (hasRec) {
                removeRecordAt(x, y)
                scheduleSave()
            }
            const vobj = ensureVirtual(x, y)
            for (const nodeKey of vobj._nodes)
                pending.add(nodeKey)
            const readers = dependents.get(key)
            if (readers)
                for (const reader of readers)
                    pending.add(reader)
            return
        }
        if (hasVirtual)
            removeVirtualAt(x, y)
        const existing = records.get(key)
        if (existing && existing.type === def.id) {
            dirtyRecordNodes(existing)
        } else {
            const rec = upsertRecord(x, y, def.id, existing?.facing ?? 'east', undefined, { fresh: true })
            dirtyRecordNodes(rec)
        }
        const readers = dependents.get(key)
        if (readers)
            for (const reader of readers)
                pending.add(reader)
        dirtyNeighbourSensors(x, y)
        scheduleSave()
    }

    const circuitsOnSet = (cord, block, origin) => {
        try { handleSet(cord, block, origin) } catch {}
        if (prevOnSet)
            return prevOnSet(cord, block, origin)
        return undefined
    }
    map.onSet = circuitsOnSet

    // --- Registro de mods en caliente -------------------------------------------------
    let lastSignalCount = Object.keys(getRegistries()?.signalComponents ?? {}).length
    const unlinkRegistry = onChange((_registry, event = {}) => {
        if (disposed)
            return
        const count = Object.keys(getRegistries()?.signalComponents ?? {}).length
        if (event?.type === 'mod-disabled' && Array.isArray(event.signalComponents)) {
            for (const type of event.signalComponents) {
                for (const rec of records.values()) {
                    if (rec.type === type)
                        dirtyRecordNodes(rec)
                }
            }
        }
        if (count !== lastSignalCount) {
            lastSignalCount = count
            // Una def pudo aparecer/desaparecer: recrear runtimes (puertos y
            // dependencias de los que despertaban sin def) y barrer cords.
            for (const rec of records.values())
                recreateRuntimes(rec)
            try { scanCords() } catch {}
        }
    })

    // --- Hook de frame: tick lógico + interact por clic derecho -------------------------
    let accumulated = 0
    let rightWasDown = false
    const hook = ctx => {
        if (ctx.phase !== 'after' || disposed)
            return
        if (autoTick) {
            const dt = Math.max(0, Number(ctx.dt) || 0)
            if (dt > 0) {
                accumulated += dt
                if (accumulated >= SIGNAL_TICK_MS / 1000) {
                    accumulated = 0
                    step()
                }
            }
        }
        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            if (selected) {
                const sx = Math.floor(Number(selected.x))
                const sy = Math.floor(Number(selected.y))
                if (Number.isFinite(sx) && Number.isFinite(sy) && records.has(coordKeyOf(sx, sy)))
                    interactAt(sx, sy)
            }
        }
        rightWasDown = down
    }
    addHook('frame', hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    try {
        document.addEventListener('visibilitychange', onVisibility)
        globalThis.addEventListener?.('pagehide', onPageHide)
    } catch {}

    const host = {
        step,
        placeAt,
        removeAt,
        rotateAt,
        interactAt,
        powerAt: powerAtFn,
        levelAt: levelAtFn,
        powerInto: powerIntoFn,
        roseSince: roseSinceFn,
        at: atFn,
        list: listFn,
    }

    const facade = {
        host,
        get tick() { return tick },
        powerAt: powerAtFn,
        levelAt: levelAtFn,
        powerInto: powerIntoFn,
        roseSince: roseSinceFn,
        inspect: inspectFn,
        setInspect,
        at: atFn,
        list: listFn,
        placeAt,
        removeAt,
        rotateAt,
        interactAt,
        noteCommandSuccess,
        step,
        tickNow: step,
        setAutoTick(value) {
            autoTick = value !== false
            return autoTick
        },
        stats: statsFn,
        warnings,
        save,
        dispose() {
            if (disposed)
                return
            disposed = true
            if (saveTimer != null) {
                clearTimeout(saveTimer)
                saveTimer = null
            }
            save()
            removeHook('frame', hook)
            try { unlinkRegistry?.() } catch {}
            try {
                document.removeEventListener('visibilitychange', onVisibility)
                globalThis.removeEventListener?.('pagehide', onPageHide)
            } catch {}
            try {
                if (map.onSet === circuitsOnSet)
                    map.onSet = prevOnSet
            } catch {}
            try {
                const shell = globalThis.__game?.shell
                if (shell && shell.circuits === facade)
                    delete shell.circuits
            } catch {}
        },
    }
    host.facade = facade

    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.circuits)
            shell.circuits = facade
    } catch {}

    return facade
}

export default installCircuits
