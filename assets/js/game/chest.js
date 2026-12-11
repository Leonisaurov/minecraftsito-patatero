"use strict"

/**
 * Cofre vanilla: 27 ranuras por coordenada, clonando el patrón de
 * `game/furnace.js` (Furnaces). Las celdas vacías son `null` (aire lógico);
 * la persistencia es responsabilidad de `shell/chest.js`.
 */
import { idOf } from "./blocks.js"

export const CHEST_SLOTS = 27
export const CHEST_MAX_STACK = 64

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

    /** Coloca hasta `amount` del tipo; devuelve lo que entró. */
    add(type, amount) {
        const id = idOf(type)
        const n = Math.floor(Number(amount) || 0)
        if (!type || id == null || id === 'air' || n <= 0)
            return 0
        let remaining = n
        for (const slot of this.slots) {
            if (remaining <= 0)
                break
            if (slot && idOf(slot.type) === id && slot.amount < CHEST_MAX_STACK) {
                const put = Math.min(CHEST_MAX_STACK - slot.amount, remaining)
                slot.amount += put
                remaining -= put
            }
        }
        for (let i = 0; i < this.slots.length && remaining > 0; i++) {
            if (!this.slots[i]) {
                const put = Math.min(CHEST_MAX_STACK, remaining)
                this.slots[i] = { type, amount: put }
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

    /** Entradas no vacías como lista {type, amount}. */
    contents() {
        return this.slots.filter(slot => slot && slot.amount > 0)
            .map(slot => ({ type: slot.type, amount: slot.amount }))
    }

    clear() {
        this.slots.fill(null)
        this.bump()
    }

    serialize(resolveId = idOf) {
        return this.slots.map(slot => slot && slot.amount > 0
            ? { id: resolveId(slot.type), amount: slot.amount } : null)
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
            if (type && amount > 0 && idOf(type) !== 'air')
                this.slots[i] = { type, amount: Math.min(CHEST_MAX_STACK, amount) }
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
            needs.push({ id, amount: Math.floor(slot.amount) })
    }
    if (extra) {
        const id = idOf(extra.type)
        if (id && id !== 'air')
            needs.push({ id, amount: Math.max(1, Math.floor(extra.amount ?? 1)) })
    }
    if (!needs.length)
        return true
    if (!Array.isArray(inventory.data) || typeof inventory.canFit !== 'function') {
        // Stub sin stacks reales: agrupar por tipo y preguntar canFit.
        const grouped = new Map()
        for (const need of needs) {
            const prev = grouped.get(need.id) ?? { type: need.id, amount: 0 }
            prev.amount += need.amount
            grouped.set(need.id, prev)
        }
        for (const { type, amount } of grouped.values())
            if (!inventory.canFit?.(type, amount))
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
    })))
    const hotbarRow = rows.length - 1
    const isEmpty = cell => !cell || cell.id === 'air'
    // Réplica de Inventory.#addOne: hotbar (mismo tipo incompleto primero),
    // luego stacks incompletos del resto, luego el primer hueco vacío
    // (la hotbar se escanea antes, así que su hueco manda).
    const simAddOne = id => {
        let firstEmpty = null
        let firstIncomplete = null
        const hotbar = rows[hotbarRow] ?? []
        for (const cell of hotbar) {
            if (isEmpty(cell)) {
                if (!firstEmpty) firstEmpty = cell
            } else if (cell.id === id && cell.amount < CHEST_MAX_STACK) {
                cell.amount++
                return true
            }
        }
        for (let y = 0; y < hotbarRow; y++) {
            for (const cell of rows[y] ?? []) {
                if (isEmpty(cell)) {
                    if (!firstEmpty) firstEmpty = cell
                } else if (cell.id === id && cell.amount < CHEST_MAX_STACK && !firstIncomplete) {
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
            return true
        }
        return false
    }
    for (const need of needs) {
        for (let i = 0; i < need.amount; i++)
            if (!simAddOne(need.id))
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
