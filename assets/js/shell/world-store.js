"use strict"

// Único dueño de la persistencia de mundos. En assets/js sólo este archivo
// menciona la clave: worlds.js, edits.js y game-shell.js importan de aquí.
import { readVersioned, writeVersioned, registerSchema, readRaw, writeRaw,
    removeRaw, listRawKeys } from './storage.js'

export const WORLDS_KEY = 'mcp.worlds.v1'

// v0 = {worlds, lastWorldId} sin `v`. v1 añade el campo y sanea la lista,
// conservando los campos extra de cada mundo (R3F-02).
registerSchema(WORLDS_KEY, {
    version: 1,
    migrations: {
        0: data => {
            if (!data || typeof data !== 'object' || !Array.isArray(data.worlds))
                return { worlds: [], lastWorldId: null }
            const seen = new Set()
            const worlds = data.worlds.filter(world => {
                if (!world || typeof world.id !== 'string' || !world.id || seen.has(world.id))
                    return false
                seen.add(world.id)
                return true
            })
            return { ...data, worlds, lastWorldId: typeof data.lastWorldId === 'string'
                ? data.lastWorldId : null }
        },
    },
    validate: value => value && typeof value === 'object' && Array.isArray(value.worlds)
        ? null : new Error('worlds no es una lista'),
})

export function read(key = WORLDS_KEY) {
    // Las claves sin esquema (llamadas genéricas) conservan el comportamiento
    // crudo; la clave de mundos siempre pasa por el lector versionado.
    if (key !== WORLDS_KEY) {
        try {
            const raw = readRaw(key)
            return raw == null ? null : JSON.parse(raw)
        } catch {
            return null
        }
    }
    const result = readVersioned(key)
    return result.value && typeof result.value === 'object' ? result.value : null
}

export function write(key, value) {
    return writeVersioned(key, 1, value)
}

export function readWorlds() { return read(WORLDS_KEY) }
export function writeWorlds(value) { return write(WORLDS_KEY, value) }

/** ¿Existe el mundo? Consulta pura, sin parsear JSON en los consumidores. */
export function exists(id) {
    if (typeof id !== 'string' || !id)
        return false
    const state = readWorlds()
    return !!state && Array.isArray(state.worlds) &&
        state.worlds.some(world => world && world.id === id)
}

/* -------------------------------------------------------------------------
 * Exportación/importación de un mundo completo (§26). Formato own, sin
 * dependencias: {format:'mcp-world', version:1, world, data:{sufijo: raw}}.
 * `data` conserva los payloads crudos y versionados de TODAS las claves
 * `mcp.world.<subsistema>.<id>` (edits, survival, furnaces, cofres, mesas,
 * circuits, entities…). El mundo `debug` no se exporta: es efímero.
 * ---------------------------------------------------------------------- */
export const WORLD_EXPORT_FORMAT = 'mcp-world'
export const WORLD_EXPORT_VERSION = 1

function collectWorldData(id) {
    const out = {}
    const prefix = 'mcp.world.'
    const suffix = `.${id}`
    for (const key of listRawKeys()) {
        if (!key.startsWith(prefix) || !key.endsWith(suffix))
            continue
        if (key.includes('.corrupt.'))
            continue
        const raw = readRaw(key)
        if (raw != null)
            out[key.slice(prefix.length, -suffix.length)] = raw
    }
    return out
}

function rewriteIds(value, oldId, newId) {
    if (typeof value === 'string')
        return value === oldId ? newId : value
    if (Array.isArray(value))
        return value.map(item => rewriteIds(item, oldId, newId))
    if (value && typeof value === 'object') {
        const out = {}
        for (const key of Object.keys(value))
            out[key] = rewriteIds(value[key], oldId, newId)
        return out
    }
    return value
}

/** Cadena JSON autocontenida, o null si el mundo no existe / es efímero. */
export function exportWorld(id) {
    if (typeof id !== 'string' || !id || id === 'debug')
        return null
    const state = readWorlds()
    const world = state?.worlds?.find(item => item && item.id === id)
    if (!world)
        return null
    const payload = {
        format: WORLD_EXPORT_FORMAT,
        version: WORLD_EXPORT_VERSION,
        exportedAt: new Date().toISOString(),
        world: JSON.parse(JSON.stringify(world)),
        data: collectWorldData(id),
    }
    return JSON.stringify(payload)
}

/**
 * Importa un mundo exportado. Nunca sobrescribe otro mundo: si el id ya
 * existe se genera uno nuevo. Devuelve {ok, id, keys} o {ok:false, error}.
 * Una versión futura, un JSON corrupto o una cuota llena se rechazan sin
 * dejar medias escrituras (rollback de las claves creadas).
 */
