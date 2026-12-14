"use strict"

/**
 * Interfaz universal de almacenamiento (Etapa IV-B, decisión cerrada §8).
 *
 * Stack normalizado: `{id, amount, durability?, meta?}` (id string,
 * amount entero >0, durabilidad solo en herramientas —efectiva, es decir
 * plena si el tipo no trae campo— y meta opaca JSON clonada). Dos stacks
 * fusionan solo con la misma (id, durabilidad efectiva, meta); las
 * herramientas de tope 1 nunca fusionan.
 *
 * Adaptador: `slots()`, `canInsert(stack)->n`, `insert(stack)->moved`,
 * `extract(filter,amount)->stack|null`, `canExtract(filter,amount)`,
 * `totalOf(id)`, `measure()->0..15`, `revision`.
 * `extract` saca de UN grupo exacto (el primero que casa con el filtro):
 * nunca mezcla durabilidades/metas en un solo stack de salida.
 *
 * `transferOnce(src,dst,filter,amount)` es atómico: simula el destino
 * (`canInsert`) ANTES de extraer y, si la inserción real quedara corta,
 * devuelve el resto a la fuente. Cantidades negativas/NaN/no finitas se
 * rechazan (devuelven 0) sin tocar nada.
 */
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf, isToolId, maxDurabilityFor, stackLimitFor } from "./blocks.js"
import { clampDurability } from "./inventory.js"
import { canSmelt, isFuel, smeltFor } from "./furnace.js"
import { metaKeyOf } from "./chest.js"

export { metaKeyOf }

const cloneMeta = meta => {
    if (meta == null)
        return undefined
    try { return JSON.parse(JSON.stringify(meta)) } catch { return undefined }
}

/** Gráfico para un id: el real si existe; fantasma por id si el mod está off. */
export function graphicForId(id) {
    if (BLOCKS[id])
        return BLOCKS[id]
    if (ITEMS[id])
        return ITEMS[id]
    return { id, name: id, texture: id, img: BLOCKS.grass?.img ?? null }
}

export function effectiveDurability(id, durability) {
    if (!isToolId(id))
        return undefined
    const max = maxDurabilityFor(id)
    return durability == null ? (max ?? undefined) : clampDurability(durability)
}

export function normalizeAmount(value) {
    if (typeof value === 'boolean' || value == null)
        return 0
    const n = Number(value)
    if (!Number.isFinite(n) || n <= 0)
        return 0
    return Math.floor(n)
}

export function normalizeStack(input) {
    if (input == null)
        return null
    const id = typeof input === 'string' ? input
        : (typeof input.id === 'string' ? input.id : idOf(input.type ?? input.item ?? input))
    if (typeof id !== 'string' || !id || id === 'air')
        return null
    const amount = normalizeAmount(input.amount ?? 1)
    if (amount <= 0)
        return null
    const out = { id, amount }
    const dur = effectiveDurability(id, input.durability)
    if (dur != null)
        out.durability = dur
    let meta
    if (input.meta != null) {
        try { meta = JSON.parse(JSON.stringify(input.meta)) } catch { return null }
        // JSON.stringify descarta silenciosamente funciones/símbolos: si la
        // meta no sobrevive al round-trip, el stack se rechaza, no se mutila.
        if (metaKeyOf(meta) !== metaKeyOf(input.meta))
            return null
        out.meta = meta
    }
    return out
}

export function stackKey(stack) {
    const norm = normalizeStack(stack)
    return norm ? JSON.stringify([norm.id, norm.durability ?? null, metaKeyOf(norm.meta)]) : null
}

export const sameExactStack = (a, b) => {
    const na = normalizeStack(a), nb = normalizeStack(b)
    return !!na && !!nb && stackKey(na) === stackKey(nb)
}

