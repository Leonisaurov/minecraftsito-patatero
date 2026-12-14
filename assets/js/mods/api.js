"use strict"

// Registro central de mods. No importa graphics.js ni ningún otro módulo del
// juego: así boot.js puede cargarlo antes de que se creen los assets.
const ID_PATTERN = /^[a-z0-9-]+$/

// Comandos y vistas del núcleo: un mod no puede reemplazarlos en silencio.
const RESERVED_COMMANDS = new Set([
    'help', 'confirm', 'mod', 'reset', 'save', 'give', 'set', 'tp',
    'seed', 'world', 'inventory', 'clear', 'cancel', 'gamemode',
    'setblock', 'fill', 'say', 'kill', 'gamerule', 'time', 'execute',
    'summon', 'effect', 'scoreboard', 'tag', 'testfor',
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
    'wood', 'cat-flower', 'bloque-comandos',
]

// IDs materiales del núcleo para validar smelts/fuels sin importar
// graphics (api.js se carga antes que los assets): bloques core sembrados,
// el bloque `agua` (en BLOCKS pero no en DEFAULT_BLOCKS) y el item `stick`.
// Además cuenta lo ya registrado en state.blocks/state.items.
const CORE_KNOWN_IDS = new Set([...DEFAULT_BLOCKS, 'agua', 'stick'])

function knownMaterialId(id) {
    return CORE_KNOWN_IDS.has(id) || Boolean(state.blocks[id]) || Boolean(state.items[id])
}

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
    smelts: [],
    // Pila de historial por clave: el activo es el top; al desactivar un mod
    // solo sale su entrada y se restaura la anterior si sigue registrada.
    smeltStacks: new Map(),
    fuels: Object.create(null),
    fuelStacks: Object.create(null),
    fuelOwners: Object.create(null),
    gamemodes: Object.create(null),
    gamemodeOwners: Object.create(null),
    huds: Object.create(null),
    hudOwners: Object.create(null),
    entities: Object.create(null),
    entityOwners: Object.create(null),
    behaviors: Object.create(null),
    behaviorOwners: Object.create(null),
    particleKinds: Object.create(null),
    particleKindOwners: Object.create(null),
    lightBlocks: Object.create(null),
    lightBlockOwners: Object.create(null),
    effects: Object.create(null),
    effectOwners: Object.create(null),
    crops: Object.create(null),
    cropOwners: Object.create(null),
    foods: Object.create(null),
    foodOwners: Object.create(null),
    signalComponents: Object.create(null),
    signalComponentOwners: Object.create(null),
    machines: Object.create(null),
    machineOwners: Object.create(null),
    containerAdapters: Object.create(null),
    containerAdapterOwners: Object.create(null),
    blockMobilities: Object.create(null),
    blockMobilityOwners: Object.create(null),
    // Etapa V (civilización): registros de habitantes/profesiones/comercio.
    professions: Object.create(null),
    professionOwners: Object.create(null),
    activities: Object.create(null),
    activityOwners: Object.create(null),
    inhabitantTypes: Object.create(null),
    inhabitantTypeOwners: Object.create(null),
    trades: Object.create(null),
    tradeOwners: Object.create(null),
    dialogues: Object.create(null),
    dialogueOwners: Object.create(null),
    structures: Object.create(null),
    structureOwners: Object.create(null),
    lootTables: Object.create(null),
    lootTableOwners: Object.create(null),
    quests: Object.create(null),
    questOwners: Object.create(null),
    workplaces: Object.create(null),
    workplaceOwners: Object.create(null),
    settlementRules: Object.create(null),
    settlementRuleOwners: Object.create(null),
    needs: Object.create(null),
    needOwners: Object.create(null),
    markerKinds: Object.create(null),
    markerKindOwners: Object.create(null),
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

// La textura de un mod no puede salirse de assets/images/: solo nombre de
// fichero plano (admite mayúsculas: texturas core como Empanadillas.png).
const TEXTURE_FILE_PATTERN = /^[A-Za-z0-9-]+$/
function sanitizeTextureOwner(def, id, context) {
    if (def && typeof def === 'object' && 'texture' in def &&
        (typeof def.texture !== 'string' || !TEXTURE_FILE_PATTERN.test(def.texture))) {
        warn(`${context}: textura no válida (${String(def.texture)}); se usa el id`)
        def.texture = id
    }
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
    sanitizeTextureOwner(base, id, `registerBlock ${id}`)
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
    const cleanPatch = { ...patch }
    sanitizeTextureOwner(cleanPatch, id, `overrideBlock ${id}`)
    state.blockOverrides[id].push({
        value: cleanPatch,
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

function sanitizeTool(raw, context) {
    if (raw == null)
        return undefined
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`${context}: tool no válido; se ignora`)
        return undefined
    }
    const speed = Number(raw.speed)
    if (!Number.isFinite(speed) || speed <= 0) {
        warn(`${context}: tool.speed debe ser un número finito > 0; se ignora tool`)
        return undefined
    }
    const types = Array.isArray(raw.types)
        ? raw.types.filter(t => typeof t === 'string' && ID_PATTERN.test(t))
        : []
    if (!types.length)
        warn(`${context}: tool.types vacío o sin ids válidos; se conserva con types=[]`)
    return { ...raw, speed, types }
}

function sanitizeHand(raw, context) {
    if (raw == null)
        return undefined
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`${context}: hand no válido; se ignora`)
        return undefined
    }
    return { ...raw }
}

export function registerItem(id, def = {}) {
    if (!validId(id, 'registerItem') || state.items[id]) {
        if (state.items[id])
            warn(`registerItem: ${id} ya existe`)
        return null
    }
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`registerItem: definición no válida para ${id}`)
        return null
    }
    const item = { id, texture: id, ...def }
    sanitizeTextureOwner(item, id, `registerItem ${id}`)
    const tool = sanitizeTool(def.tool, `registerItem ${id}`)
    if (tool)
        item.tool = tool
    else
        delete item.tool
    const hand = sanitizeHand(def.hand, `registerItem ${id}`)
    if (hand)
        item.hand = hand
    else
        delete item.hand
    state.items[id] = item
    state.itemOwners[id] = currentMod
    emit()
    return state.items[id]
}

// Validación estricta: typeof number (true/1e9/"3" no cuelan por coerción)
// y cotas duras. Devuelve null tras avisar; el llamador abandona el registro.
function strictInt(value, fallback, context, max) {
    if (value === undefined)
        return fallback
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
        warn(`${context}: debe ser un entero 1..${max} (recibido ${JSON.stringify(value)})`)
        return null
    }
    return value
}

function strictPositive(value, context, max) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) {
        warn(`${context}: debe ser un número finito (0, ${max}] (recibido ${JSON.stringify(value)})`)
        return null
    }
    return value
}

const smeltKeyOf = entry => `${entry.input}->${entry.output}`

/**
 * Fundición registrada por mods: {input, inputCount=1, output, count=1, time}.
 * La consume game/furnace.js (B) vía getRegistries().smelts sin cachear.
 * Todo error de validación va a warnings; nunca lanza hacia el cargador.
 */
