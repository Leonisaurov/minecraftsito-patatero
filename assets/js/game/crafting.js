"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"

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
            const item = table[y][x]
            if (item.type != BLOCKS.air) {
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
                    return {
                        type: crafted_item.type,
                        amount: crafted_item.amount,
                    }
                }
            }
            continue;
        }

        // Un objeto de más no es un comodín: la rejilla debe contener exactamente
        // las celdas de la receta, o el resultado consumiría ingredientes ajenos.
        const recipe_items = recipe.reduce((count, row) => count + row.length, 0)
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
            for (let j = 0; j < row.length; j++) {
                const need = row[j]
                const item = table[first_item.y + i][first_item.x + j]
                // Un mod puede conservar una referencia antigua al bloque si
                // otro mod overridea su textura: comparar también por id.
                const needId = need?.id ?? need?.name
                const sameModBlock = needId != null &&
                    (item.type?.id === needId || item.type?.name === needId)
                if (item.type != need && !sameModBlock) {
                    crafted = false
                    break
                }
            }
        }

        if (crafted)
            return {
                type: BLOCKS[crafted_item.type?.name] ?? crafted_item.type,
                amount: crafted_item.amount,
            }
    }

    return {
        type: BLOCKS.air,
        amount: 0,
    }
}
