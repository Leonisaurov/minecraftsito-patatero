import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { ctx, draw_image } from "../canvas.js";
import { Inventory, INVENTORY_SIZE } from "./inventory.js";
import { Cord } from "../ui/measures/cord.js";
import { Entity } from "./entity.js";
import { VISIBILITY } from "../ui/View.js";
import { heldViewFor, swingAngleAt } from "./held.js";
import { dropFor, hardnessFor, idOf, isToolId, maxDurabilityFor } from "./blocks.js";
import { cropForSeed, isSoilId, soilBlockIdFor } from "./crops.js";

// steve.png mide 233×231 y su zona opaca va de x=15 a x=218 (brazos), centrada
// en la tesela. El cuerpo de colisión ES ese rectángulo: así la manita toca el
// muro y el sprite no se mete en los bloques. `position` es la esquina
// inferior-izquierda del sprite, igual que en Entity.
export const SPRITE_INSET_X = 15 / 233
export const BODY_W = 204 / 233
export const PLAYER_JUMP = 8

const SPEED = 4.5
export const ACCEL = 30

// Sólo la espiga madura (fase 4) da grano al romperla; las fases inferiores
// se rompen sin botín. El grano no se come: se cocina en el horno.
const WHEAT = new Set([BLOCKS.trigo, BLOCKS['trigo-2'], BLOCKS['trigo-3'], BLOCKS['trigo-4']])
const RIPE_WHEAT = BLOCKS['trigo-4']

export class Player extends Entity {
    /***
     * @typedef {symbol & {__brand: 'PlayerAction'}} PlayerAction
     */
    /***
     * @type {{ATTACK: PlayerAction, INTERACT: PlayerAction}}
     */
    static Action = Object.freeze({
        ATTACK: Symbol('Attack'),
        INTERACT: Symbol('Interact'),
    })

    #selected_slot = 0; #is_inventory_open = false;
    constructor(map) {
        super()
        this.map = map
        this.max_velocity = new Cord(SPEED, 18)
        // a / |ln(friction)| = 30 / 6.667 = 4.5 u/s sostenidas, con una
        // aceleración rápida (τ≈0.15 s) parecida a la del rewrite original.
        this.friction = new Cord(Math.exp(-ACCEL / SPEED), 1)
        this.look_left = false
        this.size = new Cord(BODY_W, 1)

        this.inventory = new Inventory()
        this.inventory.main.player = this

        this.is_inventory_open = false
        for (let x = 0; x < this.inventory.hotbar_data.length; x++) {
            const entry = this.inventory.hotbar_data[x]
            entry.repr.on_click = () => {
                    this.selected_slot = x + this.inventory.hotbar_data.length * (this.inventory.data.length - 1)
            }
        }

        for (let y = 0; y < this.inventory.data.length - 1; y++) {
            const row = this.inventory.data[y]
            for (let x = 0; x < row.length; x++) {
                const entry = row[x]
                entry.repr.on_click = () => {
                    this.selected_slot = x + y * row.length
                }
            }
        }

        this.selected_slot = this.inventory.hotbar_data.length * (this.inventory.data.length - 1)
        // Sin regalo inicial: `hand` es la entrada del slot seleccionado
        // (aire/vacía) que fijó el setter de selected_slot.
        this.lastSwingAt = 0
    }

    set is_inventory_open(is_open) {
        this.#is_inventory_open = is_open
        const view = this.inventory.main
        if (view) {
            view.camera ??= globalThis.__world?.camera ?? null
            view.visibility = is_open ? VISIBILITY.VISIBLE : VISIBILITY.INVISIBLE
        }
        // La hotbar del mundo se oculta mientras el diálogo está abierto; el
        // diálogo dibuja su propia fila de hotbar.
        if (this.inventory.hotbar)
            this.inventory.hotbar.visibility = is_open ? VISIBILITY.INVISIBLE : VISIBILITY.VISIBLE
        if (is_open) {
            if (this.hand?.repr?.border)
                this.hand.repr.border.color = 'transparent'
        } else {
            this.selected_slot = this.#selected_slot
        }
    }

