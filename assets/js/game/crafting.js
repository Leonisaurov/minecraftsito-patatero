"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"
import { idOf, isToolId, maxDurabilityFor } from "./blocks.js"

const RECIPES = []

function registe_recipe(table, result) {
    // if (table instanceof Object) {
        RECIPES.push([table, result])
    // }
}

registe_recipe(BLOCKS.tronco, {
    type: BLOCKS.wood,
    amount: 4,
})

registe_recipe([
    [BLOCKS.wood],
    [BLOCKS.wood]
], {
    type: ITEMS.stick,
    amount: 4,
})

// Mesa de trabajo en la rejilla personal 2×2 (el anclaje por primera celda
// permite colocarla en cualquier esquina).
registe_recipe([
    [BLOCKS.wood, BLOCKS.wood],
    [BLOCKS.wood, BLOCKS.wood],
], {
    type: BLOCKS.trabajo,
    amount: 1,
})

// Recetas 3×3 (mesa): `null` = celda obligatoriamente vacía. Los patrones
// recortados (pala, hacha) se anclan en la primera celda ocupada.
const stick = ITEMS.stick
registe_recipe([
    [BLOCKS.wood, BLOCKS.wood, BLOCKS.wood],
    [BLOCKS.wood, null, BLOCKS.wood],
    [BLOCKS.wood, BLOCKS.wood, BLOCKS.wood],
], { type: BLOCKS.cofre, amount: 1 })

registe_recipe([
    [BLOCKS.cobblestone, BLOCKS.cobblestone, BLOCKS.cobblestone],
    [BLOCKS.cobblestone, null, BLOCKS.cobblestone],
    [BLOCKS.cobblestone, BLOCKS.cobblestone, BLOCKS.cobblestone],
], { type: BLOCKS.horno, amount: 1 })

registe_recipe([
    [BLOCKS.wood, BLOCKS.wood, BLOCKS.wood],
    [null, stick, null],
    [null, stick, null],
], { type: ITEMS.pico, amount: 1 })

registe_recipe([
    [BLOCKS.cobblestone, BLOCKS.cobblestone, BLOCKS.cobblestone],
    [null, stick, null],
    [null, stick, null],
], { type: ITEMS['pico-piedra'], amount: 1 })

registe_recipe([
    [BLOCKS.wood],
    [stick],
    [stick],
], { type: ITEMS.pala, amount: 1 })

registe_recipe([
    [BLOCKS.wood, BLOCKS.wood],
    [BLOCKS.wood, stick],
    [null, stick],
], { type: ITEMS.hacha, amount: 1 })

// --- Etapa III-B: azada, hierro y espadas (mesa 3×3; `null` = vacía obligatoria) ---
// Azada: 2 wood en horizontal arriba + 2 stick en L hacia abajo.
registe_recipe([
    [BLOCKS.wood, BLOCKS.wood, null],
    [null, stick, null],
    [null, stick, null],
], { type: ITEMS.azada, amount: 1 })

registe_recipe([
    [ITEMS['lingote-hierro'], ITEMS['lingote-hierro'], ITEMS['lingote-hierro']],
    [null, stick, null],
    [null, stick, null],
], { type: ITEMS['pico-hierro'], amount: 1 })

registe_recipe([
    [BLOCKS.wood],
    [BLOCKS.wood],
    [stick],
], { type: ITEMS.espada, amount: 1 })

registe_recipe([
    [BLOCKS.cobblestone],
    [BLOCKS.cobblestone],
    [stick],
], { type: ITEMS['espada-piedra'], amount: 1 })

registe_recipe([
    [ITEMS['lingote-hierro']],
    [ITEMS['lingote-hierro']],
    [stick],
], { type: ITEMS['espada-hierro'], amount: 1 })

// Cubo: 3 lingotes en V (esquinas superiores + centro); reutilizable (leche).
registe_recipe([
    [ITEMS['lingote-hierro'], null, ITEMS['lingote-hierro']],
    [null, ITEMS['lingote-hierro'], null],
], { type: ITEMS.cubo, amount: 1 })

// --- Etapa IV-B: cobre y componentes de automatización ---
// Topes del contrato §12: ningún componente básico >2 lingotes de cobre ni
// >1 de hierro. Cable: 2 lingotes → 3 cables (conducto/clasificador/fábrica/
// segadora consumen cable, nunca metal en bruto por encima del tope).
registe_recipe([
    [ITEMS['lingote-cobre']],
    [ITEMS['lingote-cobre']],
], { type: BLOCKS.cable, amount: 3 })

registe_recipe([
    [BLOCKS.wood, ITEMS['lingote-hierro'], BLOCKS.wood],
], { type: BLOCKS.tolva, amount: 1 })

