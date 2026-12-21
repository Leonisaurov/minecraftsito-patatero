"use strict"

/**
 * Mecanismos físicos (Etapa IV-C): puerta, pistón normal/adhesivo, plataforma
 * móvil y llave de rotación. Host por hook `frame/after` (patrón horno) con
 * acumulador lógico propio de 100 ms; persiste por mundo en
 * `mcp.world.mech.<id>` (v1, debounce 700 ms + flush; `debug`/`demo-*`
 * efímeros nunca persisten).
 *
 * Contratos consumidos defensivamente (A/B en paralelo, cableado del
 * orquestador): señal vía `__game.shell.circuits.powerAt(x,y)` (si no
 * existe, nivel 0 salvo override local `setPower`); movilidad vía
 * `movableFor(id)` de game/blocks.js importado dinámicamente si B lo
 * publica, si no tabla propia + `getRegistries().blockMobility`; rotación
 * de tolva/conducto/cmdblock/máquinas vía facades `auto.rotateAt`,
 * `commandBlock.rotateAt/configure`, `machines.rotateAt` si existen.
 *
 * Semántica (COORDINATION Etapa IV): facing 0=este,1=sur,2=oeste,3=norte.
 * Puerta: abierta si manualOpen || potencia>0; cerrar con jugador/entidad
 * solapando la tesela no cierra. Pistón: empuja ≤4 movibles; cualquier
 * inmóvil (metadata o estado por coordenada) ⇒ no mueve nada; entidades
 * apoyadas viajan y entidad bloqueada en destino ⇒ no empuja. Plataforma:
 * solo el eje de su facing, ±3 desde el origen, 1 tesela/0.45 s, con
 * potencia avanza hasta +3 y sin potencia regresa al origen; si el
 * destino aplastaría, no se mueve.
 */
