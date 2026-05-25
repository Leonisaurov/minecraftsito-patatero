"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "../map.js"
import { ORIENTATION } from "./View.js"
import { ALIGN, View } from "./View.js"

class LinearLayout extends View {
    constructor({
        size, position, bgcolor, align, padding, border,
        views = [], gap = 0, orientation = ORIENTATION.VERTICAL
    }) {
        super({ size, position, bgcolor, align, padding, border })
        /** @type {Array<View>} */
        this.views = views
        this.gap = gap

        this.orientation = orientation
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
            if (offset.y != 0) {
                if (this.orientation == ORIENTATION.VERTICAL)
                    ctx.translate(0, this.gap)
                else
                    ctx.translate(this.gap, 0)
            }

            const move = view.draw()

            if (offset.y != 0) {
                if (this.orientation == ORIENTATION.VERTICAL) {
                    ctx.translate(0, -this.gap)
                    move.y += this.gap
                } else {
                    ctx.translate(-this.gap, 0)
                    move.x += this.gap
                }
            }
            ctx.translate(-offset.x, -offset.y)

            if (this.orientation == ORIENTATION.VERTICAL)
                offset.y += move.y / 2
            else
                offset.x += move.x / 2
            return offset
        }, offset)

        ctx.translate(-this.position.x, -this.position.y)

        // if(this.last_click) {
        //     ctx.beginPath()
        //
        //     ctx.arc(this.last_click.x, this.last_click.y, this.dot_radius, 0, Math.PI * 2, false)
        //
        //     ctx.fillStyle = this.bgcolor
        //     ctx.fill()
        //
        //     ctx.strokeStyle = '#000'
        //     ctx.stroke()
        //
        //     ctx.closePath()
        // }

        return move
    }

    resize(father) {
        super.resize(father)

        this.size.x -= this.padding.x + this.padding.h
        this.size.y -= this.padding.y + this.padding.w

        this.views.forEach(view => view.resize(this))

        this.size.x += this.padding.x + this.padding.h
        this.size.y += this.padding.y + this.padding.w
    }

    /**
        * @param {Cord} click 
        */
    click(click) {
        const clicked = super.click(click)
        if (!clicked)
            return false

        const relative_click = click.copy()

        // ctx.translate(this.position.x, this.position.y)
        relative_click.x -= this.position.x
        relative_click.y -= this.position.y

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
        this.views.some(view => {
            for (let align of this.align) {
                switch (align) {
                    case ALIGN.CENTER_HORIZONTAL:
                        offset.x = this.size.x / 2 - view.size.x / 2
                        break;
                }
            }

            // ctx.translate(offset.x, offset.y)
            relative_click.x -= offset.x
            relative_click.y -= offset.y
            if (offset.y != 0) {
                if (this.orientation == ORIENTATION.VERTICAL)
                    // ctx.translate(0, this.gap)
                    relative_click.y -= this.gap
                else
                    // ctx.translate(this.gap, 0)
                    relative_click.x -= this.gap
            }

            const clicked = view.click(relative_click)
            const move = view.size.copy()

            if (offset.y != 0) {
                if (this.orientation == ORIENTATION.VERTICAL) {
                    // ctx.translate(0, -this.gap)
                    relative_click.y += this.gap
                    move.y += this.gap
                } else {
                    // ctx.translate(-this.gap, 0)
                    relative_click.x += this.gap
                    move.x += this.gap
                }
            }
            // ctx.translate(-offset.x, -offset.y)
            relative_click.x += offset.x
            relative_click.y += offset.y

            if (this.orientation == ORIENTATION.VERTICAL)
                offset.y += move.y
            else
                offset.x += move.x
            return clicked
        })

        // ctx.translate(-this.position.x, -this.position.y)
        relative_click.x += this.position.x
        relative_click.y += this.position.y

        return true
    }

    /**
        * @param {View} view 
        */
    addView(view) {
        this.views.push(view)

        view.father = this

        this.size.x -= this.padding.x + this.padding.h
        this.size.y -= this.padding.y + this.padding.w

        view.resize(this)

        this.size.x += this.padding.x + this.padding.h
        this.size.y += this.padding.y + this.padding.w
    }

    update(delta) {
        this.views.forEach(view => view.update(delta))
    }
}

export default LinearLayout;