registe_recipe([
    [BLOCKS.cable, BLOCKS.cable],
], { type: BLOCKS.conducto, amount: 2 })

registe_recipe([
    [ITEMS['lingote-cobre']],
    [BLOCKS.cable],
], { type: BLOCKS.clasificador, amount: 1 })

registe_recipe([
    [BLOCKS.cobblestone, BLOCKS.cobblestone, BLOCKS.cobblestone],
    [BLOCKS.cobblestone, BLOCKS.cable, BLOCKS.cobblestone],
    [BLOCKS.cobblestone, BLOCKS.cobblestone, BLOCKS.cobblestone],
], { type: BLOCKS.fabrica, amount: 1 })

registe_recipe([
    [BLOCKS.wood, stick, BLOCKS.wood],
    [null, BLOCKS.cable, null],
], { type: BLOCKS.segadora, amount: 1 })

/** Resultado con durabilidad plena si es herramienta (Etapa III-B). */
const withDurability = (type, amount) => {
    const out = { type, amount }
    if (isToolId(type))
        out.durability = maxDurabilityFor(type)
    return out
}

const isEmptyNeed = need => need == null || (need?.id ?? need?.name) === 'air' || need === BLOCKS.air

/** Clave estable de una receta (esquema por ids + resultado) para la fábrica. */
export function recipeKeyOf(scheme, result) {
    const encNeed = need => isEmptyNeed(need) ? null : (idOf(need) ?? need?.name ?? null)
    const pattern = Array.isArray(scheme)
        ? scheme.map(row => Array.isArray(row) ? row.map(encNeed) : encNeed(row))
        : encNeed(scheme)
    return JSON.stringify({ pattern, result: idOf(result?.type ?? result) ?? null, amount: result?.amount ?? 1 })
}

/**
 * Matcher puro (Etapa IV-B): mismo algoritmo que `process_recipe` histórico
 * (la mesa y la bolsa 2×2 no cambian de comportamiento), pero devuelve
 * también la receta que casó, su clave y las celdas consumidas. Lo reutilizan
 * la mesa (vía process_recipe) y la fábrica de shell/machines.js.
 * @param {Array<Array<{type:any, amount:number}>>} table rejilla (hasta 3×3)
 * @returns {{result:{type:any,amount:number,durability?:number}, key:string,
 *   index:number, scheme:any, consumed:Array<{x:number,y:number}>}|null}
 */
export function matchRecipe(table, recipesOverride = null) {
    let items = 0
    // Coordenadas planas con -1 como "sin celda": Cord no acepta null y
    // evaluaría una referencia con tipo de medida null:null.
    let first_item = {x: -1, y: -1}
    let last_item = {x: -1, y: -1}

    for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
            const item = table[y]?.[x]
            if (item && item.type != BLOCKS.air) {
                if (first_item.x === -1) {
                    first_item.x = x
                    first_item.y = y
                }

                last_item.x = x
                last_item.y = y

                items++
            }
        }
    }

    if (items === 0)
        return null

    // Las recetas de mods viven en el registro central; sin esto `addRecipe`
    // parecía funcionar pero nunca afectaba al crafting real.
    const modRecipes = getRegistries()?.recipes ?? []
    const all = recipesOverride ?? [...RECIPES, ...modRecipes]
    for (let index = 0; index < all.length; index++) {
        const scheme = all[index]
        const recipe = scheme[0]
        const crafted_item = scheme[1]

        if (!Array.isArray(recipe)) {
            if (items == 1) {
                if (table[last_item.y][last_item.x].type == recipe) {
                    const result = withDurability(crafted_item.type, crafted_item.amount)
                    return {
                        result, index, scheme,
                        key: recipeKeyOf(recipe, result),
                        consumed: [{ x: last_item.x, y: last_item.y }],
                    }
                }
            }
            continue;
        }

        // Un objeto de más no es un comodín: la rejilla debe contener exactamente
        // las celdas ocupadas de la receta (`null`/aire = vacía obligatoria),
        // o el resultado consumiría ingredientes ajenos.
        const recipe_items = recipe.reduce((count, row) =>
            count + row.filter(need => !isEmptyNeed(need)).length, 0)
        if (items !== recipe_items)
            continue

        if (recipe.length + first_item.y > 3)
            continue

        const max_row = recipe.reduce((max, value) => {
            // Cada fila es un array: compararlo con un número daba NaN y
            // desactivaba en silencio las recetas más anchas que 1 columna.
            return Math.max(max, Array.isArray(value) ? value.length : 0)
        }, 0)

        if (max_row + first_item.x > 3)
            continue

        let crafted = true
        for (let i = 0; i < recipe.length; i++) {
            if (!crafted) break

            const row = recipe[i]
            // Se recorren también las celdas ausentes en filas cortas (ragged):
            // cuentan como vacías obligatorias dentro del bounding box.
            for (let j = 0; j < max_row; j++) {
                const need = j < row.length ? row[j] : null
                const item = table[first_item.y + i]?.[first_item.x + j]
                if (isEmptyNeed(need)) {
                    if (item && item.type != BLOCKS.air && (item.type?.id ?? item.type?.name) !== 'air') {
                        crafted = false
                        break
                    }
                    continue
                }
                // Un mod puede conservar una referencia antigua al bloque si
                // otro mod overridea su textura: comparar también por id.
                const needId = need?.id ?? need?.name
                const sameModBlock = needId != null &&
                    (item?.type?.id === needId || item?.type?.name === needId)
                if (item?.type != need && !sameModBlock) {
                    crafted = false
                    break
                }
            }
        }

        if (crafted) {
            const result = withDurability(
                BLOCKS[crafted_item.type?.name] ?? crafted_item.type,
                crafted_item.amount)
            const consumed = []
            for (let i = 0; i < recipe.length; i++) {
                const row = recipe[i]
                const width = recipe.reduce((max, value) =>
                    Math.max(max, Array.isArray(value) ? value.length : 0), 0)
                for (let j = 0; j < width; j++) {
                    const need = j < row.length ? row[j] : null
                    if (!isEmptyNeed(need))
                        consumed.push({ x: first_item.x + j, y: first_item.y + i })
                }
            }
            return { result, index, scheme, key: recipeKeyOf(recipe, result), consumed }
        }
    }

    return null
}

