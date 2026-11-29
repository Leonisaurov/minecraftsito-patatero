"use strict"

// Único dueño de la persistencia de mundos. En assets/js sólo este archivo
// menciona la clave: worlds.js, edits.js y game-shell.js importan de aquí.
export const WORLDS_KEY = 'mcp.worlds.v1'

export function read(key = WORLDS_KEY) {
    try {
        const raw = globalThis.localStorage?.getItem(key)
        return raw == null ? null : JSON.parse(raw)
    } catch {
        return null
    }
}

export function write(key, value) {
    try {
        globalThis.localStorage?.setItem(key, JSON.stringify(value))
        return true
    } catch {
        return false
    }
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
