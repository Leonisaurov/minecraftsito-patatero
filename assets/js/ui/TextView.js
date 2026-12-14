"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js";
import { gettype } from "../utils.js"
import { Color } from "./Color.js"
import { ALIGN, View } from "./View.js"

export class TextView extends View {
    static TextViewProperties = class {
        constructor({ font_size = 10, color = '#000', font = 'Caskaydia', }) {
            this.font_size = font_size
            this.color = Color.from(color)
            this.font = font

            this.size = new Cord(0, 0)
        }

        refresh(text) {
            ctx.font = this.toString()
            const mesure = ctx.measureText(text)

            this.size.x = mesure.width
            this.size.y = mesure.actualBoundingBoxAscent
        }

        toString() {
            return `${this.font_size}px ${this.font}`
        }
    }

    constructor({
        size, position, bgcolor, align = [], padding = 0, border,
        text = "TextView", textProperties, on_click,
        wrap = false, maxLines = 0, ellipsis = '…',
    }) {
        super({ size, position, bgcolor, align, padding, border, on_click, })
        this.text = text
        this.text_position = new Cord(0, 0)
        /** Ajuste de línea opcional (Q-V5-006): por defecto OFF, sin coste. */
        this.wrap = wrap
        this.maxLines = Math.max(0, Math.floor(Number(maxLines) || 0))
        this.ellipsis = ellipsis
        this.lines = []
        this.lineHeight = Math.max(1, Math.round((textProperties?.font_size ?? 10) * 1.25))

        switch (gettype(textProperties)) {
            case 'TextViewProperties': this.textProperties = textProperties; break
            case 'object': this.textProperties = new TextView.TextViewProperties(textProperties); break;
            default: this.textProperties = new TextView.TextViewProperties({})
        }
        this.textProperties.refresh(text)
        this.used_size = this.textProperties.size
        this.#measureLines()
    }

    /**
     * Reparte el texto en líneas dentro del ancho disponible. Sin `wrap` ni
     * `maxLines` es un no-op medido: se mantiene la línea única histórica.
     * Con `maxLines` el último renglón se recorta con elipsis (sin ternarios
     * raros: se quitan caracteres hasta que la medida cabe).
     */
    #measureLines() {
        if (!this.wrap && !this.maxLines) {
            this.lines = [String(this.text ?? '')]
            return
        }
        const font = this.textProperties.toString()
        ctx.save()
        ctx.font = font
        const maxWidth = Math.max(1, this.size.x - this.padding.x - this.padding.h)
        const words = String(this.text ?? '').trim().split(/\s+/).filter(Boolean)
        const lines = []
        let current = ''
        const fits = line => ctx.measureText(line).width <= maxWidth
        for (const word of words) {
            const next = current ? `${current} ${word}` : word
            if (current && !fits(next)) {
                lines.push(current)
                current = word
            } else {
                current = next
            }
        }
        if (current)
            lines.push(current)
        if (!lines.length)
            lines.push('')
        // Elipsis: se aplica al ÚLTIMO renglón visible cuando el texto no cabe.
        const overflow = lines.length > this.maxLines && this.maxLines > 0
        if (overflow) {
            lines.length = this.maxLines
            const last = lines[lines.length - 1]
            let cut = last
            while (cut.length > 1 && !fits(`${cut}${this.ellipsis}`))
                cut = cut.slice(0, -1)
            lines[lines.length - 1] = `${cut}${this.ellipsis}`
        }
        let widest = 0
        for (const line of lines)
            widest = Math.max(widest, ctx.measureText(line).width)
        ctx.restore()
        this.lines = lines
        this.textProperties.size.x = widest
        this.textProperties.size.y = Math.max(
            this.textProperties.size.y, lines.length * this.lineHeight)
        this.used_size = this.textProperties.size
    }

    setBound(prop, value) {
        if (prop == 'text') {
            this.text = value
            this.textProperties.refresh(value)
            this.#measureLines()
            return
        }
        super.setBound(prop, value)
    }

    set_text(text) {
        this.text = text
        this.textProperties.refresh(text)
        this.#measureLines()
        this.resize_up()
    }

    resize(father) {
        super.resize(father)
        if (this.wrap || this.maxLines)
            this.#measureLines()
        if (this.align.has(ALIGN.CENTER_HORIZONTAL))
            this.text_position.x = (this.size.x - this.padding.x - this.padding.h) / 2 - this.textProperties.size.x / 2
        if (this.align.has(ALIGN.CENTER_VERTICAL))
            this.text_position.y = (this.size.y - this.padding.y - this.padding.w) / 2 - this.textProperties.size.y / 2
    }

    click(click) {
        return super.click(click)
    }

    draw() {
        const move = super.draw()
        // El texto vacío no pinta nada: evitar save/clip/fillText/restore en
        // las 8 ranuras vacías de la hotbar (medido en perf-hotbar.mjs).
        if (this.text === '' || this.text == null)
            return move
        ctx.save()
        ctx.beginPath()
        // ctx.rect(x, y, ANCHO, ALTO): el ancho/alto son medidas, no coordenadas.
        ctx.rect(this.position.x + this.padding.x,
                 this.position.y + this.text_position.y + this.padding.y,
                 Math.max(0, this.size.x - this.padding.x - this.padding.h),
                 Math.max(0, this.size.y - this.padding.y - this.padding.w))
        ctx.clip()

        ctx.fillStyle = this.textProperties.color
        ctx.font = this.textProperties.toString()
        const tx = this.position.x + this.text_position.x + this.padding.x
        const ascent = this.textProperties.size.y / Math.max(1, this.lines.length)
        if (this.lines.length <= 1) {
            ctx.fillText(this.text, tx,
                this.position.y + this.text_position.y + ascent + this.padding.y,
                this.used_size.x, this.used_size.y)
        } else {
            let ty = this.position.y + this.text_position.y + this.padding.y + ascent
            for (const line of this.lines) {
                ctx.fillText(line, tx, ty, this.used_size.x, this.used_size.y)
                ty += this.lineHeight
            }
        }

        ctx.restore()
        // ctx.beginPath()
        // ctx.arc(this.size.x / 2 - this.used_size.x / 2, this.size.y / 2 - this.used_size.y / 2, 3, 0, Math.PI * 2)
        // ctx.fillStyle = 'red'
        // ctx.fill()
        return move
    }
}

export default TextView;
