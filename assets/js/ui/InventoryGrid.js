"use strict"

/**
 * Rejilla de inventario reutilizable para cualquier menú (horno, creativo,
 * cofres, mods). Dibuja `rows` filas de 9 ranuras desde `inventory.data` y,
 * opcionalmente, una fila de hotbar aparte desde `inventory.hotbar_data`.
 *
 * Todas las ranuras quedan enlazadas a `inventory.revision`: el icono, la
 * cantidad y el borde de selección se actualizan solos cuando el inventario
 * cambia. El menú que la usa NO necesita llamar a refresh() para mantener la
 * hotbar sincronizada; basta con colocarla una vez con `layoutGrid()`.
 */
import ItemSlot from "./ItemSlot.js"
import { Cord } from "./measures/cord.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { VISIBILITY } from "./View.js"

export class InventoryGrid extends RelativeLayout {
    /**
     * @param {{
     *   inventory: object,
     *   rows?: number,
     *   hotbar?: boolean,
     *   onSlotClick?: ((row:number, col:number) => void) | null,
     *   onRightClick?: ((row:number, col:number) => void) | null,
     * }} options
     */
    constructor({ inventory, rows = 3, hotbar = true, onSlotClick = null,
        onRightClick = null } = {}) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.inventory = inventory
        this.rows = Math.max(0, Math.min(4, rows | 0))
        this.hasHotbar = hotbar !== false
        this.onSlotClick = onSlotClick
        this.onRightClick = onRightClick
        /** @type {Array<ItemSlot>} filas normales, en orden fila-mayor */
        this.slots = []
        /** @type {Array<ItemSlot>} fila de hotbar repetida (opcional) */
        this.hotbarSlots = []

        const revision = () => this.inventory?.revision ?? 0
        const entryAt = (row, col) => this.inventory?.entryAt?.(row, col)
        const isSelected = (row, col) =>
            this.inventory?.selected?.x === col &&
            this.inventory?.selected?.y === row

        const make = (row, col, target) => {
            const slot = new ItemSlot({ on_click: () => this.activate(row, col) })
            if (typeof onRightClick === 'function')
                slot.on_right_click = () => onRightClick(row, col)
            slot.slotRow = row
            slot.slotCol = col
            slot.bindEntry(() => entryAt(row, col), revision)
            slot.bindVersioned('highlight', () => isSelected(row, col), revision)
            target.push(slot)
            this.addView(slot)
        }

        for (let row = 0; row < this.rows; row++)
            for (let col = 0; col < 9; col++)
                make(row, col, this.slots)
        if (this.hasHotbar)
            for (let col = 0; col < 9; col++)
                make(this.rows, col, this.hotbarSlots)
    }

    /** ¿El grid y todos sus ancestros son visibles? */
    isVisibleInTree() {
        for (let view = this; view; view = view.father) {
            if (view.visibility !== VISIBILITY.VISIBLE)
                return false
        }
        return true
    }

    /**
     * Cerrado no se sincroniza: evita re-layouts del overlay por cada cambio
     * de inventario. Al abrir, la primera pasada aplica los bindings atrasados.
     */
    update(delta) {
        if (!this.isVisibleInTree())
            return
        super.update(delta)
    }

    /** Clic por defecto: seleccionar/intercambiar como en el inventario. */
    activate(row, col) {
        if (typeof this.onSlotClick === "function") {
            this.onSlotClick(row, col)
            return true
        }
        this.inventory?.selectSlot?.(col, row)
        globalThis.__game?.frame?.player?.syncHand?.()
        return true
    }

    /**
     * Los slots usan coordenadas absolutas del canvas, así que no se resta la
     * posición del grid (a diferencia de RelativeLayout). Devolver false fuera
     * de las ranuras deja pasar el clic al dim o a la vista de debajo.
     */
    click(cord) {
        for (let i = this.views.length - 1; i >= 0; i--) {
            if (this.views[i].click(cord))
                return true
        }
        return false
    }

    /**
     * Coloca todas las ranuras en el canvas. La hotbar va `gap` píxeles debajo
     * de la última fila. Dibujo y hit-test comparten exactamente estos rects.
     */
    layoutGrid(x, y, cell, stepX = cell, stepY = cell, gap = 0, font = 12) {
        this.slots.forEach((slot, i) => {
            const row = Math.floor(i / 9)
            const col = i % 9
            slot.layout(x + col * stepX, y + row * stepY, cell, font)
        })
        if (!this.hasHotbar)
            return
        const hotbarY = y + this.rows * stepY + gap
        this.hotbarSlots.forEach((slot, col) =>
            slot.layout(x + col * stepX, hotbarY, cell, font))
    }
}

export default InventoryGrid
