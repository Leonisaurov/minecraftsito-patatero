"use strict"

/**
 * Asentamientos (Etapa V-B, contrato §5): hogares, lugares de trabajo y
 * comandos `/hogar` y `/trabajo` del jugador.
 *
 * Facade `__game.shell.settlements`:
 * `{create, get, list, addHome, addWorkplace, assignHome, assignWorkplace,
 * npcsOf, settlementAt, homesOf, workplacesOf, setHomeOf}` (+ extras
 * `registerBed`, `registerHome`, `unassignedHomes()`, `save`, `dispose`).
 *
 * Persistencia `mcp.world.settlements.<id>` v1 vía shell/storage.js
 * (debounce 700 ms + flush en pagehide/visibilitychange, patrón
 * furnace/auto). Los mundos `debug` y `demo-*` son efímeros.
 *
 * Detección de viviendas: se encadena `map.onSet` (guardando el previo y
 * restaurándolo en dispose, patrón auto/mechanisms). Una `cama` colocada
 * se registra como hogar del asentamiento más cercano a <48 teselas; si
 * no hay ninguno queda en la lista de hogares sin asignar (persistida).
 * Al retirar la cama bajan las camas/capacidad del hogar (nunca se echa
 * a un ocupante ya asignado). Capacidad = nº de camas o 1 sin cama,
 * y nunca por debajo del nº de ocupantes actuales.
 *
 * Comandos (vía __commands.registerCommand del shell, con fallback a la
 * API de mods): `/hogar [x y]` registra la cama apuntada en el
 * asentamiento más cercano o crea «Hogar independiente»; `/trabajo
 * <tipo>` registra el bloque apuntado como lugar de trabajo del tipo
 * dado (validado contra el registro de workplaces). Sin objetivo válido
 * responden con un mensaje honesto y no registran nada.
 */
import { getRegistries, registerCommand as apiRegisterCommand, setCurrentMod } from "../mods/api.js"
import { idOf } from "../game/blocks.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const SETTLEMENT_RANGE = 48
const DEFAULT_WORKPLACE_RADIUS = 12
const ID_PATTERN = /^[a-z0-9-]+$/

const floor = value => Math.floor(Number(value) || 0)
const keyOf = (x, y) => `${floor(x)},${floor(y)}`
const blockAt = (map, x, y) =>
    (typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })) ?? null
const idAt = (map, x, y) => idOf(blockAt(map, x, y))
const isEphemeralWorld = worldId =>
    typeof worldId !== 'string' || worldId === '' || worldId === 'debug' ||
    worldId.startsWith('demo-')

function capacityOf(home) {
    const beds = home.bedTiles?.length ?? 0
    const base = beds > 0 ? beds : Math.max(1, home.capacityExplicit ?? 0)
    return Math.max(base, home.occupants?.length ?? 0)
}

