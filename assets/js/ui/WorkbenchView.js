"use strict"

/**
 * Mesa de trabajo vanilla: rejilla propia 3×3 + resultado derivado de
 * `process_recipe` + la bolsa con `InventoryGrid`. La persistencia del
 * resto no devuelto es del shell (`shell/workbench.js`, stash por mundo y
 * coordenada); esta vista solo maneja celdas en memoria.
 *
 * Clic en la bolsa mete 1 unidad en la primera celda libre; clic en una
 * celda devuelve 1 unidad a la bolsa (clic derecho: todo el stack de la
 * celda). Clic en el resultado fabrica SOLO si cabe entero en la bolsa:
 * consume 1 por celda no vacía al entregar y no copia el resultado.
 * Al cerrar se devuelve todo lo de la rejilla; si algo no cabe, el panel
 * permanece abierto con aviso (nada se pierde en silencio).
 * La X es el CloseButton unico (ui/CloseButton.js).
 */
import { canvas } from "../canvas.js"
import { BLOCKS, dry } from "../graphics/game_assets.js"
import ImageView from "./ImageView.js"
import { idOf } from "../game/blocks.js"
import { process_recipe } from "../game/crafting.js"
import { keys } from "../inputs.js"
import { RecipeBook } from "../shell/recipebook.js"
import Button from "./Button.js"
import CloseButton from "./CloseButton.js"
import RecipeBookView from "./RecipeBookView.js"
import InventoryGrid from "./InventoryGrid.js"
import ItemSlot from "./ItemSlot.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { GuiTitle, guiTitleProps, guiTitleRect, placeGuiClose } from "./GuiChrome.js"
import { guiMetrics } from "./measures/gui.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY, ALIGN } from "./View.js"

const nameOf = type => type?.name ?? type?.id ?? "item"

export class WorkbenchView extends RelativeLayout {
    constructor({ inventory, player = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = "workbench"
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        /** @type {Array<{type:any, amount:number}|null>} 9 celdas en memoria; el stash persistente vive en shell/workbench.js */
        this.cells = new Array(9).fill(null)
        this.message = null
        this.messageAt = 0
        this._result = { type: BLOCKS.air, amount: 0 }

        this.dim = new View({ bgcolor: "#00000066", on_click: () => this.requestClose() })
        // Fondo pergamino (cons2 C): textura GUI generada con las ranuras ya
        // horneadas en las coordenadas de resize(); solo visual, la geometría
        // de handlers no cambia. dry() resuelve relativo al documento.
        this.background = new ImageView({ src: dry("workbench-gui") })
        this.background.clip_to_bounds = true
        this.title = new GuiTitle({ text: "Mesa de trabajo", textProperties: guiTitleProps(2) })
        this.status = new TextView({
            text: "",
            // El aviso va DEBAJO del panel, sobre el terreno: crema claro
            // (como el horno) se lee; el marrón oscuro no.
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: "#e8d5a8" }),
        })
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({
            onclick: () => this.requestClose(),
        })
        this.arrow = new TextView({
            text: "→",
            textProperties: new TextView.TextViewProperties({ font_size: 28, color: "#6b4a2c" }),
        })

        this.slots = []
        for (let i = 0; i < 9; i++) {
            const slot = new ItemSlot({ on_click: () => this.returnCell(i) })
            slot.slotName = `workbench-${i}`
            this.slots.push(slot)
        }
        this.resultSlot = new ItemSlot({ on_click: () => this.craft() })
        this.resultSlot.slotName = "result"
        this.grid = new InventoryGrid({
            inventory, rows: 3, hotbar: true,
            onSlotClick: (row, col) => this.insertFromBag(row, col),
        })

        // Fondos de ranura: ahora solo el borde (sin relleno) para que se vea
        // la ranura pergamino horneada en la textura de fondo; el hueco vacío
        // de ItemSlot (bgcolor null) ya no necesita un panel gris encima.
        this.backings = []
        for (let i = 0; i < 9 + 1 + 36; i++) {
            const v = new View({ border: { width: 1, color: "#7a5f3d" } })
            this.backings.push(v)
        }

        for (const view of [this.dim, this.background, ...this.backings, this.title,
            this.arrow, this.status, this.closeButton, ...this.slots, this.resultSlot, this.grid])
            this.addView(view)