import { addHook, removeHook, getRegistries } from "../mods/api.js"
import { keys } from "../inputs.js"
import { BLOCKS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { Cord } from "../ui/measures/cord.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"
import { ComponentView } from "../ui/ComponentView.js"

export const DIRS = [[1, 0], [0, -1], [-1, 0], [0, 1]]
export const FACING_NAMES = ['east', 'south', 'west', 'north']
export const CABLE_CYCLE = ['cable', 'cable-h', 'cable-v', 'cable-x']
export const DOOR_IDS = ['puerta', 'puerta-abierta']
// Bloques con menú propio que la llave rota en vez de abrir (IV-C/4).
export const MENU_IDS = new Set(['horno', 'cofre', 'trabajo', 'bloque-comandos'])
export const PISTON_IDS = ['piston', 'piston-adhesivo']
export const CONFIG_IDS = new Set([
    'repetidor', 'temporizador',
    'sensor-jugador', 'sensor-criatura', 'sensor-luz', 'sensor-hora',
    'sensor-cultivo', 'sensor-inventario', 'sensor-horno',
])
export const ORIENTABLE_IDS = new Set([
    ...PISTON_IDS, 'plataforma', 'tolva', 'conducto', 'clasificador',
    'fabrica', 'segadora', 'bloque-comandos', ...DOOR_IDS,
    ...CONFIG_IDS,
])
const TITLES = {
    repetidor: 'Repetidor', temporizador: 'Temporizador',
    'sensor-jugador': 'Sensor de jugador', 'sensor-criatura': 'Sensor de criaturas',
    'sensor-luz': 'Sensor de luz', 'sensor-hora': 'Sensor de hora',
    'sensor-cultivo': 'Sensor de cultivo', 'sensor-inventario': 'Sensor de inventario',
    'sensor-horno': 'Sensor de horno',
    piston: 'Pistón', 'piston-adhesivo': 'Pistón adhesivo', plataforma: 'Plataforma',
    tolva: 'Tolva', conducto: 'Conducto', clasificador: 'Clasificador',
    fabrica: 'Fábrica', segadora: 'Segadora', 'bloque-comandos': 'Bloque de comandos',
    puerta: 'Puerta', 'puerta-abierta': 'Puerta',
}
// Vegetación SIN estado que un pistón puede reemplazar sin drop (documentado).
// Corrección crítico IV-C/2: ningún bloque con estado por coordenada es
// destino válido — puerta-abierta y las etapas de cultivo salen de aquí
// (están en STATEFUL_IMMOVABLE): empujar contra ellos atasca el pistón
// sin tocar ni sobrescribir nada.
const DEST_OK = new Set([
    'air', 'agua',
    'flor', 'cat-flower', 'flor-azul', 'flor-amarilla', 'arbusto',
    'papa-silvestre', 'piedra-suelta', 'antorcha',
])
// Bloques con estado por coordenada: SIEMPRE inmóviles (contrato §10).
const STATEFUL_IMMOVABLE = new Set([
    'horno', 'cofre', 'bloque-comandos', 'labrada', 'labrada-humeda',
    'trigo', 'trigo-2', 'trigo-3', 'trigo-4', 'papa-1', 'papa-2', 'papa-3',
    'zanahoria-1', 'zanahoria-2', 'zanahoria-3',
    'fabrica', 'segadora', 'tolva', 'conducto', 'clasificador',
    'puerta', 'puerta-abierta', 'piston', 'piston-adhesivo', 'plataforma',
    'cable', 'cable-h', 'cable-v', 'cable-x',
])

const keyOf = (x, y) => `${x},${y}`
const clampFacing = f => [0, 1, 2, 3].includes(f) ? f : 0

/** Movilidad por defecto C (fallback pre-integración de B): `movableFor` de
 * blocks.js (import dinámico perezoso) y el registro de mods mandan. */
let externalMovableFor = null
let externalMovableTried = false
function movableForId(id, x = null, y = null, hasState = false) {
    if (!id || id === 'air')
        return false
    try {
        const registry = getRegistries()
        const reg = registry?.blockMobility?.[id] ?? registry?.blockMobilities?.[id]
        if (reg != null)
            return reg === true || reg?.movable === true
    } catch {}
    if (externalMovableFor) {
        try { return externalMovableFor(id) === true } catch {}
    }
    if (hasState || STATEFUL_IMMOVABLE.has(id))
        return false
    return !DEST_OK.has(id)
}

export function installMechanisms({
    overlay = null, player = null, map = null, camera = null,
    world = null, worldId = null, circuits = null, auto = null,
} = {}) {
    const shellNow = () => { try { return globalThis.__game?.shell ?? null } catch { return null } }
    const existing = shellNow()?.mechanisms
    if (existing && typeof existing.dispose === 'function')
        return existing
    if (!map || !player || !camera)
        return { dispose() {}, at: () => null, rotateAt: () => false, interactAt: () => false }

    if (!externalMovableTried) {
        externalMovableTried = true
        import('../game/blocks.js')
            .then(m => { if (typeof m.movableFor === 'function') externalMovableFor = m.movableFor })
            .catch(() => {})
    }

    const persist = typeof worldId === 'string' && worldId !== '' &&
        worldId !== 'debug' && !worldId.startsWith('demo-')
    const key = persist ? `mcp.world.mech.${worldId}` : null

    /** @type {Map<string, object>} estado por coordenada ACTUAL del bloque */
    const states = new Map()
    /** @type {Map<string, object>} config local (fallback sin circuits) */
    const localConfig = new Map()
    /** @type {Map<string, number>} facing de bloques externos sin estado propio */
    const facings = new Map()
    /** @type {Map<string, number>} potencia local (solo sin facade circuits) */
    const localPower = new Map()
    /** @type {Map<string, object>} glides visuales de pistón para camera */
    const glides = new Map()
    let applyingInternal = false
    let saveTimer = null
    let rightWasDown = false
    let logicAcc = 0
    let tickCount = 0
    let inspectLocal = false
    let componentView = null

    const blockIdAt = (x, y) => {
        const b = typeof map.getXY === 'function' ? map.getXY(x, y) : map.get({ x, y })
        return idOf(b)
    }
    const graphicFor = id => BLOCKS[id] ?? blockForId(id) ?? getRegistries()?.blocks?.[id] ?? { id, name: id }
    const setBlock = (x, y, id) => {
        applyingInternal = true
        try { map.set_map(new Cord(x, y), graphicFor(id), 'mod') }
        finally { applyingInternal = false }
    }
    const circuitsFacade = () => {
        try { return circuits ?? shellNow()?.circuits ?? null } catch { return null }
    }
    const clampLevel = v => Math.max(0, Math.min(15, Math.round(Number(v)) || 0))
    /**
     * Potencia que ALIMENTA la tesela. Semántica real de circuits (A):
     * `powerAt(x,y)` es el nivel del nodo en ESA tesela exacta, y la
     * fachada `powerInto(x,y)` es la potencia que las vecinas entregan
     * HACIA (x,y) respetando puertos orientados y canales de cable.
     * Precedencia: powerInto > powerAt exacto. El máximo de vecinas queda
     * SOLO como fallback pre-integración cuando no hay facade circuits
     * (vecinas alimentan por proximidad); al integrarse manda powerInto.
     */
    const powerAt = (x, y) => {
        const c = circuitsFacade()
        if (c && typeof c.powerInto === 'function') {
            try { return clampLevel(c.powerInto(x, y)) } catch {}
        }
        if (c && (typeof c.powerAt === 'function' || typeof c.levelAt === 'function')) {
            try { return clampLevel((c.powerAt ?? c.levelAt).call(c, x, y)) } catch {}
            return 0
        }
        const local = (lx, ly) => localPower.get(keyOf(lx, ly)) ?? 0
        return Math.max(
            local(x, y),
            local(x + 1, y), local(x - 1, y),
            local(x, y + 1), local(x, y - 1),
        )
    }

    // ---- entidades (jugador + host de A si está) --------------------------
    const rects = () => {
        const out = []
        const add = (ref, x, y, w, h) => {
            if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0)
                out.push({ ref, x, y, w, h })
        }
        add(player, player.position?.x, player.position?.y, player.size?.x, player.size?.y)
        try {
            const f = shellNow()?.entities
            const list = typeof f?.list === 'function' ? f.list() : f?.host?.list?.()
            for (const e of list ?? []) {
                if (e === player)
                    continue
                add(e, e.position?.x ?? e.x, e.position?.y ?? e.y,
                    e.size?.x ?? e.w, e.size?.y ?? e.h)
            }
        } catch {}
        return out
    }
    const overlapsTile = (r, tx, ty) =>
        r.x < tx + 1 && r.x + r.w > tx && r.y < ty + 1 && r.y + r.h > ty
    const onTopOf = (r, tx, ty) =>
        r.x < tx + 1 && r.x + r.w > tx && r.y >= ty + 0.9 && r.y <= ty + 1.06
    const tilesOf = r => {
        const out = []
        for (let tx = Math.floor(r.x + 1e-4); tx <= Math.floor(r.x + r.w - 1e-4); tx++)
            for (let ty = Math.floor(r.y + 1e-4); ty <= Math.floor(r.y + r.h - 1e-4); ty++)
                out.push(keyOf(tx, ty))
        return out
    }

    // ---- registro de estados ----------------------------------------------
    const ensureState = (x, y, id) => {
        const k = keyOf(x, y)
        let st = states.get(k)
        if (st)
            return st
        if (DOOR_IDS.includes(id))
            st = { kind: 'door', x, y, facing: 0, manualOpen: false, open: id === 'puerta-abierta', blockedClose: false }
        else if (PISTON_IDS.includes(id))
            st = { kind: 'piston', x, y, facing: 0, sticky: id === 'piston-adhesivo', extended: false, jammed: false, lastReason: '' }
        else if (id === 'plataforma')
            st = { kind: 'platform', x, y, facing: 0, ox: x, oy: y, off: 0, timer: 0, jammed: false, autoDir: 1, pauseTimer: 0 }
        if (st)
            states.set(k, st)
        return st ?? null
    }

    const observe = (cord, block) => {
        if (applyingInternal || !cord)
            return
        const x = Math.round(Number(cord.x)), y = Math.round(Number(cord.y))
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return
        const id = idOf(block)
        const k = keyOf(x, y)
        const st = states.get(k)
        if (DOOR_IDS.includes(id) || PISTON_IDS.includes(id) || id === 'plataforma') {
            ensureState(x, y, id)
            return
        }
        // El bloque del mecanismo desapareció (roto/reemplazado): purga.
        if (st)
            states.delete(k)
        if (id == null || id === 'air')
            facings.delete(k)
    }
    const prevOnSet = map.onSet
    const chainedOnSet = (cord, block, origin) => {
        try { prevOnSet?.(cord, block, origin) } catch {}
        try { observe(cord, block) } catch {}
    }
    map.onSet = chainedOnSet

    // ---- persistencia -------------------------------------------------------
    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        const mech = {}
        for (const [k, st] of states) {
            mech[k] = {
                kind: st.kind, x: st.x, y: st.y, facing: st.facing,
                manualOpen: st.manualOpen === true,
                sticky: st.sticky === true,
                ox: st.ox, oy: st.oy, off: st.off,
                autoDir: st.autoDir === -1 ? -1 : 1,
                pauseTimer: Number(st.pauseTimer) || 0,
            }
        }
        const configs = {}
        for (const [k, v] of localConfig)
            configs[k] = { ...v }
        const fac = {}
        for (const [k, v] of facings)
            fac[k] = v
        return writeVersioned(key, 1, { mech, configs, facings: fac, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }
    if (persist && key) {
        registerSchema(key, {
            version: 1,
            migrations: { 0: d => d && typeof d === 'object' ? d : { mech: {} } },
            validate: v => v && typeof v === 'object' ? null : new Error('estado de mecanismos inválido'),
        })
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        for (const [k, cfg] of Object.entries(saved?.configs ?? {}))
            if (cfg && typeof cfg === 'object')
                localConfig.set(k, { ...cfg })
        for (const [k, f] of Object.entries(saved?.facings ?? {}))
            if (Number.isFinite(Number(f)))
                facings.set(k, clampFacing(Number(f)))
        for (const [k, rec] of Object.entries(saved?.mech ?? {})) {
            if (!rec || typeof rec !== 'object')
                continue
            const [x, y] = k.split(',').map(Number)
            if (!Number.isFinite(x) || !Number.isFinite(y))
                continue
            const st = rec.kind === 'door'
                // Corrección crítico IV-C/6: el estado inicial refleja el id
                // persistido (puerta-abierta ⇒ abierta) hasta el primer tick.
                ? { kind: 'door', x, y, facing: clampFacing(rec.facing), manualOpen: rec.manualOpen === true, open: blockIdAt(x, y) === 'puerta-abierta', blockedClose: false }
                : rec.kind === 'piston'
                    ? { kind: 'piston', x, y, facing: clampFacing(rec.facing), sticky: rec.sticky === true, extended: false, jammed: false, lastReason: '' }
                    : rec.kind === 'platform'
                        ? { kind: 'platform', x: Number(rec.x) || x, y: Number(rec.y) || y, facing: clampFacing(rec.facing), ox: Number.isFinite(Number(rec.ox)) ? Number(rec.ox) : x, oy: Number.isFinite(Number(rec.oy)) ? Number(rec.oy) : y, off: Math.max(-3, Math.min(3, Number(rec.off) || 0)), timer: 0, jammed: false, autoDir: rec.autoDir === -1 ? -1 : 1, pauseTimer: Math.max(0, Number(rec.pauseTimer) || 0) }
                        : null
            if (st)
                states.set(keyOf(st.x, st.y), st)
        }
    }

    // ---- config de componentes (circuits si existe; local si no) ----------
    const circuitsState = (x, y) => {
        const c = circuitsFacade()
        let a = null
        try { a = typeof c?.at === 'function' ? c.at(x, y) : null } catch {}
        if (!a || typeof a !== 'object')
            return {}
        return a.state && typeof a.state === 'object' ? { ...a, ...a.state } : { ...a }
    }
    const getConfigField = (x, y, field, fallback) => {
        const fromCircuits = circuitsState(x, y)[field]
        if (fromCircuits !== undefined)
            return fromCircuits
        const local = localConfig.get(keyOf(x, y))?.[field]
        return local !== undefined ? local : fallback
    }
    const setConfigField = (x, y, field, value) => {
        const k = keyOf(x, y)
        localConfig.set(k, { ...(localConfig.get(k) ?? {}), [field]: value })
        try { circuitsFacade()?.configure?.(x, y, { [field]: value }) } catch {}
        scheduleSave()
        return value
    }
    const clearConfig = (x, y, id) => {
        localConfig.delete(keyOf(x, y))
        for (const [field, def] of [['delay', 1], ['period', 4], ['radio', 3]])
            setConfigField(x, y, field, def)
        setFacing(x, y, 0)
        try { circuitsFacade()?.configure?.(x, y, {}) } catch {}
        scheduleSave()
        void id
        return true
    }

    // ---- facing -------------------------------------------------------------
    const getFacing = (x, y, id = null) => {
        const st = states.get(keyOf(x, y))
        if (st && Number.isFinite(st.facing))
            return clampFacing(st.facing)
        const fromCfg = getConfigField(x, y, 'facing', undefined)
        if (fromCfg !== undefined) {
            if (typeof fromCfg === 'string')
                return Math.max(0, FACING_NAMES.indexOf(fromCfg))
            return clampFacing(Number(fromCfg))
        }
        const stored = facings.get(keyOf(x, y))
        return stored !== undefined ? clampFacing(stored) : 0
    }
    function setFacing(x, y, dir) {
        const next = clampFacing(Math.round(Number(dir)) || 0)
        const st = states.get(keyOf(x, y))
        if (st) {
            st.facing = next
            // Corrección crítico IV-C/3: rotar una plataforma re-ancla el
            // origen en su tesela ACTUAL (off=0) por cualquier vía
            // (rotateAt, setAt o panel): sin esto, off=+3 con otro facing
            // caminaba hasta 6 teselas desde el nuevo origen.
            if (st.kind === 'platform') {
                st.ox = st.x; st.oy = st.y; st.off = 0; st.timer = 0
                st.autoDir = 1; st.pauseTimer = 0
            }
        }
        facings.set(keyOf(x, y), next)
        setConfigField(x, y, 'facing', next)
        scheduleSave()
        return next
    }

    // ---- puertas ------------------------------------------------------------
    const applyDoor = (st, nowOpen) => {
        if (st.open === nowOpen)
            return true
        st.open = nowOpen
        setBlock(st.x, st.y, nowOpen ? 'puerta-abierta' : 'puerta')
        scheduleSave()
        return true
    }
    const tickDoor = st => {
        const desired = st.manualOpen === true || powerAt(st.x, st.y) > 0
        if (desired) {
            st.blockedClose = false
            applyDoor(st, true)
            return
        }
        if (st.open) {
            const occupied = rects().some(r => overlapsTile(r, st.x, st.y))
            if (occupied) {
                st.blockedClose = true // sin atrapar: no cierra sobre nadie
                return
            }
            st.blockedClose = false
            applyDoor(st, false)
        }
    }
    const toggleDoor = (x, y) => {
        const st = ensureState(x, y, blockIdAt(x, y))
        if (!st || st.kind !== 'door')
            return false
        st.manualOpen = !st.manualOpen
        tickDoor(st)
        scheduleSave()
        return true
    }

    // ---- pistones -------------------------------------------------------------
    const addGlide = (x, y, worldDx, worldDy, id) => {
        glides.set(keyOf(x, y), {
            id, t0: performance.now(), dur: 150,
            sx: -worldDx, sy: worldDy, // pantalla: y invertida
        })
    }
    /** Valida y mueve entidades afectadas; false si alguna quedaría atrapada. */
    const tryMoveEntities = (tiles, dx, dy, allowedSolid) => {
        const affected = []
        for (const r of rects()) {
            const hit = tiles.some(([tx, ty]) => overlapsTile(r, tx, ty) || onTopOf(r, tx, ty))
            if (!hit)
                continue
            const shifted = { ...r, x: r.x + dx, y: r.y + dy }
            for (const kk of tilesOf(shifted)) {
                if (allowedSolid.has(kk))
                    continue
                const [tx, ty] = kk.split(',').map(Number)
                const sid = blockIdAt(tx, ty)
                if (sid && !DEST_OK.has(sid)) {
                    // La baldosa de apoyo del propio bloque empujado ya se
                    // movió; cualquier otro sólido en el nuevo AABB frena.
                    if (!(ty < r.y && tiles.some(([px, py]) => px === tx && py === ty - dy)))
                        return false
                }
            }
            affected.push({ r, dx, dy })
        }
        return affected
    }
    const applyEntityMoves = moves => {
        for (const { r, dx, dy } of moves) {
            const e = r.ref
            if (e?.position) {
                e.position.x += dx; e.position.y += dy
            } else if (e && typeof e === 'object') {
                if (Number.isFinite(e.x)) e.x += dx
                if (Number.isFinite(e.y)) e.y += dy
            }
            e.vx = 0
            try { if (e.velocity) e.velocity.x = 0 } catch {}
        }
    }
    const hasStateAt = (x, y) => states.has(keyOf(x, y)) ||
        localConfig.has(keyOf(x, y)) || facings.has(keyOf(x, y))

    const tryExtend = st => {
        const [dx, dy] = DIRS[st.facing]
        const line = []
        let dest = null
        for (let i = 1; i <= 5; i++) {
            const tx = st.x + dx * i, ty = st.y + dy * i
            const id = blockIdAt(tx, ty)
            // Corrección crítico IV-C/2: un id con estado por coordenada
            // nunca es destino reemplazable, aunque sea pasable (puerta-
            // abierta, cultivos): cae al chequeo de movilidad y atasca.
            if (id == null || (DEST_OK.has(id) && !STATEFUL_IMMOVABLE.has(id) && !hasStateAt(tx, ty))) {
                dest = { x: tx, y: ty }
                break
            }
            if (i === 5) {
                st.jammed = true; st.lastReason = 'linea>4'
                return false
            }
            if (!movableForId(id, tx, ty, hasStateAt(tx, ty))) {
                st.jammed = true; st.lastReason = `inmovil:${id}`
                return false // no mueve NADA ni duplica
            }
            line.push({ x: tx, y: ty, id })
        }
        if (!dest || line.length > 4) {
            st.jammed = true; st.lastReason = 'sin-destino'
            return false
        }
        const allowed = new Set(line.map(p => keyOf(p.x + dx, p.y + dy)))
        allowed.add(keyOf(dest.x, dest.y))
        for (const p of line)
            allowed.add(keyOf(p.x, p.y))
        // Corrección crítico IV-C/1: el ocupante PURO de la celda destino
        // también entra en el chequeo (antes el bloque se teletransportaba
        // sobre él). Si no puede desplazarse +1 sin colisionar, jammed.
        const tiles = [...line.map(p => [p.x, p.y]), [dest.x, dest.y]]
        const moves = tryMoveEntities(tiles, dx, dy, allowed)
        if (moves === false) {
            st.jammed = true; st.lastReason = 'entidad-en-destino'
            return false
        }
        // Aplicar de lejos a cerca: el destino está vacío y cada celda se
        // libera antes de recibir el bloque anterior.
        for (let i = line.length - 1; i >= 0; i--) {
            const p = line[i]
            const nx = p.x + dx, ny = p.y + dy
            setBlock(nx, ny, p.id)
            addGlide(nx, ny, dx, dy, p.id)
        }
        if (line.length)
            setBlock(line[0].x, line[0].y, 'air')
        applyEntityMoves(moves)
        st.extended = true
        st.jammed = false
        st.lastReason = ''
        st.pushed = line.map(p => p.id)
        scheduleSave()
        return true
    }
    const tryRetract = st => {
        const [dx, dy] = DIRS[st.facing]
        const fx = st.x + dx, fy = st.y + dy
        // Adhesivo: con el pistón extendido la cabeza ocupa la celda del
        // frente y el bloque pegado queda en la siguiente; al retraer se
        // pega a la cabeza (vuelve a la celda del frente).
        const px2 = fx + dx, py2 = fy + dy
        const stuckId = blockIdAt(px2, py2)
        const frontId = blockIdAt(fx, fy)
        if (st.sticky && stuckId && !DEST_OK.has(stuckId) &&
            (frontId == null || DEST_OK.has(frontId)) &&
            movableForId(stuckId, px2, py2, hasStateAt(px2, py2))) {
            const allowed = new Set([keyOf(fx, fy), keyOf(px2, py2)])
            // IV-C/1 también aquí: un ocupante puro de la celda frontal
            // impide la tracción (desplazarlo −1 colisionaría con el pistón).
            const moves = tryMoveEntities([[px2, py2], [fx, fy]], -dx, -dy, allowed)
            if (moves !== false) {
                setBlock(fx, fy, stuckId)
                addGlide(fx, fy, -dx, -dy, stuckId)
                setBlock(px2, py2, 'air')
                applyEntityMoves(moves)
            }
        }
        st.extended = false
        st.jammed = false
        st.pushed = []
        scheduleSave()
        return true
    }
    const tickPiston = st => {
        const powered = powerAt(st.x, st.y) > 0
        if (powered && !st.extended)
            tryExtend(st)
        else if (!powered && st.extended)
            tryRetract(st)
        else if (!powered)
            st.jammed = false
    }

    // ---- plataforma -----------------------------------------------------------
    // §16-C: plataforma vaivén autónoma configurable. Config persistida en
    // localConfig (clave = ORIGEN de la plataforma, estable aunque se mueva;
    // la clave de la tesela actual se acepta como fallback al leer):
    // {mode:'power'|'auto', minOff, maxOff, speed (s/tile), pauseS}.
    // Default = comportamiento histórico (power, 0..3, 0.45 s/tile, sin pausa).
    const PLATFORM_DEFAULTS = { mode: 'power', minOff: 0, maxOff: 3, speed: 0.45, pauseS: 0 }
    const clampOff = v => Math.max(-3, Math.min(3, Math.round(Number(v)) || 0))
    const normalizePlatformConfig = raw => {
        const cfg = { ...PLATFORM_DEFAULTS }
        if (raw && typeof raw === 'object') {
            for (const k of ['mode', 'minOff', 'maxOff', 'speed', 'pauseS'])
                if (raw[k] !== undefined)
                    cfg[k] = raw[k]
        }
        cfg.mode = cfg.mode === 'auto' ? 'auto' : 'power'
        cfg.minOff = clampOff(cfg.minOff)
        cfg.maxOff = clampOff(cfg.maxOff)
        if (cfg.minOff > cfg.maxOff)
            [cfg.minOff, cfg.maxOff] = [cfg.maxOff, cfg.minOff]
        cfg.speed = Math.max(0.1, Math.min(2, Number(cfg.speed) || 0.45))
        cfg.pauseS = Math.max(0, Math.min(5, Number(cfg.pauseS) || 0))
        return cfg
    }
    const platformConfigForState = st => {
        if (!st)
            return { ...PLATFORM_DEFAULTS }
        const originKey = keyOf(st.ox ?? st.x, st.oy ?? st.y)
        const tileKey = keyOf(st.x, st.y)
        const raw = localConfig.get(originKey) ?? localConfig.get(tileKey) ?? {}
        // Los campos de plataforma pueden vivir también vía setConfigField
        // genérico (patch.config): se leen de la misma entrada.
        return normalizePlatformConfig({
            mode: raw.pMode ?? raw.mode,
            minOff: raw.pMinOff ?? raw.minOff,
            maxOff: raw.pMaxOff ?? raw.maxOff,
            speed: raw.pSpeed ?? raw.speed,
            pauseS: raw.pPauseS ?? raw.pauseS,
        })
    }
    const getPlatformConfig = (x, y) => {
        const st = states.get(keyOf(x, y)) ??
            [...states.values()].find(s => s.kind === 'platform' &&
                ((s.ox === x && s.oy === y) || (s.x === x && s.y === y)))
        if (st?.kind === 'platform')
            return platformConfigForState(st)
        const raw = localConfig.get(keyOf(x, y)) ?? {}
        return normalizePlatformConfig({
            mode: raw.pMode ?? raw.mode, minOff: raw.pMinOff ?? raw.minOff,
            maxOff: raw.pMaxOff ?? raw.maxOff, speed: raw.pSpeed ?? raw.speed,
            pauseS: raw.pPauseS ?? raw.pauseS,
        })
    }
    const setPlatformConfig = (x, y, patch = {}) => {
        const st = states.get(keyOf(x, y))
        const base = getPlatformConfig(x, y)
        const next = normalizePlatformConfig({ ...base, ...patch })
        const storeKey = st?.kind === 'platform'
            ? keyOf(st.ox ?? st.x, st.oy ?? st.y) : keyOf(x, y)
        localConfig.set(storeKey, {
            ...(localConfig.get(storeKey) ?? {}),
            pMode: next.mode, pMinOff: next.minOff, pMaxOff: next.maxOff,
            pSpeed: next.speed, pPauseS: next.pauseS,
        })
        scheduleSave()
        return next
    }
    const cyclePlatformField = (x, y, field, step) => {
        const cfg = getPlatformConfig(x, y)
        const dir = Math.sign(Number(step) || 1) || 1
        if (field === 'mode')
            cfg.mode = cfg.mode === 'auto' ? 'power' : 'auto'
        else if (field === 'minOff')
            cfg.minOff = Math.max(-3, Math.min(cfg.maxOff, cfg.minOff + dir))
        else if (field === 'maxOff')
            cfg.maxOff = Math.max(cfg.minOff, Math.min(3, cfg.maxOff + dir))
        else if (field === 'speed')
            cfg.speed = Math.round(Math.max(0.1, Math.min(2, cfg.speed + dir * 0.15)) * 100) / 100
        else if (field === 'pauseS')
            cfg.pauseS = Math.round(Math.max(0, Math.min(5, cfg.pauseS + dir * 0.5)) * 10) / 10
        else
            return cfg
        const st = states.get(keyOf(x, y))
        if (st?.kind === 'platform') {
            st.autoDir = 1
            st.pauseTimer = 0
            st.timer = 0
        }
        return setPlatformConfig(x, y, cfg)
    }
    const platformTile = st => {
        const [dx, dy] = DIRS[st.facing]
        return { x: st.ox + dx * st.off, y: st.oy + dy * st.off }
    }
    const tickPlatform = (st, dt) => {
        const cfg = platformConfigForState(st)
        st.timer += dt
        let target
        if (cfg.mode === 'auto') {
            // Vaivén autónomo: hacia el extremo en autoDir; la pausa se
            // arma al PISAR un extremo (ver el paso exitoso) y aquí solo
            // se descuenta y se invierte la dirección en el extremo.
            if (cfg.minOff === cfg.maxOff) {
                // Crítico C: rango degenerado — camina hasta ese off (antes
                // retornaba para siempre y quedaba varada fuera de rango).
                target = cfg.minOff
            } else {
                if (st.pauseTimer > 0) {
                    st.pauseTimer = Math.max(0, st.pauseTimer - dt)
                    st.jammed = false
                    return
                }
                if (st.autoDir === -1 && st.off <= cfg.minOff) {
                    st.autoDir = 1
                    st.timer = 0
                } else if (st.autoDir !== -1 && st.off >= cfg.maxOff) {
                    st.autoDir = -1
                    st.timer = 0
                }
                target = st.autoDir === -1 ? cfg.minOff : cfg.maxOff
            }
        } else {
            const powered = powerAt(st.x, st.y) > 0
            target = powered ? cfg.maxOff : cfg.minOff
        }
        if (st.off === target) {
            st.jammed = false
            return
        }
        if (st.timer < cfg.speed)
            return
        st.timer = 0
        const step = Math.sign(target - st.off)
        const [dx, dy] = DIRS[st.facing]
        const nx = st.x + dx * step, ny = st.y + dy * step
        const destId = blockIdAt(nx, ny)
        if (destId != null && !DEST_OK.has(destId)) {
            st.jammed = true
            return
        }
        // Lo apoyado viaja; si el nuevo AABB pisara un sólido, no se mueve.
        // IV-C/1: el ocupante puro de la celda destino también debe poder
        // desplazarse un paso en la misma dirección o la plataforma no va.
        const moves = rects()
            .filter(r => onTopOf(r, st.x, st.y) || overlapsTile(r, st.x, st.y) || overlapsTile(r, nx, ny))
            .map(r => ({ r, dx: dx * step, dy: dy * step }))
        for (const m of moves) {
            const shifted = { ...m.r, x: m.r.x + m.dx, y: m.r.y + m.dy }
            for (const kk of tilesOf(shifted)) {
                if (kk === keyOf(nx, ny) || kk === keyOf(st.x, st.y))
                    continue
                const [tx, ty] = kk.split(',').map(Number)
                const sid = blockIdAt(tx, ty)
                if (sid && !DEST_OK.has(sid) && sid !== 'plataforma') {
                    st.jammed = true
                    return
                }
            }
        }
        const old = { x: st.x, y: st.y }
        states.delete(keyOf(old.x, old.y))
        setBlock(nx, ny, 'plataforma')
        setBlock(old.x, old.y, 'air')
        st.x = nx; st.y = ny
        st.off += step
        if (cfg.mode === 'auto' && (st.off === cfg.minOff || st.off === cfg.maxOff))
            st.pauseTimer = cfg.pauseS
        states.set(keyOf(nx, ny), st)
        applyEntityMoves(moves)
        st.jammed = false
        scheduleSave()
    }

    const logicTick = dt => {
        tickCount++
        const pcx = (player.position?.x ?? 0) + (player.size?.x ?? 1) / 2
        const pcy = (player.position?.y ?? 0) + (player.size?.y ?? 1) / 2
        for (const st of [...states.values()]) {
            if (Math.hypot(st.x - pcx, st.y - pcy) > 64)
                continue // radio activa §5: suspendido, estado persiste
            const id = blockIdAt(st.x, st.y)
            if (st.kind === 'door' && DOOR_IDS.includes(id))
                tickDoor(st)
            else if (st.kind === 'piston' && PISTON_IDS.includes(id))
                tickPiston(st)
            else if (st.kind === 'platform' && id === 'plataforma')
                tickPlatform(st, dt)
            else if (![id].includes(null) && id !== st.kind) {
                // Purga diferida: el bloque cambió sin pasar por observe
                // (p. ej. restaurado). Si ya no es de la familia, fuera.
                const family = st.kind === 'door' ? DOOR_IDS
                    : st.kind === 'piston' ? PISTON_IDS : ['plataforma']
                if (!family.includes(id))
                    states.delete(keyOf(st.x, st.y))
            }
        }
        const now = performance.now()
        for (const [k, g] of glides)
            if (now - g.t0 >= g.dur)
                glides.delete(k)
    }

    // ---- llave / interact -------------------------------------------------------
    const autoFacade = () => {
        try { return auto ?? shellNow()?.auto ?? shellNow()?.machines ?? null } catch { return null }
    }
    const rotateAt = (x, y) => {
        const id = blockIdAt(x, y)
        if (id == null || id === 'air')
            return false
        if (CABLE_CYCLE.includes(id)) {
            const next = CABLE_CYCLE[(CABLE_CYCLE.indexOf(id) + 1) % CABLE_CYCLE.length]
            setBlock(x, y, next)
            facings.delete(keyOf(x, y))
            scheduleSave()
            return true
        }
        const st = states.get(keyOf(x, y))
        if (st && (st.kind === 'door' || st.kind === 'piston' || st.kind === 'platform')) {
            // setFacing re-ancla la plataforma (IV-C/3) y rota el facing.
            setFacing(x, y, (st.facing + 1) % 4)
            return true
        }
        // IV-C/4: horno/cofre/mesa también rotan con la llave (facing local
        // persistido); el hook cierra su menú en el mismo tick.
        if (MENU_IDS.has(id) && id !== 'bloque-comandos') {
            setFacing(x, y, (getFacing(x, y, id) + 1) % 4)
            return true
        }
        // Seams de A/B si existen; si no, facing local (persistido).
        let delegated = false
        try {
            if (id === 'bloque-comandos') {
                const cb = shellNow()?.commandBlock
                if (typeof cb?.rotateAt === 'function')
                    delegated = cb.rotateAt(x, y) === true
                else if (typeof cb?.configure === 'function') {
                    const name = FACING_NAMES[(getFacing(x, y, id) + 1) % 4]
                    delegated = cb.configure(x, y, { facing: name }) !== false
                }
            }
            if (!delegated && typeof autoFacade()?.rotateAt === 'function')
                delegated = autoFacade().rotateAt(x, y) === true
        } catch {}
        if (ORIENTABLE_IDS.has(id) || delegated) {
            setFacing(x, y, (getFacing(x, y, id) + 1) % 4)
            return true
        }
        return false
    }

    const ensureComponentView = () => {
        if (componentView)
            return componentView
        const ov = overlay ?? shellNow()?.overlay ?? null
        if (!ov || typeof ov.add !== 'function')
            return null
        componentView = new ComponentView({ inventory: player.inventory, player })
        ov.add(componentView)
        return componentView
    }
    const descriptorFor = (x, y, id) => {
        const icon = graphicFor(id)
        const base = { icon, titleText: TITLES[id] ?? 'Componente' }
        const clear = () => clearConfig(x, y, id)
        if (id === 'repetidor') {
            return {
                ...base, mode: 'steps', options: [1, 2, 3, 4],
                getValue: () => getConfigField(x, y, 'delay', 1),
                onSet: v => setConfigField(x, y, 'delay', v),
                onClear: clear, rotatable: true,
                onRotate: () => rotateAt(x, y),
                statusText: () => `Retardo ${getConfigField(x, y, 'delay', 1)} ticks`,
            }
        }
        if (id === 'temporizador') {
            return {
                ...base, mode: 'range', min: 2, max: 16,
                getValue: () => getConfigField(x, y, 'period', 4),
                onSet: v => setConfigField(x, y, 'period', v),
                onClear: clear, rotatable: true,
                onRotate: () => rotateAt(x, y),
                statusText: () => `Periodo ${getConfigField(x, y, 'period', 4)} ticks`,
            }
        }
        if (CONFIG_IDS.has(id)) {
            return {
                ...base, mode: 'steps', options: [1, 2, 3, 4, 5],
                getValue: () => getConfigField(x, y, 'radio', 3),
                onSet: v => setConfigField(x, y, 'radio', v),
                onClear: clear, rotatable: true,
                onRotate: () => rotateAt(x, y),
                statusText: () => `Radio ${getConfigField(x, y, 'radio', 3)} teselas`,
            }
        }
        if (id === 'plataforma') {
            // §16-C: panel de plataforma (modo/rango/velocidad/pausa +
            // facing). ComponentView modo 'platform': las 5 ranuras son
            // los campos, −/+ ciclan el seleccionado, las flechas rotan.
            const fields = ['mode', 'minOff', 'maxOff', 'speed', 'pauseS']
            return {
                ...base, mode: 'platform', platformFields: fields, rotatable: true,
                getValue: () => getFacing(x, y, id),
                onSetFacing: dir => setFacing(x, y, dir),
                onRotate: () => rotateAt(x, y),
                onClear: clear,
                platformValues: () => {
                    const cfg = getPlatformConfig(x, y)
                    return [
                        { field: 'mode', amount: cfg.mode === 'auto' ? 2 : 1 },
                        { field: 'minOff', amount: cfg.minOff + 3 },
                        { field: 'maxOff', amount: cfg.maxOff + 3 },
                        { field: 'speed', amount: Math.round(cfg.speed * 100) },
                        { field: 'pauseS', amount: Math.round(cfg.pauseS * 10) },
                    ]
                },
                onPlatformCycle: (field, step) => {
                    cyclePlatformField(x, y, field, step)
                    return true
                },
                statusText: () => {
                    const cfg = getPlatformConfig(x, y)
                    return `Modo ${cfg.mode === 'auto' ? 'auto' : 'potencia'} · ${cfg.minOff}..${cfg.maxOff} · ${cfg.speed} s/tile · pausa ${cfg.pauseS}s`
                },
            }
        }
        if (ORIENTABLE_IDS.has(id)) {
            return {
                ...base, mode: 'facing',
                getValue: () => getFacing(x, y, id),
                onSetFacing: dir => setFacing(x, y, dir),
                onRotate: () => rotateAt(x, y),
                onClear: clear,
                statusText: () => `Mirando a ${FACING_NAMES[getFacing(x, y, id)]}`,
            }
        }
        return null
    }
    const openComponent = (x, y) => {
        const id = blockIdAt(x, y)
        const view = ensureComponentView()
        const descriptor = descriptorFor(x, y, id)
        if (!view || !descriptor)
            return false
        view.openFor({ x, y, id }, descriptor)
        try { (overlay ?? shellNow()?.overlay)?.invalidate?.() } catch {}
        return true
    }

    /** Interact sin llave: puerta alterna; bloque configurable abre su panel. */
    const interactAt = (x, y) => {
        const id = blockIdAt(x, y)
        if (DOOR_IDS.includes(id))
            return toggleDoor(x, y)
        if (CONFIG_IDS.has(id) || ORIENTABLE_IDS.has(id))
            return openComponent(x, y)
        return false
    }

    /** IV-C/4: cierra en el mismo tick el menú que otro hook acaba de abrir
     * sobre el bloque que la llave ha rotado (se abriría en frame/after y
     * se dibujaría el siguiente: cerrarlo aquí lo hace invisible). */
    const closeBlockMenus = () => {
        const sh = shellNow()
        for (const name of ['furnace', 'chest', 'workbench', 'commandBlock']) {
            try { sh?.[name]?.close?.() } catch {}
        }
        try { componentView?.hide?.() } catch {}
        try { (overlay ?? sh?.overlay)?.invalidate?.() } catch {}
    }

    const hook = ctx => {
        if (ctx.phase !== 'after')
            return
        const dt = Math.max(0, Math.min(0.05, Number(ctx.dt) || 0))
        logicAcc += dt
        let guard = 0
        while (logicAcc >= 0.1 && guard++ < 5) {
            logicAcc -= 0.1
            try { logicTick(0.1) } catch {}
        }
        if (logicAcc > 0.5)
            logicAcc = 0
        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open) {
            const selected = ctx.camera?.selected_tile
            if (selected) {
                const held = idOf(player.hand?.type)
                // Con la llave EN MANO se rota (y no se abre ningún menú);
                // sin llave, el interact propio (puerta/panel) intacto.
                // IV-C/4: la llave NO pasa por el guard isUiBlocking porque
                // el hook del horno (registrado antes) abre su menú en este
                // mismo frame/after y deja isUiBlocking=true antes de que
                // este hook corra; rotar + cerrar en el mismo tick lo hace
                // invisible. Consola e inventario siguen vetando (arriba).
                if (held === 'llave') {
                    const rotated = rotateAt(selected.x, selected.y)
                    if (rotated && MENU_IDS.has(blockIdAt(selected.x, selected.y)))
                        closeBlockMenus()
                } else if (!globalThis.__game?.isUiBlocking?.()) {
                    interactAt(selected.x, selected.y)
                }
            }
        }
        rightWasDown = down
    }
    addHook('frame', hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    document.addEventListener('visibilitychange', onVisibility)
    globalThis.addEventListener?.('pagehide', onPageHide)

    const facade = {
        installed: true,
        states,
        at(x, y) {
            const st = states.get(keyOf(x, y))
            const id = blockIdAt(x, y)
            if (!st && !facings.has(keyOf(x, y)) && !ORIENTABLE_IDS.has(id) && !CONFIG_IDS.has(id) && !CABLE_CYCLE.includes(id))
                return null
            return {
                x, y, id, kind: st?.kind ?? null,
                facing: getFacing(x, y, id),
                manualOpen: st?.manualOpen ?? false,
                open: st?.kind === 'door' ? (st.open === true || id === 'puerta-abierta') : undefined,
                blockedClose: st?.blockedClose ?? false,
                extended: st?.extended ?? false,
                jammed: st?.jammed ?? false,
                lastReason: st?.lastReason ?? '',
                sticky: st?.sticky ?? id === 'piston-adhesivo',
                off: st?.off ?? 0,
                origin: st ? { x: st.ox, y: st.oy } : null,
                power: powerAt(x, y),
                config: {
                    delay: getConfigField(x, y, 'delay', 1),
                    period: getConfigField(x, y, 'period', 4),
                    radio: getConfigField(x, y, 'radio', 3),
                    ...getPlatformConfig(x, y),
                },
                platform: getPlatformConfig(x, y),
                autoDir: st?.autoDir ?? 1,
                pauseTimer: st?.pauseTimer ?? 0,
            }
        },
        setAt(x, y, patch = {}) {
            const id = patch.id ?? blockIdAt(x, y)
            if (patch.id)
                setBlock(x, y, patch.id)
            const st = ensureState(x, y, id)
            if (patch.facing !== undefined)
                setFacing(x, y, patch.facing)
            if (st) {
                if (patch.manualOpen !== undefined)
                    st.manualOpen = patch.manualOpen === true
                if (patch.sticky !== undefined)
                    st.sticky = patch.sticky === true
                if (st.kind === 'platform' && patch.origin) {
                    st.ox = Math.round(Number(patch.origin.x)) || x
                    st.oy = Math.round(Number(patch.origin.y)) || y
                    st.off = Math.max(-3, Math.min(3, Number(patch.off) || 0))
                }
                if (st.kind === 'door')
                    tickDoor(st)
            }
            for (const [field, value] of Object.entries(patch.config ?? {}))
                setConfigField(x, y, field, value)
            if (patch.platform && typeof patch.platform === 'object')
                setPlatformConfig(x, y, patch.platform)
            scheduleSave()
            return this.at(x, y)
        },
        rotateAt: (x, y) => rotateAt(x, y),
        interactAt: (x, y) => interactAt(x, y),
        toggleDoor: (x, y) => toggleDoor(x, y),
        openComponent: (x, y) => openComponent(x, y),
        get componentView() { return componentView },
        closeComponent() {
            componentView?.hide?.()
            try { (overlay ?? shellNow()?.overlay)?.invalidate?.() } catch {}
            return true
        },
        getConfig: (x, y) => ({
            delay: getConfigField(x, y, 'delay', 1),
            period: getConfigField(x, y, 'period', 4),
            radio: getConfigField(x, y, 'radio', 3),
            facing: getFacing(x, y),
            ...getPlatformConfig(x, y),
        }),
        setConfig: (x, y, field, value) => setConfigField(x, y, field, value),
        getPlatformConfig: (x, y) => getPlatformConfig(x, y),
        setPlatformConfig: (x, y, patch) => setPlatformConfig(x, y, patch),
        cyclePlatformField: (x, y, field, step) => cyclePlatformField(x, y, field, step),
        setPower(x, y, value) {
            localPower.set(keyOf(x, y), Math.max(0, Math.min(15, Math.round(Number(value)) || 0)))
            return powerAt(x, y)
        },
        powerAt: (x, y) => powerAt(x, y),
        stuckAt(x, y) {
            return states.get(keyOf(x, y))?.jammed === true
        },
        glidesAt(x, y) {
            const g = glides.get(keyOf(x, y))
            if (!g)
                return null
            const now = performance.now()
            const p = (now - g.t0) / g.dur
            if (p >= 1) {
                glides.delete(keyOf(x, y))
                return null
            }
            const remain = 1 - p
            return { id: g.id, sx: g.sx * remain, sy: g.sy * remain, progress: p }
        },
        glideList: () => [...glides.entries()].map(([k, g]) => {
            const [x, y] = k.split(',').map(Number)
            return { x, y, id: g.id }
        }),
        inspect(on) {
            if (on !== undefined)
                inspectLocal = on === true
            return inspectLocal
        },
        setInspect(on) { inspectLocal = on === true; return inspectLocal },
        movableFor: (id, x = null, y = null) => movableForId(id, x, y, x != null && hasStateAt(x, y)),
        save,
        dispose() {
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            removeHook('frame', hook)
            document.removeEventListener('visibilitychange', onVisibility)
            globalThis.removeEventListener?.('pagehide', onPageHide)
            if (map.onSet === chainedOnSet)
                map.onSet = prevOnSet
            try {
                const ov = overlay ?? shellNow()?.overlay
                if (ov && componentView)
                    ov.views = (ov.views ?? []).filter(v => v !== componentView)
                componentView?.dispose?.()
                ov?.invalidate?.()
            } catch {}
            componentView = null
            const sh = shellNow()
            if (sh && sh.mechanisms === facade)
                delete sh.mechanisms
        },
    }

    try {
        const sh = shellNow()
        if (sh && typeof sh === 'object' && !sh.mechanisms)
            sh.mechanisms = facade
    } catch {}
    return facade
}

export default installMechanisms