export function matchesFilter(stack, filter) {
    const norm = normalizeStack(stack)
    if (!norm)
        return false
    if (filter == null)
        return true
    const fid = typeof filter === 'string' ? filter
        : (typeof filter.id === 'string' ? filter.id : idOf(filter.type ?? filter.item))
    if (fid && norm.id !== fid)
        return false
    if (filter && typeof filter === 'object' && filter.durability != null &&
        norm.durability !== clampDurability(filter.durability))
        return false
    if (filter && typeof filter === 'object' && 'meta' in filter &&
        metaKeyOf(norm.meta) !== metaKeyOf(filter.meta))
        return false
    return true
}

/** Grupos exactos (en orden de aparición) de unas slots normalizadas. */
export function exactGroups(slots) {
    const byKey = new Map()
    for (const raw of slots ?? []) {
        const norm = normalizeStack(raw)
        if (!norm)
            continue
        const key = stackKey(norm)
        const prev = byKey.get(key)
        if (prev)
            prev.total += norm.amount
        else
            byKey.set(key, { key, sample: norm, total: norm.amount })
    }
    return [...byKey.values()]
}

function firstGroup(slots, filter) {
    for (const group of exactGroups(slots))
        if (matchesFilter(group.sample, filter))
            return group
    return null
}

function capacityInSlots(slots, stack) {
    const norm = normalizeStack(stack)
    if (!norm)
        return 0
    const limit = stackLimitFor(norm.id)
    let cap = 0
    for (const raw of slots ?? []) {
        const slot = normalizeStack(raw)
        if (!slot) {
            cap += limit
        } else if (slot.id === norm.id && !(isToolId(norm.id) && limit <= 1) &&
            slot.durability === norm.durability && metaKeyOf(slot.meta) === metaKeyOf(norm.meta)) {
            cap += Math.max(0, limit - slot.amount)
        }
    }
    return cap
}

function measureOfSlots(slots) {
    const list = (slots ?? []).filter(Boolean)
    if (!list.length)
        return 0
    let fill = 0
    for (const raw of list) {
        const norm = normalizeStack(raw)
        if (norm)
            fill += norm.amount / Math.max(1, stackLimitFor(norm.id))
    }
    // Lleno sobre el TOTAL de ranuras (incluidas vacías): un solo stack
    // lleno en un cofre de 27 debe leer ≈1, no 15 (semántica comparador).
    const ratio = fill / Math.max(1, slots?.length ?? list.length)
    return Math.max(0, Math.min(15, Math.round(ratio * 15)))
}

const validAmount = (value, fallback = 1) => {
    const n = normalizeAmount(value ?? fallback)
    return n
}

const normOrNull = raw => (raw ? normalizeStack(raw) : null)

/**
 * ¿Caben `stacks` enteros en este adaptador (solo adaptadores por ranuras:
 * bolsa/cofre/buffers)? Simula sobre una copia; no muta el destino.
 */
export function fitsStacks(adapter, stacks) {
    if (!adapter || typeof adapter.slots !== 'function')
        return false
    const sim = new BufferAdapter({ slotCount: Math.max(1, adapter.slots().length) })
    sim.deserialize(adapter.slots())
    for (const raw of stacks ?? []) {
        const norm = normalizeStack(raw)
        if (!norm)
            continue
        if (sim.insert(norm) < norm.amount)
            return false
    }
    return true
}

// ---------------------------------------------------------------- bolsa
export class InventoryAdapter {
    constructor(inventory, { onChange = null } = {}) {
        this.inventory = inventory
        this.onChange = onChange
    }

    get revision() { return this.inventory?.revision ?? 0 }

    _entries() {
        const rows = this.inventory?.data ?? []
        const out = []
        rows.forEach(row => (row ?? []).forEach(entry => out.push(entry)))
        return out
    }

    slots() {
        return this._entries().map(entry => {
            const id = entry ? idOf(entry.type) : null
            if (!entry || !id || id === 'air' || !(entry.amount > 0))
                return null
            return normalizeStack({ id, amount: entry.amount, durability: entry.durability, meta: entry.meta })
        })
    }

