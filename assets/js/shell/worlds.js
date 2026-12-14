"use strict"

import { getRegistries } from '../mods/api.js'
import { edits } from './edits.js'
import {
    readWorlds, writeWorlds, exists as worldExists, WORLDS_KEY,
    exportWorld, importWorld, purgeWorldData,
} from './world-store.js'
import {
    readVersioned, writeVersioned, registerSchema, watchStorage, readRaw,
} from './storage.js'
import {
    ZOOM_MODES, CUSTOM_SCALE_MIN, CUSTOM_SCALE_MAX, CUSTOM_SCALE_DEFAULT,
} from '../game/zoom.js'

const SETTINGS_KEY = 'mcp.settings.v1'
export const NAME_MAX = 24
const TOUCH_MODES = ['auto', 'on', 'off']
// Ajustes aditivos de la segunda consolidación (campos nuevos en el mismo
// objeto v1; `touch` conserva su esquema auto/on/off intacto):
//  - `touchAimMode`: 'absolute' (defecto, comportamiento clásico) o 'relative'.
//  - `stickDeadzone`: zona muerta ÚNICA del joystick, en [0.05, 0.4], defecto 0.18.
export const AIM_MODES = ['absolute', 'relative']
export const STICK_DEADZONE_DEFAULT = 0.18
export const STICK_DEADZONE_MIN = 0.05
export const STICK_DEADZONE_MAX = 0.4

// Q-V5-007: volúmenes en [0,1] y silencio de efectos. Nombres canónicos
// consumidos por Frente C: `sfxVolume`, `musicVolume`, `muteSfx`.
export const SFX_VOLUME_DEFAULT = 0.7
export const MUSIC_VOLUME_DEFAULT = 0.45

// V.6 (Frente D): zoom independiente para móvil y escritorio en el MISMO
// objeto v1. Definiciones canónicas en `game/zoom.js` (importadas arriba para
// no duplicar ids); este módulo sólo valida y persiste los campos.
const cleanZoomMode = value => ZOOM_MODES.includes(value) ? value : 'normal'
const cleanZoomScale = value =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.min(CUSTOM_SCALE_MAX, Math.max(CUSTOM_SCALE_MIN, value))
        : CUSTOM_SCALE_DEFAULT

const clamp01 = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.min(1, Math.max(0, value)) : fallback
const cleanDeadzone = value =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.min(STICK_DEADZONE_MAX, Math.max(STICK_DEADZONE_MIN, value))
        : STICK_DEADZONE_DEFAULT
const cleanAimMode = value => AIM_MODES.includes(value) ? value : 'absolute'

// v0 = {touch} sin `v`; v1 añade el campo y valida el modo.
registerSchema(SETTINGS_KEY, {
    version: 1,
    migrations: {
        0: data => ({
            touch: data && TOUCH_MODES.includes(data.touch) ? data.touch : 'auto',
        }),
    },
    validate: value => value && typeof value === 'object' &&
        TOUCH_MODES.includes(value.touch) ? null : new Error('touch no válido'),
})

const emptyState = () => ({ worlds: [], lastWorldId: null })
const emptySettings = () => ({
    touch: 'auto',
    touchAimMode: 'absolute',
    stickDeadzone: STICK_DEADZONE_DEFAULT,
    sfxVolume: SFX_VOLUME_DEFAULT,
    musicVolume: MUSIC_VOLUME_DEFAULT,
    muteSfx: false,
    zoomModeMobile: 'normal',
    zoomScaleMobile: CUSTOM_SCALE_DEFAULT,
    zoomModeDesktop: 'normal',
    zoomScaleDesktop: CUSTOM_SCALE_DEFAULT,
})

function read(key) {
    const result = readVersioned(key)
    return result.value && typeof result.value === 'object' ? result.value : null
}

