"use strict"

/**
 * Libro de recetas (Etapa V.6), frente E.
 *
 * Dueño del ESTADO del libro (búsqueda, categoría, filtro, selección y
 * descubiertas) y de la operación de autorrelleno. El catálogo NO se duplica:
 * `recipesForGridSize()` lee el registro real (core + mods) y la validación
 * final usa `matchRecipe`, el mismo matcher de la mesa y la fábrica.
 *
 * Autorrelleno transaccional: `planAutofill` es PURA —trabaja sobre copias— y
 * devuelve los estados finales de bolsa y rejilla. `applyPlan` escribe ese
 * resultado en las entradas reales y, si algo lanza, restaura el snapshot
 * completo. No hay estados intermedios observables: las vistas enlazan las
 * entradas a `inventory.revision` y se repintan después de aplicar.
 *
 * Regla de rejilla ocupada (definida y documentada): antes de rellenar se
 * DEVUELVE todo lo que hubiera en la rejilla a la bolsa; si esa devolución no
 * cabe, la operación se rechaza SIN tocar nada. Así se puede sustituir una
 * receta por otra sin perder materiales, incluso con la bolsa llena.
 */

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { FOODS, idOf, isToolId, maxDurabilityFor, stackLimitFor } from "../game/blocks.js"
import { matchRecipe, recipesForGridSize } from "../game/crafting.js"
import { getRegistries, onChange } from "../mods/api.js"
import { blockForId } from "./edits.js"
import { labelFor } from "../game/hints.js"

const AIR = BLOCKS.air
const clampDur = value => {
    const n = Math.floor(Number(value) || 0)
    return n <= 0 ? 0 : n >= 100000 ? 100000 : n
}
const isAir = slot => !slot || (slot.amount ?? 0) <= 0 ||
    slot.type === AIR || idOf(slot.type) === 'air'
const idOfSlot = slot => isAir(slot) ? null : (idOf(slot.type) ?? slot.type?.name ?? null)
const durOfSlot = slot => {
    if (!slot || !isToolId(slot.type) || isAir(slot))
        return undefined
    return slot.durability == null
        ? maxDurabilityFor(idOfSlot(slot))
        : clampDur(slot.durability)
}

/** Copia plana y aislada de un conjunto de entradas (tipo por referencia). */
export function snapshotSlots(slots) {
    return (slots ?? []).map(slot => isAir(slot)
        ? { type: AIR, amount: 0, durability: undefined }
        : { type: slot.type, amount: slot.amount, durability: durOfSlot(slot) })
}

/** Escribe un estado planeado en una entrada real (setters de InventoryEntry). */
export function writeSlot(real, state) {
    if (!real)
        return
    if (real.type !== state.type)
        real.type = state.type
    if (real.amount !== state.amount)
        real.amount = state.amount
    const want = state.type === AIR || !isToolId(state.type) ? undefined : state.durability
    if (real.durability !== want)
        real.durability = want
}

function applyPlan(realSlots, states) {
    for (let i = 0; i < realSlots.length; i++) {
        // La mesa usa celdas `null` hasta que se mete algo: materializar la
        // celda antes de escribir (el snapshot ya las normalizó a aire).
        if (!realSlots[i])
            realSlots[i] = { type: AIR, amount: 0, durability: undefined }
        writeSlot(realSlots[i], states[i])
    }
}

/** Resuelve un id del registro a un gráfico real de `ui/` (iconos auténticos). */
export function graphicForId(id) {
    if (!id || id === 'air')
        return AIR
    return BLOCKS[id] ?? ITEMS[id] ?? blockForId(id) ?? AIR
}

export function nameForId(id) {
    if (!id || id === 'air')
        return 'Aire'
    // Nombre humano cuando existe (game/hints.js concentra los `DISPLAY` de
    // V.6); antes la lista mostraba ids crudos («wood», «trabajo», «stick»).
    const def = graphicForId(id)
    const raw = def?.name ?? def?.id ?? String(id)
    const human = labelFor(raw)
    return human || raw
}

const CATEGORY_LABELS = {
    all: 'Todas',
    construccion: 'Construcción',
    herramientas: 'Herramientas',
    materiales: 'Materiales',
    comida: 'Comida',
    ingenieria: 'Ingeniería',
    mods: 'Mods',
}

