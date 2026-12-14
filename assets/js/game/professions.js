"use strict"

/**
 * Profesiones vanilla, lugares de trabajo, necesidades, encargos base y
 * diálogos (Etapa V-B, owner `core`).
 *
 * Cableado del orquestador (shell/game-shell.js, junto a
 * registerVanillaAnimals):
 *
 *   import { registerVanillaProfessions } from '../game/professions.js'
 *   registerVanillaProfessions(api)   // api = mods/api.js (o __mods.api)
 *
 * Registra con la API pública (setCurrentMod('core'), patrón
 * vanilla-animals): 6 profesiones con activityFn escalonada por fases
 * (`ctx.state`), 5 lugares de trabajo, 2 necesidades, encargos base y un
 * diálogo por profesión. Precios EXACTOS del contrato §5
 * (ETAPA5_CONTRACTS.md): `give` = lo que entrega el jugador, `take` = lo
 * que entrega el habitante. La empanadilla del contrato es el ítem real
 * `empanadillas`; la herramienta del herrero es `pico-piedra` (receta real
 * de crafting.js, patrón `pico-*` del contrato). Sin bucles rentables
 * (verificado por el probe de economía): p. ej. trigo-4×8→ficha×1 y
 * ficha×2→trigo-4×4 hacen perder fichas en la ida y vuelta.
 *
 * Las actividades NUNCA crean ítems de la nada (§5): cada unidad añadida
 * sale de un bloque roto/cosechado real (dropFor / farms.harvestInto), de
 * una receta real (matchRecipe), de un horno real (adapter de
 * game/containers.js) o de un traslado entre contenedores reales
 * (transferOnce). Solo modifican bloques dentro de su workplace asignado
 * (radio de escaneo); sin workplace, esperan.
 *
 * El ctx lo construye shell/npcs (A) según el contrato §4:
 * {entity, data, npc, state, map, dt, nav, inv, containers, economy,
 * settlements, time, workplace(), home()}. Todo acceso es defensivo:
 * si falta una pieza (nav/economy/containers), la actividad degrada a
 * 'idle'/'blocked'/'failed' sin lanzar. Los adaptadores de contenedores
 * se resuelven perezosamente (ctx.containers → ctx.economy → facades del
 * shell vía __game.shell) para tolerar cualquier orden de instalación.
 */
import { BLOCKS } from "../graphics/game_assets.js"
import { idOf, dropFor } from "./blocks.js"
import { matchRecipe } from "./crafting.js"
import {
    ChestAdapter, FurnaceAdapter, graphicForId,
    normalizeStack, transferOnce,
} from "./containers.js"
import {
    registerProfession as coreRegisterProfession,
    registerWorkplace as coreRegisterWorkplace,
    registerNeed as coreRegisterNeed,
    registerQuest as coreRegisterQuest,
    registerDialogue as coreRegisterDialogue,
    setCurrentMod,
    getRegistries,
} from "../mods/api.js"

export const VANILLA_PROFESSION_IDS = [
    'vecino', 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista',
]
export const VANILLA_WORKPLACE_IDS = ['granja', 'mina', 'taller', 'puesto', 'almacen']
export const VANILLA_NEED_IDS = ['hambre', 'sueno']
export const VANILLA_QUEST_IDS = [
    'encargo-agricultor-trigo', 'encargo-comerciante-proviones',
    'encargo-minero-carbon', 'encargo-herrero-cobre', 'encargo-vecino-trigo',
]
export const VANILLA_DIALOGUE_IDS = VANILLA_PROFESSION_IDS.map(p => `dialogo-${p}`)

const floor = value => Math.floor(Number(value) || 0)
const blockAt = (map, x, y) => {
    if (!map)
        return null
    return (typeof map.getXY === 'function' ? map.getXY(x, y) : map.get?.({ x, y })) ?? null
}
const idAt = (map, x, y) => idOf(blockAt(map, x, y))

/** Conteo puro de un id en una lista de pilas {id, amount} (helper §2). */
export function countInStacks(stacks, id) {
    let total = 0
    for (const stack of stacks ?? []) {
        const norm = normalizeStack(stack)
        if (norm && norm.id === id)
            total += norm.amount
    }
    return total
}

const posOf = ctx => {
    const p = ctx?.entity?.position
    return p && Number.isFinite(p.x) && Number.isFinite(p.y)
        ? { x: floor(p.x), y: floor(p.y) } : { x: 0, y: 0 }
}
const npcOf = ctx =>
    ctx?.npc ?? ctx?.entity?.data?.npc ?? ctx?.data?.npc ?? null
const workplaceOf = ctx => {
    try { const wp = ctx?.workplace?.(); if (wp) return wp } catch {}
    return npcOf(ctx)?.workplace ?? null
}
const homeOf = ctx => {
    try { const home = ctx?.home?.(); if (home) return home } catch {}
    return npcOf(ctx)?.home ?? null
}
const uidOf = ctx => {
    const uid = ctx?.entity?.uid
    return Number.isInteger(uid) && uid > 0 ? uid : null
}

