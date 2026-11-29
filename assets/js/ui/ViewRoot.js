"use strict"

import { canvas, ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import LinearLayout from "./LinearLayout.js"
import { View, VISIBILITY } from "./View.js"

/**
 * Raíz del overlay construida sobre las vistas de ui/. Es un LinearLayout
 * delgado: reutiliza medidas, bindings, drawInto() e hit-test de View, y solo
 * cambia la colocación de los hijos (absoluta, en lugar de apilada).
 *
 * API estable para el shell: add(view), tick(), click(cord), hitTest(cord),
 * dispose(), invalidate(), resize(canvas) y viewport {w, h}.
 */
export class ViewRoot extends LinearLayout {
    constructor({ size, position, ...rest } = {}) {
        super({
            ...rest,
            size: size ?? new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: position ?? Cord.empty(),
        })
        this.tag = 'view-root'
        this.resize(canvas)
    }

    get viewport() {
        return { w: this.size.x, h: this.size.y }
    }

    /** Añade vistas en orden de dibujo; la última queda por encima. */
    add(...views) {
        for (const view of views) {
            if (view != null)
                this.addView(view)
        }
        return this
    }

    /** Mantiene el tamaño de la raíz y deja a cada hijo sus coordenadas propias. */
    resize(father = canvas) {
        View.prototype.resize.call(this, father ?? canvas)
        for (const view of this.views)
            view.resize(this)
        return this
    }

    draw() {
        View.prototype.draw.call(this)
        for (const view of this.views)
            view.drawInto(ctx)
    }

    /** Devuelve el hijo visible de más arriba bajo el punto (coordenadas canvas). */
    hitTest(cord) {
        if (cord == null)
            return null
        const x = Number(cord.x)
        const y = Number(cord.y)
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return null
        for (let i = this.views.length - 1; i >= 0; i--) {
            const view = this.views[i]
            if (view.visibility !== VISIBILITY.VISIBLE)
                continue
            const rect = view.screen_rect
            const inside = rect
                ? x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
                : x >= view.position.x && x <= view.position.x + view.size.x &&
                  y >= view.position.y && y <= view.position.y + view.size.y
            if (inside)
                return view
        }
        return null
    }

    click(cord) {
        return this.hitTest(cord)?.click(cord) === true
    }

    /** Actualiza bindings y dibuja el overlay sobre el frame ya pintado. */
    tick() {
        this.update(0)
        this.drawInto(ctx)
        return this
    }

    dispose() {
        for (const view of this.views)
            view.dispose?.()
        this.views.length = 0
    }
}

export default ViewRoot
