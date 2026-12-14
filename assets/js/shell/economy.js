"use strict"

/**
 * Economía de habitantes (Etapa V-B, contrato §5): trueques atómicos,
 * inventario de habitante sobre BufferAdapter sincronizado a
 * `data.npc.inventory`, reservas de tareas en memoria, encargos con
 * cooldown y reposición desde el cofre asignado.
 *
 * Facade `__game.shell.economy`:
 * `{offersFor(inst), executeTrade(uid, offerKey, payer), invAdapter(inst),
 * reserve(key, uid), release(key, uid), reservedBy(key), questFor(inst),
 * acceptQuest(inst), turnInQuest(inst, payer?), initStock(inst),
 * restock(inst), openTrade(inst)}` (+ extras `adapterAt`, `closeTrade`,
 * `pruneReservations`, `dispose`). El pagador por defecto es el jugador
 * (deps.player); puede pasarse el inventario del jugador o un adaptador
 * de contenedor (slots/insert/extract/...).
 *
 * Atomicidad de verdad: se SIMULAN ambos lados sobre copias (extraer lo
 * que entrego y lo que recibo y comprobar hueco tras el intercambio);
 * solo si la simulación pasa se mueve con transferOnce, registrando lo
 * movido para revertir en orden inverso si algo falla. El stock solo
 * baja tras el éxito; sin éxito no se consume nada.
 *
 * Las ofertas salen de los trades embebidos en la profesión registrada
 * (game/professions.js) más los trades globales del registro cuya
 * profesión casa (o null), deduplicados por id. Un trueque exige además
 * que el habitante tenga físicamente las pilas `take` en su bolsa:
 * `restock` las retira del cofre de su puesto/almacén/taller asignado
 * (o del almacén de su asentamiento); nunca aparecen de la nada.
 *
 * Builders demo exportados para los mundos `demo-*` del orquestador:
 * `installDemoAgricultor(ctx)`, `installDemoComercio(ctx)`,
 * `installDemoHerreria(ctx)` devuelven el uid del habitante creado
 * (o null si falta el tipo de entidad `patatero`/facade de npcs de A).
 * Colocan bloques con origen 'mod' (fixtures, como debug-world).
 */
import { getRegistries, onChange } from "../mods/api.js"
import { idOf } from "../game/blocks.js"
import {
    BufferAdapter, ChestAdapter, FurnaceAdapter, InventoryAdapter,
    graphicForId, normalizeStack, transferOnce, transferTransit,
} from "../game/containers.js"
import { registerVanillaProfessions } from "../game/professions.js"
import { TradeView } from "../ui/TradeView.js"

const QUEST_COOLDOWN_MS = 60000
const NPC_SLOTS = 27
const ID_PATTERN = /^[a-z0-9-]+$/

const floor = value => Math.floor(Number(value) || 0)
const cloneStacks = stacks =>
    (stacks ?? []).map(s => normalizeStack(s)).filter(Boolean)
const blockAt = (map, x, y) =>
    (typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })) ?? null
const idAt = (map, x, y) => idOf(blockAt(map, x, y))

function ensureNpc(inst) {
    if (!inst || typeof inst !== 'object')
        return null
    inst.data ??= {}
    if (!inst.data.npc || typeof inst.data.npc !== 'object')
        inst.data.npc = {}
    const npc = inst.data.npc
    npc.species ??= 'patatero'
    npc.profession ??= inst.data.profession ?? null
    npc.name ??= inst.data.name ?? null
    npc.variant ??= null
    npc.home ??= null
    npc.workplace ??= null
    npc.settlementId ??= null
    npc.needs ??= { hunger: 0, sleep: 0, safety: 0 }
    if (!Array.isArray(npc.inventory))
        npc.inventory = []
    npc.inventory = cloneStacks(npc.inventory)
    npc.tradeStock ??= {}
    if (typeof npc.tradeStock !== 'object' || Array.isArray(npc.tradeStock))
        npc.tradeStock = {}
    npc.quest ??= null
    npc.relations ??= { player: 0 }
    if (!Array.isArray(npc.knownUids))
        npc.knownUids = []
    npc.routineSeed ??= Math.imul(Number(inst.uid) || 1, 7919)
    return npc
}

/**
 * Adaptador de la bolsa del habitante: un BufferAdapter de 27 ranuras
 * sincronizado en ambos sentidos con `data.npc.inventory` (pilas
 * normalizadas {id, amount, durability?, meta?}).
 */
export class NpcInventoryAdapter extends BufferAdapter {
    constructor(inst) {
        super({ slotCount: NPC_SLOTS })
        this.inst = inst
        this._lastJson = null
        this._syncing = false
        this.syncFromData()
    }

    syncFromData() {
        const npc = ensureNpc(this.inst)
        if (!npc)
            return
        const stacks = cloneStacks(npc.inventory)
        const json = JSON.stringify(stacks)
        if (json === this._lastJson)
            return
        this._syncing = true
        try { super.deserialize(stacks) } finally { this._syncing = false }
        this._lastJson = json
    }

    syncToData() {
        if (this._syncing)
            return
        const npc = ensureNpc(this.inst)
        if (!npc)
            return
        const stacks = super.slots().filter(Boolean).map(stack => {
            const out = { id: stack.id, amount: stack.amount }
            if (stack.durability != null)
                out.durability = stack.durability
            if (stack.meta != null)
                out.meta = JSON.parse(JSON.stringify(stack.meta))
            return out
        })
        npc.inventory = stacks
        this._lastJson = JSON.stringify(cloneStacks(stacks))
    }