export const categoryLabel = key => CATEGORY_LABELS[key] ??
    String(key ?? '').replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase())

/**
 * Categoría derivada de los datos REALES de cada resultado: metadato explícito
 * `category` si el registro lo trae; si no, herramienta / comida / máquina /
 * bloque / item del registro. Ninguna lista de ids escrita a mano.
 */
export function categoryOf(recipe) {
    const id = recipe?.result?.id ?? idOf(recipe?.result?.type)
    const reg = getRegistries()
    const block = reg?.blocks?.[id]
    const item = reg?.items?.[id]
    const meta = item ?? block
    if (typeof meta?.category === 'string' && meta.category)
        return meta.category
    if (item?.tool || isToolId(id))
        return 'herramientas'
    if (reg?.foods?.[id] || FOODS[id])
        return 'comida'
    if (reg?.machines?.[id] || reg?.signalComponents?.[id] || meta?.machine || meta?.signal)
        return 'ingenieria'
    if (recipe?.mod && recipe.mod !== 'core')
        return 'mods'
    if (block || BLOCKS[id])
        return 'construccion'
    return 'materiales'
}

/** Tabla 3×3 que espera `matchRecipe`, construida desde la rejilla del libro. */
function gridToTable(grid, cols, rows) {
    const table = []
    for (let y = 0; y < 3; y++) {
        const row = []
        for (let x = 0; x < 3; x++) {
            const cell = x < cols && y < rows ? grid[y * cols + x] : null
            row.push(isAir(cell)
                ? { type: AIR, amount: 0 }
                : { type: cell.type, amount: cell.amount, durability: cell.durability })
        }
        table.push(row)
    }
    return table
}

/** Saca una unidad de `bag` con el id pedido; conserva su durabilidad. */
function takeUnit(bag, id) {
    let best = -1
    for (let i = 0; i < bag.length; i++) {
        const slot = bag[i]
        if (isAir(slot) || idOf(slot.type) !== id)
            continue
        // Tomar primero de pilas incompletas deja los stacks llenos intactos.
        if (best < 0 || (slot.amount > 1 && bag[best].amount === 1))
            best = i
    }
    if (best < 0)
        return null
    const slot = bag[best]
    const unit = { id, type: slot.type, durability: durOfSlot(slot) }
    slot.amount--
    if (slot.amount <= 0) {
        slot.type = AIR
        slot.amount = 0
        slot.durability = undefined
    }
    return unit
}

/** Mete una unidad en `bag` (mismo tipo + durabilidad en herramientas). */
function addUnit(bag, unit) {
    const limit = stackLimitFor(unit.id)
    let empty = -1
    for (let i = 0; i < bag.length; i++) {
        const slot = bag[i]
        if (isAir(slot)) {
            if (empty < 0)
                empty = i
        } else if (idOf(slot.type) === unit.id && limit > 1 &&
            durOfSlot(slot) === unit.durability && slot.amount < limit) {
            slot.amount++
            return true
        }
    }
    if (empty < 0)
        return false
    const slot = bag[empty]
    slot.type = unit.type
    slot.amount = 1
    slot.durability = isToolId(unit.id) ? unit.durability : undefined
    return true
}

const fail = reason => ({ ok: false, reason })

/**
 * PLANIFICADORA PURA. No toca las entradas reales: recibe copias y devuelve
 * los estados finales de bolsa y rejilla (o un rechazo con motivo).
 */
