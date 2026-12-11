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
    'hojas', 'horno', 'ladder', 'pasto', 'tienda', 'tierra', 'tnt-1', 'tnt-2',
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
    blockOwners: Object.create(null),
    items: Object.create(null),
    itemOwners: Object.create(null),
    textures: Object.create(null),
    biomes: Object.create(null),
    biomeOwners: Object.create(null),
    generators: Object.create(null),
    generatorOwners: Object.create(null),
    recipes: [],
    commands: new Map(),
    commandOwners: new Map(),
    views: Object.create(null),
    viewOwners: Object.create(null),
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
    state.blockOwners[id] = 'core'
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
    // Mismo tope que errors: un mod ruidoso no debe crecer sin límite.
    if (state.warnings.length > MAX_ERRORS)
        state.warnings.splice(0, state.warnings.length - MAX_ERRORS)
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
            if (options.mod !== undefined)
                rec.entry.mod = options.mod
            if (rec.count <= WARN_LIMIT)
                console.warn(`[mods] ${scope}: ${message} (x${rec.count})`)
            return rec.entry
        }
        const mod = options.mod ?? currentMod
        const entry = { mod, scope, message, count: rec.count }
        state.errors.push(entry)
        capErrors()
        rec.entry = entry
        console.warn(`[mods] ${scope}: ${message}`)
        return entry
    }
    const entry = { mod: options.mod ?? currentMod, scope, message, count: 1 }
    state.errors.push(entry)
    capErrors()
    console.warn(`[mods] ${scope}: ${message}`)
    return entry
}

export function onChange(listener) {
    if (typeof listener !== 'function')
        return () => {}
    state.listeners.add(listener)
    // Registrar el dueño para que clearMod() pueda retirar listener de un mod
    // desactivado; si no, reactivar vuelve a importar y los acumula.
    if (!state.listenerOwners)
        state.listenerOwners = new Map()
    const dispose = () => state.listeners.delete(listener)
    let owners = state.listenerOwners.get(currentMod)
    if (!owners)
        state.listenerOwners.set(currentMod, owners = new Set())
    owners.add(dispose)
    return () => {
        dispose()
        owners.delete(dispose)
    }
}

/**
 * Notifica un cambio. El primer argumento sigue siendo el registro (API
 * existente); el segundo es un evento opcional con el origen del cambio, para
 * que los puentes puedan revertir exactamente lo que aportó un mod.
 */