export function registerSmelt(def = {}) {
    const context = 'registerSmelt'
    if (!def || typeof def !== 'object') {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.input, context) || !validId(def.output, context))
        return null
    if (!knownMaterialId(def.input) || !knownMaterialId(def.output)) {
        warn(`${context}: input/output no existe como bloque/item del núcleo o registrado (${def.input} -> ${def.output})`)
        return null
    }
    const inputCount = strictInt(def.inputCount, 1, `${context} inputCount`, 64)
    const count = strictInt(def.count, 1, `${context} count`, 64)
    const time = strictPositive(def.time, `${context} time`, 3600)
    if (inputCount == null || count == null || time == null)
        return null
    const entry = {
        input: def.input, inputCount, output: def.output, count, time, mod: currentMod,
    }
    // Sobrescribir apila: la entrada anterior queda debajo y clearMod la
    // restaura si el mod que sobrescribe se desactiva antes que el dueño.
    const key = smeltKeyOf(entry)
    const stack = state.smeltStacks.get(key) ?? []
    if (stack.length)
        warn(`${context}: ${entry.input} -> ${entry.output} ya existía; se sustituye (la anterior queda en la pila)`)
    stack.push(entry)
    state.smeltStacks.set(key, stack)
    const prev = state.smelts.findIndex(s => smeltKeyOf(s) === key)
    if (prev >= 0)
        state.smelts.splice(prev, 1, entry)
    else
        state.smelts.push(entry)
    emit()
    return entry
}

/** Combustible de horno: registerFuel(id, seconds); seconds número estricto (0, 100000]. */
export function registerFuel(id, seconds) {
    if (!validId(id, 'registerFuel'))
        return null
    if (!knownMaterialId(id)) {
        warn(`registerFuel: ${id} no existe como bloque/item del núcleo o registrado`)
        return null
    }
    const secs = strictPositive(seconds, `registerFuel ${id} seconds`, 100000)
    if (secs == null)
        return null
    if (state.fuels[id])
        warn(`registerFuel: ${id} ya existía; se sustituye (la anterior queda en la pila)`)
    const entry = { id, seconds: secs, mod: currentMod }
    const stack = state.fuelStacks[id] ?? (state.fuelStacks[id] = [])
    stack.push(entry)
    state.fuels[id] = entry
    state.fuelOwners[id] = currentMod
    emit()
    return state.fuels[id]
}

/**
 * Modo de juego registrado: {id, instantBreak=false, damage=true, hunger=true}.
 * /gamemode (shell/commands.js) lo acepta si Survival lo soporta; el registro
 * en sí siempre queda visible en getRegistries().gamemodes.
 */
export function registerGamemode(def = {}) {
    if (!def || typeof def !== 'object') {
        warn('registerGamemode: definición no válida')
        return null
    }
    if (!validId(def.id, 'registerGamemode'))
        return null
    if (state.gamemodes[def.id]) {
        warn(`registerGamemode: ${def.id} ya existe`)
        return null
    }
    for (const flag of ['instantBreak', 'damage', 'hunger']) {
        if (def[flag] !== undefined && typeof def[flag] !== 'boolean')
            warn(`registerGamemode ${def.id}: ${flag} no es booleano; se usa el valor por defecto`)
    }
    const entry = {
        id: def.id,
        instantBreak: def.instantBreak === true,
        damage: def.damage === false ? false : true,
        hunger: def.hunger === false ? false : true,
        mod: currentMod,
    }
    state.gamemodes[def.id] = entry
    state.gamemodeOwners[def.id] = currentMod
    emit()
    return entry
}

/**
 * HUD de mod: {id, create}. create() debe devolver una vista de ui/ (con draw);
 * game-shell la monta en camera.ui como SurvivalHud y la retira al desactivar
 * el mod. Los objetos sin draw no se montan (ver game-shell).
 */
// Número finito acotado (sin coerción de strings/booleanos); null tras avisar.
function boundedNumber(value, fallback, min, max, context) {
    if (value === undefined)
        return fallback
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        warn(`${context}: debe ser un número finito en [${min}, ${max}] (recibido ${JSON.stringify(value)})`)
        return null
    }
    return value
}

function sanitizeFrames(raw, context) {
    if (raw == null)
        return undefined
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`${context}: frames debe ser un objeto {idle, walk, hurt?}`)
        return null
    }
    const texList = (value, key, required) => {
        if (value == null) {
            if (required) {
                warn(`${context}: frames.${key} es obligatorio`)
                return null
            }
            return undefined
        }
        const list = Array.isArray(value) ? value : [value]
        if (!list.length || list.length > 8 ||
            list.some(t => typeof t !== 'string' || !TEXTURE_FILE_PATTERN.test(t))) {
            warn(`${context}: frames.${key} debe ser 1..8 nombres de fichero planos`)
            return null
        }
        return [...list]
    }
    const idle = texList(raw.idle, 'idle', true)
    const walk = texList(raw.walk, 'walk', true)
    const hurt = texList(raw.hurt, 'hurt', false)
    if (idle == null || walk == null || hurt === null)
        return null
    const out = { idle, walk }
    if (hurt)
        out.hurt = hurt
    return out
}

function sanitizeDrops(raw, context) {
    if (raw == null)
        return undefined
    if (!Array.isArray(raw)) {
        warn(`${context}: drops debe ser un array [{item, amount, chance}]`)
        return null
    }
    const out = []
    for (const drop of raw) {
        if (!drop || typeof drop !== 'object' || Array.isArray(drop)) {
            warn(`${context}: drop no válido`)
            return null
        }
        const item = drop.item ?? drop.id
        if (typeof item !== 'string' || !ID_PATTERN.test(item)) {
            warn(`${context}: drop.item no válido (${String(item)})`)
            return null
        }
        const amount = strictInt(drop.amount, 1, `${context} drop.amount`, 64)
        if (amount == null)
            return null
        let chance = 1
        if (drop.chance !== undefined) {
            chance = boundedNumber(drop.chance, 1, 0, 1, `${context} drop.chance`)
            if (chance == null)
                return null
        }
        out.push({ item, amount, chance })
    }
    return out
}

function sanitizeNatural(raw, context) {
    if (raw == null)
        return undefined
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`${context}: natural debe ser un objeto`)
        return null
    }
    let biomes
    if (raw.biomes !== undefined) {
        if (!Array.isArray(raw.biomes) ||
            raw.biomes.some(b => typeof b !== 'string' || !ID_PATTERN.test(b) && b !== 'húmedo')) {
            warn(`${context}: natural.biomes debe ser un array de ids`)
            return null
        }
        biomes = [...raw.biomes]
    }
    const weight = boundedNumber(raw.weight, 1, 0.01, 1000, `${context} natural.weight`)
    if (weight == null)
        return null
    let maxNearby
    if (raw.maxNearby !== undefined) {
        maxNearby = strictInt(raw.maxNearby, 4, `${context} natural.maxNearby`, 400)
        if (maxNearby == null)
            return null
    }
    let hours
    if (raw.hours !== undefined) {
        if (raw.hours === 'day' || raw.hours === 'night')
            hours = raw.hours
        else if (Array.isArray(raw.hours) && raw.hours.length === 2 &&
            raw.hours.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 24000))
            hours = [raw.hours[0], raw.hours[1]]
        else {
            warn(`${context}: natural.hours debe ser 'day'|'night'|[from,to] en 0..24000`)
            return null
        }
    }
    const out = { biomes, weight, maxNearby, hours }
    return out
}

function sanitizeHostile(raw, context) {
    if (raw == null)
        return undefined
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`${context}: hostile debe ser un objeto`)
        return null
    }
    const damage = boundedNumber(raw.damage, 1, 0, 1000, `${context} hostile.damage`)
    const range = boundedNumber(raw.range, 8, 0.1, 100, `${context} hostile.range`)
    const cooldownMs = boundedNumber(raw.cooldownMs, 1000, 0, 60000, `${context} hostile.cooldownMs`)
    if (damage == null || range == null || cooldownMs == null)
        return null
    return { damage, range, cooldownMs }
}