export function planAutofill(bagCopy, gridCopy, recipe, { cols = 3, rows = 3 } = {}) {
    const pattern = recipe?.pattern
    if (!recipe || !pattern)
        return fail('Sin receta seleccionada.')
    if (pattern.rows > rows || pattern.cols > cols)
        return fail('La receta no cabe en esta rejilla.')

    // 1) Devolución de todo lo ocupado (incluida otra receta); si no cabe,
    //    rechazo limpio antes de tocar nada.
    for (let i = 0; i < gridCopy.length; i++) {
        const cell = gridCopy[i]
        while (!isAir(cell)) {
            const unit = { id: idOfSlot(cell), type: cell.type, durability: durOfSlot(cell) }
            if (!addUnit(bagCopy, unit))
                return fail('Bolsa llena: no caben los materiales de la rejilla.')
            cell.amount--
            if (cell.amount <= 0) {
                cell.type = AIR
                cell.amount = 0
                cell.durability = undefined
            }
        }
    }

    // 2) Toma de materiales reales de la bolsa y colocación en el patrón.
    for (let y = 0; y < pattern.rows; y++) {
        for (let x = 0; x < pattern.cols; x++) {
            const need = pattern.cells[y]?.[x]
            if (!need)
                continue
            const unit = takeUnit(bagCopy, need)
            if (!unit)
                return fail(`Falta ${nameForId(need)}.`)
            const cell = gridCopy[y * cols + x]
            if (!cell || !isAir(cell))
                return fail('La rejilla no está libre.')
            cell.type = unit.type
            cell.amount = 1
            cell.durability = unit.durability
        }
    }

    // 3) El MISMO matcher valida que lo planeado produce esa receta.
    const table = gridToTable(gridCopy, cols, rows)
    const match = matchRecipe(table)
    if (!match || match.key !== recipe.key)
        return fail('Ese patrón no corresponde a la receta elegida.')

    return { ok: true, bag: bagCopy, grid: gridCopy, key: recipe.key }
}

/** Plan de devolución de toda la rejilla a la bolsa (cancelar/cerrar). */
export function planReturn(bagCopy, gridCopy) {
    for (let i = 0; i < gridCopy.length; i++) {
        const cell = gridCopy[i]
        while (!isAir(cell)) {
            const unit = { id: idOfSlot(cell), type: cell.type, durability: durOfSlot(cell) }
            if (!addUnit(bagCopy, unit))
                return fail('Bolsa llena: no caben los materiales de la rejilla.')
            cell.amount--
            if (cell.amount <= 0) {
                cell.type = AIR
                cell.amount = 0
                cell.durability = undefined
            }
        }
    }
    return { ok: true, bag: bagCopy, grid: gridCopy }
}

export class RecipeBook {
    /**
     * @param {{inventory:object, size?:number, gridSlots?:Function,
     *   label?:string}} options
     */
    constructor({ inventory, size = 3, gridSlots = () => [], label = '' } = {}) {
        this.inventory = inventory
        this.size = size
        this.cols = size
        this.rows = size
        this.gridSlots = gridSlots
        this.label = label
        this.query = ''
        this.category = 'all'
        this.craftableOnly = false
        this.selectedKey = null
        this.discovered = new Set()
        this.revision = 0
        this.placed = false
        this.lastResult = null
        this.onStateChange = null
        // Los mods cambian el catálogo en caliente: invalidar y avisar a la vista.
        this._unsub = onChange(() => {
            this.revision++
            this.onStateChange?.()
        })
    }

    dispose() {
        try { this._unsub?.() } catch {}
        this._unsub = null
    }

    emit() {
        this.revision++
        this.onStateChange?.()
    }

    bagSlots() {
        const slots = []
        for (const row of this.inventory?.data ?? [])
            for (const entry of row)
                slots.push(entry)
        return slots
    }

    countOf(id) {
        let total = 0
        for (const slot of this.bagSlots())
            if (!isAir(slot) && idOf(slot.type) === id)
                total += slot.amount
        return total
    }

    all() {
        return recipesForGridSize(this.size).map(recipe => {
            const missing = Object.entries(recipe.ingredients).map(([id, need]) => {
                const have = this.countOf(id)
                return {
                    id, need, have, missing: Math.max(0, need - have),
                    graphic: graphicForId(id), name: nameForId(id),
                }
            }).filter(entry => entry.missing > 0)
            return {
                ...recipe,
                graphic: graphicForId(recipe.result?.id ?? idOf(recipe.result?.type)),
                name: nameForId(recipe.result?.id ?? idOf(recipe.result?.type)),
                category: categoryOf(recipe),
                missing,
                craftable: missing.length === 0,
                discovered: this.discovered.has(recipe.key),
            }
        })
    }