export function importWorld(text) {
    let payload
    try { payload = typeof text === 'string' ? JSON.parse(text) : text } catch {
        return { ok: false, error: 'JSON inválido' }
    }
    if (!payload || payload.format !== WORLD_EXPORT_FORMAT)
        return { ok: false, error: 'formato de mundo desconocido' }
    if (!Number.isInteger(payload.version) || payload.version > WORLD_EXPORT_VERSION)
        return { ok: false, error: `versión futura (${payload.version}) no soportada` }
    if (payload.version < 1)
        return { ok: false, error: 'versión de export inválida' }
    const src = payload.world
    if (!src || typeof src.id !== 'string' || !src.id || typeof src.name !== 'string')
        return { ok: false, error: 'metadatos del mundo incompletos' }
    if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data))
        return { ok: false, error: 'bloque data inválido' }
    for (const [suffix, raw] of Object.entries(payload.data)) {
        if (typeof suffix !== 'string' || !/^[a-z0-9-]+$/.test(suffix) || typeof raw !== 'string')
            return { ok: false, error: `entrada data inválida: ${suffix}` }
    }
    const declared = readVersioned(WORLDS_KEY)
    if (declared.status === 'future')
        return { ok: false, error: 'registro de mundos en versión futura' }
    let state = readWorlds()
    if (!state || !Array.isArray(state.worlds)) {
        // Un perfil LIMPIO no tiene la clave de mundos todavía: importar ahí
        // tiene que funcionar (antes devolvía «registro no legible» y hacía
        // imposible restaurar una copia en un navegador nuevo — Q-V6-0xx, §19).
        // Sólo se rechaza si la clave existe y está corrupta: nunca se
        // sobrescribe un registro ilegible.
        if (declared.status === 'corrupt')
            return { ok: false, error: 'registro de mundos corrupto: no se sobrescribe' }
        if (declared.value == null || (Array.isArray(declared.value?.worlds) && declared.value.worlds.length === 0))
            state = { worlds: [], lastWorldId: null }
        else
            return { ok: false, error: 'registro de mundos no legible' }
    }
    let id = src.id
    for (let n = 2; state.worlds.some(w => w && w.id === id); n++)
        id = `${src.id}-import-${n}`
    const newWorld = rewriteIds({ ...src, id }, src.id, id)
    const written = []
    for (const [suffix, raw] of Object.entries(payload.data)) {
        const key = `mcp.world.${suffix}.${id}`
        let value = raw
        try { value = JSON.stringify(rewriteIds(JSON.parse(raw), src.id, id)) } catch {}
        if (!writeRaw(key, value)) {
            for (const w of written)
                removeRaw(w)
            return { ok: false, error: 'localStorage lleno: import cancelado' }
        }
        written.push(key)
    }
    const next = { ...state, worlds: [...state.worlds, newWorld] }
    if (!writeWorlds(next)) {
        for (const w of written)
            removeRaw(w)
        return { ok: false, error: 'no se pudo registrar el mundo importado' }
    }
    return { ok: true, id, keys: written.length }
}

/**
 * Borra TODOS los payloads `mcp.world.<subsistema>.<id>` de un mundo
 * (incluidas sus copias `.corrupt.<ts>`). Antes, eliminar un mundo solo
 * limpiaba `edits`: supervivencia, hornos, cofres, mesas, circuitos,
 * entidades, habitantes, granjas, marcadores e inventario quedaban
 * huérfanos ocupando cuota para siempre (Q-V6-0xx, §19).
 * No toca el registro de mundos: el llamador decide cuándo persistir.
 */
export function purgeWorldData(id) {
    if (typeof id !== 'string' || !id || id === 'debug')
        return 0
    let removed = 0
    for (const key of listRawKeys()) {
        if (!key.startsWith('mcp.world.') || key === WORLDS_KEY)
            continue
        const owned = key.endsWith(`.${id}`) || key.includes(`.${id}.corrupt.`)
        if (owned && removeRaw(key))
            removed++
    }
    return removed
}

/**
 * Publicación opt-in en la facade del juego. El botón de la lista de mundos
 * (Frente D) importa este módulo y llama a installWorldTransfer(__game.shell);
 * así el núcleo no tiene que editar game-shell.js (propiedad del orquestador).
 */
export function installWorldTransfer(shell = globalThis.__game?.shell) {
    if (!shell || typeof shell !== 'object')
        return null
    shell.exportWorld = exportWorld
    shell.importWorld = importWorld
    return shell
}

export const worldStore = {
    WORLDS_KEY, read, write, readWorlds, writeWorlds, exists,
    exportWorld, importWorld, purgeWorldData, installWorldTransfer,
    WORLD_EXPORT_FORMAT, WORLD_EXPORT_VERSION,
}
export default worldStore