    canInsert(stack) { return capacityInSlots(this.slots(), stack) }

    insert(stack) {
        const norm = normalizeStack(stack)
        const inv = this.inventory
        if (!norm || !inv)
            return 0
        const limit = stackLimitFor(norm.id)
        const type = graphicForId(norm.id)
        let remaining = norm.amount
        const ordered = [...(inv.data?.at(-1) ?? []), ...(inv.data ?? []).slice(0, -1).flatMap(r => r ?? [])]
        const normOf = entry => {
            const id = entry ? idOf(entry.type) : null
            return entry && id && id !== 'air' && entry.amount > 0
                ? normalizeStack({ id, amount: entry.amount, durability: entry.durability, meta: entry.meta })
                : null
        }
        const mergeable = entry => {
            const cur = normOf(entry)
            return cur && cur.id === norm.id && !(isToolId(norm.id) && limit <= 1) &&
                cur.durability === norm.durability && metaKeyOf(cur.meta) === metaKeyOf(norm.meta) &&
                entry.amount < limit
        }
        for (const entry of ordered) {
            if (remaining <= 0)
                break
            if (mergeable(entry)) {
                const put = Math.min(limit - entry.amount, remaining)
                entry.amount += put
                remaining -= put
            }
        }
        for (const entry of ordered) {
            if (remaining <= 0)
                break
            const cur = normOf(entry)
            if (cur)
                continue
            const put = Math.min(limit, remaining)
            entry.type = type
            entry.amount = put
            entry.durability = isToolId(norm.id) ? norm.durability : undefined
            try { entry.meta = cloneMeta(norm.meta) } catch {}
            remaining -= put
        }
        const moved = norm.amount - remaining
        if (moved > 0)
            this.onChange?.()
        return moved
    }

    extract(filter, amount = 1) {
        const want = validAmount(amount)
        if (want <= 0)
            return null
        const group = firstGroup(this.slots(), filter)
        if (!group)
            return null
        const take = Math.min(want, group.total)
        let remaining = take
        for (const entry of this._entries()) {
            if (remaining <= 0)
                break
            const cur = normOfEntry(entry)
            if (!cur || stackKey(cur) !== group.key)
                continue
            const put = Math.min(entry.amount, remaining)
            entry.amount -= put
            remaining -= put
            if (entry.amount <= 0) {
                entry.amount = 0
                entry.type = BLOCKS.air
                entry.durability = undefined
                try { entry.meta = undefined } catch {}
            }
        }
        const got = take - remaining
        if (got <= 0)
            return null
        this.onChange?.()
        return { ...group.sample, amount: got }
    }

    canExtract(filter, amount = 1) {
        const want = validAmount(amount)
        const group = firstGroup(this.slots(), filter)
        return !!group && group.total >= want
    }

    totalOf(id) {
        const fid = typeof id === 'string' ? id : idOf(id)
        return this.slots().reduce((sum, s) => sum + (s && s.id === fid ? s.amount : 0), 0)
    }

    measure() { return measureOfSlots(this.slots()) }
}

function normOfEntry(entry) {
    if (!entry)
        return null
    const id = idOf(entry.type)
    if (!id || id === 'air' || !(entry.amount > 0))
        return null
    return normalizeStack({ id, amount: entry.amount, durability: entry.durability, meta: entry.meta })
}

// ---------------------------------------------------------------- cofre
export class ChestAdapter {
    constructor(chest, { onChange = null } = {}) {
        this.chest = chest
        this.onChange = onChange
    }

    get revision() { return this.chest?.revision ?? 0 }

    slots() {
        return (this.chest?.slots ?? []).map(slot => slot && slot.amount > 0
            ? normalizeStack({ id: idOf(slot.type), amount: slot.amount, durability: slot.durability, meta: slot.meta })
            : null)
    }

    canInsert(stack) { return capacityInSlots(this.slots(), stack) }

