"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { Cord } from "../ui/measures/cord.js"
import { api as modApi, onChange as modOnChange } from "../mods/api.js"
import { worlds } from "./worlds.js"
import { edits, blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"
import { makeBlockToString } from "../utils.js"
import { createScoreboard, isValidScoreboardName } from "./scoreboard.js"

const LOG_LIMIT = 80
const HISTORY_LIMIT = 50
const HISTORY_KEY = 'mcp.console.v1'
const COORD_LIMIT = 1_000_000
const RESERVED_COMMANDS = new Set([
    'help', 'confirm', 'mod', 'reset', 'save', 'give', 'set', 'tp',
    'seed', 'world', 'inventory', 'clear', 'cancel', 'gamemode',
    'setblock', 'fill', 'say', 'kill', 'gamerule', 'time', 'execute',
    'summon', 'effect', 'scoreboard', 'tag', 'testfor',
])
export const MAX_FILL_VOLUME = 4096
export const WORLD_TIME_DAY = 0
export const WORLD_TIME_NIGHT = 13000
export const WORLD_TIME_MAX = 24000

// Reloj del mundo (/time). Estado de módulo: hay una sola consola por página;
// game-shell publica shell.time sobre estos accesores para el orquestador.
let worldTime = WORLD_TIME_DAY
export function getWorldTime() { return worldTime }
export function setWorldTime(value) {
    const n = Number(value)
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > WORLD_TIME_MAX)
        return null
    worldTime = n
    return worldTime
}
// El core posee estos aliases; un mod no puede secuestrarlos (H-02).
const RESERVED_ALIAS_OWNERS = { '?': 'help', 'i': 'inventory' }

// Tipos de argumento con autocompletado (metadatos de registerCommand).
const ARG_TYPES = new Set([
    'block', 'item', 'entity', 'effect', 'gamemode', 'number', 'selector', 'string',
])

function sanitizeArgs(args) {
    if (!Array.isArray(args))
        return []
    const out = []
    for (const arg of args) {
        if (!arg || typeof arg !== 'object' || typeof arg.name !== 'string' || !arg.name.trim())
            continue
        const type = ARG_TYPES.has(arg.type) ? arg.type : 'string'
        const entry = { name: arg.name.trim(), type, required: arg.required === true }
        if (Array.isArray(arg.values))
            entry.values = arg.values.filter(v => typeof v === 'string' && v).slice(0, 64)
        out.push(entry)
    }
    return out
}

// Los bloques son registros {name, img}; String(block) debe ser legible en el log
// y para quien consulte el mapa desde fuera (map.get devuelve el registro).
function decorateBlocks() {
    for (const block of Object.values(BLOCKS)) {
        if (block && typeof block === 'object' &&
            !Object.prototype.hasOwnProperty.call(block, 'toString')) {
            block.toString = makeBlockToString()
        }
    }
}