    get is_inventory_open() { return this.#is_inventory_open }

    /** Mantiene `hand` y el slot seleccionado sincronizados con el diálogo. */
    syncHand() {
        const sel = this.inventory.selected
        const entry = sel.x == null ? null : this.inventory.entryAt(sel.y, sel.x)
        if (!entry)
            return
        this.hand = entry
        if (sel.y < this.inventory.data.length)
            this.#selected_slot = sel.x + sel.y * this.inventory.hotbar_data.length
    }

    set selected_slot(slot) {
        if (this.hand?.repr?.border)
            this.hand.repr.border.color = 'transparent'
        if (!this.is_inventory_open)
            this.#selected_slot = slot
        const max = this.inventory.hotbar_data.length
        const row_i = Math.floor(slot / max)
        const selected = this.inventory.data[row_i][slot % max]
        if (this.is_inventory_open && this.hand != null) {
            const t = this.hand.type
            const a = this.hand.amount
            this.hand.type = selected.type
            this.hand.amount = selected.amount
            selected.type = t
            selected.amount = a
            this.hand = null
            return
        }
        selected.repr.border.color = 'white'
        this.hand = selected
    }
    get selected_slot() { return this.#selected_slot }

    draw() {
        if (this.look_left) {
            // Espejo alrededor del CENTRO DEL CUERPO, no del borde derecho del
            // sprite: si no, al mirar a la izquierda la manita queda desplazada.
            ctx.translate(this.size.x, 0)
            ctx.scale(-1, 1)
        }

        // El sprite se dibuja desplazado para que su zona opaca (x=15..218 de
        // 233 px) coincida exactamente con el AABB [x, x+BODY_W].
        draw_image(UI_GRAPHICS.steve, -SPRITE_INSET_X, 0, 1, 1);
        // Objeto en mano por tipo (game/held.js): bloque, herramienta larga o
        // pieza pequeña, con barrido al atacar. El contexto ya viene espejado
        // si mira a la izquierda, así que aquí no se espeja nada.
        const heldType = this.hand?.type
        if (heldType != null && heldType !== BLOCKS.air && heldType.name !== 'air') {
            const view = heldViewFor(heldType)
            const swing = swingAngleAt(this.lastSwingAt ?? -Infinity, performance.now())
            ctx.save()
            ctx.translate(view.gripX, view.gripY)
            ctx.rotate(((view.angleDeg ?? 0) + swing) * Math.PI / 180)
            draw_image(heldType, view.liftX - view.length / 2, view.liftY - view.width / 2, view.length, view.width)
            ctx.restore()
        }
    }

    /** Modo vigente vía la facade del shell; null si no está instalado. */
    #modeDef() {
        try {
            const survival = globalThis.__game?.shell?.survival
            if (survival && typeof survival.modeDef === 'function')
                return survival.modeDef()
        } catch {}
        return null
    }

    /**
     * Desgasta UNA herramienta en mano (Etapa III-B): minería completada,
     * labrar y golpe a entidad (A lo llama defensivo con `?.`). En creativo
     * la durabilidad es inerte (modo instantBreak). Una entrada sin campo
     * `durability` se entiende nueva (usos plenos de su tipo). Al llegar a 0
     * el stack se rompe (amount--, a aire si era 1) y se avisa por el hook
     * `tool:break` y el log de comandos, ambos defensivos. Devuelve true si
     * desgastó (incluida la rotura).
     * @param {any} [entry] entrada de bolsa (por defecto, la mano)
     * @param {number} [times]
     */
    consumeUse(entry = this.hand, times = 1) {
        if (!entry || entry.type == null || idOf(entry.type) === 'air' || !(entry.amount > 0))
            return false
        const id = idOf(entry.type)
        if (!isToolId(id))
            return false
        const def = this.#modeDef()
        if (def?.instantBreak === true)
            return false
        const max = maxDurabilityFor(id)
        if (max == null)
            return false
        if (entry.durability == null)
            entry.durability = max
        const n = Math.max(1, Math.floor(Number(times) || 0) || 1)
        entry.durability = Math.max(0, (Number(entry.durability) || 0) - n)
        if (entry.durability > 0) {
            this.inventory?.bump?.()
            return true
        }
        // Se rompe: amount-- (las herramientas son de tope 1, pero genérico).
        if (entry.amount > 1) {
            entry.amount--
            entry.durability = maxDurabilityFor(id)
        } else {
            entry.type = BLOCKS.air
            entry.amount = 0
            entry.durability = undefined
        }
        this.inventory?.bump?.()
        try {
            globalThis.__mods?.api?.notify?.('tool:break', { itemId: id, player: this })
        } catch {}
        try { globalThis.__game?.shell?.commands?.pushLog?.(`¡${id} se ha roto!`) } catch {}
        return true
    }

    /** Host de granjas si el shell lo instaló (lectura defensiva). */
    #farms() {
        try {
            return globalThis.__game?.shell?.farms ?? null
        } catch {
            return null
        }
    }

