"use strict"

/**
 * Horno vanilla: estado por bloque, combustible temporizado y cocción.
 *
 * Cada unidad de combustible arde durante los segundos de `FUEL_SECONDS`: la
 * llama del menú se llena al empezar y baja mientras queda mecha, así que el
 * ritmo depende del material (tronco 15 s, escalera 5 s, hojas 2 s). La flecha
 * de progreso avanza durante `COOK_TIME` por cada empanadilla.
 */
import { idOf } from "./blocks.js"

export const COOK_TIME = 1.2
export const COST = 2
export const MAX_STACK = 64
export const RIPE_ID = "trigo-4"

/** Segundos de combustión por unidad, en el orden en que se probarán. */
export const FUEL_SECONDS = new Map([
    ["tronco", 15],
    ["wood", 15],
    ["ladder", 5],
    ["hojas", 2],
])

export const fuelSeconds = type => FUEL_SECONDS.get(idOf(type)) ?? 0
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
        this.outputAmount = 0
        /** Segundos de la unidad de combustible que está ardiendo. */
        this.burnTime = 0
        this.burnTotal = 0
        /** Segundos acumulados de la cocción actual (0..COOK_TIME). */
        this.cookTime = 0
        /** Sólo cambia cuando cambia el CONTENIDO (no cada tick de llama). */
        this.revision = 0
    }

    bump() { this.revision++ }

    get burnRatio() { return this.burnTotal > 0 ? clamp01(this.burnTime / this.burnTotal) : 0 }
    get cookProgress() { return clamp01(this.cookTime / COOK_TIME) }
    get canCook() {
        return this.inputAmount >= COST && this.outputAmount < MAX_STACK
    }
    get isOpenForBusiness() { return this.inputAmount > 0 || this.fuelAmount > 0 }

    /** Acepta sólo espiga madura; devuelve cuántas unidades entraron. */
    addInput(type, amount) { return this.#add("input", type, amount, isRipe(type)) }

    /** Acepta combustibles de la tabla; una ranura, un solo material. */
    addFuel(type, amount) { return this.#add("fuel", type, amount, isFuel(type)) }

    #add(slot, type, amount, valid) {
        const n = Math.floor(Number(amount) || 0)
        if (!valid || n <= 0)
            return 0
        const currentType = slot === "input" ? this.inputType : this.fuelType
        const currentAmount = slot === "input" ? this.inputAmount : this.fuelAmount
        if (currentAmount > 0 && idOf(currentType) !== idOf(type))
            return 0
        const accepted = Math.min(MAX_STACK - currentAmount, n)
        if (accepted <= 0)
            return 0
        if (slot === "input") {
            this.inputType = type
            this.inputAmount += accepted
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
        this.bump()
        return n
    }

    /** Avanza la combustión y la cocción. Sin contenido no hace trabajo. */
    update(dt) {
        const delta = Number(dt) || 0
        if (delta <= 0)
            return
        let contentChanged = false

        if (this.burnTime > 0) {
            const step = Math.min(delta, this.burnTime)
            this.burnTime -= step
            if (this.burnTime < 1e-6)
                this.burnTime = 0

            if (this.canCook) {
                this.cookTime += step
                while (this.cookTime >= COOK_TIME && this.canCook) {
                    this.cookTime -= COOK_TIME
                    this.inputAmount -= COST
                    this.outputAmount++
                    contentChanged = true
                }
                if (this.inputAmount < COST) {
                    if (this.inputAmount <= 0) {
                        this.inputAmount = 0
                        this.inputType = null
                    }
                    this.cookTime = 0
                }
            }
        }

        // Sólo se enciende una unidad nueva cuando hay algo que cocinar.
        if (this.burnTime <= 0 && this.fuelAmount > 0 && this.canCook) {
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
