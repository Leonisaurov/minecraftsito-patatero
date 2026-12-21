"use strict"

/**
 * Libro de recetas (Etapa V.6, frente E): vista de catálogo con búsqueda,
 * categorías, filtro «fabricable», detalle con patrón real, ingredientes y
 * faltantes, y autorrelleno. Es un panel lateral: NO tapa la rejilla 2×2 ni
 * la 3×3, y usa la familia visual de `GuiChrome`/`MenuTheme` y `ItemSlot`.
 *
 * El estado y la transacción viven en `shell/recipebook.js`; esta vista solo
 * proyecta y traduce clics/teclado. No existe registro de recetas aquí.
 */

import { canvas } from "../canvas.js"
import { BLOCKS } from "../graphics/game_assets.js"
import { keyDown } from "../inputs.js"
import { categoryLabel, graphicForId } from "../shell/recipebook.js"
import Button from "./Button.js"
import CloseButton from "./CloseButton.js"
import { GuiTitle, guiTitleProps } from "./GuiChrome.js"
import InputView from "./InputView.js"
import ItemSlot from "./ItemSlot.js"
import { MENU_THEME } from "./MenuTheme.js"
import { Cord } from "./measures/cord.js"
import { RelativeLayout } from "./RelativeLayout.js"
import ScrollView from "./ScrollView.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { View, VISIBILITY } from "./View.js"

const textProps = (font, color = '#f5e6c8') =>
    new TextView.TextViewProperties({ font_size: font, color })

const ROW_H = 28
const ROW_POOL = 48
const CAT_POOL = 9
const ING_POOL = 5

export class RecipeBookView extends RelativeLayout {
    constructor({ book, onClose = null } = {}) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.tag = 'recipe-book'
        this.book = book
        this.onClose = onClose
        this.onAutofill = null
        this.visibility = VISIBILITY.GONE
        this.message = ''
        this.messageAt = 0
        this.rect = { x: 0, y: 0, w: 0, h: 0 }
        // Consume los clics sobre el panel (fondo incluido) para que no caigan
        // al dim del inventario y cierren la GUI anfitriona.
        this.on_click = click => click.x >= this.rect.x &&
            click.x <= this.rect.x + this.rect.w &&
            click.y >= this.rect.y && click.y <= this.rect.y + this.rect.h

        this.panel = new RelativeLayout({
            bgcolor: '#3b2a19f2', border: { width: 2, color: MENU_THEME.panelEdgeLight },
        })
        this.header = new GuiTitle({
            text: 'Libro de recetas', textProperties: guiTitleProps(1.2),
        })
        this.closeButton = new CloseButton({ onclick: () => this.requestClose() })
        this.search = new InputView({
            placeholder: 'Buscar receta o ingrediente…', value: '', maxLength: 32,
            bgcolor: '#efe0bd', textProperties: textProps(12, '#301f10'),
            onChange: value => this.book.setQuery(value),
            onCancel: () => this.requestClose(),
            onConfirm: () => this.fill(),
        })

        this.filterBtn = new Button({
            text: 'Todas las recetas', bgcolor: '#7a4f28',
            textProperties: textProps(11),
            onclick: () => this.book.setCraftableOnly(!this.book.craftableOnly),
        })

        this.categoryButtons = []
        for (let i = 0; i < CAT_POOL; i++) {
            const btn = new Button({
                text: '', bgcolor: '#6b4a2c', textProperties: textProps(10),
                onclick: () => {
                    if (btn._category)
                        this.book.setCategory(btn._category)
                },
            })
            btn._category = null
            this.categoryButtons.push(btn)
        }

        this.list = new ScrollView({
            size: new Cord(0, 0), position: new Cord(0, 0),
            bgcolor: '#241a10bb', border: { width: 1, color: '#7a5f3d' },
            wheel_step: ROW_H * 2,
        })
        this.rows = []
        for (let i = 0; i < ROW_POOL; i++) {
            const row = new RelativeLayout({
                bgcolor: '#3a2b1baa', border: { width: 1, color: 'transparent' },
            })
            const icon = new ItemSlot({ on_click: () => this.book.select(row._key) })
            icon.slotName = `recipe-row-${i}`
            const name = new TextView({ text: '', textProperties: textProps(11) })
            const status = new TextView({ text: '', textProperties: textProps(10, '#c99a52') })
            row.addView(icon)
            row.addView(name)
            row.addView(status)
            row.on_click = () => this.book.select(row._key)
            row._key = null
            row._icon = icon
            row._name = name
            row._status = status
            this.rows.push(row)
            this.list.addView(row)
        }