    insert(stack) {
        const norm = normalizeStack(stack)
        if (!norm || !this.chest)
            return 0
        const moved = this.chest.add(graphicForId(norm.id), norm.amount,
            { durability: norm.durability, meta: norm.meta })
        if (moved > 0)
            this.onChange?.()
        return moved
    }

    extract(filter, amount = 1) {
        if (!this.chest)
            return null
        const res = this.chest.extractSlot(filter, validAmount(amount))
        if (!res)
            return null
        this.onChange?.()
        return normalizeStack({ id: idOf(res.type), amount: res.amount, durability: res.durability, meta: res.meta })
    }

    canExtract(filter, amount = 1) {
        const group = firstGroup(this.slots(), filter)
        return !!group && group.total >= validAmount(amount)
    }

    totalOf(id) {
        const fid = typeof id === 'string' ? id : idOf(id)
        return this.slots().reduce((sum, s) => sum + (s && s.id === fid ? s.amount : 0), 0)
    }

    measure() { return measureOfSlots(this.slots()) }
}

// ---------------------------------------------------------------- horno
export class FurnaceAdapter {
    constructor(furnace, { onChange = null } = {}) {
        this.furnace = furnace
        this.onChange = onChange
    }

    get revision() { return this.furnace?.revision ?? 0 }

    _norm(type, amount, meta) {
        const id = type ? idOf(type) : null
        if (!id || id === 'air' || !(amount > 0))
            return null
        return normalizeStack({ id, amount, meta })
    }

    slots() {
        const f = this.furnace
        if (!f)
            return [null, null, null]
        return [
            this._norm(f.inputType, f.inputAmount, f.inputAmount > 0 ? f.inputMeta : undefined),
            this._norm(f.fuelType, f.fuelAmount, f.fuelAmount > 0 ? f.fuelMeta : undefined),
            this._norm(f.outputType, f.outputAmount, f.outputAmount > 0 ? f.outputMeta : undefined),
        ]
    }

    _slotCap(slot, current, norm) {
        if (!current)
            return slot === 'fuel' ? (isFuel(norm.id) ? 64 : 0) : (canSmelt(norm.id) ? 64 : 0)
        if (current.id !== norm.id || metaKeyOf(current.meta) !== metaKeyOf(norm.meta))
            return 0
        return Math.max(0, 64 - current.amount)
    }

    canInsert(stack) {
        const norm = normalizeStack(stack)
        const f = this.furnace
        if (!norm || !f)
            return 0
        const [input, fuel, output] = this.slots()
        let inputCap = 0
        if (canSmelt(norm.id)) {
            const recipe = smeltFor(norm.id)
            const outOk = !output || !recipe || idOf(f.outputType) === recipe.outputId
            inputCap = outOk ? this._slotCap('input', input, norm) : 0
        }
        const fuelCap = isFuel(norm.id) ? this._slotCap('fuel', fuel, norm) : 0
        return inputCap + fuelCap
    }

    insert(stack) {
        const norm = normalizeStack(stack)
        const f = this.furnace
        if (!norm || !f)
            return 0
        const [input, fuel, output] = this.slots()
        const type = graphicForId(norm.id)
        let remaining = norm.amount
        let moved = 0
        // Misma puerta que canInsert: con una salida incompatible presente,
        // la ruta input acepta 0 (la ruta fuel sigue disponible). Así una
        // inserción DIRECTA nunca cuela un fundible que el horno no podría
        // cocinar sin mezclar productos en la salida.
        const recipe = smeltFor(norm.id)
        const outOk = !output || !recipe || idOf(f.outputType) === recipe.outputId
        // Fundible → input primero; combustible → fuel; ambos ⇒ input primero
        // y el resto a fuel (reglas vanilla de addInput/addFuel).
        if (outOk && canSmelt(norm.id) && (!input || (input.id === norm.id && metaKeyOf(input.meta) === metaKeyOf(norm.meta)))) {
            const acc = f.addInput(type, remaining)
            if (acc > 0) {
                f.inputMeta = cloneMeta(norm.meta)
                remaining -= acc
                moved += acc
            }
        }
        if (remaining > 0 && isFuel(norm.id) &&
            (!fuel || (fuel.id === norm.id && metaKeyOf(fuel.meta) === metaKeyOf(norm.meta)))) {
            const acc = f.addFuel(type, remaining)
            if (acc > 0) {
                f.fuelMeta = cloneMeta(norm.meta)
                remaining -= acc
                moved += acc
            }
        }
        if (moved > 0)
            this.onChange?.()
        return moved
    }