/**
 * Tipo de entidad de mod para game/entities.js (EntityHost): {id, texture,
 * width=1, height=1, health=10, gravity=22, speed=2, collide=true,
 * persistent=true, onSpawn, onUpdate, onDamage, onDeath,
 * frames:{idle:[tex],walk:[texA,texB],hurt?:tex},
 * behavior:'wander' (id de registerBehavior) | función,
 * behaviorParams:{...} por especie, drops:[{item,amount,chance}],
 * natural:{biomes,weight,maxNearby,hours}, hostile:{damage,range,cooldownMs},
 * interact?(ctx)}. La textura es un nombre de fichero plano (mismo patrón
 * que las texturas de bloque). Toda validación fallida avisa y devuelve
 * null sin registrar nada.
 */
export function registerEntity(def = {}) {
    const context = 'registerEntity'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.id, context))
        return null
    if (state.entities[def.id]) {
        warn(`${context}: ${def.id} ya existe`)
        return null
    }
    const frames = sanitizeFrames(def.frames, `${context} ${def.id} frames`)
    if (frames === null)
        return null
    const texture = def.texture === undefined
        ? (frames?.idle?.[0] ?? def.id) : def.texture
    if (typeof texture !== 'string' || !TEXTURE_FILE_PATTERN.test(texture)) {
        warn(`${context}: textura no válida (${String(texture)}); debe ser un nombre de fichero plano`)
        return null
    }
    const width = boundedNumber(def.width, 1, 0.05, 8, `${context} ${def.id} width`)
    const height = boundedNumber(def.height, 1, 0.05, 8, `${context} ${def.id} height`)
    const health = boundedNumber(def.health, 10, 0.01, 100000, `${context} ${def.id} health`)
    const gravity = boundedNumber(def.gravity, 22, 0, 200, `${context} ${def.id} gravity`)
    const speed = boundedNumber(def.speed, 2, 0, 50, `${context} ${def.id} speed`)
    if (width == null || height == null || health == null || gravity == null || speed == null)
        return null
    for (const handler of ['onSpawn', 'onUpdate', 'onDamage', 'onDeath', 'interact']) {
        if (def[handler] !== undefined && typeof def[handler] !== 'function') {
            warn(`${context} ${def.id}: ${handler} debe ser una función`)
            return null
        }
    }
    let behavior = def.behavior
    if (behavior !== undefined && typeof behavior === 'string') {
        if (!ID_PATTERN.test(behavior)) {
            warn(`${context} ${def.id}: behavior no válido (${behavior})`)
            return null
        }
    } else if (behavior !== undefined && typeof behavior !== 'function') {
        warn(`${context} ${def.id}: behavior debe ser un id de registro o una función`)
        return null
    }
    const behaviorParams = def.behaviorParams ?? def.params ?? def.behaviorOptions
    if (behaviorParams !== undefined &&
        (!behaviorParams || typeof behaviorParams !== 'object' || Array.isArray(behaviorParams))) {
        warn(`${context} ${def.id}: behaviorParams debe ser un objeto`)
        return null
    }
    const drops = sanitizeDrops(def.drops, `${context} ${def.id} drops`)
    if (drops === null)
        return null
    const natural = sanitizeNatural(def.natural, `${context} ${def.id} natural`)
    if (natural === null)
        return null
    const hostile = sanitizeHostile(def.hostile, `${context} ${def.id} hostile`)
    if (hostile === null)
        return null
    const entry = {
        id: def.id, texture, width, height, health, gravity, speed,
        collide: def.collide !== false,
        persistent: def.persistent !== false,
        frames, behavior,
        behaviorParams: behaviorParams ? { ...behaviorParams } : undefined,
        drops, natural, hostile,
        onSpawn: def.onSpawn, onUpdate: def.onUpdate,
        onDamage: def.onDamage, onDeath: def.onDeath,
        interact: def.interact,
        mod: currentMod,
    }
    state.entities[def.id] = entry
    state.entityOwners[def.id] = currentMod
    emit()
    return entry
}

const EFFECT_MODIFIERS = ['speed', 'mining', 'gravity', 'damageTaken']

/**
 * Efecto de estado para game/effects.js: {id, name=id, duration=30,
 * maxLevel=4, modifiers:{speed, mining, gravity, damageTaken}}. Cada
 * modificador presente es un multiplicador finito >0 acotado a 10; el host
 * aplica mult^level. Devuelve la entrada o null tras avisar.
 */
export function registerEffect(def = {}) {
    const context = 'registerEffect'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.id, context))
        return null
    if (state.effects[def.id]) {
        warn(`${context}: ${def.id} ya existe`)
        return null
    }
    const duration = boundedNumber(def.duration, 30, 0.01, 3600, `${context} ${def.id} duration`)
    if (duration == null)
        return null
    let maxLevel = 4
    if (def.maxLevel !== undefined) {
        maxLevel = strictInt(def.maxLevel, 4, `${context} ${def.id} maxLevel`, 10)
        if (maxLevel == null)
            return null
    }
    const modifiers = {}
    if (def.modifiers !== undefined) {
        if (!def.modifiers || typeof def.modifiers !== 'object' || Array.isArray(def.modifiers)) {
            warn(`${context} ${def.id}: modifiers debe ser un objeto`)
            return null
        }
        for (const key of EFFECT_MODIFIERS) {
            if (def.modifiers[key] === undefined)
                continue
            const mult = boundedNumber(def.modifiers[key], 1, 0.01, 10, `${context} ${def.id} modifiers.${key}`)
            if (mult == null)
                return null
            modifiers[key] = mult
        }
    }
    const name = typeof def.name === 'string' && def.name.trim()
        ? def.name.trim().slice(0, 64) : def.id
    const entry = { id: def.id, name, duration, maxLevel, modifiers, mod: currentMod }
    state.effects[def.id] = entry
    state.effectOwners[def.id] = currentMod
    emit()
    return entry
}

/**
 * Cultivo registrable por mods (Etapa III): {id, seedItem, stages,
 * growSeconds, drops}. Este módulo no importa nada (orden de boot), así
 * que el registro vive aquí y game/crops.js lo lee como fuente secundaria
 * tras su registro core (los vanilla se registran directamente allí y se
 * espejan en este mismo mapa). clearMod retira los del mod.
 */
/**
 * Alimento registrable por mods (Etapa III): registerFood(id, hunger).
 * Precedencia en survival.tryEat: este registro > facade registerFood >
 * tabla core FOODS. clearMod retira los del mod.
 */
export function registerFood(id, hunger) {
    const context = 'registerFood'
    if (!validId(id, context))
        return null
    const value = Number(hunger)
    if (!Number.isFinite(value) || value <= 0 || value > 20) {
        warn(`${context} ${id}: hunger debe ser un número (0, 20]`)
        return null
    }
    const entry = { id, hunger: value, mod: currentMod }
    state.foods[id] = entry
    state.foodOwners[id] = currentMod
    emit()
    return entry
}

export function registerCrop(def = {}) {
    const context = 'registerCrop'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.id, context))
        return null
    if (state.crops[def.id]) {
        warn(`${context}: ${def.id} ya existe`)
        return null
    }
    if (typeof def.seedItem !== 'string' || !ID_PATTERN.test(def.seedItem)) {
        warn(`${context} ${def.id}: seedItem no válido`)
        return null
    }
    const stages = Array.isArray(def.stages)
        ? def.stages.filter(s => typeof s === 'string' && s) : []
    if (!stages.length) {
        warn(`${context} ${def.id}: stages vacío`)
        return null
    }
    const entry = {
        id: def.id,
        seedItem: def.seedItem,
        seedAlternatives: Array.isArray(def.seedAlternatives)
            ? def.seedAlternatives.filter(s => typeof s === 'string' && ID_PATTERN.test(s)) : [],
        stages,
        growSeconds: Array.isArray(def.growSeconds) ? def.growSeconds.slice() : [],
        drops: Array.isArray(def.drops) ? def.drops.slice() : [],
        mod: currentMod,
    }
    state.crops[def.id] = entry
    state.cropOwners[def.id] = currentMod
    emit()
    return entry
}

