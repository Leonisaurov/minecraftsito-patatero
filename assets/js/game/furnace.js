"use strict"

/**
 * Horno vanilla: estado por bloque, combustible temporizado y cocción.
 *
 * Cada unidad de combustible arde durante los segundos de `FUEL_SECONDS`
 * (o del registro de mods): la llama del menú se llena al empezar y baja
 * mientras queda mecha. La receta de fundición se resuelve dinámicamente:
 * tabla core (`trigo-4`×2 → empanadillas, `tronco` → carbón) más
 * `getRegistries().smelts` de los mods, consultada en cada uso para no
 * cachear referencias obsoletas tras `clearMod`. Cocina aunque el menú esté
 * cerrado; no está en `crafting.js` (la rejilla 2×2 no cocina sin horno).
 */
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"
import { idOf } from "./blocks.js"

export const COOK_TIME = 1.2
export const COST = 2
export const MAX_STACK = 64
export const RIPE_ID = "trigo-4"

/** Segundos de combustión por unidad (core); el registro de mods manda. */
export const FUEL_SECONDS = new Map([
    ["tronco", 15],
    ["wood", 15],
    ["stick", 5],
    ["ladder", 5],
    ["hojas", 2],
    ["carbon", 80],
    ["carbón", 80],
])

/** Resuelve un id string u objeto gráfico a su BLOCKS/ITEMS real. */
export function resolveGraphic(spec) {
    if (spec == null)
        return null
    if (typeof spec === 'string')
        return BLOCKS[spec] ?? ITEMS[spec] ?? null
    const id = idOf(spec)
    return BLOCKS[id] ?? ITEMS[id] ?? spec
}

/** Recetas core: entrada → {inputCount, output, count, time}. */
export const SMELT = new Map([
    ["trigo-4", { inputCount: 2, output: BLOCKS.empanadillas, count: 1, time: COOK_TIME }],
    ["tronco", { inputCount: 1, output: ITEMS.carbon, count: 1, time: COOK_TIME }],
    // Etapa III-B: cocina de alimentos y fundición de hierro.
    ["papa", { inputCount: 1, output: ITEMS['papa-cocida'], count: 1, time: COOK_TIME }],
    ["huevo", { inputCount: 1, output: ITEMS['huevo-cocido'], count: 1, time: COOK_TIME }],
    ["hierro-crudo", { inputCount: 1, output: ITEMS['lingote-hierro'], count: 1, time: COOK_TIME }],
    // Etapa IV-B: cobre-crudo → lingote-cobre (misma tabla core, sin reglas nuevas).
    ["cobre-crudo", { inputCount: 1, output: ITEMS['lingote-cobre'], count: 1, time: COOK_TIME }],
])

const positive = (value, fallback) => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : fallback
}

function modSmeltFor(id) {
    let smelts = null
    try { smelts = getRegistries()?.smelts ?? null } catch {}
    if (!smelts)
        return null
    let spec = null
    if (typeof smelts.get === 'function')
        spec = smelts.get(id) ?? null
    else if (Array.isArray(smelts))
        spec = smelts.find(entry => {
            const input = Array.isArray(entry) ? entry[0] : entry?.input
            return idOf(input) === id || input === id
        }) ?? null
    else if (typeof smelts === 'object')
        spec = smelts[id] ?? null
    if (!spec || typeof spec !== 'object')
        return null
    const out = Array.isArray(spec) ? spec[1] : spec
    return out && typeof out === 'object' ? out : null
}

/** Receta de fundición vigente para un material (mod manda sobre core). */
export function smeltFor(type) {
    const id = typeof type === 'string' ? type : idOf(type)
    if (!id)
        return null
    const spec = modSmeltFor(id) ?? SMELT.get(id) ?? null
    if (!spec)
        return null
    const outputSpec = spec.output ?? spec.result
    const output = resolveGraphic(outputSpec)
    if (!output)
        return null
    return {
        inputCount: Math.max(1, Math.floor(positive(spec.inputCount ?? spec.countIn, 1))),
        output,
        outputId: idOf(output),
        count: Math.max(1, Math.floor(positive(spec.count ?? spec.countOut, 1))),
        time: positive(spec.time, COOK_TIME),
    }
}

export const canSmelt = type => smeltFor(type) != null

