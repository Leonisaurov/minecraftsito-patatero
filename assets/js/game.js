"use strict"

import { setUpdate, ctx, canvas } from './canvas.js'
import { set_device } from './controls.js'
import { World } from './world.js'

const world = new World(5)
set_device(world.player)

const upload = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.offsetWidth, canvas.offsetHeight * 2)

    world.draw()
}

setUpdate(upload)
