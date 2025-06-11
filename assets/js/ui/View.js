"use strict"

import { canvas, ctx } from "../canvas.js"
import { Cord } from "../map.js"

/**
    * @enum
    */
export const ALIGN = {
    CENTER_HORIZONTAL: 'CENTER_HORIZONTAL',
    CENTER_VERTICAL: 'CENTER_VERTICAL',
}

/**
    * @enum
    */
export const ORIENTATION = {
    VERTICAL: 'VERTICAL',
    HORIZONTAL: 'HORIZONTAL',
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
