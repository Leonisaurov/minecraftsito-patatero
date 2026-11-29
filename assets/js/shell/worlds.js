"use strict"

import { getRegistries } from '../mods/api.js'
import { edits } from './edits.js'
import {
    readWorlds, writeWorlds, exists as worldExists,
} from './world-store.js'

const SETTINGS_KEY = 'mcp.settings.v1'
export const NAME_MAX = 24
const TOUCH_MODES = ['auto', 'on', 'off']

const emptyState = () => ({ worlds: [], lastWorldId: null })
const emptySettings = () => ({ touch: 'auto' })

function read(key) {
    try {
        const raw = localStorage.getItem(key)
        return raw == null ? null : JSON.parse(raw)
    } catch {
        return null
    }
}

function write(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value))
        return true
    } catch {
        return false
    }
}

function finite(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function cleanEntry(raw) {
    if (!raw || typeof raw.id !== 'string' || !raw.id)
        return null
    return {
        id: raw.id.slice(0, 64),
        version: typeof raw.version === 'string' ? raw.version.slice(0, 32) : '',
        enabled: raw.enabled === true,
    }
}

function currentSnapshot() {
    const registry = getRegistries()
    const mods = Array.isArray(registry.mods)
        ? registry.mods.map(cleanEntry).filter(Boolean)
        : []
    return {
        mods,
        generator: typeof registry.generation.generator === 'string'
            ? registry.generation.generator.slice(0, 64) : 'default',
        genVersion: finite(registry.generation.genVersion, 1),
    }
}

function cleanWorld(raw) {
    if (!raw || typeof raw !== 'object')
        return null
    if (typeof raw.id !== 'string' || !raw.id || typeof raw.seed !== 'string' || !raw.seed)
        return null
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, NAME_MAX) : ''
    if (!name)
        return null
    const createdAt = finite(raw.createdAt, Date.now())
    const snapshot = currentSnapshot()
    return {
        id: raw.id.slice(0, 64),
        name,
        seed: raw.seed.slice(0, 128),
        createdAt,
        lastPlayed: finite(raw.lastPlayed, createdAt),
        mods: Array.isArray(raw.mods) ? raw.mods.map(cleanEntry).filter(Boolean) : snapshot.mods,
        generator: typeof raw.generator === 'string' ? raw.generator.slice(0, 64) : snapshot.generator,
        genVersion: finite(raw.genVersion, snapshot.genVersion),
    }
}

function makeId(name) {
    const random = globalThis.crypto?.randomUUID?.() ??
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    return `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16) || 'mundo'}-${random}`
}

function makeSeed(name, id) {
    let hash = 0x811c9dc5
    for (const char of `${name}\0${id}`) {
        hash ^= char.codePointAt(0)
        hash = Math.imul(hash, 0x01000193)
    }
    return `mundo-${(hash >>> 0).toString(16)}`
}

export const worlds = {
    load() {
        const raw = readWorlds()
        if (!raw || typeof raw !== 'object' || !Array.isArray(raw.worlds))
            return emptyState()
        const list = raw.worlds.map(cleanWorld).filter(Boolean)
        const lastWorldId = typeof raw.lastWorldId === 'string' &&
            list.some(world => world.id === raw.lastWorldId) ? raw.lastWorldId : null
        return { worlds: list, lastWorldId }
    },

    list() {
        return this.load().worlds
    },

    get(id) {
        if (typeof id !== 'string')
            return null
        return this.load().worlds.find(world => world.id === id) ?? null
    },

    /** Consulta barata delegada al dueño de la clave (sin leer el JSON aquí). */
    exists(id) {
        return worldExists(id)
    },

    /** Fija la semilla de un mundo existente; false si no existe o no es válida. */
    setSeed(id, seed) {
        if (typeof id !== 'string' || !id || typeof seed !== 'string' || !seed)
            return false
        const state = readWorlds()
        if (!state || !Array.isArray(state.worlds))
            return false
        const world = state.worlds.find(item => item?.id === id)
        if (!world)
            return false
        world.seed = seed.slice(0, 128)
        return writeWorlds(state)
    },

    create(name) {
        const clean = typeof name === 'string' ? name.trim().slice(0, NAME_MAX) : ''
        if (!clean)
            return null
        const state = this.load()
        let id
        do {
            id = makeId(clean)
        } while (state.worlds.some(world => world.id === id))
        const now = Date.now()
        state.worlds.push({
            id,
            name: clean,
            seed: makeSeed(clean, id),
            createdAt: now,
            lastPlayed: now,
            ...currentSnapshot(),
        })
        state.lastWorldId = id
        return writeWorlds(state) ? id : null
    },

    /** Cambia solo el nombre de un mundo; conserva id, semilla y metadatos. */
    rename(id, name) {
        const clean = typeof name === 'string' ? name.trim().slice(0, NAME_MAX) : ''
        if (!clean)
            return false
        const state = this.load()
        const world = state.worlds.find(item => item.id === id)
        if (!world)
            return false
        world.name = clean
        return writeWorlds(state)
    },

    play(id) {
        const state = this.load()
        const world = state.worlds.find(item => item.id === id)
        if (!world)
            return false
        world.lastPlayed = Date.now()
        state.lastWorldId = id
        return writeWorlds(state)
    },

    remove(id) {
        const state = this.load()
        const before = state.worlds.length
        state.worlds = state.worlds.filter(world => world.id !== id)
        if (state.worlds.length === before)
            return false
        edits.clear(id)
        if (state.lastWorldId === id)
            state.lastWorldId = null
        return writeWorlds(state)
    },

    /** Actualiza la configuración de mods/generador guardada para un mundo. */
    snapshot(id) {
        const state = this.load()
        const world = state.worlds.find(item => item.id === id)
        if (!world)
            return false
        Object.assign(world, currentSnapshot())
        return writeWorlds(state)
    },

    /** Compara la configuración guardada del mundo con los mods activos. */
    modsChanged(world) {
        if (!world)
            return false
        const current = currentSnapshot()
        if ((world.generator ?? 'default') !== current.generator ||
            (world.genVersion ?? 1) !== current.genVersion)
            return true
        const before = Array.isArray(world.mods) ? world.mods : []
        if (before.length !== current.mods.length)
            return true
        const key = entry => `${entry.id}@${entry.version}:${entry.enabled}`
        const oldKeys = before.map(cleanEntry).filter(Boolean).map(key).sort()
        const newKeys = current.mods.map(key).sort()
        return oldKeys.some((value, index) => value !== newKeys[index])
    },

    last() {
        return this.load().lastWorldId
    },
}

export const settings = {
    get() {
        const raw = read(SETTINGS_KEY)
        const touch = raw && typeof raw === 'object' && TOUCH_MODES.includes(raw.touch)
            ? raw.touch : 'auto'
        return { touch }
    },

    set(patch) {
        const current = this.get()
        if (patch && typeof patch === 'object' && TOUCH_MODES.includes(patch.touch))
            current.touch = patch.touch
        return write(SETTINGS_KEY, current)
    },
}
