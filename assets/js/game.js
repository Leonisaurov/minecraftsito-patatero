"use strict"

import { setUpdate, ctx, canvas, notify_resize, notify_click } from './canvas.js'
import { keys, keyUp } from './inputs.js'
import { Camera } from './game/camera.js'
import { Map } from './game/map.js'
import { Player } from './game/player.js'
import { World } from './game/world.js'
import { Cord } from './ui/measures/cord.js'
import { VISIBILITY } from './ui/View.js'

const map = new Map()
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
    if (keys.a || keys.ArrowLeft) {
        player.look_left = true
        a.x = -10
    }
    if (keys.d || keys.ArrowRight) {
        player.look_left = false
        a.x = 10
    }
    if(keys[' ']) {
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

keyUp('e', () => {
    player.is_inventory_open = !player.is_inventory_open
})

await setUpdate(update)
