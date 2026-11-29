"use strict"

import { BLOCKS } from '../graphics/game_assets.js'
import { getRegistries } from '../mods/api.js'

// Persistencia del delta del jugador. No importa worlds.js ni game.js: la
// lectura de metadatos se hace directamente en localStorage para evitar ciclos.
const KEY_PREFIX = 'mcp.world.edits.'
const WORLDS_KEY = 'mcp.worlds.v1'
const VERSION = 1
const DEBOUNCE_MS = 1500
const COLON_COORD = /^(-?\d+):(-?\d+)$/
const PAREN_COORD = /^\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/

export const MAX_EDITS = 10000
export const MAX_CHARS = 1_500_000

// Handles de los attach activos por mundo: /reset y borrados deben poder
// cancelar el debounce sin depender del closure de game.js.
const attached = new globalThis.Map()
// Delta real del jugador, separado de map.cords (que también contiene terreno
// generado por Map.generate). Solo lo que pasa por set_map fuera de get().
const trackedByMap = new WeakMap()

function registerPending(worldId, stop) {
    const list = attached.get(worldId) ?? []
    list.push(stop)
    attached.set(worldId, list)
    return () => {
        const index = list.indexOf(stop)
        if (index >= 0)
            list.splice(index, 1)
        if (!list.length)
            attached.delete(worldId)
    }
}

function warn(message) {
    const line = `[edits] ${message}`
    console.warn(line)
    // La consola del juego no interceptiona console.warn: replica el aviso
    // en su registro para que el jugador también lo vea en el panel.
    try { globalThis.__commands?.commands?.pushLog?.(line) } catch {}
}

function keyFor(worldId) {
    return typeof worldId === 'string' && worldId ? `${KEY_PREFIX}${worldId}` : null
}

function finite(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function cleanEntry(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id)
        return null
    return {
        id: raw.id.slice(0, 64),
        version: typeof raw.version === 'string' ? raw.version.slice(0, 32) : '',
        enabled: raw.enabled === true,
    }
}

/** Configuración del mundo guardada junto al delta (permite avisar de cambios). */
function snapshot(meta, map) {
    return {
        seed: String(meta?.seed ?? map?.seed ?? 'sample-world'),
        mods: Array.isArray(meta?.mods) ? meta.mods.map(cleanEntry).filter(Boolean) : [],
        generator: typeof meta?.generator === 'string' ? meta.generator.slice(0, 64)
            : (map?.generatorName ?? 'default'),
        genVersion: finite(meta?.genVersion, 1),
    }
}

function configKey(entries) {
    return (Array.isArray(entries) ? entries : [])
        .map(cleanEntry).filter(Boolean)
        .map(entry => `${entry.id}@${entry.version}:${entry.enabled}`).sort().join('|')
}

function sameConfig(stored, current) {
    return configKey(stored?.mods) === configKey(current.mods) &&
        (stored?.generator ?? 'default') === current.generator &&
        finite(stored?.genVersion, 1) === current.genVersion
}

function worldExists(worldId) {
    try {
        const state = JSON.parse(globalThis.localStorage?.getItem(WORLDS_KEY) ?? 'null')
        return !!state && Array.isArray(state.worlds) &&
            state.worlds.some(world => world && world.id === worldId)
    } catch {
        return false
    }
}

/** Los textos de coordenada aceptados por Cord.toString y por el formato x:y. */
function parseCoord(value) {
    if (value && typeof value === 'object' &&
        Number.isFinite(value.x) && Number.isFinite(value.y))
        return { x: value.x, y: value.y }
    const text = String(value ?? '')
    const colon = COLON_COORD.exec(text)
    if (colon)
        return { x: Number(colon[1]), y: Number(colon[2]) }
    const paren = PAREN_COORD.exec(text)
    if (paren)
        return { x: Number(paren[1]), y: Number(paren[2]) }
    return null
}

function coordKey(coord) {
    return `(${coord.x}, ${coord.y})`
}

/** Estilo que realmente usa el mapa del juego para indexar sus celdas. */
function coordStyle(map) {
    for (const source of [map?.cords, map?.edits]) {
        if (!source || typeof source !== 'object')
            continue
        for (const key of Object.keys(source)) {
            if (COLON_COORD.test(key))
                return 'colon'
            if (PAREN_COORD.test(key))
                return 'paren'
        }
    }
    return 'paren'
}

function storeKey(coord, style) {
    return style === 'colon' ? `${coord.x}:${coord.y}` : coordKey(coord)
}

/** Bloques del registro: identidad del objeto → id estable para JSON. */
function reverseBlocks() {
    const reverse = new Map()
    for (const [id, block] of Object.entries(BLOCKS)) {
        if (block && !reverse.has(block))
            reverse.set(block, id)
    }
    // Los mods registran definiciones propias {id, texture, ...}; también son
    // bloques válidos y deben poder identificarse al serializar el delta.
    const registries = getRegistries()
    for (const source of [registries?.blocks, registries?.items]) {
        for (const [id, def] of Object.entries(source ?? {})) {
            if (def && typeof def === 'object' && !reverse.has(def))
                reverse.set(def, id)
        }
    }
    return reverse
}