        this.detail = new RelativeLayout({
            bgcolor: '#2d2014ee', border: { width: 1, color: '#7a5f3d' },
        })
        this.patternTitle = new TextView({ text: 'Patrón', textProperties: textProps(11, '#f5e6c8') })
        this.ingredientsTitle = new TextView({ text: 'Ingredientes', textProperties: textProps(11, '#f5e6c8') })
        this.patternSlots = []
        this.patternBacks = []
        for (let i = 0; i < 9; i++) {
            const back = new ViewBorder()
            const slot = new ItemSlot()
            slot.slotName = `recipe-pattern-${i}`
            this.patternBacks.push(back)
            this.patternSlots.push(slot)
        }
        this.ingredientSlots = []
        this.ingredientLabels = []
        for (let i = 0; i < ING_POOL; i++) {
            const slot = new ItemSlot()
            const label = new TextView({ text: '', textProperties: textProps(10) })
            slot.slotName = `recipe-ingredient-${i}`
            this.ingredientSlots.push(slot)
            this.ingredientLabels.push(label)
        }
        this.resultSlot = new ItemSlot()
        this.resultSlot.slotName = 'recipe-result'
        this.resultLabel = new TextView({ text: '', textProperties: textProps(11, '#f5e6c8') })
        this.fillBtn = new Button({
            text: 'Rellenar rejilla', bgcolor: '#7a4f28', textProperties: textProps(12),
            onclick: () => this.fill(),
        })
        this.status = new TextView({ text: '', wrap: true, maxLines: 2,
            textProperties: textProps(10, '#e8d5a8') })

        for (const view of [this.panel, this.header, this.closeButton, this.search,
            this.filterBtn, ...this.categoryButtons, this.list, this.detail,
            ...this.patternBacks, ...this.patternSlots, this.patternTitle,
            this.ingredientsTitle, ...this.ingredientSlots, ...this.ingredientLabels,
            this.resultSlot, this.resultLabel, this.fillBtn, this.status])
            this.addView(view)

