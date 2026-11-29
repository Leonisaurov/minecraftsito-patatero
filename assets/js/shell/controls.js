"use strict"

import { keys } from '../inputs.js'

export const ACTIONS = Object.freeze({
    UP: 'w',
    DOWN: 's',
    LEFT: 'a',
    RIGHT: 'd',
    INTERACT: ' ',
    INVENTORY: 'e',
})

/** Limpia el estado de teclas compartido con inputs.js (no añade listeners). */
export function clear_pressed() {
    for (const key of Object.keys(keys))
        delete keys[key]
}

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
