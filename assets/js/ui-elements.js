"use strict"

import { canvas, ctx } from "./canvas.js"
import { AreImagesLoaded } from "./image.js"
import { Cord } from "./map.js"

/**
    * @enum
    */
export const ALIGN = {
    CENTER_HORIZONTAL: 'CENTER_HORIZONTAL',
    CENTER_VERTICAL: 'CENTER_VERTICAL',
}

const DEFAULT_VIEW_BGCOLOR = ''

/**
    * @typedef {Object} Border
    * @property {number} width
    * @property {string} color
    */

export class View {
    /**
        * @param {Object} param0 
        * @param {Cord} param0.size 
        * @param {Cord} param0.position 
        * @param {ALIGN} param0.align 
        * @param {string} param0.bgcolor 
        * @param {Border} param0.border 
        */
    constructor({ size, position = new Cord(0, 0), bgcolor, border }) {
        this.size = size

        this.position = position 

        this.bgcolor = bgcolor || DEFAULT_VIEW_BGCOLOR

        this.border = border
    }

    resize(father) {
        if (father == null)
            father = canvas
    }

    draw() {
        if (this.bgcolor != '') {
            ctx.fillStyle = this.bgcolor
            ctx.fillRect(this.position.x, this.position.y, this.size.x, this.size.y)
        }

        if (this.border) {
            ctx.strokeStyle = this.border.color
            ctx.lineWidth = this.border.width
            ctx.strokeRect(this.position.x, this.position.y, this.size.x, this.size.y)
        }

        return this.position.toAdd(this.size)
    }
}

export class LinearView extends View {
    constructor({
        size, position, bgcolor, border,
        views = [], gap = 0, align
    }) {
        super({ size, position, bgcolor, border })

        this.views = views
        this.gap = gap
        this.align = (
            Array.isArray(align)?align:[align]
        )
    }

    draw() {
        const move = super.draw()

        ctx.translate(this.position.x, this.position.y)

        const use_size = this.views.reduce((size, view) => {
            return size.add(view.size)
        }, new Cord(0, 0))

        const offset = new Cord(0, 0)
        for (let align of this.align) {
            switch (align) {
                case ALIGN.CENTER_VERTICAL:
                    offset.y = this.size.y / 2 - use_size.y / 2
                    break;
            }
        }
        this.views.reduce((offset, view) => {
            for (let align of this.align) {
                switch (align) {
                    case ALIGN.CENTER_HORIZONTAL:
                        offset.x = this.size.x / 2 - view.size.x / 2
                        break;
                }
            }

            ctx.translate(offset.x, offset.y)
            if (offset.y != 0)
                ctx.translate(0, this.gap)

            const move = view.draw()

            if (offset.y != 0) {
                ctx.translate(0, -this.gap)
                move.y += this.gap
            }
            ctx.translate(-offset.x, -offset.y)

            offset.y += move.y
            return offset
        }, offset)

        ctx.translate(-this.position.x, -this.position.y)

        return move
    }

    resize(father) {
        super.resize(father)
        this.views.forEach(view => view.resize(this))
    }

    /**
        * @param {View} view 
        */
    addView(view) {
        this.views.push(view)
        view.resize(this)
    }
}

export class TextView extends View {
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