    slots() { this.syncFromData(); return super.slots() }
    canInsert(stack) { this.syncFromData(); return super.canInsert(stack) }
    totalOf(id) { this.syncFromData(); return super.totalOf(id) }
    measure() { this.syncFromData(); return super.measure() }

    get revision() { return super.revision }

    insert(stack) {
        this.syncFromData()
        const moved = super.insert(stack)
        if (moved > 0)
            this.syncToData()
        return moved
    }

    extract(filter, amount = 1) {
        this.syncFromData()
        const got = super.extract(filter, amount)
        if (got)
            this.syncToData()
        return got
    }

    clear() {
        super.clear()
        this.syncToData()
    }

    deserialize(data) {
        const result = super.deserialize(data)
        if (!this._syncing)
            this.syncToData()
        return result
    }
}

function hashSeed(text) {
    let hash = 2166136261
    for (const ch of String(text)) {
        hash ^= ch.codePointAt(0)
        hash = Math.imul(hash, 16777619)
    }
    return hash >>> 0
}

export function installEconomy(deps = {}) {
    const shellOf = () => {
        try { return globalThis.__game?.shell ?? null } catch { return null }
    }
    const playerOf = () =>
        deps.player ?? shellOf()?.player ?? globalThis.__game?.frame?.player ?? null
    const mapOf = () => deps.map ?? shellOf()?.map ?? null
    const entitiesOf = () => deps.entities ?? shellOf()?.entities ?? null
    const npcsOf = () => deps.npcs ?? shellOf()?.npcs ?? null
    const settlementsOf = () => deps.settlements ?? shellOf()?.settlements ?? null
    const overlayOf = () =>
        deps.overlay ?? deps.camera?.overlay ?? shellOf()?.camera?.overlay ?? null

    try { registerVanillaProfessions() } catch {}

    const reservations = new Map()
    const adapterCache = new Map()
    let tradeView = null
    let disposed = false

    const resolveInst = uidOrInst => {
        if (uidOrInst && typeof uidOrInst === 'object')
            return uidOrInst
        const uid = Number(uidOrInst)
        if (!Number.isInteger(uid))
            return null
        try {
            return entitiesOf()?.get?.(uid) ?? entitiesOf()?.host?.get?.(uid) ??
                npcsOf()?.get?.(uid) ?? null
        } catch { return null }
    }
    const uidOf = uidOrInst => {
        if (uidOrInst && typeof uidOrInst === 'object') {
            const uid = Number(uidOrInst.uid)
            return Number.isInteger(uid) && uid > 0 ? uid : null
        }
        const uid = Number(uidOrInst)
        return Number.isInteger(uid) && uid > 0 ? uid : null
    }

    // ------------------------------------------------------------ adaptadores
    function adapterAt(x, y) {
        const px = floor(x), py = floor(y)
        const map = mapOf()
        const blockId = map ? idAt(map, px, py) : null
        try {
            const auto = deps.auto ?? shellOf()?.auto
            const adapter = auto?.adapterAt?.(px, py)
            if (adapter && typeof adapter.slots === 'function')
                return adapter
        } catch {}
        try {
            const machines = deps.machines ?? shellOf()?.machines
            const adapter = machines?.adapterAt?.(px, py) ??
                machines?.stateAt?.(px, py)?.adapter ?? null
            if (adapter && typeof adapter.slots === 'function')
                return adapter
        } catch {}
        try {
            if (blockId === 'cofre') {
                const chests = deps.chests ?? shellOf()?.chest
                const chest = chests?.at?.(px, py) ?? null
                if (chest)
                    return new ChestAdapter(chest)
            } else if (blockId === 'horno') {
                const furnaces = deps.furnaces ?? shellOf()?.furnace
                const furnace = furnaces?.at?.(px, py) ?? null
                if (furnace)
                    return new FurnaceAdapter(furnace)
            }
        } catch {}
        return null
    }

    function invAdapter(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return null
        ensureNpc(resolved)
        const key = uidOf(resolved) ?? resolved
        let adapter = adapterCache.get(key) ?? null
        if (!adapter || adapter.inst !== resolved) {
            adapter = new NpcInventoryAdapter(resolved)
            adapterCache.set(key, adapter)
        } else {
            adapter.syncFromData()
        }
        return adapter
    }

    function payerAdapter(payer) {
        if (payer && typeof payer.slots === 'function' &&
            typeof payer.insert === 'function' && typeof payer.extract === 'function')
            return payer
        if (payer && typeof payer === 'object') {
            if (payer.data !== undefined || typeof payer.add_item === 'function')
                return new InventoryAdapter(payer)
            if (payer.data?.npc || Number.isInteger(payer.uid))
                return invAdapter(payer)
        }
        const inventory = deps.inventory ?? playerOf()?.inventory ?? null
        return inventory ? new InventoryAdapter(inventory) : null
    }

    // ---------------------------------------------------------------- trades
    function registries() {
        try { return getRegistries() ?? {} } catch { return {} }
    }
    function tradeDefsFor(npc) {
        const regs = registries()
        const profession = npc?.profession ?? null
        const byId = new Map()
        const profDef = profession ? regs.professions?.[profession] : null
        for (const trade of profDef?.trades ?? []) {
            if (trade?.id && !byId.has(trade.id))
                byId.set(trade.id, { ...trade, profession: trade.profession ?? profession })
        }
        for (const trade of Object.values(regs.trades ?? {})) {
            if (!trade?.id)
                continue
            if (trade.profession != null && trade.profession !== profession)
                continue
            if (!byId.has(trade.id))
                byId.set(trade.id, trade)
        }
        return [...byId.values()]
    }
    const stockLeftOf = (def, npc) =>
        def.infinite ? null
            : (npc.tradeStock?.[def.id] ?? def.stock ?? def.maxStock ?? 0)

    function offersFor(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return []
        const npc = ensureNpc(resolved)
        const npcAdapter = invAdapter(resolved)
        return tradeDefsFor(npc).map(def => {
            const stockLeft = stockLeftOf(def, npc)
            let available = true
            let reason = null
            if (!def.infinite && !(stockLeft > 0)) {
                available = false
                reason = 'Sin existencias'
            } else if (npcAdapter) {
                for (const stack of def.take) {
                    if (npcAdapter.totalOf(stack.id) < stack.amount) {
                        available = false
                        reason = `No le queda ${stack.id} en su bolsa`
                        break
                    }
                }
            }
            if (available && typeof def.condition === 'function') {
                try {
                    if (def.condition({ inst: resolved, npc, economy: facade, trade: def }) === false) {
                        available = false
                        reason = 'No disponible ahora'
                    }
                } catch {
                    available = false
                    reason = 'No disponible ahora'
                }
            }
            return {
                key: def.id, tradeId: def.id,
                give: cloneStacks(def.give), take: cloneStacks(def.take),
                stockLeft: def.infinite ? null : stockLeft,
                infinite: def.infinite === true,
                available, reason,
            }
        })
    }

    // ------------------------------------------------------------- swap atómico
    function cloneAdapter(adapter) {
        const slots = adapter.slots()
        const copy = new BufferAdapter({ slotCount: Math.max(1, slots.length) })
        copy.deserialize(slots)
        return copy
    }

    function simulateSwap(payAd, npcAd, give, take) {
        const pSim = cloneAdapter(payAd)
        const nSim = cloneAdapter(npcAd)
        for (const stack of give) {
            const got = pSim.extract(
                { id: stack.id, durability: stack.durability, meta: stack.meta }, stack.amount)
            if (!got || got.amount < stack.amount)
                return { ok: false, reason: `Te falta ${stack.id}` }
        }
        for (const stack of take) {
            const got = nSim.extract(
                { id: stack.id, durability: stack.durability, meta: stack.meta }, stack.amount)
            if (!got || got.amount < stack.amount)
                return { ok: false, reason: `No le queda ${stack.id} en su bolsa` }
        }
        for (const stack of give) {
            if (nSim.insert(stack) < stack.amount)
                return { ok: false, reason: 'No hay hueco en su bolsa' }
        }
        for (const stack of take) {
            if (pSim.insert(stack) < stack.amount)
                return { ok: false, reason: 'No tienes hueco en tu bolsa' }
        }
        return { ok: true }
    }

    function exactFilter(stack) {
        return { id: stack.id, durability: stack.durability, meta: stack.meta }
    }

    /** Mueve give (pagador→habitante) y take (habitante→pagador), o revierte todo. */
    function doSwap(payAd, npcAd, give, take) {
        const movedGive = []
        const movedTake = []
        const rollback = () => {
            for (const { stack, amount } of [...movedTake].reverse()) {
                if (amount <= 0)
                    continue
                let left = amount - transferOnce(
                    payAd, npcAd, exactFilter(stack), amount)
                if (left > 0) {
                    const back = payAd.extract?.(exactFilter(stack), left)
                    if (back)
                        npcAd.insert?.(back)
                }
            }
            for (const { stack, amount } of [...movedGive].reverse()) {
                if (amount <= 0)
                    continue
                let left = amount - transferOnce(
                    npcAd, payAd, exactFilter(stack), amount)
                if (left > 0) {
                    const back = npcAd.extract?.(exactFilter(stack), left)
                    if (back)
                        payAd.insert?.(back)
                }
            }
        }
        try {
            for (const stack of give) {
                const moved = transferOnce(payAd, npcAd, exactFilter(stack), stack.amount)
                movedGive.push({ stack, amount: moved })
                if (moved < stack.amount) {
                    rollback()
                    return false
                }
            }
            for (const stack of take) {
                const moved = transferOnce(npcAd, payAd, exactFilter(stack), stack.amount)
                movedTake.push({ stack, amount: moved })
                if (moved < stack.amount) {
                    rollback()
                    return false
                }
            }
        } catch {
            rollback()
            return false
        }
        return true
    }

    function executeTrade(uidOrInst, offerKey, payer = undefined) {
        const inst = resolveInst(uidOrInst)
        if (!inst)
            return { ok: false, reason: 'habitante no encontrado' }
        const npc = ensureNpc(inst)
        const def = tradeDefsFor(npc).find(t => t.id === offerKey) ?? null
        if (!def)
            return { ok: false, reason: 'oferta no encontrada' }
        if (typeof def.condition === 'function') {
            try {
                if (def.condition({ inst, npc, economy: facade, trade: def }) === false)
                    return { ok: false, reason: 'No disponible ahora' }
            } catch {
                return { ok: false, reason: 'No disponible ahora' }
            }
        }
        if (!def.infinite && !(stockLeftOf(def, npc) > 0))
            return { ok: false, reason: 'Sin existencias' }
        const payAd = payerAdapter(payer)
        if (!payAd)
            return { ok: false, reason: 'sin bolsa del pagador' }
        const npcAd = invAdapter(inst)
        if (!npcAd)
            return { ok: false, reason: 'habitante sin bolsa' }
        const give = cloneStacks(def.give)
        const take = cloneStacks(def.take)
        const sim = simulateSwap(payAd, npcAd, give, take)
        if (!sim.ok)
            return sim
        if (!doSwap(payAd, npcAd, give, take))
            return { ok: false, reason: 'el intercambio no pudo completarse; nada se ha movido' }
        if (!def.infinite) {
            npc.tradeStock ??= {}
            npc.tradeStock[def.id] = Math.max(0, stockLeftOf(def, npc) - 1)
        }
        return {
            ok: true, key: def.id, tradeId: def.id,
            give, take,
        }
    }

    // ---------------------------------------------------------------- reservas
    function ownerAlive(uid) {
        const entities = entitiesOf()
        const npcs = npcsOf()
        if (!entities && !npcs)
            return true // sin host resoluble: se respeta la reserva
        try {
            if (entities?.get?.(uid) ?? entities?.host?.get?.(uid))
                return true
        } catch {}
        try {
            if (npcs && typeof npcs.isSuspended === 'function' && npcs.isSuspended(uid) === true)
                return false
            if (npcs?.get?.(uid) && entities)
                return false // suspendida (hay host activo pero no está en él)
        } catch {}
        // Sin instancia activa en el host: desaparecida o suspendida → libre.
        return false
    }

    function pruneReservations() {
        let pruned = 0
        for (const [key, uid] of [...reservations]) {
            if (!ownerAlive(uid)) {
                reservations.delete(key)
                pruned++
            }
        }
        return pruned
    }

    function reserve(key, uidOrInst) {
        if (typeof key !== 'string' || !key)
            return false
        const uid = uidOf(uidOrInst)
        if (uid == null)
            return false
        const owner = reservations.get(key) ?? null
        if (owner != null && owner !== uid) {
            if (ownerAlive(owner))
                return false
            reservations.delete(key)
        }
        reservations.set(key, uid)
        return true
    }

    function release(key, uidOrInst) {
        const uid = uidOf(uidOrInst)
        if (reservations.get(key) === uid) {
            reservations.delete(key)
            return true
        }
        return false
    }

    function reservedBy(key) {
        const owner = reservations.get(key) ?? null
        if (owner != null && !ownerAlive(owner)) {
            reservations.delete(key)
            return null
        }
        return owner
    }

    // ---------------------------------------------------------------- encargos
    function questDef(id) {
        try { return getRegistries()?.quests?.[id] ?? null } catch { return null }
    }
    function questDescriptor(def, state, npc) {
        return {
            id: def.id, questId: def.id, profession: def.profession ?? null,
            deliver: cloneStacks(def.deliver), reward: cloneStacks(def.reward),
            text: def.text ?? null, state,
            giverUid: npc.quest?.giverUid ?? null,
        }
    }
    function pickQuestDef(npc) {
        const quests = Object.values(registries().quests ?? {})
        return quests.find(q => q.profession === npc.profession) ??
            quests.find(q => q.profession == null) ?? null
    }

    function questFor(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return null
        const npc = ensureNpc(resolved)
        const current = npc.quest
        if (current && typeof current === 'object') {
            const def = questDef(current.id)
            if (def && current.state === 'active')
                return questDescriptor(def, 'active', npc)
            if (def && current.state === 'offered')
                return questDescriptor(def, 'offered', npc)
            if (current.state === 'done' && Date.now() < (Number(current.cooldownUntil) || 0))
                return null
        }
        const def = pickQuestDef(npc)
        if (!def)
            return null
        npc.quest = { id: def.id, state: 'offered', giverUid: uidOf(resolved) }
        return questDescriptor(def, 'offered', npc)
    }

    function acceptQuest(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return { ok: false, reason: 'habitante no encontrado' }
        const npc = ensureNpc(resolved)
        if (npc.quest?.state === 'active') {
            const def = questDef(npc.quest.id)
            return {
                ok: true, already: true,
                quest: def ? questDescriptor(def, 'active', npc) : null,
            }
        }
        if (npc.quest?.state === 'done' && Date.now() < (Number(npc.quest.cooldownUntil) || 0))
            return { ok: false, reason: 'encargo en enfriamiento', cooldownUntil: npc.quest.cooldownUntil }
        const offered = questFor(resolved)
        if (!offered)
            return { ok: false, reason: 'sin encargo disponible' }
        npc.quest = {
            id: offered.id, state: 'active',
            giverUid: uidOf(resolved), acceptedAt: Date.now(),
        }
        return { ok: true, quest: questDescriptor(questDef(offered.id), 'active', npc) }
    }

    function turnInQuest(inst, payer = undefined) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return { ok: false, reason: 'habitante no encontrado' }
        const npc = ensureNpc(resolved)
        const current = npc.quest
        if (!current || current.state !== 'active')
            return {
                ok: false,
                reason: current?.state === 'done' ? 'encargo ya entregado' : 'no hay encargo activo',
            }
        const def = questDef(current.id)
        if (!def)
            return { ok: false, reason: 'encargo no encontrado' }
        const payAd = payerAdapter(payer)
        if (!payAd)
            return { ok: false, reason: 'sin bolsa del pagador' }
        const npcAd = invAdapter(resolved)
        if (!npcAd)
            return { ok: false, reason: 'habitante sin bolsa' }
        const give = cloneStacks(def.deliver)
        const take = cloneStacks(def.reward)
        const sim = simulateSwap(payAd, npcAd, give, take)
        if (!sim.ok)
            return sim
        if (!doSwap(payAd, npcAd, give, take))
            return { ok: false, reason: 'la entrega no pudo completarse; nada se ha movido' }
        const now = Date.now()
        npc.quest = {
            id: def.id, state: 'done', giverUid: current.giverUid ?? uidOf(resolved),
            doneAt: now, cooldownUntil: now + QUEST_COOLDOWN_MS,
        }
        return { ok: true, questId: def.id, deliver: give, reward: take }
    }

    // ------------------------------------------------------------------- stock
    function initStock(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return null
        const npc = ensureNpc(resolved)
        npc.tradeStock ??= {}
        for (const def of tradeDefsFor(npc)) {
            if (!(def.id in npc.tradeStock) && !def.infinite)
                npc.tradeStock[def.id] = def.stock ?? def.maxStock ?? 0
        }
        return { ...npc.tradeStock }
    }

    function assignedChestAdapter(inst, npc) {
        const map = mapOf()
        const spots = []
        const pushSpot = (x, y) => {
            if (Number.isFinite(Number(x)) && Number.isFinite(Number(y)))
                spots.push({ x: floor(x), y: floor(y) })
        }
        if (npc.workplace)
            pushSpot(npc.workplace.x, npc.workplace.y)
        try {
            const settlements = settlementsOf()
            if (settlements && npc.settlementId) {
                for (const wp of settlements.workplacesOf?.(npc.settlementId) ?? []) {
                    if (wp.kind === 'almacen' || wp.kind === 'puesto' || wp.kind === 'taller')
                        pushSpot(wp.x, wp.y)
                }
            }
        } catch {}
        if (npc.home)
            pushSpot(npc.home.x, npc.home.y)
        const entityPos = resolvedPos(inst)
        if (entityPos)
            pushSpot(entityPos.x, entityPos.y)

        const direct = spots.map(s => adapterAt(s.x, s.y)).find(Boolean)
        if (direct)
            return direct
        if (!map)
            return null
        // Cofre más cercano al workplace (o a la entidad), radio 12.
        const center = npc.workplace ?? npc.home ?? entityPos ?? { x: 0, y: 0 }
        let best = null
        let bestDist = Infinity
        for (let y = floor(center.y) - 12; y <= floor(center.y) + 12; y++) {
            for (let x = floor(center.x) - 12; x <= floor(center.x) + 12; x++) {
                if (idAt(map, x, y) !== 'cofre')
                    continue
                const dist = Math.abs(x - center.x) + Math.abs(y - center.y)
                if (dist < bestDist) {
                    bestDist = dist
                    best = { x, y }
                }
            }
        }
        return best ? adapterAt(best.x, best.y) : null
    }

    function resolvedPos(inst) {
        const pos = inst?.position
        return pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)
            ? { x: floor(pos.x), y: floor(pos.y) } : null
    }

    function restock(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return { ok: false, reason: 'habitante no encontrado', moved: 0 }
        const npc = ensureNpc(resolved)
        npc.tradeStock ??= {}
        const npcAd = invAdapter(resolved)
        const chestAd = assignedChestAdapter(resolved, npc)
        if (!chestAd || !npcAd)
            return { ok: false, reason: 'sin cofre asignado con existencias', moved: 0 }
        let moved = 0
        let transitMoved = 0
        const byTrade = {}
        for (const def of tradeDefsFor(npc)) {
            if (!def.take?.length)
                continue
            const maxStock = def.maxStock ?? def.stock ?? 0
            const stockLeft = def.infinite ? maxStock : stockLeftOf(def, npc)
            let bundles = def.infinite ? 4 : Math.max(0, maxStock - stockLeft)
            if (!def.infinite && bundles <= 0)
                continue
            // Paquetes que el cofre puede entregar de la primera pila take.
            const first = def.take[0]
            const inChest = chestAd.totalOf?.(first.id) ?? 0
            bundles = Math.min(bundles, Math.floor(inChest / Math.max(1, first.amount)))
            // Crítico B (CONFIRMADO): `restock` debe ser ATÓMICO por oferta.
            // Pre-validar TODAS las pilas (cofre alcanza + bolsa NPC cabe)
            // antes de mover la primera; si un adaptador miente a mitad,
            // revertir lo movido y no acreditar stock.
            const wantById = new Map()
            for (const stack of def.take)
                wantById.set(stack.id, (wantById.get(stack.id) ?? 0) + stack.amount * bundles)
            let preOk = bundles > 0
            for (const [id, want] of wantById) {
                if ((chestAd.totalOf?.(id) ?? 0) < want) {
                    preOk = false
                    break
                }
                const cap = npcAd.canInsert?.({ id, amount: want })
                if (cap != null && cap < want) {
                    preOk = false
                    break
                }
            }
            if (!preOk)
                continue
            let bundlesMoved = bundles
            const movedStacks = []
            for (const stack of def.take) {
                const want = stack.amount * bundles
                const got = transferOnce(chestAd, npcAd, exactFilter(stack), want)
                if (got > 0)
                    movedStacks.push({ stack, got })
                bundlesMoved = Math.min(bundlesMoved, Math.floor(got / Math.max(1, stack.amount)))
            }
            if (bundlesMoved < bundles) {
                // Rollback fiel (crítico B r2 + re-verif.): devolver al cofre
                // SOLO lo que acepte (canInsert acota el intento; transferOnce
                // restaura a la bolsa lo no insertado, sin duplicar). El resto
                // sale EXPLÍCITAMENTE de la bolsa al tránsito con OTRO
                // transferOnce (nunca copiar: eso duplicaba, sonda B2).
                // `moved` refleja solo el neto acreditado.
                for (const { stack, got } of movedStacks) {
                    let back = 0
                    try {
                        const capRaw = chestAd.canInsert?.({ id: stack.id, amount: got })
                        const cap = capRaw == null ? got : Math.max(0, Math.min(got, Number(capRaw) || 0))
                        if (cap > 0)
                            back = Math.max(0, transferOnce(npcAd, chestAd, exactFilter(stack), cap))
                    } catch {}
                    const rest = got - back
                    if (rest > 0) {
                        try {
                            transitMoved += Math.max(0,
                                transferOnce(npcAd, transferTransit, exactFilter(stack), rest))
                        } catch {}
                    }
                }
                bundlesMoved = 0
            } else {
                moved += movedStacks.reduce((sum, m) => sum + m.got, 0)
            }
            if (!def.infinite && bundlesMoved > 0) {
                npc.tradeStock[def.id] = Math.min(
                    maxStock, stockLeftOf(def, npc) + bundlesMoved)
                byTrade[def.id] = bundlesMoved
            }
        }
        return { ok: moved > 0, moved, byTrade, transit: transitMoved }
    }

    // -------------------------------------------------------------------- vista
    function ensureTradeView() {
        if (tradeView)
            return tradeView
        const overlay = overlayOf()
        if (!overlay)
            return null
        tradeView = new TradeView({
            inventory: deps.inventory ?? playerOf()?.inventory ?? null,
            player: playerOf(),
            economy: facade,
            onClose: () => { try { overlayOf()?.invalidate?.() } catch {} },
        })
        overlay.add(tradeView)
        return tradeView
    }

    function openTrade(inst) {
        const resolved = resolveInst(inst)
        if (!resolved)
            return null
        const view = ensureTradeView()
        if (!view)
            return null
        view.open(resolved)
        try { overlayOf()?.invalidate?.() } catch {}
        return view
    }

    function closeTrade() {
        const closed = tradeView?.hide?.() ?? false
        try { overlayOf()?.invalidate?.() } catch {}
        return closed
    }

    // Al desactivarse un mod, sus habitantes desaparecen del host: la
    // poda perezosa de reservas (ownerAlive) se adelanta aquí.
    let unlinkChanges = null
    try {
        unlinkChanges = onChange((_regs, event = {}) => {
            if (event?.type === 'mod-disabled')
                pruneReservations()
        })
    } catch {}

    const facade = {
        offersFor, executeTrade, invAdapter,
        reserve, release, reservedBy, pruneReservations,
        questFor, acceptQuest, turnInQuest,
        initStock, restock,
        adapterAt, openTrade, closeTrade,
        get view() { return tradeView },
        get tradeView() { return tradeView },
        get isOpen() { return tradeView?.isOpen ?? false },
        dispose() {
            if (disposed)
                return
            disposed = true
            try { unlinkChanges?.() } catch {}
            reservations.clear()
            adapterCache.clear()
            try {
                tradeView?.dispose?.()
                const overlay = overlayOf()
                if (overlay && tradeView)
                    overlay.views = (overlay.views ?? []).filter(v => v !== tradeView)
            } catch {}
            tradeView = null
            try {
                const shell = shellOf()
                if (shell && shell.economy === facade)
                    delete shell.economy
            } catch {}
        },
    }

    try {
        const shell = shellOf()
        if (shell && !shell.economy)
            shell.economy = facade
    } catch {}

    return facade
}

