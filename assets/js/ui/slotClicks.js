"use strict"

/**
 * Registro ligero de ranuras con clic derecho. Las ranuras se DIBUJAN en el
 * canvas (no son DOM), así que el evento `click` del canvas sólo entrega el
 * botón primario. inputs.js Publica aquí el mousedown derecho y este módulo
 * hace el hit-test sobre las vistas visibles (mismo rect que `View.click`).
 */
const slots = []

/** Apunta una ranura; devuelve la baja. El orden de registro es el de pinchado. */
export function registerRightClick(view, callback) {
    const entry = { view, callback }
    slots.push(entry)
    return () => {
        const i = slots.indexOf(entry)
        if (i >= 0)
            slots.splice(i, 1)
    }
}

const visible = view => {
    for (let v = view; v; v = v.father)
        if (v.visibility !== 'VISIBLE')
            return false
    return true
}

/** Despacha a la ranura visible bajo (x,y). Devuelve true si alguien consumió. */
export function dispatchRightClick(x, y) {
    for (let i = slots.length - 1; i >= 0; i--) {
        const { view, callback } = slots[i]
        if (typeof callback !== 'function' || !visible(view))
            continue
        const { x: vx, y: vy } = view.position
        if (x >= vx && x <= vx + view.size.x && y >= vy && y <= vy + view.size.y) {
            callback(view)
            return true
        }
    }
    return false
}