    extract(filter, amount = 1) {
        const f = this.furnace
        if (!f)
            return null
        const output = this.slots()[2]
        if (!output || !matchesFilter(output, filter))
            return null
        const take = Math.min(validAmount(amount), output.amount)
        const moved = f.takeOutput(take)
        if (moved <= 0)
            return null
        if (f.outputAmount <= 0)
            f.outputMeta = undefined
        this.onChange?.()
        return { ...output, amount: moved }
    }

    canExtract(filter, amount = 1) {
        const output = this.slots()[2]
        return !!output && matchesFilter(output, filter) && output.amount >= validAmount(amount)
    }

    totalOf(id) {
        const fid = typeof id === 'string' ? id : idOf(id)
        return this.slots().reduce((sum, s) => sum + (s && s.id === fid ? s.amount : 0), 0)
    }

    measure() {
        const total = this.slots().reduce((sum, s) => sum + (s ? s.amount : 0), 0)
        return Math.max(0, Math.min(15, Math.round((total / (3 * 64)) * 15)))
    }
}

// ---------------------------------------------------------------- buffer genérico
export class BufferAdapter {
    constructor({ slotCount = 9, limit = 64, accept = null, onChange = null, slots = null } = {}) {
        this.slotCount = Math.max(1, Math.floor(Number(slotCount) || 9))
        this.limit = limit
        this.accept = accept
        this.onChange = onChange
        this._revision = 0
        this._slots = new Array(this.slotCount).fill(null)
        if (slots)
            this.deserialize(slots)
    }

    get revision() { return this._revision }

    _limitFor(id) {
        const raw = typeof this.limit === 'function' ? this.limit(id) : this.limit
        const n = Math.floor(Number(raw) || 0)
        return n > 0 ? Math.min(64, Math.max(1, n)) : stackLimitFor(id)
    }

    _bump() { this._revision++ }

    slots() { return this._slots.map(s => (s ? { ...s, meta: cloneMeta(s.meta) } : null)) }

    canInsert(stack) {
        const norm = normalizeStack(stack)
        if (!norm || (this.accept && this.accept(norm) === false))
            return 0
        let cap = 0
        const limit = this._limitFor(norm.id)
        for (const slot of this._slots) {
            if (!slot)
                cap += limit
            else if (slot.id === norm.id && !(isToolId(norm.id) && limit <= 1) &&
                slot.durability === norm.durability && metaKeyOf(slot.meta) === metaKeyOf(norm.meta))
                cap += Math.max(0, limit - slot.amount)
        }
        return cap
    }

    insert(stack) {
        const norm = normalizeStack(stack)
        if (!norm || (this.accept && this.accept(norm) === false))
            return 0
        const limit = this._limitFor(norm.id)
        let remaining = norm.amount
        for (const slot of this._slots) {
            if (remaining <= 0)
                break
            if (slot && slot.id === norm.id && slot.durability === norm.durability &&
                metaKeyOf(slot.meta) === metaKeyOf(norm.meta) &&
                !(isToolId(norm.id) && limit <= 1) && slot.amount < limit) {
                const put = Math.min(limit - slot.amount, remaining)
                slot.amount += put
                remaining -= put
            }
        }
        for (let i = 0; i < this._slots.length && remaining > 0; i++) {
            if (!this._slots[i]) {
                const put = Math.min(limit, remaining)
                this._slots[i] = { ...norm, amount: put, meta: cloneMeta(norm.meta) }
                remaining -= put
            }
        }
        const moved = norm.amount - remaining
        if (moved > 0) {
            this._bump()
            this.onChange?.()
        }
        return moved
    }