/**
 * Comportamiento de entidad (Etapa III): registerBehavior(id, fn) donde
 * fn(ctx, dt) puede escribir ctx.entity.vx y mutar ctx.state (estado no
 * persistido si no se copia a data). También se admite {fn|behavior|update}.
 * Rollback por clearMod como el resto de registros.
 */
export function registerBehavior(id, fn) {
    const context = 'registerBehavior'
    const handler = typeof fn === 'function' ? fn
        : (fn && typeof fn === 'object' ? (fn.fn ?? fn.behavior ?? fn.update ?? fn.onUpdate) : null)
    if (!validId(id, context))
        return null
    if (state.behaviors[id]) {
        warn(`${context}: ${id} ya existe`)
        return null
    }
    if (typeof handler !== 'function') {
        warn(`${context}: ${id} debe ser una función fn(ctx, dt)`)
        return null
    }
    const entry = { id, fn: handler, behavior: handler, update: handler, mod: currentMod }
    state.behaviors[id] = entry
    state.behaviorOwners[id] = currentMod
    emit()
    return entry
}

/**
 * Kind de partícula para game/particles.js (C): {id, color?, size?,
 * gravity?, life?, speed?, texture?}. Se conserva una copia saneada de los
 * campos numéricos conocidos; campos extra conservan su valor plano.
 */
