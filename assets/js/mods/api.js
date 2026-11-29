"use strict"

// Registro central de mods. No importa graphics.js ni ningún otro módulo del
// juego: así boot.js puede cargarlo antes de que se creen los assets.
const ID_PATTERN = /^[a-z0-9-]+$/

// Comandos y vistas del núcleo: un mod no puede reemplazarlos en silencio.
const RESERVED_COMMANDS = new Set([
    'help', 'confirm', 'mod', 'reset', 'save', 'give', 'set', 'tp',
    'seed', 'world', 'inventory', 'clear', 'cancel',
])
const RESERVED_VIEWS = new Set([
    'frame', 'linear', 'text', 'button', 'image', 'input', 'scroll', 'slot',
])

const MAX_ERRORS = 50
const WARN_LIMIT = 3

const DEFAULT_BLOCKS = [
    'grass', 'empanadillas', 'air', 'cobblestone', 'command', 'flor',
    'hojas', 'ladder', 'pasto', 'tienda', 'tierra', 'tnt-1', 'tnt-2',
    'tnt', 'trabajo', 'trigo-2', 'trigo-3', 'trigo-4', 'trigo', 'tronco',
    'wood', 'cat-flower',
]

const DEFAULT_BIOMES = {
    llanura: { temperature: 0.5, humidity: 0.5, surface: 'grass', subSurface: 'tierra', cave: 'cobblestone', deep: 'command', trees: 0.12 },
    bosque: { temperature: 0.42, humidity: 0.82, surface: 'grass', subSurface: 'tierra', cave: 'cobblestone', deep: 'command', trees: 0.3 },
    desierto: { temperature: 0.88, humidity: 0.16, surface: 'pasto', subSurface: 'tierra', cave: 'cobblestone', deep: 'command', trees: 0.02 },
    nieve: { temperature: 0.12, humidity: 0.6, surface: 'pasto', subSurface: 'tierra', cave: 'cobblestone', deep: 'command', trees: 0.08 },
}

const state = {
    blocks: Object.create(null),
    blockBases: Object.create(null),
    blockOverrides: Object.create(null),
    items: Object.create(null),
    textures: Object.create(null),
    biomes: Object.create(null),
    generators: Object.create(null),
    recipes: [],
    commands: new Map(),
    views: Object.create(null),
    hooks: Object.create(null),
    mods: [],
    warnings: [],
    errors: [],
    generation: { generator: 'default', genVersion: 1 },
    listeners: new Set(),
}

let order = 0
let currentMod = 'core'

// Tres bloques usan históricamente una imagen con otro nombre; sembrar la
// ruta real evita que una sobreescritura "restaure" un PNG inexistente.
const DEFAULT_TEXTURE_PATHS = {
    grass: 'pasto',
    empanadillas: 'Empanadillas',
    tienda: 'tierra',
}

for (const id of DEFAULT_BLOCKS) {
    const texture = DEFAULT_TEXTURE_PATHS[id] ?? id
    const def = { id, texture }
    state.blocks[id] = def
    state.blockBases[id] = { ...def }
    state.blockOverrides[id] = []
    state.textures[id] = texture
}

for (const [id, def] of Object.entries(DEFAULT_BIOMES))
    state.biomes[id] = { id, ...def }

export function getRegistries() {
    return state
}

export function setCurrentMod(id) {
    currentMod = typeof id === 'string' ? id : 'core'
}

export function warn(message) {
    const entry = { mod: currentMod, message: String(message) }
    state.warnings.push(entry)
    console.warn(`[mods] ${entry.message}`)
    return entry
}

const hookFailures = Object.create(null)

function capErrors() {
    if (state.errors.length > MAX_ERRORS)
        state.errors.splice(0, state.errors.length - MAX_ERRORS)
}

// `dedupe` agrupa los fallos repetidos (p. ej. un hook que lanza en cada frame):
// un solo registro con contador, avisos solo para los primeros WARN_LIMIT.
export function fail(scope, error, options = {}) {
    const message = error instanceof Error ? error.message : String(error)
    if (options.dedupe) {
        const rec = hookFailures[scope] ?? (hookFailures[scope] = { count: 0, entry: null })
        rec.count++
        if (rec.entry && state.errors.includes(rec.entry)) {
            rec.entry.count = rec.count
            rec.entry.message = message
            if (rec.count <= WARN_LIMIT)
                console.warn(`[mods] ${scope}: ${message} (x${rec.count})`)
            return rec.entry
        }
        const entry = { mod: currentMod, scope, message, count: rec.count }
        state.errors.push(entry)
        capErrors()
        rec.entry = entry
        console.warn(`[mods] ${scope}: ${message}`)
        return entry
    }
    const entry = { mod: currentMod, scope, message, count: 1 }
    state.errors.push(entry)
    capErrors()
    console.warn(`[mods] ${scope}: ${message}`)
    return entry
}

export function onChange(listener) {
    if (typeof listener !== 'function')
        return () => {}
    state.listeners.add(listener)
    return () => state.listeners.delete(listener)
}

function emit() {
    for (const listener of state.listeners) {
        try {
            listener(state)
        } catch (error) {
            fail('listener', error)
        }
    }
}

function validId(id, kind) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
        warn(`${kind}: id no válido ${JSON.stringify(id)}`)
        return false
    }
    return true
}