    extract(filter, amount = 1) {
        const want = validAmount(amount)
        if (want <= 0)
            return null
        const group = firstGroup(this.slots(), filter)
        if (!group)
            return null
        const take = Math.min(want, group.total)
        let remaining = take
        for (let i = 0; i < this._slots.length && remaining > 0; i++) {
            const slot = this._slots[i]
            if (!slot || stackKey(slot) !== group.key)
                continue
            const put = Math.min(slot.amount, remaining)
            slot.amount -= put
            remaining -= put
            if (slot.amount <= 0)
                this._slots[i] = null
        }
        const got = take - remaining
        if (got <= 0)
            return null
        this._bump()
        this.onChange?.()
        return { ...group.sample, amount: got }
    }

    canExtract(filter, amount = 1) {
        const group = firstGroup(this.slots(), filter)
        return !!group && group.total >= validAmount(amount)
    }

    totalOf(id) {
        const fid = typeof id === 'string' ? id : idOf(id)
        return this._slots.reduce((sum, s) => sum + (s && s.id === fid ? s.amount : 0), 0)
    }

    measure() { return measureOfSlots(this.slots()) }

    clear() {
        this._slots.fill(null)
        this._bump()
        this.onChange?.()
    }

    serialize() { return this.slots() }

    deserialize(data) {
        this._slots = new Array(this.slotCount).fill(null)
        if (!Array.isArray(data))
            return this
        for (let i = 0; i < Math.min(this.slotCount, data.length); i++) {
            const norm = normalizeStack(data[i])
            if (norm)
                this._slots[i] = { ...norm, meta: cloneMeta(norm.meta) }
        }
        this._bump()
        return this
    }
}

// ---------------------------------------------------------------- máquina (in/out)
export class MachineAdapter {
    constructor(inAdapter, outAdapter, { onChange = null } = {}) {
        this.in = inAdapter
        this.input = inAdapter
        this.out = outAdapter
        this.output = outAdapter
        this.onChange = onChange
    }

    get revision() { return (this.in?.revision ?? 0) + (this.out?.revision ?? 0) }

    slots() { return [...(this.in?.slots() ?? []), ...(this.out?.slots() ?? [])] }

    canInsert(stack) { return this.in ? this.in.canInsert(stack) : 0 }

    insert(stack) {
        const moved = this.in ? this.in.insert(stack) : 0
        if (moved > 0)
            this.onChange?.()
        return moved
    }

    extract(filter, amount = 1) {
        const res = this.out ? this.out.extract(filter, amount) : null
        if (res)
            this.onChange?.()
        return res
    }

    /**
     * Restauración fiel al origen (rollback de transferOnce): devuelve el
     * stack al buffer `out` del que salió `extract`, con la lógica de
     * fusión de ese buffer. `insert` entra por `in` y NO sirve para
     * deshacer una extracción de `out` (cambiaría de buffer o se perdería
     * con `in` lleno). Devuelve las unidades restauradas.
     */
    restore(stack) {
        const norm = normalizeStack(stack)
        if (!norm || !this.out)
            return 0
        const moved = this.out.insert(norm)
        if (moved > 0)
            this.onChange?.()
        return moved
    }

    canExtract(filter, amount = 1) { return this.out ? this.out.canExtract(filter, amount) : false }

    totalOf(id) {
        const fid = typeof id === 'string' ? id : idOf(id)
        return (this.in?.totalOf(fid) ?? 0) + (this.out?.totalOf(fid) ?? 0)
    }

    measure() { return measureOfSlots(this.slots()) }
}