export function fuelSeconds(type) {
    const id = typeof type === 'string' ? type : idOf(type)
    if (!id)
        return 0
    try {
        const fuels = getRegistries()?.fuels ?? null
        let entry = null
        if (fuels && typeof fuels.get === 'function')
            entry = fuels.get(id) ?? null
        else if (fuels && typeof fuels === 'object' && !Array.isArray(fuels))
            entry = fuels[id] ?? null
        else if (Array.isArray(fuels))
            entry = fuels.find(f => idOf(f?.id ?? f?.input) === id) ?? null
        const seconds = entry && typeof entry === 'object'
            ? Number(entry.seconds ?? entry.time ?? entry.value)
            : Number(entry)
        if (Number.isFinite(seconds) && seconds > 0)
            return seconds
    } catch {}
    return FUEL_SECONDS.get(id) ?? 0
}

export const isFuel = type => fuelSeconds(type) > 0
export const isRipe = type => idOf(type) === RIPE_ID
export const WHEAT_IDS = new Set(["trigo", "trigo-2", "trigo-3", RIPE_ID])
export const isWheat = type => WHEAT_IDS.has(idOf(type))

const clamp01 = value => value <= 0 ? 0 : value >= 1 ? 1 : value

export class Furnace {
    constructor(x = 0, y = 0) {
        this.x = Number(x) || 0
        this.y = Number(y) || 0
        /** @type {any} */ this.inputType = null
        this.inputAmount = 0
        /** @type {any} */ this.fuelType = null
        this.fuelAmount = 0
        /** Producto de la receta en curso (sale de la tabla dinámica). */
        /** @type {any} */ this.outputType = null
        this.outputAmount = 0
        /** Segundos de la unidad de combustible que está ardiendo. */
        this.burnTime = 0
        this.burnTotal = 0
        /** Segundos acumulados de la cocción actual. */
        this.cookTime = 0
        /** Duración de la receta en curso (COOK_TIME por defecto). */
        this.cookTotal = COOK_TIME
        /** Sólo cambia cuando cambia el CONTENIDO (no cada tick de llama). */
        this.revision = 0
        // Etapa IV-B (aditivo): meta opaca por ranura para el adaptador de
        // automatización; el horno vanilla nunca la lee. amount<=0 ⇒ se ignora.
        this.inputMeta = undefined
        this.fuelMeta = undefined
        this.outputMeta = undefined
    }

    /** Contenido actual por ranura (aditivo para adaptadores/persistencia). */
    contents() {
        const out = []
        if (this.inputAmount > 0)
            out.push({ slot: 'input', type: this.inputType, amount: this.inputAmount, meta: this.inputMeta })
        if (this.fuelAmount > 0)
            out.push({ slot: 'fuel', type: this.fuelType, amount: this.fuelAmount, meta: this.fuelMeta })
        if (this.outputAmount > 0)
            out.push({ slot: 'output', type: this.outputType, amount: this.outputAmount, meta: this.outputMeta })
        return out
    }

    bump() { this.revision++ }

    get burnRatio() { return this.burnTotal > 0 ? clamp01(this.burnTime / this.burnTotal) : 0 }
    get cookProgress() { return clamp01(this.cookTime / (this.cookTotal > 0 ? this.cookTotal : COOK_TIME)) }

    /** Receta vigente para la entrada actual, si la salida es compatible. */
    recipe() {
        const recipe = smeltFor(this.inputType)
        if (!recipe || this.inputAmount < recipe.inputCount)
            return null
        if (this.outputAmount >= MAX_STACK || this.outputAmount + recipe.count > MAX_STACK)
            return null
        if (this.outputAmount > 0 && idOf(this.outputType) !== recipe.outputId)
            return null
        return recipe
    }

    get canCook() { return this.recipe() != null }
    get isOpenForBusiness() { return this.inputAmount > 0 || this.fuelAmount > 0 }