export function registerParticleKind(id, def = {}) {
    const context = 'registerParticleKind'
    if (!validId(id, context))
        return null
    if (state.particleKinds[id]) {
        warn(`${context}: ${id} ya existe`)
        return null
    }
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: ${id} definición no válida`)
        return null
    }
    const entry = { id, mod: currentMod }
    for (const key of ['size', 'gravity', 'life', 'speed', 'count', 'spread']) {
        if (def[key] !== undefined) {
            const n = boundedNumber(def[key], 0, -1000, 1000, `${context} ${id} ${key}`)
            if (n == null)
                return null
            entry[key] = n
        }
    }
    if (def.color !== undefined) {
        if (typeof def.color !== 'string' || def.color.length > 32) {
            warn(`${context}: ${id} color no válido`)
            return null
        }
        entry.color = def.color
    }
    if (def.texture !== undefined) {
        if (typeof def.texture !== 'string' || !TEXTURE_FILE_PATTERN.test(def.texture)) {
            warn(`${context}: ${id} texture no válida`)
            return null
        }
        entry.texture = def.texture
    }
    state.particleKinds[id] = entry
    state.particleKindOwners[id] = currentMod
    emit()
    return entry
}

/**
 * Bloque emisor de luz para game/lighting.js (C): registerLightBlock(id,
 * radius) o registerLightBlock(id, {radius}). radius en teselas, 0..32.
 */
export function registerLightBlock(id, def = 4) {
    const context = 'registerLightBlock'
    if (!validId(id, context))
        return null
    if (state.lightBlocks[id]) {
        warn(`${context}: ${id} ya existe`)
        return null
    }
    const raw = def && typeof def === 'object' ? def.radius : def
    const radius = boundedNumber(raw, 4, 0, 32, `${context} ${id} radius`)
    if (radius == null)
        return null
    const entry = { id, radius, mod: currentMod }
    state.lightBlocks[id] = entry
    state.lightBlockOwners[id] = currentMod
    emit()
    return entry
}

const SIGNAL_KIND_VALUES = new Set(['wire', 'source', 'gate', 'sensor', 'actuator'])
const SIGNAL_PORT_NAME = /^[a-z][a-z0-9-]*$/i

function sanitizeSignalPorts(raw, context) {
    if (raw === undefined)
        return []
    if (!Array.isArray(raw) || raw.length > 16) {
        warn(`${context}: puertos debe ser un array de hasta 16`)
        return null
    }
    const out = []
    const seen = new Set()
    for (const port of raw) {
        if (!port || typeof port !== 'object' || typeof port.name !== 'string' ||
            !SIGNAL_PORT_NAME.test(port.name) ||
            typeof port.dx !== 'number' || typeof port.dy !== 'number' ||
            !Number.isInteger(port.dx) || !Number.isInteger(port.dy) ||
            Math.abs(port.dx) > 32 || Math.abs(port.dy) > 32 ||
            (port.dx === 0 && port.dy === 0)) {
            warn(`${context}: puerto no válido ${JSON.stringify(port)}`)
            return null
        }
        if (seen.has(port.name)) {
            warn(`${context} puerto duplicado: ${port.name}`)
            return null
        }
        seen.add(port.name)
        out.push({ name: port.name, dx: port.dx, dy: port.dy })
    }
    return out
}

function sanitizeSignalChannels(raw, context) {
    if (raw === undefined)
        return [{ name: 'all', dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]] }]
    if (!Array.isArray(raw) || !raw.length || raw.length > 4) {
        warn(`${context}: channels debe ser un array de 1..4 canales`)
        return null
    }
    const out = []
    const seen = new Set()
    for (const channel of raw) {
        const name = channel?.name
        if (!channel || typeof channel !== 'object' || typeof name !== 'string' ||
            !SIGNAL_PORT_NAME.test(name) || seen.has(name)) {
            warn(`${context}: canal no válido ${JSON.stringify(channel)}`)
            return null
        }
        seen.add(name)
        if (!Array.isArray(channel.dirs) || !channel.dirs.length || channel.dirs.length > 4) {
            warn(`${context} canal ${name}: dirs debe tener 1..4 direcciones`)
            return null
        }
        const dirs = []
        for (const dir of channel.dirs) {
            let pair = null
            if (Array.isArray(dir) && dir.length === 2 &&
                Number.isInteger(dir[0]) && Number.isInteger(dir[1]) &&
                Math.abs(dir[0]) <= 1 && Math.abs(dir[1]) <= 1 && (dir[0] !== 0 || dir[1] !== 0))
                pair = [dir[0], dir[1]]
            else if (dir === 'e') pair = [1, 0]
            else if (dir === 'w') pair = [-1, 0]
            else if (dir === 'n') pair = [0, 1]
            else if (dir === 's') pair = [0, -1]
            if (!pair) {
                warn(`${context} canal ${name}: dirección no válida ${JSON.stringify(dir)}`)
                return null
            }
            dirs.push(pair)
        }
        out.push({ name, dirs })
    }
    return out
}

/**
 * Componente de señal registrable (Etapa IV-A): def del punto 3 de
 * COORDINATION — `{id, kind:'wire'|'source'|'gate'|'sensor'|'actuator',
 * blockId?, orientable?, portsIn:[{name,dx,dy}], portsOut, channels?,
 * init?(st), eval?(st,inVals,ctx), onInteract?(st,ctx), pollEvery?}`.
 * `eval` devuelve `{puerto: nivel}` o un número (primer puerto de salida).
 * Sensores: pollEvery se clampea a ≥2 ticks. Rollback: clearMod retira la
 * def; los nodos de ese mod dejan de evaluar (nivel 0) y su estado
 * persistido se conserva ignorado hasta reactivar. Devuelve null tras avisar.
 */
export function registerSignalComponent(def = {}) {
    const context = 'registerSignalComponent'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.id, context))
        return null
    if (state.signalComponents[def.id]) {
        warn(`${context}: ${def.id} ya existe`)
        return null
    }
    if (!SIGNAL_KIND_VALUES.has(def.kind)) {
        warn(`${context} ${def.id}: kind no válido (${String(def.kind)}); usa wire|source|gate|sensor|actuator`)
        return null
    }
    const blockId = def.blockId ?? def.id
    if (typeof blockId !== 'string' || !ID_PATTERN.test(blockId)) {
        warn(`${context} ${def.id}: blockId no válido`)
        return null
    }
    for (const existing of Object.values(state.signalComponents)) {
        if (existing.blockId === blockId) {
            warn(`${context} ${def.id}: el bloque ${blockId} ya tiene el componente ${existing.id}`)
            return null
        }
    }
    for (const handler of ['init', 'eval', 'onInteract']) {
        if (def[handler] !== undefined && typeof def[handler] !== 'function') {
            warn(`${context} ${def.id}: ${handler} debe ser una función`)
            return null
        }
    }
    const portsIn = sanitizeSignalPorts(def.portsIn, `${context} ${def.id} portsIn`)
    const portsOut = sanitizeSignalPorts(def.portsOut, `${context} ${def.id} portsOut`)
    if (portsIn === null || portsOut === null)
        return null
    const channels = def.kind === 'wire'
        ? sanitizeSignalChannels(def.channels, `${context} ${def.id}`)
        : sanitizeSignalChannels(def.channels, `${context} ${def.id}`)
    if (channels === null)
        return null
    let pollEvery
    if (def.pollEvery !== undefined) {
        const n = boundedNumber(def.pollEvery, 4, 1, 1000, `${context} ${def.id} pollEvery`)
        if (n == null)
            return null
        pollEvery = Math.max(2, Math.floor(n))
        if (pollEvery !== n)
            warn(`${context} ${def.id}: pollEvery clampeado a ${pollEvery} (mínimo 2 ticks)`)
    } else if (def.kind === 'sensor') {
        pollEvery = 4
    }
    const entry = {
        id: def.id,
        blockId,
        kind: def.kind,
        orientable: def.orientable !== undefined ? def.orientable === true : def.kind !== 'wire',
        portsIn,
        portsOut,
        channels,
        pollEvery,
        init: def.init,
        eval: def.eval,
        onInteract: def.onInteract,
        mod: currentMod,
    }
    state.signalComponents[def.id] = entry
    state.signalComponentOwners[def.id] = currentMod
    emit()
    return entry
}

/**
 * Máquina registrable (Etapa IV-A, host de B): `{id, blockId?, inSlots=0,
 * outSlots=0, processSeconds=1, process?(ctx), recipeId?}`. Rollback:
 * clearMod la retira (la máquina deja de procesar, buffers persisten).
 */
export function registerMachine(def = {}) {
    const context = 'registerMachine'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        warn(`${context}: definición no válida`)
        return null
    }
    if (!validId(def.id, context))
        return null
    if (state.machines[def.id]) {
        warn(`${context}: ${def.id} ya existe`)
        return null
    }
    const blockId = def.blockId ?? def.id
    if (typeof blockId !== 'string' || !ID_PATTERN.test(blockId)) {
        warn(`${context} ${def.id}: blockId no válido`)
        return null
    }
    const slotCount = (value, key) => {
        if (value === undefined)
            return 0
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 64) {
            warn(`${context} ${def.id} ${key}: debe ser un entero 0..64`)
            return null
        }
        return value
    }
    const inSlots = slotCount(def.inSlots, 'inSlots')
    const outSlots = slotCount(def.outSlots, 'outSlots')
    const processSeconds = boundedNumber(def.processSeconds, 1, 0, 3600, `${context} ${def.id} processSeconds`)
    if (inSlots == null || outSlots == null || processSeconds == null)
        return null
    if (def.process !== undefined && typeof def.process !== 'function') {
        warn(`${context} ${def.id}: process debe ser una función`)
        return null
    }
    if (def.recipeId !== undefined && (typeof def.recipeId !== 'string' || !ID_PATTERN.test(def.recipeId))) {
        warn(`${context} ${def.id}: recipeId no válido`)
        return null
    }
    const entry = {
        id: def.id, blockId, inSlots, outSlots, processSeconds,
        process: def.process, recipeId: def.recipeId,
        mod: currentMod,
    }
    state.machines[def.id] = entry
    state.machineOwners[def.id] = currentMod
    emit()
    return entry
}

/**
 * Adaptador de almacenamiento de un bloque de mod (Etapa IV-A/B):
 * registerContainerAdapter(blockId, factory) donde factory(ctx) devuelve el
 * adaptador del punto 8. Un adaptador por bloque. Rollback en clearMod.
 */
export function registerContainerAdapter(blockId, factory) {
    const context = 'registerContainerAdapter'
    const spec = blockId && typeof blockId === 'object' && !Array.isArray(blockId)
        ? { blockId: blockId.blockId ?? blockId.id, factory: blockId.factory ?? blockId.create ?? factory }
        : { blockId, factory }
    if (!validId(spec.blockId, context))
        return null
    if (typeof spec.factory !== 'function') {
        warn(`${context} ${spec.blockId}: factory debe ser una función`)
        return null
    }
    if (state.containerAdapters[spec.blockId]) {
        warn(`${context}: ${spec.blockId} ya tiene adaptador`)
        return null
    }
    const entry = { blockId: spec.blockId, factory: spec.factory, create: spec.factory, mod: currentMod }
    state.containerAdapters[spec.blockId] = entry
    state.containerAdapterOwners[spec.blockId] = currentMod
    emit()
    return entry
}

/**
 * Movilidad de un id de bloque (Etapa IV-A/B, punto 10):
 * registerBlockMobility(id, movable:boolean). La consulta `movableFor` de
 * game/blocks.js (B) lee este registro por encima de su tabla. Rollback en clearMod.
 */
export function registerBlockMobility(id, movable) {
    const context = 'registerBlockMobility'
    if (!validId(id, context))
        return null
    if (typeof movable !== 'boolean') {
        warn(`${context} ${id}: movable debe ser boolean`)
        return null
    }
    const entry = { id, movable, mod: currentMod }
    state.blockMobilities[id] = entry
    state.blockMobilityOwners[id] = currentMod
    emit()
    return entry
}

/**
 * Registros de Etapa V (civilización). Patrón común: validación que avisa
 * (nunca throw que rompa la carga de otros mods), dueño = currentMod y
 * rollback en clearMod vía ETAPA5_REGISTRIES. Las instancias/consumidores
 * viven en los hosts (shell/npcs, shell/economy, shell/structures); api.js
 * solo guarda las definiciones (con sus funciones, como behaviors).
 */
const ETAPA5_REGISTRIES = [
    ['professions', 'professionOwners'],
    ['activities', 'activityOwners'],
    ['inhabitantTypes', 'inhabitantTypeOwners'],
    ['trades', 'tradeOwners'],
    ['dialogues', 'dialogueOwners'],
    ['structures', 'structureOwners'],
    ['lootTables', 'lootTableOwners'],
    ['quests', 'questOwners'],
    ['workplaces', 'workplaceOwners'],
    ['settlementRules', 'settlementRuleOwners'],
    ['needs', 'needOwners'],
    ['markerKinds', 'markerKindOwners'],
]

function registerEtapa5(context, mapName, ownersName, entry) {
    if (state[mapName][entry.id]) {
        warn(`${context}: ${entry.id} ya existe`)
        return null
    }
    entry.mod = currentMod
    state[mapName][entry.id] = entry
    state[ownersName][entry.id] = currentMod
    emit()
    return entry
}

// Pila de materiales {id, amount} | [{id, amount}…] → array saneado o null.
function sanitizeStacks(value, context) {
    if (value == null)
        return []
    const list = Array.isArray(value) ? value : [value]
    const out = []
    for (const stack of list) {
        const id = stack?.id ?? stack?.item
        const amount = stack?.amount ?? stack?.n ?? 1
        if (typeof id !== 'string' || !ID_PATTERN.test(id) ||
            !Number.isInteger(amount) || amount < 1 || amount > 9999) {
            warn(`${context}: material no válido ${JSON.stringify(stack)}`)
            return null
        }
        out.push({ id, amount })
    }
    return out
}

function sanitizeTrade(def, context) {
    const give = sanitizeStacks(def.give ?? def.cost ?? def.requires, `${context} give`)
    const take = sanitizeStacks(def.take ?? def.result ?? def.yields, `${context} take`)
    if (give == null || take == null || !give.length || !take.length) {
        if (give != null && take != null)
            warn(`${context}: give y take deben ser no vacíos`)
        return null
    }
    const num = (value, fallback, max) => {
        if (value === undefined)
            return fallback
        const n = Number(value)
        return Number.isInteger(n) && n >= 0 && n <= max ? n : null
    }
    const stock = num(def.stock, null, 100000)
    const maxStock = num(def.maxStock, stock, 100000)
    if (stock == null && def.stock !== undefined || maxStock == null)
        return null
    return {
        id: def.id, give, take,
        profession: typeof def.profession === 'string' ? def.profession : null,
        stock, maxStock,
        infinite: def.infinite === true || def.stock === 'infinite',
        condition: typeof def.condition === 'function' ? def.condition : null,
        mod: currentMod,
    }
}

/**
 * Profesión registrable: `{id, name?, workplaceKind?, activities?: [ids] |
 * fn, tools?: [ids], materials?: [...], trades?: [tradeDef], accessory?,
 * behavior?}`. Las vanilla se registran igual que las de mod (core).
 */
export function registerProfession(def = {}) {
    const context = 'registerProfession'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    let trades = []
    if (def.trades !== undefined) {
        if (!Array.isArray(def.trades)) {
            warn(`${context} ${def.id}: trades debe ser un array`)
            return null
        }
        for (const trade of def.trades) {
            const clean = sanitizeTrade({ ...trade, profession: trade.profession ?? def.id }, `${context} ${def.id} trade`)
            if (!clean)
                return null
            trades.push(clean)
        }
    }
    const idList = (value, key) => {
        if (value === undefined)
            return []
        if (!Array.isArray(value) || value.some(v => typeof v !== 'string' || !ID_PATTERN.test(v))) {
            warn(`${context} ${def.id} ${key}: debe ser un array de ids`)
            return null
        }
        return [...value]
    }
    const activities = idList(def.activities?.filter?.(a => typeof a === 'string'), 'activities') ??
        (typeof def.activities === 'function' ? null : undefined)
    const tools = idList(def.tools, 'tools')
    if (activities === null || tools === null)
        return null
    return registerEtapa5(context, 'professions', 'professionOwners', {
        id: def.id,
        name: typeof def.name === 'string' && def.name ? def.name : def.id,
        workplaceKind: typeof def.workplaceKind === 'string' ? def.workplaceKind : null,
        activities: activities ?? [],
        activityFn: typeof def.activities === 'function' ? def.activities
            : typeof def.behavior === 'function' ? def.behavior : null,
        tools,
        materials: sanitizeStacks(def.materials, `${context} ${def.id} materials`),
        trades,
        accessory: typeof def.accessory === 'string' ? def.accessory : null,
        texture: typeof def.texture === 'string' ? def.texture : null,
        conditions: def.conditions && typeof def.conditions === 'object' ? def.conditions : {},
        data: def.data && typeof def.data === 'object' ? def.data : {},
    })
}

/** Actividad reutilizable: registerActivity(id, fn(ctx,dt)) o ({id, run|fn}). */
export function registerActivity(idOrDef, fn) {
    const context = 'registerActivity'
    const def = idOrDef && typeof idOrDef === 'object' ? idOrDef : { id: idOrDef }
    const run = typeof fn === 'function' ? fn
        : typeof idOrDef?.run === 'function' ? idOrDef.run
        : typeof idOrDef?.fn === 'function' ? idOrDef.fn : null
    if (!validId(def.id, context))
        return null
    if (!run) {
        warn(`${context} ${def.id}: falta la función run/fn`)
        return null
    }
    return registerEtapa5(context, 'activities', 'activityOwners', {
        id: def.id, run, fn: run,
        name: typeof def.name === 'string' ? def.name : def.id,
    })
}

/**
 * Especie de habitante (metadatos; la entidad se registra con
 * registerEntity y se marca data.npc={species, profession…} al spawnear):
 * `{id, name?, entityType, professions?: [ids], names?: [strings]}`.
 */
export function registerInhabitantType(def = {}) {
    const context = 'registerInhabitantType'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const entityType = def.entityType ?? def.id
    if (typeof entityType !== 'string' || !ID_PATTERN.test(entityType)) {
        warn(`${context} ${def.id}: entityType no válido`)
        return null
    }
    return registerEtapa5(context, 'inhabitantTypes', 'inhabitantTypeOwners', {
        id: def.id, entityType,
        name: typeof def.name === 'string' && def.name ? def.name : def.id,
        professions: Array.isArray(def.professions) ? def.professions.filter(p => typeof p === 'string') : [],
        names: Array.isArray(def.names) ? def.names.filter(n => typeof n === 'string' && n) : [],
    })
}

/** Oferta comercial: `{id, give:[{id,amount}], take:[{id,amount}], stock?,
 *  maxStock?, infinite?, profession?, condition?}` (trueque atómico). */
export function registerTrade(def = {}) {
    const context = 'registerTrade'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const clean = sanitizeTrade(def, `${context} ${def.id}`)
    if (!clean)
        return null
    return registerEtapa5(context, 'trades', 'tradeOwners', clean)
}

/** Diálogo: `{id, profession?, species?, lines: fn(ctx)->string[] | string[]}`. */
export function registerDialogue(def = {}) {
    const context = 'registerDialogue'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const lines = typeof def.lines === 'function' ? def.lines
        : Array.isArray(def.lines) ? def.lines.filter(l => typeof l === 'string')
        : typeof def.lines === 'string' ? [def.lines] : null
    if (!lines) {
        warn(`${context} ${def.id}: lines debe ser string[], string o función`)
        return null
    }
    return registerEtapa5(context, 'dialogues', 'dialogueOwners', {
        id: def.id, lines,
        profession: typeof def.profession === 'string' ? def.profession : null,
        species: typeof def.species === 'string' ? def.species : null,
        topics: Array.isArray(def.topics) ? def.topics : [],
    })
}

/**
 * Estructura generable: `{id, biomes?: [ids], frequency?: 0..1, build(ctx)}`
 * donde build coloca bloques vía ctx.set(x,y,id) y puede spawnear vía
 * ctx.spawnNpc(...). Determinismo semilla/región lo garantiza el host.
 */
export function registerStructure(def = {}) {
    const context = 'registerStructure'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    if (typeof def.build !== 'function' && !Array.isArray(def.template)) {
        warn(`${context} ${def.id}: falta build(ctx) o template`)
        return null
    }
    const frequency = boundedNumber(def.frequency, 0.1, 0, 1, `${context} ${def.id} frequency`)
    if (frequency == null)
        return null
    return registerEtapa5(context, 'structures', 'structureOwners', {
        id: def.id, frequency,
        biomes: Array.isArray(def.biomes) ? def.biomes.filter(b => typeof b === 'string') : [],
        build: typeof def.build === 'function' ? def.build : null,
        template: Array.isArray(def.template) ? def.template : null,
        minSize: Number.isFinite(Number(def.minSize)) ? Number(def.minSize) : 0,
        subsurface: def.subsurface === true,
    })
}

/** Tabla de botín: `{id, rolls:[{id, amount?, chance?, weight?}]}`. */
export function registerLootTable(def = {}) {
    const context = 'registerLootTable'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    if (!Array.isArray(def.rolls) || !def.rolls.length) {
        warn(`${context} ${def.id}: rolls debe ser un array no vacío`)
        return null
    }
    const rolls = []
    for (const roll of def.rolls) {
        const id = roll?.id ?? roll?.item
        if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
            warn(`${context} ${def.id}: roll sin id válido`)
            return null
        }
        rolls.push({
            id,
            amount: Math.max(1, Math.min(9999, Math.floor(Number(roll.amount) || 1))),
            chance: roll.chance === undefined ? 1 : Math.max(0, Math.min(1, Number(roll.chance) || 0)),
            weight: Math.max(0, Number(roll.weight) || 0),
        })
    }
    return registerEtapa5(context, 'lootTables', 'lootTableOwners', { id: def.id, rolls })
}

/** Encargo: `{id, profession?, deliver:{id,amount}, reward:[...], text?}`. */
export function registerQuest(def = {}) {
    const context = 'registerQuest'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const deliver = sanitizeStacks(def.deliver ?? def.requires, `${context} ${def.id} deliver`)
    const reward = sanitizeStacks(def.reward ?? def.gives, `${context} ${def.id} reward`)
    if (!deliver?.length || !reward?.length) {
        warn(`${context} ${def.id}: deliver y reward deben ser no vacíos`)
        return null
    }
    return registerEtapa5(context, 'quests', 'questOwners', {
        id: def.id, deliver, reward,
        profession: typeof def.profession === 'string' ? def.profession : null,
        text: typeof def.text === 'string' ? def.text : null,
    })
}

/** Tipo de lugar de trabajo al que asociar habitantes: `{id, name?, blocks}`. */
export function registerWorkplace(def = {}) {
    const context = 'registerWorkplace'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const blocks = Array.isArray(def.blocks)
        ? def.blocks.filter(b => typeof b === 'string' && ID_PATTERN.test(b)) : []
    if (!blocks.length) {
        warn(`${context} ${def.id}: blocks debe listar bloques`)
        return null
    }
    return registerEtapa5(context, 'workplaces', 'workplaceOwners', {
        id: def.id, blocks,
        name: typeof def.name === 'string' && def.name ? def.name : def.id,
    })
}

/** Regla de asentamiento: `{id, apply(applyCtx)}` aplicada al crear/crecer. */
export function registerSettlementRule(def = {}) {
    const context = 'registerSettlementRule'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    if (typeof def.apply !== 'function') {
        warn(`${context} ${def.id}: falta apply(ctx)`)
        return null
    }
    return registerEtapa5(context, 'settlementRules', 'settlementRuleOwners', {
        id: def.id, apply: def.apply,
    })
}

/** Necesidad de habitante: `{id, name?, decayPerSecond?, food?: [ids]}`. */
export function registerNeed(def = {}) {
    const context = 'registerNeed'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    const decay = boundedNumber(def.decayPerSecond, 0, 0, 10, `${context} ${def.id} decayPerSecond`)
    if (decay == null)
        return null
    return registerEtapa5(context, 'needs', 'needOwners', {
        id: def.id, decayPerSecond: decay,
        name: typeof def.name === 'string' && def.name ? def.name : def.id,
        foods: Array.isArray(def.foods) ? def.foods.filter(f => typeof f === 'string') : [],
    })
}

/** Tipo de marcador de exploración (mapa/mochila): `{id, name?, color?}`. */
export function registerMarkerKind(def = {}) {
    const context = 'registerMarkerKind'
    if (!def || typeof def !== 'object' || Array.isArray(def) || !validId(def.id, context))
        return null
    return registerEtapa5(context, 'markerKinds', 'markerKindOwners', {
        id: def.id,
        name: typeof def.name === 'string' && def.name ? def.name : def.id,
        color: typeof def.color === 'string' ? def.color : '#ffd75e',
    })
}

export function registerHud(def = {}) {
    if (!def || typeof def !== 'object') {
        warn('registerHud: definición no válida')
        return null
    }
    if (!validId(def.id, 'registerHud') || typeof def.create !== 'function') {
        warn(`registerHud: hud no válido (${def.id}); create debe ser una función`)
        return null
    }
    if (state.huds[def.id]) {
        warn(`registerHud: ${def.id} ya existe`)
        return null
    }
    const entry = { id: def.id, create: def.create, mod: currentMod }
    state.huds[def.id] = entry
    state.hudOwners[def.id] = currentMod
    emit()
    return entry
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

export const COMMAND_ARG_TYPES = new Set([
    'block', 'item', 'entity', 'effect', 'gamemode', 'number', 'selector', 'string',
])

// Sanea args:[{name, type, required, values}]; las entradas inválidas se
// descartan con aviso (el comando sigue registrándose con el resto).
function sanitizeCommandArgs(args, context) {
    if (args === undefined)
        return []
    if (!Array.isArray(args)) {
        warn(`${context}: args debe ser un array; se ignora`)
        return []
    }
    const out = []
    for (const arg of args) {
        if (!arg || typeof arg !== 'object' || typeof arg.name !== 'string' || !arg.name.trim()) {
            warn(`${context}: argumento sin nombre válido; se descarta`)
            continue
        }
        const type = arg.type === undefined ? 'string' : arg.type
        if (!COMMAND_ARG_TYPES.has(type)) {
            warn(`${context}: tipo de argumento no válido (${String(type)}); se descarta ${arg.name}`)
            continue
        }
        const entry = { name: arg.name.trim(), type, required: arg.required === true }
        if (Array.isArray(arg.values))
            entry.values = arg.values.filter(v => typeof v === 'string' && v).slice(0, 64)
        out.push(entry)
    }
    return out
}

/**
 * registerCommand(name, handlerFn | {run|handler, aliases, usage,
 * description, args}). La forma función se guarda tal cual (compat); la
 * forma objeto se normaliza a {run, aliases, usage, description, args} para
 * que shell/commands.js la exponga en /help y en el autocompletado.
 */
export function registerCommand(name, handler) {
    const clean = String(name ?? '').replace(/^\/+/, '')
    if (!ID_PATTERN.test(clean)) {
        warn(`registerCommand: comando no válido (${name})`)
        return false
    }
    if (RESERVED_COMMANDS.has(clean)) {
        warn(`registerCommand: /${clean} está reservado; no se puede reemplazar`)
        return false
    }
    let spec = handler
    if (typeof handler !== 'function') {
        if (!handler || typeof handler !== 'object') {
            warn(`registerCommand: comando no válido (${name})`)
            return false
        }
        const run = typeof handler.run === 'function' ? handler.run : handler.handler
        if (typeof run !== 'function') {
            warn(`registerCommand: /${clean} sin función run/handler`)
            return false
        }
        spec = {
            run,
            aliases: Array.isArray(handler.aliases)
                ? handler.aliases.filter(a => typeof a === 'string' && a).slice(0, 8) : [],
            usage: typeof handler.usage === 'string' ? handler.usage : `/${clean}`,
            description: typeof handler.description === 'string' ? handler.description : '',
            args: sanitizeCommandArgs(handler.args, `registerCommand /${clean}`),
        }
    }
    state.commands.set(clean, spec)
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

    const smelts = []
    for (const [key, stack] of [...state.smeltStacks.entries()]) {
        const kept = stack.filter(entry => entry.mod !== modId)
        const removed = stack.filter(entry => entry.mod === modId)
        if (!removed.length)
            continue
        smelts.push(...removed)
        // Al salir la entrada del mod se restaura el top anterior que siga
        // en la pila; si la anterior era de un mod ya desactivado, ya no
        // está en la pila (su clearMod la purgó) y no resucita.
        const index = state.smelts.findIndex(entry => smeltKeyOf(entry) === key)
        if (!kept.length) {
            state.smeltStacks.delete(key)
            if (index >= 0)
                state.smelts.splice(index, 1)
        } else {
            state.smeltStacks.set(key, kept)
            const top = kept[kept.length - 1]
            if (index >= 0)
                state.smelts.splice(index, 1, top)
            else
                state.smelts.push(top)
        }
    }
    // Defensivo: entradas activas sin pila (no debería ocurrir).
    for (let index = state.smelts.length - 1; index >= 0; index--) {
        if (state.smelts[index]?.mod !== modId)
            continue
        smelts.push(state.smelts[index])
        state.smelts.splice(index, 1)
    }

    const fuels = []
    for (const id of Object.keys(state.fuelStacks)) {
        const stack = state.fuelStacks[id]
        const kept = stack.filter(entry => entry.mod !== modId)
        if (kept.length === stack.length)
            continue
        fuels.push(id)
        if (!kept.length) {
            delete state.fuelStacks[id]
            delete state.fuels[id]
            delete state.fuelOwners[id]
        } else {
            state.fuelStacks[id] = kept
            const top = kept[kept.length - 1]
            state.fuels[id] = top
            state.fuelOwners[id] = top.mod
        }
    }
    // Defensivo: combustible activo sin pila.
    for (const id of Object.keys(state.fuels)) {
        if (state.fuelStacks[id] || (state.fuelOwners[id] !== modId && state.fuels[id]?.mod !== modId))
            continue
        delete state.fuels[id]
        delete state.fuelOwners[id]
        fuels.push(id)
    }

    const gamemodes = []
    for (const id of Object.keys(state.gamemodes)) {
        if (state.gamemodeOwners[id] !== modId && state.gamemodes[id]?.mod !== modId)
            continue
        delete state.gamemodes[id]
        delete state.gamemodeOwners[id]
        gamemodes.push(id)
    }

    const huds = []
    for (const id of Object.keys(state.huds)) {
        if (state.hudOwners[id] !== modId && state.huds[id]?.mod !== modId)
            continue
        delete state.huds[id]
        delete state.hudOwners[id]
        huds.push(id)
    }

    const entities = []
    for (const id of Object.keys(state.entities)) {
        if (state.entityOwners[id] !== modId && state.entities[id]?.mod !== modId)
            continue
        delete state.entities[id]
        delete state.entityOwners[id]
        entities.push(id)
    }

    const effects = []
    for (const id of Object.keys(state.effects)) {
        if (state.effectOwners[id] !== modId && state.effects[id]?.mod !== modId)
            continue
        delete state.effects[id]
        delete state.effectOwners[id]
        effects.push(id)
    }

    const behaviors = []
    for (const id of Object.keys(state.behaviors)) {
        if (state.behaviorOwners[id] !== modId && state.behaviors[id]?.mod !== modId)
            continue
        delete state.behaviors[id]
        delete state.behaviorOwners[id]
        behaviors.push(id)
    }

    const crops = []
    for (const id of Object.keys(state.crops)) {
        if (state.cropOwners[id] !== modId && state.crops[id]?.mod !== modId)
            continue
        delete state.crops[id]
        delete state.cropOwners[id]
        crops.push(id)
    }

    const foods = []
    for (const id of Object.keys(state.foods)) {
        if (state.foodOwners[id] !== modId && state.foods[id]?.mod !== modId)
            continue
        delete state.foods[id]
        delete state.foodOwners[id]
        foods.push(id)
    }

    const particleKinds = []
    for (const id of Object.keys(state.particleKinds)) {
        if (state.particleKindOwners[id] !== modId && state.particleKinds[id]?.mod !== modId)
            continue
        delete state.particleKinds[id]
        delete state.particleKindOwners[id]
        particleKinds.push(id)
    }

    const lightBlocks = []
    for (const id of Object.keys(state.lightBlocks)) {
        if (state.lightBlockOwners[id] !== modId && state.lightBlocks[id]?.mod !== modId)
            continue
        delete state.lightBlocks[id]
        delete state.lightBlockOwners[id]
        lightBlocks.push(id)
    }

    const signalComponents = []
    for (const id of Object.keys(state.signalComponents)) {
        if (state.signalComponentOwners[id] !== modId && state.signalComponents[id]?.mod !== modId)
            continue
        delete state.signalComponents[id]
        delete state.signalComponentOwners[id]
        signalComponents.push(id)
    }

    const machines = []
    for (const id of Object.keys(state.machines)) {
        if (state.machineOwners[id] !== modId && state.machines[id]?.mod !== modId)
            continue
        delete state.machines[id]
        delete state.machineOwners[id]
        machines.push(id)
    }

    const containerAdapters = []
    for (const blockId of Object.keys(state.containerAdapters)) {
        if (state.containerAdapterOwners[blockId] !== modId && state.containerAdapters[blockId]?.mod !== modId)
            continue
        delete state.containerAdapters[blockId]
        delete state.containerAdapterOwners[blockId]
        containerAdapters.push(blockId)
    }

    const blockMobilities = []
    for (const id of Object.keys(state.blockMobilities)) {
        if (state.blockMobilityOwners[id] !== modId && state.blockMobilities[id]?.mod !== modId)
            continue
        delete state.blockMobilities[id]
        delete state.blockMobilityOwners[id]
        blockMobilities.push(id)
    }

    // Registros de Etapa V (profesiones/actividades/comercio/…): rollback
    // por dueño, mismo patrón que el resto. Los hosts conservan sus datos
    // huérfanos (inventarios, encargos) ignorados hasta reactivar.
    const etapa5 = {}
    for (const [mapName, ownersName] of ETAPA5_REGISTRIES) {
        const removed = []
        for (const id of Object.keys(state[mapName])) {
            if (state[ownersName][id] !== modId && state[mapName][id]?.mod !== modId)
                continue
            delete state[mapName][id]
            delete state[ownersName][id]
            removed.push(id)
        }
        etapa5[mapName] = removed
    }

    // Retirar los listeners que este mod registró: si no, al reactivar se
    // vuelve a importar el módulo y nhau muchos listeners para el mismo evento.
    for (const dispose of state.listenerOwners?.get(modId) ?? [])
        dispose()
    state.listenerOwners?.delete(modId)

    if (!blocks.length && !items.length && !overrides.size && !hooks.length &&
        !commands.length && !generators.length && !biomes.length &&
        !views.length && !recipes.length && !smelts.length && !fuels.length &&
        !gamemodes.length && !huds.length && !entities.length && !effects.length &&
        !behaviors.length && !particleKinds.length && !lightBlocks.length && !crops.length &&
        !foods.length && !signalComponents.length && !machines.length &&
        !containerAdapters.length && !blockMobilities.length &&
        !Object.values(etapa5).some(list => list.length))
        return false
    emit({
        type: 'mod-disabled', mod: modId, blocks, items,
        overrides: [...overrides], hooks, commands, commandRuns, generators,
        biomes, recipes, views, smelts, fuels, gamemodes, huds, entities, effects,
        behaviors, particleKinds, lightBlocks, crops, foods,
        signalComponents, machines, containerAdapters, blockMobilities,
        ...etapa5,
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
    registerSmelt,
    registerFuel,
    registerGamemode,
    registerHud,
    registerEntity,
    registerEffect,
    registerBehavior,
    registerParticleKind,
    registerLightBlock,
    registerCrop,
    registerFood,
    registerSignalComponent,
    registerMachine,
    registerContainerAdapter,
    registerBlockMobility,
    registerProfession,
    registerActivity,
    registerInhabitantType,
    registerTrade,
    registerDialogue,
    registerStructure,
    registerLootTable,
    registerQuest,
    registerWorkplace,
    registerSettlementRule,
    registerNeed,
    registerMarkerKind,
    registerTexture,
    getRegistries,
    clearMod,
}