// ---------------------------------------------------------------- transferencia atómica
/**
 * Buffer de tránsito de última instancia para el rollback: solo se usa si
 * ni `restore` ni `insert` de la fuente aceptan el resto (no debería
 * ocurrir: el destino se simula con canInsert>=take ANTES de extraer y se
 * extrae solo lo aceptado, así que el rollback es excepcional y el resto
 * cabe siempre donde salió). Si aun así un adaptador lo rechazara, el
 * resto queda AQUÍ, observable en `transferTransit`, nunca destruido.
 */
export const transferTransit = new BufferAdapter({ slotCount: 1024 })

/**
 * §16 (Etapa V-B): metadatos del buffer de tránsito. Cuando un resto no
 * cabe ni en destino ni en origen, `transferOnce` anota aquí la pila con
 * el destino/origen intentados EN EL MOMENTO DEL FALLO; `drainTransferTransit()`
 * reintenta insertarla en destino (o devolverla al origen) más tarde.
 * Entradas: `{stack:{id,amount,durability?,meta?}, src, dst, at}` con
 * referencias vivas a los adaptadores (se retiran al drenar del todo).
 */
export const transferTransitMeta = []

function recordTransit(stack, src, dst) {
    const norm = normalizeStack(stack)
    if (!norm)
        return
    transferTransitMeta.push({ stack: { ...norm }, src: src ?? null, dst: dst ?? null, at: Date.now() })
    // Crítico B (incierto, acotado): la meta no crece sin límite; al pasar
    // el tope se olvida la ruta de reintento más antigua (la pila SIGUE en
    // el buffer de tránsito, observable vía transferTransitCount).
    if (transferTransitMeta.length > 512)
        transferTransitMeta.splice(0, transferTransitMeta.length - 512)
}

/** Unidades en el buffer de tránsito (para `auto.transit()`). */
export function transferTransitCount() {
    return transferTransit.slots().reduce((sum, s) => sum + (s ? s.amount : 0), 0)
}

/**
 * Reintenta entregar lo que quedó en `transferTransit`: primero al
 * destino intentado y, si no cabe, de vuelta al origen registrado.
 * Una pasada por entrada; lo que siga sin caber vuelve al tránsito con
 * su meta actualizada (nunca se pierde). Devuelve las unidades movidas.
 */
export function drainTransferTransit() {
    if (!transferTransitMeta.length)
        return 0
    let movedTotal = 0
    for (const entry of [...transferTransitMeta]) {
        const stack = normalizeStack(entry.stack)
        if (!stack || stack.amount <= 0) {
            const at = transferTransitMeta.indexOf(entry)
            if (at >= 0)
                transferTransitMeta.splice(at, 1)
            continue
        }
        let taken = null
        try {
            taken = transferTransit.extract(
                { id: stack.id, durability: stack.durability, meta: stack.meta }, stack.amount)
        } catch { taken = null }
        if (!taken || !(taken.amount > 0)) {
            // La pila ya no está en tránsito (movida por fuera): meta obsoleta.
            const at = transferTransitMeta.indexOf(entry)
            if (at >= 0)
                transferTransitMeta.splice(at, 1)
            continue
        }
        let left = taken.amount
        for (const target of [entry.dst, entry.src]) {
            if (left <= 0)
                break
            if (!target || target === transferTransit || typeof target.insert !== 'function')
                continue
            let got = 0
            try { got = normalizeAmount(target.insert({ ...taken, amount: left })) } catch { got = 0 }
            got = Math.min(got, left)
            left -= got
            movedTotal += got
        }
        if (left > 0) {
            try { transferTransit.insert({ ...taken, amount: left }) } catch {}
        }
        const remaining = stack.amount - taken.amount + left
        if (remaining <= 0) {
            const at = transferTransitMeta.indexOf(entry)
            if (at >= 0)
                transferTransitMeta.splice(at, 1)
        } else {
            entry.stack = { ...stack, amount: remaining }
        }
    }
    return movedTotal
}

/**
 * Pilas del buffer de tránsito SIN meta de reintento (su ruta se perdió al
 * acotar `transferTransitMeta`, crítico B r2): diagnóstico observable vía
 * `auto.transitOrphans()`. No se pueden entregar (destino desconocido),
 * pero jamás desaparecen en silencio: siguen en el buffer y aquí se listan.
 */
