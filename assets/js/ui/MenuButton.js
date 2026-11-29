"use strict"

// Botón del menú con estados resueltos en update() y cacheados en un binding.
// Constructor compatible con Button: main.js solo cambia la clase importada.
import { ctx } from "../canvas.js"
import Button from "./Button.js"
import { MENU_THEME, buttonStyle } from "./MenuTheme.js"

const pointer = { x: -Infinity, y: -Infinity }
let watching = false

function watchPointer() {
    if (watching || typeof document === 'undefined')
        return
    watching = true
    const move = event => {
        pointer.x = event.clientX
        pointer.y = event.clientY
    }
    const leave = () => {
        pointer.x = -Infinity
        pointer.y = -Infinity
    }
    document.addEventListener('pointermove', move, { passive: true })
    document.addEventListener('pointerdown', move, { passive: true })
    document.addEventListener('pointerleave', leave, { passive: true })
}

export const BUTTON_STATE = Object.freeze({
    NORMAL: 'normal',
    HOVER: 'hover',
    FOCUS: 'focus',
    PRESSED: 'pressed',
})

function borderFor(state) {
    switch (state) {
        case BUTTON_STATE.PRESSED: return { width: 2, color: MENU_THEME.accentDeep }
        case BUTTON_STATE.FOCUS: return { width: 2, color: MENU_THEME.accent }
        case BUTTON_STATE.HOVER: return { width: 2, color: MENU_THEME.accentSoft }
        default: return { width: MENU_THEME.metrics.borderInner, color: MENU_THEME.separator }
    }
}

export default class MenuButton extends Button {
    constructor(options = {}) {
        super({ ...buttonStyle(options.bgcolor), ...options })
        watchPointer()
        this._explicitFocus = Boolean(options.focused)
        this._pressTime = 0
        this._state = BUTTON_STATE.NORMAL
        // El revision getter evita reevaluar el color cada frame: solo cambia
        // cuando el estado resuelto cambia de verdad.
        this.bind('border', () => borderFor(this._state), { revision: () => this._state })
    }

    get focused() { return this._explicitFocus }
    set focused(value) { this._explicitFocus = Boolean(value) }

    click(click) {
        const clicked = super.click(click)
        if (clicked)
            this._pressTime = 0.35
        return clicked
    }

    update(delta) {
        if (this._pressTime > 0) {
            this._pressTime -= delta
            if (this._pressTime < 0)
                this._pressTime = 0
        }
        const hovered = this.contains(pointer.x, pointer.y)
        const state = this._pressTime > 0 ? BUTTON_STATE.PRESSED
            : hovered ? BUTTON_STATE.HOVER
            : this._explicitFocus ? BUTTON_STATE.FOCUS
            : BUTTON_STATE.NORMAL
        this._state = state
        super.update(delta)
    }

    draw() {
        super.draw()
        // draw() se ejecuta en el espacio local del view: position/size, no
        // screen_rect (que ya incluye los translate del canvas).
        const { x, y } = this.position
        const w = this.size.x
        const h = this.size.y
        ctx.save()
        ctx.globalAlpha = 0.28
        ctx.fillStyle = MENU_THEME.panelEdgeLight
        ctx.fillRect(x + 4, y + 2, Math.max(0, w - 8), 1)
        if (this._state === BUTTON_STATE.FOCUS || this._state === BUTTON_STATE.HOVER) {
            ctx.globalAlpha = this._state === BUTTON_STATE.FOCUS ? 0.9 : 0.55
            ctx.fillStyle = MENU_THEME.accent
            ctx.fillRect(x + 3, y + h - 4, Math.max(0, w - 6), 2)
        }
        ctx.restore()
    }
}