// ------------------------------------------------------------ builders demo
function shellGlobal() {
    try { return globalThis.__game?.shell ?? null } catch { return null }
}

function resolveBuilderCtx(ctx = {}) {
    const shell = shellGlobal()
    const map = ctx.map ?? shell?.map ?? null
    const player = ctx.player ?? shell?.player ?? null
    let economy = ctx.economy ?? shell?.economy ?? null
    if (!economy && map && player) {
        try { economy = installEconomy({ ...ctx, map, player }) } catch {}
    }
    return {
        ...ctx,
        map, player, economy,
        settlements: ctx.settlements ?? shell?.settlements ?? null,
        npcs: ctx.npcs ?? shell?.npcs ?? null,
        entities: ctx.entities ?? shell?.entities ?? null,
        farms: ctx.farms ?? shell?.farms ?? null,
        chests: ctx.chests ?? ctx.chest ?? shell?.chest ?? null,
    }
}

function demoOrigin(bctx) {
    const ox = floor(bctx.player?.position?.x ?? 0) + 6
    const surface = typeof bctx.map.heightAt === 'function'
        ? bctx.map.heightAt(ox)
        : floor(bctx.player?.position?.y ?? 0)
    return { x: ox, y: floor(surface) + 1 }
}

function placeBlock(bctx, id, x, y) {
    if (typeof bctx.map?.set_map !== 'function')
        return false
    try {
        bctx.map.set_map({ x: floor(x), y: floor(y) }, graphicForId(id), 'mod')
        return true
    } catch { return false }
}

