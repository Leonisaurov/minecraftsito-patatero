"use strict"

/**
 * Marcador (Etapa IV-A): objetivos, puntuaciones y etiquetas por mundo.
 *
 * Clave `mcp.world.scoreboard.<id>` (schema v1 vía shell/storage.js); el
 * mundo `debug` (o sin id) es efímero: funciona en sesión sin persistir.
 * Todo valor no finito o fuera de rango se rechaza (devuelve null) sin
 * corromper el estado; lo dañado al cargar se descarta con aviso y nunca
 * se sobrescribe en frío (schema: validate solo exige objeto).
 *
 * Nombres: objetivo `[a-zA-Z0-9_.-]{1,32}`; objetivo (target) admite además
 * `jugador`, `@p`, `@s` y `#<uid>` — en la práctica cualquier nombre falso
 * con ese alfabeto sirve como clave (p. ej. `#prueba`).
 *
 * Fachada pública (`__game.shell.scoreboard`):
 * `{get,set,add,removeScore,objectives,list,tags,addTag,removeTag,listTags,
 * hasTag,save,dispose,key}` — `objectives()` lista/copy, `tags(target?)`
 * lista las del target o todo el mapa si se omite.
 */
import { readVersioned, writeVersioned, registerSchema } from './storage.js'

const NAME_PATTERN = /^[A-Za-z0-9_.\-]{1,32}$/
const SCORE_MIN = -2147483648
const SCORE_MAX = 2147483647
const MAX_OBJECTIVES = 256
const MAX_TARGETS = 4096
const MAX_TAGS_PER_TARGET = 64
const SAVE_DEBOUNCE_MS = 700

export function isValidScoreboardName(value) {
    return typeof value === 'string' && NAME_PATTERN.test(value)
}

function cleanScore(value) {
    const n = Number(value)
    if (!Number.isFinite(n))
        return null
    return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.trunc(n)))
}

function cleanName(value, fallback = null) {
    if (typeof value !== 'string')
        return fallback
    const name = value.trim()
    return NAME_PATTERN.test(name) ? name : fallback
}