function gotoCell(ctx, x, y) {
    if (typeof ctx?.nav?.goto === 'function') {
        try { return ctx.nav.goto(x, y) } catch { return 'blocked' }
    }
    const p = posOf(ctx)
    return Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1 ? 'arrived' : 'blocked'
}

/** Shim mínimo sobre ctx.inv (forma §4 de A) con la interfaz de adaptador. */
function invShim(ctx) {
    const inv = ctx.inv
    return {
        slots: () => (inv.stacks?.() ?? []).map(s => normalizeStack(s)).filter(Boolean),
        canInsert: stack => normalizeStack(stack) ? 9999 : 0,
        insert(stack) {
            const norm = normalizeStack(stack)
            if (!norm || typeof inv.add !== 'function')
                return 0
            try {
                const added = Number(inv.add(norm.id, norm.amount))
                return Number.isFinite(added) ? Math.max(0, Math.min(norm.amount, added)) : 0
            } catch { return 0 }
        },
        extract(filter, amount = 1) {
            const id = typeof filter === 'string' ? filter : filter?.id
            const want = Math.max(0, Math.floor(Number(amount) || 0))
            if (!id || want <= 0 || typeof inv.take !== 'function')
                return null
            try { return inv.take(id, want) ? { id, amount: want } : null } catch { return null }
        },
        canExtract: (filter, amount = 1) => {
            const id = typeof filter === 'string' ? filter : filter?.id
            return !!id && typeof inv.count === 'function' && inv.count(id) >= amount
        },
        totalOf: id => (typeof inv.count === 'function' ? inv.count(id) : 0),
        measure: () => 0,
        get revision() { return 0 },
    }
}

/** Adaptador del inventario del habitante: economía (B) o shim de ctx.inv. */
function invAdapterOf(ctx) {
    try {
        const adapter = ctx?.economy?.invAdapter?.(ctx.entity)
        if (adapter && typeof adapter.slots === 'function')
            return adapter
    } catch {}
    if (ctx?.inv && typeof ctx.inv.stacks === 'function' && typeof ctx.inv.add === 'function')
        return invShim(ctx)
    return null
}

function shellOf() {
    try { return globalThis.__game?.shell ?? null } catch { return null }
}

/**
 * Adaptador de contenedor en (x,y): primero el ctx (containers de A /
 * economy.adapterAt de B), luego las facades del shell ya instaladas
 * (auto cubre cofre/horno/máquinas/transporte; chest/furnace directos
 * como respaldo). Nunca crea estado fantasma: cofre/horno solo se
 * abren si el bloque sigue siendo ese id.
 */
function adapterAt(ctx, x, y) {
    const px = floor(x), py = floor(y)
    try {
        const adapter = ctx?.containers?.adapterAt?.(px, py)
        if (adapter && typeof adapter.slots === 'function')
            return adapter
    } catch {}
    try {
        const adapter = ctx?.economy?.adapterAt?.(px, py)
        if (adapter && typeof adapter.slots === 'function')
            return adapter
    } catch {}
    const shell = shellOf()
    try {
        const adapter = shell?.auto?.adapterAt?.(px, py)
        if (adapter && typeof adapter.slots === 'function')
            return adapter
    } catch {}
    const blockId = idAt(ctx?.map, px, py)
    try {
        if (blockId === 'cofre') {
            const chest = shell?.chest?.at?.(px, py)
            if (chest)
                return new ChestAdapter(chest)
        } else if (blockId === 'horno') {
            const furnace = shell?.furnace?.at?.(px, py)
            if (furnace)
                return new FurnaceAdapter(furnace)
        }
    } catch {}
    return null
}

function farmsOf(ctx) {
    try { return ctx?.farms ?? shellOf()?.farms ?? null } catch { return null }
}

function reserveTask(ctx, key) {
    const uid = uidOf(ctx)
    if (uid == null)
        return true
    try { return ctx?.economy?.reserve?.(key, uid) !== false } catch { return true }
}
function reservedBy(ctx, key) {
    try { return ctx?.economy?.reservedBy?.(key) ?? null } catch { return null }
}
function releaseTask(ctx, state) {
    const key = state?.reservedKey
    if (!key)
        return
    state.reservedKey = null
    const uid = uidOf(ctx)
    try { ctx?.economy?.release?.(key, uid) } catch {}
}

/** Candidatos (id en `ids`) dentro del radio, orden determinista (dist,y,x). */
function scanBlocks(ctx, center, radius, ids) {
    const map = ctx?.map
    if (!map)
        return []
    const cx = floor(center?.x ?? 0), cy = floor(center?.y ?? 0)
    const r = Math.max(0, floor(radius) || 0)
    const found = []
    for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
            if (ids.has(idAt(map, x, y)))
                found.push({ x, y, dist: Math.abs(x - cx) + Math.abs(y - cy) })
        }
    }
    found.sort((a, b) => a.dist - b.dist || a.y - b.y || a.x - b.x)
    return found
}

