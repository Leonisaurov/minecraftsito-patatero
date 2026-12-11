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

            view.drawInto(ctx)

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
        this.views.forEach((view, i) => {
            view.resize(this)
            if (this.orientation == ORIENTATION.HORIZONTAL) {
                // El gap va entre hijos, no después del primero; usar el
                // índice evita perderlo cuando el hijo anterior mide 0.
                if (i > 0)
                    this.used_size.x += this.gap
                this.used_size.x += view.size.x
                if (view.size.y > this.used_size.y)
                    this.used_size.y = view.size.y
            } else {
                if (i > 0)
                    this.used_size.y += this.gap
                this.used_size.y += view.size.y
                if (view.size.x > this.used_size.x)
                    this.used_size.x = view.size.x
            }
        })
        this.inner_size = inner_size
    }

    /***
     * Convierte un clic (en el espacio de coordenadas del padre) al espacio
     * de contenido de este layout. Las subclases pueden desplazarlo (scroll).
     * @param {Cord} click
     * @returns {Cord}
     */
    relativeClick(click) {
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
        return relative_click
    }

    /**
        * @param {Cord} click
        */
    click(click) {
        if (this.visibility != VISIBILITY.VISIBLE)
            return false
        // Bounds propios: con la semántica nueva de View.click (las hojas sin
        // on_click no consumen) el contenedor no puede apoyarse en super.click
        // para saber si el punto está dentro.
        if (!(click.x >= this.position.x && click.x <= this.position.x + this.size.x &&
              click.y >= this.position.y && click.y <= this.position.y + this.size.y))
            return false

        const relative_click = this.relativeClick(click)

        // Las rectas absolutas no cambian: solo se prueba en orden inverso
        // (el último hijo dibujado es el que queda por encima).
        const offsets = []
        let offset = new Cord(0, 0)
        for (const view of this.views) {
            offsets.push(offset.copy())
            if (this.orientation == ORIENTATION.HORIZONTAL)
                offset.x += view.size.x + this.gap
            else
                offset.y += view.size.y + this.gap
        }

        for (let i = this.views.length - 1; i >= 0; i--) {
            if (this.views[i].click(relative_click.toSub(offsets[i])))
                return true
        }
        // Padding/relleno sin hijo: consumir sólo si el contenedor es
        // interactivo; si no, el clic pasa al mundo o a la vista de debajo.
        // Un handler ejecutado consume salvo false explícito (los slots
        // devuelven 0 al rechazar y 0 es falsy).
        if (!this.on_click)
            return false
        return this.on_click(this) === false ? false : true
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
        super.update(delta)
        this.views.forEach(view => view.update(delta))
    }
}

export default LinearLayout;
