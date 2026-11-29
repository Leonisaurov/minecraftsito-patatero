"use strict"

import { setUpdate, ctx, canvas, notify_resize, notify_click, rawDt, lastDt } from './canvas.js'
import { keys, mouse, keyUp, keyDown } from './inputs.js'
import { ACTIONS, ATTACK_KEY, is_pressed } from './shell/controls.js'
import { BLOCKS } from './graphics/game_assets.js'
import { api as modsApi } from './mods/api.js'
import { Camera, tryAttack } from './game/camera.js'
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

// Un único contexto mutable por frame: los hooks reciben siempre el mismo
// objeto; sólo se reescriben sus campos (ni un objeto nuevo por frame).
const frameCtx = {
    dt: 0,
    phase: 'before',
    world, map, player, camera, keys, mouse, ctx, canvas,
}

// Boot se awaits en el entry HTML, pero el bridge puede sustituirse en un arnés;
// resolverlo en cada notify cuesta una propiedad y mantiene un único api.
const apiForHooks = () => globalThis.__mods?.api ?? modsApi
const notifyHooks = name => {
    const api = apiForHooks()
    if (api && typeof api.notify === 'function')
        api.notify(name, frameCtx)
    // api.notify ya captura y deduplica los fallos de cada hook.
}

const draw = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    camera.draw(map)
}

const a = Cord.empty()
const update = dt => {
    frameCtx.dt = dt
    frameCtx.phase = 'before'
    notifyHooks('player:beforeUpdate')
    notifyHooks('frame')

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
    if (keys.mouseLeft || is_pressed(ATTACK_KEY)) {
        const commands = globalThis.__commands
        if (!commands?.isOpen && !player.is_inventory_open &&
            !player.inventory?.is_inventory_open)
            tryAttack(player, camera.selected_tile)
    }
    if (keys.mouseRight) {
        player.do(Player.Action.INTERACT, camera.selected_tile)
    }
    player.applyForce(a)

    world.update(dt)
    notifyHooks('player:update')
    camera.update(dt)
    notifyHooks('camera:update')
    draw()
    frameCtx.phase = 'after'
    notifyHooks('frame')
}

keyUp(ACTIONS.INVENTORY, () => {
    player.is_inventory_open = !player.is_inventory_open
})

// Salto como IMPULSO en el flanco de la tecla, no como aceleración de un frame:
// antes a 30 fps o tras un stall el salto llegaba a 15 u/s y subía ~4 teselas.
keyDown(ACTIONS.INTERACT, () => {
    if (!player.can_jump || globalThis.__commands?.isOpen || player.is_inventory_open)
        return
    player.velocity.y = 8.5
    player.can_jump = false
})
// Soltar antes del ápice acorta el salto (jump-cut), como en un platformer.
keyUp(ACTIONS.INTERACT, () => {
    if (player.velocity.y > 0)
        player.velocity.y *= 0.5
})

// Dueño del hook de depuración: installShell publica su facade en `hook.shell`
// a través de globals.js, pero nunca sustituye ni limpia este objeto.
const GAME_OWNER = Symbol('mcp.game.globals')

// Hook de depuracion: datos copiados y un slot `shell` que installShell rellena.
// No se congela porque el shell necesita publicar su facade aquí.
const hook = {
    shell: null,
    // Mismo objeto que reciben los hooks: observable sin asignar por frame.
    frame: frameCtx,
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