/** Un id guardado puede venir de BLOCKS o de un bloque/item registrado por un mod. */
export function blockForId(id) {
    if (typeof id !== 'string' || !id)
        return null
    if (Object.prototype.hasOwnProperty.call(BLOCKS, id))
        return BLOCKS[id]
    const registries = getRegistries()
    const def = registries?.blocks?.[id] ?? registries?.items?.[id]
    if (!def || typeof def !== 'object')
        return null
    const texture = typeof def.texture === 'string' && def.texture ? def.texture : id
    const base = BLOCKS[texture] ?? BLOCKS.grass ?? null
    // No devolver el bloque base: un bloque de mod debe conservar su identidad
    // para sobrevivir a otro /save y no confundirse con BLOCKS.air.
    const block = {
        ...(base && typeof base === 'object' ? base : {}),
        ...def,
        id,
        name: String(def.name ?? id),
        texture,
    }
    if (!Object.prototype.hasOwnProperty.call(block, 'toString'))
        block.toString = function () { return String(this.name ?? '') }
    return block
}

/** Id estable de un bloque: su id propio gana sobre la identidad del objeto. */
function idForBlock(block, reverse) {
    if (!block || typeof block !== 'object')
        return reverse.get(block) ?? null
    const own = block.id
    if (typeof own === 'string' && own && blockForId(own))
        return own
    return reverse.get(block) ?? null
}

/** Serializa el delta del jugador. Nunca escribe automáticamente desde set_map. */
export function save(map, worldId, meta) {
    const failure = (reason, count = 0, chars = 0) => ({ ok: false, count, chars, reason })
    const key = keyFor(worldId)
    if (!key || !map)
        return failure('no-world')

    const reverse = reverseBlocks()
    const edits = {}
    let count = 0
    const tracked = trackedByMap.get(map)
    const source = tracked ?? (map.edits && typeof map.edits === 'object'
        ? map.edits : map.cords)
    const style = tracked ? coordStyle(map) : 'paren'
    for (const [coord, block] of Object.entries(source ?? {})) {
        const parsed = parseCoord(coord)
        if (!parsed)
            continue
        const id = idForBlock(block, reverse)
        if (!id)
            continue
        edits[storeKey(parsed, style)] = id
        count++
    }

    const snap = snapshot(meta, map)
    const payload = {
        v: VERSION,
        seed: snap.seed,
        savedAt: Date.now(),
        mods: snap.mods,
        generator: snap.generator,
        genVersion: snap.genVersion,
        edits,
    }
    const json = JSON.stringify(payload)
    if (count > MAX_EDITS)
        return failure('limit-edits', count, json.length)
    if (json.length > MAX_CHARS)
        return failure('limit-chars', count, json.length)
    try {
        globalThis.localStorage.setItem(key, json)
    } catch {
        return failure('quota', count, json.length)
    }
    return { ok: true, count, chars: json.length, reason: null }
}

/** Reconstruye el delta. Nunca descarta ediciones por cambiar mods/generador. */
export function load(worldId, meta) {
    const empty = reason => ({ edits: Object.create(null), count: 0, skipped: 0, reason })
    const key = keyFor(worldId)
    if (!key)
        return empty('no-world')

    let raw = null
    try { raw = globalThis.localStorage.getItem(key) } catch { return empty('none') }
    if (raw == null)
        return empty('none')

    let data
    try { data = JSON.parse(raw) } catch {
        warn(`JSON corrupto para ${worldId}; se ignoran las ediciones guardadas`)
        return empty('corrupt')
    }
    if (!data || typeof data !== 'object' || data.v !== VERSION ||
        !data.edits || typeof data.edits !== 'object' || Array.isArray(data.edits)) {
        warn(`formato desconocido para ${worldId}; se ignoran las ediciones guardadas`)
        return empty('corrupt')
    }
    if (meta?.seed != null && String(data.seed ?? '') !== String(meta.seed)) {
        warn(`semilla distinta para ${worldId} (${data.seed} vs ${meta.seed}); se ignoran las ediciones guardadas`)
        return empty('seed-mismatch')
    }

    const snap = snapshot(meta, null)
    if (!sameConfig(data, snap))
        warn(`el mundo ${worldId} cambió de mods/generador; se conserva el delta guardado`)

    const edits = Object.create(null)
    let count = 0
    let skipped = 0
    for (const [coord, id] of Object.entries(data.edits)) {
        const parsed = parseCoord(coord)
        if (!parsed) {
            skipped++
            continue
        }
        const block = blockForId(id)
        if (!block) {
            skipped++
            warn(`bloque ${JSON.stringify(id)} no disponible para ${worldId}; se omite la edición en ${coord}`)
            continue
        }
        edits[coordKey(parsed)] = block
        count++
    }
    return { edits, count, skipped, reason: 'ok' }
}

/** Cancela el guardado pendiente (debounce) de los attach activos del mundo. */
export function cancel(worldId) {
    const pending = attached.get(worldId)
    if (!pending?.length)
        return false
    for (const stop of pending.slice()) {
        try { stop() } catch {}
    }
    return true
}