export function createScoreboard(options = {}) {
    const worldId = typeof options.worldId === 'string' && options.worldId && options.worldId !== 'debug'
        ? options.worldId : null
    const key = options.key ?? (worldId ? `mcp.world.scoreboard.${worldId}` : null)

    /** @type {Map<string,{name:string,display:string}>} */
    const objectiveMap = new Map()
    /** @type {Map<string, Map<string, number>>} target -> objective -> score */
    const scoreMap = new Map()
    /** @type {Map<string, Set<string>>} */
    const tagMap = new Map()

    const warn = message => {
        try { console.warn(`[scoreboard] ${message}`) } catch {}
    }

    if (key) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' ? data : { objectives: {}, scores: {}, tags: {} },
            },
            validate: value => value && typeof value === 'object' ? null
                : new Error('marcador inválido'),
        })
        const read = readVersioned(key)
        if (read.status === 'ok' || read.status === 'migrated') {
            const data = read.value ?? {}
            const rawObjectives = data.objectives && typeof data.objectives === 'object' ? data.objectives : {}
            for (const [name, record] of Object.entries(rawObjectives)) {
                const clean = cleanName(name)
                if (!clean || objectiveMap.size >= MAX_OBJECTIVES)
                    continue
                objectiveMap.set(clean, {
                    name: clean,
                    display: typeof record?.display === 'string' ? record.display.slice(0, 64) : clean,
                })
            }
            const rawScores = data.scores && typeof data.scores === 'object' ? data.scores : {}
            for (const [target, byObjective] of Object.entries(rawScores)) {
                const cleanTarget = cleanName(target)
                if (!cleanTarget || !byObjective || typeof byObjective !== 'object')
                    continue
                const inner = new Map()
                for (const [objective, value] of Object.entries(byObjective)) {
                    const cleanObjective = cleanName(objective)
                    const score = cleanScore(value)
                    if (cleanObjective && score !== null && objectiveMap.has(cleanObjective))
                        inner.set(cleanObjective, score)
                }
                if (inner.size && scoreMap.size < MAX_TARGETS)
                    scoreMap.set(cleanTarget, inner)
            }
            const rawTags = data.tags && typeof data.tags === 'object' ? data.tags : {}
            for (const [target, list] of Object.entries(rawTags)) {
                const cleanTarget = cleanName(target)
                if (!cleanTarget || !Array.isArray(list))
                    continue
                const set = new Set()
                for (const tag of list) {
                    const clean = cleanName(tag)
                    if (clean && set.size < MAX_TAGS_PER_TARGET)
                        set.add(clean)
                }
                if (set.size && tagMap.size < MAX_TARGETS)
                    tagMap.set(cleanTarget, set)
            }
        } else if (read.status === 'corrupt' || read.status === 'future') {
            warn(`carga en ${key}: estado ${read.status}; se empieza vacío sin tocar lo guardado`)
        }
    }

    let disposed = false
    let saveTimer = null

    function save() {
        if (!key)
            return false
        saveTimer = null
        const objectives = {}
        for (const record of objectiveMap.values())
            objectives[record.name] = { display: record.display }
        const scores = {}
        for (const [target, inner] of scoreMap) {
            scores[target] = {}
            for (const [objective, value] of inner)
                scores[target][objective] = value
        }
        const tags = {}
        for (const [target, set] of tagMap)
            tags[target] = [...set]
        return writeVersioned(key, 1, { objectives, scores, tags, savedAt: Date.now() })
    }

    function scheduleSave() {
        if (!key || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, SAVE_DEBOUNCE_MS)
    }

    function addObjective(name, display) {
        const clean = cleanName(name)
        if (!clean || objectiveMap.size >= MAX_OBJECTIVES)
            return null
        if (objectiveMap.has(clean))
            return objectiveMap.get(clean)
        const record = {
            name: clean,
            display: typeof display === 'string' && display.trim()
                ? display.trim().slice(0, 64) : clean,
        }
        objectiveMap.set(clean, record)
        scheduleSave()
        return { ...record }
    }

    function removeObjective(name) {
        const clean = cleanName(name)
        if (!clean || !objectiveMap.has(clean))
            return false
        objectiveMap.delete(clean)
        for (const inner of scoreMap.values())
            inner.delete(clean)
        scheduleSave()
        return true
    }

    function get(target, objective) {
        const cleanTarget = cleanName(target)
        const cleanObjective = cleanName(objective)
        if (!cleanTarget || !cleanObjective)
            return null
        const inner = scoreMap.get(cleanTarget)
        if (!inner || !inner.has(cleanObjective))
            return null
        return inner.get(cleanObjective)
    }

    function set(target, objective, value) {
        const cleanTarget = cleanName(target)
        const cleanObjective = cleanName(objective)
        const score = cleanScore(value)
        if (!cleanTarget || !cleanObjective || score === null || !objectiveMap.has(cleanObjective))
            return null
        let inner = scoreMap.get(cleanTarget)
        if (!inner) {
            if (scoreMap.size >= MAX_TARGETS)
                return null
            inner = new Map()
            scoreMap.set(cleanTarget, inner)
        }
        inner.set(cleanObjective, score)
        scheduleSave()
        return score
    }

    function add(target, objective, delta) {
        const cleanTarget = cleanName(target)
        const cleanObjective = cleanName(objective)
        const amount = cleanScore(delta)
        if (!cleanTarget || !cleanObjective || amount === null || !objectiveMap.has(cleanObjective))
            return null
        const current = get(cleanTarget, cleanObjective) ?? 0
        return set(cleanTarget, cleanObjective, current + amount)
    }

    function removeScore(target, objective) {
        const cleanTarget = cleanName(target)
        const cleanObjective = cleanName(objective)
        if (!cleanTarget || !cleanObjective)
            return false
        const inner = scoreMap.get(cleanTarget)
        if (!inner?.delete(cleanObjective))
            return false
        if (!inner.size)
            scoreMap.delete(cleanTarget)
        scheduleSave()
        return true
    }

    function objectives() {
        return [...objectiveMap.values()].map(record => ({ ...record }))
    }

    function hasObjective(name) {
        const clean = cleanName(name)
        return clean ? objectiveMap.has(clean) : false
    }

    function list(target) {
        const out = []
        if (target !== undefined) {
            const cleanTarget = cleanName(target)
            if (!cleanTarget)
                return out
            const inner = scoreMap.get(cleanTarget)
            if (!inner)
                return out
            for (const [objective, value] of inner)
                out.push({ target: cleanTarget, objective, value })
            return out
        }
        for (const [name, inner] of scoreMap)
            for (const [objective, value] of inner)
                out.push({ target: name, objective, value })
        out.sort((a, b) => a.target.localeCompare(b.target) || a.objective.localeCompare(b.objective))
        return out
    }

    function addTag(target, tag) {
        const cleanTarget = cleanName(target)
        const cleanTag = cleanName(tag)
        if (!cleanTarget || !cleanTag)
            return false
        let set = tagMap.get(cleanTarget)
        if (!set) {
            if (tagMap.size >= MAX_TARGETS)
                return false
            set = new Set()
            tagMap.set(cleanTarget, set)
        }
        if (set.has(cleanTag))
            return true
        if (set.size >= MAX_TAGS_PER_TARGET)
            return false
        set.add(cleanTag)
        scheduleSave()
        return true
    }

    function removeTag(target, tag) {
        const cleanTarget = cleanName(target)
        const cleanTag = cleanName(tag)
        if (!cleanTarget || !cleanTag)
            return false
        const set = tagMap.get(cleanTarget)
        if (!set?.delete(cleanTag))
            return false
        if (!set.size)
            tagMap.delete(cleanTarget)
        scheduleSave()
        return true
    }

    function listTags(target) {
        const cleanTarget = cleanName(target)
        if (!cleanTarget)
            return []
        return [...(tagMap.get(cleanTarget) ?? [])].sort()
    }

    function hasTag(target, tag) {
        const cleanTarget = cleanName(target)
        const cleanTag = cleanName(tag)
        if (!cleanTarget || !cleanTag)
            return false
        return tagMap.get(cleanTarget)?.has(cleanTag) ?? false
    }

    function tags(target) {
        if (target !== undefined)
            return listTags(target)
        const out = {}
        for (const [name, set] of tagMap)
            out[name] = [...set].sort()
        return out
    }

    const onFlush = () => save()
    try {
        globalThis.addEventListener?.('pagehide', onFlush)
        globalThis.document?.addEventListener?.('visibilitychange', () => {
            if (globalThis.document.hidden)
                save()
        })
    } catch {}

    const facade = {
        key,
        worldId,
        get, set, add,
        removeScore,
        addObjective,
        removeObjective,
        objectives,
        hasObjective,
        list,
        tags,
        addTag,
        removeTag,
        listTags,
        hasTag,
        save,
        dispose() {
            if (disposed)
                return
            disposed = true
            if (saveTimer != null) {
                clearTimeout(saveTimer)
                saveTimer = null
            }
            save()
            try { globalThis.removeEventListener?.('pagehide', onFlush) } catch {}
        },
    }
    return facade
}

/**
 * Instala/publica el marcador en `__game.shell.scoreboard` si el shell ya
 * existe (lo cablea el orquestador en game-shell; idempotente).
 */
export function installScoreboard(options = {}) {
    try {
        const shell = globalThis.__game?.shell
        if (shell?.scoreboard && typeof shell.scoreboard === 'object')
            return shell.scoreboard
    } catch {}
    const facade = createScoreboard(options)
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.scoreboard)
            shell.scoreboard = facade
    } catch {}
    return facade
}

export default installScoreboard