        this.book.onStateChange = () => {
            if (!this.isOpen)
                return
            this.refresh()
            if (this._anchor)
                this.layout(this._anchor)
        }
        keyDown('ArrowDown', () => {
            if (this.isOpen && document.activeElement !== this.search.el)
                this.book.move(1)
        })
        keyDown('ArrowUp', () => {
            if (this.isOpen && document.activeElement !== this.search.el)
                this.book.move(-1)
        })
        keyDown('Enter', () => {
            if (this.isOpen && document.activeElement !== this.search.el)
                this.fill()
        })
        keyDown('Escape', () => {
            if (this.isOpen)
                this.requestClose()
        })
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    /**
     * Coloca el panel al LADO de la GUI anfitriona. Con poco sitio se pone a
     * la izquierda del todo (nunca sobre la rejilla, que en el inventario
     * empieza a media anchura del panel).
     */
    layout(anchor) {
        this._anchor = anchor ?? this._anchor
        const W = canvas.width
        const H = canvas.height
        const gap = 8
        // 260 tope: a 1280×800 caben 272 px al lado de ambas GUIs; con menos
        // sitio se coloca a la izquierda del inventario, antes de su rejilla.
        let w = Math.min(260, Math.max(220, Math.round(W * 0.20)))
        let h = Math.min(H - 16, Math.max(500, Math.round(H * 0.86)))
        let x = Math.round(anchor.X + anchor.W + gap)
        if (x + w > W - 4)
            x = Math.round(anchor.X - w - gap)
        let modal = false
        if (x < 4) {
            if (W < 700) {
                // Pantallas estrechas (móvil): el panel lateral no cabe (a
                // 390 px quedaba en 126 px y tapaba 16 ranuras del
                // inventario). Se abre como hoja modal a lo ancho, con su X.
                modal = true
                w = Math.max(240, W - 16)
                h = H - 16
                x = Math.round((W - w) / 2)
            } else {
                x = Math.max(4, Math.round(anchor.X))
                w = Math.min(w, Math.round(anchor.W * 0.45))
            }
        }
        this.modal = modal
        const y = modal ? 8 : Math.max(4, Math.round((H - h) / 2))
        this.rect = { x, y, w, h }
        setRect(this, 0, 0, W, H)
        setRect(this.panel, x, y, w, h)
        setRect(this.header, x + 4, y, w - 8, 44)
        setRect(this.closeButton, x + w - 50, y + 2, 44, 44)
        setRect(this.search, x + 8, y + 50, w - 16, 26)

        const catW = Math.floor((w - 20) / 3)
        this.categoryButtons.forEach((btn, i) => {
            const col = i % 3
            const row = Math.floor(i / 3)
            setRect(btn, x + 6 + col * catW, y + 82 + row * 23, catW - 4, 20)
        })

        const detailH = 244
        const filterY = y + 154
        setRect(this.filterBtn, x + 8, filterY, w - 16, 24)
        const listY = filterY + 30
        const listH = Math.max(ROW_H * 3, y + h - detailH - listY - 6)
        setRect(this.list, x + 8, listY, w - 16, listH)
        this.rows.forEach((row, i) => {
            if (row.visibility !== VISIBILITY.VISIBLE) {
                setRect(row, 0, 0, 0, 0)
                return
            }
            setRect(row, 0, i * ROW_H, w - 18, ROW_H - 2)
            row._icon.layout(2, 1, 24, 10)
            setRect(row._name, 30, 0, w - 62, 15)
            setRect(row._status, 30, 14, w - 62, 13)
        })
        this.list.resize(this)
        this.list.gap = 0

        const dy = y + h - detailH
        setRect(this.detail, x, dy, w, detailH)
        const cell = 24
        const gridX = x + 10
        const gridY = dy + 24
        setRect(this.patternTitle, gridX, dy + 4, 80, 16)
        setRect(this.ingredientsTitle, gridX + 86, dy + 4, 100, 16)
        const cols = this.book.cols
        this.patternBacks.forEach((back, i) => {
            const rr = Math.floor(i / cols), cc = i % cols
            setRect(back, gridX + cc * cell, gridY + rr * cell, cell, cell)
        })
        this.patternSlots.forEach((slot, i) => {
            const rr = Math.floor(i / cols), cc = i % cols
            slot.layout(gridX + cc * cell, gridY + rr * cell, cell, 10)
        })
        this.ingredientSlots.forEach((slot, i) =>
            slot.layout(gridX + 86, gridY + i * 21, 18, 9))
        this.ingredientLabels.forEach((label, i) =>
            setRect(label, gridX + 108, gridY + i * 21, w - 122, 18))
        const resultY = gridY + cols * cell + 6
        setRect(this.resultSlot, gridX, resultY, 26, 26)
        this.resultSlot.layout(gridX, resultY, 26, 10)
        setRect(this.resultLabel, gridX + 32, resultY + 5, w - 42, 20)
        setRect(this.fillBtn, x + 8, dy + detailH - 88, w - 16, 28)
        setRect(this.status, x + 8, dy + detailH - 55, w - 16, 46)
        return this
    }