/** Limpia tronco/hojas de la parcela demo (un árbol en el origen dejaba el
 * puesto dentro de la copa: verificado en capturas de comercio/herrería). */
function clearVegetation(bctx, x0, x1, oy) {
    const map = bctx.map
    if (!map || typeof map.getXY !== 'function')
        return
    for (let x = x0; x <= x1; x++) {
        for (let y = oy - 1; y <= oy + 9; y++) {
            const b = map.getXY(x, y)
            const id = b?.id ?? b?.name
            if (id === 'tronco' || id === 'hojas')
                placeBlock(bctx, 'air', x, y)
        }
    }
}

function chestAdd(bctx, x, y, id, amount) {
    try {
        const chest = bctx.chests?.at?.(floor(x), floor(y))
        return chest?.add?.(graphicForId(id), amount) ?? 0
    } catch { return 0 }
}

function spawnDemoNpc(bctx, { profession, x, y, inventory = [], home = null, workplace = null, name = null }) {
    const cleanInventory = cloneStacks(inventory)
    const npcData = {
        species: 'patatero', profession, name, variant: null,
        home, workplace, settlementId: null,
        needs: { hunger: 0, sleep: 0, safety: 0 },
        inventory: cleanInventory, tradeStock: {}, quest: null,
        relations: { player: 0 }, knownUids: [], routineSeed: hashSeed(`${profession}@${x},${y}`),
    }
    let inst = null
    if (typeof bctx.npcs?.spawnInhabitant === 'function') {
        try {
            inst = bctx.npcs.spawnInhabitant({
                species: 'patatero', profession, name,
                x: floor(x), y: floor(y), home, workplace,
                inventory: cleanInventory,
            })
        } catch {}
    }
    if (!inst && typeof bctx.entities?.spawn === 'function') {
        try {
            inst = bctx.entities.spawn('patatero', floor(x), floor(y), {
                data: { npc: npcData },
            })
        } catch {}
    }
    if (!inst)
        return null
    inst.data ??= {}
    const existing = inst.data.npc && typeof inst.data.npc === 'object' ? inst.data.npc : {}
    inst.data.npc = {
        ...npcData, ...existing,
        inventory: Array.isArray(existing.inventory) && existing.inventory.length
            ? cloneStacks(existing.inventory) : cleanInventory,
        home: existing.home ?? home,
        workplace: existing.workplace ?? workplace,
        settlementId: existing.settlementId ?? null,
    }
    try { bctx.economy?.initStock?.(inst) } catch {}
    return inst
}

