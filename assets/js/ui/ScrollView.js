"use strict"

import { canvas, ctx } from "../canvas.js"
import LinearLayout from "./LinearLayout.js"

/**
 * LinearLayout con desplazamiento vertical, recorte del viewport y rueda/táctil.
 * Todas las opciones del LinearLayout siguen siendo válidas; las nuevas son
 * `offset`, `wheel_step` y `touch` (opt-in).
 */
export class ScrollView extends LinearLayout {
    constructor({
        size, position, bgcolor = '#8b8b8b', align, padding = 0, border,
        views = [], gap = 0, orientation, on_click,
        offset = 0, wheel_step = 60, touch = true,
    } = {}) {
        super({ size, position, bgcolor, align, padding, border, views, gap, orientation, on_click })
        this.tag = 'scroll'
        this.clip_to_bounds = true
        this.offset = offset
        this.maxOffset = 0
        this.wheel_step = wheel_step
        this.mounted = false
        this.touchY = null

        this.onWheel = ev => {
            if (!this.contains(this.pointerX(ev), this.pointerY(ev)) || !ev.deltaY)
                return
            ev.preventDefault()
            this.scroll(ev.deltaY > 0 ? this.wheel_step : -this.wheel_step)
        }
        this.onTouchStart = ev => {
            const touch = ev.touches[0]
            if (touch && this.contains(touch.clientX - this.canvasBox().left, touch.clientY - this.canvasBox().top))
                this.touchY = touch.clientY
        }
        this.onTouchMove = ev => {
            if (this.touchY == null)
                return
            const touch = ev.touches[0]
            if (!touch)
                return
            this.scroll(this.touchY - touch.clientY)
            this.touchY = touch.clientY
        }
        if (touch)
            this.mount()
    }

    canvasBox() {
        return canvas.getBoundingClientRect()
    }

    pointerX(ev) {
        return ev.clientX - this.canvasBox().left
    }

    pointerY(ev) {
        return ev.clientY - this.canvasBox().top
    }

    mount() {
        if (this.mounted)
            return this
        this.mounted = true
        canvas.addEventListener('wheel', this.onWheel, { passive: false })
        canvas.addEventListener('touchstart', this.onTouchStart, { passive: true })
        canvas.addEventListener('touchmove', this.onTouchMove, { passive: true })
        return this
    }

    dispose() {
        if (this.mounted) {
            canvas.removeEventListener('wheel', this.onWheel)
            canvas.removeEventListener('touchstart', this.onTouchStart)
            canvas.removeEventListener('touchmove', this.onTouchMove)
            this.mounted = false
        }
        super.dispose()
    }

    scroll(delta) {
        const next = Math.max(0, Math.min(this.maxOffset, this.offset + delta))
        if (next == this.offset)
            return false
        this.offset = next
        this.invalidate()
        return true
    }

    resize(father) {
        super.resize(father)
        const content = this.views.reduce((sum, view, i) =>
            sum + view.size.y + (i == 0 ? 0 : this.gap), 0)
        this.maxOffset = Math.max(0, content + this.padding.y + this.padding.w - this.size.y)
        this.offset = Math.max(0, Math.min(this.offset, this.maxOffset))
    }

    draw() {
        // El fondo pertenece al viewport, no al contenido desplazado.
        const bg = this.bgcolor, border = this.border
        if (bg != null && bg.alpha > 0 && bg.toString() != '') {
            ctx.save()
            ctx.globalAlpha = bg.alpha / 255
            ctx.fillStyle = bg
            ctx.fillRect(this.position.x, this.position.y, this.size.x, this.size.y)
            ctx.restore()
        }
        if (border) {
            ctx.save()
            ctx.strokeStyle = border.color
            ctx.lineWidth = border.width
            ctx.strokeRect(this.position.x, this.position.y, this.size.x, this.size.y)
            ctx.restore()
        }
        this.bgcolor = null
        this.border = null
        ctx.save()
        ctx.translate(0, -this.offset)
        super.draw()
        ctx.restore()
        this.bgcolor = bg
        this.border = border
    }

    /** Los hijos se dibujan desplazados hacia arriba; el clic debe desplazarse igual. */
    relativeClick(click) {
        return super.relativeClick(click).add(0, this.offset)
    }
}

export default ScrollView