function setBlock(ctx, x, y, id) {
    const map = ctx?.map
    if (!map || typeof map.set_map !== 'function')
        return false
    try {
        map.set_map({ x: floor(x), y: floor(y) }, graphicForId(id), 'mod')
        return true
    } catch { return false }
}

/** Deposita pilas en el cofre más cercano al workplace (o a la entidad). */
function depositIntoChest(ctx, state, ids) {
    const inv = invAdapterOf(ctx)
    if (!inv)
        return 'idle'
    const center = workplaceOf(ctx) ?? posOf(ctx)
    if (!state.depositAt) {
        const chest = scanBlocks(ctx, center, 12, new Set(['cofre']))[0]
        if (!chest)
            return 'idle'
        state.depositAt = { x: chest.x, y: chest.y }
    }
    const status = gotoCell(ctx, state.depositAt.x, state.depositAt.y)
    if (status === 'moving')
        return 'moving'
    const adapter = adapterAt(ctx, state.depositAt.x, state.depositAt.y)
    if (!adapter) {
        state.depositAt = null
        return 'idle'
    }
    for (const id of ids) {
        for (let guard = 0; guard < 8; guard++) {
            if (transferOnce(inv, adapter, id, 64) <= 0)
                break
        }
    }
    state.depositAt = null
    return 'idle'
}

function failSafe(ctx, state, error) {
    releaseTask(ctx, state)
    state.phase = null
    state.target = null
    if (state.warned !== true) {
        state.warned = true
        try { console.warn('[professions]', error?.message ?? error) } catch {}
    }
    return 'failed'
}

// ------------------------------------------------------------ actividades
function agricultorActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const inv = invAdapterOf(ctx)
        if (!inv)
            return 'idle'
        // Crítico B (CONFIRMADO): sin granja asignada NO se cosecha nada
        // (antes escaneaba radio 16 alrededor del habitante y podía
        // cosechar el trigo del jugador). Mismo patrón que minero/herrero.
        const wp0 = workplaceOf(ctx)
        if (!wp0 || wp0.kind !== 'granja') {
            releaseTask(ctx, state)
            state.target = null
            state.phase = null
            return 'idle'
        }
        // Crítico B r2 (CONFIRMADO): un target residual de otra sesión/
        // asignación NO se cosecha si quedó fuera del radio de escaneo
        // (16) de la granja actual (antes se cosechaba a cualquier distancia).
        if (state.target &&
            (Math.abs(state.target.x - wp0.x) + Math.abs(state.target.y - wp0.y) > 16)) {
            releaseTask(ctx, state)
            state.target = null
        }
        if (state.phase === 'deposit') {
            const pending = inv.totalOf('trigo-4')
            const status = depositIntoChest(ctx, state, ['trigo-4'])
            if (status === 'moving')
                return 'moving'
            if (pending > 0 && inv.totalOf('trigo-4') >= pending)
                return 'idle' // sin cofre alcanzable: conserva la cosecha
            state.phase = null
            return 'idle'
        }
        if (inv.totalOf('trigo-4') >= 8) {
            state.phase = 'deposit'
            return agricultorActivity(ctx)
        }
        if (!state.target) {
            const center = workplaceOf(ctx) ?? posOf(ctx)
            const candidates = scanBlocks(ctx, center, 16, new Set(['trigo-4']))
            const uid = uidOf(ctx)
            for (const cand of candidates) {
                const key = `task:cosechar:${cand.x},${cand.y}`
                if ((state.failedTargets?.[`${cand.x},${cand.y}`] ?? 0) >= 3)
                    continue // tesela infértil reiterada: no atascarse en ella
                const owner = reservedBy(ctx, key)
                if (owner != null && owner !== uid)
                    continue
                if (!reserveTask(ctx, key))
                    continue
                state.reservedKey = key
                state.target = { x: cand.x, y: cand.y }
                break
            }
            if (!state.target) {
                if (inv.totalOf('trigo-4') > 0) {
                    state.phase = 'deposit'
                    return agricultorActivity(ctx)
                }
                const wp = workplaceOf(ctx)
                if (wp) {
                    const status = gotoCell(ctx, wp.x, wp.y)
                    return status === 'arrived' ? 'idle' : status
                }
                return 'idle'
            }
        }
        const { x, y } = state.target
        const status = gotoCell(ctx, x, y)
        if (status === 'moving')
            return 'moving'
        const pos = posOf(ctx)
        const near = Math.abs(pos.x - x) <= 3 && Math.abs(pos.y - y) <= 3
        let harvested = false
        if (near && idAt(ctx.map, x, y) === 'trigo-4') {
            const farms = farmsOf(ctx)
            const registered = farms?.get?.(x, y) ?? null
            if (farms && registered && typeof farms.harvestInto === 'function') {
                harvested = farms.harvestInto(inv, x, y) === true
            } else if (!registered) {
                // Trigo-4 sin registro de granja (salvaje/demo): botín real
                // de dropFor, solo si cabe entero en la bolsa.
                const drop = dropFor(blockAt(ctx.map, x, y))
                const dropId = drop ? idOf(drop.type) : null
                const amount = drop?.amount ?? 1
                if (dropId && inv.canInsert?.({ id: dropId, amount }) >= amount &&
                    inv.insert({ id: dropId, amount }) >= amount) {
                    harvested = setBlock(ctx, x, y, 'air')
                }
            }
        }
        if (harvested) {
            // Replanta solo si hay semilla real en la bolsa (plantInto
            // consume seedItem o la alternativa trigo-4; nunca inventa).
            const farms = farmsOf(ctx)
            try { farms?.plantInto?.(inv, x, y - 1, 'trigo') } catch {}
            releaseTask(ctx, state)
            state.target = null
            return 'working'
        }
        state.failedTargets ??= {}
        const failKey = `${x},${y}`
        state.failedTargets[failKey] = (state.failedTargets[failKey] ?? 0) + 1
        releaseTask(ctx, state)
        state.target = null
        return 'idle'
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

