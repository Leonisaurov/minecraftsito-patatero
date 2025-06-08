"use strict"

let device = null
export const set_device = d => device = d

export const ACTIONS = Object.freeze({
    UP: 'UP',
    DOWN: 'DOWN',
    LEFT: 'LEFT',
    RIGHT: 'RIGHT',
    INTERACT: 'INTERACT',
    OPEN_INVENTORY: 'OPEN_INVENTORY',
})

document.addEventListener('keydown', ev => {
    if (ev.repeat)
        return
    switch (ev.key) {
        case ' ':
        case 'Enter':
            device.move(ACTIONS.INTERACT)
            break;
        case 'w':
        case 'ArrowUp':
            device.move(ACTIONS.UP)
            break;
        case 's':
        case 'ArrowDown':
            device.move(ACTIONS.DOWN)
            break;
        case 'a':
        case 'ArrowLeft':
            device.move(ACTIONS.LEFT)
            break;
        case 'd':
        case 'ArrowRight':
            device.move(ACTIONS.RIGHT)
            break;
        case 'e':
            device.move(ACTIONS.OPEN_INVENTORY)
            break;
    }
})