    /***
     * @param {PlayerAction} action
     * @param {any} cursor tile Cord-like {x, y}
     * @param {{mined?: boolean, instantBreak?: boolean}} [opts]
     */
    do(action, cursor, opts = {}) {
        const tileOf = () => cursor
        const blockAt = () => {
            if (!this.map || !cursor)
                return null
            if (typeof this.map.getXY === 'function' && cursor.x != null && cursor.y != null)
                return this.map.getXY(Math.floor(cursor.x), Math.floor(cursor.y))
            return this.map.get(cursor)
        }
        const isBedrock = () => {
            try {
                return typeof this.map?.isBedrock === 'function' && this.map.isBedrock(cursor)
            } catch { return false }
        }
        switch (action) {
            case Player.Action.ATTACK: {
                const current = blockAt()
                const id = idOf(current)
                if (!current || id == null || id === 'air')
                    return false
                // El bedrock no se rompe: es la base irrompible del mundo.
                if (isBedrock())
                    return false
                if (!Number.isFinite(hardnessFor(id)))
                    return false
                this.lastSwingAt = performance.now()
                // Supervivencia: solo rompe la rotura completada por minería
                // (`mined`). Creativo (o sin facade instalada, compat con
                // stubs/arneses antiguos): instantáneo.
                const def = this.#modeDef()
                const instant = opts?.mined === true || opts?.instantBreak === true ||
                    def === null || def.instantBreak === true
                if (!instant)
                    return false
                // Hook cancelable de mods (antes de cualquier efecto): un mod
                // puede vetar la rotura poniendo ctx.cancelled = true.
                const breakCtx = {
                    cancelled: false, x: cursor.x, y: cursor.y,
                    blockId: id, player: this, map: this.map,
                }
                try { globalThis.__mods?.api?.notify?.('block:break:before', breakCtx) } catch {}
                if (breakCtx.cancelled)
                    return false
                // Cosecha (Etapa III-B, decisión documentada: ATTACK sobre la
                // etapa final madura, como romper el trigo de siempre). El
                // host de granjas entrega su tabla de drops, deja la labrada
                // y purga el registro; si no cosecha (inmaduro/sin registro/
                // bolsa llena), sigue la rotura normal de abajo.
                const farms = this.#farms()
                if (farms && typeof farms.harvestAt === 'function') {
                    try {
                        if (farms.harvestAt(Math.floor(cursor.x), Math.floor(cursor.y)))
                            return true
                    } catch {}
                }
                // Cofre: exige que TODO el contenido (más el propio cofre)
                // quepa en la bolsa; si no, el bloque queda intacto.
                const chest = !opts?.creativeFreeDrop
                    ? globalThis.__game?.shell?.chest : null
                if (id === 'cofre' && chest && typeof chest.canBreak === 'function') {
                    if (!chest.canBreak(cursor.x, cursor.y, this.inventory))
                        return false
                    chest.takeAll?.(cursor.x, cursor.y)
                }
                // Etapa IV-B: tolvas/conductos/clasificador/segadora y
                // máquinas (fabrica y las de mods vía stateAt) exigen que
                // buffer + bloque quepan en la bolsa; si no, el bloque
                // queda intacto y su contenido nunca queda huérfano
                // inaccesible en la persistencia (patrón cofre).
                if (!opts?.creativeFreeDrop) {
                    const autoBlock = globalThis.__game?.shell?.auto
                    const tx = Math.floor(cursor.x), ty = Math.floor(cursor.y)
                    if (autoBlock && typeof autoBlock.canBreak === 'function'
                        && (id === 'tolva' || id === 'conducto' || id === 'clasificador' || id === 'segadora')) {
                        if (!autoBlock.canBreak(tx, ty, this.inventory))
                            return false
                        autoBlock.takeAll?.(tx, ty)
                    }
                    const machines = globalThis.__game?.shell?.machines
                    if (machines && typeof machines.canBreak === 'function'
                        && (id === 'fabrica' || machines.stateAt?.(tx, ty))) {
                        if (!machines.canBreak(tx, ty, this.inventory))
                            return false
                        machines.takeAll?.(tx, ty)
                    }
                }
                const drop = dropFor(current)
                if (drop) {
                    // Carbón: ×1-2 determinista por coordenada (nunca al azar
                    // entre reintentos del mismo bloque).
                    if (id === 'carbon-mineral') {
                        const tx = Math.floor(cursor.x), ty = Math.floor(cursor.y)
                        drop.amount = 1 + (((tx * 374761393 + ty * 668265263) >>> 0) % 2)
                    }
                    if (!this.inventory.canFit(drop.type, drop.amount))
                        return false
                    // Entregado = añadido de verdad; la precomprobación
                    // canFit garantiza la entrega completa o nada.
                    this.inventory.add_item(drop.type, drop.amount)
                }
                this.map.set_map(cursor, BLOCKS.air)
                // Rotura completada: purga el cultivo afectado (si la planta o
                // su labrada se rompieron sin cosechar) y desgasta 1 uso de la
                // herramienta en mano. Ambos defensivos.
                try {
                    farms?.onBlockBroken?.(Math.floor(cursor.x), Math.floor(cursor.y), id)
                } catch {}
                try { this.consumeUse(this.hand) } catch {}
                try {
                    globalThis.__mods?.api?.notify?.('block:break:after', {
                        x: cursor.x, y: cursor.y, blockId: id,
                        player: this, map: this.map, drop,
                    })
                } catch {}
                return true
            }
            case Player.Action.INTERACT: {
                // El resultado de crafting es una vista derivada: no se puede
                // colocar directamente (duplicaba bloques gratis).
                if (!cursor || this.inventory.crafting?.includes(this.hand))
                    return false
                if (!this.hand || this.hand.type == BLOCKS.air || idOf(this.hand.type) === 'air')
                    return false
                if (isBedrock())
                    return false
                const target = blockAt()
                const targetId = idOf(target)
                const iTx = Math.floor(cursor.x), iTy = Math.floor(cursor.y)
                // Labrar (Etapa III-B): azada en mano sobre pasto/tierra →
                // labrada (húmeda si hay agua adyacente). Instantáneo, coste
                // 1 de durabilidad. Con host de granjas delega en él; sin host
                // (pre-integración) aplica la misma conversión aquí.
                if (idOf(this.hand.type) === 'azada' &&
                    (targetId === 'pasto' || targetId === 'tierra' || targetId === 'grass')) {
                    this.lastSwingAt = performance.now()
                    const farms = this.#farms()
                    if (farms && typeof farms.tillAt === 'function') {
                        try { return farms.tillAt(iTx, iTy) === true } catch { return false }
                    }
                    const soil = BLOCKS[soilBlockIdFor(this.map, iTx, iTy)]
                    if (!soil)
                        return false
                    this.map.set_map(tileOf(), soil)
                    try { this.consumeUse(this.hand) } catch {}
                    return true
                }
                // Sembrar: semilla en mano sobre labrada → etapa 0 ENCIMA de
                // la labrada (consume 1 semilla, lo hace el host). La planta
                // es atravesable: no aplica el veto de solape de abajo.
                if (isSoilId(targetId)) {
                    const def = cropForSeed(idOf(this.hand.type))
                    if (!def)
                        return false
                    this.lastSwingAt = performance.now()
                    const farms = this.#farms()
                    if (!farms || typeof farms.plantAt !== 'function')
                        return false
                    try { return farms.plantAt(iTx, iTy, def) === true } catch { return false }
                }
                if (targetId !== 'air')
                    return false
                const tx = iTx, ty = iTy
                const px = this.position.x, py = this.position.y
                const sx = this.size.x, sy = this.size.y
                if (tx < px + sx && tx + 1 > px && ty < py + sy && ty + 1 > py)
                    return false
                this.lastSwingAt = performance.now()
                // Hook cancelable de mods, antes de consumir el ítem.
                const placeCtx = {
                    cancelled: false, x: tx, y: ty,
                    type: this.hand.type, blockId: idOf(this.hand.type),
                    player: this, map: this.map,
                }
                try { globalThis.__mods?.api?.notify?.('block:place:before', placeCtx) } catch {}
                if (placeCtx.cancelled)
                    return false
                this.map.set_map(tileOf(), this.hand.type)
                this.hand.amount--
                if (this.hand.amount == 0)
                    this.hand.type = BLOCKS.air
                try {
                    globalThis.__mods?.api?.notify?.('block:place:after', {
                        x: tx, y: ty, type: placeCtx.type,
                        blockId: placeCtx.blockId, player: this, map: this.map,
                    })
                } catch {}
                return true
            }
        }
        return false
    }
}
