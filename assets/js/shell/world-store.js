"use strict"

// Único dueño de la persistencia de mundos. En assets/js sólo este archivo
// menciona la clave: worlds.js, edits.js y game-shell.js importan de aquí.
import { readVersioned, writeVersioned, registerSchema, readRaw } from './storage.js'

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

export const worldStore = {
    WORLDS_KEY, read, write, readWorlds, writeWorlds, exists,
}
export default worldStore