const ORE_IDS = new Set(['carbon-mineral', 'hierro-mineral', 'cobre-mineral'])
function mineroActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const inv = invAdapterOf(ctx)
        const wp = workplaceOf(ctx)
        if (!inv || !wp || wp.kind !== 'mina')
            return 'idle' // sin mina asignada no rompe nada (protección §5)
        if (state.phase === 'deposit') {
            const status = depositIntoChest(ctx, state, ['carbon', 'cobre-crudo', 'hierro-crudo', 'carbon-mineral'])
            if (status === 'moving')
                return 'moving'
            state.phase = null
            state.ticks = 0
            return 'idle'
        }
        const mined = inv.totalOf('carbon') + inv.totalOf('cobre-crudo') +
            inv.totalOf('hierro-crudo') + inv.totalOf('carbon-mineral')
        if (mined >= 12) {
            state.phase = 'deposit'
            return mineroActivity(ctx)
        }
        if (!state.target) {
            const candidates = scanBlocks(ctx, wp, 12, ORE_IDS)
            const uid = uidOf(ctx)
            for (const cand of candidates) {
                const key = `task:minar:${cand.x},${cand.y}`
                const owner = reservedBy(ctx, key)
                if (owner != null && owner !== uid)
                    continue
                if (!reserveTask(ctx, key))
                    continue
                state.reservedKey = key
                state.target = { x: cand.x, y: cand.y }
                state.ticks = 0
                break
            }
            if (!state.target) {
                const status = gotoCell(ctx, wp.x, wp.y)
                return status === 'arrived' ? 'idle' : status
            }
        }
        const { x, y } = state.target
        if (!ORE_IDS.has(idAt(ctx.map, x, y))) {
            releaseTask(ctx, state)
            state.target = null
            state.ticks = 0
            return 'idle'
        }
        const status = gotoCell(ctx, x, y)
        if (status === 'moving')
            return 'moving'
        state.ticks = (state.ticks ?? 0) + 1
        if (state.ticks < 3)
            return 'working' // progreso por tile (3 pulsos de IA)
        const drop = dropFor(blockAt(ctx.map, x, y))
        const dropId = drop ? idOf(drop.type) : null
        const amount = drop?.amount ?? 1
        let ok = false
        if (dropId && inv.canInsert?.({ id: dropId, amount }) >= amount &&
            inv.insert({ id: dropId, amount }) >= amount) {
            ok = setBlock(ctx, x, y, 'air')
        }
        releaseTask(ctx, state)
        state.target = null
        state.ticks = 0
        return ok ? 'working' : 'idle'
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

/** Herramienta real (pico-piedra) solo si el matcher puro la confirma. */
function tryCraftPicoPiedra(ctx, inv) {
    if (inv.totalOf('cobblestone') < 3 || inv.totalOf('stick') < 2)
        return false
    const cobble = graphicForId('cobblestone')
    const stick = graphicForId('stick')
    const air = BLOCKS.air
    const cell = (type, amount) => ({ type, amount })
    const table = [
        [cell(cobble, 1), cell(cobble, 1), cell(cobble, 1)],
        [cell(air, 0), cell(stick, 1), cell(air, 0)],
        [cell(air, 0), cell(stick, 1), cell(air, 0)],
    ]
    let match = null
    try { match = matchRecipe(table) } catch { return false }
    if (!match || idOf(match.result?.type) !== 'pico-piedra')
        return false
    const cobbleOut = inv.extract?.({ id: 'cobblestone' }, 3)
    const stickOut = inv.extract?.({ id: 'stick' }, 2)
    if (cobbleOut?.amount >= 3 && stickOut?.amount >= 2) {
        const added = inv.insert?.({
            id: 'pico-piedra', amount: 1, durability: match.result.durability,
        }) ?? 0
        if (added >= 1)
            return true
        inv.insert?.({ id: 'cobblestone', amount: 3 })
        inv.insert?.({ id: 'stick', amount: 2 })
        return false
    }
    if (cobbleOut?.amount > 0)
        inv.insert?.({ id: 'cobblestone', amount: cobbleOut.amount })
    if (stickOut?.amount > 0)
        inv.insert?.({ id: 'stick', amount: stickOut.amount })
    return false
}

function herreroActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const inv = invAdapterOf(ctx)
        const wp = workplaceOf(ctx)
        if (!inv || !wp || wp.kind !== 'taller')
            return 'idle'
        if (!state.furnaceAt) {
            const furnace = scanBlocks(ctx, wp, 10, new Set(['horno']))[0]
            if (!furnace) {
                const status = gotoCell(ctx, wp.x, wp.y)
                return status === 'arrived' ? 'idle' : status
            }
            state.furnaceAt = { x: furnace.x, y: furnace.y }
        }
        if (!state.chestAt) {
            const chest = scanBlocks(ctx, wp, 10, new Set(['cofre']))[0]
            state.chestAt = chest ? { x: chest.x, y: chest.y } : null
        }
        const phase = state.phase ?? 'load'
        if (phase === 'load') {
            if (inv.totalOf('cobre-crudo') < 1 || (inv.totalOf('carbon') < 1 && inv.totalOf('tronco') < 1)) {
                if (!state.chestAt)
                    return 'idle'
                const status = gotoCell(ctx, state.chestAt.x, state.chestAt.y)
                if (status === 'moving')
                    return 'moving'
                const chestAd = adapterAt(ctx, state.chestAt.x, state.chestAt.y)
                if (!chestAd)
                    return 'idle'
                if (inv.totalOf('cobre-crudo') < 1)
                    transferOnce(chestAd, inv, 'cobre-crudo', 1)
                if (inv.totalOf('carbon') < 1 && inv.totalOf('tronco') < 1 &&
                    transferOnce(chestAd, inv, 'carbon', 1) <= 0)
                    transferOnce(chestAd, inv, 'tronco', 1)
                if (inv.totalOf('cobre-crudo') < 1 ||
                    (inv.totalOf('carbon') < 1 && inv.totalOf('tronco') < 1))
                    return 'idle' // sin material en el cofre: no inventa
            }
            state.phase = 'insert'
            return 'working'
        }
        if (phase === 'insert') {
            const status = gotoCell(ctx, state.furnaceAt.x, state.furnaceAt.y)
            if (status === 'moving')
                return 'moving'
            const furnaceAd = adapterAt(ctx, state.furnaceAt.x, state.furnaceAt.y)
            if (!furnaceAd)
                return 'idle'
            const fuelMin = inv.totalOf('carbon') >= 1 ? 'carbon' : 'tronco'
            if (transferOnce(inv, furnaceAd, 'cobre-crudo', 1) <= 0 ||
                transferOnce(inv, furnaceAd, fuelMin, 1) <= 0) {
                state.phase = 'load'
                return 'idle'
            }
            state.phase = 'wait'
            state.waited = 0
            return 'working'
        }
        if (phase === 'wait') {
            const furnaceAd = adapterAt(ctx, state.furnaceAt.x, state.furnaceAt.y)
            const output = furnaceAd?.slots?.()[2] ?? null
            if (output && output.id === 'lingote-cobre') {
                state.phase = 'withdraw'
                return 'working'
            }
            state.waited = (state.waited ?? 0) + 1
            if (state.waited > 1200) {
                state.phase = 'withdraw' // horno sin receta vigente: no se atasca
                state.waited = 0
            }
            return 'working'
        }
        if (phase === 'withdraw') {
            const status = gotoCell(ctx, state.furnaceAt.x, state.furnaceAt.y)
            if (status === 'moving')
                return 'moving'
            const furnaceAd = adapterAt(ctx, state.furnaceAt.x, state.furnaceAt.y)
            if (furnaceAd) {
                const got = furnaceAd.extract?.({ id: 'lingote-cobre' }, 1)
                if (got?.amount >= 1)
                    inv.insert?.({ id: 'lingote-cobre', amount: got.amount })
            }
            state.phase = 'craft'
            return 'working'
        }
        if (phase === 'craft') {
            if (!state.craftTried) {
                state.craftTried = true
                tryCraftPicoPiedra(ctx, inv)
            }
            state.phase = 'deposit'
            return 'working'
        }
        // deposit
        const status = depositIntoChest(ctx, state, ['lingote-cobre', 'pico-piedra'])
        if (status === 'moving')
            return 'moving'
        state.phase = 'load'
        state.craftTried = false
        state.waited = 0
        return 'idle'
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

function comercianteActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const wp = workplaceOf(ctx)
        if (!wp || wp.kind !== 'puesto')
            return 'idle'
        state.restockEvery = (state.restockEvery ?? 0) + 1
        if (state.restockEvery >= 20) {
            state.restockEvery = 0
            try { ctx?.economy?.restock?.(ctx.entity) } catch {}
        }
        const status = gotoCell(ctx, wp.x, wp.y)
        return status === 'arrived' ? 'idle' : status
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

function transportistaActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const wp = workplaceOf(ctx)
        if (!wp)
            return 'idle'
        const center = wp
        if (!state.srcAt || !state.dstAt) {
            const spots = scanBlocks(ctx, center, 16, new Set(['cofre', 'horno', 'tolva']))
            const usable = []
            for (const spot of spots) {
                const adapter = adapterAt(ctx, spot.x, spot.y)
                if (adapter)
                    usable.push({ ...spot, adapter })
            }
            if (usable.length < 2)
                return 'idle'
            const withStock = usable.find(u => u.adapter.totalOf?.('__nada__') !== undefined &&
                u.adapter.slots?.().some(s => s))
            const src = withStock ?? usable[0]
            const dst = usable.find(u => !(u.x === src.x && u.y === src.y)) ?? usable[1]
            state.srcAt = { x: src.x, y: src.y }
            state.dstAt = { x: dst.x, y: dst.y }
            const key = `task:transporte:${src.x},${src.y}>${dst.x},${dst.y}`
            const uid = uidOf(ctx)
            const owner = reservedBy(ctx, key)
            if (owner != null && owner !== uid) {
                state.srcAt = null
                state.dstAt = null
                return 'idle'
            }
            if (!reserveTask(ctx, key)) {
                state.srcAt = null
                state.dstAt = null
                return 'idle'
            }
            state.reservedKey = key
        }
        const status = gotoCell(ctx, state.srcAt.x, state.srcAt.y)
        if (status === 'moving')
            return 'moving'
        const srcAd = adapterAt(ctx, state.srcAt.x, state.srcAt.y)
        const dstAd = adapterAt(ctx, state.dstAt.x, state.dstAt.y)
        if (!srcAd || !dstAd || srcAd === dstAd) {
            releaseTask(ctx, state)
            state.srcAt = null
            state.dstAt = null
            return 'idle'
        }
        const moved = transferOnce(srcAd, dstAd, null, 1)
        if (moved <= 0) {
            releaseTask(ctx, state)
            state.srcAt = null
            state.dstAt = null
            return 'idle'
        }
        return 'working'
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

function vecinoActivity(ctx) {
    const state = ctx.state ?? (ctx.state = {})
    try {
        const center = homeOf(ctx) ?? workplaceOf(ctx) ?? posOf(ctx)
        if (!state.target) {
            const npc = npcOf(ctx)
            const seedBase = (npc?.routineSeed ?? 0) + (ctx.entity?.uid ?? 0) * 31
            const n = (state.wanderCount = (state.wanderCount ?? 0) + 1)
            const mixed = Math.imul(seedBase + n * 2654435761, 1103515245) >>> 0
            const dx = (mixed % 13) - 6
            const dy = Math.floor(mixed / 13) % 3
            state.target = { x: center.x + dx, y: center.y + dy }
            state.idleTicks = 0
        }
        const status = gotoCell(ctx, state.target.x, state.target.y)
        if (status === 'moving')
            return 'moving'
        if (status === 'arrived') {
            state.idleTicks = (state.idleTicks ?? 0) + 1
            if (state.idleTicks >= 4) {
                state.target = null
                state.idleTicks = 0
            }
            return 'idle'
        }
        // blocked/failed/sin nav: no caminar contra la pared para siempre.
        state.target = null
        return 'idle'
    } catch (error) {
        return failSafe(ctx, state, error)
    }
}

// --------------------------------------------------------------- diálogos
function dialogueFor(profession, opener, flavor) {
    return (ctx = {}) => {
        const npc = npcOf(ctx) ?? {}
        const name = typeof npc.name === 'string' && npc.name ? npc.name : 'Vecino'
        const lines = [`Hola, soy ${name}. ${opener}`]
        const needs = npc.needs ?? {}
        if (needs.hunger > 0.75)
            lines.push('Tengo un hambre terrible; una empanadilla me vendría de perlas.')
        if (needs.sleep > 0.75)
            lines.push('Estoy muerto de sueño; en cuanto pueda me voy a la cama.')
        if (npc.workplace)
            lines.push(`Ahora trabajo en ${npc.workplace.kind}.`)
        else if (profession !== 'vecino')
            lines.push('Busco un lugar de trabajo donde ganarme la vida.')
        if (npc.quest?.state === 'active')
            lines.push('Sigue pendiente el encargo que te pedí.')
        let offers = 0
        try { offers = ctx.offers?.length ?? ctx.economy?.offersFor?.(ctx.entity)?.length ?? 0 } catch {}
        if (offers > 0)
            lines.push(flavor)
        return lines
    }
}

