"use strict"

import { canvas, ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js";
import { Cord4 } from "./measures/cord4.js"
import { gettype } from "../utils.js"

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
            case 'object': this.padding = new Cord4(
                padding.x ?? 0, padding.y ?? 0, padding.h ?? padding.x ?? 0,
                padding.w ?? padding.y ?? 0,
            ); break
            case 'number': this.padding = Cord4.with(padding); break
            default: this.padding = Cord4.empty()
        }
        this.inner_size = this.size.toSub(this.padding)
        this.total_inner_size = this.inner_size.copy()

        this.defined_position = position 
        this.position = this.defined_position.flat()

        this.border = border
        this.bgcolor = Color.from(bgcolor)
        this.visibility = visibility ?? VISIBILITY.VISIBLE
        switch(gettype(align)) {
            case 'Set': this.align = align; break;
            case 'Array': this.align = new Set(align); break
            case null: this.align = new Set(); break
            default: this.align = new Set([align])
        }

        // Extensiones opt-in: sin bindings no hay trabajo extra por frame.
        /** @type {Array<{prop: string, get: Function, revisionGet: Function|null, value: any, revision: any, first: boolean}>} */
        this.bindings = []
        this.dirty = false
        this.clip_to_bounds = false
        /** Rect en coordenadas de pantalla, calculado al dibujar. */
        this.screen_rect = null
    }

    /***
     * Enlaza una propiedad a un getter. Con `options.revision` el getter solo
     * se evalúa cuando cambia esa revisión (útil para estado compartido).
     */
    bind(prop, getter, options) {
        if (typeof getter != 'function')
            return this
        this.bindings.push({
            prop,
            get: getter,
            revisionGet: typeof options?.revision == 'function' ? options.revision : null,
            value: undefined,
            revision: undefined,
            first: true,
        })
        return this
    }

    bindVersioned(prop, getter, revisionGetter) {
        return this.bind(prop, getter, { revision: revisionGetter })
    }

    /*** Asigna el valor de un binding. Las vistas con medidas propias lo sobrescriben. */
    setBound(prop, value) {
        this[prop] = value
    }

    /*** @returns {boolean} true si alguna propiedad cambió. */
    applyBindings() {
        let changed = false
        for (const binding of this.bindings) {
            if (binding.revisionGet) {
                const revision = binding.revisionGet()
                if (!binding.first && Object.is(revision, binding.revision))
                    continue
                binding.revision = revision
            }
            const value = binding.get()
            if (binding.first || !Object.is(value, binding.value)) {
                binding.first = false
                binding.value = value
                this.setBound(binding.prop, value)
                changed = true
            }
        }
        if (changed)
            this.dirty = true
        return changed
    }

    /*** Marca la vista (y sus ancestros) como necesitada de re-layout. */
    invalidate() {
        this.dirty = true
        this.resize_up()
        return this
    }

    /*** @returns {boolean} true si el punto (coordenadas de pantalla) cae dentro de la vista. */
    contains(x, y) {
        const rect = this.screen_rect
        if (!rect)
            return false
        return x >= rect.x && x <= rect.x + rect.w &&
            y >= rect.y && y <= rect.y + rect.h
    }

    /*** Guarda la recta absoluta usando la transformación vigente del canvas. */
    syncScreenRect(ctx) {
        const m = ctx.getTransform()
        const x = this.position.x * m.a + this.position.y * m.c + m.e
        const y = this.position.x * m.b + this.position.y * m.d + m.f
        this.screen_rect = {
            x, y,
            w: this.size.x * m.a,
            h: this.size.y * m.d,
        }
        return this.screen_rect
    }

    /***
     * envolvente de draw(): save/restore garantiza que los translate de cada
     * vista no se filtren a los hermanos, y el clip opcional recorta el contenido.
     */
    drawInto(ctx) {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        this.syncScreenRect(ctx)
        ctx.save()
        if (this.clip_to_bounds && this.size.x > 0 && this.size.y > 0) {
            ctx.beginPath()
            ctx.rect(this.position.x, this.position.y, this.size.x, this.size.y)
            ctx.clip()
        }
        this.draw()
        ctx.restore()
    }

    /*** Libera recursos propios y de los hijos (opt-in). */
    dispose() {
        for (const view of this.views ?? [])
            view.dispose?.()
    }

    resize_up() {
        this.resize(this.father)
        if (this.father)
            this.father.resize_up()
    }

    /**
     * Marca repintado SIN re-layout. Lo usan las vistas cuya geometría ya está
     * fijada (ItemSlot.layout) y ViewRoot para invalidar su caché offscreen.
     */
    invalidatePaint() {
        this.dirty = true
        this.father?.invalidatePaint?.()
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
            return false
        if ((click.x >= this.position.x && click.x <= this.position.x + this.size.x) &&
            (click.y >= this.position.y && click.y <= this.position.y + this.size.y)) {
            // Una HOJA sin on_click ya no consume el clic: dejarlo pasar era
            // lo que obligaba al parche position_layout.click de camera.js y
            // se comería los clics del mundo bajo cualquier vista decorativa
            // de un mod. Los layouts (LinearLayout/RelativeLayout) consumen si
            // un hijo consumió o si tienen on_click propio.
            // Un handler EJECUTADO consume el clic salvo false explícito: los
            // slots devuelven 0 al rechazar (insertInput) y eso era falsy →
            // el clic caía al dim y cerraba el menú del horno.
            if (!this.on_click)
                return false
            return this.on_click(this) === false ? false : true
        }
        return false
    }

    draw() {
        if (this.visibility != VISIBILITY.VISIBLE)
            return
        const bgcolor = this.bgcolor
        if (bgcolor != null && bgcolor.alpha > 0 && bgcolor.toString() != '') {
            ctx.globalAlpha = bgcolor.alpha / 255
            ctx.fillStyle = bgcolor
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
        // Los bindings solo se evalúan en update; sin bindings el coste es nulo.
        if (this.applyBindings())
            this.resize_up()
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