function demoSettlement(bctx, name, x, y) {
    if (!bctx.settlements || typeof bctx.settlements.create !== 'function')
        return null
    try { return bctx.settlements.create({ name, x, y }) } catch { return null }
}

function assignDemo(bctx, inst, settlement, workplaceRec, homeRec) {
    if (!inst || !bctx.settlements || !settlement)
        return
    try {
        if (homeRec?.id)
            bctx.settlements.assignHome?.(inst, homeRec.id)
        if (workplaceRec?.id)
            bctx.settlements.assignWorkplace?.(inst, workplaceRec.id)
    } catch {}
}

/**
 * Demo de agricultor: suelo labrado con trigo plantado y madurado con el
 * reloj de granjas (250 s agrícolas si hay facade farms; si no, bloques
 * trigo-4 directos), un cofre junto a la granja y un agricultor con
 * semillas de trigo para replantar. Devuelve el uid o null.
 */
export function installDemoAgricultor(ctx = {}) {
    const bctx = resolveBuilderCtx(ctx)
    if (!bctx.map || !bctx.player)
        return null
    const { x: ox, y: oy } = demoOrigin(bctx)
    const settlement = demoSettlement(bctx, 'Demo Agricultor', ox, oy)
    placeBlock(bctx, 'cama', ox - 2, oy)
    let homeRec = null
    let workplaceRec = null
    if (settlement) {
        homeRec = bctx.settlements.addHome?.(settlement.id, {
            x: ox - 2, y: oy, bed: { x: ox - 2, y: oy },
        }) ?? null
        workplaceRec = bctx.settlements.addWorkplace?.(settlement.id, {
            kind: 'granja', x: ox + 2, y: oy + 1, radius: 16,
        }) ?? null
    }
    // Aplana el terreno de la parcela: con pendiente, la fila fija oy
    // quedaría enterrada o con el aire ocupado en algunas columnas.
    for (let x = ox - 1; x <= ox + 8; x++)
        for (let y = oy - 1; y <= oy + 2; y++)
            placeBlock(bctx, 'air', x, y)
    clearVegetation(bctx, ox - 1, ox + 8, oy + 2)
    for (let x = ox; x <= ox + 5; x++) {
        placeBlock(bctx, 'tierra', x, oy - 1)
        placeBlock(bctx, 'labrada', x, oy)
    }
    let planted = false
    if (bctx.farms && typeof bctx.farms.plantInto === 'function') {
        const seeds = new BufferAdapter({ slotCount: 9 })
        seeds.insert({ id: 'semilla-trigo', amount: 6 })
        for (let x = ox; x <= ox + 5; x++)
            planted = bctx.farms.plantInto(seeds, x, oy, 'trigo') || planted
        if (planted) {
            try { bctx.farms.advanceClock?.(250) } catch {}
        }
    }
    if (!planted) {
        for (let x = ox; x <= ox + 5; x++)
            placeBlock(bctx, 'trigo-4', x, oy + 1)
    }
    placeBlock(bctx, 'cofre', ox + 7, oy)
    const workplace = { kind: 'granja', x: ox + 2, y: oy + 1 }
    const home = { x: ox - 2, y: oy }
    const inst = spawnDemoNpc(bctx, {
        profession: 'agricultor', x: ox + 2, y: oy + 1,
        inventory: [{ id: 'semilla-trigo', amount: 6 }],
        home, workplace, name: 'Demo Agricultora',
    })
    if (!inst)
        return null
    assignDemo(bctx, inst, settlement, workplaceRec, homeRec)
    return inst.uid ?? null
}

