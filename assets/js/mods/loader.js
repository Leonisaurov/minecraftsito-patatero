"use strict"

import {
    api, getRegistries, setCurrentMod, notify, warn, fail, clearMod,
} from './api.js'

const SETTINGS_KEY = 'mcp.mods.v1'
const CATALOG_URL = '/mods/mods.json'
const ID_PATTERN = /^[a-z0-9-]+$/
const FILE_PATTERN = /^\/mods\/[a-z0-9-]+\/(mod\.json|index\.js)$/

let entries = []
let manifestsById = new globalThis.Map()
let loading = null
let settingsCache = null

// Una sola lectura por carga: un JSON corrupto no dispara un fail() por mod.
function readSettings() {
    if (settingsCache)
        return settingsCache
    let parsed = null
    let unreadable = false
    try {
        const raw = localStorage.getItem(SETTINGS_KEY)
        parsed = raw == null ? null : JSON.parse(raw)
    } catch (error) {
        unreadable = true
    }
    const valid = !unreadable && parsed && typeof parsed === 'object' &&
        parsed.enabled && typeof parsed.enabled === 'object'
    if (unreadable)
        warn('settings: preferencias ilegibles; mods desactivados por defecto')
    settingsCache = {
        enabled: valid ? { ...parsed.enabled } : {},
        present: valid || unreadable,
        unreadable,
    }
    return settingsCache
}

function writeSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
        settingsCache = {
            enabled: { ...settings.enabled }, present: true, unreadable: false,
        }
        return true
    } catch (error) {
        fail('settings', error)
        return false
    }
}

function isEnabled(mod) {
    const settings = readSettings()
    if (settings.unreadable)
        return false
    const stored = settings.enabled[mod.id]
    if (typeof stored === 'boolean')
        return stored
    // Instalación nueva: se respeta el catálogo. Si el usuario ya guardó
    // preferencias, un mod sin entrada se considera desactivado.
    if (settings.present)
        return false
    return mod.enabled !== false
}

/** Identificadores de los mods del catálogo (compatibles con la consola). */
export function list() {
    return entries.map(mod => mod.id)
}

/** Detalle para la pantalla de mods: id, versión y estado. */
export function details() {
    return entries.map(entry => {
        const mod = manifestsById.get(entry.id) ?? entry
        return {
            id: mod.id,
            name: mod.name ?? mod.id,
            version: mod.version ?? '',
            enabled: isEnabled(mod),
        }
    })
}

export function enable(id) {
    if (!ID_PATTERN.test(id) || !entries.some(mod => mod.id === id))
        return false
    const settings = readSettings()
    const next = {
        enabled: { ...settings.enabled }, present: true, unreadable: false,
    }
    next.enabled[id] = true
    return writeSettings(next)
}

export function disable(id) {
    if (!ID_PATTERN.test(id) || !entries.some(mod => mod.id === id))
        return false
    const settings = readSettings()
    const next = {
        enabled: { ...settings.enabled }, present: true, unreadable: false,
    }
    next.enabled[id] = false
    // Revertir en caliente: el registro no debe quedar mutado tras desactivar.
    clearMod(id)
    return writeSettings(next)
}

function validPath(path) {
    return typeof path === 'string' && FILE_PATTERN.test(path)
}

async function fetchJSON(path) {
    const response = await fetch(path)
    if (!response.ok)
        throw new Error(`${path}: HTTP ${response.status}`)
    return response.json()
}

function majorVersion(value) {
    const major = String(value ?? '').split('.')[0]
    return /^\d+$/.test(major) ? Number(major) : NaN
}

function sortByDependencies(mods) {
    const byId = new Map(mods.map(mod => [mod.id, mod]))
    const sorted = []
    const visiting = new Set()
    const visit = mod => {
        if (sorted.includes(mod))
            return
        if (visiting.has(mod.id)) {
            warn(`dependencies: ciclo que involucra a ${mod.id}`)
            return
        }
        visiting.add(mod.id)
        const deps = [...(mod.depends ?? []), ...(mod.loadAfter ?? [])]
        for (const dep of deps) {
            const other = byId.get(dep)
            if (other)
                visit(other)
        }
        visiting.delete(mod.id)
        sorted.push(mod)
    }
    for (const mod of mods)
        visit(mod)
    return sorted
}

async function loadManifest(entry) {
    if (!validPath(entry.path))
        throw new Error(`ruta no permitida: ${entry.path}`)
    const manifest = await fetchJSON(entry.path)
    if (!manifest || typeof manifest !== 'object')
        throw new Error(`${entry.path}: manifiesto no válido`)
    if (!ID_PATTERN.test(manifest.id ?? ''))
        throw new Error(`${entry.path}: id no válido`)
    if (manifest.id !== entry.id)
        throw new Error(`${entry.path}: id ${manifest.id} no coincide con el catálogo (${entry.id})`)
    if (majorVersion(manifest.apiVersion) !== 1)
        throw new Error(`${entry.path}: apiVersion ${manifest.apiVersion} no es compatible con 1.x`)
    return {
        ...entry,
        ...manifest,
        indexPath: entry.path.replace(/mod\.json$/, 'index.js'),
    }
}

async function execute() {
    let catalog
    try {
        catalog = await fetchJSON(CATALOG_URL)
    } catch (error) {
        fail('catalog', error)
        return
    }
    const raw = Array.isArray(catalog) ? catalog : catalog?.mods
    if (!Array.isArray(raw)) {
        fail('catalog', new Error('mods.json sin lista "mods"'))
        return
    }

    const found = []
    const seen = new Set()
    for (const item of raw) {
        if (!item || !ID_PATTERN.test(item.id ?? '') || seen.has(item.id)) {
            warn(`catálogo: entrada no válida o duplicada (${JSON.stringify(item?.id ?? null)})`)
            continue
        }
        seen.add(item.id)
        if (validPath(item.path) && item.path.endsWith('mod.json'))
            found.push({ ...item })
        else
            warn(`catálogo: ruta no permitida para ${item.id}`)
    }

    entries = found
    const enabled = found.filter(isEnabled)
    const manifests = []
    for (const entry of enabled) {
        try {
            manifests.push(await loadManifest(entry))
        } catch (error) {
            fail(`manifest:${entry.id}`, error)
        }
    }

    for (const mod of sortByDependencies(manifests)) {
        if (!validPath(mod.indexPath)) {
            fail(`import:${mod.id}`, new Error(`ruta no permitida: ${mod.indexPath}`))
            continue
        }
        setCurrentMod(mod.id)
        try {
            await import(mod.indexPath)
        } catch (error) {
            fail(`import:${mod.id}`, error)
        } finally {
            setCurrentMod('core')
        }
    }
    setCurrentMod('core')
    manifestsById = new globalThis.Map(manifests.map(mod => [mod.id, mod]))
    getRegistries().mods = details()
    notify('commands:register', { mods: getRegistries().mods })
}

export function load() {
    loading ??= execute()
    return loading
}

export const loader = {
    load,
    list,
    details,
    enable,
    disable,
    get errors() {
        return getRegistries().errors
    },
    get ready() {
        return loading != null && state.ready
    },
}

// Se rellena desde boot.js una vez completada la carga; el loader no expone
// un getter nuevo que se consulte en cada frame.
const state = { ready: false }
export function markReady() {
    state.ready = true
}
