"use strict"

import { ctx } from "../canvas.js"
import { Cord } from "../map.js"
import { ORIENTATION } from "./View.js"
import { ALIGN, View } from "./View.js"

class LinearLayout extends View {
    constructor({
        size, position, bgcolor, align, border,
        views = [], gap = 0, orientation = ORIENTATION.VERTICAL
    }) {
        super({ size, position, bgcolor, align, border })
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
                offset.y += move.y
            else
                offset.x += move.x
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
        * @param {Cord} click 
        */
    click(click) {
        const clicked = super.click(click)
        if (!clicked)
            return false

        const relative_click = click.copy()

        relative_click.x -= this.position.x
        relative_click.y -= this.position.y

        this.views.some(view => {
            return view.click(relative_click)
        })

        return true
    }

    /**
        * @param {View} view 
        */
    addView(view) {
        this.views.push(view)
        view.resize(this)
    }
}

export default LinearLayout;
