"use strict"

/**
 * Menú del cofre vanilla: rejilla propia 3×9 arriba y la bolsa abajo con
 * `InventoryGrid` (3 filas + hotbar enlazadas a `inventory.revision`).
 * Clic en la bolsa mete el stack en el cofre; clic en una ranura del cofre
 * lo devuelve a la bolsa (clic derecho sostenido: 1 unidad). Patrón
 * FurnaceView; la X es el CloseButton unico (ui/CloseButton.js).
 */
import { canvas } from "../canvas.js"
import { BLOCKS, dry } from "../graphics/game_assets.js"
import ImageView from "./ImageView.js"
import { idOf } from "../game/blocks.js"
import { CHEST_SLOTS, CHEST_MAX_STACK } from "../game/chest.js"
import { keys } from "../inputs.js"
import CloseButton from "./CloseButton.js"
import InventoryGrid from "./InventoryGrid.js"
import ItemSlot from "./ItemSlot.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { GuiTitle, guiTitleProps, guiTitleRect, placeGuiClose } from "./GuiChrome.js"
import { guiMetrics } from "./measures/gui.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"
import { StackCursor, CursorSlot, clickStack, fieldAdapter } from "./StackCursor.js"

const nameOf = type => type?.name ?? type?.id ?? "item"

export class ChestView extends RelativeLayout {
    constructor({ inventory, player = null, onChange = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = "chest"
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        this.onChange = onChange
        this.chest = null
        this.message = null
        this.messageAt = 0

        this.dim = new View({ bgcolor: "#00000066", on_click: () => this.hide() })
        // Fondo pergamino (cons2 C): textura GUI generada con las ranuras ya
        // horneadas en las coordenadas de resize(); solo visual.
        this.background = new ImageView({ src: dry("chest-gui") })
        this.background.clip_to_bounds = true
        this.title = new GuiTitle({ text: "Cofre", textProperties: guiTitleProps(2) })
        this.status = new TextView({
            text: "",
            // El aviso va DEBAJO del panel, sobre el terreno: crema claro.
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: "#e8d5a8" }),
        })
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({
            onclick: () => this.hide(),
        })

        // Cursor de stack: arrastre, división con clic derecho y transferencia
        // rápida con Shift / doble tap (equivalente táctil).
        this.cursor = new StackCursor(() => this.refresh())
        this.cursorView = new CursorSlot({ on_click: null })
        this.cursor.setView(this.cursorView)
        this._lastTap = { key: '', at: 0 }

        this.slots = []
        for (let i = 0; i < CHEST_SLOTS; i++) {
            const slot = new ItemSlot({ on_click: () => this.clickChestSlot(i) })
            slot.on_right_click = () => this.clickChestSlot(i, true)
            slot.slotName = `chest-${i}`
            this.slots.push(slot)
        }
        this.grid = new InventoryGrid({
            inventory, rows: 3, hotbar: true,
            onSlotClick: (row, col) => this.clickBagSlot(row, col),
            onRightClick: (row, col) => this.clickBagSlot(row, col, true),
        })

        // Fondos de ranura: solo borde (sin relleno) sobre la ranura
        // pergamino horneada en la textura de fondo (ver WorkbenchView).
        this.backings = []
        const backing = () => {
            const v = new View({ border: { width: 1, color: "#7a5f3d" } })
            this.backings.push(v)
            return v
        }
        for (let i = 0; i < CHEST_SLOTS + 36; i++)
            backing()

