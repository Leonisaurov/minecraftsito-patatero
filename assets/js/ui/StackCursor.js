"use strict"

/**
 * Ergonomía de inventario — Etapa V.6, Frente D.
 *
 * Operaciones frecuentes con UNA sola acción, compartidas por cofre/horno y
 * cualquier vista que use `InventoryGrid`:
 *  - clic izquierdo: tomar el stack / soltarlo (intercambiar si es distinto);
 *  - clic derecho: partir la pila por la mitad (cursor vacío) o soltar UNA
 *    unidad (cursor con objeto); con Shift, transferencia rápida;
 *  - arrastre: el stack viaja en un `CursorSlot` que sigue al puntero/dedo.
 *
 * No toca la simulación: todo se hace sobre adaptadores `{get, set}` y el
 * inventario avisa con `bump()` como siempre. El cursor se devuelve al cerrar
 * para no perder objetos.
 */
import { BLOCKS } from "../graphics/game_assets.js"
import { idOf, isToolId, stackLimitFor } from "../game/blocks.js"
import { mouse } from "../inputs.js"
import ItemSlot from "./ItemSlot.js"

const empty = () => ({ type: BLOCKS.air, amount: 0, durability: undefined })
const isAir = stack => !stack || !stack.type || idOf(stack.type) === 'air' || !(stack.amount > 0)
const copy = stack => isAir(stack)
    ? empty()
    : { type: stack.type, amount: stack.amount, durability: stack.durability }

const sameStack = (a, b) => {
    if (isAir(a) || isAir(b))
        return false
    if (idOf(a.type) !== idOf(b.type))
        return false
    if (!isToolId(a.type) || stackLimitFor(a.type) <= 1)
        return true
    return (a.durability ?? null) === (b.durability ?? null)
}

/** Ranura flotante: el objeto «en la mano» sigue al ratón o al dedo. */
export class CursorSlot extends ItemSlot {
    click() { return false }
    draw() {
        if (this.visibility !== 'VISIBLE')
            return
        this.position.x = mouse.x - this.size.x / 2
        this.position.y = mouse.y - this.size.y / 2
        super.draw()
    }
}

/**
 * Cursor de stack. `origin` recuerda de dónde se tomó para devolverlo al
 * cerrar el menú si el jugador no lo colocó.
 */
export class StackCursor {
    constructor(onChange = null) {
        this.held = empty()
        this.origin = null
        this.onChange = onChange
    }

    get isEmpty() { return isAir(this.held) }
    get view() { return this._view ?? null }
    setView(view) {
        this._view = view
        this.paint()
    }

    paint() {
        this._view?.setItem(this.held.type, this.held.amount ?? 0)
        try { this._view?.invalidatePaint?.() } catch {}
    }

    clear() {
        this.held = empty()
        this.origin = null
        this.paint()
    }

    /** Devuelve lo que queda en el cursor a su origen, si aún cabe. */
    returnOrigin() {
        if (this.isEmpty || !this.origin || typeof this.origin.set !== 'function')
            return false
        const before = copy(this.origin.get())
        const adapter = this.origin
        const result = placeInto(this.held, adapter)
        if (!result && isAir(before))
            adapter.set(copy(this.held))
        if (result || isAir(before)) {
            this.held = empty()
            this.paint()
            this.onChange?.()
            return true
        }
        return false
    }

    take(adapter, amount = null) {
        const cur = adapter.get()
        if (isAir(cur))
            return false
        const n = amount == null ? cur.amount : Math.min(cur.amount, Math.max(1, Math.floor(amount)))
        this.held = {
            type: cur.type,
            amount: n,
            durability: cur.durability,
        }
        const rest = { type: cur.type, amount: cur.amount - n, durability: cur.durability }
        adapter.set(isAir(rest) ? empty() : rest)
        this.origin = adapter
        this.paint()
        this.onChange?.()
        return true
    }
}

/**
 * Coloca `stack` en un adaptador: fusiona si es la misma pila y cabe, si no
 * intercambia. Devuelve true si hubo cambio.
 */
export function placeInto(stack, adapter) {
    if (isAir(stack))
        return false
    const dst = adapter.get()
    const limit = stackLimitFor(stack.type)
    if (!isAir(dst) && sameStack(dst, stack) && dst.amount < limit) {
        const moved = Math.min(stack.amount, limit - dst.amount)
        adapter.set({ type: dst.type, amount: dst.amount + moved, durability: dst.durability })
        stack.amount -= moved
        if (stack.amount <= 0)
            stack.type = BLOCKS.air
        return true
    }
    if (isAir(dst)) {
        const moved = Math.min(stack.amount, limit)
        adapter.set({ type: stack.type, amount: moved, durability: stack.durability })
        stack.amount -= moved
        if (stack.amount <= 0)
            stack.type = BLOCKS.air
        return true
    }
    // Intercambio: el destino pasa al cursor, el cursor al destino.
    const previous = copy(dst)
    adapter.set(copy(stack))
    Object.assign(stack, previous)
    return true
}

/**
 * Clic sobre una ranura. `opts`: `right` (partir / una unidad) y `quick`
 * (callback de transferencia rápida con Shift). Devuelve true si consumió.
 */
export function clickStack(cursor, adapter, opts = {}) {
    if (!cursor || !adapter || typeof adapter.get !== 'function')
        return false
    if (opts.shift && typeof opts.quick === 'function')
        return !!opts.quick()
    const cur = adapter.get()
    if (opts.right) {
        if (cursor.isEmpty) {
            // Mitad (redondeo arriba: 1 queda en la ranura si amount=3 → 2+1).
            const n = isAir(cur) ? 0 : Math.ceil(cur.amount / 2)
            if (!n)
                return false
            return cursor.take(adapter, n)
        }
        // Cursor con objeto: soltar UNA unidad (o intercambiar si no encaja).
        const one = { ...copy(cursor.held), amount: 1 }
        const changed = placeInto(one, adapter)
        if (changed) {
            cursor.held.amount -= 1
            if (cursor.held.amount <= 0)
                cursor.held = empty()
            cursor.paint()
            cursor.onChange?.()
        }
        return changed
    }
    if (cursor.isEmpty)
        return cursor.take(adapter)
    const changed = placeInto(cursor.held, adapter)
    if (changed) {
        cursor.paint()
        cursor.onChange?.()
    }
    return changed
}

/** Adaptador para un objeto con propiedades `type/amount/durability`. */
export const fieldAdapter = obj => ({
    get: () => ({ type: obj.type, amount: obj.amount, durability: obj.durability }),
    set: value => {
        obj.type = value.type
        obj.amount = value.amount
        obj.durability = value.durability
    },
})

export default StackCursor
