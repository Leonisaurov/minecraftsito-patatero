"use strict"

import { canvas, ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js";
import { Cord4 } from "./measures/cord4.js"
import { gettype, todo } from "../utils.js"

import { Color } from "./Color.js"

/**
    * @type {{CENTER_HORIZONTAL: AlignParam, CENTER_VERTICAL: AlignParam, LEFT: AlignParam, RIGHT: AlignParam, TOP: AlignParam, BOTTOM: AlignParam}}
    */
export const ALIGN = Object.freeze({
    CENTER_HORIZONTAL: Symbol('CENTER_HORIZONTAL'),
    CENTER_VERTICAL: Symbol('CENTER_VERTICAL'),
    LEFT: Symbol('LEFT'),
    RIGHT: Symbol('RIGHT'),
    TOP: Symbol('TOP'),
    BOTTOM: Symbol('BOTTOM'),
})

/**
    * @type {{VERTICAL: OrientationParam, HORIZONTAL: OrientationParam}}
    */
export const ORIENTATION = {
    VERTICAL: 'VERTICAL',
    HORIZONTAL: 'HORIZONTAL',
}

/**
    * @type {{VISIBLE: VisibilityParam, INVISIBLE: VisibilityParam, GONE: VisibilityParam}}
    */
export const VISIBILITY = {
    VISIBLE: 'VISIBLE',
    INVISIBLE: 'INVISIBLE',
    GONE: 'GONE',
}

const DEFAULT_VIEW_BGCOLOR = ''

/**
    * @typedef {Object} Border
    * @property {number} width
    * @property {string} color
    */

/***
 * @typedef {function(View): boolean} OnClickListener
 */

export class View {
    /**
        * @param {Object} param0 
        * @param {Cord} param0.size 
        * @param {Cord4} param0.padding
        * @param {Cord} param0.position 
        * @param {AlignParam} param0.align 
        * @param {Color|string} param0.bgcolor 
        * @param {Border} param0.border 
        * @param {VisibilityParam} param0.visibility
        * @param {View} param0.father
        * @param {OnClickListener} on_click
        */
    constructor({ 
        size = Cord.wrap(), position = Cord.empty(), bgcolor, align, 
        visibility = VISIBILITY.VISIBLE,
        padding = Cord4.empty(), border, father, on_click }) {
        /** @type {LinearLayout} */
        this.father = father
        this.on_click = on_click

        switch (gettype(size)) {
            case 'Cord': this.defined_size = size.copy(); break
            default: this.defined_size = Cord.empty()
        }
        this.size = this.defined_size.flat()
        this.used_size = new Cord(0, 0)

        switch (gettype(padding)) {
            case 'Cord4': this.padding = padding; break
            case 'object': this.padding = Cord4.from(padding); break
            case 'number': this.padding = Cord4.with(padding); break
            default: this.padding = Cord4.empty()
        }
        this.inner_size = this.size.toSub(this.padding)
        this.total_inner_size = this.inner_size.copy()

        this.defined_position = position 
        this.position = this.defined_size.flat()

        this.border = border
        this.bgcolor = Color.from(bgcolor)
        this.visibility = visibility ?? VISIBILITY.VISIBLE
        switch(gettype(align)) {
            case 'Set': this.align = align; break;
            case 'Array': this.align = new Set(align); break
            case null: this.align = new Set(); break
            default: this.align = new Set([align])
        }
    }

    resize_up() {
        this.resize(this.father)
        if (this.father)
            this.father.resize_up()
    }

    resize(father) {
        if (father == null)
            father = canvas

        this.defined_size.assing_containers(father.total_inner_size, father.inner_size, father.defined_size, this.used_size.toAdd(this.padding))
        this.size = this.defined_size.flat()

        this.defined_position.assing_containers(father.total_inner_size, father.inner_size, father.defined_size, this.size)
        this.position = this.defined_position.flat()

        this.inner_size = this.size.toSub(this.padding)
        this.total_inner_size = this.inner_size.copy()
    }

    /**
        * @param {Cord} click 
        */
    click(click) {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        if ((click.x >= this.position.x && click.x <= this.position.x + this.size.x) &&
            (click.y >= this.position.y && click.y <= this.position.y + this.size.y)) {
            return this.on_click?(this.on_click(this) ?? true):true
        }
            // return this.on_click?this.on_click(this):true
        return false
    }

    draw() {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        ctx.globalAlpha = this.bgcolor.alpha / 255
        if (this.bgcolor != '') {
            ctx.fillStyle = this.bgcolor
            ctx.fillRect(this.position.x, this.position.y, this.size.x, this.size.y)
        }

        if (this.border) {
            ctx.strokeStyle = this.border.color
            ctx.lineWidth = this.border.width
            ctx.strokeRect(this.position.x, this.position.y, this.size.x, this.size.y)
        }
        ctx.globalAlpha = 1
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