function write(key, value) {
    return writeVersioned(key, 1, value)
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

// Caché de la lista saneada: list()/get()/play() releían y re-parseaban
// localStorage en cada llamada (worlds.get entra en /world, /save,
// resolveWorld y el autocompletado). La frescura se comprueba con el string
// crudo (getItem sin JSON.parse): así cualquier escritura la invalida, SEA de
// este propio código, de la misma página a pelo (los arneses la siembran así;
// los eventos 'storage' no se disparan en la pestaña que escribe) o de otra.
let worldsCache = null
const invalidateWorlds = () => { worldsCache = null }
watchStorage(key => { if (key === WORLDS_KEY) invalidateWorlds() })

export const worlds = {
    load() {
        const raw = readRaw(WORLDS_KEY)
        if (worldsCache && worldsCache.raw === raw)
            return worldsCache.state
        worldsCache = null
        const state = readWorlds()
        if (!state || typeof state !== 'object' || !Array.isArray(state.worlds))
            return emptyState()
        const list = state.worlds.map(cleanWorld).filter(Boolean)
        const lastWorldId = typeof state.lastWorldId === 'string' &&
            list.some(world => world.id === state.lastWorldId) ? state.lastWorldId : null
        worldsCache = { raw, state: { worlds: list, lastWorldId } }
        return worldsCache.state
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
        const ok = writeWorlds(state)
        invalidateWorlds()
        return ok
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
        const ok = writeWorlds(state)
        invalidateWorlds()
        return ok ? id : null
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
        const ok = writeWorlds(state)
        invalidateWorlds()
        return ok
    },

    play(id) {
        const state = this.load()
        const world = state.worlds.find(item => item.id === id)
        if (!world)
            return false
        world.lastPlayed = Date.now()
        state.lastWorldId = id
        const ok = writeWorlds(state)
        invalidateWorlds()
        return ok
    },

    remove(id) {
        const state = this.load()
        const before = state.worlds.length
        state.worlds = state.worlds.filter(world => world.id !== id)
        if (state.worlds.length === before)
            return false
        if (state.lastWorldId === id) {
            const next = state.worlds.slice()
                .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))[0]
            state.lastWorldId = next?.id ?? null
        }
        // Persistir PRIMERO: si_writeWorlds falla, el mundo sigue en la lista
        // y su delta (incluso el pendiente en debounce) debe sobrevivir.
        const ok = writeWorlds(state)
        invalidateWorlds()
        if (!ok)
            return false
        edits.clear(id) // cancela el debounce y borra el delta ya persistido
        // El resto de subsistemas (supervivencia, hornos, cofres, mesas,
        // circuitos, entidades, habitantes, granjas, marcadores, inventario)
        // también se van: dejarlos era una fuga de cuota (Q-V6-0xx).
        purgeWorldData(id)
        return true
    },

    /** Actualiza la configuración de mods/generador guardada para un mundo. */
    snapshot(id) {
        const state = this.load()
        const world = state.worlds.find(item => item.id === id)
        if (!world)
            return false
        Object.assign(world, currentSnapshot())
        const ok = writeWorlds(state)
        invalidateWorlds()
        return ok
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
        const src = raw && typeof raw === 'object' ? raw : {}
        return {
            touch: TOUCH_MODES.includes(src.touch) ? src.touch : 'auto',
            touchAimMode: cleanAimMode(src.touchAimMode),
            stickDeadzone: cleanDeadzone(src.stickDeadzone),
            sfxVolume: clamp01(src.sfxVolume, SFX_VOLUME_DEFAULT),
            musicVolume: clamp01(src.musicVolume, MUSIC_VOLUME_DEFAULT),
            muteSfx: src.muteSfx === true,
            zoomModeMobile: cleanZoomMode(src.zoomModeMobile),
            zoomScaleMobile: cleanZoomScale(src.zoomScaleMobile),
            zoomModeDesktop: cleanZoomMode(src.zoomModeDesktop),
            zoomScaleDesktop: cleanZoomScale(src.zoomScaleDesktop),
        }
    },

    set(patch) {
        const current = this.get()
        if (patch && typeof patch === 'object') {
            if (TOUCH_MODES.includes(patch.touch))
                current.touch = patch.touch
            if (AIM_MODES.includes(patch.touchAimMode))
                current.touchAimMode = patch.touchAimMode
            if (typeof patch.stickDeadzone === 'number' && Number.isFinite(patch.stickDeadzone))
                current.stickDeadzone = cleanDeadzone(patch.stickDeadzone)
            if (typeof patch.sfxVolume === 'number' && Number.isFinite(patch.sfxVolume))
                current.sfxVolume = clamp01(patch.sfxVolume, current.sfxVolume)
            if (typeof patch.musicVolume === 'number' && Number.isFinite(patch.musicVolume))
                current.musicVolume = clamp01(patch.musicVolume, current.musicVolume)
            if (typeof patch.muteSfx === 'boolean')
                current.muteSfx = patch.muteSfx
            if (ZOOM_MODES.includes(patch.zoomModeMobile))
                current.zoomModeMobile = patch.zoomModeMobile
            if (ZOOM_MODES.includes(patch.zoomModeDesktop))
                current.zoomModeDesktop = patch.zoomModeDesktop
            if (typeof patch.zoomScaleMobile === 'number' && Number.isFinite(patch.zoomScaleMobile))
                current.zoomScaleMobile = cleanZoomScale(patch.zoomScaleMobile)
            if (typeof patch.zoomScaleDesktop === 'number' && Number.isFinite(patch.zoomScaleDesktop))
                current.zoomScaleDesktop = cleanZoomScale(patch.zoomScaleDesktop)
        }
        return write(SETTINGS_KEY, current)
    },
}
