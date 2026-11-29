import { ctx } from "../canvas.js";
import { Cord } from "./measures/cord.js";
import { ALIGN, ORIENTATION, VISIBILITY, View } from "./View.js";

export class RelativeLayout extends View {
    constructor({
        size, position, bgcolor, align, padding, border,
        views = [], gap = 0, orientation = ORIENTATION.VERTICAL, on_click
    }) {
        super({ size, position, bgcolor, align, padding, border, views, gap, orientation, on_click })
        /**
            * @type {Array<View>}
            */
        this.views = views ?? []
    }

    /**
        * @param {View} view 
        */
    addView(view) {
        this.views.push(view)

        view.father = this

        view.resize(this)
        if (view.size.y > this.used_size.y)
            this.used_size.y = view.size.y
        if (view.size.x > this.used_size.x)
            this.used_size.x = view.size.x
        this.resize_up()
    }

    resize(father) {
        super.resize(father)

        this.used_size = Cord.empty()
        this.views.forEach(view => {
            view.resize(this)
            if (view.size.y > this.used_size.y)
                this.used_size.y = view.size.y
            if (view.size.x > this.used_size.x)
                this.used_size.x = view.size.x
        })
    }



    draw() {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        const move = super.draw()

        ctx.translate(this.position.x + this.padding.x, this.position.y + this.padding.y)

        const offset = new Cord(0, 0)
        if (this.align.has(ALIGN.CENTER_VERTICAL))
            offset.y = this.inner_size.y / 2
        else if (this.align.has(ALIGN.BOTTOM))
            offset.y = this.inner_size.y
        if (this.align.has(ALIGN.CENTER_HORIZONTAL))
            offset.x = this.inner_size.x / 2
        else if (this.align.has(ALIGN.RIGHT))
            offset.x = this.inner_size.x

        ctx.translate(offset.x, offset.y)
        this.views.some((view) => {
            if (this.align.has(ALIGN.CENTER_VERTICAL))
                ctx.translate(0, -view.size.y / 2)
            else if (this.align.has(ALIGN.BOTTOM))
                ctx.translate(0, -view.size.y)
            if (this.align.has(ALIGN.CENTER_HORIZONTAL))
                ctx.translate(-view.size.x / 2, 0)
            else if (this.align.has(ALIGN.RIGHT))
                ctx.translate(-view.size.x, 0)
            view.drawInto(ctx)
            if (this.align.has(ALIGN.CENTER_VERTICAL))
                ctx.translate(0, view.size.y / 2)
            else if (this.align.has(ALIGN.BOTTOM))
                ctx.translate(0, view.size.y)
            if (this.align.has(ALIGN.CENTER_HORIZONTAL))
                ctx.translate(view.size.x / 2, 0)
            else if (this.align.has(ALIGN.RIGHT))
                ctx.translate(view.size.x, 0)
        })

        ctx.translate(-this.position.x - this.padding.x - offset.x, -this.position.y - this.padding.y - offset.y)

        return move
    }

    /**
        * @param {Cord} click 
        */
    click(click) {
        const clicked = super.click(click)
        if (!clicked)
            return false

        const relative_click = click.copy()
            .sub(this.position)
            .sub(this.padding.x, this.padding.y)
        if (this.align.has(ALIGN.CENTER_VERTICAL))
            relative_click.y -= this.inner_size.y / 2
        else if (this.align.has(ALIGN.BOTTOM))
            relative_click.y -= this.inner_size.y
        if (this.align.has(ALIGN.CENTER_HORIZONTAL))
            relative_click.x -= this.inner_size.x / 2
        else if (this.align.has(ALIGN.RIGHT))
            relative_click.x -= this.inner_size.x

        for (let i = this.views.length - 1; i >= 0; i--) {
            const view = this.views[i]
            if (this.align.has(ALIGN.CENTER_VERTICAL))
                relative_click.y += view.size.y / 2
            else if (this.align.has(ALIGN.BOTTOM))
                relative_click.y += view.size.y
            if (this.align.has(ALIGN.CENTER_HORIZONTAL))
                relative_click.x += view.size.x / 2
            else if (this.align.has(ALIGN.RIGHT))
                relative_click.x += view.size.x
            const clicked = view.click(relative_click)
            if (clicked) return true
            if (this.align.has(ALIGN.CENTER_VERTICAL))
                relative_click.y -= view.size.y / 2
            else if (this.align.has(ALIGN.BOTTOM))
                relative_click.y -= view.size.y
            if (this.align.has(ALIGN.CENTER_HORIZONTAL))
                relative_click.x -= view.size.x / 2
            else if (this.align.has(ALIGN.RIGHT))
                relative_click.x -= view.size.x
        }

        return true
    }

    update(delta) {
        super.update(delta)
        this.views.forEach(view => view.update(delta))
    }
}
