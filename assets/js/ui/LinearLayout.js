"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js";
import { ALIGN, View, ORIENTATION, VISIBILITY } from "./View.js"

export class LinearLayout extends View {
    constructor({
        size, position, bgcolor, align, padding, border,
        views = [], gap = 0, orientation = ORIENTATION.VERTICAL, on_click
    }) {
        super({ size, position, bgcolor, align, padding, border, on_click })
        /** @type {Array<View>} */
        this.views = views
        this.inner_size = new Cord(0, 0)
        views.reduce((size, view) => {
            return size.add(view.absolute_size)
        }, this.inner_size)

        this.gap = gap
        this.orientation = orientation
    }

    draw() {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        const move = super.draw()

        ctx.translate(this.position.x + this.padding.x, this.position.y + this.padding.y)

        const offset = new Cord(0, 0)
        if (this.align.has(ALIGN.CENTER_VERTICAL))
            offset.y = this.inner_size.y / 2 - this.used_size.y / 2
        else if (this.align.has(ALIGN.BOTTOM))
            offset.y = this.inner_size.y - this.used_size.y
        if (this.align.has(ALIGN.CENTER_HORIZONTAL))
            offset.x = this.inner_size.x / 2 - this.used_size.x / 2
        else if (this.align.has(ALIGN.RIGHT))
            offset.x = this.inner_size.x - this.used_size.x

        ctx.translate(offset.x, offset.y)
        this.views.reduce((offset, view) => {
            if (this.orientation == ORIENTATION.VERTICAL) {
                if (offset.y != 0) {
                    offset.y += this.gap
                    ctx.translate(0, this.gap)
                }
            } else {
                if (offset.x != 0) {
                    offset.x += this.gap
                    ctx.translate(this.gap, 0)
                }
            }

            view.draw()

            if (this.orientation == ORIENTATION.VERTICAL) {
                offset.y += view.size.y
                ctx.translate(0, view.size.y)
            } else {
                offset.x += view.size.x
                ctx.translate(view.size.x, 0)
            }
            return offset
        }, offset)

        ctx.translate(-this.position.x - this.padding.x - offset.x, -this.position.y - this.padding.y - offset.y)

        return move
    }

    resize(father) {
        super.resize(father)

        const inner_size = this.inner_size.copy()
        this.used_size = Cord.empty()
        this.views.forEach(view => {
            view.resize(this)
            if (this.orientation == ORIENTATION.HORIZONTAL) {
                if (this.used_size.x != 0)
                    this.used_size.x += this.gap
                this.inner_size.x -= this.gap
                this.inner_size.x -= view.size.x
                this.used_size.x += view.size.x
                if (view.size.y > this.used_size.y)
                    this.used_size.y = view.size.y
            } else {
                if (this.used_size.y != 0)
                    this.used_size.y += this.gap
                this.inner_size.y -= this.gap
                this.inner_size.y -= view.size.y
                this.used_size.y += view.size.y
                if (view.size.x > this.used_size.x)
                    this.used_size.x = view.size.x
            }
        })
        this.inner_size = inner_size
    }

    /**
        * @param {Cord} click 
        */
    click(click) {
        const clicked = super.click(click)
        if (!clicked)
            return false

        const relative_click = click
            .toSub(this.position)
            .sub(this.padding.x, this.padding.y)
        if (this.align.has(ALIGN.CENTER_VERTICAL))
            relative_click.y -= this.inner_size.y / 2 - this.used_size.y / 2
        else if (this.align.has(ALIGN.BOTTOM))
            relative_click.y -= this.inner_size.y  - this.used_size.y
        if (this.align.has(ALIGN.CENTER_HORIZONTAL))
            relative_click.x -= this.inner_size.x / 2 - this.used_size.x / 2
        else if (this.align.has(ALIGN.RIGHT))
            relative_click.x -= this.inner_size.x  - this.used_size.x
        // relative_click.x -= this.position.x; relative_click.y -= this.position.y
        // relative_click.x -= this.padding.x; relative_click.y -= this.padding.y

        let f_f = true
        return this.views.some(view => {
            if (f_f)
                f_f = false
            else {
                if (this.orientation == ORIENTATION.HORIZONTAL) 
                    relative_click.x -= this.gap
                else
                    relative_click.y -= this.gap
            }
            const clicked = view.click(relative_click)
            if (clicked) return true
            if (this.orientation == ORIENTATION.HORIZONTAL) 
                relative_click.x -= view.size.x
            else
                relative_click.y -= view.size.y
        })
    }

    /**
        * @param {View} view 
        */
    addView(view) {
        if (this.views.length != 0) {
            if (this.orientation == ORIENTATION.HORIZONTAL) 
                this.used_size.x += this.gap
            else
                this.used_size.y += this.gap
        }
        this.views.push(view)

        view.father = this

        const inner_size = this.inner_size.copy()

        if (this.orientation == ORIENTATION.HORIZONTAL) {
            this.inner_size.x -= this.used_size.x
            view.resize(this)
            this.used_size.x += view.size.x
            if (view.size.y > this.used_size.y)
                this.used_size.y = view.size.y
        } else {
            this.inner_size.y -= this.used_size.y
            view.resize(this)
            this.used_size.y += view.size.y
            if (view.size.x > this.used_size.x)
                this.used_size.x = view.size.x
        }

        this.inner_size = inner_size
        this.resize_up()
    }

    update(delta) {
        this.views.forEach(view => view.update(delta))
    }
}

export default LinearLayout;
