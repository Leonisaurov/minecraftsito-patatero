"use strict"
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { ctx, draw_image, normalize } from "../canvas.js"
import { Cord } from "../ui/measures/cord.js"
import { Entity } from "./entity.js"
import { idOf } from "./blocks.js"
import { mouse } from "../inputs.js"

import { LinearLayout } from '../ui/LinearLayout.js'
import { TextView } from '../ui/TextView.js'
import { ImageView } from '../ui/ImageView.js'
import { C_PERCENTAGE, C_pXRATIO, C_RATIO, C_SUB, C_SUM, C_XRATIO, C_YRATIO, CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { ALIGN, ORIENTATION, VISIBILITY } from "../ui/View.js"
import { Cord4 } from "../ui/measures/cord4.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import { Player } from "./player.js"

const ATTACK_COOLDOWN_MS = 220
const INTERACT_COOLDOWN_MS = 220
let lastAttackAt = -Infinity
let lastInteractAt = -Infinity
const drawFailedViews = new WeakSet()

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

/** INTERACT con flanco/cooldown: el botón derecho mantenido no repetía la acción. */
export function tryInteract(player, tile) {
    if (!player || typeof player.do !== 'function' || !tile)
        return false
    const now = globalThis.performance?.now?.() ?? Date.now()
    if (now - lastInteractAt < INTERACT_COOLDOWN_MS)
        return false
    lastInteractAt = now
    player.do(Player.Action.INTERACT, tile)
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
        // Es sólo una etiqueta de coordenadas: no consume clics. La semántica
        // de View/LinearLayout (hojas y contenedores sin on_click dejan pasar
        // el clic) hace innecesario el parche position_layout.click de antes.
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
                const bx = rx + x - this.tile_offset
                const by = ry - y + this.tile_offset
                const block = this.map.getXY(bx, by)
                // El aire no blitea nada: su PNG es transparente y gastaba
                // fill-rate en ~49 teselas/frame. Comparar por id (no por
                // identidad): un generador de mod puede devolver el def del
                // registro {id:'air'}, no el gráfico de BLOCKS.
                if (idOf(block) !== 'air')
                    draw_image(block, x, y, 1, 1)
                if (this.selected_tile.x != bx || this.selected_tile.y != by)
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
            // Una vista que lanza al dibujar (p. ej. un HUD de mod) no debe
            // romper el frame entero: se avisa una sola vez por vista.
            try {
                layout.draw()
            } catch (err) {
                if (!drawFailedViews.has(layout)) {
                    drawFailedViews.add(layout)
                    console.warn('[camera] vista que falla al dibujar:', err)
                }
            }
        }
    }

    /**
     * La crosshair se dibuja el ÚLTIMO, después del overlay del shell, para que
     * siga viéndose encima del menú creativo, la consola o el horno.
     */
    drawCrosshair() {
        draw_image(UI_GRAPHICS.crosshair, mouse.x - 12.5, mouse.y - 12.5, 25, 25)
    }

    /**
     * Tile apuntado desde una posición de canvas. Lo usa update() para la
     * crosshair y click() para atacar: así un tap no ataca con el tile del
     * frame anterior (M-04).
     */
    tileAt(x, y) {
        const p = this.player
        const pcx = p.position.x + p.size.x / 2
        let sx = (x - this.offset.x) / this.tile_size - 2 + this.position.x
        if (sx < pcx)
            p.look_left = true
        else if (sx > pcx + 1)
            p.look_left = false
        // Alcance generoso: a media tesela o en pleno salto se debe poder
        // seleccionar bloques por encima/debajo del cuerpo, no sólo el de al lado.
        if (sx < pcx - 2)
            sx = pcx - 2
        else if (sx > pcx + 2.5)
            sx = pcx + 2.5
        let sy = -(y - this.offset.y) / this.tile_size + 3 + this.position.y
        if (sy < p.position.y - 2.5)
            sy = p.position.y - 2.5
        else if (sy > p.position.y + 3)
            sy = p.position.y + 3
        return new Cord(Math.floor(sx), Math.floor(sy))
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

        // Con una UI modal encima la mira queda congelada: mover el cursor
        // sobre el menú no re-apunta el tile ni gira al jugador.
        if (globalThis.__game?.isUiBlocking?.())
            return
        const tile = this.tileAt(mouse.x, mouse.y)
        this.selected_tile.x = tile.x
        this.selected_tile.y = tile.y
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
        if (!globalThis.__game?.isUiBlocking?.())
            tryAttack(this.player, this.tileAt(click.x, click.y))
    }

    /**
     * ¿Hay una vista interactiva (p. ej. la hotbar) bajo el puntero? El ataque
     * del bucle va por `keys.mouseLeft`, no por el evento click, así que hacía
     * falta esta comprobación para que seleccionar un slot no rompa/coloque.
     */
    uiAt(click) {
        if (!click)
            return false
        const walk = view => {
            if (!view || view.visibility !== VISIBILITY.VISIBLE)
                return false
            if (typeof view.on_click === 'function' && view.contains?.(click.x, click.y))
                return true
            for (const child of (view.views ?? []))
                if (walk(child))
                    return true
            return false
        }
        for (let i = this.ui.length - 1; i >= 0; i--)
            if (walk(this.ui[i]))
                return true
        return false
    }
}
