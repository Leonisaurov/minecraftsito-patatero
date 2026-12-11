"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"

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

/**
 * Segundos a mano desnuda para romper cada bloque (`Infinity` = no minable:
 * aire/agua nunca se minan y command/bedrock son irrompibles por minería;
 * el bedrock además lo protege estructuralmente `map.isBedrock`).
 */
export const HARDNESS = Object.freeze({
    'hojas': 0.15, 'flor': 0.15, 'cat-flower': 0.15,
    'trigo': 0.15, 'trigo-2': 0.15, 'trigo-3': 0.15, 'trigo-4': 0.15,
    'agua': Infinity, 'air': Infinity,
    'tierra': 0.4, 'pasto': 0.4, 'grass': 0.4,
    'tronco': 0.9, 'wood': 0.8, 'trabajo': 0.9, 'cofre': 0.9,
    'cobblestone': 2.4, 'horno': 1.8, 'empanadillas': 1.8, 'Empanadillas': 1.8,
    'ladder': 0.3, 'tnt': 0.2, 'tnt-1': 0.2, 'tnt-2': 0.2, 'tienda': 0.8,
    'command': Infinity, 'bedrock': Infinity, 'bloque-comandos': Infinity,
})

export const hardnessFor = id => {
    const key = typeof id === 'string' ? id : idOf(id)
    return key != null && Object.prototype.hasOwnProperty.call(HARDNESS, key)
        ? HARDNESS[key] : 0.8
}

export const isMineableId = id => Number.isFinite(hardnessFor(id))

const idOrNull = value => typeof value === 'string' ? value : idOf(value)

/**
 * Multiplicador de velocidad de la herramienta en mano (`heldId`: id string,
 * gráfico o null = mano desnuda → 1). El metadato de un mod
 * (`getRegistries().items[id].tool = {speed, types[]}`) manda sobre la tabla
 * core cuando `types` incluye el bloque (o `'*'`). Sin herramienta adecuada
 * se mina a velocidad base (nunca imposible).
 */
export function toolSpeedFor(heldId, blockId) {
    const held = idOrNull(heldId)
    const block = idOrNull(blockId)
    if (!held || held === 'air')
        return 1
    try {
        const meta = getRegistries()?.items?.[held]?.tool
        if (meta && Number.isFinite(Number(meta.speed)) && Number(meta.speed) > 0) {
            const types = meta.types ?? meta.type ?? []
            if (types === '*' || (Array.isArray(types) && (types.includes('*') || types.includes(block))))
                return Number(meta.speed)
        }
    } catch {}
    switch (held) {
        case 'pico':
            return ['cobblestone', 'horno', 'tierra', 'pasto', 'grass'].includes(block) ? 3 : 1
        case 'pico-piedra':
            return ['cobblestone', 'horno', 'tierra', 'pasto', 'grass'].includes(block) ? 4.5 : 1
        case 'pala':
            return ['tierra', 'pasto', 'grass'].includes(block) ? 3 : 1
        case 'hacha':
            return ['tronco', 'wood', 'trabajo', 'cofre', 'hojas'].includes(block) ? 3 : 1
        default:
            return 1
    }
}

/**
 * Botín al romper un bloque: identidad salvo las excepciones documentadas.
 * `trigo`/`trigo-2`/`trigo-3` no dan nada (solo la fase 4 da grano);
 * `hojas` no deja nada (evita farming infinito); `flor`/`cat-flower` se
 * recuperan a sí mismas; la mena `empanadillas` sigue dando empanadillas.
 * @returns {{type:any, amount:number}|null}
 */
export function dropFor(block) {
    const id = idOrNull(block)
    if (id == null)
        return null
    if (id === 'trigo' || id === 'trigo-2' || id === 'trigo-3' || id === 'hojas')
        return null
    if (!isMineableId(id))
        return null
    const type = BLOCKS[id] ?? BLOCKS[id.toLowerCase()] ?? ITEMS[id] ??
        (typeof block === 'object' ? block : null)
    return type ? { type, amount: 1 } : null
}

export default isSolidBlock
