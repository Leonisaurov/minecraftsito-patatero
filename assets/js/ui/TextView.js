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
        text = "TextView", textProperties, on_click
    }) {
        super({ size, position, bgcolor, align, padding, border, on_click, })
        this.text = text
        this.text_position = new Cord(0, 0)

        switch (gettype(textProperties)) {
            case 'TextViewProperties': this.textProperties = textProperties; break
            case 'object': this.textProperties = new TextView.TextViewProperties(textProperties); break;
            default: this.textProperties = new TextView.TextViewProperties({})
        }
        this.textProperties.refresh(text)
        this.used_size = this.textProperties.size
    }

    setBound(prop, value) {
        if (prop == 'text') {
            this.text = value
            this.textProperties.refresh(value)
            this.used_size = this.textProperties.size
            return
        }
        super.setBound(prop, value)
    }

    set_text(text) {
        this.text = text
        this.textProperties.refresh(text)
        this.used_size = this.textProperties.size
        this.resize_up()
    }

    resize(father) {
        super.resize(father)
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
        ctx.fillText(this.text, this.position.x + this.text_position.x + this.padding.x, this.position.y + this.text_position.y + this.textProperties.size.y + this.padding.y, this.used_size.x, this.used_size.y)

        ctx.restore()
        // ctx.beginPath()
        // ctx.arc(this.size.x / 2 - this.used_size.x / 2, this.size.y / 2 - this.used_size.y / 2, 3, 0, Math.PI * 2)
        // ctx.fillStyle = 'red'
        // ctx.fill()
        return move
    }
}

export default TextView;
