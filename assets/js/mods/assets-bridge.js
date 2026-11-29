"use strict"

// El registro de mods se aplica MUTANDO los objetos BLOCKS/ITEMS que ya usa
// el mapa del usuario; no se sustituye graphics/game_assets.js ni se recarga.
import { BLOCKS, ITEMS } from '../graphics/game_assets.js'
import { getRegistries, onChange } from './api.js'

const initialTexture = new Map()
for (const [id, graphic] of Object.entries(BLOCKS))
    initialTexture.set(id, graphic?.name ?? id)
for (const [id, graphic] of Object.entries(ITEMS))
    initialTexture.set(id, graphic?.name ?? id)

function decorate(graphic, id, texture) {
    if (!graphic || typeof graphic !== 'object')
        return graphic
    if (graphic.id !== id)
        graphic.id = id
    if (graphic.texture !== texture)
        graphic.texture = texture
    if (!Object.prototype.hasOwnProperty.call(graphic, 'toString'))
        graphic.toString = function () { return String(this.name ?? '') }
    return graphic
}

/** Construye un gráfico reutilizando la Image de una textura ya cargada. */
function graphicFor(id, texture, fallback) {
    const target = typeof texture === 'string' && texture ? texture : id
    const source = BLOCKS[target] ?? ITEMS[target] ?? fallback
    const graphic = {
        name: target,
        img: source?.img ?? fallback?.img ?? null,
        id,
        texture: target,
    }
    return decorate(graphic, id, target)
}

function applyTo(target, id, def, fallback) {
    if (!def || typeof def !== 'object')
        return null
    const texture = typeof def.texture === 'string' && def.texture ? def.texture : id
    const current = target[id]
    const original = initialTexture.get(id)
    if (current && typeof current === 'object' &&
        (current.texture ?? original ?? current.name) === texture)
        return decorate(current, id, texture)
    const graphic = graphicFor(id, texture, fallback)
    target[id] = graphic
    return graphic
}

/** Aplica bloques/ítems de mods a los registros del juego, en el mismo objeto. */
export function applyAssets() {
    const registry = getRegistries()
    const fallback = BLOCKS.grass
    const blocks = registry?.blocks ?? {}
    for (const [id, def] of Object.entries(blocks))
        applyTo(BLOCKS, id, def, fallback)
    const items = registry?.items ?? {}
    for (const [id, def] of Object.entries(items)) {
        applyTo(ITEMS, id, def, fallback)
        // Los items deben poder colocarse con /set y renderizarse en el mapa.
        if (!Object.prototype.hasOwnProperty.call(BLOCKS, id))
            applyTo(BLOCKS, id, def, fallback)
    }
    return { blocks: BLOCKS, items: ITEMS }
}

/** Mantiene el registro sincronizado cuando un mod registra nuevos bloques. */
export function installAssetsBridge() {
    applyAssets()
    return onChange(applyAssets)
}

export default installAssetsBridge
