"use strict"

import { keys, keyDown, clearKeys } from '../inputs.js'

/**
 * Vocabulario canónico de acciones. Los valores son las teclas que ya usaba
 * `game.js` ('a', 'd', 'w', 's', ' ', 'e'), para que el juego y el shell táctil
 * compartan un único nombre por acción.
 */
export const ACTIONS = Object.freeze({
    UP: 'w',
    DOWN: 's',
    LEFT: 'a',
    RIGHT: 'd',
    INTERACT: ' ',
    INVENTORY: 'e',
})

// Ataque: tecla propia, NO miembro de ACTIONS (el gate exige ese JSON exacto).
export const ATTACK_KEY = 'f'

/** Alias de teclado por acción; incluye las flechas que ya aceptaba la base. */
const ACTION_KEYS = Object.freeze({
    [ACTIONS.UP]: ['w', 'ArrowUp'],
    [ACTIONS.DOWN]: ['s', 'ArrowDown'],
    [ACTIONS.LEFT]: ['a', 'ArrowLeft'],
    [ACTIONS.RIGHT]: ['d', 'ArrowRight'],
    [ACTIONS.INTERACT]: [' '],
    [ACTIONS.INVENTORY]: ['e'],
    [ATTACK_KEY]: [ATTACK_KEY],
})

const held = new Set()
let device = null

/** Dispositivo táctil opcional que recibe `move(action)` al pulsar una tecla. */
export const set_device = d => { device = d }

/** Verdadero si la acción está pulsada por teclado o retenida por el D-pad. */
export const is_pressed = action =>
    held.has(action) || (ACTION_KEYS[action] ?? []).some(key => !!keys[key])

/** Mantiene una acción pulsada mientras el dedo está sobre un botón táctil. */
export const set_hold = (action, on) => {
    if (on)
        held.add(action)
    else
        held.delete(action)
}

/** Suelta teclado y D-pad a la vez; inputs.js es dueño del estado compartido. */
export function clear_pressed() {
    held.clear()
    clearKeys()
}

// Sin listeners propios: sólo callbacks sobre el estado que publica inputs.js.
for (const [action, keyList] of Object.entries(ACTION_KEYS))
    for (const key of keyList)
        keyDown(key, () => device?.move?.(action))

function isTouchDevice() {
    if (globalThis.navigator?.maxTouchPoints > 0)
        return true
    try { return globalThis.matchMedia?.('(pointer: coarse)').matches === true } catch {}
    return false
}

/**
 * Botones táctiles: sintetizan keydown/keyup para que inputs.js siga siendo el
 * único propietario de los listeners de teclado.
 */
export function installTouchControls(options = {}) {
    const mode = typeof options.mode === 'string' ? options.mode : 'auto'
    const enabled = mode === 'on' || (mode === 'auto' && isTouchDevice())
    if (!enabled || typeof document === 'undefined')
        return () => {}

    const root = document.createElement('div')
    root.id = 'mcp-touch-controls'
    root.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:20;display:flex;gap:6px;pointer-events:none;user-select:none;touch-action:none;'
    const definitions = [
        ['◀', ACTIONS.LEFT],
        ['▲', ACTIONS.UP],
        ['▼', ACTIONS.DOWN],
        ['▶', ACTIONS.RIGHT],
        ['✋', ACTIONS.INTERACT],
        ['🎒', ACTIONS.INVENTORY],
        ['⛏', ATTACK_KEY],
    ]
    const cleanup = []
    for (const [label, key] of definitions) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = label
        button.tabIndex = -1
        button.setAttribute('aria-label', `Tecla ${key === ' ' ? 'espacio' : key}`)
        button.style.cssText = 'pointer-events:auto;width:48px;height:48px;border:2px solid #fff8;border-radius:10px;background:#111a;color:#fff;font-size:20px;touch-action:none;'
        const down = ev => {
            ev.preventDefault()
            try {
                document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
            } catch {}
        }
        const up = ev => {
            ev.preventDefault()
            try {
                document.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
            } catch {}
        }
        button.addEventListener('pointerdown', down)
        button.addEventListener('pointerup', up)
        button.addEventListener('pointercancel', up)
        button.addEventListener('pointerleave', up)
        root.appendChild(button)
        cleanup.push(() => {
            button.removeEventListener('pointerdown', down)
            button.removeEventListener('pointerup', up)
            button.removeEventListener('pointercancel', up)
            button.removeEventListener('pointerleave', up)
        })
    }
    document.body.appendChild(root)
    return () => {
        for (const stop of cleanup)
            stop()
        root.remove()
    }
}

export default installTouchControls