/**
 * @param {Array<Array<import("./inventory.js").InventoryEntry>>} table
 */
export function process_recipe(table) {
    return matchRecipe(table)?.result ?? { type: BLOCKS.air, amount: 0 }
}

/** Recetas vigentes (core + mods) como descriptores para la fábrica/UI. */
export function listRecipes() {
    let modRecipes = []
    try { modRecipes = getRegistries()?.recipes ?? [] } catch {}
    return [...RECIPES, ...modRecipes].map((entry, index) => {
        const scheme = entry[0]
        const crafted = entry[1] ?? {}
        const type = BLOCKS[crafted.type?.name] ?? crafted.type
        const result = withDurability(type, crafted.amount ?? 1)
        const ingredients = {}
        const addNeed = need => {
            if (isEmptyNeed(need))
                return
            const id = idOf(need) ?? need?.name
            if (id)
                ingredients[id] = (ingredients[id] ?? 0) + 1
        }
        if (Array.isArray(scheme))
            for (const row of scheme)
                if (Array.isArray(row)) row.forEach(addNeed)
        else
            addNeed(scheme)
        return {
            index,
            key: recipeKeyOf(scheme, result),
            scheme,
            mod: entry.mod ?? 'core',
            result: { id: idOf(type) ?? null, type, amount: result.amount, durability: result.durability },
            ingredients,
        }
    })
}

/**
 * Patrón normalizado de una receta para el libro: ids por celda y `null` en
 * los huecos obligatorios. Es la MISMA definición que consume `matchRecipe`:
 * aquí solo se proyecta, nunca se registra ni se reinterpreta.
 */
export function recipePattern(scheme) {
    if (!Array.isArray(scheme)) {
        const need = isEmptyNeed(scheme) ? null : (idOf(scheme) ?? scheme?.name ?? null)
        return { rows: 1, cols: 1, cells: [[need]] }
    }
    const rows = scheme.length
    const cols = scheme.reduce((max, row) =>
        Math.max(max, Array.isArray(row) ? row.length : row == null ? 0 : 1), 0)
    const cells = []
    for (let y = 0; y < rows; y++) {
        const row = scheme[y]
        const line = []
        for (let x = 0; x < cols; x++) {
            const need = Array.isArray(row) ? row[x] : x === 0 ? row : null
            line.push(isEmptyNeed(need) ? null : (idOf(need) ?? need?.name ?? null))
        }
        cells.push(line)
    }
    return { rows, cols, cells }
}

/**
 * Recetas reales que CABEN en una rejilla de `size×size` con su patrón
 * proyectado. El libro de recetas 2×2 y el de la mesa 3×3 usan esta única
 * fuente (core + mods); no hay registro paralelo de recetas.
 */
export function recipesForGridSize(size = 3) {
    const n = Math.max(1, Math.floor(Number(size) || 3))
    return listRecipes()
        .map(recipe => ({ ...recipe, pattern: recipePattern(recipe.scheme) }))
        .filter(recipe => recipe.pattern.rows <= n && recipe.pattern.cols <= n)
}
