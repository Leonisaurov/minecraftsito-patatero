"use strict"

import { setUpdate, ctx, canvas, notify_resize, notify_click, rawDt, lastDt } from './canvas.js'
import { keys, keyUp } from './inputs.js'
import { ACTIONS, is_pressed } from './shell/controls.js'
import { BLOCKS } from './graphics/game_assets.js'
import { Camera } from './game/camera.js'
import { Map } from './game/map.js'
import { Player } from './game/player.js'
import { World } from './game/world.js'
import { Cord } from './ui/measures/cord.js'
import { VISIBILITY } from './ui/View.js'
import { installShell, resolveWorld } from './shell/game-shell.js'
import { publishGlobals } from './shell/globals.js'

// La semilla del mundo se resuelve ANTES de construir el Map: el terreno se
// genera con la semilla guardada (mundo-xxxx), no con el literal por defecto.
const session = resolveWorld('sample-world')
const map = new Map(session.seed)
const player = new Player(map)

const world = new World(map, player)
const camera = new Camera({
    world,
    player,
    tiles: 5,
})
camera.position.x = player.position.x
camera.position.y = player.position.y
notify_resize(camera)
notify_click(camera)

const draw = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    camera.draw(map)
}

const a = Cord.empty()
const update = dt => {
    a.x = 0
    a.y = 0
    if (is_pressed(ACTIONS.LEFT)) {
        player.look_left = true
        a.x = -10
    }
    if (is_pressed(ACTIONS.RIGHT)) {
        player.look_left = false
        a.x = 10
    }
    if (is_pressed(ACTIONS.INTERACT)) {
        if (player.can_jump) {
            a.y = 600
            player.can_jump = false
        }
    }
    if (keys.mouseLeft) {
        // player.do(Player.Action.ATTACK, camera.selected_tile)
    }
    if (keys.mouseRight) {
        player.do(Player.Action.INTERACT, camera.selected_tile)
    }
    player.applyForce(a)

    world.update(dt)
    camera.update(dt)
    draw()
}

keyUp(ACTIONS.INVENTORY, () => {
    player.is_inventory_open = !player.is_inventory_open
})

// Dueño del hook de depuración: installShell publica su facade en `hook.shell`
// a través de globals.js, pero nunca sustituye ni limpia este objeto.
const GAME_OWNER = Symbol('mcp.game.globals')

// Hook de depuracion: datos copiados y un slot `shell` que installShell rellena.
// No se congela porque el shell necesita publicar su facade aquí.
const hook = {
    shell: null,
    snapshot() {
        return {
            t: performance.now(),
            player: {
                x: player.position.x,
                y: player.position.y,
                vx: player.velocity.x,
                vy: player.velocity.y,
                can_jump: player.can_jump,
            },
            camera: { x: camera.position.x, y: camera.position.y },
            selected: { x: camera.selected_tile.x, y: camera.selected_tile.y },
        }
    },
    solid(x, y) {
        return map.get(new Cord(x, y)) != BLOCKS.air
    },
    place(x, y) {
        const type = player.hand && player.hand.type != BLOCKS.air
            ? player.hand.type
            : BLOCKS.tierra
        map.set_map(new Cord(x, y), type)
        return true
    },
    setSolid(x, y, is_solid) {
        map.set_map(new Cord(x, y), is_solid ? BLOCKS.tierra : BLOCKS.air)
        return !!is_solid
    },
    debug() {
        return {
            rawDt,
            lastDt,
            // Semilla con la que se construyó el Map de esta partida.
            seed: session.seed,
            worldId: session.worldId,
            stats: { ...world.stats },
            tiles: camera.tiles,
            snapshot: hook.snapshot(),
        }
    },
}
publishGlobals({ __game: hook }, GAME_OWNER)

await installShell({
    map, player, world, camera,
    worldId: session.worldId,
    seed: session.seed,
})

await setUpdate(update)
