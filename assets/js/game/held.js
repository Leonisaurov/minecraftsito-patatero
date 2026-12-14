"use strict"

/**
 * Cómo se dibuja el objeto en la mano, en coordenadas del sprite del jugador
 * (1×1 teselas). El contexto ya viene espejado si el jugador mira a la
 * izquierda: aquí NO se espeja nada.
 *
 * `heldViewFor(type)` recibe el objeto gráfico/ítem (puede ser un string con
 * el id, el def de `BLOCKS`/`ITEMS`, o una entrada `{type, amount}` de la
 * bolsa) y devuelve UN objeto nuevo por llamada:
 *   { kind, gripX, gripY, length, width, angleDeg, liftX, liftY,
 *     offsetX, offsetY }
 * `gripX/gripY` es el punto del sprite donde la mano agarra el objeto (el
 * centro del cuadrado histórico de la mano en player.js: 1/8..2/8 en x,
 * 5/8..6/8 en y). `length`/`width` son el tamaño del dibujo en teselas.
 * `liftX/liftY` (alias `offsetX/offsetY` del contrato §11) desplaza el centro
 * de la textura desde la empuñadura; `player.draw()` lo llamará 1 vez/frame.
 *
 * Categorías por id/nombre, con override campo a campo en `type.hand`
 * (un mod puede declarar p. ej. `{hand: {angleDeg: -90}}`).
 */

export const SWING_MS = 260
export const SWING_MAX_DEG = -75

const KINDS = new Set(['block', 'long', 'small'])

// Bases congeladas: la llamada solo copia la base elegida (más el override).
// Agarre verificado contra el sprite real (capturas mano-*): la mano visible
// está en el borde derecho del torso mirando a la derecha (≈0.78, 0.62); el
// contexto espejado al mirar a la izquierda lo lleva al otro lado solo.
const BASES = Object.freeze({
    block: Object.freeze({
        kind: 'block', gripX: 0.78, gripY: 0.62,
        length: 0.34, width: 0.34, angleDeg: 0, liftX: 0.05, liftY: 0.02,
    }),
    long: Object.freeze({
        // Las texturas de herramientas ya vienen diagonales en el cuadrado
        // (mango abajo-izquierda, cabeza arriba-derecha): se dibujan en
        // cuadrado sin rotación base y el centro se desplaza hacia la cabeza
        // para que la empuñadura (esquina del mango) quede en la mano. El
        // barrido de swing rota alrededor de ese punto de agarre.
        kind: 'long', gripX: 0.78, gripY: 0.62,
        length: 0.52, width: 0.52, angleDeg: 0, liftX: 0.18, liftY: -0.18,
    }),
    small: Object.freeze({
        kind: 'small', gripX: 0.78, gripY: 0.62,
        length: 0.24, width: 0.24, angleDeg: 0, liftX: 0.08, liftY: 0.03,
    }),
})

const LONG_IDS = new Set([
    'stick', 'pico', 'pico-piedra', 'pico_piedra', 'pickaxe', 'stone-pickaxe',
    'pala', 'shovel', 'hacha', 'axe', 'espada', 'sword', 'azada', 'hoe',
    // Etapa IV-C: la llave se dibuja diagonal como herramienta larga.
    'llave', 'wrench',
])
const SMALL_IDS = new Set([
    'carbon', 'carbón', 'empanadillas', 'empanadilla',
    'trigo', 'trigo-2', 'trigo-3', 'trigo-4',
    // Etapa V.5 (C): comida/semillas/lingotes no son bloques: se agarran
    // como piezas pequeñas, no como un cubo de 0.34 teselas.
    'papa', 'papa-cocida', 'zanahoria', 'huevo', 'huevo-cocido',
    'leche', 'miel-patatero', 'pure-papa', 'ficha',
    'semilla-trigo', 'semilla-papa',
    'lingote-hierro', 'lingote-cobre', 'hierro-crudo', 'cobre-crudo',
])