function emit(payload = {}) {
    for (const listener of state.listeners) {
        try {
            listener(state, payload)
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
    state.blockOwners[id] = currentMod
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
    state.itemOwners[id] = currentMod
    emit()
    return state.items[id]
}

export function registerBiome(id, def = {}) {
    if (!validId(id, 'registerBiome') || state.biomes[id]) {
        if (state.biomes[id])
            warn(`registerBiome: ${id} ya existe`)
        return null
    }
    state.biomeOwners[id] = currentMod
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
    state.generatorOwners[name] = currentMod
    emit({ type: 'generation', ...state.generation })
    return true
}

export function useGenerator(name) {
    if (typeof name !== 'string' || name === 'default') {
        state.generation.generator = 'default'
    } else if (!state.generators[name]) {
        warn(`useGenerator: ${name} no está registrado`)
        return false
    } else {
        state.generation.generator = name
    }
    emit({ type: 'generation', ...state.generation })
    return true
}

/**
 * Generador efectivo del registro. No importa nada del juego: el shell es quien
 * enlaza `fn` al Map (map.js no importa este módulo para evitar el ciclo).
 * `version` identifica la configuración de generación, no al mod dueño.
 */
export function getActiveGenerator() {
    const name = typeof state.generation?.generator === 'string'
        ? state.generation.generator : 'default'
    const version = Number.isFinite(state.generation?.genVersion)
        ? state.generation.genVersion : 1
    const registered = name === 'default' ? null : state.generators[name]
    return { name, version, fn: typeof registered === 'function' ? registered : null }
}

export function addRecipe(scheme, result) {
    if (!result || typeof result !== 'object') {
        warn('addRecipe: resultado no válido')
        return false
    }
    const entry = [scheme, result]
    // Metadato no enumerable: los consumidores siguen viendo [scheme, result].
    Object.defineProperty(entry, 'mod', {
        value: currentMod, enumerable: false, configurable: true,
    })
    state.recipes.push(entry)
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

export function removeHook(name, fn) {
    const list = state.hooks[name]
    if (!list)
        return false
    const index = list.findIndex(hook => hook.fn === fn)
    if (index < 0)
        return false
    list.splice(index, 1)
    if (!list.length)
        delete state.hooks[name]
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
    state.commandOwners.set(clean, currentMod)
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
    state.viewOwners[tag] = currentMod
    emit()
    return true
}

/**
 * Quita todo lo que registró un mod. Es una operación aditiva: las firmas
 * anteriores siguen iguales, y el evento emitido permite al puente de assets
 * revertir las mutaciones que había aplicado sobre BLOCKS/ITEMS.
 */
export function clearMod(modId) {
    if (typeof modId !== 'string' || !modId || modId === 'core')
        return false

    const overrides = new Set()
    for (const [id, list] of Object.entries(state.blockOverrides)) {
        const kept = list.filter(patch => patch.mod !== modId)
        if (kept.length !== list.length) {
            state.blockOverrides[id] = kept
            overrides.add(id)
        }
    }
    for (const id of overrides)
        recomputeBlock(id)

    const blocks = []
    for (const id of Object.keys(state.blockBases)) {
        if (state.blockOwners[id] !== modId)
            continue
        delete state.blockBases[id]
        delete state.blockOverrides[id]
        delete state.blocks[id]
        delete state.textures[id]
        delete state.blockOwners[id]
        blocks.push(id)
    }
    const items = []
    for (const id of Object.keys(state.items)) {
        if (state.itemOwners[id] !== modId)
            continue
        delete state.items[id]
        delete state.itemOwners[id]
        items.push(id)
    }
    const hooks = []
    for (const [name, list] of Object.entries(state.hooks)) {
        const kept = list.filter(hook => hook.mod !== modId)
        if (kept.length !== list.length) {
            hooks.push(name)
            if (kept.length)
                state.hooks[name] = kept
            else
                delete state.hooks[name]
        }
    }

    const commands = []
    // La consola tiene su propia copia de los comandos (bridgeApi). api.js no
    // conoce ni toca globales: entrega `commandRuns` al suscriptor que decidirá
    // podar su copia solo mientras siga apuntando al handler del mod.
    const commandRuns = {}
    for (const [name, owner] of state.commandOwners) {
        if (owner !== modId)
            continue
        const spec = state.commands.get(name)
        const run = typeof spec === 'function' ? spec : spec?.run
        state.commands.delete(name)
        state.commandOwners.delete(name)
        commands.push(name)
        if (typeof run === 'function')
            commandRuns[name] = run
    }

    const generators = []
    for (const name of Object.keys(state.generators)) {
        if (state.generatorOwners[name] !== modId)
            continue
        delete state.generators[name]
        delete state.generatorOwners[name]
        generators.push(name)
    }
    if (generators.includes(state.generation?.generator)) {
        state.generation.generator = 'default'
        // game-shell sólo relinka el Map cuando recibe este evento; sin él el
        // generador del mod desactivado seguía activo en el mundo.
        emit({ type: 'generation', ...state.generation })
    }

    const biomes = []
    for (const id of Object.keys(state.biomes)) {
        if (state.biomeOwners[id] !== modId)
            continue
        delete state.biomes[id]
        delete state.biomeOwners[id]
        biomes.push(id)
    }

    const views = []
    for (const tag of Object.keys(state.views)) {
        if (state.viewOwners[tag] !== modId)
            continue
        delete state.views[tag]
        delete state.viewOwners[tag]
        views.push(tag)
    }

    const recipes = []
    for (let index = state.recipes.length - 1; index >= 0; index--) {
        if (state.recipes[index]?.mod !== modId)
            continue
        recipes.push(state.recipes[index])
        state.recipes.splice(index, 1)
    }
    recipes.reverse()

    // Retirar los listeners que este mod registró: si no, al reactivar se
    // vuelve a importar el módulo y nhau muchos listeners para el mismo evento.
    for (const dispose of state.listenerOwners?.get(modId) ?? [])
        dispose()
    state.listenerOwners?.delete(modId)

    if (!blocks.length && !items.length && !overrides.size && !hooks.length &&
        !commands.length && !generators.length && !biomes.length &&
        !views.length && !recipes.length)
        return false
    emit({
        type: 'mod-disabled', mod: modId, blocks, items,
        overrides: [...overrides], hooks, commands, commandRuns, generators,
        biomes, recipes, views,
    })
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
    getActiveGenerator,
    addHook,
    removeHook,
    notify,
    registerCommand,
    registerView,
    registerTexture,
    getRegistries,
    clearMod,
}