    /** Acepta cualquier material con receta de fundición. */
    addInput(type, amount) { return this.#add("input", type, amount, canSmelt(type)) }

    /** Acepta combustibles de la tabla/registro; una ranura, un solo material. */
    addFuel(type, amount) { return this.#add("fuel", type, amount, isFuel(type)) }

    #add(slot, type, amount, valid) {
        const n = Math.floor(Number(amount) || 0)
        if (!valid || n <= 0)
            return 0
        const currentType = slot === "input" ? this.inputType : this.fuelType
        const currentAmount = slot === "input" ? this.inputAmount : this.fuelAmount
        if (currentAmount > 0 && idOf(currentType) !== idOf(type))
            return 0
        // Una entrada de otro producto no se mezcla en la salida.
        if (slot === "input" && this.outputAmount > 0) {
            const recipe = smeltFor(type)
            if (!recipe || idOf(this.outputType) !== recipe.outputId)
                return 0
        }
        const accepted = Math.min(MAX_STACK - currentAmount, n)
        if (accepted <= 0)
            return 0
        if (slot === "input") {
            this.inputType = type
            this.inputAmount += accepted
            const recipe = smeltFor(type)
            if (recipe) {
                this.cookTotal = recipe.time
                if (this.outputAmount === 0)
                    this.outputType = recipe.output
            }
        } else {
            this.fuelType = type
            this.fuelAmount += accepted
        }
        this.bump()
        return accepted
    }

    takeOutput(amount = MAX_STACK) {
        const n = Math.min(this.outputAmount, Math.max(0, Math.floor(Number(amount) || 0)))
        if (n <= 0)
            return 0
        this.outputAmount -= n
        if (this.outputAmount <= 0) {
            this.outputType = null
            this.cookTime = 0
        }
        this.bump()
        return n
    }

    /** Avanza la combustión y la cocción. Sin contenido no hace trabajo. */
    update(dt) {
        const delta = Number(dt) || 0
        if (delta <= 0)
            return
        // Receta retirada en caliente (mod desactivado que aportaba el
        // smelt, o restore con su mod off): la cocción en curso se CONGELA
        // —no se quema combustible ni se pierde progreso ya fijado— hasta
        // que la receta vuelva. Input/fuel/output quedan intactos como
        // datos; si el horno se rompe, purgeBroken los entrega por id.
        if (this.inputAmount > 0 && !smeltFor(this.inputType))
            return
        let contentChanged = false

        if (this.burnTime > 0) {
            const step = Math.min(delta, this.burnTime)
            this.burnTime -= step
            if (this.burnTime < 1e-6)
                this.burnTime = 0

            let recipe = this.recipe()
            while (recipe && this.cookTime >= recipe.time) {
                this.cookTime -= recipe.time
                this.inputAmount -= recipe.inputCount
                this.outputAmount += recipe.count
                this.outputType = recipe.output
                this.cookTotal = recipe.time
                contentChanged = true
                recipe = this.recipe()
            }
            if (recipe) {
                this.cookTime += step
                this.cookTotal = recipe.time
                // La cocción puede completarse con el paso ya aplicado.
                while (recipe && this.cookTime >= recipe.time) {
                    this.cookTime -= recipe.time
                    this.inputAmount -= recipe.inputCount
                    this.outputAmount += recipe.count
                    this.outputType = recipe.output
                    contentChanged = true
                    recipe = this.recipe()
                }
            }
            if (this.inputAmount <= 0) {
                this.inputAmount = 0
                this.inputType = null
                this.cookTime = 0
            }
        }

        // Sólo se enciende una unidad nueva cuando hay algo que cocinar.
        if (this.burnTime <= 0 && this.fuelAmount > 0 && this.recipe()) {
            this.fuelAmount--
            this.burnTotal = fuelSeconds(this.fuelType)
            this.burnTime = this.burnTotal
            if (this.fuelAmount <= 0)
                this.fuelType = null
            contentChanged = true
        }

        if (contentChanged)
            this.bump()
    }
}

/** Registro por coordenada: cada horno del mundo tiene su propio estado. */
export class Furnaces {
    constructor() {
        /** @type {Map<string, Furnace>} */
        this.byKey = new Map()
    }

    static key(x, y) { return `${Math.floor(x)},${Math.floor(y)}` }

    at(x, y) {
        const key = Furnaces.key(x, y)
        let furnace = this.byKey.get(key)
        if (!furnace) {
            furnace = new Furnace(x, y)
            this.byKey.set(key, furnace)
        }
        return furnace
    }

    get(x, y) { return this.byKey.get(Furnaces.key(x, y)) ?? null }
    remove(x, y) { return this.byKey.delete(Furnaces.key(x, y)) }
    update(dt) {
        for (const furnace of this.byKey.values())
            furnace.update(dt)
    }
    clear() { this.byKey.clear() }
    get size() { return this.byKey.size }
}

export default Furnace
