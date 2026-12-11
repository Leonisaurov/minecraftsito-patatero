"use strict"

import {
    api, getRegistries, setCurrentMod, notify, warn, fail, clearMod,
} from './api.js'
import {
    readVersioned, writeVersioned, registerSchema, watchStorage,
} from '../shell/storage.js'

const SETTINGS_KEY = 'mcp.mods.v1'
const CATALOG_URL = 'mods/mods.json'
const ID_PATTERN = /^[a-z0-9-]+$/
// Slash inicial opcional: el catálogo usa rutas relativas al documento
// (mods/<id>/...) para funcionar servido desde raíz o bajo subdirectorio.
const FILE_PATTERN = /^\/?mods\/[a-z0-9-]+\/(mod\.json|index\.js)$/

// Los import() dinámicos resuelven contra el MÓDULO, no el documento; las
// rutas del catálogo son relativas al documento. Resolverlas contra
// baseURI las hace absolutas sin cambiar la semántica en raíz.
function docUrl(path) {
    try { return new URL(path, globalThis.document?.baseURI ?? globalThis.location?.href).href }
    catch { return path }
}

// v0 = {enabled, present, unreadable} sin `v`; v1 conserva sólo los booleanos
// con id válido (present/unreadable son estado de sesión).
registerSchema(SETTINGS_KEY, {
    version: 1,
    migrations: {
        0: data => {
            const enabled = {}
            if (data && typeof data === 'object' && data.enabled &&
                typeof data.enabled === 'object') {
                for (const [id, value] of Object.entries(data.enabled)) {
                    if (ID_PATTERN.test(id) && typeof value === 'boolean')
                        enabled[id] = value
                }
            }
            return { enabled }
        },
    },
    validate: value => value && typeof value === 'object' &&
        value.enabled && typeof value.enabled === 'object'
        ? null : new Error('enabled no es un objeto'),
})

let entries = []
let manifestsById = new globalThis.Map()
let loading = null
let settingsCache = null

// Una sola lectura por carga: un JSON corrupto no dispara un fail() por mod.
function readSettings() {
    if (settingsCache)
        return settingsCache
    const result = readVersioned(SETTINGS_KEY)
    const unreadable = result.status === 'corrupt'
    if (unreadable)
        warn('settings: preferencias ilegibles; mods desactivados por defecto')
    settingsCache = {
        enabled: result.value?.enabled ? { ...result.value.enabled } : {},
        // Instalación nueva (clave ausente) => respetar el catálogo; con
        // preferencias guardadas, un mod sin entrada se considera apagado.
        present: result.status !== 'absent',
        unreadable,
    }
    return settingsCache
}

function writeSettings(settings) {
    if (!writeVersioned(SETTINGS_KEY, 1, { enabled: settings.enabled })) {
        fail('settings', new Error('no se pudo escribir mcp.mods.v1'))
        return false
    }
    settingsCache = {
        enabled: { ...settings.enabled }, present: true, unreadable: false,
    }
    return true
}

// Otra pestaña cambió las preferencias: invalidar la caché para que el
// siguiente readSettings() vea el estado nuevo.
watchStorage(key => {
    if (key === SETTINGS_KEY)
        settingsCache = null
})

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

export async function enable(id) {
    if (!ID_PATTERN.test(id) || !entries.some(mod => mod.id === id))
        return false
    const manifest = manifestsById.get(id)
    if (!manifest?.indexPath) {
        fail(`enable:${id}`, new Error('sin manifest; recarga la página'))
        return false
    }
    const settings = readSettings()
    const next = {
        enabled: { ...settings.enabled }, present: true, unreadable: false,
    }
    next.enabled[id] = true
    if (!writeSettings(next))
        return false
    // Reactivar en la MISMA sesión debe volver a ejecutar index.js (el import
    // normal está en caché, por eso se añade un query distinto). Esperar al
    // import para no informar de éxito si el registro falla.
    setCurrentMod(id)
    try {
        await import(`${docUrl(manifest.indexPath)}?enable=${Date.now()}`)
    } catch (error) {
        fail(`import:${id}`, error)
        next.enabled[id] = false
        writeSettings(next)
        return false
    } finally {
        setCurrentMod('core')
        getRegistries().mods = details()
        notify('commands:register', { mods: details() })
    }
    return true
}

export function disable(id) {
    if (!ID_PATTERN.test(id) || !entries.some(mod => mod.id === id))
        return false
    const settings = readSettings()
    const next = {
        enabled: { ...settings.enabled }, present: true, unreadable: false,
    }
    next.enabled[id] = false
    // Persistir PRIMERO: si la escritura falla (cuota, versión futura), el
    // registro en vivo no debe revertirse mientras el disco dice otra cosa.
    if (!writeSettings(next))
        return false
    clearMod(id)
    return true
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
    const text = String(value ?? '')
    if (!/^1(?:\.\d+){1,2}$/.test(text))
        return NaN
    return Number(text.split('.')[0])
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
            else
                warn(`dependencia no encontrada: ${mod.id} -> ${dep}`)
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
    for (const field of ['depends', 'loadAfter']) {
        const value = manifest[field]
        if (value !== undefined &&
            (!Array.isArray(value) || value.some(dep => typeof dep !== 'string')))
            throw new Error(`${entry.path}: ${field} debe ser una lista de ids`)
    }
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
    // Leer TODOS los manifests (incluso desactivados) para que enable() en
    // caliente sepa qué index.js importar; antes sólo estaban los activos.
    const allManifests = []
    for (const entry of found) {
        try {
            allManifests.push(await loadManifest(entry))
        } catch (error) {
            fail(`manifest:${entry.id}`, error)
        }
    }
    const enabledIds = new Set(found.filter(isEnabled).map(entry => entry.id))
    const manifests = allManifests.filter(manifest => enabledIds.has(manifest.id))

    let ordered
    try {
        ordered = sortByDependencies(manifests)
    } catch (error) {
        // Un depends/loadAfter mal formado no debe dejar boot.js sin mods:
        // descartar sólo los manifests inválidos y seguir con los buenos.
        fail('dependencies', error)
        const sane = manifests.filter(mod =>
            (mod.depends === undefined || Array.isArray(mod.depends)) &&
            (mod.loadAfter === undefined || Array.isArray(mod.loadAfter)))
        try {
            ordered = sortByDependencies(sane)
        } catch {
            ordered = []
        }
    }
    for (const mod of ordered) {
        if (!validPath(mod.indexPath)) {
            fail(`import:${mod.id}`, new Error(`ruta no permitida: ${mod.indexPath}`))
            continue
        }
        setCurrentMod(mod.id)
        try {
            await import(docUrl(mod.indexPath))
        } catch (error) {
            fail(`import:${mod.id}`, error)
        } finally {
            setCurrentMod('core')
        }
    }
    setCurrentMod('core')
    manifestsById = new globalThis.Map(allManifests.map(mod => [mod.id, mod]))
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
