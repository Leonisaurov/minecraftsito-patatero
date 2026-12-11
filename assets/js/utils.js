/***
 * @returns {'object'|'Array'|'number'|'string'|'bool'|'function'|'Set'|'Cord'|'Cord4'|'TextViewProperties'|null}
 */
export const gettype = e => {
    if (e === null || e === undefined)
        return e
    const t = typeof e
    if (t == 'symbol')
        return e
    if (t != 'object')
        return t
    if (e.constructor.name == 'Object')
        return 'object'
    return e.constructor.name
}

/** `toString` legible para bloques/items con `name` (logs y mapa). */
export const makeBlockToString = () => function () { return String(this.name ?? '') }

// Formatos de coordenada canónicos. La clave de map.cords es `(x, y)` (la que
// produce Cord.toString) y edits.js también acepta `x:y`. Antes había DOS
// parsers (map.js y edits.js) con regexes divergentes: la unificación usa el
// superconjunto tolerante (espacios opcionales, redondeo de {x,y}).
export const COLON_COORD = /^\s*(-?\d+)\s*:\s*(-?\d+)\s*$/
export const PAREN_COORD = /^\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*$/

/**
 * Acepta un {x, y} (redondeado a entero), la clave `(x, y)` y el formato
 * `x:y`. Devuelve `{x, y}` enteros o null. Única implementación compartida
 * por game/map.js y shell/edits.js.
 */
export function parseCoord(value) {
    if (value && typeof value === 'object' &&
        Number.isFinite(value.x) && Number.isFinite(value.y))
        return { x: Math.round(value.x), y: Math.round(value.y) }
    const text = String(value ?? '')
    const colon = COLON_COORD.exec(text)
    if (colon)
        return { x: Number(colon[1]), y: Number(colon[2]) }
    const paren = PAREN_COORD.exec(text)
    if (paren)
        return { x: Number(paren[1]), y: Number(paren[2]) }
    return null
}

/** Clave canónica de cords: `(x, y)`, la que produce Cord.toString. */
export const coordKeyOf = (x, y) => `(${x}, ${y})`

export const todo = () => {
    throw new Error('todo')
}

export const error = err => {
    throw new Error(err)
}