/** Borra el delta persistido de un mundo y cualquier guardado pendiente. */
export function clear(worldId) {
    cancel(worldId)
    const key = keyFor(worldId)
    if (!key)
        return false
    try {
        if (globalThis.localStorage.getItem(key) == null)
            return false
        globalThis.localStorage.removeItem(key)
        return true
    } catch {
        return false
    }
}

/** Vacia el delta en memoria (y las celdas del mapa) además del persistido. */
export function reset(map, worldId) {
    cancel(worldId)
    const tracked = map ? trackedByMap.get(map) : null
    if (tracked) {
        for (const key of Object.keys(tracked)) {
            for (const target of [map.cords, map.edits]) {
                if (target && typeof target === 'object')
                    delete target[key]
            }
        }
        for (const key of Object.keys(tracked))
            delete tracked[key]
    }
    return clear(worldId)
}

export function stats(worldId) {
    const key = keyFor(worldId)
    if (!key)
        return { count: 0, chars: 0 }
    try {
        const raw = globalThis.localStorage.getItem(key)
        if (raw == null)
            return { count: 0, chars: 0 }
        const data = JSON.parse(raw)
        const count = data && data.edits && typeof data.edits === 'object' &&
            !Array.isArray(data.edits) ? Object.keys(data.edits).length : 0
        return { count, chars: raw.length }
    } catch {
        return { count: 0, chars: 0 }
    }
}

/**
 * Hidrata el mapa antes del primer frame y programa guardados con debounce.
 * pagehide / visibilitychange hacen flush inmediato; detach() desmonta todo.
 */
export function attach(map, worldId, meta) {
    const noop = () => {}
    if (!map || !keyFor(worldId))
        return noop

    const loaded = load(worldId, meta)
    const tracked = Object.create(null)
    for (const [key, block] of Object.entries(loaded.edits)) {
        tracked[key] = block
        if (map.cords && typeof map.cords === 'object')
            map.cords[key] = block
    }
    trackedByMap.set(map, tracked)
    // En la base del usuario set_map escribe en map.cords; mantener ambos
    // alias apuntando al mismo objeto evita perder ediciones del jugador.
    map.edits = map.cords

    let timer = null
    let dirty = false
    let disposed = false
    let generating = false
    let generation = 0
    const cancelPending = () => {
        generation++
        dirty = false
        if (timer != null) {
            clearTimeout(timer)
            timer = null
        }
    }
    const unregister = registerPending(worldId, cancelPending)
    const flush = () => {
        if (disposed || !dirty)
            return
        if (timer != null) {
            clearTimeout(timer)
            timer = null
        }
        dirty = false
        if (!worldExists(worldId)) {
            warn(`el mundo ${worldId} ya no existe; se descartan las ediciones pendientes`)
            return
        }
        save(map, worldId, meta)
    }
    const onEdit = cord => {
        if (disposed || generating || !worldExists(worldId))
            return
        const parsed = parseCoord(cord?.x != null && cord?.y != null
            ? { x: cord.x, y: cord.y } : cord)
        if (!parsed)
            return
        tracked[coordKey(parsed)] = cord && cord.block != null ? cord.block
            : (map.cords?.[coordKey(parsed)] ?? null)
        dirty = true
        if (timer != null)
            clearTimeout(timer)
        const token = generation
        timer = setTimeout(() => {
            timer = null
            // Un /reset (o detach) puede haber invalidado esta generación.
            if (token !== generation)
                return
            flush()
        }, DEBOUNCE_MS)
    }
    const onPageHide = () => flush()
    const onVisibility = () => {
        if (globalThis.document?.visibilityState === 'hidden')
            flush()
    }

    // Map.generate() llama a set_map desde get(); ese terreno no es una edición
    // del jugador y no debe persistirse. El flag se activa solo durante get().
    const originalGet = map.get
    const originalSetMap = map.set_map
    if (typeof originalGet === 'function') {
        map.get = function (cord) {
            generating = true
            try { return originalGet.call(this, cord) } finally { generating = false }
        }
    }
    if (typeof originalSetMap === 'function') {
        map.set_map = function (cord, block) {
            const result = originalSetMap.call(this, cord, block)
            try { onEdit({ x: cord?.x, y: cord?.y, block }) } catch {}
            return result
        }
    }

    globalThis.addEventListener?.('pagehide', onPageHide)
    globalThis.document?.addEventListener?.('visibilitychange', onVisibility)

    return () => {
        if (disposed)
            return
        disposed = true
        cancelPending()
        unregister()
        globalThis.removeEventListener?.('pagehide', onPageHide)
        globalThis.document?.removeEventListener?.('visibilitychange', onVisibility)
        if (typeof originalGet === 'function')
            map.get = originalGet
        if (typeof originalSetMap === 'function')
            map.set_map = originalSetMap
        if (map.edits === map.cords)
            delete map.edits
        trackedByMap.delete(map)
    }
}

export const edits = { attach, save, load, clear, cancel, stats, reset }
export default edits