const PROFEESION_DEFS = [
    {
        id: 'vecino', name: 'Vecino', workplaceKind: null,
        activities: vecinoActivity, tools: [], materials: [],
        trades: [],
        dialogue: dialogueFor('vecino',
            'Vivo aquí y ayudo en lo que haga falta.', 'Si quieres comerciar, pregunta a quien tenga puesto.'),
    },
    {
        id: 'agricultor', name: 'Agricultor', workplaceKind: 'granja',
        activities: agricultorActivity, tools: ['azada'], materials: [],
        trades: [
            { id: 'agricultor-trigo-ficha', give: [{ id: 'trigo-4', amount: 8 }], take: [{ id: 'ficha', amount: 1 }], stock: 4, maxStock: 8 },
            { id: 'agricultor-trigo-papa', give: [{ id: 'trigo', amount: 3 }], take: [{ id: 'papa', amount: 1 }], stock: 8, maxStock: 16 },
        ],
        dialogue: dialogueFor('agricultor',
            'Cultivo el trigo de la granja.', 'Tráeme trigo maduro y te pago con una ficha.'),
    },
    {
        id: 'minero', name: 'Minero', workplaceKind: 'mina',
        activities: mineroActivity, tools: ['pico', 'pico-piedra', 'pico-hierro'], materials: [],
        trades: [
            { id: 'minero-carbon-ficha', give: [{ id: 'carbon-mineral', amount: 3 }], take: [{ id: 'ficha', amount: 1 }], stock: 4, maxStock: 8 },
            { id: 'minero-cobre-ficha', give: [{ id: 'cobre-crudo', amount: 2 }], take: [{ id: 'ficha', amount: 1 }], stock: 4, maxStock: 8 },
            { id: 'minero-ficha-antorcha', give: [{ id: 'ficha', amount: 3 }], take: [{ id: 'antorcha', amount: 2 }], stock: 4, maxStock: 8 },
        ],
        dialogue: dialogueFor('minero',
            'Bajo a la mina a por menas.', 'Si me traes carbón o cobre crudo, pago una ficha.'),
    },
    {
        id: 'herrero', name: 'Herrero', workplaceKind: 'taller',
        activities: herreroActivity, tools: ['pico-piedra'], materials: [],
        trades: [
            { id: 'herrero-ficha-pico', give: [{ id: 'ficha', amount: 5 }], take: [{ id: 'pico-piedra', amount: 1 }], stock: 2, maxStock: 4 },
            { id: 'herrero-cobre-ficha', give: [{ id: 'cobre-mineral', amount: 2 }], take: [{ id: 'ficha', amount: 1 }], stock: 4, maxStock: 8 },
        ],
        dialogue: dialogueFor('herrero',
            'Fundición y herramientas en el taller.', 'Por cinco fichas te hago un pico de piedra.'),
    },
    {
        id: 'comerciante', name: 'Comerciante', workplaceKind: 'puesto',
        activities: comercianteActivity, tools: [], materials: [],
        trades: [
            { id: 'comerciante-papa-ficha', give: [{ id: 'papa', amount: 6 }], take: [{ id: 'ficha', amount: 1 }], stock: 8, maxStock: 16 },
            { id: 'comerciante-trigo-ficha', give: [{ id: 'trigo-4', amount: 8 }], take: [{ id: 'ficha', amount: 1 }], stock: 8, maxStock: 16 },
            { id: 'comerciante-empanadilla-ficha', give: [{ id: 'empanadillas', amount: 1 }], take: [{ id: 'ficha', amount: 2 }], stock: 8, maxStock: 16 },
            { id: 'comerciante-ficha-empanadilla', give: [{ id: 'ficha', amount: 4 }], take: [{ id: 'empanadillas', amount: 1 }], stock: 8, maxStock: 16 },
            { id: 'comerciante-ficha-trigo', give: [{ id: 'ficha', amount: 2 }], take: [{ id: 'trigo-4', amount: 4 }], stock: 8, maxStock: 16 },
            { id: 'comerciante-ficha-papa', give: [{ id: 'ficha', amount: 1 }], take: [{ id: 'papa', amount: 3 }], stock: 8, maxStock: 16 },
        ],
        dialogue: dialogueFor('comerciante',
            'Tengo un puesto con provisiones.', 'Mira mis precios: compro y vendo, con calma.'),
    },
    {
        id: 'transportista', name: 'Transportista', workplaceKind: 'almacen',
        activities: transportistaActivity, tools: [], materials: [],
        trades: [],
        dialogue: dialogueFor('transportista',
            'Muevo la mercancía entre almacenes y cofres.', 'Si algo necesita ir de un sitio a otro, yo lo llevo.'),
    },
]

const WORKPLACE_DEFS = [
    { id: 'granja', name: 'Granja', blocks: ['labrada', 'labrada-humeda', 'trigo', 'trigo-2', 'trigo-3', 'trigo-4', 'agua', 'segadora', 'tierra', 'pasto'] },
    { id: 'mina', name: 'Mina', blocks: ['carbon-mineral', 'hierro-mineral', 'cobre-mineral', 'cobblestone', 'antorcha'] },
    { id: 'taller', name: 'Taller', blocks: ['trabajo', 'horno', 'fabrica'] },
    { id: 'puesto', name: 'Puesto', blocks: ['cofre', 'trabajo', 'antorcha'] },
    { id: 'almacen', name: 'Almacén', blocks: ['cofre', 'tolva', 'conducto', 'clasificador', 'segadora', 'fabrica'] },
]

