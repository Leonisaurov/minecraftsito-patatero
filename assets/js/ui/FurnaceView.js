"use strict"

/**
 * Menú del horno vanilla. La llama se llena al encenderse el combustible y se
 * vacía desde arriba según `burnRatio` (duración del material); la flecha se
 * rellena con `cookProgress`. Ambas son vistas propias para dibujarse solas.
 */
import { ctx, canvas } from "../canvas.js"
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { MAX_STACK, isFuel, isRipe, isWheat, canSmelt } from "../game/furnace.js"
import CloseButton from "./CloseButton.js"
import ImageView from "./ImageView.js"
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
import { keys } from "../inputs.js"
import { StackCursor, CursorSlot, clickStack, fieldAdapter } from "./StackCursor.js"

const clamp01 = value => value <= 0 ? 0 : value >= 1 ? 1 : value
const nameOf = type => type?.name ?? type?.id ?? "item"

function drawFlame(context, x, y, w, h) {
    const cx = x + w / 2
    // Exterior.
    context.beginPath()
    context.moveTo(cx, y)
    context.bezierCurveTo(x + w * 0.18, y + h * 0.38, x + w * 0.08, y + h * 0.72, cx, y + h)
    context.bezierCurveTo(x + w * 0.92, y + h * 0.72, x + w * 0.82, y + h * 0.38, cx, y)
    context.fillStyle = "#b83b12"
    context.fill()
    // Medio.
    context.beginPath()
    context.moveTo(cx, y + h * 0.28)
    context.bezierCurveTo(x + w * 0.30, y + h * 0.52, x + w * 0.24, y + h * 0.80,
        cx, y + h * 0.98)
    context.bezierCurveTo(x + w * 0.76, y + h * 0.80, x + w * 0.70, y + h * 0.52,
        cx, y + h * 0.28)
    context.fillStyle = "#ed7d1a"
    context.fill()
    // Núcleo.
    context.beginPath()
    context.moveTo(cx, y + h * 0.55)
    context.bezierCurveTo(x + w * 0.42, y + h * 0.70, x + w * 0.40, y + h * 0.86,
        cx, y + h * 0.98)
    context.bezierCurveTo(x + w * 0.60, y + h * 0.86, x + w * 0.58, y + h * 0.70,
        cx, y + h * 0.55)
    context.fillStyle = "#ffc84a"
    context.fill()
}

function arrowPath(context, x, y, w, h) {
    const shaftW = w * 16 / 23
    const shaftH = h * 6 / 18
    const top = y + h / 2 - shaftH / 2
    context.beginPath()
    context.rect(x, top, shaftW, shaftH)
    context.moveTo(x + shaftW, y)
    context.lineTo(x + w, y + h / 2)
    context.lineTo(x + shaftW, y + h)
    context.closePath()
}

/** Llama de combustible: se recorta desde arriba según lo que queda. */
class FlameView extends View {
    constructor({ getState }) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.getState = getState
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const x = this.position.x, y = this.position.y
        const w = this.size.x, h = this.size.y
        ctx.fillStyle = "#2a2a2a"
        ctx.fillRect(x, y, w, h)
        const ratio = clamp01(this.getState?.()?.burnRatio ?? 0)
        if (ratio <= 0)
            return
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y + h * (1 - ratio), w, h * ratio)
        ctx.clip()
        drawFlame(ctx, x, y, w, h)
        ctx.restore()
    }
}

/** Flecha de cocción: pista gris fija y relleno blanco de izquierda a derecha. */
class ProgressView extends View {
    constructor({ getState }) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.getState = getState
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const x = this.position.x, y = this.position.y
        const w = this.size.x, h = this.size.y
        ctx.fillStyle = "#c6c6c6"
        ctx.fillRect(x, y, w, h)
        ctx.fillStyle = "#8b8b8b"
        arrowPath(ctx, x, y, w, h)
        ctx.fill()
        const progress = clamp01(this.getState?.()?.cookProgress ?? 0)
        if (progress <= 0)
            return
        ctx.save()
        arrowPath(ctx, x, y, w, h)
        ctx.clip()
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(x, y, w * progress, h)
        ctx.restore()
    }
}