        for (const view of [this.dim, this.background, ...this.backings, this.title,
            this.status, this.closeButton, ...this.slots, this.grid, this.cursorView])
            this.addView(view)
    }

    open(chest) {
        this.chest = chest ?? null
        this.message = null
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    hide() {
        // Soltar lo que llevara el cursor: nunca se pierde un stack al cerrar.
        try { this.cursor?.returnOrigin() } catch {}
        this.cursor?.clear()
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    say(text) {
        this.message = String(text)
        this.messageAt = performance.now()
        this.status.set_text(this.message)
        this.invalidatePaint()
    }

    changed() {
        this.chest?.bump?.()
        try { this.onChange?.() } catch {}
        this.refresh()
    }

    refresh() {
        const chest = this.chest
        this.slots.forEach((slot, i) => {
            const cell = chest?.slots?.[i]
            slot.setItem(cell && cell.amount > 0 ? cell.type : BLOCKS.air, cell?.amount ?? 0)
        })
        const fresh = this.message && performance.now() - this.messageAt < 2200
        if (!fresh)
            this.status.set_text(chest ? "Clic: mueve el stack · clic derecho: 1 unidad" : "")
        this.invalidatePaint()
    }

    /** Adaptadores vivos para el cursor (cofre y bolsa comparten contrato). */
    chestAdapter(i) {
        const chest = this.chest
        return {
            get: () => {
                const c = chest?.slots?.[i]
                return c && c.amount > 0
                    ? { type: c.type, amount: c.amount, durability: c.durability }
                    : { type: BLOCKS.air, amount: 0 }
            },
            set: value => {
                if (!chest)
                    return
                if (!value.type || idOf(value.type) === 'air' || !(value.amount > 0))
                    chest.slots[i] = null
                else
                    chest.slots[i] = {
                        type: value.type, amount: value.amount, durability: value.durability,
                    }
                chest.bump?.()
                this.changed()
            },
        }
    }

    bagAdapter(row, col) {
        const entry = this.inventory?.entryAt?.(row, col)
        const adapter = fieldAdapter(entry)
        return {
            get: adapter.get,
            set: value => { adapter.set(value); this.inventory?.bump?.(); this.changed() },
        }
    }

    /** Doble tap = equivalente táctil del Shift-clic (misma transferencia). */
    _doubleTap(key) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const quick = this._lastTap.key === key && now - this._lastTap.at < 420
        this._lastTap = quick ? { key: '', at: 0 } : { key, at: now }
        return quick
    }

    clickChestSlot(i, right = false) {
        return clickStack(this.cursor, this.chestAdapter(i), {
            right: !!right,
            shift: !right && (!!keys.Shift || this._doubleTap(`c${i}`)),
            quick: () => this.transferFromChest(i),
        })
    }

    clickBagSlot(row, col, right = false) {
        return clickStack(this.cursor, this.bagAdapter(row, col), {
            right: !!right,
            shift: !right && (!!keys.Shift || this._doubleTap(`b${row}:${col}`)),
            quick: () => this.transferFromBag(row, col),
        })
    }

    /** Bolsa → cofre: el stack completo de la entrada pulsada. */
    transferFromBag(row, col) {
        const chest = this.chest
        const inv = this.inventory
        if (!chest || !inv)
            return 0
        const entry = inv.entryAt?.(row, col)
        if (!entry || entry.type == BLOCKS.air || idOf(entry.type) === 'air' || entry.amount <= 0)
            return 0
        const label = nameOf(entry.type)
        const moved = chest.add(entry.type, entry.amount, { durability: entry.durability })
        if (!moved) {
            this.say("El cofre está lleno para ese material.")
            return 0
        }
        entry.amount -= moved
        if (entry.amount <= 0) {
            entry.amount = 0
            entry.type = BLOCKS.air
            entry.durability = undefined
        }
        inv.bump?.()
        this.changed()
        this.say(`Guardaste ${moved} ${label}.`)
        return moved
    }

    /** Cofre → bolsa; con el botón derecho, solo 1 unidad. */
    transferFromChest(index) {
        const chest = this.chest
        const inv = this.inventory
        if (!chest || !inv)
            return 0
        const cell = chest.slots[index]
        if (!cell || cell.amount <= 0) {
            // Vacía: meter desde la bolsa (mano/selección o primera pila).
            const entry = this.sourceEntry()
            if (!entry) {
                this.say("No hay nada en la bolsa para guardar.")
                return 0
            }
            const moved = chest.add(entry.type, Math.min(entry.amount, CHEST_MAX_STACK),
                { durability: entry.durability })
            if (!moved) {
                this.say("El cofre está lleno para ese material.")
                return 0
            }
            entry.amount -= moved
            if (entry.amount <= 0) {
                entry.amount = 0
                entry.type = BLOCKS.air
                entry.durability = undefined
            }
            inv.bump?.()
            this.changed()
            return moved
        }
        const wanted = keys.mouseRight ? 1 : cell.amount
        const added = inv.add_item?.(cell.type, wanted, { durability: cell.durability }) ?? 0
        if (!added) {
            this.say("Inventario lleno: no cabe.")
            return 0
        }
        cell.amount -= added
        if (cell.amount <= 0)
            chest.slots[index] = null
        this.changed()
        return added
    }

    sourceEntry() {
        const inv = this.inventory
        if (!inv)
            return null
        const selected = inv.selected
        if (selected && selected.x != null) {
            const entry = inv.entryAt?.(selected.y, selected.x)
            if (entry && entry.amount > 0 && idOf(entry.type) !== 'air')
                return entry
        }
        const hand = this.player?.hand
        if (hand && hand.amount > 0 && idOf(hand.type) !== 'air')
            return hand
        for (const entry of inv.hotbar_data ?? [])
            if (entry.amount > 0 && idOf(entry.type) !== 'air')
                return entry
        for (let y = 0; y < (inv.data?.length ?? 0) - 1; y++)
            for (const entry of inv.data[y] ?? [])
                if (entry.amount > 0 && idOf(entry.type) !== 'air')
                    return entry
        return null
    }

    update(delta) {
        super.update(delta)
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        if (this.message && performance.now() - this.messageAt > 2200) {
            this.message = null
            this.refresh()
        }
    }

    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        const m = guiMetrics(176, 166)
        const k = m.k
        const W = m.W
        const H = m.H
        const X = m.X
        const Y = m.Y
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.background, X, Y, W, H)
        const t = guiTitleRect(m)
        setRect(this.title, t.x, t.y, t.w, t.h)
        this.title.textProperties = guiTitleProps(k)
        this.title.textProperties.refresh(String(this.title.text ?? ''))
        placeGuiClose(this.closeButton, m)
        setRect(this.status, X + 4 * k, Y + H + 6, W - 8 * k, 16)
        this.slots.forEach((slot, i) => {
            const row = Math.floor(i / 9), col = i % 9
            slot.layout(X + (8 + col * 18) * k, Y + (20 + row * 18) * k, 18 * k, 11)
        })
        this.grid.layoutGrid(X + 8 * k, Y + 84 * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)
        let bi = 0
        const backingAt = (ux, uy) => setRect(this.backings[bi++], X + ux * k, Y + uy * k, 18 * k, 18 * k)
        for (let i = 0; i < CHEST_SLOTS; i++)
            backingAt(8 + (i % 9) * 18, 20 + Math.floor(i / 9) * 18)
        for (let r = 0; r < 3; r++)
            for (let c = 0; c < 9; c++)
                backingAt(8 + c * 18, 84 + r * 18)
        for (let c = 0; c < 9; c++)
            backingAt(8 + c * 18, 142)
        this.cursorView.layout(0, 0, Math.max(38, 18 * k), Math.max(12, 11 * k))
        return this
    }
}

export default ChestView