    /** Catálogo filtrado + categorías PRESENTES, derivadas de las recetas. */
    recipes() {
        const all = this.all()
        const q = String(this.query ?? '').trim().toLowerCase()
        const matches = entry => {
            if (this.category !== 'all' && entry.category !== this.category)
                return false
            if (this.craftableOnly && !entry.craftable)
                return false
            if (!q)
                return true
            if (`${entry.name} ${entry.result?.id ?? ''} ${entry.key}`.toLowerCase().includes(q))
                return true
            return Object.keys(entry.ingredients).some(id =>
                id.toLowerCase().includes(q) || nameForId(id).toLowerCase().includes(q))
        }
        const recipes = all.filter(matches)
        // Fabricables primero, después por nombre: sirve para APRENDER.
        recipes.sort((a, b) =>
            (a.craftable === b.craftable ? 0 : a.craftable ? -1 : 1) ||
            a.name.localeCompare(b.name, 'es'))
        const categories = ['all', ...new Set(all.map(entry => entry.category))].sort((a, b) => {
            if (a === 'all') return -1
            if (b === 'all') return 1
            return categoryLabel(a).localeCompare(categoryLabel(b), 'es')
        })
        return { recipes, categories, total: all.length }
    }

    setQuery(value) {
        this.query = String(value ?? '')
        this.emit()
        return this.query
    }

    setCategory(value) {
        this.category = value || 'all'
        this.emit()
        return this.category
    }

    setCraftableOnly(value) {
        this.craftableOnly = !!value
        this.emit()
        return this.craftableOnly
    }

    select(key) {
        const found = this.all().find(entry => entry.key === key) ?? null
        this.selectedKey = found?.key ?? null
        this.emit()
        return found
    }

    selected() {
        return this.all().find(entry => entry.key === this.selectedKey) ?? null
    }

    move(delta) {
        const list = this.recipes().recipes
        if (!list.length)
            return null
        const at = list.findIndex(entry => entry.key === this.selectedKey)
        const next = at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + delta))
        return this.select(list[next].key)
    }

    /** Autorrelleno transaccional con materiales reales. */
    autofill() {
        const recipe = this.selected()
        if (!recipe)
            return this.lastResult = fail('Selecciona una receta del libro.')
        const bag = this.bagSlots()
        const grid = this.gridSlots()
        const bagSnap = snapshotSlots(bag)
        const gridSnap = snapshotSlots(grid)
        const plan = planAutofill(snapshotSlots(bag), snapshotSlots(grid), recipe,
            { cols: this.cols, rows: this.rows })
        if (!plan.ok)
            return this.lastResult = plan
        try {
            applyPlan(bag, plan.bag)
            applyPlan(grid, plan.grid)
        } catch (error) {
            try {
                applyPlan(bag, bagSnap)
                applyPlan(grid, gridSnap)
            } catch {}
            return this.lastResult = fail(`Autorrelleno revertido: ${error?.message ?? error}`)
        }
        this.placed = true
        this.discovered.add(recipe.key)
        return this.lastResult = {
            ok: true, key: recipe.key,
            message: `${recipe.name} ×${recipe.result?.amount ?? 1} preparado en la rejilla.`,
        }
    }

    /** Devuelve TODO lo de la rejilla; nada se pierde si no cabe (rechazo). */
    returnAll() {
        const bag = this.bagSlots()
        const grid = this.gridSlots()
        if (!grid.some(slot => !isAir(slot))) {
            this.placed = false
            return this.lastResult = { ok: true, message: 'Rejilla vacía.' }
        }
        const bagSnap = snapshotSlots(bag)
        const gridSnap = snapshotSlots(grid)
        const plan = planReturn(snapshotSlots(bag), snapshotSlots(grid))
        if (!plan.ok)
            return this.lastResult = plan
        try {
            applyPlan(bag, plan.bag)
            applyPlan(grid, plan.grid)
        } catch (error) {
            try {
                applyPlan(bag, bagSnap)
                applyPlan(grid, gridSnap)
            } catch {}
            return this.lastResult = fail(`Devolución revertida: ${error?.message ?? error}`)
        }
        this.placed = false
        return this.lastResult = { ok: true, message: 'Materiales devueltos a la bolsa.' }
    }

    /** Cierre/cancelación del libro: solo devuelve lo que él puso. */
    close() {
        if (!this.placed)
            return { ok: true }
        return this.returnAll()
    }

    /** La receta fabricada pasa a "descubierta" (marca informativa). */
    markCrafted(key) {
        if (key)
            this.discovered.add(key)
        this.emit()
    }
}

export default RecipeBook
