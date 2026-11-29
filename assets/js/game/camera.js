"use strict"
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { ctx, draw_image, normalize } from "../canvas.js"
import { Cord } from "../ui/measures/cord.js"
import { Entity } from "./entity.js"
import { mouse } from "../inputs.js"

import { LinearLayout } from '../ui/LinearLayout.js'
import { TextView } from '../ui/TextView.js'
import { ImageView } from '../ui/ImageView.js'
import { C_PERCENTAGE, C_pXRATIO, C_RATIO, C_SUB, C_SUM, C_XRATIO, C_YRATIO, CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { ALIGN, ORIENTATION } from "../ui/View.js"
import { Cord4 } from "../ui/measures/cord4.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import { Player } from "./player.js"

const ATTACK_COOLDOWN_MS = 220
let lastAttackAt = -Infinity

/**
 * Único punto de ataque: comparten cooldown el clic izquierdo (camera.click) y
 * el teclado/táctil (game.js). Así no hace falta tocar player.js ni duplicar
 * temporizadores. Devuelve true sólo cuando se ejecutó la acción.
 */
export function tryAttack(player, tile) {
    if (!player || typeof player.do !== 'function' || !tile)
        return false
    const now = globalThis.performance?.now?.() ?? Date.now()
    if (now - lastAttackAt < ATTACK_COOLDOWN_MS)
        return false
    lastAttackAt = now
    player.do(Player.Action.ATTACK, tile)
    return true
}

export class Camera extends Entity {
    constructor({ world, player, tiles }) {
        super()
        this.map = world.map
        this.entities = world.entities
        this.player = player
        this.tiles = tiles
        this.selected_tile = new Cord(0, 26)
        this.tile_offset = Math.floor(tiles / 2)

        // Seguimiento crítico sin velocidad: α = 1 - e^(-dt/τ). Sin muelle, sin rebote.
        this.follow_tau = 0.14
        this.snap_distance = 0.02

        this.ui = []
        const position_layout = new LinearLayout({
            size: new Cord(
                CONTAINER_REFERENCE.MATCH_PARENT,
                CONTAINER_REFERENCE.MATCH_PARENT,
            ),
            align: [ALIGN.BOTTOM, ALIGN.RIGHT],
            padding: new Cord4(0, 0, 120, 300),
        })
        this.position_ui = new TextView({
            bgcolor: '#000000aa',
            text: this.player.position.toString(),
            textProperties: {
                color: 'ghostwhite',
                font_size: 25,
            },
            size: new Cord(
                CONTAINER_REFERENCE.WRAP_CONTENT,
                C_SUM(CONTAINER_REFERENCE.WRAP_CONTENT, 3),
            ),
            padding: 8,
        })
        position_layout.addView(this.position_ui)
        this.ui.push(position_layout)
        this.ui.push(this.player.inventory.hotbar)
        this.ui.push(this.player.inventory.main)
    }

    draw() {
        ctx.save()
        ctx.beginPath()
        ctx.rect(this.offset.x, this.offset.y, this.size, this.size)
        ctx.clip()

        normalize(this.offset.x, this.offset.y, this.tile_size, this.tile_size)
        ctx.save()

        const px = this.position.x
        if (px < 0) {
            let p = -px % 1
            if (p == 0)
                ctx.translate(0, this.position.y % 1)
            else
                ctx.translate(p - 1, this.position.y % 1)
        } else
            ctx.translate(-px % 1, this.position.y % 1)
        const rx = Math.floor(px)
        const ry = Math.floor(this.position.y)
        for (let y = -1; y <= this.tiles; y++) {
            for (let x = -1; x <= this.tiles; x++) {
                const block_position = new Cord(rx + x - this.tile_offset, ry - y + this.tile_offset)
                draw_image(this.map.get(block_position), x, y, 1, 1)
                if (this.selected_tile.x != block_position.x || this.selected_tile.y != block_position.y)
                    continue
                ctx.strokeStyle = 'firebrick'
                ctx.lineWidth = 0.03
                ctx.strokeRect(x, y, 1, 1)
            }
        }
        ctx.restore()

        for (const entity of this.entities) {
            const px = -this.position.x + this.tile_offset + entity.position.x
            const py = this.position.y - entity.position.y + this.tile_offset
            ctx.translate(px, py)
            entity.draw(this.tile_size)
            ctx.translate(-px, -py)
        }

        ctx.restore()

        this.position_ui.set_text(this.player.position.toString(2))
        for (const layout of this.ui) {
            layout.draw()
        }
        draw_image(UI_GRAPHICS.crosshair, mouse.x - 12.5, mouse.y - 12.5, 25, 25)
    }

    update(dt) {
        // Lerp exponencial independiente del framerate: monotonico, sin overshoot.
        const px = this.player.position.x
        const py = this.player.position.y
        const alpha = 1 - Math.exp(-dt / this.follow_tau)
        this.position.x += (px - this.position.x) * alpha
        this.position.y += (py - this.position.y) * alpha
        if (Math.abs(px - this.position.x) < this.snap_distance)
            this.position.x = px
        if (Math.abs(py - this.position.y) < this.snap_distance)
            this.position.y = py

        let sx = (mouse.x - this.offset.x) / this.tile_size - 2 + this.position.x
        if (sx < px)
            this.player.look_left = true
        else if (sx > px + 1)
            this.player.look_left = false
        if (sx < px - 0.70)
            sx = px - 0.70
        else if (sx > px + 1.5)
            sx = px + 1.5
        this.selected_tile.x = Math.floor(sx)

        let sy = -(mouse.y - this.offset.y) / this.tile_size + 3 + this.position.y
        if (sy < py - 1)
            sy = py - 1
        else if (sy > py + 1)
            sy = py + 1
        this.selected_tile.y = Math.floor(sy)
    }

    resize(canvas) {
        this.size = Math.min(canvas.width, canvas.height)
        this.tile_size = this.size / this.tiles
        this.offset = new Cord((canvas.width - this.size) / 2, (canvas.height - this.size) / 2)
        for (const layout of this.ui) {
            layout.resize(canvas)
        }
    }

    click(click) {
        for (let i = this.ui.length - 1; i >= 0; i--) {
            const ui = this.ui[i]
            const clicked = ui.click(click)
            if (clicked) return
        }
        tryAttack(this.player, this.selected_tile)
    }
}
