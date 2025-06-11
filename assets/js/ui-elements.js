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
    constructor({ size, position, align, bgcolor, border }) {
        this.size = size

        this.relative_position = position 
        this.position = new Cord(0, 0)

        this.align = (
            Array.isArray(align)? align: [align]
        )

        this.bgcolor = bgcolor || DEFAULT_VIEW_BGCOLOR

        this.border = border
    }

    resize(father) {
        if (father == null)
            father = canvas
        if (this.align == null)
            return

        for (let align of this.align) {
            switch (align) {
                case ALIGN.CENTER_HORIZONTAL:
                    this.position.x = father.size.x / 2 - this.size.x / 2
                    break
                case ALIGN.CENTER_VERTICAL:
                    this.position.y = father.size.y / 2 - this.size.y / 2
                    break;
            }
        }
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
    constructor({ size, position, align, bgcolor, border, views = [] }) {
        super({ size, position, align, bgcolor, border })
        this.views = views
    }

    draw() {
        super.draw()

        ctx.translate(this.position.x, this.position.y)
        this.views.reduce((offset, view) => {
            ctx.translate()
            view.draw()
            return offset
        }, new Cord(0, 0))
        ctx.translate(-this.position.x, -this.position.y)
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
        constructor({
            font_size = 10, color = '#000', font = 'Caskaydia',
            text = 'TextView', align,
        }) {
            this.font_size = font_size
            this.color = color
            this.font = font

            this.position = new Cord(0, 0)
            this.size = new Cord(0, 0)

            this.align = (
                Array.isArray(align)?align:[align]
            )

            this.refresh(text)
        }

        refresh(text) {
            ctx.font = this.toString()
            const mesure = ctx.measureText(text)

            this.size.x = mesure.width
            this.size.y = mesure.emHeightAscent
        }

        /**
            * @param {View} father 
            */
        resize(father) {
            for (let align of this.align) {
                switch(align) {
                    case ALIGN.CENTER_VERTICAL:
                        this.position.x = father.size.x / 2 - this.size.x / 2
                        break;
                    case ALIGN.CENTER_HORIZONTAL:
                        this.position.y = father.size.y / 2 - this.size.y / 2
                        break;
                }
            }
        }

        toString() {
            return `${this.font_size}px ${this.font}`
        }
    }

    constructor({
        size, position, align, bgcolor, border,
        text = "TextView", textProperties,
    }) {
        super({ size, position, align, bgcolor, border })
        this.text = text

        this.textProperties = textProperties || new TextView.TextViewProperties({})
        this.textProperties.refresh(text)
    }

    resize(father) {
        super.resize(father)
        this.textProperties.resize(this)
    }

    draw() {
        super.draw()

        ctx.fillStyle = this.textProperties.color
        ctx.font = this.textProperties.toString()
        ctx.fillText(this.text, this.position.x + this.textProperties.position.x, this.position.y + this.textProperties.size.y + this.textProperties.position.y, this.size.x, this.size.y)
    }
}