/**
 * Demo de comercio: puesto (trabajo + cofre del puesto con mercancías y
 * fichas del almacén) y un comerciante cuya bolsa se repone desde ese
 * cofre con restock(). Devuelve el uid o null.
 */
export function installDemoComercio(ctx = {}) {
    const bctx = resolveBuilderCtx(ctx)
    if (!bctx.map || !bctx.player)
        return null
    const { x: ox, y: oy } = demoOrigin(bctx)
    clearVegetation(bctx, ox - 2, ox + 9, oy)
    const settlement = demoSettlement(bctx, 'Demo Comercio', ox, oy)
    placeBlock(bctx, 'trabajo', ox + 5, oy)
    placeBlock(bctx, 'cofre', ox + 6, oy)
    chestAdd(bctx, ox + 6, oy, 'empanadillas', 4)
    chestAdd(bctx, ox + 6, oy, 'trigo-4', 8)
    chestAdd(bctx, ox + 6, oy, 'papa', 6)
    chestAdd(bctx, ox + 6, oy, 'ficha', 4)
    placeBlock(bctx, 'cama', ox + 3, oy)
    let homeRec = null
    let workplaceRec = null
    if (settlement) {
        homeRec = bctx.settlements.addHome?.(settlement.id, {
            x: ox + 3, y: oy, bed: { x: ox + 3, y: oy },
        }) ?? null
        workplaceRec = bctx.settlements.addWorkplace?.(settlement.id, {
            kind: 'puesto', x: ox + 5, y: oy, radius: 12,
        }) ?? null
    }
    const workplace = { kind: 'puesto', x: ox + 5, y: oy }
    const home = { x: ox + 3, y: oy }
    const inst = spawnDemoNpc(bctx, {
        profession: 'comerciante', x: ox + 5, y: oy + 1,
        inventory: [
            { id: 'ficha', amount: 2 },
            { id: 'empanadillas', amount: 2 },
        ],
        home, workplace, name: 'Demo Comerciante',
    })
    if (!inst)
        return null
    assignDemo(bctx, inst, settlement, workplaceRec, homeRec)
    try { bctx.economy?.restock?.(inst) } catch {}
    return inst.uid ?? null
}

