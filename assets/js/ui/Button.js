"use strict"

import { ctx } from "../canvas.js"
// import { Cord } from "../measures/cord.js";
import TextView from "./TextView.js"
import { ALIGN, View, VISIBILITY } from "./View.js"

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
        text = 'TextView', textProperties, on_click,
        onclick = () => {},
    }) {
        super({
            size, position, bgcolor, align, padding, border,
            text, textProperties,
            on_click,
        })

        this.bgcolor_changed = false
        this.onclick = onclick
    }

    click(click) {
        // Bounds propios: View.click ya no consume las hojas sin on_click y el
        // botón no puede depender de eso para invocar a onclick.
        if (this.visibility != VISIBILITY.VISIBLE)
            return false
        if (!(click.x >= this.position.x && click.x <= this.position.x + this.size.x &&
              click.y >= this.position.y && click.y <= this.position.y + this.size.y))
            return false
        // Compatibilidad con el contrato antiguo de View (on_click del TextView).
        if (this.on_click)
            this.on_click(this)

        this.bgcolor_time = 0.35
        if (this.onclick)
            this.onclick(this)
        if (this.bgcolor_changed)
            return true

        this.tmp_bgcolor = this.bgcolor.copy()
        this.bgcolor.red    -= 50
        if (this.bgcolor.red < 0)
            this.bgcolor.red = 0

        this.bgcolor.blue   -= 50
        if (this.bgcolor.blue < 0)
            this.bgcolor.blue = 0

        this.bgcolor.green  -= 50
        if (this.bgcolor.green < 0)
            this.bgcolor.green = 0

        this.bgcolor_changed = true
        return true
    }

    update(delta) {
        super.update(delta)
        if (!this.bgcolor_changed)
            return

        this.bgcolor_time -= delta
        if (this.bgcolor_time < 0) {
            this.bgcolor_changed = false

            this.bgcolor = this.tmp_bgcolor
        }
    }
}

export default Button
