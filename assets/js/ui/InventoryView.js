"use strict"

import { canvas } from "../canvas.js"
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { keyDown, mouse } from "../inputs.js"
import { RecipeBook } from "../shell/recipebook.js"
import Button from "./Button.js"
import RecipeBookView from "./RecipeBookView.js"
import setRect from "./setRect.js"
import { placeGuiClose } from "./GuiChrome.js"
import { guiMetrics } from "./measures/gui.js"
import ImageView from "./ImageView.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { Cord } from "./measures/cord.js"
import { RelativeLayout } from "./RelativeLayout.js"
import TextView from "./TextView.js"
import CloseButton from "./CloseButton.js"
import { View, VISIBILITY, ALIGN } from "./View.js"

/**
 * Diálogo de inventario dibujado con el sistema ui/ actual.
 * Toda la geometría sale de una única escala (sx, sy) para que el dibujo y el
 * hit-test usen exactamente las mismas coordenadas.
 */
export class InventoryView extends RelativeLayout {
    constructor({ inventory, player = null, camera = null }) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.inventory = inventory
        this.player = player
        this.camera = camera
        this.visibility = VISIBILITY.INVISIBLE
        this.skin_rotation = false
        /** @type {Array<{row:number,col:number,slot:RelativeLayout,icon:ImageView,amount:TextView}>} */
        this.slots = []

        // Primer hijo: oscurece el fondo; clic fuera del panel cierra (vía
        // `close()`, la misma que la tecla E: el setter del jugador).
        this.dim = new View({ bgcolor: '#00000077', on_click: () => this.close() })
        this.background = new ImageView({ src: UI_GRAPHICS.inventory })
        this.closeButton = new CloseButton({ onclick: () => this.close() })
        this.portrait = new ImageView({ src: UI_GRAPHICS.steve, flipX: false })
        this.portrait.bind('flipX', () => this.skin_rotation)
        this.background.clip_to_bounds = true
        this.portrait.clip_to_bounds = true

        this.addView(this.dim)
        this.addView(this.background)
        this.addView(this.portrait)
        this.buildSlots()
        // Al final: se dibuja por encima de los slots.
        this.addView(this.closeButton)

