"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "../map.js"
import TextView from "./TextView.js"
import { ALIGN, View } from "./View.js"

class Button extends TextView {
    /**
        * @param {Object} param0 
        * @param {*} param0.size 
        * @param {*} param0.position 
        * @param {*} param0.bgcolor 
        * @param {any[]} [param0.align=[]] 
        * @param {number} [param0.padding=0] 
        * @param {*} param0.border 
        * @param {string} [param0.text='TextView'] 
        * @param {*} param0.textProperties 
        * @param {string} [param0.bgcolor_onclick='#eee'] 
        * @param {(View) => void} param0.onclick
        */
    constructor({
        size, position, bgcolor, align = [], padding = 0, border,
        text = 'TextView', textProperties,
        bgcolor_onclick = '#eee', onclick = () => {},
    }) {
        super({
            size, position, bgcolor, align, padding, border,
            text, textProperties
        })

        this.bgcolor_onclick = bgcolor_onclick
        this.bgcolor_changed = false
        this.bgcolor_time = 10

        this.onclick = onclick
    }

    click(click) {
        const clicked = super.click(click)
        if (!clicked)
            return false

        this.bgcolor_time = 1
        if (this.onclick)
            this.onclick(this)
        if (this.bgcolor_changed)
            return true

        const temp = this.bgcolor
        this.bgcolor = this.bgcolor_onclick
        this.bgcolor_onclick = temp

        this.bgcolor_changed = true
        return true
    }

    update(delta) {
        if (!this.bgcolor_changed)
            return

        this.bgcolor_time -= delta
        if (this.bgcolor_time < 0) {
            this.bgcolor_changed = false

            const temp = this.bgcolor
            this.bgcolor = this.bgcolor_onclick
            this.bgcolor_onclick = temp
        }
    }
}

export default Button