export function transferTransitOrphans() {
    const metaByKey = new Map()
    const keyOf = s => `${s.id}|${s.durability ?? ''}`
    for (const entry of transferTransitMeta) {
        const s = entry.stack
        if (s)
            metaByKey.set(keyOf(s), (metaByKey.get(keyOf(s)) ?? 0) + (s.amount || 0))
    }
    const out = []
    for (const slot of transferTransit.slots()) {
        if (!slot || !(slot.amount > 0))
            continue
        const k = keyOf(slot)
        const covered = metaByKey.get(k) ?? 0
        if (covered >= slot.amount) {
            metaByKey.set(k, covered - slot.amount)
            continue
        }
        metaByKey.set(k, 0)
        out.push({
            id: slot.id, amount: slot.amount - covered,
            ...(slot.durability != null ? { durability: slot.durability } : {}),
        })
    }
    return out
}

function restoreToSource(src, stack, dst = null) {
    const norm = normalizeStack(stack)
    if (!norm)
        return 0
    let restored = typeof src.restore === 'function' ? src.restore(norm) : undefined
    if (restored == null)
        restored = src.insert(norm)
    restored = Math.min(normalizeAmount(restored), norm.amount)
    if (restored < norm.amount) {
        const rest = { ...norm, amount: norm.amount - restored }
        const intoTransit = transferTransit.insert(rest)
        if (intoTransit > 0)
            recordTransit({ ...rest, amount: intoTransit }, src, dst)
        restored += intoTransit
    }
    return restored
}

export function transferOnce(src, dst, filter, amount = 1) {
    const want = normalizeAmount(amount)
    if (want <= 0 || !src || !dst || src === dst)
        return 0
    for (const fn of ['slots', 'canInsert', 'insert', 'extract'])
        if (typeof src[fn] !== 'function' || typeof dst[fn] !== 'function')
            return 0
    const groups = exactGroups(src.slots()).filter(g => matchesFilter(g.sample, filter))
    if (!groups.length)
        return 0
    for (const group of groups) {
        const take = Math.min(want, group.total)
        const candidate = { ...group.sample, amount: take }
        const cap = normalizeAmount(dst.canInsert(candidate))
        if (cap < take)
            continue
        if (typeof src.canExtract === 'function' && !src.canExtract(
            { id: candidate.id, durability: candidate.durability, meta: candidate.meta }, take))
            continue
        const exactFilter = { id: candidate.id, durability: candidate.durability, meta: candidate.meta }
        const extracted = src.extract(exactFilter, take)
        if (!extracted || extracted.amount !== take) {
            if (extracted && extracted.amount > 0)
                restoreToSource(src, extracted, dst)
            continue
        }
        const moved = dst.insert(extracted)
        if (moved < extracted.amount) {
            // Rollback fiel al origen: `restore` (si existe) devuelve el
            // resto al buffer del que salió —en MachineAdapter, `out`, no
            // `in`— y se comprueba su retorno; lo que ni así cupiera va al
            // buffer de tránsito. Con la simulación previa honesta este
            // camino es excepcional, pero ya no puede perder ítems.
            const back = normalizeStack({ ...extracted, amount: extracted.amount - Math.max(0, moved) })
            if (back)
                restoreToSource(src, back, dst)
            return Math.max(0, moved)
        }
        return moved
    }
    return 0
}

// Factorías cortas (mismo contrato, menos ruido en shell).
export const createInventoryAdapter = (inv, opts) => new InventoryAdapter(inv, opts)
export const createChestAdapter = (chest, opts) => new ChestAdapter(chest, opts)
export const createFurnaceAdapter = (furnace, opts) => new FurnaceAdapter(furnace, opts)
export const createBufferAdapter = opts => new BufferAdapter(opts)

export default transferOnce