// Ajustes por ítem (Etapa V.5, Frente C): la base por categoría no distingue
// una espada de un pico ni una llave de un palo. Cada textura tiene su propia
// Dirección de hoja/mango, así que se fija aquí tamaño, desplazamiento y
// ángulo de reposo; el barrido lo añade player-anim.js.
const SPECIAL = Object.freeze({
    pico: { length: 0.52, width: 0.52, liftX: 0.18, liftY: -0.18, angleDeg: 0 },
    'pico-piedra': { length: 0.52, width: 0.52, liftX: 0.18, liftY: -0.18, angleDeg: 0 },
    'pico-hierro': { length: 0.52, width: 0.52, liftX: 0.18, liftY: -0.18, angleDeg: 0 },
    hacha: { length: 0.48, width: 0.48, liftX: 0.18, liftY: -0.16, angleDeg: -4 },
    pala: { length: 0.46, width: 0.46, liftX: 0.17, liftY: -0.15, angleDeg: -10 },
    azada: { length: 0.46, width: 0.46, liftX: 0.17, liftY: -0.15, angleDeg: -8 },
    espada: { length: 0.44, width: 0.44, liftX: 0.17, liftY: -0.15, angleDeg: -8 },
    'espada-piedra': { length: 0.44, width: 0.44, liftX: 0.17, liftY: -0.15, angleDeg: -8 },
    'espada-hierro': { length: 0.46, width: 0.46, liftX: 0.17, liftY: -0.15, angleDeg: -8 },
    llave: { length: 0.42, width: 0.42, liftX: 0.20, liftY: -0.19, angleDeg: -18 },
    // `stick` NO se override: verify-c.mjs exige la base histórica (0.52/0.52,
    // angleDeg 0) como contrato público de heldViewFor.
    cubo: { length: 0.3, width: 0.3, liftX: 0.04, liftY: 0.03, angleDeg: 0 },
})

const idOfType = type => {
    if (typeof type === 'string')
        return type
    if (!type || typeof type !== 'object')
        return null
    // Entrada de bolsa {type, amount}: se desenvuelve una vez.
    const inner = ('amount' in type && type.type && typeof type.type === 'object')
        ? type.type
        : type
    return inner.id ?? inner.name ?? inner.texture ?? null
}

const kindForId = id => {
    if (!id)
        return 'block'
    if (LONG_IDS.has(id) || id.startsWith('pico') || id.startsWith('espada'))
        return 'long'
    if (SMALL_IDS.has(id) || id.startsWith('trigo'))
        return 'small'
    return 'block'
}

const NUM_FIELDS = ['gripX', 'gripY', 'length', 'width', 'angleDeg', 'liftX', 'liftY']
// Cotas duras para overrides de mods: un .hand.hostil (length 1e9, negativos)
// no puede tapar la pantalla ni romper el dibujo.
const FIELD_RANGES = {
    gripX: [-0.5, 1.5], gripY: [-0.5, 1.5],
    length: [0, 2], width: [0, 2],
    angleDeg: [-360, 360], liftX: [-1, 1], liftY: [-1, 1],
}
const clampField = (field, value) => {
    const [lo, hi] = FIELD_RANGES[field]
    return Math.min(hi, Math.max(lo, value))
}

export function heldViewFor(type) {
    const def = (type && typeof type === 'object' && 'amount' in type &&
        type.type && typeof type.type === 'object') ? type.type : type
    const hand = def?.hand
    // Un kind declarado manda: se reelige la base de ese tipo antes de aplicar
    // los overrides numéricos (si no, kind=long conservaría el tamaño block).
    const baseKind = (hand && typeof hand === 'object' && KINDS.has(hand.kind))
        ? hand.kind
        : kindForId(idOfType(type))
    const view = { ...BASES[baseKind], ...(SPECIAL[idOfType(type)] ?? {}) }
    if (hand && typeof hand === 'object') {
        view.kind = baseKind
        for (const field of NUM_FIELDS)
            if (Number.isFinite(hand[field]))
                view[field] = clampField(field, hand[field])
        // Alias del contrato §11.
        if (Number.isFinite(hand.offsetX))
            view.liftX = clampField('liftX', hand.offsetX)
        if (Number.isFinite(hand.offsetY))
            view.liftY = clampField('liftY', hand.offsetY)
    }
    view.offsetX = view.liftX
    view.offsetY = view.liftY
    return view
}

/**
 * Ángulo extra del barrido de ataque/interacción: arco senoidal de 260 ms
 * (0 fuera de la ventana) con pico de -75° a mitad del arco.
 */
export function swingAngleAt(lastSwingAt, nowMs) {
    if (!Number.isFinite(lastSwingAt) || !Number.isFinite(nowMs))
        return 0
    const elapsed = nowMs - lastSwingAt
    if (elapsed < 0 || elapsed > SWING_MS)
        return 0
    return SWING_MAX_DEG * Math.sin(Math.PI * (elapsed / SWING_MS))
}

export default heldViewFor
