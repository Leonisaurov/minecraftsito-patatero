"use strict"

let device = null
export const set_device = d => device = d

export const ACTIONS = Object.freeze({
    UP: 'UP',
    DOWN: 'DOWN',
    LEFT: 'LEFT',
    RIGHT: 'RIGHT',
    INTERACT: 'INTERACT',
})

document.addEventListener('keydown', ev => {
    if (ev.repeat)
        return
    switch (ev.code) {
        case 'Space':
            device.move(ACTIONS.INTERACT)
            break;
        case 'ArrowUp':
            device.move(ACTIONS.UP)
            break;
        case 'ArrowDown':
            device.move(ACTIONS.DOWN)
            break;
        case 'ArrowLeft':
            device.move(ACTIONS.LEFT)
            break;
        case 'ArrowRight':
            device.move(ACTIONS.RIGHT)
            break;
    }
})
