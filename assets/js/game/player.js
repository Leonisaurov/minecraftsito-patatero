import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { ctx, draw_image } from "../canvas.js";
import { Inventory, INVENTORY_SIZE } from "./inventory.js";
import { Cord } from "../ui/measures/cord.js";
import { Entity } from "./entity.js";
import { VISIBILITY } from "../ui/View.js";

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
        this.hand.type = BLOCKS.tronco
        this.hand.amount = 10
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
        ctx.fillStyle = '#333333bb'
        ctx.fillRect(1/8, 5/8, 1/8, 1/8);
        if (this.hand != null)
            draw_image(this.hand.type, 1/8, 5/8, 1/8, 1/8);
    }

    /***
     * @param {PlayerAction} action 
     */
    do(action, cursor) {
        switch (action) {
            case Player.Action.ATTACK: {
                const current = this.map.get(cursor)
                if (current == BLOCKS.air)
                    break
                // El bedrock no se rompe: es la base irrompible del mundo.
                if (typeof this.map.isBedrock === 'function' && this.map.isBedrock(cursor))
                    break
                if (!WHEAT.has(current) || current === RIPE_WHEAT)
                    this.inventory.add_item(current)
                this.map.set_map(cursor, BLOCKS.air)
                break
            }
            case Player.Action.INTERACT:
                // El resultado de crafting es una vista derivada: no se puede
                // colocar directamente (duplicaba bloques gratis).
                if (this.inventory.crafting?.includes(this.hand))
                    break
                if (this.hand.type != BLOCKS.air && this.map.get(cursor) == BLOCKS.air) {
                    this.map.set_map(cursor, this.hand.type)
                    this.hand.amount--
                    if (this.hand.amount == 0) {
                        this.hand.type = BLOCKS.air
                    }
                }
                break
        }
    }
}
