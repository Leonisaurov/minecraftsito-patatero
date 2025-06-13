"use strict"

import { canvas, ctx } from "../canvas.js"
import { Cord } from "../map.js"
import { Color } from "./Color.js"
import LinearLayout from "./LinearLayout.js"

const cord4_pattern = /^(-?\d+):(-?\d+)~(-?\d+):(-?\d)$/

export class Cord4 {
    constructor(x, y, h, w) {
        this.x = (x == null?null:parseInt(x))
        this.y = (y == null?null:parseInt(y))
        this.h = (h == null?null:parseInt(h))
        this.w = (w == null?null:parseInt(w))
    }

    get 0() {
        return this.x
    }

    get 1() {
        return this.y
    }

    get 2() {
        return this.h
    }

    get 3() {
        return this.w
    }

    copy() {
        return new Cord4(this.x, this.y, this.h, this.w)
    }

    add(cord) {
        this.x += cord.x;
        this.y += cord.y;
        this.h += cord.h
        this.w += cord.w

        return this
    }

    toAdd(cord) {
        const new_cord = this.copy()
        return new_cord.add(cord)
    }

    sub(cord) {
        this.x -= cord.x;
        this.y -= cord.y;
        this.h -= cord.h
        this.w -= cord.w

        return this
    }

    equals(cord) {
        return (
            this.x == cord.x && this.y == cord.y &&
            this.h == cord.h && this.w == cord.w
        )
    }

    static from(repr) {
        let [_, x, y, h, w] = cord4_pattern.exec(repr)
        if (x && y)
            return new Cord4(x, y, h, w)
    }

    static with(num) {
        return new Cord4(num, num, num, num)
    }

    toString() {
        return `${this.x}:${this.y}~${this.h}:${this.w}`
    }
}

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
        * @param {Color|string} param0.bgcolor 
        * @param {Border} param0.border 
        * @param {View} param0.father
        */
    constructor({ size, position = new Cord(0, 0), bgcolor, align, padding = 0, border, father }) {
        this.size = size

        this.position = position 

        /** @type {LinearLayout} */
        this.father = father

        this.bgcolor = Color.from(bgcolor)

        this.align = (
            Array.isArray(align)?align:[align]
        )

        this.padding = (
            typeof padding == 'object' && padding.constructor.name == 'Cord4'?padding:Cord4.with(padding)
        )

        this.border = border

        /** @type {Cord} */
        // this.last_click = null
        // this.dot_radius = 10
    }

    resize(father) {
        if (father == null)
            father = canvas
        if (this.last_father_size) {
            this.last_father_size.sub(father.size)
        }
        this.size.resize(this.size, father.size)
        this.last_father_size = father.size.copy()
    }

    /**
        * @param {Cord} click 
        */
    click(click) {
        // this.last_click = click.copy()
        if ((click.x >= this.position.x && click.x <= this.position.x + this.size.x) &&
            (click.y >= this.position.y && click.y <= this.position.y + this.size.y))
            return true
        return false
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

    update(delta) {
    }

    remove() {
        if (!this.father)
            return
        for (let i in this.father.views) {
            const view = this.father.views[i]
            if (this == view) {
                this.father.views.splice(i, 1)
                return
            }
        }
    }
}