function recomputeBlock(id) {
    const base = state.blockBases[id]
    if (!base)
        return null
    const patches = state.blockOverrides[id]
        .slice()
        .sort((a, b) => a.priority - b.priority || a.order - b.order)
    const effective = { ...base }
    for (const patch of patches)
        Object.assign(effective, patch.value)
    state.blocks[id] = effective
    state.textures[id] = effective.texture ?? id
    return effective
}

export function registerBlock(id, def = {}) {
    if (!validId(id, 'registerBlock') || state.blockBases[id]) {
        if (state.blockBases[id])
            warn(`registerBlock: ${id} ya existe; usa overrideBlock`)
        return null
    }
    const base = { id, texture: id, ...def }
    state.blockBases[id] = base
    state.blockOverrides[id] = []
    recomputeBlock(id)
    emit()
    return state.blocks[id]
}

export function overrideBlock(id, patch, options = {}) {
    if (!validId(id, 'overrideBlock') || !state.blockBases[id]) {
        warn(`overrideBlock: ${id} no existe`)
        return false
    }
    if (!patch || typeof patch !== 'object') {
        warn(`overrideBlock: parche inválido para ${id}`)
        return false
    }
    const priority = Number.isFinite(options.priority) ? options.priority : 100
    state.blockOverrides[id].push({
        value: { ...patch },
        priority,
        order: order++,
        mod: currentMod,
    })
    recomputeBlock(id)
    emit()
    return true
}

export function registerTexture(blockId, path) {
    if (!validId(blockId, 'registerTexture') || typeof path !== 'string' || !ID_PATTERN.test(path)) {
        warn(`registerTexture: destino o textura no válidos (${blockId} -> ${path})`)
        return false
    }
    return overrideBlock(blockId, { texture: path })
}

export function registerItem(id, def = {}) {
    if (!validId(id, 'registerItem') || state.items[id]) {
        if (state.items[id])
            warn(`registerItem: ${id} ya existe`)
        return null
    }
    state.items[id] = { id, texture: id, ...def }
    emit()
    return state.items[id]
}

export function registerBiome(id, def = {}) {
    if (!validId(id, 'registerBiome') || state.biomes[id]) {
        if (state.biomes[id])
            warn(`registerBiome: ${id} ya existe`)
        return null
    }
    state.biomes[id] = {
        id,
        temperature: 0.5,
        humidity: 0.5,
        surface: 'grass',
        subSurface: 'tierra',
        cave: 'cobblestone',
        deep: 'command',
        trees: 0.1,
        ...def,
    }
    emit()
    return state.biomes[id]
}

export function registerGenerator(name, fn) {
    if (!validId(name, 'registerGenerator') || typeof fn !== 'function') {
        warn(`registerGenerator: generador no válido (${name})`)
        return false
    }
    if (state.generators[name])
        warn(`registerGenerator: ${name} ya existe; se sustituye`)
    state.generators[name] = fn
    emit()
    return true
}

export function useGenerator(name) {
    if (typeof name !== 'string' || name === 'default') {
        state.generation.generator = 'default'
        return true
    }
    if (!state.generators[name]) {
        warn(`useGenerator: ${name} no está registrado`)
        return false
    }
    state.generation.generator = name
    return true
}

export function addRecipe(scheme, result) {
    if (!result || typeof result !== 'object') {
        warn('addRecipe: resultado no válido')
        return false
    }
    state.recipes.push([scheme, result])
    emit()
    return true
}

export function addHook(name, fn, options = {}) {
    if (typeof name !== 'string' || typeof fn !== 'function') {
        warn(`addHook: hook no válido (${name})`)
        return false
    }
    const priority = Number.isFinite(options.priority) ? options.priority : 100
    const list = state.hooks[name] ?? (state.hooks[name] = [])
    list.push({ fn, priority, order: order++, mod: currentMod })
    list.sort((a, b) => a.priority - b.priority || a.order - b.order)
    return true
}

export function notify(name, context = {}) {
    const hooks = state.hooks[name]
    if (!hooks)
        return context
    for (const hook of hooks) {
        try {
            const value = hook.fn(context)
            if (value !== undefined)
                context.result = value
        } catch (error) {
            fail(`hook:${name}`, error, { dedupe: true })
        }
    }
    return context
}

export function registerCommand(name, handler) {
    const clean = String(name ?? '').replace(/^\/+/, '')
    if (!ID_PATTERN.test(clean) || typeof handler !== 'function') {
        warn(`registerCommand: comando no válido (${name})`)
        return false
    }
    if (RESERVED_COMMANDS.has(clean)) {
        warn(`registerCommand: /${clean} está reservado; no se puede reemplazar`)
        return false
    }
    state.commands.set(clean, handler)
    emit()
    return true
}

export function registerView(tag, factory) {
    if (!validId(tag, 'registerView') || typeof factory !== 'function') {
        warn(`registerView: vista no válida (${tag})`)
        return false
    }
    if (RESERVED_VIEWS.has(tag)) {
        warn(`registerView: la vista ${tag} está reservada; no se puede reemplazar`)
        return false
    }
    state.views[tag] = factory
    emit()
    return true
}

export const api = {
    registerBlock,
    overrideBlock,
    registerItem,
    addRecipe,
    registerBiome,
    registerGenerator,
    useGenerator,
    addHook,
    notify,
    registerCommand,
    registerView,
    registerTexture,
    getRegistries,
}
