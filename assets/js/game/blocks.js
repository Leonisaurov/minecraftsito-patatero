"use strict"

// Bloques decorativos que se atraviesan por completo. No son aire (se pueden
// romper, guardar y dibujar), pero NO ofrecen pared ni suelo al jugador.
const PASSABLE = new Set([
    'air',
    'agua',
    'flor',
    'cat-flower',
    'trigo',
    'trigo-2',
    'trigo-3',
    'trigo-4',
])

export const idOf = graphic => graphic?.id ?? graphic?.name

/**
 * @param {any} graphic bloque devuelto por Map.get
 * @returns {boolean} true si detiene al jugador
 */
export function isSolidBlock(graphic) {
    if (graphic == null)
        return false
    const id = idOf(graphic)
    return id != null && !PASSABLE.has(id)
}

/**
 * ¿Sólido en (x, y) sin asignar un Cord por consulta? La física consulta
 * decenas de celdas por sub-step (hasta 6 sub-steps/frame): cada `new Cord`
 * era basura garantizada en el hot path. Un mapa stub sin getXY cae a get()
 * con un objeto plano (solo en arneses, nunca en el juego).
 */
export function isSolidAt(map, x, y) {
    if (!map)
        return false
    const block = typeof map.getXY === 'function'
        ? map.getXY(x, y)
        : map.get?.({ x, y })
    return isSolidBlock(block)
}

export default isSolidBlock