/** Parsea hasta 16 tokens; comillas dobles/simples y escapes \" \\ \n \t \'. Sin eval. */
export function parseArgs(input) {
    const pattern = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\S+)/g
    const tokens = []
    let match
    while ((match = pattern.exec(String(input ?? ''))) !== null) {
        if (tokens.length >= 16)
            break
        let token = match[0]
        const quote = token[0]
        if ((quote === '"' || quote === "'") && token.length >= 2 &&
            token[token.length - 1] === quote) {
            token = token.slice(1, -1).replace(/\\([\\"'nrt])/g, (_all, char) =>
                char === 'n' ? '\n' : char === 'r' ? '\r' : char === 't' ? '\t' : char)
        }
        tokens.push(token)
    }
    return tokens
}

function resolveBlock(token, api) {
    if (token == null)
        return null
    const needle = String(token).toLowerCase()
    const key = Object.keys(BLOCKS).find(name => name.toLowerCase() === needle)
    if (key)
        return { key, block: BLOCKS[key] }
    // Bloques (o items) registrados por mods: se reconstruye un bloque con
    // textura e img, no la definición cruda del registro.
    let registries = null
    try { registries = typeof api?.getRegistries === 'function' ? api.getRegistries() : null } catch {}
    for (const source of [registries?.blocks, registries?.items]) {
        for (const id of Object.keys(source ?? {})) {
            if (typeof id !== 'string' || id.toLowerCase() !== needle)
                continue
            const block = blockForId(id)
            if (block)
                return { key: id, block }
        }
    }
    return null
}

/** Acepta enteros, y ~N relativo a una base. Devuelve null si no es entero válido. */
function parseCoord(token, base) {
    if (token == null)
        return base
    const match = /^(~)?([+-]?\d+)?$/.exec(String(token).trim())
    if (!match || (!match[1] && match[2] === undefined))
        return null
    const value = match[2] === undefined ? 0 : Number.parseInt(match[2], 10)
    const result = match[1] ? base + value : value
    return Number.isSafeInteger(result) && Math.abs(result) <= COORD_LIMIT ? result : null
}

function coordsFor(args, offset, ctx) {
    const pos = ctx.player?.position
    const sel = ctx.camera?.selected_tile
    // `~N` es relativo al JUGADOR, como dice la ayuda. El tile seleccionado
    // sólo se usa como reserva si no hay posición de jugador. Si el comando
    // viene de un bloque de comandos o de `/execute at`, ctx.source manda:
    // el ~N se resuelve desde esa coordenada (contrato Agente A §2).
    const src = ctx.source ?? ctx.fromBlock ?? null
    const hasSrc = Number.isFinite(src?.x) && Number.isFinite(src?.y)
    const baseX = hasSrc ? Math.floor(src.x)
        : (Number.isFinite(pos?.x) ? Math.floor(pos.x)
            : (Number.isFinite(sel?.x) ? sel.x : 0))
    const baseY = hasSrc ? Math.floor(src.y)
        : (Number.isFinite(pos?.y) ? Math.floor(pos.y)
            : (Number.isFinite(sel?.y) ? sel.y : 0))
    const x = parseCoord(args[offset], baseX)
    const y = parseCoord(args[offset + 1], baseY)
    return x == null || y == null ? null : { x, y }
}

function entriesOf(source) {
    if (source == null)
        return []
    if (source instanceof Map)
        return [...source.entries()]
    if (Array.isArray(source))
        return source.map((item, index) => {
            if (Array.isArray(item))
                return [item[0], item[1]]
            if (item && typeof item === 'object')
                return [item.name ?? item.id ?? String(index), item]
            return null
        }).filter(Boolean)
    if (typeof source === 'object')
        return Object.entries(source).filter(([, value]) =>
            value && (typeof value === 'function' || typeof value === 'object'))
    return []
}

/**
 * Conecta el registro de mods con el de la consola sin asumir su forma exacta.
 * Falla en silencio: ningún cargador es obligatorio.
 */
export function bridgeApi(commands, api) {
    if (!api || typeof api !== 'object' || commands.__mcpBridgedApi === api)
        return
    commands.__mcpBridgedApi = api
    let registries = null
    try {
        registries = typeof api.getRegistries === 'function' ? api.getRegistries() : null
    } catch {}
    for (const source of [registries?.commands, registries?.command, api.commands]) {
        for (const [name, spec] of entriesOf(source)) {
            try { commands.registerCommand(name, spec) } catch {}
        }
    }
    if (typeof api.registerCommand === 'function' && !api.registerCommand.__mcpBridged) {
        const original = api.registerCommand
        const local = commands.registerCommand
        const bridged = function (name, spec) {
            let result
            try { result = original.call(this, name, spec) } catch {}
            try { local(name, spec) } catch {}
            return result
        }
        bridged.__mcpBridged = true
        try { api.registerCommand = bridged } catch {}
    }
    if (typeof api.addHook === 'function') {
        try {
            api.addHook('commands:register', (first, second) => {
                const object = first && typeof first === 'object' ? first : null
                // El loader avisa con `{ mods }` tras cargar o reactivar: no
                // trae un nombre, así que se re-sincroniza el registro entero.
                if (object && object.name == null && object.id == null &&
                    typeof api.getRegistries === 'function') {
                    const regs = api.getRegistries()
                    for (const [name, spec] of entriesOf(regs?.commands)) {
                        try { commands.registerCommand(name, spec) } catch {}
                    }
                    return
                }
                const name = object ? (object.name ?? object.id) : first
                const spec = object ? object : second
                try { commands.registerCommand(name, spec) } catch {}
            })
        } catch {}
    }

    // bridgeApi copia los comandos del mod al Map de la consola; clearMod no
    // sustituye ese Map, sólo anuncia qué `run` aportó cada mod. Podamos aquí
    // las entradas que todavía apuntan a esa función, sin tocar las ajenas.
    const subscribe = typeof api.onChange === 'function' ? api.onChange : modOnChange
    if (typeof subscribe === 'function' && !commands.__mcpModsUnsubscribe) {
        // onChange llama al listener como (registros, payload); el primer
        // argumento es el registro, no el evento. Se aceptan las dos formas.
        const unsubscribe = subscribe((registries, event) => {
            const payload = event?.type ? event : (registries?.type ? registries : null)
            if (!payload || payload.type !== 'mod-disabled' || !payload.commandRuns)
                return
            const runs = payload.commandRuns
            const registry = commands.registry
            if (!(registry instanceof Map))
                return
            const removed = []
            for (const [name, installed] of [...registry.entries()]) {
                const run = installed?.run
                if (typeof run === 'function' && runs[name] === run) {
                    registry.delete(name)
                    removed.push(name)
                }
            }
            // Los aliases que apuntaban al comando retirado deben salir
            // con él: si no, /help los seguía listando y resolvían a un
            // destino inexistente.
            const aliasesMap = commands.aliases
            if (removed.length && aliasesMap instanceof Map) {
                for (const [alias, target] of [...aliasesMap.entries()]) {
                    if (removed.includes(target))
                        aliasesMap.delete(alias)
                }
            }
        })
        commands.__mcpModsUnsubscribe = typeof unsubscribe === 'function'
            ? unsubscribe : () => {}
    }
}

/** Crea el intérprete de comandos. Nunca lanza hacia el llamador. */
export function createCommands(options = {}) {
    decorateBlocks()

    const world = options.world ?? null
    const player = options.player ?? world?.player ?? null
    const camera = options.camera ?? world?.camera ?? null
    const map = options.map ?? world?.map ?? null
    const inventory = options.inventory ?? player?.inventory ?? null
    const survival = options.survival ?? null
    const ui = options.ui ?? null
    const api = options.api ?? modApi
    const mods = options.mods ?? api?.mods ?? null
    const worldId = options.worldId ?? null
    const entitiesOption = options.entities ?? null
    const effectsOption = options.effects ?? null
    const seed = options.seed ?? 'sample-world'
    const effectiveSeed = world?.seed ?? seed
    if (world && world.seed == null)
        world.seed = effectiveSeed

    const onLog = typeof options.onLog === 'function' ? options.onLog : null
    const onClear = typeof options.onClear === 'function' ? options.onClear : null

    const log = []
    const registry = new Map()
    const aliases = new Map()
    const notices = new Set()
    let pending = null
    let currentCommand = ''
    let registeringBaseline = false

    function pushLog(text) {
        const line = String(text ?? '')
        log.push(line)
        if (log.length > LOG_LIMIT)
            log.splice(0, log.length - LOG_LIMIT)
        try { onLog?.(line) } catch {}
        return line
    }

    function clear() {
        log.length = 0
        try { onClear?.() } catch {}
    }

    function error(text) {
        return pushLog(`Error: ${text}`)
    }

    // v0 = array plano de strings; v1 = {v:1, history:[...]}.
    registerSchema(HISTORY_KEY, {
        version: 1,
        migrations: {
            0: data => ({
                history: Array.isArray(data)
                    ? data.filter(item => typeof item === 'string').slice(-HISTORY_LIMIT)
                    : [],
            }),
        },
        validate: value => value && Array.isArray(value.history) ? null
            : new Error('historial inválido'),
    })
    const loadedHistory = readVersioned(HISTORY_KEY)
    let history = Array.isArray(loadedHistory.value?.history)
        ? loadedHistory.value.history.slice(-HISTORY_LIMIT) : []

    function remember(line) {
        const text = String(line ?? '').trim()
        if (!text)
            return
        history.push(text)
        if (history.length > HISTORY_LIMIT)
            history.splice(0, history.length - HISTORY_LIMIT)
        writeVersioned(HISTORY_KEY, 1, { history })
    }

    function normalizeName(name) {
        return String(name ?? '').trim().replace(/^\/+/, '').toLowerCase()
    }

    function registerCommand(name, spec = {}) {
        const key = normalizeName(name)
        if (!key || /\s/.test(key)) {
            pushLog(`Nombre de comando inválido: ${String(name)}`)
            return null
        }
        if (!registeringBaseline && RESERVED_COMMANDS.has(key)) {
            if (!notices.has(`reserved:${key}`)) {
                notices.add(`reserved:${key}`)
                pushLog(`Comando /${key} está reservado; no se puede reemplazar.`)
            }
            return registry.get(key) ?? null
        }
        const definition = typeof spec === 'function' ? { run: spec }
            : (spec && typeof spec === 'object' ? spec : {})
        if (typeof definition.run !== 'function') {
            pushLog(`Comando /${key} sin función run.`)
            return null
        }
        const priority = Number.isFinite(Number(definition.priority))
            ? Number(definition.priority) : 0
        const entry = {
            name: key,
            usage: typeof definition.usage === 'string' ? definition.usage : `/${key}`,
            description: typeof definition.description === 'string' ? definition.description : '',
            args: sanitizeArgs(definition.args),
            // Los comandos del núcleo no se listan con detalle en /help; los
            // de mods sí enseñan usage+description (contrato cons2/A).
            core: registeringBaseline === true,
            priority,
            run: definition.run,
        }
        const previous = registry.get(key)
        if (previous && previous.priority > priority) {
            if (!notices.has(key)) {
                notices.add(key)
                pushLog(`Comando /${key} ya registrado con mayor prioridad; se conserva el anterior.`)
            }
            return previous
        }
        registry.set(key, entry)
        if (previous && !notices.has(key)) {
            notices.add(key)
            pushLog(`Comando /${key} reemplazado por una versión de igual o mayor prioridad.`)
        }
        const list = Array.isArray(definition.aliases) ? definition.aliases : []
        for (const alias of list) {
            const normalized = normalizeName(alias)
            if (!normalized)
                continue
            const owner = RESERVED_ALIAS_OWNERS[normalized]
            if (owner && owner !== key) {
                pushLog(`Alias /${normalized} reservado por /${owner}; se ignora para /${key}.`)
                continue
            }
            aliases.set(normalized, key)
        }
        return entry
    }

    function ruleNames() {
        const fallback = ['keepInventory', 'fallDamage', 'hungerDrain']
        try {
            const raw = survival?.listRules?.()
            if (Array.isArray(raw)) {
                const names = raw.map(r => typeof r === 'string' ? r : (r?.name ?? r?.id ?? r?.key))
                    .filter(Boolean).map(String)
                return names.length ? names : fallback
            }
            if (raw && typeof raw === 'object') {
                const names = Object.keys(raw).filter(Boolean)
                return names.length ? names : fallback
            }
        } catch {}
        return fallback
    }

    // Fachadas de entidades/efectos: opción explícita o __game.shell.
    function entitiesFacade() {
        try {
            return entitiesOption ?? globalThis.__game?.shell?.entities ?? null
        } catch { return entitiesOption }
    }

    function effectsFacade() {
        try {
            return effectsOption ?? globalThis.__game?.shell?.effects ?? null
        } catch { return effectsOption }
    }

    // Marcador (Etapa IV-A): fachada explícita > __game.shell.scoreboard >
    // instancia local por mundo creada aquí (el orquestador puede instalar
    // la suya antes y esta resolución dinámica la respetará).
    const scoreboardOption = options.scoreboard ?? null
    let localScoreboard = null
    try { localScoreboard = createScoreboard({ worldId }) } catch {}
    function scoreboardFacade() {
        try {
            return scoreboardOption ?? globalThis.__game?.shell?.scoreboard ?? localScoreboard
        } catch { return scoreboardOption ?? localScoreboard }
    }

    /** Objetivo de un selector: jugador siempre; #uid solo si la entidad vive; nombre falso válido como clave. */
    function targetStatus(token) {
        if (typeof token !== 'string' || !token.trim())
            return { ok: false, reason: 'vacío' }
        const target = token.trim()
        const low = target.toLowerCase()
        if (low === 'jugador' || low === 'player' || low === '@p' || low === '@s')
            return { ok: true, label: 'jugador', target: 'jugador' }
        if (target.startsWith('#')) {
            const uid = Number(target.slice(1))
            if (!Number.isInteger(uid) || uid <= 0)
                return { ok: false, reason: `selector inválido: ${target}` }
            let exists = false
            try { exists = Boolean(entitiesFacade()?.get?.(uid)) } catch {}
            return exists
                ? { ok: true, label: `#${uid}`, target: `#${uid}`, uid }
                : { ok: false, reason: `entidad no encontrada: #${uid}`, uid }
        }
        if (!isValidScoreboardName(target))
            return { ok: false, reason: `nombre no válido: ${target}` }
        return { ok: true, label: target, target }
    }

    function parseStrictInt(token) {
        const text = String(token ?? '').trim()
        if (!/^[+-]?\d+$/.test(text))
            return null
        const n = Number(text)
        if (!Number.isSafeInteger(n) || n < -2147483648 || n > 2147483647)
            return null
        return n
    }

    /** Rangos de `matches`: `n`, `n..`, `..n`, `n..m`. Null si la sintaxis no sirve. */
    function parseMatchesRange(token) {
        const text = String(token ?? '').trim()
        let m = /^([+-]?\d+)$/.exec(text)
        if (m) {
            const n = parseStrictInt(m[1])
            return n === null ? null : { min: n, max: n }
        }
        m = /^([+-]?\d+)\.\.$/.exec(text)
        if (m) {
            const n = parseStrictInt(m[1])
            return n === null ? null : { min: n, max: Infinity }
        }
        m = /^\.\.([+-]?\d+)$/.exec(text)
        if (m) {
            const n = parseStrictInt(m[1])
            return n === null ? null : { min: -Infinity, max: n }
        }
        m = /^([+-]?\d+)\.\.([+-]?\d+)$/.exec(text)
        if (m) {
            const lo = parseStrictInt(m[1])
            const hi = parseStrictInt(m[2])
            return lo === null || hi === null || lo > hi ? null : { min: lo, max: hi }
        }
        return null
    }

    function selectorCandidates() {
        const out = [
            { value: 'jugador', label: 'jugador' },
            { value: '@p', label: 'jugador más cercano' },
        ]
        try {
            for (const inst of entitiesFacade()?.list?.() ?? [])
                out.push({ value: `#${inst.uid}`, label: String(inst.typeId ?? 'entidad') })
        } catch {}
        return out
    }

    function registryIds(sourceName) {
        try { return Object.keys(api?.getRegistries?.()?.[sourceName] ?? {}) } catch { return [] }
    }

    // Candidatos desde los metadatos tipados del comando (args[i].type/values).
    // Devuelve null si el argumento no tiene metadato útil (manda el mapa fijo).
    function candidatesFromMeta(entry, argIndex, blockCandidates) {
        const arg = entry?.args?.[argIndex]
        if (!arg)
            return null
        if (Array.isArray(arg.values) && arg.values.length)
            return arg.values.map(v => ({ value: String(v), label: arg.type }))
        switch (arg.type) {
            case 'block':
                return blockCandidates()
            case 'item': {
                const ids = [...new Set([...Object.keys(ITEMS ?? {}), ...registryIds('items')])]
                    .filter(id => id !== 'air')
                    .sort()
                return ids.map(id => ({ value: id, label: 'item' }))
            }
            case 'entity':
                return registryIds('entities').sort()
                    .map(id => ({ value: id, label: 'entidad' }))
            case 'effect':
                return registryIds('effects').sort()
                    .map(id => ({ value: id, label: 'efecto' }))
            case 'gamemode': {
                const registered = registryIds('gamemodes')
                return [...new Set(['creative', 'survival', ...registered])]
                    .sort()
                    .map(value => ({ value, label: 'modo' }))
            }
            case 'selector': {
                const out = [
                    { value: 'jugador', label: 'jugador' },
                    { value: '@p', label: 'jugador más cercano' },
                ]
                try {
                    for (const inst of entitiesFacade()?.list?.() ?? [])
                        out.push({ value: `#${inst.uid}`, label: String(inst.typeId ?? 'entidad') })
                } catch {}
                return out
            }
            default:
                return []
        }
    }

    /** Candidatos para el argumento que se está escribiendo (argIndex 0-based). `parts` son los tokens ya escritos (para /execute encadenable). */
    function argumentCandidates(command, prefix, argIndex = 0, parts = null) {
        const ids = Object.keys(api?.getRegistries?.()?.blocks ?? {})
            .filter(id => id !== 'air' && id)
            .sort()
        const blockCandidates = () => ids.map(id => ({ value: id, label: 'bloque' }))
        const entry = registry.get(command) ?? registry.get(aliases.get(command) ?? '')
        // scoreboard/tag/testfor/execute tienen mapa especial por posición
        // (abajo): sus args `string` de metadatos no deben taparlo con [].
        const specialComplete = ['scoreboard', 'tag', 'testfor', 'execute'].includes(command)
        const fromMeta = entry && !specialComplete ? candidatesFromMeta(entry, argIndex, blockCandidates) : null
        if (fromMeta != null)
            return fromMeta
        if (command === 'set' || command === 'give' || command === 'setblock')
            return argIndex === 0 ? blockCandidates() : []
        if (command === 'fill')
            return argIndex === 4 ? blockCandidates() : []
        if (command === 'gamemode' && argIndex === 0) {
            let registered = []
            try { registered = Object.keys(api?.getRegistries?.()?.gamemodes ?? {}) } catch {}
            return [...new Set(['creative', 'survival', ...registered])]
                .map(value => ({ value, label: 'modo' }))
        }
        if (command === 'gamerule') {
            if (argIndex === 0)
                return ruleNames().map(value => ({ value, label: 'regla' }))
            if (argIndex === 1)
                return ['true', 'false', '0', '1'].map(value => ({ value, label: 'valor' }))
            return []
        }
        if (command === 'time') {
            if (argIndex === 0)
                return ['day', 'night', 'set', 'query'].map(value => ({ value, label: 'hora' }))
            if (argIndex === 1)
                return ['0', '1000', '6000', '13000'].map(value => ({ value, label: 'ticks' }))
            return []
        }
        if (command === 'scoreboard') {
            const done = (parts ?? []).slice(1, -1).map(t => String(t).toLowerCase())
            const objectiveNames = () => {
                try {
                    return (scoreboardFacade()?.objectives?.() ?? []).map(o => String(o?.name ?? o))
                        .filter(Boolean).map(value => ({ value, label: 'objetivo' }))
                } catch { return [] }
            }
            if (argIndex === 0)
                return ['objectives', 'players'].map(value => ({ value, label: 'scoreboard' }))
            if (argIndex === 1) {
                if (done[0] === 'objectives')
                    return ['add', 'remove', 'list'].map(value => ({ value, label: 'objetivos' }))
                if (done[0] === 'players')
                    return ['set', 'add', 'remove', 'get', 'list'].map(value => ({ value, label: 'jugadores' }))
                return []
            }
            if (argIndex === 2) {
                if (done[0] === 'players')
                    return selectorCandidates()
                if (done[0] === 'objectives' && (done[1] === 'add' || done[1] === 'remove'))
                    return objectiveNames()
                return []
            }
            if (argIndex === 3 && done[0] === 'players')
                return objectiveNames()
            return []
        }
        if (command === 'tag') {
            if (argIndex === 0)
                return selectorCandidates()
            if (argIndex === 1)
                return ['add', 'remove', 'list'].map(value => ({ value, label: 'tag' }))
            return []
        }
        if (command === 'testfor') {
            return argIndex === 0 ? selectorCandidates() : []
        }
        if (command === 'execute') {
            const done = (parts ?? []).slice(1, -1).map(t => String(t).toLowerCase())
            const lastDone = done[done.length - 1] ?? ''
            if (lastDone === 'if' || lastDone === 'unless')
                return ['block', 'entity', 'score'].map(value => ({ value, label: 'execute' }))
            if (lastDone === 'as')
                return selectorCandidates()
            if (lastDone === 'run' || lastDone === 'matches' || lastDone === 'block' ||
                lastDone === 'entity' || lastDone === 'score')
                return []
            if (argIndex === 0)
                return ['if', 'unless', 'as', 'at', 'positioned', 'run']
                    .map(value => ({ value, label: 'execute' }))
            // A mitad de una condición no se adivina el token siguiente.
            return []
        }
        if (command === 'mod') {
            const extras = ['enable', 'disable', 'list']
            const modIds = (mods?.list?.() ?? []).map(id => String(id))
            return [...extras, ...modIds].map(value => ({ value, label: 'mod' }))
        }
        if (command === 'world')
            return worlds.list().map(w => ({ value: String(w.id), label: w.name ?? 'mundo' }))
        return []
    }

    /**
     * Sugerencias ricas: `{ value, label }`. El value es lo que se inserta en
     * la consola; el label se muestra en la barra de sugerencias.
     */
    function completeInfo(input) {
        const text = String(input ?? '').trimStart()
        if (!text.startsWith('/'))
            return []
        const parts = text.slice(1).split(/\s+/)
        const last = parts[parts.length - 1] ?? ''
        if (parts.length >= 2) {
            const argIndex = Math.max(0, parts.length - 2)
            const candidates = argumentCandidates(parts[0], last, argIndex, parts)
                .filter(c => c.value.startsWith(last.toLowerCase()))
            if (last === '' && !candidates.length)
                return [] // argumento ya escrito: no volver a sugerir el comando ni duplicarlo
            if (candidates.length) {
                const head = parts.slice(0, -1).join(' ')
                return candidates.map(c => ({
                    value: `/${head} ${c.value}`,
                    label: c.label,
                }))
            }
        }
        const prefix = normalizeName(parts[0] ?? '')
        const found = new Map()
        for (const [name, entry] of registry) {
            if (name.startsWith(prefix))
                found.set(`/${name}`, entry.description || entry.usage || '')
        }
        for (const [alias, name] of aliases) {
            if (alias.startsWith(prefix))
                found.set(`/${alias}`, registry.get(name)?.description ?? '')
        }
        return [...found].sort(([a], [b]) => a.localeCompare(b))
            .map(([value, label]) => ({ value, label }))
    }

    function complete(input) {
        return completeInfo(input).map(item => item.value)
    }

    function confirm(label, fn) {
        if (pending)
            pushLog(`Se reemplaza la confirmación pendiente: ${pending.label}`)
        pending = {
            label: String(label ?? ''),
            run: typeof fn === 'function' ? fn : null,
            command: currentCommand,
        }
        return pushLog(`Confirma con /confirm (o /cancel): ${pending.label}`)
    }

    function cancel() {
        if (!pending)
            return pushLog('Nada que cancelar.')
        pending = null
        return pushLog('Confirmación cancelada.')
    }

    /** Envuelve una acción para pedir confirmación antes de ejecutarla. */
    function requireConfirm(label, fn, validate = null) {
        return (args, ctx) => {
            if (validate) {
                const error = validate(args, ctx)
                if (error)
                    return ctx.error(error)
            }
            const text = typeof label === 'function' ? label(args, ctx) : String(label ?? '')
            return ctx.confirm(text, () => fn(args, ctx))
        }
    }

    function makeCtx(name, extra = {}) {
        const source = extra.source && Number.isFinite(extra.source.x) && Number.isFinite(extra.source.y)
            ? { x: Math.floor(extra.source.x), y: Math.floor(extra.source.y) } : (extra.source ?? null)
        const fromBlock = extra.fromBlock ?? source
        const depth = Number.isFinite(extra.__depth) ? extra.__depth : 0
        const blockOrigin = extra.blockOrigin === true ||
            extra.fromBlockOrigin === true
        return {
            world, player, camera, map, inventory, ui, api, mods, survival,
            get entities() { return entitiesFacade() },
            get effects() { return effectsFacade() },
            seed: effectiveSeed, worldId,
            command: name,
            source, fromBlock, depth, blockOrigin,
            executor: extra.executor ?? null,
            getWorldTime, setWorldTime,
            log: pushLog, error,
            // Un bloque de comandos jamás arma la confirmación pendiente del
            // jugador: respondería a su /confirm con el ctx del bloque.
            confirm: (label, fn) => blockOrigin
                ? error('un bloque de comandos no puede pedir confirmación; ejecuta la acción directamente o retírala de su texto')
                : confirm(label, fn),
            cancel, clear, complete, completeInfo, requireConfirm,
            // Ejecución anidada (/execute, bloque de comandos) sin ensuciar el
            // historial; propaga source/fromBlock salvo que se sobrescriban.
            runCommand: (text, next = {}) => executeInternal(
                text, { source, fromBlock, blockOrigin, ...next, __depth: depth + 1 }, false),
            execute: (text, next = {}) => executeInternal(
                text, { source, fromBlock, blockOrigin, ...next, __depth: depth + 1 }, false),
        }
    }

    async function executeInternal(input, extra = {}, recordHistory = true) {
        const text = String(input ?? '').trim()
        if (!text)
            return ''
        const tokens = parseArgs(text)
        if (!tokens.length)
            return ''
        const depth = Number.isFinite(extra.__depth) ? extra.__depth : 0
        if (depth > 8)
            return error('Profundidad máxima de ejecución (8) superada.')
        if (recordHistory)
            remember(text)
        const key = normalizeName(tokens[0])
        const entry = registry.get(key) ?? registry.get(aliases.get(key) ?? '')
        if (!entry)
            return error(`Comando desconocido: /${key}. Usa /help.`)
        const previousCommand = currentCommand
        currentCommand = key
        try {
            const result = await entry.run(tokens.slice(1), makeCtx(key, extra))
            const out = result == null ? '' : String(result)
            if (out && log[log.length - 1] !== out)
                pushLog(out)
            return out
        } catch (err) {
            return error(`Error en /${key}: ${err?.message ?? err}`)
        } finally {
            currentCommand = previousCommand
        }
    }

    async function execute(input, extra = {}) {
        return executeInternal(input, extra, true)
    }

    function registerBaseline() {
        registerCommand('help', {
            aliases: ['?'],
            usage: '/help',
            description: 'Lista los comandos disponibles.',
            run: () => {
                const names = [...registry.keys()].sort().map(name => `/${name}`)
                const extra = [...aliases.keys()].sort().map(name => `/${name}`)
                const first = `Comandos: ${names.join(', ')}${extra.length ? ` (alias: ${extra.join(', ')})` : ''}`
                const modLines = [...registry.entries()]
                    .filter(([, e]) => e && !e.core && (e.description || (e.usage && e.usage !== `/${e.name}`)))
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([, e]) => `${e.usage}${e.description ? ` — ${e.description}` : ''}`)
                return modLines.length ? `${first}\n${modLines.join('\n')}` : first
            },
        })

        registerCommand('give', {
            usage: '/give <bloque> [n]',
            description: 'Añade bloques al hotbar.',
            args: [
                { name: 'bloque', type: 'block', required: true },
                { name: 'cantidad', type: 'number' },
            ],
            run: (args, ctx) => {
                const found = resolveBlock(args[0], ctx.api)
                if (!found)
                    return ctx.error(`Bloque desconocido: ${args[0] ?? '(vacío)'}.`)
                const amount = args[1] == null ? 1 : Number.parseInt(args[1], 10)
                if (!Number.isFinite(amount))
                    return ctx.error(`Cantidad inválida: ${args[1]}.`)
                if (!ctx.inventory || typeof ctx.inventory.add_item !== 'function')
                    return ctx.error('Inventario no disponible.')
                const count = Math.max(1, Math.min(64, amount))
                for (let i = 0; i < count; i++)
                    ctx.inventory.add_item(found.block)
                return `Dados ${count}× ${found.key}.`
            },
        })

        const setRun = requireConfirm(
            (args, ctx) => {
                const found = resolveBlock(args[0], ctx.api)
                const pos = coordsFor(args, 1, ctx)
                return found && pos
                    ? `colocar ${found.key} en (${pos.x}, ${pos.y})` : 'colocar el bloque'
            },
            (args, ctx) => {
                const found = resolveBlock(args[0], ctx.api)
                if (!found)
                    return ctx.error(`Bloque desconocido: ${args[0] ?? '(vacío)'}.`)
                const pos = coordsFor(args, 1, ctx)
                if (!pos)
                    return ctx.error('Coordenadas inválidas; usa enteros o ~N.')
                if (!ctx.map || typeof ctx.map.set_map !== 'function')
                    return ctx.error('Mapa no disponible.')
                // set_map devuelve un bloque command aunque rechace la celda:
                // sin este precheck el comando mentía sobre bedrock (y<=0).
                if (ctx.map.isBedrock?.(new Cord(pos.x, pos.y)))
                    return ctx.error('Bedrock y<=0: no se puede colocar.')
                ctx.map.set_map(new Cord(pos.x, pos.y), found.block)
                return `Colocado ${found.key} en (${pos.x}, ${pos.y}).`
            },
            (args, ctx) => {
                if (!resolveBlock(args[0], ctx.api))
                    return `Bloque desconocido: ${args[0] ?? '(vacío)'}.`
                if (!coordsFor(args, 1, ctx))
                    return 'Coordenadas inválidas; usa enteros o ~N.'
                return null
            })

        const blockArgs = [
            { name: 'bloque', type: 'block', required: true },
            { name: 'x', type: 'number' },
            { name: 'y', type: 'number' },
        ]
        registerCommand('set', {
            usage: '/set <bloque> [x] [y]',
            description: 'Coloca un bloque; ~N es relativo al jugador. Requiere /confirm.',
            args: blockArgs,
            run: setRun,
        })

        registerCommand('setblock', {
            usage: '/setblock <bloque> [x] [y]',
            description: 'Coloca un bloque en una coordenada (alias semántico de /set); ~N relativo. Requiere /confirm.',
            args: blockArgs,
            run: setRun,
        })

        registerCommand('fill', {
            usage: '/fill <x1> <y1> <x2> <y2> <bloque>',
            description: `Rellena un volumen (máx ${MAX_FILL_VOLUME} celdas); tocar bedrock pide /confirm y no lo sobrescribe.`,
            run: (args, ctx) => {
                if (args.length < 5)
                    return ctx.error('Uso: /fill <x1> <y1> <x2> <y2> <bloque>.')
                const found = resolveBlock(args[4], ctx.api)
                if (!found)
                    return ctx.error(`Bloque desconocido: ${args[4]}.`)
                const a = coordsFor(args, 0, ctx)
                const b = coordsFor(args, 2, ctx)
                if (!a || !b)
                    return ctx.error('Coordenadas inválidas; usa enteros o ~N.')
                if (!ctx.map || typeof ctx.map.set_map !== 'function')
                    return ctx.error('Mapa no disponible.')
                const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x)
                const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y)
                const volume = (x2 - x1 + 1) * (y2 - y1 + 1)
                if (volume > MAX_FILL_VOLUME)
                    return ctx.error(`Volumen demasiado grande: ${volume} celdas > ${MAX_FILL_VOLUME}.`)
                const doFill = () => {
                    let placed = 0
                    let skippedBedrock = 0
                    for (let y = y1; y <= y2; y++) {
                        for (let x = x1; x <= x2; x++) {
                            if (ctx.map.isBedrock?.(new Cord(x, y))) {
                                skippedBedrock++
                                continue
                            }
                            ctx.map.set_map(new Cord(x, y), found.block)
                            placed++
                        }
                    }
                    return `Relleno ${placed} bloques con ${found.key} en (${x1}, ${y1})-(${x2}, ${y2})` +
                        `${skippedBedrock ? ` (${skippedBedrock} de bedrock intactos)` : ''}.`
                }
                if (typeof ctx.map.isBedrock === 'function' && ctx.map.isBedrock(new Cord(x1, y1 > 0 ? y1 : 0))
                    && y1 <= 0)
                    return ctx.confirm(`rellenar ${volume} celdas tocando bedrock (y<=0); el bedrock no se sobrescribe`, doFill)
                return doFill()
            },
        })

        registerCommand('say', {
            usage: '/say <texto…>',
            description: 'Escribe una línea en el registro de la consola.',
            run: (args, ctx) => {
                if (!args.length)
                    return ctx.error('Uso: /say <texto…>.')
                const text = args.join(' ')
                ctx.log(text)
                return text
            },
        })

        registerCommand('kill', {
            usage: '/kill',
            description: 'Mata al jugador y lo hace reaparecer.',
            run: (_args, ctx) => {
                const s = ctx.survival ?? globalThis.__game?.shell?.survival ?? null
                if (!s)
                    return ctx.error('Supervivencia no disponible: no se puede matar/reaparecer sin la fachada de supervivencia.')
                if (typeof s.die === 'function') {
                    try { s.die('kill') } catch (e) { return ctx.error(`No se pudo matar al jugador: ${e?.message ?? e}`) }
                    return 'Muerto: reapareces en el punto de aparición.'
                }
                if (typeof s.damage === 'function') {
                    s.damage(9999, 'kill')
                    return 'Muerto: reapareces en el punto de aparición.'
                }
                return ctx.error('La fachada de supervivencia no expone die()/damage(): /kill no disponible.')
            },
        })

        registerCommand('gamerule', {
            usage: '/gamerule <regla> [valor]',
            description: 'Consulta o cambia una gamerule vía la fachada de supervivencia.',
            run: (args, ctx) => {
                const s = ctx.survival ?? globalThis.__game?.shell?.survival ?? null
                if (!s || typeof s.listRules !== 'function'
                    || typeof s.getRule !== 'function' || typeof s.setRule !== 'function')
                    return ctx.error('Gamerules no disponibles: la fachada de supervivencia (listRules/getRule/setRule) no está instalada.')
                if (!args[0]) {
                    let names = ruleNames()
                    return `Reglas: ${names.join(', ')}.`
                }
                const rule = args[0]
                if (args.length < 2) {
                    let value
                    try { value = s.getRule(rule) } catch (e) { return ctx.error(String(e?.message ?? e)) }
                    if (value === undefined)
                        return ctx.error(`Regla desconocida: ${rule}. Reglas: ${ruleNames().join(', ')}.`)
                    return `${rule}: ${value}`
                }
                const raw = args[1]
                const value = raw === 'true' ? true : raw === 'false' ? false
                    : (Number.isFinite(Number(raw)) && String(raw).trim() !== '' ? Number(raw) : raw)
                let ok
                try { ok = s.setRule(rule, value) } catch (e) { return ctx.error(String(e?.message ?? e)) }
                if (ok === false)
                    return ctx.error(`No se pudo fijar ${rule} (¿regla desconocida o valor inválido?).`)
                let current = value
                try { current = s.getRule(rule) ?? value } catch {}
                return `${rule} = ${current}`
            },
        })

        registerCommand('time', {
            usage: '/time [day|night|set <n>|query]',
            description: 'Consulta o fija la hora del mundo (0=día, 13000=noche, 0-24000).',
            run: (args, ctx) => {
                // Fijar la hora persiste YA vía el ciclo (shell/time.js),
                // no espera al guardado periódico ni a pagehide.
                const setAndSave = v => {
                    const r = setWorldTime(v)
                    try { globalThis.__game?.shell?.dayCycle?.save?.() } catch {}
                    return r
                }
                const sub = String(args[0] ?? '').toLowerCase()
                if (!sub || sub === 'query')
                    return `Hora del mundo: ${getWorldTime()} (día=${WORLD_TIME_DAY}, noche=${WORLD_TIME_NIGHT}, rango 0-${WORLD_TIME_MAX}).`
                if (sub === 'day')
                    return `Hora fijada a ${setAndSave(WORLD_TIME_DAY)} (día).`
                if (sub === 'night')
                    return `Hora fijada a ${setAndSave(WORLD_TIME_NIGHT)} (noche).`
                if (sub === 'set') {
                    const value = setAndSave(args[1])
                    if (value == null)
                        return ctx.error(`Hora inválida: ${args[1] ?? '(vacía)'}; usa un entero 0-${WORLD_TIME_MAX}.`)
                    return `Hora fijada a ${value}.`
                }
                return ctx.error('Uso: /time [day|night|set <n>|query].')
            },
        })

        registerCommand('scoreboard', {
            usage: '/scoreboard objectives add|remove|list | players set|add|remove|get|list <target> <obj> [n]',
            description: 'Objetivos y puntuaciones del marcador por mundo.',
            args: [
                { name: 'grupo', type: 'string', required: true, values: ['objectives', 'players'] },
                { name: 'accion', type: 'string', required: true },
                { name: 'target', type: 'selector' },
                { name: 'objetivo', type: 'string' },
                { name: 'valor', type: 'number' },
            ],
            run: (args, ctx) => {
                const sb = scoreboardFacade()
                if (!sb)
                    return ctx.error('/scoreboard no disponible.')
                const group = String(args[0] ?? '').toLowerCase()
                const action = String(args[1] ?? '').toLowerCase()
                if (group === 'objectives') {
                    if (action === 'list') {
                        const names = sb.objectives().map(o => o.name)
                        return names.length ? `Objetivos: ${names.join(', ')}.` : 'Objetivos: (ninguno).'
                    }
                    if (action === 'add' || action === 'remove') {
                        const name = args[2]
                        if (!isValidScoreboardName(name))
                            return ctx.error(`Objetivo no válido: ${name ?? '(vacío)'}; usa letras, dígitos, _ . - (1-32).`)
                        if (action === 'add') {
                            if (sb.hasObjective(name))
                                return ctx.error(`El objetivo ${name} ya existe.`)
                            const display = args.slice(3).join(' ')
                            const created = sb.addObjective(name, display || undefined)
                            return created
                                ? `Objetivo ${created.name} creado.`
                                : ctx.error(`No se pudo crear el objetivo ${name}.`)
                        }
                        return sb.removeObjective(name)
                            ? `Objetivo ${name} eliminado.`
                            : ctx.error(`Objetivo desconocido: ${name}.`)
                    }
                    return ctx.error('Uso: /scoreboard objectives add|remove|list [objetivo].')
                }
                if (group === 'players') {
                    if (action === 'list') {
                        const rows = args[2] !== undefined ? sb.list(args[2]) : sb.list()
                        if (!rows.length)
                            return 'Sin puntuaciones.'
                        return rows.map(r => `${r.target} en ${r.objective}: ${r.value}`).join('; ') + '.'
                    }
                    if (!['set', 'add', 'remove', 'get'].includes(action))
                        return ctx.error('Uso: /scoreboard players set|add|remove|get|list <target> <objetivo> [n].')
                    const status = targetStatus(args[2])
                    if (!status.ok)
                        return ctx.error(`Objetivo (target) no válido: ${args[2] ?? '(vacío)'} (${status.reason}).`)
                    const objective = args[3]
                    if (!isValidScoreboardName(objective))
                        return ctx.error(`Objetivo no válido: ${objective ?? '(vacío)'}.`)
                    if (!sb.hasObjective(objective))
                        return ctx.error(`Objetivo desconocido: ${objective}; créalo con /scoreboard objectives add ${objective}.`)
                    const target = status.target
                    if (action === 'get') {
                        const value = sb.get(target, objective)
                        return value === null
                            ? ctx.error(`${target} no tiene puntuación en ${objective}.`)
                            : `${target} en ${objective}: ${value}.`
                    }
                    const amount = parseStrictInt(args[4])
                    if (amount === null)
                        return ctx.error(`Valor no válido: ${args[4] ?? '(vacío)'}; usa un entero.`)
                    let value = null
                    if (action === 'set')
                        value = sb.set(target, objective, amount)
                    else if (action === 'add')
                        value = sb.add(target, objective, amount)
                    else
                        value = sb.add(target, objective, -amount)
                    if (value === null)
                        return ctx.error(`No se pudo guardar la puntuación de ${target} en ${objective}.`)
                    const verb = action === 'set' ? 'fijada' : action === 'add' ? 'sumada' : 'restada'
                    return `Puntuación ${verb}: ${target} en ${objective} = ${value}.`
                }
                return ctx.error('Uso: /scoreboard objectives|players …; ver /help.')
            },
        })

        registerCommand('tag', {
            usage: '/tag <target> add|remove|list [etiqueta]',
            description: 'Añade, quita o lista etiquetas de un objetivo.',
            args: [
                { name: 'target', type: 'selector', required: true },
                { name: 'accion', type: 'string', required: true, values: ['add', 'remove', 'list'] },
                { name: 'etiqueta', type: 'string' },
            ],
            run: (args, ctx) => {
                const sb = scoreboardFacade()
                if (!sb)
                    return ctx.error('/tag no disponible: sin marcador.')
                const status = targetStatus(args[0])
                if (!status.ok)
                    return ctx.error(`Objetivo no encontrado: ${args[0] ?? '(vacío)'} (${status.reason}).`)
                const target = status.target
                const action = String(args[1] ?? '').toLowerCase()
                if (action === 'list') {
                    const tags = sb.listTags(target)
                    return tags.length
                        ? `Etiquetas de ${target}: ${tags.join(', ')}.`
                        : `Etiquetas de ${target}: (ninguna).`
                }
                if (action !== 'add' && action !== 'remove')
                    return ctx.error('Uso: /tag <target> add|remove|list [etiqueta].')
                const tag = args[2]
                if (!isValidScoreboardName(tag))
                    return ctx.error(`Etiqueta no válida: ${tag ?? '(vacía)'}.`)
                if (action === 'add') {
                    return sb.addTag(target, tag)
                        ? `Etiqueta ${tag} añadida a ${target}.`
                        : ctx.error(`No se pudo añadir la etiqueta ${tag} a ${target}.`)
                }
                return sb.removeTag(target, tag)
                    ? `Etiqueta ${tag} retirada de ${target}.`
                    : ctx.error(`${target} no tiene la etiqueta ${tag}.`)
            },
        })

        registerCommand('testfor', {
            usage: '/testfor <target>',
            description: 'Comprueba si un objetivo existe (jugador siempre; #uid si la entidad vive).',
            args: [{ name: 'target', type: 'selector', required: true }],
            run: (args, ctx) => {
                if (!args[0])
                    return ctx.error('Uso: /testfor <target>.')
                const status = targetStatus(args[0])
                if (!status.ok) {
                    // Un nombre falso que nadie verificó no «existe» para testfor,
                    // pero un #uid inexistente es el fallo esperado, no un error de uso.
                    return ctx.error(`Prueba fallida: ${args[0]} no encontrado (${status.reason}).`)
                }
                if (status.target !== 'jugador' && !String(args[0]).startsWith('#'))
                    return ctx.error(`Prueba fallida: ${args[0]} no encontrado.`)
                return `Prueba superada: ${status.label} encontrado.`
            },
        })

        registerCommand('execute', {
            usage: '/execute [if|unless block|entity|score …] [as <target>] [at|positioned <x> <y>] run <comando…>',
            description: 'Ejecuta otro comando con condiciones y contexto (at/positioned propagan ~N).',
            args: [
                { name: 'subcomando', type: 'string', values: ['if', 'unless', 'as', 'at', 'positioned', 'run'] },
            ],
            run: async (args, ctx) => {
                const usage = 'Uso: /execute [if|unless block <x> <y> <id>|entity <t>|score <t> <obj> matches <rango>] [as <t>] [at|positioned <x> <y>] run <comando…>.'
                if (!args.length)
                    return ctx.error(usage)
                const posFrom = (index, currentAt) => {
                    const fakeCtx = currentAt
                        ? { player: ctx.player, camera: ctx.camera, source: currentAt, fromBlock: currentAt }
                        : ctx
                    return coordsFor(args, index, fakeCtx)
                }
                let at = null
                let executor = null
                let failed = false
                let inner = null
                let i = 0
                while (i < args.length) {
                    const sub = String(args[i]).toLowerCase()
                    if (sub === 'run') {
                        inner = args.slice(i + 1).join(' ')
                        break
                    }
                    if (sub === 'at' || sub === 'positioned') {
                        if (i + 2 >= args.length)
                            return ctx.error(usage)
                        const pos = posFrom(i + 1, at)
                        if (!pos)
                            return ctx.error(`Coordenadas inválidas en /execute ${sub}; usa enteros o ~N.`)
                        at = pos
                        i += 3
                        continue
                    }
                    if (sub === 'as') {
                        const status = targetStatus(args[i + 1])
                        if (!status.ok)
                            return ctx.error(`/execute as: objetivo no válido (${status.reason}).`)
                        executor = status.target
                        i += 2
                        continue
                    }
                    if (sub === 'if' || sub === 'unless') {
                        const negate = sub === 'unless'
                        const kind = String(args[i + 1] ?? '').toLowerCase()
                        let cond = null
                        if (kind === 'block') {
                            if (i + 4 >= args.length)
                                return ctx.error(usage)
                            const pos = posFrom(i + 2, at)
                            if (!pos)
                                return ctx.error('Coordenadas inválidas en /execute if block; usa enteros o ~N.')
                            const token = String(args[i + 4])
                            const resolved = resolveBlock(token, ctx.api)
                            if (!resolved)
                                return ctx.error(`Bloque desconocido en /execute if block: ${token}.`)
                            if (!ctx.map)
                                return ctx.error('/execute if block sin mapa disponible.')
                            let actual = null
                            try {
                                const graphic = typeof ctx.map.getXY === 'function'
                                    ? ctx.map.getXY(pos.x, pos.y) : ctx.map.get?.({ x: pos.x, y: pos.y })
                                actual = graphic?.id ?? graphic?.name ?? null
                            } catch {}
                            cond = actual !== null && actual !== undefined &&
                                (resolved.block === (typeof ctx.map.getXY === 'function' ? ctx.map.getXY(pos.x, pos.y) : null) ||
                                    resolved.key === actual ||
                                    String(actual).toLowerCase() === token.toLowerCase() ||
                                    resolved.block?.name === actual)
                            i += 5
                        } else if (kind === 'entity') {
                            const status = targetStatus(args[i + 2])
                            if (args[i + 2] === undefined)
                                return ctx.error(usage)
                            cond = status.ok && (status.target === 'jugador' || String(args[i + 2]).startsWith('#'))
                            i += 3
                        } else if (kind === 'score') {
                            const targetToken = args[i + 2]
                            const objective = args[i + 3]
                            if (targetToken === undefined || objective === undefined ||
                                String(args[i + 4] ?? '').toLowerCase() !== 'matches' || args[i + 5] === undefined)
                                return ctx.error('Uso: /execute if score <target> <objetivo> matches <rango>.')
                            const range = parseMatchesRange(args[i + 5])
                            if (!range)
                                return ctx.error(`Rango no válido: ${args[i + 5]}; usa n, n.., ..n o n..m.`)
                            const sb = scoreboardFacade()
                            if (!sb?.hasObjective?.(objective))
                                return ctx.error(`Objetivo desconocido: ${objective}.`)
                            const status = targetStatus(targetToken)
                            const value = status.ok ? sb.get(status.target, objective) : null
                            cond = value !== null && value >= range.min && value <= range.max
                            i += 6
                        } else {
                            return ctx.error(usage)
                        }
                        if (!(negate ? !cond : cond))
                            failed = true
                        continue
                    }
                    return ctx.error(usage)
                }
                if (inner === null || !String(inner).trim())
                    return ctx.error('/execute: falta «run <comando…>».')
                if (failed)
                    return 'Condición no cumplida: comando omitido.'
                return ctx.runCommand(inner, {
                    source: at ?? ctx.source,
                    fromBlock: at ?? ctx.fromBlock,
                    ...(executor ? { executor } : {}),
                })
            },
        })

        registerCommand('summon', {
            usage: '/summon <entidad> [x] [y]',
            description: 'Invoca una entidad registrada por un mod; imprime «entidad#uid».',
            args: [
                { name: 'entidad', type: 'entity', required: true },
                { name: 'x', type: 'number' },
                { name: 'y', type: 'number' },
            ],
            run: (args, ctx) => {
                const facade = ctx.entities ?? entitiesFacade()
                if (!facade || typeof facade.spawn !== 'function')
                    return ctx.error('/summon no disponible: el sistema de entidades no está instalado.')
                const typeId = args[0]
                if (!typeId)
                    return ctx.error('Uso: /summon <entidad> [x] [y].')
                let registered = []
                try { registered = Object.keys(ctx.api?.getRegistries?.()?.entities ?? {}) } catch {}
                if (!registered.includes(typeId))
                    return ctx.error(`Entidad desconocida: ${typeId}. Registradas: ${registered.length ? registered.join(', ') : '(ninguna)'}.`)
                const pos = coordsFor(args, 1, ctx)
                if (!pos)
                    return ctx.error('Coordenadas inválidas; usa enteros o ~N.')
                const inst = facade.spawn(typeId, pos.x, pos.y)
                if (!inst)
                    return ctx.error(`No se pudo invocar ${typeId} (¿límite de entidades alcanzado?).`)
                return `Invocado ${typeId}#${inst.uid} en (${pos.x}, ${pos.y}).`
            },
        })

        registerCommand('effect', {
            usage: '/effect <efecto> [jugador|@p|#uid] [duración] [nivel]',
            description: 'Aplica un efecto registrado al jugador o a una entidad.',
            args: [
                { name: 'efecto', type: 'effect', required: true },
                { name: 'objetivo', type: 'selector' },
                { name: 'duración', type: 'number' },
                { name: 'nivel', type: 'number' },
            ],
            run: (args, ctx) => {
                const facade = ctx.effects ?? effectsFacade()
                if (!facade || typeof facade.apply !== 'function')
                    return ctx.error('/effect no disponible: el sistema de efectos no está instalado.')
                const id = args[0]
                if (!id)
                    return ctx.error('Uso: /effect <efecto> [jugador|@p|#uid] [duración] [nivel].')
                let registered = []
                try { registered = Object.keys(ctx.api?.getRegistries?.()?.effects ?? {}) } catch {}
                if (!registered.includes(id))
                    return ctx.error(`Efecto desconocido: ${id}. Registrados: ${registered.length ? registered.join(', ') : '(ninguno)'}.`)
                const rest = args.slice(1)
                let index = 0
                let target = 'player'
                let label = 'jugador'
                const first = rest[0]
                const looksNumeric = first !== undefined && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(first)
                if (first !== undefined && !looksNumeric) {
                    const low = String(first).toLowerCase()
                    if (low === 'jugador' || low === 'player' || low === '@p' || low === '@s') {
                        index++
                    } else if (String(first).startsWith('#')) {
                        const uid = Number(String(first).slice(1))
                        if (!Number.isInteger(uid) || uid <= 0)
                            return ctx.error(`Objetivo inválido: ${first}; usa jugador, @p o #<uid>.`)
                        const entities = ctx.entities ?? entitiesFacade()
                        if (!entities?.get?.(uid))
                            return ctx.error(`Entidad no encontrada: #${uid}.`)
                        target = String(uid)
                        label = `#${uid}`
                        index++
                    } else {
                        return ctx.error(`Objetivo inválido: ${first}; usa jugador, @p o #<uid>.`)
                    }
                }
                const opts = {}
                if (rest[index] !== undefined) {
                    const duration = Number(rest[index])
                    if (!Number.isFinite(duration) || duration <= 0)
                        return ctx.error(`Duración inválida: ${rest[index]}.`)
                    opts.duration = duration
                    index++
                }
                if (rest[index] !== undefined) {
                    const level = Number(rest[index])
                    if (!Number.isFinite(level) || level < 1)
                        return ctx.error(`Nivel inválido: ${rest[index]}.`)
                    opts.level = Math.floor(level)
                    index++
                }
                const applied = facade.apply(id, target, opts)
                if (!applied)
                    return ctx.error(`No se pudo aplicar el efecto ${id} a ${label}.`)
                return `Efecto ${id} aplicado a ${label} (${applied.remaining}s, nivel ${applied.level}).`
            },
        })

        registerCommand('tp', {
            usage: '/tp <x> <y>',
            description: 'Teletransporta al jugador; ~N es relativo. Requiere /confirm.',
            args: [
                { name: 'x', type: 'number', required: true },
                { name: 'y', type: 'number', required: true },
            ],
            run: requireConfirm(
                (args, ctx) => {
                    const pos = coordsFor(args, 0, ctx)
                    return pos ? `teletransportar a (${pos.x}, ${pos.y})` : 'teletransportar al jugador'
                },
                (args, ctx) => {
                    const pos = coordsFor(args, 0, ctx)
                    if (!pos || !ctx.player || !ctx.player.position)
                        return ctx.error('Coordenadas inválidas; usa enteros o ~N.')
                    // Entity usa la esquina inferior-izquierda del cuerpo.
                    ctx.player.position.x = pos.x
                    ctx.player.position.y = pos.y
                    if (ctx.player.velocity) {
                        ctx.player.velocity.x = 0
                        ctx.player.velocity.y = 0
                    }
                    ctx.player.can_jump = false
                    // Un /tp durante un escalón dejaba stepTargetY/stepUsed vivos:
                    // la gravedad quedaba congelada y el jugador caía sin control.
                    ctx.player.resetStepState?.()
                    // Sin esto, un pico de caída anterior se contaba como
                    // caída al aterrizar tras el teletransporte.
                    ctx.survival?.onTeleport?.()
                    if (ctx.camera?.position) {
                        ctx.camera.position.x = ctx.player.position.x
                        ctx.camera.position.y = ctx.player.position.y
                    }
                    return `Teletransportado a (${pos.x}, ${pos.y}).`
                },
                (args, ctx) => coordsFor(args, 0, ctx)
                    ? null : 'Coordenadas inválidas; usa enteros o ~N.'),
        })

        registerCommand('seed', {
            usage: '/seed',
            description: 'Muestra la semilla del mundo.',
            run: (_args, ctx) => `Semilla: ${ctx.seed}`,
        })

        registerCommand('inspect', {
            usage: '/inspect [on|off]',
            description: 'Activa o desactiva la inspección visual de circuitos (niveles, flujo y atascos).',
            args: [{ name: 'estado', type: 'string', required: false, values: ['on', 'off'] }],
            run: (args, _ctx) => {
                const circuits = globalThis.__game?.shell?.circuits
                if (!circuits || typeof circuits.setInspect !== 'function')
                    return 'Circuitos no instalados en este mundo.'
                const raw = String(args?.[0] ?? '').toLowerCase()
                if (raw === 'on') {
                    circuits.setInspect(true)
                    return 'Inspección de circuitos: ACTIVADA.'
                }
                if (raw === 'off') {
                    circuits.setInspect(false)
                    return 'Inspección de circuitos: DESACTIVADA.'
                }
                if (raw)
                    return `Uso: /inspect [on|off] (recibido: ${raw})`
                const now = circuits.inspect?.() ?? circuits.stats?.().inspect
                circuits.setInspect(now !== true)
                return `Inspección de circuitos: ${circuits.inspect?.() ? 'ACTIVADA' : 'DESACTIVADA'}.`
            },
        })

        registerCommand('world', {
            usage: '/world',
            description: 'Muestra el mundo actual, su semilla y el delta de terreno.',
            run: (_args, ctx) => {
                let saved = null
                let delta = { count: 0, chars: 0 }
                try { saved = ctx.worldId ? worlds.get(ctx.worldId) : null } catch {}
                try { delta = edits.stats(ctx.worldId) } catch {}
                return `Mundo: ${ctx.worldId ?? 'sin id'}${saved?.name ? ` (${saved.name})` : ''}; semilla: ${ctx.seed}; delta=${delta.count} bloques/${delta.chars} chars.`
            },
        })

        registerCommand('gamemode', {
            usage: '/gamemode [survival|creative]',
            description: 'Alterna entre supervivencia y creativo (o fija el modo).',
            args: [{ name: 'modo', type: 'gamemode' }],
            run: (args, ctx) => {
                if (!ctx.survival)
                    return ctx.error('Supervivencia no disponible.')
                const wanted = String(args[0] ?? '').toLowerCase()
                if (wanted && wanted !== 'survival' && wanted !== 'creative') {
                    let registered = []
                    try { registered = Object.keys(ctx.api?.getRegistries?.()?.gamemodes ?? {}) } catch {}
                    if (registered.includes(wanted)) {
                        try {
                            if (typeof ctx.survival.applyGamemode === 'function')
                                return `Modo: ${ctx.survival.applyGamemode(wanted)}.`
                            if (typeof ctx.survival.setMode === 'function' &&
                                ctx.survival.setMode(wanted))
                                return `Modo: ${wanted}.`
                        } catch (e) {
                            return ctx.error(`No se pudo aplicar el modo registrado ${wanted}: ${e?.message ?? e}`)
                        }
                        return ctx.error(`Modo «${wanted}» registrado, pero Survival no pudo aplicarlo.`)
                    }
                    return ctx.error(`Modo desconocido: usa survival, creative${registered.length ? ` o ${registered.join(', ')}` : ''}.`)
                }
                const mode = wanted
                    ? ctx.survival.applyMode(wanted)
                    : ctx.survival.applyMode()
                return `Modo: ${mode}.`
            },
        })

        registerCommand('inventory', {
            aliases: ['i'],
            usage: '/inventory',
            description: 'Explica cómo abrir el inventario (tecla E).',
            run: () => 'Abre el inventario con E (o el botón táctil); la consola no abre menús.',
        })

        registerCommand('mod', {
            usage: '/mod <list|enable|disable> [id]',
            description: 'Lista o cambia mods (si hay cargador).',
            run: (args, ctx) => {
                const action = String(args[0] ?? 'list').toLowerCase()
                const loader = ctx.mods ?? ctx.api?.mods ?? null
                if (action === 'list') {
                    let items = []
                    if (typeof loader?.list === 'function') {
                        try {
                            const raw = loader.list()
                            if (Array.isArray(raw))
                                items = raw.map(item => typeof item === 'string'
                                    ? item : (item?.name ?? item?.id ?? '?'))
                        } catch {}
                    }
                    return items.length
                        ? `Mods: ${items.join(', ')}.`
                        : 'Mods: ninguno cargado (o sin cargador disponible).'
                }
                if (action !== 'enable' && action !== 'disable')
                    return ctx.error('Uso: /mod <list|enable|disable> [id].')
                const id = args[1]
                if (!id)
                    return ctx.error(`Falta el id del mod para ${action}.`)
                if (!loader || typeof loader[action] !== 'function')
                    return ctx.error('Sin cargador de mods; no se puede cambiar el estado.')
                return ctx.confirm(`${action} ${id}`, async () => {
                    let changed = false
                    try { changed = await loader[action](id) !== false } catch { changed = false }
                    return changed
                        ? `Mod ${id} ${action === 'enable' ? 'activado' : 'desactivado'}.`
                        : `No se pudo ${action} ${id}; el estado no cambió.`
                })
            },
        })

        registerCommand('clear', {
            usage: '/clear',
            description: 'Limpia el registro de la consola.',
            run: (_args, ctx) => { ctx.clear(); return '' },
        })

        registerCommand('save', {
            usage: '/save',
            description: 'Guarda las ediciones del terreno en el mundo actual.',
            run: (_args, ctx) => {
                if (!ctx.worldId)
                    return 'Sin mundo: el terreno no se persiste.'
                let current = null
                let result = null
                try { current = worlds.get(ctx.worldId) } catch {}
                try { result = edits.save(ctx.map, ctx.worldId, current) } catch {}
                if (!result?.ok) {
                    if (result?.reason === 'quota')
                        return `No se pudo guardar: cuota agotada (${result.count} bloques en memoria).`
                    if (result?.reason === 'limit-edits')
                        return `No se pudo guardar: demasiados bloques (${result.count}).`
                    if (result?.reason === 'limit-chars')
                        return `No se pudo guardar: delta demasiado grande (${result.chars} chars).`
                    return `No se pudo guardar: ${result?.reason ?? 'error'}.`
                }
                try { worlds.play(ctx.worldId) } catch {}
                const noun = result.count === 1 ? 'bloque' : 'bloques'
                return `Guardado ${result.count} ${noun} (${result.chars} chars) en ${ctx.worldId}.`
            },
        })

        registerCommand('reset', {
            usage: '/reset',
            description: 'Borra las ediciones del mundo actual. Requiere /confirm.',
            run: requireConfirm('borrar ediciones del mundo', (_args, ctx) => {
                if (!ctx.map)
                    return ctx.error('Mapa no disponible.')
                // El /reset reinicia también salud/hambre del mundo.
                try { ctx.survival?.reset?.() } catch {}
                // Antes de vaciar el mapa: invalida el debounce de attach.
                let cleared = false
                try { cleared = edits.reset(ctx.map, ctx.worldId) } catch {}
                return cleared || edits.stats(ctx.worldId).count === 0
                    ? 'Ediciones borradas.'
                    : 'No había ediciones guardadas.'
            }),
        })

        registerCommand('confirm', {
            usage: '/confirm',
            description: 'Ejecuta la acción pendiente de confirmación.',
            run: async () => {
                if (!pending)
                    return pushLog('Nada que confirmar.')
                const action = pending.run
                const label = pending.label
                pending = null
                if (!action)
                    return pushLog(`Confirmado: ${label}`)
                const result = await action()
                return result == null ? '' : String(result)
            },
        })

        registerCommand('cancel', {
            usage: '/cancel',
            description: 'Descarta la acción pendiente de confirmación.',
            run: () => cancel(),
        })
    }

    registeringBaseline = true
    try {
        registerBaseline()
    } finally {
        registeringBaseline = false
    }

    const commandsFacade = {
        log,
        history,
        registry,
        aliases,
        execute,
        registerCommand,
        register: registerCommand,
        complete,
        completeInfo,
        confirm,
        cancel,
        clear,
        remember,
        pushLog,
        error,
        get pending() { return pending },
        getWorldTime,
        setWorldTime,
        get scoreboard() { return scoreboardFacade() },
        get worldTime() { return getWorldTime() },
        ctx: makeCtx(''),
    }
    bridgeApi(commandsFacade, api)
    return commandsFacade
}

export default createCommands
