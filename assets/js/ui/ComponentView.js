"use strict"

/**
 * Panel de configuración de componentes (Etapa IV-C): repetidor (retardo
 * 1-4), temporizador (periodo 2-16), sensores (radio 1-5), facing (rotar)
 * y borrado de configuración. Estilo menú de Minecraft: panel pergamino con
 * ranuras cuadradas e iconos REALES del bloque, pasos −/+ y la bolsa debajo;
 * jamás una lista de texto con ids. Se abre con clic derecho sobre el
 * bloque configurables (patrón horno, lo cablea shell/mechanisms.js) y los
 * ciclos por interact sin UI (llave) siguen funcionando.
 *
 * El panel es genérico: mechanisms le pasa un descriptor
 * {title, icon, mode:'steps'|'range'|'facing', value, options, min, max,
 *  onSet(value), onRotate(), onClear(), status()} y la vista sólo pinta y
 * recoge clics. Sin descriptor (abierto a mano) muestra el repetidor.
 */
import { ctx, canvas } from "../canvas.js"
import { BLOCKS } from "../graphics/game_assets.js"
import CloseButton from "./CloseButton.js"
import InventoryGrid from "./InventoryGrid.js"
import ItemSlot from "./ItemSlot.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"

const clampRange = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** Ranura cuadrada con un glifo dibujado (pasos, flechas de facing, borrar). */
export class GlyphSlot extends View {
    constructor({ glyph = 'plus', on_click = null } = {}) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.glyph = glyph
        this.on_click = on_click
        this.selected = false
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const x = this.position.x, y = this.position.y
        const w = this.size.x, h = this.size.y
        const inset = Math.max(1, w * 0.08)
        ctx.fillStyle = this.selected ? '#8a6b45' : '#b9a37b'
        ctx.fillRect(x, y, w, h)
        ctx.fillStyle = '#cdbb92'
        ctx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2)
        ctx.strokeStyle = this.selected ? '#fbf7ee' : '#9d845c'
        ctx.lineWidth = Math.max(1, w * 0.05)
        ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2)
        const cx = x + w / 2, cy = y + h / 2
        const r = Math.min(w, h) * 0.26
        const lw = Math.max(2, w * 0.11)
        ctx.strokeStyle = this.selected ? '#fbf7ee' : '#3a2718'
        ctx.fillStyle = ctx.strokeStyle
        ctx.lineWidth = lw
        ctx.lineCap = 'square'
        ctx.beginPath()
        if (this.glyph === 'minus') {
            ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy)
        } else if (this.glyph === 'plus') {
            ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy)
            ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r)
        } else if (this.glyph === 'clear') {
            ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r)
            ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r)
        } else if (this.glyph.startsWith('arrow')) {
            // 0=este, 1=sur (abajo en pantalla), 2=oeste, 3=norte (arriba).
            const dir = Number(this.glyph.slice(5)) || 0
            const vx = [1, 0, -1, 0][dir], vy = [0, 1, 0, -1][dir]
            const px = -vy, py = vx
            ctx.moveTo(cx - vx * r, cy - vy * r)
            ctx.lineTo(cx + vx * r, cy + vy * r)
            ctx.moveTo(cx + vx * r, cy + vy * r)
            ctx.lineTo(cx + vx * r - px * r * 0.8 - vx * r * 0.8,
                cy + vy * r - py * r * 0.8 - vy * r * 0.8)
            ctx.moveTo(cx + vx * r, cy + vy * r)
            ctx.lineTo(cx + vx * r + px * r * 0.8 - vx * r * 0.8,
                cy + vy * r + py * r * 0.8 - vy * r * 0.8)
        } else if (this.glyph === 'rotate') {
            ctx.arc(cx, cy, r, Math.PI * 0.3, Math.PI * 1.8)
            ctx.moveTo(cx + r * 0.95, cy - r * 0.55)
            ctx.lineTo(cx + r * 1.1, cy + r * 0.25)
            ctx.lineTo(cx + r * 0.25, cy - r * 0.05)
        }
        ctx.stroke()
    }
}

const MAX_STEP_SLOTS = 5

