"use strict"

import { canvas } from "../canvas.js"
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { mouse } from "../inputs.js"
import setRect from "./setRect.js"
import ImageView from "./ImageView.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { Cord } from "./measures/cord.js"
import { RelativeLayout } from "./RelativeLayout.js"
import TextView from "./TextView.js"
import CloseButton from "./CloseButton.js"
import { View, VISIBILITY } from "./View.js"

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
    }

    /** Cierre único (X, clic fuera): pasa por el setter del jugador. */
    close() {
        if (this.player)
            this.player.is_inventory_open = false
        else
            this.visibility = VISIBILITY.INVISIBLE
        return true
    }

    /** Geometría del diálogo; la cámara real manda si ya está disponible. */
    metrics() {
        const cam = this.camera ?? globalThis.__world?.camera
        let size, tile, ox, oy
        if (cam && Number.isFinite(cam.size) && Number.isFinite(cam.tile_size)) {
            size = cam.size
            tile = cam.tile_size
            ox = Number.isFinite(cam.offset?.x) ? cam.offset.x : (canvas.width - size) / 2
            oy = Number.isFinite(cam.offset?.y) ? cam.offset.y : (canvas.height - size) / 2
        } else {
            size = Math.min(canvas.width, canvas.height)
            tile = size / 5
            ox = (canvas.width - size) / 2
            oy = (canvas.height - size) / 2
        }
        const X = ox + tile / 2
        const Y = oy + tile / 2
        // Tope por altura: en ventanas bajas (o con barras del navegador) el
        // ancho de la cámara dejaría el diálogo cortado por abajo. Reserva un
        // margen de media baldosa bajo la última fila/hotbar.
        const margin = tile * 0.25
        const maxWByHeight = (canvas.height - Y - margin) * 800 / 750
        const W = Math.max(1, Math.min(size - tile, maxWByHeight))
        const H = W * 750 / 800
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
            W, H, X, Y, sx, sy, stepX, stepY, cellX, cellY, craftX, craftY,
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
        // X arriba a la derecha del panel, tamaño táctil garantizado.
        const closeSize = Math.max(30, 36 * m.sx)
        setRect(this.closeButton, m.X + m.W - closeSize - 6 * m.sx,
            m.Y + 6 * m.sx, closeSize, closeSize)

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
}

export default InventoryView
