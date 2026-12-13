"use strict"

/**
 * Cofre vanilla: 27 ranuras por coordenada, clonando el patrón de
 * `game/furnace.js` (Furnaces). Las celdas vacías son `null` (aire lógico);
 * la persistencia es responsabilidad de `shell/chest.js`.
 */
import { idOf, isToolId, maxDurabilityFor, stackLimitFor } from "./blocks.js"

export const CHEST_SLOTS = 27
export const CHEST_MAX_STACK = 64

/** Espejo del clamp de inventory.js: entero en [0,100000]. */
const clampDurability = value => {
    const n = Math.floor(Number(value) || 0)
    return n <= 0 ? 0 : n >= 100000 ? 100000 : n
}

/**
 * Durabilidad efectiva de una ranura (corrección crítico Etapa III): el
 * campo si existe; herramienta sin campo = nueva (usos plenos de su tipo,
 * espejo de `effectiveDurability` de la bolsa). `null` si no es herramienta.
 */
export const slotDurability = slot => {
    if (!slot)
        return null
    const max = maxDurabilityFor(slot.type)
    if (max == null)
        return null
    return slot.durability == null ? max : clampDurability(slot.durability)
}

/** Clave canónica de meta (JSON con claves ordenadas) para comparar stacks. */
export const metaKeyOf = meta => {
    if (meta === undefined || meta === null)
        return ''
    const seen = new Set()
    const enc = value => {
        if (value === null || typeof value !== 'object')
            return JSON.stringify(value) ?? 'null'
        if (seen.has(value))
            return '"<circular>"'
        seen.add(value)
        const out = Array.isArray(value)
            ? `[${value.map(enc).join(',')}]`
            : `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${enc(value[k])}`).join(',')}}`
        seen.delete(value)
        return out
    }
    try { return enc(meta) } catch { return '\u0000invalid' }
}

const metaEqual = (a, b) => metaKeyOf(a) === metaKeyOf(b)

/** ¿Fusionan en la misma ranura? Mismo id, (en herramientas) misma durabilidad efectiva y misma meta. */
export const sameStackSlot = (slot, type, durability = undefined, meta = undefined) => {
    if (!slot || idOf(slot.type) !== idOf(type))
        return false
    if (!metaEqual(slot.meta, meta))
        return false
    if (!isToolId(type))
        return true
    if (stackLimitFor(type) <= 1)
        return false
    const want = durability == null ? maxDurabilityFor(type) : clampDurability(durability)
    return slotDurability(slot) === want
}

export class Chest {
    constructor(x = 0, y = 0) {
        this.x = Math.floor(Number(x) || 0)
        this.y = Math.floor(Number(y) || 0)
        /** @type {Array<{type:any, amount:number}|null>} */
        this.slots = new Array(CHEST_SLOTS).fill(null)
        this.revision = 0
    }

    bump() { this.revision++ }

    get isEmpty() { return this.slots.every(slot => !slot || slot.amount <= 0) }

    /**
     * Coloca hasta `amount` del tipo; devuelve lo que entró. Con
     * `opts.durability` la herramienta conserva su desgaste: solo fusiona
     * con ranuras de la misma durabilidad efectiva y tope `stackLimitFor`
     * (un pico gastado nunca se funde con uno pleno).
     */
    add(type, amount, opts = {}) {
        const id = idOf(type)
        const n = Math.floor(Number(amount) || 0)
        if (!type || id == null || id === 'air' || n <= 0)
            return 0
        const limit = stackLimitFor(type)
        let remaining = n
        for (const slot of this.slots) {
            if (remaining <= 0)
                break
            if (slot && sameStackSlot(slot, type, opts.durability, opts.meta) && slot.amount < limit) {
                const put = Math.min(limit - slot.amount, remaining)
                slot.amount += put
                remaining -= put
            }
        }
        for (let i = 0; i < this.slots.length && remaining > 0; i++) {
            if (!this.slots[i]) {
                const put = Math.min(limit, remaining)
                const slot = { type, amount: put }
                if (isToolId(type) && opts.durability != null)
                    slot.durability = clampDurability(opts.durability)
                if (opts.meta != null) {
                    try { slot.meta = JSON.parse(JSON.stringify(opts.meta)) } catch {}
                }
                this.slots[i] = slot
                remaining -= put
            }
        }
        const added = n - remaining
        if (added > 0)
            this.bump()
        return added
    }

    /** Saca `amount` del tipo (o todo); devuelve {type, amount} entregado. */
    take(type, amount = CHEST_MAX_STACK) {
        const id = idOf(type)
        let remaining = Math.max(0, Math.floor(Number(amount) || 0))
        let taken = 0
        for (let i = 0; i < this.slots.length && remaining > 0; i++) {
            const slot = this.slots[i]
            if (!slot || idOf(slot.type) !== id)
                continue
            const put = Math.min(slot.amount, remaining)
            slot.amount -= put
            remaining -= put
            taken += put
            if (slot.amount <= 0)
                this.slots[i] = null
        }
        if (taken > 0)
            this.bump()
        return taken
    }

    /** Entradas no vacías como lista {type, amount, durability?, meta?}. */
    contents() {
        return this.slots.filter(slot => slot && slot.amount > 0)
            .map(slot => {
                const out = { type: slot.type, amount: slot.amount }
                if (slot.durability != null)
                    out.durability = slot.durability
                if (slot.meta != null) {
                    try { out.meta = JSON.parse(JSON.stringify(slot.meta)) } catch {}
                }
                return out
            })
    }

    /**
     * Etapa IV-B: extrae hasta `amount` de UN grupo exacto (id, durabilidad
     * efectiva, meta) que casa con `filter` (string id o {id|type, durability?,
     * meta?}). Devuelve {type, amount, durability?, meta?} o null. Nunca
     * mezcla grupos: si el primer grupo que casa tiene menos de lo pedido,
     * devuelve lo que tenga (el llamador atómico simula antes de extraer).
     */
    extractSlot(filter, amount = 1) {
        const want = Math.floor(Number(amount) || 0)
        if (!(want > 0) || filter == null)
            return null
        const fid = typeof filter === 'string' ? filter
            : (typeof filter.id === 'string' ? filter.id : idOf(filter.type ?? filter.item ?? filter))
        if (!fid || fid === 'air')
            return null
        const hasDur = filter && typeof filter === 'object' && filter.durability != null
        const hasMeta = filter && typeof filter === 'object' && 'meta' in filter
        let group = null
        for (const slot of this.slots) {
            if (!slot || slot.amount <= 0 || idOf(slot.type) !== fid)
                continue
            if (hasDur && slotDurability(slot) !== clampDurability(filter.durability))
                continue
            if (hasMeta && !metaEqual(slot.meta, filter.meta))
                continue
            group = slot
            break
        }
        if (!group)
            return null
        const gDur = slotDurability(group)
        const gMeta = group.meta
        let remaining = want
        let taken = 0
        for (let i = 0; i < this.slots.length && remaining > 0; i++) {
            const slot = this.slots[i]
            if (!slot || slot.amount <= 0 || idOf(slot.type) !== fid ||
                slotDurability(slot) !== gDur || !metaEqual(slot.meta, gMeta))
                continue
            const put = Math.min(slot.amount, remaining)
            slot.amount -= put
            remaining -= put
            taken += put
            if (slot.amount <= 0)
                this.slots[i] = null
        }
        if (taken <= 0)
            return null
        this.bump()
        const out = { type: group.type, amount: taken }
        if (gDur != null)
            out.durability = gDur
        if (gMeta != null) {
            try { out.meta = JSON.parse(JSON.stringify(gMeta)) } catch {}
        }
        return out
    }

    clear() {
        this.slots.fill(null)
        this.bump()
    }

    serialize(resolveId = idOf) {
        return this.slots.map(slot => {
            if (!slot || slot.amount <= 0)
                return null
            const cell = { id: resolveId(slot.type), amount: slot.amount }
            // Durabilidad espejo de la bolsa: solo herramientas con campo
            // (ausente = pleno de su tipo al restaurar, como en inventory).
            if (slot.durability != null && isToolId(slot.type))
                cell.durability = clampDurability(slot.durability)
            // Meta opaca (Etapa IV-B): solo si existe, aditivo para formatos viejos.
            if (slot.meta != null) {
                try { cell.meta = JSON.parse(JSON.stringify(slot.meta)) } catch {}
            }
            return cell
        })
    }

    deserialize(data, resolveType) {
        this.slots = new Array(CHEST_SLOTS).fill(null)
        if (!Array.isArray(data))
            return this
        for (let i = 0; i < Math.min(CHEST_SLOTS, data.length); i++) {
            const cell = data[i]
            if (!cell)
                continue
            const type = typeof resolveType === 'function' ? resolveType(cell.id ?? cell.type) : cell.type
            const amount = Math.floor(Number(cell.amount) || 0)
            // Herramienta con durabilidad 0 ya rota: no resucita (espejo bolsa).
            const brokenTool = type && isToolId(type) && cell.durability != null &&
                clampDurability(cell.durability) <= 0
            if (type && amount > 0 && idOf(type) !== 'air' && !brokenTool) {
                const slot = { type, amount: Math.min(CHEST_MAX_STACK, amount) }
                if (isToolId(type) && cell.durability != null)
                    slot.durability = clampDurability(cell.durability)
                if (cell.meta != null) {
                    try { slot.meta = JSON.parse(JSON.stringify(cell.meta)) } catch {}
                }
                this.slots[i] = slot
            }
        }
        this.bump()
        return this
    }
}

/**
 * ¿Cabe TODO el contenido del cofre en la bolsa, en el orden real de
 * entrega (contenido ranura a ranura y luego `extra`, p. ej. el propio
 * cofre)? Simula `add_item` unidad a unidad sobre una copia virtual de
 * los stacks: un hueco vacío o un stack parcial se CONSUMEN al usarse,
 * así que dos tipos distintos no pueden compartir el mismo hueco (el
 * antiguo "canFit por tipo" reutilizaba el hueco para cada tipo y
 * aprobaba roturas que luego perdían ítems). Con un inventario stub sin
 * `data` se cae al canFit agrupado (compat de arneses).
 */
export function chestFitsInInventory(chest, inventory, extra = null) {
    if (!chest || !inventory)
        return false
    const needs = []
    for (const slot of chest.contents?.() ?? []) {
        const id = idOf(slot.type)
        if (id && id !== 'air' && slot.amount > 0)
            needs.push({ id, amount: Math.floor(slot.amount), durability: slot.durability })
    }
    if (extra) {
        const id = idOf(extra.type)
        if (id && id !== 'air')
            needs.push({ id, amount: Math.max(1, Math.floor(extra.amount ?? 1)) })
    }
    if (!needs.length)
        return true
    if (!Array.isArray(inventory.data) || typeof inventory.canFit !== 'function') {
        // Stub sin stacks reales: agrupar por (id, durabilidad) y canFit.
        const grouped = new Map()
        for (const need of needs) {
            const gk = `${need.id}|${need.durability ?? ''}`
            const prev = grouped.get(gk) ?? { type: need.id, amount: 0, durability: need.durability }
            prev.amount += need.amount
            grouped.set(gk, prev)
        }
        for (const { type, amount, durability } of grouped.values())
            if (!inventory.canFit?.(type, amount, { durability }))
                return false
        return true
    }

    // Copia virtual por id: {id, amount}. Vacía SOLO por tipo ('air' o
    // tipo null): el add_item real ignora amount<=0 para decidir vacío —
    // una entrada tierra×0 es un stack fusionable de tierra, no un hueco
    // para cobblestone (espejo de Inventory.#addOne).
    const rows = inventory.data.map(row => (row ?? []).map(entry => ({
        id: idOf(entry?.type) ?? 'air',
        amount: Math.max(0, Math.floor(Number(entry?.amount) || 0)),
        durability: entry?.durability,
    })))
    const hotbarRow = rows.length - 1
    const isEmpty = cell => !cell || cell.id === 'air'
    const effOf = cell => !isToolId(cell.id) ? null :
        (cell.durability == null ? maxDurabilityFor(cell.id) : clampDurability(cell.durability))
    // Réplica de Inventory.#addOne (con durabilidad): hotbar (mismo stack
    // fusionable primero), luego stacks incompletos del resto, luego el
    // primer hueco vacío (la hotbar se escanea antes, así que su hueco manda).
    // Las herramientas (tope 1) nunca fusionan: ocupan hueco entero.
    const simAddOne = (id, durability = undefined) => {
        const limit = stackLimitFor(id)
        const want = !isToolId(id) ? null :
            (durability == null ? maxDurabilityFor(id) : clampDurability(durability))
        const merges = cell => cell.id === id && cell.amount < limit &&
            (want == null || (limit > 1 && effOf(cell) === want))
        let firstEmpty = null
        let firstIncomplete = null
        const hotbar = rows[hotbarRow] ?? []
        for (const cell of hotbar) {
            if (isEmpty(cell)) {
                if (!firstEmpty) firstEmpty = cell
            } else if (merges(cell)) {
                cell.amount++
                return true
            }
        }
        for (let y = 0; y < hotbarRow; y++) {
            for (const cell of rows[y] ?? []) {
                if (isEmpty(cell)) {
                    if (!firstEmpty) firstEmpty = cell
                } else if (merges(cell) && !firstIncomplete) {
                    firstIncomplete = cell
                }
            }
        }
        if (firstIncomplete) {
            firstIncomplete.amount++
            return true
        }
        if (firstEmpty) {
            firstEmpty.id = id
            firstEmpty.amount = 1
            firstEmpty.durability = durability
            return true
        }
        return false
    }
    for (const need of needs) {
        for (let i = 0; i < need.amount; i++)
            if (!simAddOne(need.id, need.durability))
                return false
    }
    return true
}

/** Registro por coordenada: cada cofre del mundo tiene su propio estado. */
export class Chests {
    constructor() {
        /** @type {Map<string, Chest>} */
        this.byKey = new Map()
    }

    static key(x, y) { return `${Math.floor(x)},${Math.floor(y)}` }

    getOrCreate(x, y) {
        const key = Chests.key(x, y)
        let chest = this.byKey.get(key)
        if (!chest) {
            chest = new Chest(x, y)
            this.byKey.set(key, chest)
        }
        return chest
    }

    /** Alias estilo Furnaces.at. */
    at(x, y) { return this.getOrCreate(x, y) }

    get(x, y) { return this.byKey.get(Chests.key(x, y)) ?? null }
    remove(x, y) { return this.byKey.delete(Chests.key(x, y)) }
    clear() { this.byKey.clear() }
    get size() { return this.byKey.size }

    serialize(resolveId = idOf) {
        const out = {}
        for (const [key, chest] of this.byKey) {
            if (!chest.isEmpty)
                out[key] = chest.serialize(resolveId)
        }
        return out
    }

    deserialize(data, resolveType) {
        this.byKey.clear()
        if (!data || typeof data !== 'object')
            return this
        for (const [key, slots] of Object.entries(data)) {
            const [x, y] = String(key).split(',').map(Number)
            if (!Number.isFinite(x) || !Number.isFinite(y))
                continue
            this.getOrCreate(x, y).deserialize(slots, resolveType)
        }
        return this
    }
}

export default Chests
