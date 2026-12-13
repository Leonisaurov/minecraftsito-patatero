"use strict"

/**
 * Paneles de automatización (Etapa IV-B): tolva, conducto, clasificador,
 * segadora, fábrica y máquinas genéricas de mod. Una sola vista
 * configurable (`AutoPanelView`) con ranuras reales (`ItemSlot` +
 * `InventoryGrid` de la bolsa), como los menús del repo: nada de listas de
 * texto con ids. El selector de receta de la fábrica es una cuadrícula de
 * iconos-resultado; el facing es una casilla-flecha que rota al clic.
 *
 * Interacción: clic en la bolsa inserta el stack en la entrada (o fija el
 * filtro en el clasificador, sin consumir); clic en una ranura devuelve
 * 1 unidad a la bolsa (clic derecho sostenido: todo el stack). Todo
 * movimiento pasa por los adaptadores de game/containers.js (atómico).
 */
import { canvas } from "../canvas.js"
import { BLOCKS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { createInventoryAdapter, graphicForId } from "../game/containers.js"
import { keys } from "../inputs.js"
import CloseButton from "./CloseButton.js"
import InventoryGrid from "./InventoryGrid.js"
import ItemSlot from "./ItemSlot.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"

const nameOf = type => type?.name ?? type?.id ?? "item"
const FACING_ARROW = { east: '→', south: '↓', west: '←', north: '↑' }

export class AutoPanelView extends RelativeLayout {
    constructor({
        inventory, player = null,
        title = 'Automatización',
        mainCount = 9, outCount = 0, filterCount = 0, recipeCount = 0,
        getMainAdapter = null, getOutAdapter = null,
        getFilter = null, setFilter = null,
        getRecipes = null, getRecipeKey = null, onSelectRecipe = null,
        getFacing = null, onRotate = null, getProgress = null,
        bagTarget = 'main', onChange = null,
    } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = "auto-panel"
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        this.titleText = typeof title === 'function' ? title : () => title
        this.mainCount = mainCount
        this.outCount = outCount
        this.filterCount = filterCount
        this.recipeCount = recipeCount
        this.getMainAdapter = getMainAdapter
        this.getOutAdapter = getOutAdapter
        this.getFilter = getFilter
        this.setFilter = setFilter
        this.getRecipes = getRecipes
        this.getRecipeKey = getRecipeKey
        this.onSelectRecipe = onSelectRecipe
        this.getFacing = getFacing
        this.onRotate = onRotate
        this.getProgress = getProgress
        this.bagTarget = bagTarget
        this.onChange = onChange
        this._ctx = null
        this.message = null
        this.messageAt = 0
        this._bag = inventory ? createInventoryAdapter(inventory) : null

        this.dim = new View({ bgcolor: "#00000066", on_click: () => this.hide() })
        this.panel = new View({ bgcolor: "#b9b9b9", border: { width: 2, color: "#5a5a5a" } })
        this.title = new TextView({
            text: "…",
            textProperties: new TextView.TextViewProperties({ font_size: 16, color: "#2b2b2b" }),
        })
        this.status = new TextView({
            text: "",
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: "#3a2c14" }),
        })
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({ onclick: () => this.hide() })

        this.facingBox = new View({
            bgcolor: "#8f8f8f", border: { width: 1, color: "#4a4a4a" },
            on_click: () => this._rotate(),
        })
        this.facingArrow = new TextView({
            text: "→",
            textProperties: new TextView.TextViewProperties({ font_size: 20, color: "#222222" }),
        })
        this.labels = {}
        const labelTexts = {
            main: '',
            out: outCount ? 'Salida' : '',
            filter: filterCount ? 'Filtro (clic bolsa: fija · clic ranura: quita)' : '',
            recipe: recipeCount ? 'Receta' : '',
        }
        for (const key of ['main', 'out', 'filter', 'recipe']) {
            this.labels[key] = new TextView({
                text: labelTexts[key],
                textProperties: new TextView.TextViewProperties({ font_size: 12, color: "#333333" }),
            })
        }

        this.mainSlots = []
        for (let i = 0; i < mainCount; i++) {
            const slot = new ItemSlot({ on_click: () => this._returnFrom(i, 'main') })
            slot.slotName = `auto-main-${i}`
            this.mainSlots.push(slot)
        }
        this.outSlots = []
        for (let i = 0; i < outCount; i++) {
            const slot = new ItemSlot({ on_click: () => this._returnFrom(i, 'out') })
            slot.slotName = `auto-out-${i}`
            this.outSlots.push(slot)
        }
        this.filterSlots = []
        for (let i = 0; i < filterCount; i++) {
            const slot = new ItemSlot({ on_click: () => this._clearFilter(i) })
            slot.slotName = `auto-filter-${i}`
            this.filterSlots.push(slot)
        }
        this.recipeSlots = []
        for (let i = 0; i < recipeCount; i++) {
            const slot = new ItemSlot({ on_click: () => this._selectRecipe(i) })
            slot.slotName = `auto-recipe-${i}`
            this.recipeSlots.push(slot)
        }
        this.grid = new InventoryGrid({
            inventory, rows: 3, hotbar: true,
            onSlotClick: (row, col) => this._insertFromBag(row, col),
        })

        this.backings = []
        const totalBack = mainCount + outCount + filterCount + recipeCount + 36
        for (let i = 0; i < totalBack; i++)
            this.backings.push(new View({ border: { width: 1, color: "#6a6a6a" } }))

        for (const view of [this.dim, this.panel, ...this.backings, this.title, this.status,
            this.closeButton, this.facingBox, this.facingArrow,
            ...Object.values(this.labels),
            ...this.mainSlots, ...this.outSlots, ...this.filterSlots, ...this.recipeSlots, this.grid])
            this.addView(view)
        this._recipes = []
    }

    openFor(ctx = null) {
        this._ctx = ctx
        this.message = null
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    // Compat con otros paneles del shell.
    open(ctx) { return this.openFor(ctx) }

    hide() {
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    say(text) {
        this.message = String(text)
        this.messageAt = performance.now()
        this.status.set_text(this.message)
        this.invalidatePaint()
    }

    _changed() {
        try { this.onChange?.(this._ctx) } catch {}
        this.refresh()
    }

    _adapter(which) {
        if (!this._ctx && (this.getMainAdapter?.length ?? 0) > 0)
            return null
        try {
            return which === 'out' ? this.getOutAdapter?.(this._ctx) : this.getMainAdapter?.(this._ctx)
        } catch { return null }
    }

    _insertFromBag(row, col) {
        const inv = this.inventory
        const entry = inv?.entryAt?.(row, col)
        if (!entry || !entry.type || idOf(entry.type) === 'air' || entry.amount <= 0)
            return 0
        if (this.bagTarget === 'filter' && this.getFilter && this.setFilter) {
            const id = idOf(entry.type)
            const current = [...(this.getFilter(this._ctx) ?? [])]
            if (current.includes(id)) {
                this.say("Ese filtro ya está.")
                return 0
            }
            if (current.length >= this.filterCount) {
                this.say("Filtros llenos.")
                return 0
            }
            current.push(id)
            this.setFilter(this._ctx, current)
            this._changed()
            return 1
        }
        const adapter = this._adapter('main')
        if (!adapter)
            return 0
        const moved = adapter.insert({
            id: idOf(entry.type), amount: entry.amount,
            durability: entry.durability, meta: entry.meta,
        })
        if (moved <= 0) {
            this.say("Sin hueco en la entrada.")
            return 0
        }
        entry.amount -= moved
        if (entry.amount <= 0) {
            entry.amount = 0
            entry.type = BLOCKS.air
            entry.durability = undefined
            try { entry.meta = undefined } catch {}
        }
        inv.bump?.()
        this._changed()
        return moved
    }

    _returnFrom(index, which) {
        const adapter = this._adapter(which)
        if (!adapter || !this._bag)
            return 0
        const stack = adapter.slots()?.[index]
        if (!stack || stack.amount <= 0)
            return 0
        const want = keys.mouseRight ? stack.amount : 1
        const extracted = adapter.extract(
            { id: stack.id, durability: stack.durability, meta: stack.meta }, want)
        if (!extracted)
            return 0
        const added = this._bag.insert(extracted)
        if (added < extracted.amount) {
            const back = { ...extracted, amount: extracted.amount - added }
            adapter.insert(back)
            if (!added)
                this.say("Bolsa llena: no cabe.")
        }
        this._changed()
        return added
    }

    _clearFilter(index) {
        if (!this.getFilter || !this.setFilter)
            return 0
        const current = [...(this.getFilter(this._ctx) ?? [])]
        if (index >= current.length)
            return 0
        current.splice(index, 1)
        this.setFilter(this._ctx, current)
        this._changed()
        return 1
    }

    _selectRecipe(index) {
        const recipe = this._recipes[index]
        if (!recipe || !this.onSelectRecipe)
            return 0
        this.onSelectRecipe(this._ctx, recipe.key ?? recipe.resultId)
        this._changed()
        return 1
    }

    _rotate() {
        if (!this.onRotate)
            return 0
        const next = this.onRotate(this._ctx)
        this._changed()
        return next ? 1 : 0
    }

    refresh() {
        if (!this._ctx && this.getMainAdapter)
            return
        try { this.title.set_text(this.titleText(this._ctx)) } catch {}
        const paint = (slots, adapter) => {
            const list = adapter?.slots?.() ?? []
            slots.forEach((slot, i) => {
                const stack = list[i]
                slot.setItem(stack?.id ? graphicForId(stack.id) : BLOCKS.air, stack?.amount ?? 0)
            })
        }
        paint(this.mainSlots, this._adapter('main'))
        paint(this.outSlots, this.outCount ? this._adapter('out') : null)

        if (this.filterCount && this.getFilter) {
            const filter = this.getFilter(this._ctx) ?? []
            this.filterSlots.forEach((slot, i) => {
                slot.setItem(filter[i] ? graphicForId(filter[i]) : BLOCKS.air, 0)
            })
        }

        if (this.recipeCount && this.getRecipes) {
            this._recipes = this.getRecipes(this._ctx) ?? []
            const selectedKey = this.getRecipeKey?.(this._ctx)
            this.recipeSlots.forEach((slot, i) => {
                const recipe = this._recipes[i]
                slot.visibility = recipe ? VISIBILITY.VISIBLE : VISIBILITY.GONE
                if (!recipe)
                    return
                slot.setItem(recipe.resultType ?? graphicForId(recipe.resultId), recipe.amount ?? 1)
                slot.setSelected(selectedKey != null &&
                    (selectedKey === recipe.key || selectedKey === recipe.resultId))
            })
        }

        const facing = this.getFacing?.(this._ctx)
        const showFacing = facing != null
        this.facingBox.visibility = showFacing ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.facingArrow.visibility = showFacing ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        if (showFacing)
            this.facingArrow.set_text(FACING_ARROW[facing] ?? '→')

        const fresh = this.message && performance.now() - this.messageAt < 2200
        if (!fresh) {
            const progress = this.getProgress?.(this._ctx)
            const parts = []
            if (typeof progress === 'number' && progress > 0)
                parts.push(`Progreso ${Math.round(progress * 100)}%`)
            this.status.set_text(parts.join(' · '))
        }
        this.invalidatePaint()
    }

    update(delta) {
        super.update(delta)
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        if (this.message && performance.now() - this.messageAt > 2200) {
            this.message = null
            this.refresh()
        }
    }

    resize() {
        const WU = 176
        const mainCols = Math.min(9, Math.max(1, this.mainCount))
        const mainRows = Math.max(1, Math.ceil(this.mainCount / mainCols))
        const outRows = this.outCount ? Math.ceil(this.outCount / 9) : 0
        const filterRows = this.filterCount ? Math.ceil(this.filterCount / 9) : 0
        const recipeRows = this.recipeCount ? Math.ceil(this.recipeCount / 9) : 0
        let y = 20
        const mainY = y; y += mainRows * 18 + 4
        const outY = outRows ? y + 12 : 0; if (outRows) y += 12 + outRows * 18 + 4
        const filterY = filterRows ? y + 12 : 0; if (filterRows) y += 12 + filterRows * 18 + 4
        const recipeY = recipeRows ? y + 12 : 0; if (recipeRows) y += 12 + recipeRows * 18 + 4
        const bagY = y + 4
        const HU = bagY + 4 * 18 + 8 + 16

        let k = Math.min((canvas.width - 16) / WU, (canvas.height - 24) / HU)
        k = Math.max(0.35, Math.min(2, Number.isFinite(k) ? k : 1))
        const W = WU * k, H = HU * k
        const X = Math.max(4, (canvas.width - W) / 2)
        const Y = Math.max(4, (canvas.height - H) / 2)

        setRect(this, 0, 0, canvas.width, canvas.height)
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.panel, X, Y, W, H)
        setRect(this.title, X + 8 * k, Y + 3 * k, 130 * k, 14 * k)
        setRect(this.closeButton, X + W - 22 * k, Y + 3 * k, 18 * k, 18 * k)
        setRect(this.status, X + 8 * k, Y + H - 15 * k, W - 16 * k, 13 * k)

        const showFacing = this.getFacing != null
        this.facingBox.visibility = showFacing ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.facingArrow.visibility = showFacing ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        setRect(this.facingBox, X + W - 42 * k, Y + 3 * k, 18 * k, 18 * k)
        setRect(this.facingArrow, X + W - 42 * k, Y + 2 * k, 18 * k, 18 * k)

        const layoutRow = (slots, startY, cols) => {
            slots.forEach((slot, i) => {
                const row = Math.floor(i / cols), col = i % cols
                slot.layout(X + (8 + col * 18) * k, Y + (startY + row * 18) * k, 17 * k, 11)
            })
        }
        layoutRow(this.mainSlots, mainY, mainCols)
        if (outRows) layoutRow(this.outSlots, outY, 9)
        if (filterRows) layoutRow(this.filterSlots, filterY, 9)
        if (recipeRows) layoutRow(this.recipeSlots, recipeY, 9)
        this.grid.layoutGrid(X + 8 * k, Y + bagY * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)

        // Sin set_text dentro de resize(): TextView.resize_up re-entra en
        // resize() y recursaría. Los textos de etiqueta son fijos por panel.
        const labelAt = (key, text, uy) => {
            this.labels[key].visibility = text ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            if (text)
                setRect(this.labels[key], X + 8 * k, Y + uy * k, 170 * k, 11 * k)
        }
        labelAt('main', '', 0)
        labelAt('out', outRows ? 'Salida' : '', outY - 12)
        labelAt('filter', filterRows ? 'Filtro (clic bolsa: fija · clic ranura: quita)' : '', filterY - 12)
        labelAt('recipe', recipeRows ? 'Receta' : '', recipeY - 12)

        let bi = 0
        const backingAt = (ux, uy) => {
            if (bi < this.backings.length)
                setRect(this.backings[bi++], X + ux * k, Y + uy * k, 18 * k, 18 * k)
        }
        const backingRow = (count, startY, cols) => {
            for (let i = 0; i < count; i++) {
                const row = Math.floor(i / cols), col = i % cols
                backingAt(8 + col * 18, startY + row * 18)
            }
        }
        backingRow(this.mainCount, mainY, mainCols)
        if (outRows) backingRow(this.outCount, outY, 9)
        if (filterRows) backingRow(this.filterCount, filterY, 9)
        if (recipeRows) backingRow(this.recipeCount, recipeY, 9)
        for (let r = 0; r < 3; r++)
            for (let c = 0; c < 9; c++)
                backingAt(8 + c * 18, bagY + r * 18)
        for (let c = 0; c < 9; c++)
            backingAt(8 + c * 18, bagY + 3 * 18)
        while (bi < this.backings.length)
            setRect(this.backings[bi++], X, Y, 1, 1)
        this.invalidatePaint()
        return this
    }
}

export default AutoPanelView
