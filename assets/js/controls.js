"use strict"

/**
 * Adaptación de la API táctil del rewrite a la base del usuario.
 *
 * No registra listeners de teclado/ratón propios: reutiliza los callbacks de
 * `inputs.js` y lee su estado, de modo que escribir en un campo de texto
 * (protegido en `inputs.js`) nunca active una acción de juego.
 */

import { keys, keyDown, clearKeys } from "./inputs.js"

export const ACTIONS = Object.freeze({
    UP: 'UP',
    DOWN: 'DOWN',
    LEFT: 'LEFT',
    RIGHT: 'RIGHT',
    INTERACT: 'INTERACT',
    OPEN_INVENTORY: 'OPEN_INVENTORY',
})

const KEY_ACTIONS = Object.freeze({
    ' ': ACTIONS.INTERACT,
    'Enter': ACTIONS.INTERACT,
    'w': ACTIONS.UP,
    'ArrowUp': ACTIONS.UP,
    's': ACTIONS.DOWN,
    'ArrowDown': ACTIONS.DOWN,
    'a': ACTIONS.LEFT,
    'ArrowLeft': ACTIONS.LEFT,
    'd': ACTIONS.RIGHT,
    'ArrowRight': ACTIONS.RIGHT,
    'e': ACTIONS.OPEN_INVENTORY,
})

const held = new Set()
let device = null

/** Dispositivo táctil (D-pad) que recibe `move(action)` al pulsar una tecla. */
export const set_device = d => { device = d }

/** Verdadero si la acción está pulsada por teclado o por el D-pad táctil. */
export const is_pressed = action =>
    held.has(action) || Object.keys(KEY_ACTIONS).some(
        key => KEY_ACTIONS[key] === action && !!keys[key],
    )

/** Mantiene una acción pulsada mientras el dedo está sobre un botón táctil. */
export const set_hold = (action, on) => {
    if (on)
        held.add(action)
    else
        held.delete(action)
}

/** Suelta teclado y D-pad a la vez. */
export function clear_pressed() {
    held.clear()
    clearKeys()
}

for (const [key, action] of Object.entries(KEY_ACTIONS))
    keyDown(key, () => device?.move?.(action))

window.addEventListener('blur', clear_pressed)
