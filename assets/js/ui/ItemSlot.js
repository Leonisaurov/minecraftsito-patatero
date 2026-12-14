"use strict"

/** Ranura de item reutilizable: fondo, icono del bloque y cantidad. */
import { BLOCKS } from "../graphics/game_assets.js"
import ImageView from "./ImageView.js"
import TextView from "./TextView.js"
import setRect from "./setRect.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { Color } from "./Color.js"
import { VISIBILITY } from "./View.js"
import { registerRightClick } from "./slotClicks.js"

export class ItemSlot extends RelativeLayout {
    constructor({ on_click = null, label = '' } = {}) {
        super({
            bgcolor: null, // las ranuras vacías dejan ver el fondo del GUI
            border: { color: 'transparent', width: 2 },
        })
        this.icon = new ImageView({ src: BLOCKS.air })
        this.amount = new TextView({
            text: label,
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: 'white' }),
        })
        this.addView(this.icon)
        this.addView(this.amount)
        this.on_click = on_click ?? (() => {})
        // Clic derecho: las ranuras viven en el canvas, así que inputs.js
        // reenvía el mousedown derecho a este hit-test (ver slotClicks.js).
        this.on_right_click = null
        this._unregisterRight = registerRightClick(this, () => this.on_right_click?.(this))
        this._graphic = BLOCKS.air
        this._amount = 0
        this.selected = false
    }

    setItem(graphic, amount = 0) {
        const next = graphic ?? BLOCKS.air
        if (next !== this._graphic) {
            this._graphic = next
            this.icon.src = next
            this.icon.visibility = next === BLOCKS.air ? VISIBILITY.GONE : VISIBILITY.VISIBLE
            // Vacío: que se vea la ranura del fondo, no un cuadro gris.
            this.bgcolor = next === BLOCKS.air ? null : Color.from('#222222aa')
        }
        const text = amount > 1 ? String(amount) : ''
        // Comparar contra el texto renderizado evita re-medir cada frame con
        // cantidad 0 ('0' !== '' obligaba a set_text + resize_up siempre).
        if (text !== this._amountText) {
            this.amount.set_text(text)
            this._amountText = text
        }
        this._amount = amount
    }

    setSelected(on) {
        this.selected = !!on
        this.border.color = this.selected ? '#ffffff' : 'transparent'
    }

    /**
     * Enlaza la ranura a una entrada viva del inventario. `revision` evita
     * reevaluar en cada frame; cuando cambia, el setter `entry` llama a
     * `setItem` y la ranura se repinta sola (sin refresh() manual del menú).
     */
    bindEntry(entryGetter, revisionGetter) {
        return this.bindVersioned('entry', () => {
            const entry = entryGetter()
            return {
                type: entry?.type ?? BLOCKS.air,
                amount: entry?.amount ?? 0,
            }
        }, revisionGetter)
    }

    set entry(value) {
        this.setItem(value?.type ?? BLOCKS.air, value?.amount ?? 0)
    }

    /**
     * La geometría de la ranura la fija `layout()`. Propagar el resize a los
     * ancestros por cada item cambiado re-colocaba todo el menú (O(n²): 92 ms
     * por un solo cambio de inventario). Basta marcar repintado del overlay.
     */
    resize_up() {
        this.resize(this.father)
        if (this.father)
            this.father.invalidatePaint?.()
    }

    /** Lo usa `bindVersioned('highlight', ...)` para el borde de selección. */
    set highlight(on) {
        this.setSelected(!!on)
    }

    /** Geometría en píxeles del canvas; dibujo y clic comparten estos rects. */
    layout(x, y, size, font = 12) {
        // Se asignan los rects directamente (setRect compartido): llamar a
        // resize() aquí provoca un ciclo resize_up -> resize -> addView.
        const set = (view, px, py, w, h) => setRect(view, px, py, w, h)
        const inset = size * 0.06
        set(this, x, y, size, size)
        set(this.icon, inset, inset, size - inset * 2, size - inset * 2)
        set(this.amount, inset, size - font - inset, size - inset * 2, font)
        this.amount.textProperties.font_size = font
        this.amount.textProperties.refresh(String(this.amount.text ?? ''))
    }
}

export default ItemSlot
