"use strict"

// El registro de mods se aplica MUTANDO los objetos BLOCKS/ITEMS que ya usa
// el mapa del usuario; no se sustituye graphics/game_assets.js ni se recarga.
// Cada mutación se snapshottea y se revierte: al desactivar un mod, sus ids y
// texturas desaparecen en lugar de quedar pegados a los gráficos base.
import { BLOCKS, ITEMS } from '../graphics/game_assets.js'
import { loadImage } from '../graphics/image.js'
import { getRegistries, onChange, warn } from './api.js'
import { makeBlockToString } from '../utils.js'

const initialTexture = new Map()
for (const [id, graphic] of Object.entries(BLOCKS))
    initialTexture.set(id, graphic?.name ?? id)
for (const [id, graphic] of Object.entries(ITEMS))
    initialTexture.set(id, graphic?.name ?? id)

const owns = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

// target → clave → descriptor previo. Solo se guarda la PRIMERA mutación de cada
// propiedad; `applyAssets` se llama en cada cambio del registro y no debe
// convertir un estado ya parcheado en la nueva "base".
let mutations = new Map()
let unsubscribe = null

function record(target, key) {
    let entries = mutations.get(target)
    if (!entries)
        mutations.set(target, entries = new Map())
    if (!entries.has(key))
        entries.set(key, {
            existed: owns(target, key),
            descriptor: Object.getOwnPropertyDescriptor(target, key),
        })
}

function decorate(graphic, id, texture) {
    if (!graphic || typeof graphic !== 'object')
        return graphic
    if (graphic.id !== id)
        graphic.id = id
    if (graphic.texture !== texture)
        graphic.texture = texture
    if (!owns(graphic, 'toString'))
        graphic.toString = makeBlockToString()
    return graphic
}

/** Construye un gráfico reutilizando la Image de una textura ya cargada. */
function graphicFor(id, texture, fallback) {
    const target = typeof texture === 'string' && texture ? texture : id
    const source = BLOCKS[target] ?? ITEMS[target]
    // Un bloque de mod puede traer su propio PNG (p. ej. assets/images/horno.png,
    // relativo al documento para funcionar bajo subdirectorio).
    // Sin esto el puente caía al pasto aunque la textura existiera en disco.
    const loaded = source ? null : loadImage(`assets/images/${target}.png`)
    const img = source?.img ?? loaded ?? fallback?.img ?? null
    if (!source && !loaded)
        warn(`textura "${target}" de ${id} no existe; se usa la de respaldo`)
    const graphic = {
        name: target,
        img,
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
    record(target, id)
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
        if (!owns(BLOCKS, id))
            applyTo(BLOCKS, id, def, fallback)
    }
    return { blocks: BLOCKS, items: ITEMS }
}

/** Devuelve BLOCKS/ITEMS exactamente a su estado previo al puente. */
export function revertAssets() {
    for (const [target, entries] of mutations) {
        for (const [key, saved] of entries) {
            if (saved.existed && saved.descriptor)
                Object.defineProperty(target, key, saved.descriptor)
            else
                delete target[key]
        }
        entries.clear()
    }
    mutations = new Map()
}

function reportRemoved(event) {
    for (const id of event?.blocks ?? [])
        warn(`bloque de mod ${id} retirado del registro; las ediciones que lo usen se conservan como id opaco`)
    for (const id of event?.items ?? [])
        warn(`ítem de mod ${id} retirado del registro`)
}

/**
 * Mantiene el registro sincronizado cuando un mod registra (o retira) bloques.
 * Devuelve el mismo disposer que el shell ya invocaba como disposeAssets().
 */
export function installAssetsBridge() {
    applyAssets()
    unsubscribe?.()
    unsubscribe = onChange((_registry, event = {}) => {
        if (event.type === 'mod-disabled')
            reportRemoved(event)
        // Reconstruir desde la base evita ids huérfanos y texturas prestadas
        // cuando un mod se desactiva mientras el juego sigue abierto.
        revertAssets()
        applyAssets()
    })
    return disposeAssets
}

export function disposeAssets() {
    unsubscribe?.()
    unsubscribe = null
    revertAssets()
    return true
}

export default installAssetsBridge