    /** La raíz ocupa el canvas: los hijos usan coordenadas absolutas. */
    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        if (this._anchor)
            this.layout(this._anchor)
        return this
    }

    open() {
        this.visibility = VISIBILITY.VISIBLE
        this.refresh()
        if (this._anchor)
            this.layout(this._anchor)
        this.invalidatePaint()
        return this
    }

    hide() {
        this.search.blur()
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    /** Cierre: el host decide si los materiales pueden volver a la bolsa. */
    requestClose() {
        if (this.onClose) {
            if (!this.onClose())
                return false
        }
        this.hide()
        return true
    }

    say(text) {
        this.message = String(text ?? '')
        this.messageAt = performance.now()
        this.status.set_text(this.message)
        this.invalidatePaint()
    }

    fill() {
        const result = this.book.autofill()
        this.say(result.message ?? result.reason ?? '')
        this.refresh()
        if (this._anchor)
            this.layout(this._anchor)
        try { this.onAutofill?.() } catch {}
        return result
    }

    refresh() {
        const { recipes, categories } = this.book.recipes()
        this.filterBtn.set_text(this.book.craftableOnly ? '✔ Solo fabricables' : 'Todas las recetas')
        this.categoryButtons.forEach((btn, i) => {
            const key = categories[i]
            btn._category = key ?? null
            btn.visibility = key ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            if (key) {
                btn.set_text(categoryLabel(key))
                btn.border = { width: this.book.category === key ? 2 : 1,
                    color: this.book.category === key ? '#f5e6c8' : '#3b2a19' }
            }
        })

        this.rows.forEach((row, i) => {
            const entry = recipes[i]
            row.visibility = entry ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            if (!entry) {
                setRect(row, 0, 0, 0, 0)
                return
            }
            setRect(row, 0, i * ROW_H, Math.max(1, this.rect.w - 18), ROW_H - 2)
            row._key = entry.key
            row._icon.setItem(entry.graphic, entry.result?.amount ?? 1)
            row._name.set_text(entry.name)
            row._status.set_text(entry.craftable
                ? (entry.discovered ? '✔ lista' : 'lista')
                : `Faltan ${entry.missing.length}`)
            row._status.textProperties.color = entry.craftable ? '#b6d29a' : '#e0a06a'
            row.border.color = entry.key === this.book.selectedKey ? '#f5e6c8' : 'transparent'
        })
        this.list.offset = 0
        this.list.resize(this)

        const sel = this.book.selected() ?? recipes[0] ?? null
        const size = this.book.cols
        this.patternSlots.forEach((slot, i) => {
            const rr = Math.floor(i / size), cc = i % size
            const need = sel?.pattern?.cells?.[rr]?.[cc] ?? null
            slot.setItem(need ? graphicForId(need) : BLOCKS.air, need ? 1 : 0)
        })
        this.ingredientSlots.forEach((slot, i) => {
            const need = sel ? Object.keys(sel.ingredients)[i] : null
            slot.setItem(need ? graphicForId(need) : BLOCKS.air, need ? 1 : 0)
        })
        this.ingredientLabels.forEach((label, i) => {
            const need = sel ? Object.keys(sel.ingredients)[i] : null
            const amount = need ? sel.ingredients[need] : 0
            const have = need ? this.book.countOf(need) : 0
            label.set_text(need ? `${need} ${have}/${amount}${have < amount ? '  falta' : ''}` : '')
            if (need)
                label.textProperties.color = have < amount ? '#e08a6a' : '#c8d8a8'
        })
        this.resultSlot.setItem(sel?.graphic ?? BLOCKS.air, sel?.result?.amount ?? 0)
        this.resultLabel.set_text(sel
            ? `${sel.name} ×${sel.result?.amount ?? 1}${sel.discovered ? '  ✔' : ''}` : 'Sin receta seleccionada')
        this.fillBtn.visibility = sel ? VISIBILITY.VISIBLE : VISIBILITY.GONE

        const fresh = this.message && performance.now() - this.messageAt < 2600
        if (!fresh) {
            if (!sel)
                this.status.set_text('Busca una receta o elige una categoría.')
            else if (sel.missing.length)
                this.status.set_text(`Faltan: ${sel.missing.map(m =>
                    `${m.name} ${m.have}/${m.need}`).join(', ')}`)
            else
                this.status.set_text(`Lista para fabricar: ${sel.name} ×${sel.result?.amount ?? 1}`)
        } else {
            this.status.set_text(this.message)
        }
        this.invalidatePaint()
    }

    update(delta) {
        super.update(delta)
        if (this.isOpen && this.message && performance.now() - this.messageAt > 2600) {
            this.message = ''
            this.refresh()
            if (this._anchor)
                this.layout(this._anchor)
        }
    }

    draw() {
        if (!this.isOpen)
            return
        this.update(0)
        return super.draw()
    }
}

/** Pequeño marco de celda del patrón (hoja sin on_click: no consume clics). */
class ViewBorder extends View {
    constructor() {
        super({ bgcolor: '#22222299', border: { width: 1, color: '#7a5f3d' } })
    }
}

export default RecipeBookView
