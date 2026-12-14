"use strict"

/**
 * @typedef {Object} GRAPHIC_InventoryEntry
 * @property {ImageView} type
 * @property {TextView} amount
 * @property {RelativeLayout} selected
 */

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { readVersioned, writeVersioned, registerSchema } from "../shell/storage.js"
import ImageView from "../ui/ImageView.js"
import LinearLayout from "../ui/LinearLayout.js"
import { CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { hudMetrics, slotMeasure } from "../ui/measures/hud.js"
import { Cord } from "../ui/measures/cord.js"
import { Cord4 } from "../ui/measures/cord4.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import TextView from "../ui/TextView.js"
import { ALIGN, ORIENTATION } from "../ui/View.js"
import { InventoryView } from "../ui/InventoryView.js"
import { process_recipe } from "./crafting.js"
import { idOf, isToolId, maxDurabilityFor, stackLimitFor } from "./blocks.js"

/** Mismo tipo por identidad o por id (bloques de mod reconstruidos). */
const sameType = (a, b) => a === b ||
    (a != null && b != null && idOf(a) != null && idOf(a) === idOf(b))

/**
 * Durabilidad efectiva de una entrada: el campo si existe; si es una
 * herramienta sin campo (fantasma de formatos viejos/cofre/stash), se
 * entiende como NUEVA (usos plenos de su tipo). `null` si no es herramienta.
 */
export function effectiveDurability(entry) {
    if (!entry)
        return null
    const max = maxDurabilityFor(entry.type)
    if (max == null)
        return null
    const raw = entry.durability
    return raw == null ? max : clampDurability(raw)
}

/** Clamp de durabilidad serializada: entero en [0, 100000]. */
export function clampDurability(value) {
    const n = Math.floor(Number(value) || 0)
    return n <= 0 ? 0 : n >= 100000 ? 100000 : n
}

/** ¿Misma pila fusionable? Mismo tipo Y, en herramientas, misma durabilidad efectiva y tope >1. */
const sameStack = (entry, type, durability = undefined) => {
    if (!entry || !sameType(entry.type, type))
        return false
    if (!isToolId(type))
        return true
    if (stackLimitFor(type) <= 1)
        return false
    const want = durability == null
        ? (maxDurabilityFor(type) ?? null)
        : clampDurability(durability)
    return effectiveDurability(entry) === want
}

const MAX_STACK = 64
export const INVENTORY_SIZE = new Cord(9, 4)

/**
 * Entrada plana que notifica al inventario cuando cambia. Las vistas enlazan
 * `src`/`text` con `bindVersioned(..., () => inventory.revision)`.
 */
export function trackedEntry(inventory, type, amount) {
    let currentType = type
    let currentAmount = amount
    let currentDurability = undefined
    const entry = {}
    Object.defineProperties(entry, {
        durability: {
            get: () => currentDurability,
            set: value => {
                if (!Object.is(currentDurability, value)) {
                    currentDurability = value
                    inventory?.bump()
                }
            },
            enumerable: true,
        },
        type: {
            get: () => currentType,
            set: value => {
                if (!Object.is(currentType, value)) {
                    if (idOf(currentType) !== idOf(value))
                        currentDurability = undefined
                    currentType = value
                    inventory?.bump()
                }
            },
            enumerable: true,
        },
        amount: {
            get: () => currentAmount,
            set: value => {
                if (!Object.is(currentAmount, value)) {
                    currentAmount = value
                    inventory?.bump()
                }
            },
            enumerable: true,
        },
    })
    return entry
}

export class InventoryEntry {
    #type; #amount; #owner; #durability
    constructor(type, amount, owner = null) {
        this.#type = type
        this.#amount = amount
        this.#owner = owner
        this.#durability = undefined

        this.repr = new RelativeLayout({
            bgcolor: '#000000bb',
            // La ranura mide media tesela del mundo, con topes en píxeles:
            // legible en móvil y desproporcionada en 4K (Q-V5-003).
            size: new Cord(slotMeasure, slotMeasure),
            align: [ALIGN.RIGHT, ALIGN.BOTTOM],
            padding: 4,
            border: {
                color: 'transparent',
                width: 2,
            },
        })
        this.repr_type = new ImageView({
            src: type,
            size: new Cord(
                CONTAINER_REFERENCE.MATCH_PARENT,
                CONTAINER_REFERENCE.MATCH_PARENT,
            ),
            padding: 2,
        })
        this.repr.addView(this.repr_type)
        this.repr_amount = new TextView({
            text: type == BLOCKS.air?'':amount,
            textProperties: new TextView.TextViewProperties({
                font_size: 16,
                color: 'white',
            }),
            size: new Cord(
                CONTAINER_REFERENCE.WRAP_CONTENT,
                CONTAINER_REFERENCE.WRAP_CONTENT,
            ),
            padding: 2,
        })
        // El número de la pila escala con la ranura: 20 px fijos se comían
        // una ranura de 30 px en el móvil.
        this.repr_amount.resize = father => {
            const font = Math.max(11, Math.min(20, Math.round(hudMetrics().slot * 0.17)))
            if (this.repr_amount.textProperties.font_size !== font) {
                this.repr_amount.textProperties.font_size = font
                this.repr_amount.textProperties.refresh(String(this.repr_amount.text ?? ''))
            }
            TextView.prototype.resize.call(this.repr_amount, father)
        }
        this.repr.addView(this.repr_amount)
    }

    set type(type) {
        if (Object.is(this.#type, type))
            return
        if (idOf(this.#type) !== idOf(type))
            this.#durability = undefined
        this.#type = type
        this.#owner?.bump()
        this.repr_type.src = type
        if (type == BLOCKS.air)
            this.repr_amount.set_text('')
    }

    set amount(amount) {
        if (Object.is(this.#amount, amount))
            return
        this.#amount = amount
        this.#owner?.bump()
        this.repr_amount.set_text(this.#type == BLOCKS.air?'':amount)
    }

    get type() { return this.#type }
    get amount() { return this.#amount }

    get durability() { return this.#durability }
    set durability(value) {
        if (Object.is(this.#durability, value))
            return
        this.#durability = value
        this.#owner?.bump()
    }
}

export class Inventory {
    constructor() {
        this.revision = 0
        this._changeListeners = new Set()
        /** @type {Array<Array<InventoryEntry>>} */
        this.data = []
        for (let y = 0; y < INVENTORY_SIZE.y; y++) {
            /** @type {Array<InventoryEntry>} */
            const row = []
            for (let x = 0; x < INVENTORY_SIZE.x; x++)
                row.push(new InventoryEntry(BLOCKS.air, 0, this))
            this.data.push(row)
        }
        this.hotbar_data = this.data[INVENTORY_SIZE.y - 1]

        // Fila de crafteo: 4 entradas + resultado. Se mantiene fuera de `data`
        // para no cambiar el tamaño del hotbar (8 slots) ni los índices del jugador.
        /** @type {Array<{type:any,amount:number}>} */
        this.crafting = []
        for (let i = 0; i < 5; i++)
            this.crafting.push(trackedEntry(this, BLOCKS.air, 0))

        /** @type {{x:number|null,y:number|null}} */
        this.selected = { x: null, y: null }

        const hotbar = new LinearLayout({
            bgcolor: '#999d',
            size: new Cord(0, 0),
            position: new Cord(0, 0),
            orientation: ORIENTATION.HORIZONTAL,
            padding: new Cord4(8, 8, 8, 8),
            gap: 8,
        })
        // Antes: ancho 80 % de pantalla y ranura = 1/8 de ese ancho. Ahora la
        // geometría la manda la tesela: el panel abraza las 9 ranuras y se
        // centra abajo. Hit-test y dibujo siguen usando las mismas Cord.
        hotbar.resize = father => {
            const m = hudMetrics()
            const n = this.hotbar_data.length
            const width = n * m.slot + (n - 1) * m.gap + 2 * m.pad
            hotbar.gap = m.gap
            hotbar.padding = new Cord4(m.pad, m.pad, m.pad, m.pad)
            hotbar.defined_size = new Cord(width, m.slot + 2 * m.pad)
            LinearLayout.prototype.resize.call(hotbar, father)
            const w = father?.width ?? m.w
            const h = father?.height ?? m.h
            hotbar.position.x = Math.max(0, Math.round((w - width) / 2))
            hotbar.position.y = Math.max(0, h - hotbar.size.y - m.margin)
        }
        this.hotbar = hotbar
        for (let i = 0; i < this.hotbar_data.length; i++)
            this.hotbar.addView(this.hotbar_data[i].repr)

        // Sustituye al antiguo panel: el diálogo visual completo vive en ui/.
        this.main = new InventoryView({ inventory: this })
    }

    bump() {
        this.revision++
        // Observadores de cambio (persistencia de la bolsa): solo existen
        // con la persistencia cableada; sin listeners es una comprobación.
        if (this._changeListeners?.size)
            for (const cb of [...this._changeListeners]) {
                try { cb() } catch {}
            }
    }

    /** Suscribe a cambios de contenido; devuelve la baja. */
    onChange(cb) {
        this._changeListeners ??= new Set()
        this._changeListeners.add(cb)
        return () => this._changeListeners?.delete(cb)
    }

    /** Consume unidades de una entrada (comer, combustible). Devuelve éxito. */
    consume(entry, n = 1) {
        const count = Math.floor(Number(n) || 0)
        if (!entry || count <= 0 || entry.type === BLOCKS.air || !(entry.amount >= count))
            return false
        entry.amount -= count
        if (entry.amount <= 0) {
            entry.type = BLOCKS.air
            entry.amount = 0
            entry.durability = undefined
        }
        this.bump()
        return true
    }

    entryAt(row, col) {
        return row === 4 ? this.crafting[col] : this.data[row]?.[col]
    }

    /**
     * Capacidad libre total para `item` (huecos + stacks incompletos). Con
     * `opts.durability`, una herramienta solo cabe fusionándose con la misma
     * durabilidad (y las de tope 1 nunca se fusionan: ocupan hueco entero).
     */
    capacityFor(item, opts = {}) {
        if (!item || idOf(item) === 'air')
            return 0
        const limit = stackLimitFor(item)
        let capacity = 0
        for (const row of this.data) {
            for (const entry of row) {
                if (entry.type == BLOCKS.air || idOf(entry.type) === 'air')
                    capacity += limit
                else if (sameStack(entry, item, opts.durability))
                    capacity += Math.max(0, limit - (entry.amount || 0))
            }
        }
        return capacity
    }

    /** ¿Cabe `amount` unidades de `type` enteras? Nunca a medias. */
    canFit(type, amount = 1, opts = {}) {
        const n = Math.floor(Number(amount) || 0)
        if (n <= 0)
            return true
        return this.capacityFor(type, opts) >= n
    }

    /** Añade UNA unidad con la lógica clásica; devuelve si entró. */
    #addOne(item, durability = undefined) {
        let first_empty = null
        let first_uncomplete = null
        const limit = stackLimitFor(item)
        const hotbar = this.hotbar_data

        for (let x = 0; x < hotbar.length; x++) {
            const entry = hotbar[x]
            if (entry.type == BLOCKS.air || idOf(entry.type) === 'air') {
                if (first_empty == null)
                    first_empty = entry
            } else if (sameStack(entry, item, durability)) {
                if (entry.amount < limit) {
                    entry.amount++
                    return true
                }
            }
        }

        for (let y = 0; y < this.data.length - 1; y++) {
            const row = this.data[y]
            for (let x = 0; x < row.length; x++) {
                const entry = row[x]
                if (entry.type == BLOCKS.air || idOf(entry.type) === 'air') {
                    if (first_empty == null)
                        first_empty = entry
                } else if (sameStack(entry, item, durability)) {
                    if (entry.amount < limit && first_uncomplete == null)
                        first_uncomplete = entry
                }
            }
        }

        if (first_uncomplete != null) {
            first_uncomplete.amount++
            return true
        }

        if (first_empty != null) {
            first_empty.type = item
            first_empty.amount = 1
            // Herramienta nueva: el campo queda ausente salvo orden expresa;
            // la durabilidad efectiva es la plena del tipo (fantasma pleno).
            first_empty.durability = isToolId(item) && durability != null
                ? clampDurability(durability) : undefined
            return true
        }

        return false
    }

    /**
     * Añade `amount` unidades (1 por defecto) y devuelve cuántas entraron
     * de verdad. Los llamadores antiguos que ignoraban el retorno siguen
     * funcionando: 1 (o más) es truthy y 0 es falsy, como el booleano previo.
     * @param {any} item
     * @param {number} [amount]
     * @returns {number} unidades añadidas
     */
    add_item(item, amount = 1, opts = {}) {
        const n = Math.floor(Number(amount) || 0)
        if (!item || idOf(item) === 'air' || n <= 0)
            return 0
        let added = 0
        for (let i = 0; i < n; i++) {
            if (!this.#addOne(item, opts.durability))
                break
            added++
        }
        return added
    }

    /** Vacía bolsa, hotbar y rejilla de crafteo (muerte sin keepInventory). */
    clearAll() {
        for (const row of this.data) {
            for (const entry of row) {
                entry.type = BLOCKS.air
                entry.amount = 0
                entry.durability = undefined
            }
        }
        for (const entry of this.crafting) {
            entry.type = BLOCKS.air
            entry.amount = 0
            entry.durability = undefined
        }
        this.selected = { x: null, y: null }
        this.bump()
    }

    selectSlot(x, y) {
        const sel = this.selected
        if (sel.x == null) {
            const block = this.entryAt(y, x)
            if (!block || block.type == BLOCKS.air)
                return
            sel.x = x
            sel.y = y
            this.bump()
            return
        }
        if (sel.x === x && sel.y === y) {
            sel.x = null
            sel.y = null
            this.bump()
            return
        }
        this.swap_slots({ x: sel.x, y: sel.y }, { x, y })
        sel.x = null
        sel.y = null
        this.bump()
    }

    /**
     * Consume los ingredientes que alimentaron la receta. `exclude` es el
     * slot de entrada que acaba de recibir el resultado arrastrado: ya no es
     * un ingrediente y descontarlo crearía/destruiría objetos.
     * @param {number|null} exclude
     */
    consumeCrafting(exclude = null) {
        for (let i = 0; i < 4; i++) {
            if (i === exclude)
                continue
            const slot = this.crafting[i]
            if (slot.type != BLOCKS.air)
                slot.amount--
            if (slot.amount <= 0) {
                slot.amount = 0
                slot.type = BLOCKS.air
            }
        }
    }

    /**
     * El slot resultado es una vista derivada de los 4 ingredientes: se
     * recalcula siempre, aunque ya contuviera algo, para que una receta rota
     * por un nuevo ingrediente no deje un objeto guión (stick×4 sin fuente).
     */
    refreshCraftResult() {
        const result = this.crafting[4]
        const filler = { type: BLOCKS.air, amount: 0 }
        const crafted_item = process_recipe([
            [this.crafting[0], this.crafting[1], filler],
            [this.crafting[2], this.crafting[3], filler],
            [filler, filler, filler],
        ])
        result.type = crafted_item.type
        result.amount = crafted_item.amount
        result.durability = crafted_item.durability ?? undefined
    }

    /**
     * Posproceso de cualquier swap que toca la rejilla o el resultado:
     * tomar el resultado consume los ingredientes (excluyendo el slot de
     * entrada que lo recibió) y, en todos los casos, se recalcula el resultado
     * a partir de los ingredientes actuales.
     */
    afterCraftSwap(slot1, slot2) {
        const touchesGrid = slot1.y === 4 && slot1.x < 4 || slot2.y === 4 && slot2.x < 4
        const takesResult = slot1.y === 4 && slot1.x === 4
        if (!touchesGrid && !takesResult)
            return
        if (takesResult) {
            const exclude = slot2.y === 4 && slot2.x < 4 ? slot2.x : null
            this.consumeCrafting(exclude)
        }
        this.refreshCraftResult()
    }

    /**
     * Intercambia el contenido (no las vistas) de dos slots. Port de la
     * referencia histórica: apilamiento, consumo de los 4 slots de crafteo y
     * recálculo del resultado.
     * @param {{x:number,y:number}} slot1
     * @param {{x:number,y:number}} slot2
     */
    swap_slots(slot1, slot2) {
        const first = this.entryAt(slot1.y, slot1.x)
        if (!first || first.type == BLOCKS.air)
            return
        const second = this.entryAt(slot2.y, slot2.x)
        if (!second)
            return

        // Regla general para (4,4): es una vista derivada, no un objeto del
        // jugador. Cualquier objeto que se intente meter en él se rechaza; el
        // resultado solo puede SALIR hacia un destino vacío o del mismo tipo.
        // Un resultado vacío es siempre no-op y nunca consume ingredientes.
        const isResult = slot => slot.y === 4 && slot.x === 4
        if (isResult(slot2))
            return
        if (isResult(slot1)) {
            if (first.amount <= 0)
                return
            if (second.type != BLOCKS.air && second.type !== first.type &&
                !(sameType(second.type, first.type) && effectiveDurability(second) === effectiveDurability(first)))
                return
            // La toma es todo-o-nada: si el resultado completo no cabe en el
            // destino (o en la bolsa), NO se consume ningún ingrediente y
            // nada se entrega. Antes, la toma parcial dejaba el resto en el
            // slot resultado y el recálculo lo borraba (pérdida silenciosa).
            const limit = stackLimitFor(first.type)
            const fitsDest = second.type == BLOCKS.air || idOf(second.type) === 'air'
                ? first.amount <= limit
                : (second.amount || 0) + first.amount <= limit
            if (!fitsDest || !this.canFit(first.type, first.amount, { durability: first.durability }))
                return
            second.type = first.type
            second.amount = (second.amount || 0) + first.amount
            if (isToolId(first.type))
                second.durability = first.durability
            const exclude = slot2.y === 4 && slot2.x < 4 ? slot2.x : null
            this.consumeCrafting(exclude)
            this.refreshCraftResult()
            return
        }

        this.bump()
        // Fusión solo si misma pila (tipo + durabilidad en herramientas y
        // tope >1): dos herramientas idénticas se INTERCAMBIAN, no se apilan.
        if (first.type == second.type && sameStack(second, first.type, first.durability)) {
            const limit = stackLimitFor(first.type)
            second.amount += first.amount
            const res = second.amount - limit
            if (res > 0) {
                second.amount = limit
                first.amount = res
                // Aunque no quepa todo, la rejilla ya cambió: consumir y
                // recalcular el resultado como en cualquier otro swap.
                this.afterCraftSwap(slot1, slot2)
                return
            }
            first.amount = 0
            first.type = BLOCKS.air
            first.durability = undefined
            this.afterCraftSwap(slot1, slot2)
            return
        }

        const t = first.type
        const a = first.amount
        const d = first.durability
        first.type = second.type
        first.amount = second.amount
        first.durability = second.durability
        second.type = t
        second.amount = a
        second.durability = d

        this.afterCraftSwap(slot1, slot2)
    }
}

/**
 * Persistencia de la bolsa POR MUNDO (cons2-B, cierre §21): clave propia
 * `mcp.world.inventory.<worldId>` (schema v1 vía shell/storage.js), separada
 * del blob de supervivencia porque bolsa y salud/hambre tienen dueños y
 * ciclos distintos. Se guarda `data` por id + selección de hotbar del
 * jugador; la rejilla de crafteo 2×2 es volátil por diseño y NUNCA se
 * serializa (al cargar se limpia). Mundo `debug` o sin worldId: efímero,
 * ni carga ni guarda (los grants de debug-world quedan intactos).
 * Entradas cuyo tipo ya no existe (mod off) se conservan como fantasma
 * por id vía el resolveType del llamador (mismo patrón que cofre/horno);
 * si ni así resuelven, se saltan contadas — nunca crash ni transmutación.
 */
/** Espejo del clampAmount del horno: entero en [0,64]; <=0 descarta, >64 capa. */
const clampAmount = value => {
    const n = Math.floor(Number(value) || 0)
    return n <= 0 ? 0 : n >= 64 ? 64 : n
}

export function serializeInventory(inv) {
    const data = (inv?.data ?? []).map(row => (row ?? []).map(entry => {
        const amount = clampAmount(entry?.amount)
        const id = entry ? idOf(entry.type) : null
        if (!(amount > 0 && id && id !== 'air'))
            return null
        const cell = { id, amount }
        // Durabilidad espejo (Etapa III-B): solo herramientas, clamp
        // [0,100000]; ausente = herramienta nueva (fantasma pleno al leer).
        if (entry.durability != null && isToolId(entry.type))
            cell.durability = clampDurability(entry.durability)
        return cell
    }))
    const sel = inv?.selected
    const selected = sel && Number.isInteger(sel.x) && Number.isInteger(sel.y)
        ? { x: sel.x, y: sel.y } : { x: null, y: null }
    return { data, selected }
}

export function deserializeInventory(inv, raw, resolveType) {
    let restored = 0
    let skipped = 0
    if (!inv)
        return { restored, skipped }
    const resolve = typeof resolveType === 'function' ? resolveType
        : id => BLOCKS[id] ?? ITEMS[id] ?? null
    const rows = Array.isArray(raw?.data) ? raw.data : []
    for (let y = 0; y < inv.data.length; y++) {
        for (let x = 0; x < inv.data[y].length; x++) {
            const entry = inv.data[y][x]
            const cell = rows[y]?.[x]
            // Hostil (amount 9999) capa a 64; <=0/no finito descarta la celda.
            const amount = cell ? clampAmount(cell.amount) : 0
            let type = null
            if (cell && amount > 0) {
                try { type = resolve(cell.id ?? cell.type) } catch {}
            }
            // Herramienta con durabilidad 0 ya rota: no resucita (se salta).
            const brokenTool = type && isToolId(type) && cell?.durability != null &&
                clampDurability(cell.durability) <= 0
            if (type && idOf(type) !== 'air' && amount > 0 && !brokenTool) {
                entry.type = type
                entry.amount = amount
                // Sin campo = fantasma pleno (undefined, se resuelve al usar);
                // con campo, clamp [0,100000].
                entry.durability = isToolId(type) && cell?.durability != null
                    ? clampDurability(cell.durability) : undefined
                restored++
            } else {
                if (cell && amount > 0)
                    skipped++
                entry.type = BLOCKS.air
                entry.amount = 0
                entry.durability = undefined
            }
        }
    }
    // Rejilla de crafteo volátil por diseño: se limpia siempre al cargar.
    for (const entry of inv.crafting ?? []) {
        entry.type = BLOCKS.air
        entry.amount = 0
    }
    const sel = raw?.selected
    inv.selected = sel && Number.isInteger(sel.x) && Number.isInteger(sel.y) &&
        sel.x >= 0 && sel.x <= 8 && sel.y >= 0 && sel.y <= 4
        ? { x: sel.x, y: sel.y } : { x: null, y: null }
    inv.bump()
    return { restored, skipped }
}

/**
 * Cablea carga/guardado de la bolsa de un mundo. La llama Survival (dueño
 * del ciclo por mundo) nada más construirse: la hidrata antes de que el
 * jugador note nada y guarda con debounce de 700 ms + flush en
 * pagehide/visibilitychange. Devuelve {save, track, dispose}; sin mundo
 * o en debug es un no-op sin listeners.
 */
export function attachInventoryPersistence({ inventory, player = null, worldId = null, resolveType = null, warn = null } = {}) {
    const noop = { save: () => false, track: () => {}, dispose: () => {} }
    if (!inventory || typeof worldId !== 'string' || !worldId || worldId === 'debug')
        return noop
    const key = `mcp.world.inventory.${worldId}`
    registerSchema(key, {
        version: 1,
        migrations: {
            0: data => data && typeof data === 'object' && !Array.isArray(data)
                ? data : { data: [] },
        },
        validate: value => value && typeof value === 'object' && !Array.isArray(value)
            ? null : new Error('bolsa inválida'),
        warn,
    })
    const loaded = readVersioned(key)
    // Versión futura: tratar como vacía (writeVersioned protege la escritura).
    if (loaded.status === 'future')
        warn?.(`${key}: versión futura (soporta 1); bolsa no cargada`)
    let savedSlot = null
    if (loaded.status !== 'future' && loaded.value && typeof loaded.value === 'object') {
        const stats = deserializeInventory(inventory, loaded.value, resolveType)
        if (stats.skipped)
            warn?.(`${key}: ${stats.skipped} entrada(s) sin tipo conocido omitidas`)
        if (Number.isInteger(loaded.value.slot))
            savedSlot = loaded.value.slot
    }
    if (player && savedSlot != null && savedSlot >= 0 && savedSlot < 4 * 9) {
        try { player.selected_slot = savedSlot } catch {}
    }
    let timer = null
    let disposed = false
    let lastRevision = inventory.revision
    let lastSlot = player?.selected_slot ?? null
    const save = () => {
        if (disposed)
            return false
        timer = null
        lastRevision = inventory.revision
        lastSlot = player?.selected_slot ?? null
        return writeVersioned(key, 1, {
            ...serializeInventory(inventory),
            slot: player?.selected_slot ?? null,
            savedAt: Date.now(),
        })
    }
    const schedule = () => {
        if (disposed || timer != null)
            return
        timer = setTimeout(save, 700)
    }
    const unsub = typeof inventory.onChange === 'function'
        ? inventory.onChange(schedule) : null
    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    try {
        document.addEventListener('visibilitychange', onVisibility)
        globalThis.addEventListener?.('pagehide', onPageHide)
    } catch {}
    return {
        save,
        /** El cambio de slot de hotbar no siempre bump()ea: comparar aquí. */
        track() {
            if (disposed)
                return
            const slot = player?.selected_slot ?? null
            if (slot !== lastSlot || inventory.revision !== lastRevision)
                schedule()
        },
        dispose() {
            if (disposed)
                return
            if (timer != null)
                clearTimeout(timer)
            try { unsub?.() } catch {}
            save()
            disposed = true
            try {
                document.removeEventListener('visibilitychange', onVisibility)
                globalThis.removeEventListener?.('pagehide', onPageHide)
            } catch {}
        },
    }
}
