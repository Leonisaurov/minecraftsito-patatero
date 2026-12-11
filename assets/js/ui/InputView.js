"use strict"

import { ctx } from "../canvas.js"
import TextView from "./TextView.js"
import { Cord } from "./measures/cord.js"
import { VISIBILITY } from "./View.js"

const CARET_WIDTH = 3
const CARET_COLOR = '#2d7d78'
const CARET_MIN_HEIGHT = 18
const FOCUS_BORDER_WIDTH = 2

/**
 * Campo de texto sobre el canvas: un <input> oculto gestiona IME y teclado
 * nativo, y un listener de keydown en fase capture recoge los atajos.
 * Constructor compatible con TextView; añade `value`, `placeholder`,
 * `maxLength`, `onChange`, `onConfirm` y `onCancel`.
 */
export class InputView extends TextView {
    constructor({
        size = new Cord(240, 50), position, bgcolor = '#ffffff', align, padding = 4,
        border = { width: 2, color: '#555555' }, text = '', value, placeholder = '',
        maxLength = 24, textProperties, on_click,
        onChange, onConfirm, onCancel,
    } = {}) {
        const initial = String(value ?? text ?? '')
        super({
            size, position, bgcolor, align, padding, border,
            text: initial || placeholder, textProperties,
            on_click: () => { this.focus(); return true },
        })
        this.tag = 'input'
        this.value = initial
        this.placeholder = placeholder
        this.maxLength = maxLength
        this.onChange = typeof onChange == 'function' ? onChange : null
        this.onConfirm = typeof onConfirm == 'function' ? onConfirm : null
        this.onCancel = typeof onCancel == 'function' ? onCancel : null
        this.focused = false
        this.composing = false

        this.el = document.createElement('input')
        this.el.type = 'text'
        this.el.maxLength = this.maxLength
        this.el.autocomplete = 'off'
        this.el.setAttribute('aria-label', this.placeholder || 'texto')
        this.el.style.cssText = 'position:fixed;opacity:0;pointer-events:none;font-size:16px;border:0;padding:0;z-index:10;'
        this.el.value = this.value
        document.body.appendChild(this.el)

        this.onInput = () => this.setValue(this.el.value)
        this.onCompositionStart = () => { this.composing = true }
        this.onCompositionEnd = () => {
            this.composing = false
            this.setValue(this.el.value)
        }
        this.onKeyDownCapture = ev => this.key(ev)
        // El foco también cambia sin pasar por focus()/blur(): clic fuera,
        // teclado móvil, navegación con Tab. El <input> es la fuente de verdad.
        this.onFocus = () => { this.focused = true; this.#repaint() }
        this.onBlur = () => { this.focused = false; this.#repaint() }
        // El caret se mueve con flechas dentro del <input> sin pasar por key():
        // selectionchange es la única señal fiable para repintar el cache.
        this.onSelectionChange = () => {
            if (this.visibility === VISIBILITY.VISIBLE)
                this.#repaint()
        }
        document.addEventListener('selectionchange', this.onSelectionChange)

        this.el.addEventListener('input', this.onInput)
        this.el.addEventListener('compositionstart', this.onCompositionStart)
        this.el.addEventListener('compositionend', this.onCompositionEnd)
        this.el.addEventListener('focus', this.onFocus)
        this.el.addEventListener('blur', this.onBlur)
        document.addEventListener('keydown', this.onKeyDownCapture, true)
    }

    /** Marca la raíz del overlay como sucia (pintado cacheado). */
    #repaint() {
        let root = this
        while (root?.father)
            root = root.father
        if (typeof root?.invalidate === 'function')
            root.invalidate()
    }

    setValue(value) {
        const next = String(value ?? '').slice(0, this.maxLength)
        if (next == this.value)
            return false
        this.value = next
        this.el.value = next
        this.set_text(next || this.placeholder)
        this.#repaint()
        this.onChange?.(next)
        return true
    }

    key(ev) {
        if (this.visibility != VISIBILITY.VISIBLE || this.composing || ev.isComposing)
            return
        // Sin foco propio, este campo no debe secuestrar Backspace ni caracteres
        // de otros inputs de la página (B-03).
        if (document.activeElement !== this.el && ev.target !== this.el)
            return
        if (ev.target instanceof HTMLInputElement && ev.target !== this.el)
            return
        const ours = ev.target === this.el
        if (ev.key == 'Enter') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            this.onConfirm?.(this.value)
            this.blur()
            return
        }
        if (ev.key == 'Escape') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            this.onCancel?.()
            this.blur()
            return
        }
        if (ours)
            return
        if (ev.key == 'Backspace') {
            ev.preventDefault()
            this.setValue(this.value.slice(0, -1))
            return
        }
        if (ev.key.length == 1 && ev.key.charCodeAt(0) >= 32) {
            ev.preventDefault()
            this.setValue(this.value + ev.key)
        }
    }

    focus() {
        // No seleccionar aquí: al hacer clic para editar en medio se debe
        // conservar el caret del <input>; main.js ya selecciona al abrir.
        this.focused = true
        try {
            this.el.focus({ preventScroll: true })
        } catch {
            this.el.focus()
        }
        return this
    }

    blur() {
        this.focused = false
        this.el.blur()
        return this
    }

    draw() {
        super.draw()
        const rect = this.screen_rect
        if (rect == null)
            return
        this.el.style.left = `${rect.x}px`
        this.el.style.top = `${rect.y}px`
        this.el.style.width = `${rect.w}px`
        this.el.style.height = `${rect.h}px`

        // Cursor y borde de foco permanentes: sin parpadeo, visibles en cada frame.
        if (!(this.focused || document.activeElement === this.el))
            return

        const props = this.textProperties
        const start = this.position.x + this.text_position.x + this.padding.x
        // El caret sigue al cursor real del <input>, no siempre al final.
        const caret = Number.isFinite(this.el?.selectionStart) ? this.el.selectionStart : this.value.length
        const prefix = caret > 0 ? String(this.value ?? '').slice(0, caret) : ''
        ctx.font = props.toString()
        const end = prefix ? start + ctx.measureText(prefix).width : start
        const maxX = this.position.x + this.size.x - this.padding.h - CARET_WIDTH
        ctx.save()
        ctx.globalAlpha = 1
        ctx.fillStyle = CARET_COLOR
        ctx.fillRect(Math.min(end, maxX),
                     this.position.y + this.text_position.y + this.padding.y,
                     CARET_WIDTH, Math.max(CARET_MIN_HEIGHT, props.size.y))
        ctx.strokeStyle = CARET_COLOR
        ctx.lineWidth = FOCUS_BORDER_WIDTH
        ctx.strokeRect(this.position.x, this.position.y, this.size.x, this.size.y)
        ctx.restore()
    }

    dispose() {
        document.removeEventListener('keydown', this.onKeyDownCapture, true)
        document.removeEventListener('selectionchange', this.onSelectionChange)
        this.el.removeEventListener('input', this.onInput)
        this.el.removeEventListener('compositionstart', this.onCompositionStart)
        this.el.removeEventListener('compositionend', this.onCompositionEnd)
        this.el.removeEventListener('focus', this.onFocus)
        this.el.removeEventListener('blur', this.onBlur)
        this.el.remove()
        super.dispose()
    }
}

export default InputView
