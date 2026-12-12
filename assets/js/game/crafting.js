"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"
import { isToolId, maxDurabilityFor } from "./blocks.js"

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

/** Resultado con durabilidad plena si es herramienta (Etapa III-B). */
const withDurability = (type, amount) => {
    const out = { type, amount }
    if (isToolId(type))
        out.durability = maxDurabilityFor(type)
    return out
}

/**
    * @param {Array<Array<import("./inventory.js").InventoryEntry>>} table
    */
export function process_recipe(table) {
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
        return {
            type: BLOCKS.air,
            amount: 0,
        }

    // Las recetas de mods viven en el registro central; sin esto `addRecipe`
    // parecía funcionar pero nunca afectaba al crafting real.
    const modRecipes = getRegistries()?.recipes ?? []
    for (let scheme of [...RECIPES, ...modRecipes]) {
        const recipe = scheme[0]
        const crafted_item = scheme[1]

        if (!Array.isArray(recipe)) {
            if (items == 1) {
                if (table[last_item.y][last_item.x].type == recipe) {
                    return withDurability(crafted_item.type, crafted_item.amount)
                }
            }
            continue;
        }

        // Un objeto de más no es un comodín: la rejilla debe contener exactamente
        // las celdas ocupadas de la receta (`null`/aire = vacía obligatoria),
        // o el resultado consumiría ingredientes ajenos.
        const isEmptyNeed = need => need == null || (need?.id ?? need?.name) === 'air' || need === BLOCKS.air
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

        if (crafted)
            return withDurability(
                BLOCKS[crafted_item.type?.name] ?? crafted_item.type,
                crafted_item.amount)
    }

    return {
        type: BLOCKS.air,
        amount: 0,
    }
}
