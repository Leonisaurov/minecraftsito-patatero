"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "../map.js"
import { ALIGN, View } from "./View.js"

class TextView extends View {
    static TextViewProperties = class {
        constructor({ font_size = 10, color = '#000', font = 'Caskaydia', }) {
            this.font_size = font_size
            this.color = color
            this.font = font

            this.size = new Cord(0, 0)
        }

        refresh(text) {
            ctx.font = this.toString()
            const mesure = ctx.measureText(text)

            this.size.x = mesure.width
            this.size.y = mesure.emHeightAscent
        }

        toString() {
            return `${this.font_size}px ${this.font}`
        }
    }

    constructor({
        size, position, bgcolor, border,
        text = "TextView", textProperties, align = []
    }) {
        super({ size, position, bgcolor, border })
        this.text = text
        this.text_position = new Cord(0, 0)

        this.textProperties = textProperties || new TextView.TextViewProperties({})
        this.textProperties.refresh(text)

        this.align = (
            Array.isArray(align)?align:[align]
        )
    }

    resize(father) {
        super.resize(father)
        for (let align of this.align) {
            switch (align) {
                case ALIGN.CENTER_HORIZONTAL:
                    this.text_position.x = this.size.x / 2 - this.textProperties.size.x / 2
                    break;
                case ALIGN.CENTER_VERTICAL:
                    this.text_position.y = this.size.y / 2 - this.textProperties.size.y / 2
                    break;
            }
        }
    }

    draw() {
        const move = super.draw()

        ctx.fillStyle = this.textProperties.color
        ctx.font = this.textProperties.toString()
        ctx.fillText(this.text, this.position.x + this.text_position.x, this.position.y + this.text_position.y + this.textProperties.size.y, this.size.x, this.size.y)

        return move
    }
}

export default TextView;