export function installSettlements({ map, worldId = null, world = null, player = null, camera = null } = {}) {
    const stub = {
        create: () => null, get: () => null, list: () => [],
        addHome: () => null, addWorkplace: () => null,
        assignHome: () => ({ ok: false, reason: 'sin mapa' }),
        assignWorkplace: () => ({ ok: false, reason: 'sin mapa' }),
        npcsOf: () => [], settlementAt: () => null,
        homesOf: () => [], workplacesOf: () => [], setHomeOf: () => null,
        registerBed: () => null, registerHome: () => null,
        unassignedHomes: () => [], save: () => false, dispose() {},
    }
    if (!map)
        return stub

    const persist = !isEphemeralWorld(worldId)
    const key = persist ? `mcp.world.settlements.${worldId}` : null
    /** @type {Array<any>} */
    const settlements = []
    /** Hogares detectados (camas) sin asentamiento cercano <48. */
    const unassigned = []
    let nextId = 1
    let disposed = false
    let saveTimer = null

    const sanitizeLoaded = value => {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return { settlements: [], unassignedHomes: [], nextId: 1 }
        const list = Array.isArray(value.settlements) ? value.settlements : []
        for (const rec of list) {
            if (!rec || typeof rec.id !== 'string' || !rec.id)
                continue
            settlements.push({
                id: rec.id,
                name: typeof rec.name === 'string' && rec.name ? rec.name : rec.id,
                x: floor(rec.x), y: floor(rec.y),
                homes: Array.isArray(rec.homes) ? rec.homes.map(h => ({
                    id: String(h?.id ?? ''),
                    x: floor(h?.x), y: floor(h?.y),
                    bedTiles: Array.isArray(h?.bedTiles)
                        ? h.bedTiles.filter(t => typeof t === 'string') : [],
                    capacityExplicit: Number.isFinite(Number(h?.capacityExplicit))
                        ? Math.max(0, Math.floor(Number(h.capacityExplicit))) : 0,
                    occupants: Array.isArray(h?.occupants)
                        ? h.occupants.map(Number).filter(n => Number.isInteger(n)) : [],
                })).filter(h => h.id) : [],
                workplaces: Array.isArray(rec.workplaces) ? rec.workplaces.map(w => ({
                    id: String(w?.id ?? ''),
                    kind: typeof w?.kind === 'string' ? w.kind : 'puesto',
                    x: floor(w?.x), y: floor(w?.y),
                    radius: Math.max(1, Math.min(64, Math.floor(Number(w?.radius)) || DEFAULT_WORKPLACE_RADIUS)),
                })).filter(w => w.id) : [],
            })
        }
        const rawUnassigned = Array.isArray(value.unassignedHomes) ? value.unassignedHomes : []
        for (const rec of rawUnassigned) {
            if (!rec || !Number.isFinite(Number(rec.x)) || !Number.isFinite(Number(rec.y)))
                continue
            unassigned.push({
                x: floor(rec.x), y: floor(rec.y),
                bedTiles: Array.isArray(rec.bedTiles)
                    ? rec.bedTiles.filter(t => typeof t === 'string')
                    : [keyOf(rec.x, rec.y)],
            })
        }
        const counters = settlements.map(s => Number(String(s.id).split('-').at(-1)))
            .filter(n => Number.isInteger(n))
        nextId = Math.max(1, Math.floor(Number(value.nextId)) || 0,
            ...counters.map(n => n + 1))
    }

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' && !Array.isArray(data)
                    ? data : { settlements: [], unassignedHomes: [] },
            },
            validate: value => value && typeof value === 'object' && !Array.isArray(value)
                ? null : new Error('estado de asentamientos inválido'),
        })
        const loaded = readVersioned(key)
        if (loaded.status !== 'future' && loaded.value)
            sanitizeLoaded(loaded.value)
    }

    const save = () => {
        if (!persist || disposed)
            return false
        saveTimer = null
        return writeVersioned(key, 1, {
            settlements: settlements.map(s => ({
                id: s.id, name: s.name, x: s.x, y: s.y,
                homes: s.homes.map(h => ({
                    id: h.id, x: h.x, y: h.y, bedTiles: [...h.bedTiles],
                    capacityExplicit: h.capacityExplicit, occupants: [...h.occupants],
                })),
                workplaces: s.workplaces.map(w => ({ ...w })),
            })),
            unassignedHomes: unassigned.map(u => ({ x: u.x, y: u.y, bedTiles: [...u.bedTiles] })),
            nextId,
            savedAt: Date.now(),
        })
    }
    const scheduleSave = () => {
        if (!persist || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    const freshSettlementId = () => {
        let id = `asentamiento-${nextId++}`
        while (settlements.some(s => s.id === id))
            id = `asentamiento-${nextId++}`
        return id
    }
    const freshHomeId = settlement => {
        let n = settlement.homes.length + 1
        let id = `${settlement.id}-h${n}`
        while (settlement.homes.some(h => h.id === id))
            id = `${settlement.id}-h${++n}`
        return id
    }
    const freshWorkplaceId = settlement => {
        let n = settlement.workplaces.length + 1
        let id = `${settlement.id}-w${n}`
        while (settlement.workplaces.some(w => w.id === id))
            id = `${settlement.id}-w${++n}`
        return id
    }

    const create = ({ name, x, y } = {}) => {
        const rec = {
            id: freshSettlementId(),
            name: typeof name === 'string' && name ? name : 'Asentamiento',
            x: floor(x), y: floor(y),
            homes: [], workplaces: [],
        }
        settlements.push(rec)
        scheduleSave()
        return rec
    }
    const get = id => settlements.find(s => s.id === id) ?? null
    const list = () => [...settlements]

    const settlementAt = (x, y) => {
        const tx = Number(x), ty = Number(y)
        if (!Number.isFinite(tx) || !Number.isFinite(ty))
            return null
        let best = null
        let bestDist = Infinity
        for (const rec of settlements) {
            const dist = Math.hypot(rec.x - tx, rec.y - ty)
            if (dist <= SETTLEMENT_RANGE && dist < bestDist) {
                best = rec
                bestDist = dist
            }
        }
        return best
    }

    const addHome = (settlementId, { x, y, bed = null, capacity } = {}) => {
        const settlement = get(settlementId)
        if (!settlement || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y)))
            return null
        const hx = floor(x), hy = floor(y)
        let home = settlement.homes.find(h => h.x === hx && h.y === hy) ?? null
        if (!home) {
            home = {
                id: freshHomeId(settlement), x: hx, y: hy,
                bedTiles: [], capacityExplicit: 0, occupants: [],
            }
            settlement.homes.push(home)
        }
        if (bed) {
            const bx = floor(bed.x ?? hx), by = floor(bed.y ?? hy)
            const bedKey = keyOf(bx, by)
            if (!home.bedTiles.includes(bedKey))
                home.bedTiles.push(bedKey)
        }
        if (Number.isFinite(Number(capacity)) && Number(capacity) > 0)
            home.capacityExplicit = Math.floor(Number(capacity))
        home.capacity = capacityOf(home)
        scheduleSave()
        return home
    }

    const addWorkplace = (settlementId, { kind, x, y, radius } = {}) => {
        const settlement = get(settlementId)
        if (!settlement || typeof kind !== 'string' || !ID_PATTERN.test(kind) ||
            !Number.isFinite(Number(x)) || !Number.isFinite(Number(y)))
            return null
        const wx = floor(x), wy = floor(y)
        const existing = settlement.workplaces.find(w => w.kind === kind && w.x === wx && w.y === wy)
        if (existing)
            return existing
        const rec = {
            id: freshWorkplaceId(settlement), kind, x: wx, y: wy,
            radius: Math.max(1, Math.min(64,
                Math.floor(Number(radius)) || DEFAULT_WORKPLACE_RADIUS)),
        }
        settlement.workplaces.push(rec)
        scheduleSave()
        return rec
    }

    const entitiesFacade = () => {
        try { return globalThis.__game?.shell?.entities ?? null } catch { return null }
    }
    const resolveInst = uidOrInst => {
        if (uidOrInst && typeof uidOrInst === 'object')
            return uidOrInst
        const uid = Number(uidOrInst)
        if (!Number.isInteger(uid))
            return null
        try { return entitiesFacade()?.get?.(uid) ?? null } catch { return null }
    }
    const uidOf = uidOrInst => {
        if (uidOrInst && typeof uidOrInst === 'object') {
            const uid = Number(uidOrInst.uid)
            return Number.isInteger(uid) ? uid : null
        }
        const uid = Number(uidOrInst)
        return Number.isInteger(uid) ? uid : null
    }
    const npcOfInst = inst => {
        if (!inst || typeof inst !== 'object')
            return null
        inst.data ??= {}
        inst.data.npc ??= {}
        return inst.data.npc
    }
    const findHome = homeId => {
        for (const settlement of settlements) {
            const home = settlement.homes.find(h => h.id === homeId)
            if (home)
                return { settlement, home }
        }
        return null
    }
    const findWorkplace = wpId => {
        for (const settlement of settlements) {
            const wp = settlement.workplaces.find(w => w.id === wpId)
            if (wp)
                return { settlement, wp }
        }
        return null
    }
    const removeOccupantEverywhere = uid => {
        for (const settlement of settlements)
            for (const home of settlement.homes)
                home.occupants = home.occupants.filter(id => id !== uid)
    }

    const assignHome = (uidOrInst, homeId) => {
        const found = findHome(homeId)
        if (!found)
            return { ok: false, reason: 'hogar no encontrado' }
        const uid = uidOf(uidOrInst)
        if (uid == null)
            return { ok: false, reason: 'sin habitante válido' }
        const { settlement, home } = found
        if (home.occupants.includes(uid))
            return { ok: true, home, settlement, already: true }
        const capacity = capacityOf(home)
        if (home.occupants.length >= capacity)
            return { ok: false, reason: `hogar lleno (capacidad ${capacity})`, home, settlement }
        removeOccupantEverywhere(uid)
        home.occupants.push(uid)
        home.capacity = capacityOf(home)
        const npc = npcOfInst(resolveInst(uidOrInst))
        if (npc) {
            npc.home = { x: home.x, y: home.y }
            npc.settlementId = settlement.id
        }
        scheduleSave()
        return { ok: true, home, settlement }
    }

    const assignWorkplace = (uidOrInst, wpId) => {
        const found = findWorkplace(wpId)
        if (!found)
            return { ok: false, reason: 'lugar de trabajo no encontrado' }
        const uid = uidOf(uidOrInst)
        if (uid == null)
            return { ok: false, reason: 'sin habitante válido' }
        const { settlement, wp } = found
        const npc = npcOfInst(resolveInst(uidOrInst))
        if (npc) {
            npc.workplace = { kind: wp.kind, x: wp.x, y: wp.y }
            npc.settlementId = settlement.id
        }
        return { ok: true, workplace: wp, settlement }
    }

    const homesOf = id => [...(get(id)?.homes ?? [])]
    const workplacesOf = id => [...(get(id)?.workplaces ?? [])]

    const setHomeOf = (uidOrInst, homeId = undefined) => {
        if (homeId !== undefined)
            return assignHome(uidOrInst, homeId)
        const uid = uidOf(uidOrInst)
        if (uid != null) {
            for (const settlement of settlements) {
                const home = settlement.homes.find(h => h.occupants.includes(uid))
                if (home)
                    return home
            }
        }
        const npc = npcOfInst(resolveInst(uidOrInst))
        if (npc?.home) {
            for (const settlement of settlements) {
                const home = settlement.homes.find(
                    h => h.x === floor(npc.home.x) && h.y === floor(npc.home.y))
                if (home)
                    return home
            }
        }
        return null
    }

    const npcsOf = id => {
        const settlement = get(id)
        if (!settlement)
            return []
        const uids = new Set(settlement.homes.flatMap(h => h.occupants))
        const insts = []
        try {
            for (const inst of entitiesFacade()?.list?.() ?? []) {
                const npc = inst?.data?.npc
                if (npc?.settlementId === id && Number.isInteger(inst.uid))
                    uids.add(inst.uid)
            }
        } catch {}
        for (const uid of uids) {
            const inst = resolveInst(uid)
            if (inst)
                insts.push(inst)
        }
        return insts
    }

    /** Una cama en (x,y): hogar del asentamiento cercano o sin asignar. */
    const registerBed = (x, y) => {
        const bx = floor(x), by = floor(y)
        const settlement = settlementAt(bx, by)
        if (!settlement) {
            let rec = unassigned.find(u => u.x === bx && u.y === by) ?? null
            if (!rec) {
                rec = { x: bx, y: by, bedTiles: [keyOf(bx, by)] }
                unassigned.push(rec)
                scheduleSave()
            }
            return null
        }
        return addHome(settlement.id, { x: bx, y: by, bed: { x: bx, y: by } })
    }

    /** Como registerBed, pero /hogar crea «Hogar independiente» si hace falta. */
    const registerHome = (x, y, { createIndependent = false, fallbackName = 'Hogar independiente' } = {}) => {
        const bx = floor(x), by = floor(y)
        let settlement = settlementAt(bx, by)
        if (!settlement && createIndependent)
            settlement = create({ name: fallbackName, x: bx, y: by })
        if (!settlement)
            return registerBed(bx, by)
        const bedInfo = idAt(map, bx, by) === 'cama'
        return addHome(settlement.id, {
            x: bx, y: by, bed: bedInfo ? { x: bx, y: by } : null,
        })
    }

    const noteBedRemoved = (x, y) => {
        const bedKey = keyOf(x, y)
        let changed = false
        for (const settlement of settlements) {
            for (const home of settlement.homes) {
                const before = home.bedTiles.length
                home.bedTiles = home.bedTiles.filter(t => t !== bedKey)
                if (home.bedTiles.length !== before) {
                    home.capacity = capacityOf(home)
                    changed = true
                }
            }
        }
        for (let i = unassigned.length - 1; i >= 0; i--) {
            const rec = unassigned[i]
            const before = rec.bedTiles.length
            rec.bedTiles = rec.bedTiles.filter(t => t !== bedKey)
            if (rec.bedTiles.length !== before) {
                changed = true
                if (!rec.bedTiles.length)
                    unassigned.splice(i, 1)
            }
        }
        if (changed)
            scheduleSave()
        return changed
    }

    const prevOnSet = typeof map.onSet === 'function' ? map.onSet : null
    const wrappedOnSet = (cord, block, origin) => {
        try {
            const id = idOf(block)
            const x = Number(cord?.x ?? cord?.[0] ?? NaN)
            const y = Number(cord?.y ?? cord?.[1] ?? NaN)
            if (Number.isFinite(x) && Number.isFinite(y)) {
                if (id === 'cama')
                    registerBed(floor(x), floor(y))
                else
                    noteBedRemoved(floor(x), floor(y))
            }
        } catch {}
        return prevOnSet?.(cord, block, origin)
    }
    try { map.onSet = wrappedOnSet } catch {}

    // ------------------------------------------------------------- comandos
    const cameraOf = ctx => {
        try {
            return ctx?.camera ?? camera ??
                globalThis.__game?.shell?.camera ?? null
        } catch { return camera }
    }
    const targetedTile = (args, ctx, offset) => {
        const ax = Number(args?.[offset])
        const ay = Number(args?.[offset + 1])
        if (Number.isFinite(ax) && Number.isFinite(ay) && args[offset] !== undefined)
            return { x: floor(ax), y: floor(ay) }
        const sel = cameraOf(ctx)?.selected_tile
        if (sel && Number.isFinite(sel.x) && Number.isFinite(sel.y))
            return { x: floor(sel.x), y: floor(sel.y) }
        const pos = ctx?.player?.position ?? player?.position
        if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y))
            return { x: floor(pos.x), y: floor(pos.y) }
        return null
    }
    const workplaceKinds = () => {
        let kinds = []
        try { kinds = Object.keys(getRegistries()?.workplaces ?? {}) } catch {}
        return kinds.length ? kinds : ['granja', 'mina', 'taller', 'puesto', 'almacen']
    }
    const registerCommand = (name, spec) => {
        try {
            const local = globalThis.__commands?.registerCommand
            if (typeof local === 'function')
                return local(name, spec)
        } catch {}
        try {
            setCurrentMod('core')
            return apiRegisterCommand(name, spec)
        } catch { return false }
    }

    registerCommand('hogar', {
        usage: '/hogar [x y]',
        description: 'Registra la cama apuntada como hogar del asentamiento más cercano (o crea Hogar independiente).',
        args: [
            { name: 'x', type: 'number', required: false },
            { name: 'y', type: 'number', required: false },
        ],
        run: (args, ctx) => {
            const tile = targetedTile(args, ctx, 0)
            if (!tile)
                return 'Apunta a una cama (o usa /hogar x y) para registrarla como hogar.'
            const blockId = idAt(map, tile.x, tile.y)
            if (blockId !== 'cama')
                return `El bloque apuntado (${blockId ?? 'aire'}) no es una cama; no se ha registrado ningún hogar.`
            const home = registerHome(tile.x, tile.y, { createIndependent: true })
            if (!home)
                return 'No se pudo registrar el hogar.'
            const settlement = settlements.find(s => s.homes.includes(home)) ?? null
            return `Hogar registrado en ${tile.x},${tile.y}` +
                `${settlement ? ` (asentamiento ${settlement.name})` : ''}` +
                `; capacidad ${capacityOf(home)}.`
        },
    })

    registerCommand('trabajo', {
        usage: '/trabajo <tipo>',
        description: 'Registra el bloque apuntado como lugar de trabajo del tipo dado.',
        args: [{ name: 'tipo', type: 'string', required: true, values: workplaceKinds() }],
        run: (args, ctx) => {
            const kinds = workplaceKinds()
            const kind = String(args?.[0] ?? '').trim().toLowerCase()
            if (!kind)
                return `Uso: /trabajo <tipo>. Tipos: ${kinds.join(', ')}.`
            if (!kinds.includes(kind))
                return `Tipo de lugar de trabajo no válido (${kind}). Tipos: ${kinds.join(', ')}.`
            const tile = targetedTile(args, ctx, 1)
            if (!tile)
                return 'Apunta a un bloque para registrarlo como lugar de trabajo.'
            const blockId = idAt(map, tile.x, tile.y)
            if (!blockId || blockId === 'air')
                return 'No hay ningún bloque apuntado; no se ha registrado ningún lugar de trabajo.'
            let settlement = settlementAt(tile.x, tile.y)
            if (!settlement)
                settlement = create({ name: 'Puesto de trabajo independiente', x: tile.x, y: tile.y })
            const wp = addWorkplace(settlement.id, { kind, x: tile.x, y: tile.y })
            if (!wp)
                return 'No se pudo registrar el lugar de trabajo.'
            return `Lugar de trabajo (${kind}) registrado en ${tile.x},${tile.y}` +
                ` (asentamiento ${settlement.name}, radio ${wp.radius}).`
        },
    })

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    try {
        document.addEventListener('visibilitychange', onVisibility)
        globalThis.addEventListener?.('pagehide', onPageHide)
    } catch {}

    const facade = {
        create, get, list, addHome, addWorkplace,
        assignHome, assignWorkplace, npcsOf, settlementAt,
        homesOf, workplacesOf, setHomeOf,
        registerBed, registerHome,
        unassignedHomes: () => unassigned.map(u => ({
            x: u.x, y: u.y, beds: u.bedTiles.length,
        })),
        save,
        dispose() {
            if (disposed)
                return
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            disposed = true
            // Crítico B (CONFIRMADO): restaurar solo si seguimos siendo el
            // handler vigente; si otro host encadenó encima (mechanisms,
            // circuits…), restaurar incondicional amputaba su handler.
            try { if (map.onSet === wrappedOnSet) map.onSet = prevOnSet } catch {}
            try {
                document.removeEventListener('visibilitychange', onVisibility)
                globalThis.removeEventListener?.('pagehide', onPageHide)
            } catch {}
            try {
                const shell = globalThis.__game?.shell
                if (shell && shell.settlements === facade)
                    delete shell.settlements
            } catch {}
        },
    }

    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.settlements)
            shell.settlements = facade
    } catch {}

    return facade
}

export default installSettlements
