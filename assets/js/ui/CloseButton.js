"use strict"

/**
 * Botón de cierre único de los menús: fondo/borde del tema, X dibujada con
 * dos trazos gruesos (nunca texto) y estados normal/hover/presionado.
 *
 * Extiende `Button`: hereda su bounds-check y sus callbacks (`onclick` y
 * `on_click` los pasa el llamador; por defecto NO cierra nada). `Button` no
 * expone estado hover, así que este lo deriva de `mouse` en `draw()`, y el
 * presionado del fundido temporal que el propio `Button.click` activa
 * (`bgcolor_changed` durante 0,35 s). Tamaño por defecto 34×34 unidades de
 * canvas; el llamador garantiza el área táctil mínima al colocarlo.
 */
import { ctx } from "../canvas.js"
import { mouse } from "../inputs.js"
import Button from "./Button.js"
import { Cord } from "./measures/cord.js"
import { MENU_THEME } from "./MenuTheme.js"
import { VISIBILITY } from "./View.js"

export class CloseButton extends Button {
    constructor({
        size, position, bgcolor, border, textProperties, on_click,
        onclick = () => {},
    } = {}) {
        super({
            size: size ?? new Cord(34, 34),
            position,
            // Madera oscura (paleta de `ui/GuiChrome.js`), no el rojo de
            // «peligro»: el cierre no es destructivo y era el único botón
            // rosado en medio de GUIs pergamino/madera.
            bgcolor: bgcolor ?? '#5a3a1e',
            border: border ?? { width: 1, color: MENU_THEME.panelEdgeLight },
            text: '',
            textProperties,
            on_click,
            onclick,
        })
        // `Button.click` muta `bgcolor` al oscurecerlo: se conserva el base
        // como string para que el dibujo no dependa de ese fundido.
        this._baseBgcolor = typeof bgcolor === 'string' ? bgcolor : '#5a3a1e'
        // setRect respeta este mínimo: la X es el único botón táctil de los
        // menús y debe medir al menos 44 px aunque `k` sea pequeño.
        this.isCloseButton = true
    }

    get _hovered() {
        return mouse.x >= this.position.x && mouse.x <= this.position.x + this.size.x &&
            mouse.y >= this.position.y && mouse.y <= this.position.y + this.size.y
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const { x, y } = this.position
        const w = Math.max(0, this.size.x), h = Math.max(0, this.size.y)
        if (!w || !h)
            return
        const pressed = this.bgcolor_changed === true
        ctx.fillStyle = pressed ? MENU_THEME.accentDeep : this._baseBgcolor
        ctx.fillRect(x, y, w, h)
        if (this.border) {
            ctx.strokeStyle = this.border.color
            ctx.lineWidth = this.border.width || 1
            ctx.strokeRect(x, y, w, h)
        }
        if (this._hovered && !pressed) {
            ctx.fillStyle = '#ffffff22'
            ctx.fillRect(x, y, w, h)
        }
        // La X: dos trazos diagonales centrados, gruesos a la escala actual.
        const insetX = w * 0.28, insetY = h * 0.28
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(x + insetX, y + insetY)
        ctx.lineTo(x + w - insetX, y + h - insetY)
        ctx.moveTo(x + w - insetX, y + insetY)
        ctx.lineTo(x + insetX, y + h - insetY)
        ctx.strokeStyle = MENU_THEME.panelEdgeLight
        ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.14)
        ctx.lineCap = 'square'
        ctx.stroke()
        ctx.restore()
    }
}

export default CloseButton
