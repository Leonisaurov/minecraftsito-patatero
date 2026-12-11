"use strict"

import { canvas, ctx, setRenderContext, getRenderContext } from "../canvas.js"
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
        // Cache de pintado: el overlay se dibuja aquí sólo cuando cambia y se
        // hace un único drawImage al canvas real en cada frame.
        this._cache = document.createElement('canvas')
        this._cacheCtx = this._cache.getContext('2d')
        this._dirty = true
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
        this._dirty = true
        return this
    }

    /*** Fuerza repintar el cache en el próximo frame (sin re-layout). */
    invalidate() {
        this._dirty = true
        return this
    }

    /** Mismo contrato que View.invalidatePaint: sólo repintado, sin resize. */
    invalidatePaint() {
        this._dirty = true
    }

    /** Mantiene el tamaño de la raíz y deja a cada hijo sus coordenadas propias. */
    resize(father = canvas) {
        View.prototype.resize.call(this, father ?? canvas)
        for (const view of this.views)
            view.resize(this)
        this._dirty = true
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

    /**
     * Estado visible del overlay: `visible` = nº de hijos VISIBLE, `bounds` =
     * rect que los cubre a todos (null si falta medir alguno → blit completo)
     * Lo usa tick() para recortar el blit: con solo el hudButton de la consola
     * visible, blitear el cache completo a pantalla era el mayor coste fijo
     * del overlay. `bounds` se calcula con los screen_rect del último pintado;
     * una vista recién hecha visible aún no tiene rect y fuerza blit completo.
     */
    #visibleBounds() {
        let visible = 0
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const view of this.views) {
            if (view.visibility !== VISIBILITY.VISIBLE)
                continue
            visible++
            const r = view.screen_rect
            // Un hijo sin rect aún (no dibujado) obliga a blit completo: sin él
            // podríamos recortar una vista que sí se ve.
            if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.w) ||
                !Number.isFinite(r.h))
                return { visible, bounds: null }
            x0 = Math.min(x0, r.x)
            y0 = Math.min(y0, r.y)
            x1 = Math.max(x1, r.x + r.w)
            y1 = Math.max(y1, r.y + r.h)
        }
        if (x1 <= x0 || y1 <= y0)
            return { visible, bounds: null }
        return { visible, bounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }
    }

    /** Blit del cache recortado al bbox dado (o completo si bounds=null). */
    #blit(main, bounds) {
        if (!bounds)
            main.drawImage(this._cache, 0, 0)
        else
            main.drawImage(this._cache, bounds.x, bounds.y, bounds.w, bounds.h,
                bounds.x, bounds.y, bounds.w, bounds.h)
    }

    /** Actualiza bindings y compone el overlay cacheado sobre el frame pintado. */
    tick() {
        this.update(0)
        const main = getRenderContext()
        const w = canvas.width, h = canvas.height
        const cache = this._cache
        if (cache.width !== w || cache.height !== h) {
            cache.width = w
            cache.height = h
            this._dirty = true
        }
        // Los rects de pantalla son del último pintado; calcularlos ANTES de
        // repintar (drawInto los re-sincroniza, pero el resultado coincide).
        const before = this.#visibleBounds()
        if (!before.visible && !this._dirty) {
            // Nada visible ni nada que repintar: el canvas principal se
            // repinta entero cada frame, así que no hace falta ningún blit.
            return this
        }
        if (!this._dirty && before.bounds) {
            this.#blit(main, before.bounds)
            return this
        }
        // Se limpia ANTES de dibujar: una vista que invalide durante draw()
        // (p. ej. el cursor) deja el cache marcado para el siguiente frame.
        this._dirty = false
        setRenderContext(this._cacheCtx)
        try {
            this._cacheCtx.clearRect(0, 0, w, h)
            this.drawInto(this._cacheCtx)
        } finally {
            setRenderContext(main)
        }
        // Re-medir tras pintar: los rects ya existen (drawInto los sincroniza
        // para cualquier vista VISIBLE), así que aquí bounds solo es null si
        // de verdad no hay nada visible que blitar.
        this.#blit(main, this.#visibleBounds().bounds)
        return this
    }

    dispose() {
        for (const view of this.views)
            view.dispose?.()
        this.views.length = 0
    }
}

export default ViewRoot
