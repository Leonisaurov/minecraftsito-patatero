"use strict"

/**
 * Banda de pista contextual: una línea, esquina superior central, sin botones
 * y sin `on_click`. Vive en `camera.ui` (como SurvivalHud), NO en el overlay:
 * nunca bloquea el mundo y `click()` devuelve false para no robar clics.
 * Usa la misma familia visual que el resto de GUIs (GuiChrome).
 */
import { canvas, ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js"
import { View, VISIBILITY } from "./View.js"
import { GUI_TITLE_STYLE } from "./GuiChrome.js"

const HOLD_MS = 6500
const FADE_MS = 280
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export class HintBanner extends View {
    constructor() {
        super({
            size: new Cord(320, 40),
            position: new Cord(0, 0),
            visibility: VISIBILITY.GONE,
        })
        this.text = ''
        this.hintId = null
        this.ageMs = 0
        this.alpha = 0
        this.holdMs = HOLD_MS
        this.height = 40
    }

    /** El host llama a resize al instalar; camera.resize también lo hará. */
    resize() {
        const w = Math.max(180, Math.min(canvas.width - 24, 820))
        const font = Math.round(clamp(canvas.height * 0.022, 13, 19))
        this.fontSize = font
        this.height = Math.round(font * 2.35)
        this.defined_size = new Cord(w, this.height)
        this.defined_position = new Cord(Math.round((canvas.width - w) / 2), Math.round(canvas.height * 0.095))
        this.size = this.defined_size.flat()
        this.position = this.defined_position.flat()
    }

    show(text, id = null) {
        if (!text)
            return
        this.text = String(text)
        this.hintId = id
        this.ageMs = 0
        this.visibility = VISIBILITY.VISIBLE
        this.alpha = 0
    }

    dismiss() {
        this.ageMs = this.holdMs
        this.hintId = null
    }

    /** Actualización explícita: camera.ui no llama a update() desde draw(). */
    update(dtMs = 16) {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        this.ageMs += Math.max(0, Number(dtMs) || 0)
        const inA = clamp(this.ageMs / FADE_MS, 0, 1)
        const outA = clamp((this.holdMs + FADE_MS - this.ageMs) / FADE_MS, 0, 1)
        this.alpha = Math.min(inA, outA)
        if (this.alpha <= 0 && this.ageMs > this.holdMs)
            this.visibility = VISIBILITY.GONE
    }

    // Nunca consume: una pista es información, no un botón.
    click() { return false }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE || this.alpha <= 0)
            return
        try {
            if (globalThis.__game?.isUiBlocking?.() === true)
                return
        } catch {}
        const { x, y } = this.position
        const w = this.size.x
        const h = this.size.y
        if (w <= 0 || h <= 0)
            return
        ctx.save()
        ctx.globalAlpha = this.alpha
        ctx.fillStyle = 'rgba(12,18,20,0.88)'
        ctx.fillRect(x, y, w, h)
        ctx.fillStyle = GUI_TITLE_STYLE.band
        ctx.fillRect(x, y, w, 3)
        ctx.fillStyle = GUI_TITLE_STYLE.accent
        ctx.fillRect(x, y + h - 2, w, 2)
        ctx.strokeStyle = 'rgba(201,154,82,0.65)'
        ctx.lineWidth = 1
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
        // Auto-ajuste: en 390 px una pista de 50 caracteres no cabe a 19 px.
        // Se reduce la fuente (hasta 11 px) antes de recortar con «…», que
        // quedaba como texto de ayuda incompleto (crítico r2).
        const base = this.fontSize ?? 15
        const max = w - 24
        let size = base
        ctx.font = `${size}px ${GUI_TITLE_STYLE.font}`
        while (size > 11 && ctx.measureText(this.text).width > max) {
            size -= 1
            ctx.font = `${size}px ${GUI_TITLE_STYLE.font}`
        }
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = GUI_TITLE_STYLE.color
        // Una línea: recortar solo si ni al mínimo cabe (texto de un mod).
        let text = this.text
        if (ctx.measureText(text).width > max) {
            while (text.length > 4 && ctx.measureText(`${text}…`).width > max)
                text = text.slice(0, -1)
            text += '…'
        }
        ctx.fillText(text, x + w / 2, y + h / 2 + 1)
        ctx.restore()
    }
}

export default HintBanner