        // Etapa V.6: botón sobre la rejilla 2×2 y libro lateral. El libro lee
        // el registro real y usa `inventory.crafting` como rejilla.
        this.bookButton = new Button({
            text: 'Recetas', bgcolor: '#7a4f28',
            align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
            border: { color: '#f5e6c8', width: 1 },
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#f5e6c8' }),
            onclick: () => this.toggleRecipeBook(),
        })
        this.addView(this.bookButton)
        this.recipeBook = new RecipeBook({
            inventory: this.inventory, size: 2,
            gridSlots: () => this.inventory?.crafting ?? [],
            label: 'Inventario 2×2',
        })
        this.recipeBookView = new RecipeBookView({
            book: this.recipeBook,
            onClose: () => this.closeRecipeBook(),
        })
        this.recipeBookView.onAutofill = () => {
            this.refreshSelection()
            this.player?.syncHand?.()
        }
        this.addView(this.recipeBookView)
        keyDown('l', () => {
            if (this.visibility === VISIBILITY.VISIBLE)
                this.toggleRecipeBook()
        })
    }

    /** El libro se cierra antes que el inventario (nada se pierde). */
    closeRecipeBook() {
        const result = this.recipeBook.close()
        if (!result.ok) {
            this.recipeBookView.say(result.reason ?? 'No caben los materiales.')
            return false
        }
        this.recipeBookView.hide()
        return true
    }

    toggleRecipeBook() {
        if (this.recipeBookView.isOpen)
            return this.closeRecipeBook()
        this.recipeBookView.layout(this.metrics())
        this.recipeBookView.open()
        this.invalidatePaint()
        return true
    }

    /** Cierre único (X, clic fuera): pasa por el setter del jugador. */
    close() {
        if (this.recipeBookView?.isOpen && !this.closeRecipeBook())
            return false
        if (this.player)
            this.player.is_inventory_open = false
        else
            this.visibility = VISIBILITY.INVISIBLE
        return true
    }

    /** Geometría del diálogo; la cámara real manda si ya está disponible. */
    metrics() {
        // Misma métrica que el resto de GUIs: ancho común derivado del canvas,
        // centrado, con tope por altura. Antes usaba `cam.size - tile`, lo que
        // daba paneles de otro tamaño que el horno o el cofre.
        const m = guiMetrics(800, 750)
        const X = m.X
        const Y = m.Y
        const W = m.W
        const H = m.H
        const sx = W / 313
        const sy = H / 294
        const stepX = 31.75 * sx
        const stepY = 31.75 * sy
        const selX = X + 14.25 * sx
        const cellX = X + 16.25 * sx
        const cellY = Y + 150.5 * sy
        const craftX = selX + 141.75 * sx
        const craftY = Y + 46 * sy
        return {
            W, H, X, Y, margin: m.margin, close: m.close,
            sx, sy, stepX, stepY, cellX, cellY, craftX, craftY,
            entry: 26 * sy,
            font: 12 * sx,
            portrait: {
                x: selX + stepX + 46.5 * sx - 25 * sx,
                y: Y + 85 * sx,
                size: 50 * sx,
            },
        }
    }

    /** Coordenada de un slot en el espacio del canvas (dibujo y clic). */
    slotPos(row, col, m = this.metrics()) {
        if (row === 4) {
            if (col === 4)
                return { x: m.craftX + 98.5 * m.sx, y: m.craftY + 17.4 * m.sy }
            return {
                x: m.craftX + m.stepX * (col % 2),
                y: m.craftY + m.stepY * Math.floor(col / 2),
            }
        }
        const y = row === 3
            ? m.cellY + m.stepY * 3 + 7.75 * m.sy
            : m.cellY + m.stepY * row
        return { x: m.cellX + m.stepX * col, y }
    }

    entryAt(row, col) { return this.inventory.entryAt(row, col) }

    buildSlots() {
        const revision = () => this.inventory.revision
        const make = (row, col) => {
            const slot = new RelativeLayout({
                bgcolor: '#333333cc',
                border: { color: 'transparent', width: 2 },
            })
            const icon = new ImageView({ src: BLOCKS.air })
            const amount = new TextView({
                text: '',
                textProperties: new TextView.TextViewProperties({ font_size: 12, color: 'white' }),
            })
            slot.addView(icon)
            slot.addView(amount)
            icon.bindVersioned('src', () => this.entryAt(row, col).type, revision)
            amount.bindVersioned('text', () => {
                const n = this.entryAt(row, col).amount
                return n > 1 ? String(n) : ''
            }, revision)
            slot.on_click = () => {
                this.inventory.selectSlot(col, row)
                this.player?.syncHand?.()
            }
            this.addView(slot)
            this.slots.push({ row, col, slot, icon, amount })
        }
        for (let row = 0; row < 4; row++)
            for (let col = 0; col < 9; col++)
                make(row, col)
        for (let col = 0; col < 5; col++)
            make(4, col)
    }

    resize(father) {
        super.resize(father)
        if (!this.slots.length)
            return
        const m = this.metrics()
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.background, m.X, m.Y, m.W, m.H)
        setRect(this.portrait, m.portrait.x, m.portrait.y, m.portrait.size, m.portrait.size)
        // X única: mismo margen y 44 px táctiles que el resto de GUIs.
        placeGuiClose(this.closeButton, m)
        // Botón del libro a la derecha del resultado, sin tapar la rejilla.
        // buildSlots() ya dispara resize() antes de crearlos: guardas opt-in.
        if (this.bookButton) {
            // Debajo del resultado y dentro del panel: antes caía sobre el
            // borde de la rejilla con el texto a tamaño de titular.
            setRect(this.bookButton, m.craftX + 60 * m.sx, m.craftY + 60 * m.sy,
                64 * m.sx, 16 * m.sy)
            this.bookButton.textProperties.font_size = Math.max(10, Math.round(10 * m.sx))
            this.bookButton.textProperties.refresh(String(this.bookButton.text ?? ''))
        }
        this.recipeBookView?.layout(m)

        for (const s of this.slots) {
            const pos = this.slotPos(s.row, s.col, m)
            const entry = m.entry
            const inset = entry * 0.038
            setRect(s.slot, pos.x, pos.y, entry, entry)
            setRect(s.icon, inset, inset, entry - inset * 2, entry - inset * 2)
            setRect(s.amount, inset, entry - m.font - inset, entry - inset * 2, m.font)
            s.amount.textProperties.font_size = m.font
            s.amount.textProperties.refresh(String(s.amount.text ?? ''))
            s.slot.resize(this)
        }
    }

    /** Steve mira al cursor; la histéresis evita que parpadee en el centro. */
    trackCursor() {
        const p = this.portrait
        const center = p.position.x + p.size.x / 2
        if (!Number.isFinite(center))
            return
        if (mouse.x > center + 2 && this.skin_rotation !== false)
            this.skin_rotation = false
        else if (mouse.x < center - 2 && this.skin_rotation !== true)
            this.skin_rotation = true
    }

    refreshSelection() {
        const sel = this.inventory.selected ?? {}
        for (const s of this.slots)
            s.slot.border.color = sel.x === s.col && sel.y === s.row ? 'white' : 'transparent'
    }

    /**
     * La textura, el retrato y el marco deben dibujarse ANTES que los slots:
     * RelativeLayout pinta `views` en orden. Reordenar aquí evita que cualquier
     * inserción posterior los deje tapados por las vistas grises.
     */
    ensureDecorOrder() {
        const decor = [this.dim, this.background, this.portrait]
        const rest = this.views.filter(view => !decor.includes(view))
        const ordered = [...decor, ...rest]
        if (ordered.length !== this.views.length || ordered.some((view, i) => view !== this.views[i]))
            this.views = ordered
        for (const view of decor)
            view.visibility = VISIBILITY.VISIBLE
    }

    update(dt) {
        if (this.visibility === VISIBILITY.VISIBLE)
            this.trackCursor()
        // E fuera del libro cierra el inventario: devolver lo que el libro puso
        // aunque el cierre no pasara por close(). Una sola tentativa: si la
        // bolsa está llena se conserva la rejilla (no se pierde nada) y no se
        // reintenta 60 veces por segundo.
        if (this.recipeBook?.placed && this.visibility !== VISIBILITY.VISIBLE &&
            !this._bookReturnTried) {
            this._bookReturnTried = true
            this.recipeBook.close()
        }
        if (this.visibility === VISIBILITY.VISIBLE)
            this._bookReturnTried = false
        super.update(dt)
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        // camera.ui no llama a update(): los bindings se aplican aquí.
        this.update(0)
        this.refreshSelection()
        this.ensureDecorOrder()
        return super.draw()
    }

    /** @param {Cord} click coordenadas del canvas */
    click(click) {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return false
        // El libro (si está abierto) tiene prioridad: su panel consume los
        // clics interiores; fuera de él deja pasar al inventario.
        if (this.recipeBookView?.isOpen && this.recipeBookView.click(click))
            return true
        if (this.bookButton?.click(click))
            return true
        // Los slots consumen sin cerrar: un clic en una ranura selecciona,
        // no cae al dim (semántica View.click: handler ejecutado consume).
        for (let i = this.slots.length - 1; i >= 0; i--) {
            if (this.slots[i].slot.click(click))
                return true
        }
        if (this.closeButton.click(click))
            return true
        // Dentro del panel (pero fuera de slots/X) el clic se consume sin
        // cerrar; fuera del panel lo recoge el dim y cierra.
        const b = this.background
        const insidePanel = click.x >= b.position.x && click.x <= b.position.x + b.size.x &&
            click.y >= b.position.y && click.y <= b.position.y + b.size.y
        if (insidePanel)
            return true
        if (this.dim.click(click))
            return true
        return false
    }

    dispose() {
        try { this.recipeBookView?.search?.dispose?.() } catch {}
        try { this.recipeBook?.dispose?.() } catch {}
        super.dispose()
    }
}

export default InventoryView