export class ComponentView extends RelativeLayout {
    constructor({ inventory = null, player = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = 'component'
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        this.descriptor = null
        this.target = null
        this._platformField = 0

        this.dim = new View({ bgcolor: '#00000066', on_click: () => this.hide() })
        // Fondo del panel como hermano (patrón FurnaceView): los hijos de un
        // layout anidado se dibujan RELATIVOS a él; aquí toda la geometría es
        // absoluta de canvas, así que cuelgan de la raíz (0,0).
        this.panel = new View({
            bgcolor: '#e7d6ae',
            border: { width: 2, color: '#865b2f' },
        })
        this.title = new TextView({
            text: 'Componente',
            textProperties: new TextView.TextViewProperties({ font_size: 16, color: '#4b3320' }),
        })
        this.status = new TextView({
            text: '',
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#7a5a35' }),
        })
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({
            bgcolor: '#3a1f18', border: { width: 1, color: '#ffb347' },
            onclick: () => this.hide(),
        })
        // Ranura del bloque configurado (icono real) + ranuras de valores.
        this.iconSlot = new ItemSlot({ on_click: () => 0 })
        this.stepSlots = []
        for (let i = 0; i < MAX_STEP_SLOTS; i++) {
            const slot = new ItemSlot({ on_click: () => this.selectSlot(i) })
            this.stepSlots.push(slot)
        }
        this.minusSlot = new GlyphSlot({ glyph: 'minus', on_click: () => this.cycle(-1) })
        this.plusSlot = new GlyphSlot({ glyph: 'plus', on_click: () => this.cycle(1) })
        this.rotateSlot = new GlyphSlot({ glyph: 'rotate', on_click: () => this.rotate() })
        this.clearSlot = new GlyphSlot({ glyph: 'clear', on_click: () => this.clear() })
        this.faceSlots = []
        for (let dir = 0; dir < 4; dir++) {
            const slot = new GlyphSlot({
                glyph: `arrow${dir}`,
                on_click: () => this.setFacing(dir),
            })
            this.faceSlots.push(slot)
        }
        this.grid = inventory ? new InventoryGrid({ inventory, rows: 3, hotbar: true }) : null

        this.addView(this.dim)
        this.addView(this.panel)
        this.addView(this.title)
        this.addView(this.status)
        this.addView(this.closeButton)
        this.addView(this.iconSlot)
        for (const slot of this.stepSlots) this.addView(slot)
        this.addView(this.minusSlot)
        this.addView(this.plusSlot)
        this.addView(this.rotateSlot)
        this.addView(this.clearSlot)
        for (const slot of this.faceSlots) this.addView(slot)
        if (this.grid) this.addView(this.grid)
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    /** Abre para un destino {x,y,id} con el descriptor de mechanisms. */
    openFor(target, descriptor) {
        this.target = target ?? null
        this.descriptor = descriptor ?? null
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    hide() {
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    state() {
        const d = this.descriptor
        return {
            open: this.isOpen,
            title: d?.titleText ?? this.title.text ?? '',
            mode: d?.mode ?? 'steps',
            value: typeof d?.getValue === 'function' ? d.getValue()
                : (d?.value ?? null),
            target: this.target ? { x: this.target.x, y: this.target.y, id: this.target.id } : null,
        }
    }

    /** Valor actual del descriptor (los modos range/steps comparten campo). */
    currentValue() {
        const d = this.descriptor
        if (!d) return null
        if (typeof d.getValue === 'function') return d.getValue()
        return d.value ?? null
    }

    _apply(value) {
        const d = this.descriptor
        if (!d || typeof d.onSet !== 'function')
            return false
        const v = d.mode === 'range'
            ? clampRange(Math.round(Number(value)) || 0, d.min ?? 0, d.max ?? 0)
            : value
        const ok = d.onSet(v) !== false
        if (ok) this.refresh()
        return ok
    }

    selectSlot(index) {
        const d = this.descriptor
        if (!d)
            return 0
        if (d.mode === 'platform') {
            // Ranura = campo seleccionado (mode/min/max/speed/pause).
            const values = typeof d.platformValues === 'function' ? d.platformValues() : []
            if (index < 0 || index >= values.length)
                return 0
            this._platformField = index
            this.refresh()
            return 1
        }
        if (d.mode !== 'steps')
            return 0
        const options = d.options ?? []
        if (index < 0 || index >= options.length)
            return 0
        return this._apply(options[index]) ? 1 : 0
    }

    /** Selección programática (misma ruta que un clic en la ranura). */
    selectValue(value) {
        return this._apply(value)
    }

    cycle(step) {
        const d = this.descriptor
        if (!d || d.mode === 'facing')
            return 0
        if (d.mode === 'platform') {
            const fields = d.platformFields ??
                (typeof d.platformValues === 'function'
                    ? d.platformValues().map(v => v.field) : [])
            const field = fields[this._platformField ?? 0] ?? fields[0]
            if (!field || typeof d.onPlatformCycle !== 'function')
                return 0
            const ok = d.onPlatformCycle(field, step) !== false
            if (ok) this.refresh()
            return ok ? 1 : 0
        }
        const cur = this.currentValue()
        if (d.mode === 'range') {
            const lo = d.min ?? 0, hi = d.max ?? 0
            let v = clampRange((Math.round(Number(cur)) || lo) + step, lo, hi)
            return this._apply(v) ? 1 : 0
        }
        const options = d.options ?? []
        let i = options.indexOf(cur)
        if (i < 0) i = 0
        i = clampRange(i + step, 0, Math.max(0, options.length - 1))
        return this._apply(options[i]) ? 1 : 0
    }

    rotate() {
        const d = this.descriptor
        if (!d || typeof d.onRotate !== 'function')
            return 0
        const ok = d.onRotate() !== false
        if (ok) this.refresh()
        return ok ? 1 : 0
    }

    setFacing(dir) {
        const d = this.descriptor
        if (!d || typeof d.onSetFacing !== 'function')
            return 0
        const ok = d.onSetFacing(dir) !== false
        if (ok) this.refresh()
        return ok ? 1 : 0
    }

    clear() {
        const d = this.descriptor
        if (!d || typeof d.onClear !== 'function')
            return 0
        const ok = d.onClear() !== false
        if (ok) this.refresh()
        return ok ? 1 : 0
    }

    refresh() {
        const d = this.descriptor
        this.title.set_text(d?.titleText ?? 'Componente')
        this.iconSlot.setItem(d?.icon ?? BLOCKS.repetidor ?? BLOCKS.air, 0)
        const mode = d?.mode ?? 'steps'
        const value = this.currentValue()
        const options = mode === 'steps' ? (d.options ?? []) : []
        this.stepSlots.forEach((slot, i) => {
            const visible = mode === 'steps' && i < options.length
            slot.visibility = visible ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            if (visible) {
                slot.setItem(d.icon ?? BLOCKS.air, 0)
                slot.setSelected(options[i] === value)
                // La cantidad ES el valor (p. ej. retardo 3): se lee a tesela.
                slot.setItem(d.icon ?? BLOCKS.air, options[i])
            }
        })
        if (mode === 'range') {
            // Una sola ranura con el valor actual + pasos −/+.
            this.stepSlots[0].visibility = VISIBILITY.VISIBLE
            this.stepSlots[0].setItem(d.icon ?? BLOCKS.air, value ?? 0)
            this.stepSlots[0].setSelected(true)
        }
        if (mode === 'platform') {
            // §16-C: 5 ranuras de campos (modo/rango/velocidad/pausa); la
            // cantidad codifica el valor y la seleccionada, el campo que
            // −/+ modifican. Las flechas de facing siguen visibles.
            const values = typeof d.platformValues === 'function' ? d.platformValues() : []
            this.stepSlots.forEach((slot, i) => {
                const visible = i < values.length
                slot.visibility = visible ? VISIBILITY.VISIBLE : VISIBILITY.GONE
                if (visible) {
                    slot.setItem(d.icon ?? BLOCKS.air, values[i].amount ?? 0)
                    slot.setSelected(i === (this._platformField ?? 0))
                }
            })
        }
        const showSteps = mode !== 'facing'
        this.minusSlot.visibility = showSteps ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.plusSlot.visibility = showSteps ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.rotateSlot.visibility = (mode === 'facing' || mode === 'platform' || d?.rotatable)
            ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.clearSlot.visibility = VISIBILITY.VISIBLE
        this.faceSlots.forEach((slot, dir) => {
            const visible = mode === 'facing' || mode === 'platform'
            slot.visibility = visible ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            slot.selected = visible && dir === (value ?? 0)
        })
        this.status.set_text(typeof d?.statusText === 'function'
            ? d.statusText()
            : (d?.status ?? ''))
        this.invalidatePaint()
        return this
    }

    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        let k = Math.min(360, canvas.width - 20) / 190
        k = Math.min(k, Math.max(0.2, (canvas.height - 44) / 212))
        k = Math.max(0.2, k)
        const W = 190 * k, H = 212 * k
        const X = (canvas.width - W) / 2
        const Y = (canvas.height - H) / 2
        setRect(this.panel, X, Y, W, H)
        const P = (view, ux, uy, uw, uh) =>
            setRect(view, X + ux * k, Y + uy * k, uw * k, uh * k)
        P(this.title, 8, 4, 130, 13)
        const closeSize = Math.max(30, 18 * k)
        setRect(this.closeButton, X + W - closeSize - 2 * k, Y + 4 * k, closeSize, closeSize)
        this.iconSlot.layout(X + 8 * k, Y + 22 * k, 22 * k, 12)
        const d = this.descriptor
        const mode = d?.mode ?? 'steps'
        const platformCount = mode === 'platform'
            ? Math.min(MAX_STEP_SLOTS,
                (typeof d?.platformValues === 'function' ? d.platformValues().length : MAX_STEP_SLOTS))
            : 0
        const count = mode === 'facing' ? 0
            : mode === 'range' ? 1
                : mode === 'platform' ? platformCount
                    : Math.min(MAX_STEP_SLOTS, (d?.options ?? []).length)
        const slot = 20 * k
        this.stepSlots.forEach((s, i) => {
            if (i < count)
                s.layout(X + (36 + i * 22) * k, Y + 23 * k, slot, 12)
        })
        this.faceSlots.forEach((s, dir) => {
            if (mode === 'facing')
                setRect(s, X + (40 + dir * 24) * k, Y + 22 * k, 20 * k, 20 * k)
            else if (mode === 'platform')
                // Debajo de las ranuras de campos, la fila de facing.
                setRect(s, X + (36 + dir * 24) * k, Y + 46 * k, 20 * k, 20 * k)
        })
        P(this.minusSlot, 104, 48, 22, 22)
        P(this.plusSlot, 132, 48, 22, 22)
        P(this.rotateSlot, 160, 48, 22, 22)
        P(this.clearSlot, 8, 48, 22, 22)
        void P
        if (this.grid)
            this.grid.layoutGrid(X + 8 * k, Y + 76 * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)
        P(this.status, 8 + 0, 196 - 24, W / k - 16, 14)
        return this
    }
}

export default ComponentView