export class FurnaceView extends RelativeLayout {
    constructor({ inventory, player = null }) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = "furnace"
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        /** @type {import("../game/furnace.js").Furnace|null} */
        this.furnace = null
        this.message = null
        this.messageAt = 0
        this._revision = -1
        this._output = 0
        this._burn = -1
        this._progress = -1
        this._animAt = 0

        this.dim = new View({ bgcolor: "#00000066", on_click: () => this.hide() })
        this.background = new ImageView({ src: UI_GRAPHICS.furnace })
        this.title = new GuiTitle({ text: "Horno", textProperties: guiTitleProps(2) })
        this.statusBand = new View({ bgcolor: "#7a4f28dd" })
        this.status = new TextView({
            text: "",
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: "#f2dfb4" }),
        })
        this.status.slotName = "status"
        // La geometría del aviso la fija resize(); set_text no debe re-colocar
        // las 39 vistas del panel (misma razón que ItemSlot).
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({
            bgcolor: "#3a1f18", border: { width: 1, color: "#ffb347" },
            onclick: () => this.hide(),
        })

        this.inputSlot = new ItemSlot({ on_click: () => this.insertInput() })
        this.fuelSlot = new ItemSlot({ on_click: () => this.insertFuel() })
        this.outputSlot = new ItemSlot({ on_click: () => this.takeOutput() })
        this.inputSlot.slotName = "input"
        this.fuelSlot.slotName = "fuel"
        this.outputSlot.slotName = "output"

        this.flame = new FlameView({ getState: () => this.furnace })
        this.progress = new ProgressView({ getState: () => this.furnace })
        // Cursor compartido con el cofre: división de pilas y arrastre en la
        // bolsa; Shift/doble tap mete el stack directo en la ranura válida.
        this.cursor = new StackCursor(() => this.refresh())
        this.cursorView = new CursorSlot({ on_click: null })
        this.cursor.setView(this.cursorView)
        this._lastTap = { key: '', at: 0 }
        this.grid = new InventoryGrid({
            inventory, rows: 3, hotbar: true,
            onSlotClick: (row, col) => this.bagClick(row, col),
            onRightClick: (row, col) => this.bagClick(row, col, true),
        })

        for (const view of [this.dim, this.background, this.progress, this.flame,
            this.title, this.statusBand, this.status, this.closeButton,
            this.inputSlot, this.fuelSlot, this.outputSlot, this.grid, this.cursorView])
            this.addView(view)
    }

    open(furnace) {
        this.furnace = furnace
        this.message = null
        this._revision = -1
        this._output = furnace?.outputAmount ?? 0
        this._burn = -1
        this._progress = -1
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    hide() {
        try { this.cursor?.returnOrigin() } catch {}
        this.cursor?.clear()
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    _bagDoubleTap(key) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const quick = this._lastTap.key === key && now - this._lastTap.at < 420
        this._lastTap = quick ? { key: '', at: 0 } : { key, at: now }
        return quick
    }

    /** Bolsa: clic derecho parte la pila; Shift/doble tap la mete al horno. */
    bagClick(row, col, right = false) {
        const entry = this.inventory?.entryAt?.(row, col)
        if (!entry)
            return 0
        const adapter = fieldAdapter(entry)
        const quick = () => {
            const type = entry.type
            if (canSmelt(type) || isRipe(type))
                return this.insertInput()
            if (isFuel(type))
                return this.insertFuel()
            return 0
        }
        if (right)
            return clickStack(this.cursor, adapter, { right: true })
        if (!!keys.Shift || this._bagDoubleTap(`${row}:${col}`))
            return clickStack(this.cursor, adapter, { shift: true, quick })
        // Cursor vacío: tomar el stack (arrastre Minecraft); clic derecho
        // sobre otra ranura deposita una unidad y clic izquierdo, el resto.
        return clickStack(this.cursor, adapter, {})
    }

    /** @param {import("../game/furnace.js").Furnace} furnace */
    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    say(text) {
        this.message = String(text)
        this.messageAt = performance.now()
        this.status.set_text(this.message)
        this.invalidatePaint()
    }

    refresh() {
        const furnace = this.furnace
        this._revision = furnace?.revision ?? 0
        this._output = furnace?.outputAmount ?? 0
        this.inputSlot.setItem(furnace?.inputAmount > 0 ? furnace.inputType : BLOCKS.air,
            furnace?.inputAmount ?? 0)
        this.fuelSlot.setItem(furnace?.fuelAmount > 0 ? furnace.fuelType : BLOCKS.air,
            furnace?.fuelAmount ?? 0)
        this.outputSlot.setItem(furnace?.outputAmount > 0
            ? (furnace.outputType ?? BLOCKS.empanadillas) : BLOCKS.air,
            furnace?.outputAmount ?? 0)
        const fresh = this.message && performance.now() - this.messageAt < 2200
        if (fresh)
            this.status.set_text(this.message)
        else
            this.status.set_text(
                `${furnace?.inputAmount ?? 0} en horno · ${furnace?.outputAmount ?? 0} listas · ` +
                `${this.countBag(canSmelt)} en bolsa`,
            )
        this.invalidatePaint()
    }

    countBag(match) {
        const inv = this.inventory
        if (!inv)
            return 0
        let total = 0
        for (const row of inv.data ?? []) {
            for (const entry of row) {
                if (entry && match(entry.type))
                    total += entry.amount ?? 0
            }
        }
        return total
    }

    /** Selección explícita: slot elegido en el menú y, si no, la mano. */
    explicitEntry() {
        const inv = this.inventory
        const selected = inv?.selected
        if (selected && selected.x != null) {
            const entry = inv.entryAt?.(selected.y, selected.x)
            if (entry)
                return entry
        }
        return this.player?.hand ?? null
    }

    /** Fuente del material: selección, mano y, como comodidad, la bolsa. */
    sourceEntry(match) {
        const inv = this.inventory
        if (!inv)
            return null
        const explicit = this.explicitEntry()
        if (explicit && match(explicit.type) && explicit.amount > 0)
            return explicit
        for (const entry of inv.hotbar_data ?? []) {
            if (match(entry.type) && entry.amount > 0)
                return entry
        }
        for (let y = 0; y < (inv.data?.length ?? 0) - 1; y++) {
            for (const entry of inv.data[y] ?? []) {
                if (match(entry.type) && entry.amount > 0)
                    return entry
            }
        }
        return null
    }

    /** Consume una pila de la bolsa y la mete en la ranura del horno. */
    insert(match, target) {
        const furnace = this.furnace
        if (!furnace)
            return 0
        const entry = this.sourceEntry(match)
        if (!entry) {
            this.say(target === "input"
                ? "No hay material fundible en la bolsa (trigo-4 o tronco)."
                : "No hay combustible en la bolsa.")
            return 0
        }
        const inv = this.inventory
        const label = nameOf(entry.type)
        const wanted = Math.min(entry.amount ?? 0, MAX_STACK)
        const accepted = target === "input"
            ? furnace.addInput(entry.type, wanted)
            : furnace.addFuel(entry.type, wanted)
        if (!accepted) {
            const current = target === "input" ? furnace.inputType : furnace.fuelType
            const amount = target === "input" ? furnace.inputAmount : furnace.fuelAmount
            if (amount >= MAX_STACK)
                this.say(target === "input" ? "La entrada está llena." : "El combustible está lleno.")
            else if (amount > 0 && idOf(current) !== idOf(entry.type))
                this.say(target === "input"
                    ? "La entrada ya tiene otro material."
                    : "Ya hay otro combustible; vacíalo primero.")
            else
                this.say(target === "input" ? "Ese material no vale." : "Ese material no arde.")
            return 0
        }
        if (typeof inv?.consume === "function")
            inv.consume(entry, accepted)
        else if (entry) {
            entry.amount = Math.max(0, (entry.amount ?? 0) - accepted)
            if (entry.amount <= 0)
                entry.type = BLOCKS.air
            inv?.bump?.()
        }
        this.say(`Metiste ${accepted} ${label}.`)
        this.refresh()
        return accepted
    }

    insertInput() {
        const held = this.explicitEntry()
        if (held && isWheat(held.type) && !isRipe(held.type)) {
            this.say("El horno sólo acepta trigo fase 4 (maduro).")
            return 0
        }
        return this.insert(canSmelt, "input")
    }

    insertFuel() { return this.insert(isFuel, "fuel") }

    takeOutput() {
        const furnace = this.furnace
        const inv = this.inventory
        if (!furnace || !inv)
            return 0
        if (furnace.outputAmount <= 0) {
            this.say("Todavía no hay nada cocinado.")
            return 0
        }
        const outType = furnace.outputType ?? BLOCKS.empanadillas
        const wanted = furnace.takeOutput(MAX_STACK)
        let taken = 0
        for (let i = 0; i < wanted; i++) {
            if (!inv.add_item?.(outType))
                break
            taken++
        }
        if (taken < wanted)
            furnace.outputType = outType
        if (taken < wanted) {
            furnace.outputAmount += wanted - taken
            furnace.bump()
        }
        inv.bump?.()
        this.refresh()
        this.say(taken
            ? `Recogiste ${taken} ${nameOf(outType)}.${furnace.outputAmount
                ? ` Quedan ${furnace.outputAmount} en la salida.` : ""}`
            : "Inventario lleno: no cabe la salida.")
        return taken
    }

    update(delta) {
        super.update(delta)
        const furnace = this.furnace
        if (this.visibility !== VISIBILITY.VISIBLE || !furnace)
            return

        if (furnace.revision !== this._revision) {
            const grew = furnace.outputAmount > this._output
            this._revision = furnace.revision
            this._output = furnace.outputAmount
            if (grew)
                this.say(`¡${nameOf(furnace.outputType)} listo! Coge la salida.`)
            this.refresh()
        }

        const now = performance.now()
        if (now - this._animAt >= 80) {
            this._animAt = now
            const burn = furnace.burnRatio
            const progress = furnace.cookProgress
            if (burn !== this._burn || progress !== this._progress) {
                this._burn = burn
                this._progress = progress
                this.invalidatePaint?.()
            }
        }
        if (this.message && now - this.messageAt > 2200) {
            this.message = null
            this.refresh()
        }
    }

    resize() {
        // La raíz ocupa todo el canvas: sin size propio, ViewRoot.hitTest()
        // no encontraba la vista y los clics del menú no llegaban a las ranuras.
        setRect(this, 0, 0, canvas.width, canvas.height)
        // Métrica compartida: mismo ancho, margen y X que inventario/mesa/cofre.
        // La leyenda entra DENTRO del panel (banda propia bajo la textura):
        // el ref 182 = 166 de la GUI + 16 del pie.
        const m = guiMetrics(176, 182)
        const k = m.k
        const W = 176 * k
        const H = 166 * k
        const X = m.X
        const Y = m.Y

        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.background, X, Y, W, H)
        const t = guiTitleRect(m)
        setRect(this.title, t.x, t.y, t.w, t.h)
        this.title.textProperties = guiTitleProps(k)
        this.title.textProperties.refresh(String(this.title.text ?? ''))
        placeGuiClose(this.closeButton, m)
        const footY = Y + H + 2 * k
        const footH = Math.max(14, 14 * k)
        setRect(this.statusBand, X + m.margin, footY, W - 2 * m.margin, footH)
        setRect(this.status, X + m.margin + 3 * k, footY, W - 2 * m.margin - 6 * k, footH)
        this.status.textProperties.font_size = Math.max(11, Math.min(16, Math.round(11 * k)))
        setRect(this.flame, X + 56 * k, Y + 37 * k, 14 * k, 13 * k)
        setRect(this.progress, X + 78 * k, Y + 34 * k, 23 * k, 18 * k)

        this.inputSlot.layout(X + 56 * k, Y + 17 * k, 18 * k, 11)
        this.fuelSlot.layout(X + 56 * k, Y + 53 * k, 18 * k, 11)
        this.outputSlot.layout(X + 116 * k, Y + 35 * k, 18 * k, 11)
        this.grid.layoutGrid(X + 8 * k, Y + 84 * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)
        this.cursorView.layout(0, 0, Math.max(38, 18 * k), Math.max(12, 11 * k))
        return this
    }
}

export default FurnaceView