const NEED_DEFS = [
    { id: 'hambre', name: 'Hambre', decayPerSecond: 0.004, foods: ['empanadillas', 'papa-cocida', 'papa', 'huevo-cocido'] },
    { id: 'sueno', name: 'Sueño', decayPerSecond: 0.002, foods: [] },
]

const QUEST_DEFS = [
    {
        id: 'encargo-agricultor-trigo', profession: 'agricultor',
        deliver: [{ id: 'trigo-4', amount: 8 }], reward: [{ id: 'ficha', amount: 1 }],
        text: 'Tráeme 8 de trigo maduro de la granja.',
    },
    {
        id: 'encargo-comerciante-proviones', profession: 'comerciante',
        deliver: [{ id: 'papa', amount: 6 }], reward: [{ id: 'ficha', amount: 2 }],
        text: 'Necesito 6 patatas para el puesto; pago 2 fichas.',
    },
    {
        id: 'encargo-minero-carbon', profession: 'minero',
        deliver: [{ id: 'carbon-mineral', amount: 3 }], reward: [{ id: 'ficha', amount: 2 }],
        text: 'Baja a la mina y tráeme 3 de carbón mineral.',
    },
    {
        id: 'encargo-herrero-cobre', profession: 'herrero',
        deliver: [{ id: 'cobre-crudo', amount: 2 }], reward: [{ id: 'ficha', amount: 2 }],
        text: 'Tráeme 2 de cobre crudo para fundir.',
    },
    {
        id: 'encargo-vecino-trigo', profession: 'vecino',
        deliver: [{ id: 'trigo-4', amount: 4 }], reward: [{ id: 'papa', amount: 2 }],
        text: '¿Me traes 4 de trigo maduro? Te doy 2 patatas.',
    },
]

export function registerVanillaProfessions(apiArg = null) {
    const pick = (name, coreFn) =>
        (typeof apiArg?.[name] === 'function' ? apiArg[name] : coreFn)
    const registerProfession = pick('registerProfession', coreRegisterProfession)
    const registerWorkplace = pick('registerWorkplace', coreRegisterWorkplace)
    const registerNeed = pick('registerNeed', coreRegisterNeed)
    const registerQuest = pick('registerQuest', coreRegisterQuest)
    const registerDialogue = pick('registerDialogue', coreRegisterDialogue)
    setCurrentMod('core')

    const result = {
        professions: [], workplaces: [], needs: [], quests: [], dialogues: [],
        already: false,
    }
    let registries = null
    try { registries = getRegistries() } catch {}
    const existingProfessions = registries?.professions ?? {}
    const existingWorkplaces = registries?.workplaces ?? {}
    const existingNeeds = registries?.needs ?? {}
    const existingQuests = registries?.quests ?? {}
    const existingDialogues = registries?.dialogues ?? {}

    for (const def of NEED_DEFS) {
        if (existingNeeds[def.id]) { result.needs.push(def.id); continue }
        if (registerNeed({ ...def }))
            result.needs.push(def.id)
    }
    for (const def of WORKPLACE_DEFS) {
        if (existingWorkplaces[def.id]) { result.workplaces.push(def.id); continue }
        if (registerWorkplace({ ...def }))
            result.workplaces.push(def.id)
    }
    for (const def of QUEST_DEFS) {
        if (existingQuests[def.id]) { result.quests.push(def.id); continue }
        if (registerQuest({ ...def }))
            result.quests.push(def.id)
    }
    for (const def of PROFEESION_DEFS) {
        if (existingDialogues[`dialogo-${def.id}`]) {
            result.dialogues.push(`dialogo-${def.id}`)
        } else if (registerDialogue({
            id: `dialogo-${def.id}`, profession: def.id, lines: def.dialogue,
        })) {
            result.dialogues.push(`dialogo-${def.id}`)
        }
    }
    let registeredAny = false
    for (const def of PROFEESION_DEFS) {
        if (existingProfessions[def.id]) {
            result.professions.push(def.id)
            continue
        }
        if (registerProfession({
            id: def.id, name: def.name, workplaceKind: def.workplaceKind,
            activities: def.activities, tools: [...def.tools],
            materials: [...def.materials],
            trades: def.trades.map(t => ({ ...t })),
            accessory: def.id,
        })) {
            result.professions.push(def.id)
            registeredAny = true
        }
    }
    result.already = !registeredAny && VANILLA_PROFESSION_IDS
        .every(id => Boolean(existingProfessions[id]))
    setCurrentMod('core')
    return result
}

export default registerVanillaProfessions