/**
 * Demo de herrería: taller (trabajo + horno) y cofre con cobre-crudo,
 * carbón, cobblestone y palos para fundición y la receta real
 * pico-piedra; más un herrero asignado al taller. Devuelve el uid o null.
 */
export function installDemoHerreria(ctx = {}) {
    const bctx = resolveBuilderCtx(ctx)
    if (!bctx.map || !bctx.player)
        return null
    const { x: ox, y: oy } = demoOrigin(bctx)
    clearVegetation(bctx, ox - 2, ox + 9, oy)
    const settlement = demoSettlement(bctx, 'Demo Herrería', ox, oy)
    placeBlock(bctx, 'trabajo', ox + 3, oy)
    placeBlock(bctx, 'horno', ox + 4, oy)
    placeBlock(bctx, 'cofre', ox + 6, oy)
    chestAdd(bctx, ox + 6, oy, 'cobre-crudo', 4)
    chestAdd(bctx, ox + 6, oy, 'carbon', 2)
    chestAdd(bctx, ox + 6, oy, 'cobblestone', 6)
    chestAdd(bctx, ox + 6, oy, 'stick', 4)
    placeBlock(bctx, 'cama', ox + 1, oy)
    let homeRec = null
    let workplaceRec = null
    if (settlement) {
        homeRec = bctx.settlements.addHome?.(settlement.id, {
            x: ox + 1, y: oy, bed: { x: ox + 1, y: oy },
        }) ?? null
        workplaceRec = bctx.settlements.addWorkplace?.(settlement.id, {
            kind: 'taller', x: ox + 4, y: oy, radius: 12,
        }) ?? null
    }
    const workplace = { kind: 'taller', x: ox + 4, y: oy }
    const home = { x: ox + 1, y: oy }
    const inst = spawnDemoNpc(bctx, {
        profession: 'herrero', x: ox + 4, y: oy + 1,
        inventory: [], home, workplace, name: 'Demo Herrero',
    })
    if (!inst)
        return null
    assignDemo(bctx, inst, settlement, workplaceRec, homeRec)
    return inst.uid ?? null
}

export default installEconomy
