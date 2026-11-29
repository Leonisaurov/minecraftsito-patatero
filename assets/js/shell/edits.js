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

// Callback de avisos entregado por attach(map, worldId, meta, log). Sin log
// sólo se escribe en console.warn: edits.js no lee globales de la consola.
let logLine = null

/**
 * Clasificación por mapa, NO una copia de los bloques: map.cords es la única
 * fuente de verdad al serializar. `edits` guarda qué celdas son del jugador y
 * `baseline` el valor generado en las celdas de terreno, para que una escritura
 * directa a map.cords (sin pasar por set_map) también sea visible en save().
 * La costura es map.onSet: aquí no se envuelven get ni set_map, así que una
 * get() anidada durante la generación no puede desactivar ninguna bandera.
 */
const trackedByMap = new WeakMap()

const owns = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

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
    // La consola del juego no intercepta console.warn: game-shell.js entrega
    // un callback para replicar el aviso en el panel. Sin callback, silencio.
    try { logLine?.(line) } catch {}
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
    const sources = [map?.cords, map?.edits]
    for (const source of sources) {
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

/** `generatedEntries()` puede venir como Map, objeto plano o lista de pares. */
function generatedPairs(entries) {
    if (!entries)
        return []
    if (typeof entries.entries === 'function' && typeof entries.forEach === 'function')
        return Array.from(entries.entries())
    if (Array.isArray(entries))
        return entries.map(item => Array.isArray(item)
            ? item
            : [item?.cord ?? item?.coord ?? item?.key, item?.block ?? item?.value])
    if (typeof entries === 'object')
        return Object.entries(entries)
    return []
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

/**
 * Serializa el delta del jugador. map.cords es la fuente de verdad: los valores
 * se leen de ahí en el momento de guardar, nunca de una copia. Sin un attach
 * previo no hay clasificación de orígenes y se guarda todo map.cords (el shell
 * siempre hace attach antes de exponer /save). Con attach, el terreno generado
 * y sin tocar se omite; una escritura directa a map.cords se conserva porque su
 * valor ya no coincide con el registrado en baseline.
 */
export function save(map, worldId, meta) {
    const failure = (reason, count = 0, chars = 0) => ({ ok: false, count, chars, reason })
    const key = keyFor(worldId)
    if (!key || !map || !map.cords || typeof map.cords !== 'object')
        return failure('no-world')

    const reverse = reverseBlocks()
    const edits = {}
    let count = 0
    const state = trackedByMap.get(map)
    const style = coordStyle(map)
    for (const [coord, block] of Object.entries(map.cords)) {
        const parsed = parseCoord(coord)
        if (!parsed)
            continue
        const norm = coordKey(parsed)
        if (state && !state.edits[norm] &&
            owns(state.baseline, norm) && state.baseline[norm] === block)
            continue // terreno generado, intacto
        const id = idForBlock(block, reverse)
        if (!id) {
            const own = block && typeof block === 'object' ? block.id : null
            if (typeof own === 'string' && own && !blockForId(own))
                warn(`bloque de mod ${JSON.stringify(own)} no disponible; se omite ${coord}`)
            continue
        }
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
    const state = map ? trackedByMap.get(map) : null
    if (state) {
        for (const target of [map.cords, map.edits]) {
            if (!target || typeof target !== 'object' || target === state)
                continue
            for (const [key, block] of Object.entries(target)) {
                const parsed = parseCoord(key)
                if (!parsed)
                    continue
                const norm = coordKey(parsed)
                const generated = owns(state.baseline, norm) && state.baseline[norm] === block
                if (state.edits[norm] || !generated)
                    delete target[key]
            }
        }
        state.edits = Object.create(null)
        state.baseline = Object.create(null)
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

/** Desmonta un handle devuelto por attach(); tolera llamadas duplicadas. */
export function detach(handle) {
    if (typeof handle !== 'function')
        return false
    try { handle() } catch {}
    return true
}

/**
 * Hidrata el mapa antes del primer frame y programa guardados con debounce.
 * pagehide / visibilitychange hacen flush inmediato; detach() desmonta todo y
 * devuelve el map.onSet anterior. `log` es un callback opcional para avisos;
 * la API pública sigue admitiendo attach(map, worldId, meta).
 */
export function attach(map, worldId, meta, log = null) {
    const noop = () => {}
    if (!map || !keyFor(worldId))
        return noop

    logLine = typeof log === 'function' ? log : null
    const loaded = load(worldId, meta)
    const state = {
        edits: Object.create(null),
        baseline: Object.create(null),
        previousOnSet: typeof map.onSet === 'function' ? map.onSet : null,
    }
    for (const key of Object.keys(loaded.edits))
        state.edits[key] = true

    // El terreno generado ANTES de attach (spawn, semilla del mundo) nunca
    // pasó por onSet. Se precarga como baseline para que save() no lo cuente
    // como edición del jugador. Se lee el bloque REAL de map.cords para que la
    // comparación por identidad de save() funcione; se omiten las celdas que
    // ya son una edición hidratada. No se toca el contrato de onSet.
    let generated = null
    try {
        if (typeof map.generatedEntries === 'function')
            generated = map.generatedEntries()
    } catch (error) {
        warn(`generatedEntries: ${error?.message ?? error}`)
    }
    const style = coordStyle(map)
    for (const [key, block] of generatedPairs(generated)) {
        const parsed = parseCoord(key)
        if (!parsed)
            continue
        const norm = coordKey(parsed)
        if (state.edits[norm] || owns(state.baseline, norm))
            continue
        const actual = map.cords?.[storeKey(parsed, style)]
        state.baseline[norm] = actual !== undefined ? actual : block
    }
    trackedByMap.set(map, state)

    // La hidratación entra por set_map con un origen explícito que NO dispara
    // captura ni guardado: el delta ya está en localStorage y no hay que
    // reescribirlo. Se usa la clave canónica que Cord.toString produce.
    for (const [key, block] of Object.entries(loaded.edits)) {
        const parsed = parseCoord(key)
        if (!parsed)
            continue
        try {
            map.set_map(coordKey(parsed), block, 'hydrate')
        } catch {
            if (map.cords && typeof map.cords === 'object')
                map.cords[key] = block
        }
    }

    let timer = null
    let dirty = false
    let disposed = false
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
    const onSet = (cord, block, origin) => {
        const parsed = parseCoord(cord)
        if (!parsed)
            return
        const key = coordKey(parsed)
        if (origin === 'generate') {
            // El terreno se clasifica por su valor, nunca por una bandera.
            if (!state.edits[key] && !owns(state.baseline, key))
                state.baseline[key] = block
            return
        }
        // 'hydrate' ya venía del almacenamiento y 'mod' no es edición del
        // jugador: ninguno de los dos debe marcar el delta como sucio.
        if (origin === 'hydrate' || origin === 'mod')
            return
        delete state.baseline[key]
        state.edits[key] = true
        if (disposed || !worldExists(worldId))
            return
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
    // Se encadena cualquier onSet previo para no romper otros observadores.
    const handler = (cord, block, origin) => {
        if (state.previousOnSet) {
            try { state.previousOnSet(cord, block, origin) } catch (error) { warn(`onSet previo: ${error?.message ?? error}`) }
        }
        if (!disposed) {
            try { onSet(cord, block, origin) } catch (error) { warn(`onSet: ${error?.message ?? error}`) }
        }
    }
    map.onSet = handler

    const onPageHide = () => flush()
    const onVisibility = () => {
        if (globalThis.document?.visibilityState === 'hidden')
            flush()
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
        if (map.onSet === handler)
            map.onSet = state.previousOnSet
        trackedByMap.delete(map)
        if (logLine === log)
            logLine = null
    }
}

export const edits = {
    attach, save, load, clear, cancel, stats, reset, detach,
}
export default edits