        // Etapa V.6: libro 3×3 alimentado por la MISMA rejilla que el matcher.
        this.bookButton = new Button({
            text: 'Recetas', bgcolor: '#7a4f28',
            align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
            border: { color: '#f5e6c8', width: 1 },
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#f5e6c8' }),
            onclick: () => this.toggleRecipeBook(),
        })
        this.recipeBook = new RecipeBook({
            inventory, size: 3, gridSlots: () => this.cells, label: 'Mesa 3×3',
        })
        this.recipeBookView = new RecipeBookView({
            book: this.recipeBook,
            onClose: () => this.closeRecipeBook(),
        })
        this.recipeBookView.onAutofill = () => this.refresh()
        this.addView(this.bookButton)
        this.addView(this.recipeBookView)
    }

    closeRecipeBook() {
        const result = this.recipeBook.close()
        if (!result.ok) {
            this.recipeBookView.say(result.reason ?? 'No caben los materiales.')
            return false
        }
        this.recipeBookView.hide()
        this.invalidatePaint()
        return true
    }

    toggleRecipeBook() {
        if (this.recipeBookView.isOpen)
            return this.closeRecipeBook()
        this.recipeBookView.layout(this.guiRect ?? { X: 0, Y: 0, W: 0, H: 0 })
        this.recipeBookView.open()
        this.invalidatePaint()
        return true
    }

    /** Con el libro abierto, los clics van a él; fuera, lo cierran sin cerrar la mesa. */
    click(click) {
        if (!this.recipeBookView?.isOpen)
            return super.click(click)
        if (this.recipeBookView.click(click))
            return true
        this.closeRecipeBook()
        return true
    }

    open() {
        this.message = null
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    /** Cierre seguro: cierra el libro y devuelve la rejilla a la bolsa. */
    requestClose() {
        if (this.recipeBookView?.isOpen && !this.closeRecipeBook())
            return false
        if (!this.tryReturnAll()) {
            this.say("Bolsa llena: vacía la rejilla antes de cerrar.")
            return false
        }
        this.hide()
        return true
    }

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

    /** Tabla 3×3 de entradas planas para el matcher de recetas. */
    recipeTable() {
        const table = []
        for (let y = 0; y < 3; y++) {
            const row = []
            for (let x = 0; x < 3; x++) {
                const cell = this.cells[y * 3 + x]
                row.push(cell && cell.amount > 0
                    ? { type: cell.type, amount: cell.amount, durability: cell.durability }
                    : { type: BLOCKS.air, amount: 0 })
            }
            table.push(row)
        }
        return table
    }

    refreshResult() {
        this._result = process_recipe(this.recipeTable())
        return this._result
    }

    refresh() {
        this.slots.forEach((slot, i) => {
            const cell = this.cells[i]
            slot.setItem(cell && cell.amount > 0 ? cell.type : BLOCKS.air, cell?.amount ?? 0)
        })
        const result = this.refreshResult()
        this.resultSlot.setItem(result.amount > 0 ? result.type : BLOCKS.air,
            result.amount ?? 0)
        const fresh = this.message && performance.now() - this.messageAt < 2200
        if (!fresh)
            this.status.set_text(result.amount > 0
                ? `${nameOf(result.type)} ×${result.amount}: clic para fabricar`
                : "Coloca los materiales en la rejilla.")
        this.invalidatePaint()
    }

    /** Bolsa → rejilla: 1 unidad a la primera celda vacía (o mismo tipo).
     *  Además deja esa entrada como seleccionada: clic en una celda vacía
     *  mete 1 unidad de la selección en ESA celda (patrones con huecos). */
    insertFromBag(row, col) {
        const inv = this.inventory
        if (!inv)
            return 0
        const entry = inv.entryAt?.(row, col)
        if (!entry || entry.type == BLOCKS.air || idOf(entry.type) === 'air' || entry.amount <= 0)
            return 0
        inv.selected = { x: col, y: row }
        inv.bump?.()
        let target = this.cells.findIndex(cell => !cell || cell.amount <= 0)
        if (target < 0) {
            this.say("La rejilla está llena.")
            return 0
        }
        const cell = this.cells[target]
        if (cell) {
            cell.amount++
            if (entry.durability != null)
                cell.durability = entry.durability
        }
        else
            this.cells[target] = entry.durability != null
                ? { type: entry.type, amount: 1, durability: entry.durability }
                : { type: entry.type, amount: 1 }
        entry.amount--
        if (entry.amount <= 0) {
            entry.amount = 0
            entry.type = BLOCKS.air
            entry.durability = undefined
        }
        inv.bump?.()
        this.refresh()
        return 1
    }

    /** Celda → bolsa: 1 unidad (todo el stack con clic derecho).
     *  Celda vacía: mete 1 unidad de la entrada seleccionada de la bolsa. */
    returnCell(index) {
        const inv = this.inventory
        const cell = this.cells[index]
        if ((!cell || cell.amount <= 0) && inv) {
            const sel = inv.selected
            const entry = sel && sel.x != null ? inv.entryAt?.(sel.y, sel.x) : null
            if (entry && entry.amount > 0 && idOf(entry.type) !== 'air') {
                this.cells[index] = entry.durability != null
                    ? { type: entry.type, amount: 1, durability: entry.durability }
                    : { type: entry.type, amount: 1 }
                entry.amount--
                if (entry.amount <= 0) {
                    entry.amount = 0
                    entry.type = BLOCKS.air
                    entry.durability = undefined
                }
                inv.bump?.()
                this.refresh()
                return 1
            }
            return 0
        }
        if (!cell || cell.amount <= 0 || !inv)
            return 0
        const wanted = keys.mouseRight ? cell.amount : 1
        const added = inv.add_item?.(cell.type, wanted, { durability: cell.durability }) ?? 0
        if (!added) {
            this.say("Inventario lleno: no cabe.")
            return 0
        }
        cell.amount -= added
        if (cell.amount <= 0)
            this.cells[index] = null
        this.refresh()
        return added
    }

    /** Fabrica el resultado derivado: consume solo al entregar completo. */
    craft() {
        const inv = this.inventory
        if (!inv)
            return 0
        const result = this.refreshResult()
        if (!result.type || result.amount <= 0 || idOf(result.type) === 'air') {
            this.say("Esa combinación no da resultado.")
            return 0
        }
        if (!inv.canFit?.(result.type, result.amount, { durability: result.durability })) {
            this.say("Inventario lleno: no cabe el resultado.")
            return 0
        }
        for (let i = 0; i < 9; i++) {
            const cell = this.cells[i]
            if (!cell || cell.amount <= 0)
                continue
            cell.amount--
            if (cell.amount <= 0)
                this.cells[i] = null
        }
        const added = inv.add_item?.(result.type, result.amount, { durability: result.durability }) ?? 0
        this.refresh()
        if (added)
            this.recipeBook?.markCrafted(this.recipeBook.selectedKey)
        this.say(added ? `Fabricaste ${added} ${nameOf(result.type)}.` : "No cupo el resultado.")
        return added
    }

    /** Devuelve toda la rejilla a la bolsa; false si algo no cupo. */
    tryReturnAll() {
        const inv = this.inventory
        if (!inv)
            return false
        let allBack = true
        for (let i = 0; i < 9; i++) {
            const cell = this.cells[i]
            if (!cell || cell.amount <= 0) {
                this.cells[i] = null
                continue
            }
            const added = inv.add_item?.(cell.type, cell.amount, { durability: cell.durability }) ?? 0
            cell.amount -= added
            if (cell.amount > 0)
                allBack = false
            else
                this.cells[i] = null
        }
        if (allBack)
            inv.bump?.()
        this.refresh()
        return allBack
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
        setRect(this, 0, 0, canvas.width, canvas.height)
        const m = guiMetrics(176, 176)
        const k = m.k
        const W = m.W
        const H = m.H
        const X = m.X
        const Y = m.Y
        this._k = k
        this.guiRect = { X, Y, W, H }
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.background, X, Y, W, H)
        const t = guiTitleRect(m)
        setRect(this.title, t.x, t.y, t.w, t.h)
        this.title.textProperties = guiTitleProps(k)
        this.title.textProperties.refresh(String(this.title.text ?? ''))
        placeGuiClose(this.closeButton, m)
        if (this.bookButton) {
            // Justo debajo del resultado (antes se dibujaba encima del panel
            // con el texto desbordado: parecía una etiqueta suelta).
            setRect(this.bookButton, X + 100 * k, Y + 60 * k, 52 * k, 15 * k)
            this.bookButton.textProperties.font_size = Math.max(10, Math.round(9 * k))
            this.bookButton.textProperties.refresh(String(this.bookButton.text ?? ''))
        }
        this.recipeBookView?.layout(this.guiRect)
        setRect(this.arrow, X + 76 * k, Y + 34 * k, 22 * k, 20 * k)
        setRect(this.status, X + 4 * k, Y + H + 6, W - 8 * k, 16)
        this.slots.forEach((slot, i) => {
            const row = Math.floor(i / 3), col = i % 3
            slot.layout(X + (16 + col * 18) * k, Y + (22 + row * 18) * k, 18 * k, 11)
        })
        this.resultSlot.layout(X + 104 * k, Y + 40 * k, 18 * k, 11)
        this.grid.layoutGrid(X + 8 * k, Y + 92 * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)
        let bi = 0
        const backingAt = (ux, uy) => setRect(this.backings[bi++], X + ux * k, Y + uy * k, 18 * k, 18 * k)
        for (let i = 0; i < 9; i++)
            backingAt(16 + (i % 3) * 18, 22 + Math.floor(i / 3) * 18)
        backingAt(104, 40)
        for (let r = 0; r < 3; r++)
            for (let c = 0; c < 9; c++)
                backingAt(8 + c * 18, 92 + r * 18)
        for (let c = 0; c < 9; c++)
            backingAt(8 + c * 18, 150)
        return this
    }

    dispose() {
        try { this.recipeBookView?.search?.dispose?.() } catch {}
        try { this.recipeBook?.dispose?.() } catch {}
        super.dispose()
    }
}

export default WorkbenchView
