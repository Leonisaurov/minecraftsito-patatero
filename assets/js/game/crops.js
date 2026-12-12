"use strict"

/**
 * Registro de cultivos (Etapa III-B, dueño core).
 *
 * Contrato COORDINATION §Etapa III: `registerCrop({id, seedItem, stages,
 * growSeconds, drops})` consumido como `getRegistries().crops`. En esta base
 * `mods/api.js` (frente A) aún NO expone `registerCrop`, y api.js está fuera
 * del alcance de B: este módulo es el registro core con la MISMA firma, para
 * que A delegue en él sin cambiar a los consumidores (`shell/farms.js` lee
 * siempre `getCrop(id)` en vivo, nunca cachea defs). Cuando A añada
 * `api.registerCrop`, basta que delegue aquí (o que este registro se
 * espeje en `getRegistries().crops` desde api.js): los mods registrarán
 * cultivos y `clearMod` los retirará por `modOwners`.
 *
 * Tiempos vanilla (segundos por transición, en SECO; con la labrada húmeda
 * el reloj agrícola corre ×2): trigo [60,70,80] = 210 s seco / 105 s húmedo
 * (~2 min con agua); papa [50,60] = 110/55; zanahoria [45,55] = 100/50. Son
 * ciclos que se sienten en una partida real (plantar, explorar/minar
 * mientras crece, volver a cosechar) sin obligar a esperar junto al campo.
 *
 * Semilla y arranque: cada cultivo acepta su `seedItem` y, de forma pragmática
 * para este juego (donde `trigo-4` es a la vez grano de horno y fruto), la
 * propia cosecha como alternativa (`seedAlternatives`): plantar un `trigo-4`
 * o una `papa` cruda consume esa unidad. Cosechar la etapa final da el fruto
 * siempre y la semilla separada con probabilidad (tabla `drops`), que es el
 * medio de replantación a largo plazo.
 */
import { getRegistries } from "../mods/api.js"
import { idOf } from "./blocks.js"

const ID_PATTERN = /^[a-z0-9-]+$/

const state = {
    crops: Object.create(null),
    cropOwners: Object.create(null),
}

/** Espejo en el registro central cuando A lo expone (futuro); no-op si no. */
function mirrorToApiRegistry(def) {
    try {
        const registries = getRegistries()
        registries.crops ??= Object.create(null)
        registries.crops[def.id] = def
    } catch {}
}

function sanitizeDrops(raw, context) {
    if (!Array.isArray(raw))
        return []
    const out = []
    for (const drop of raw) {
        const item = typeof drop?.item === 'string' ? drop.item : null
        const amount = Math.floor(Number(drop?.amount) || 0)
        const chance = Number(drop?.chance ?? 1)
        if (!item || !ID_PATTERN.test(item) || amount <= 0)
            continue
        out.push({
            item, amount: Math.min(64, amount),
            chance: Number.isFinite(chance) ? Math.min(1, Math.max(0, chance)) : 1,
        })
    }
    if (!out.length)
        console.warn(`[crops] ${context}: drops vacíos o inválidos; se conserva []`)
    return out
}

export function registerCrop(def = {}, options = {}) {
    const context = 'registerCrop'
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
        console.warn(`[crops] ${context}: definición no válida`)
        return null
    }
    const id = def.id
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
        console.warn(`[crops] ${context}: id no válido ${JSON.stringify(id)}`)
        return null
    }
    const existing = state.crops[id]
    if (existing && options.replace !== true) {
        console.warn(`[crops] ${context}: ${id} ya existe (usa {replace:true})`)
        return existing
    }
    const seedItem = def.seedItem
    if (typeof seedItem !== 'string' || !ID_PATTERN.test(seedItem)) {
        console.warn(`[crops] ${context} ${id}: seedItem no válido`)
        return null
    }
    const stages = Array.isArray(def.stages) ? def.stages.filter(s => typeof s === 'string' && s) : []
    if (!stages.length) {
        console.warn(`[crops] ${context} ${id}: stages vacío`)
        return null
    }
    // growSeconds: un tiempo por TRANSICIÓN (stages.length - 1). Si viene un
    // tiempo por etapa (misma longitud que stages), se descarta el último.
    let grow = Array.isArray(def.growSeconds) ? def.growSeconds.map(Number) : []
    if (grow.length === stages.length)
        grow = grow.slice(0, stages.length - 1)
    while (grow.length < stages.length - 1)
        grow.push(30)
    grow = grow.slice(0, Math.max(0, stages.length - 1))
        .map(v => Number.isFinite(v) && v > 0 ? v : 30)
    const seedAlternatives = Array.isArray(def.seedAlternatives)
        ? def.seedAlternatives.filter(s => typeof s === 'string' && ID_PATTERN.test(s))
        : []
    const entry = {
        id,
        seedItem,
        seedAlternatives,
        stages: [...stages],
        growSeconds: grow,
        drops: sanitizeDrops(def.drops, `${context} ${id}`),
        mod: typeof options.owner === 'string' && options.owner ? options.owner : 'core',
    }
    state.crops[id] = entry
    state.cropOwners[id] = entry.mod
    mirrorToApiRegistry(entry)
    return entry
}

/** Retira un cultivo (rollback al desactivar su mod). Devuelve si existía. */
export function unregisterCrop(id) {
    if (typeof id !== 'string' || !state.crops[id])
        return false
    delete state.crops[id]
    delete state.cropOwners[id]
    try {
        const registries = getRegistries()
        if (registries.crops?.[id])
            delete registries.crops[id]
    } catch {}
    return true
}

/** Cultivos core + de mods (registro central de api.js; el core manda). */
function allCrops() {
    let fromApi = {}
    try { fromApi = getRegistries()?.crops ?? {} } catch {}
    return { ...fromApi, ...state.crops }
}

export function getCrop(id) {
    return (typeof id === 'string' && (state.crops[id] ?? allCrops()[id])) || null
}

/**
 * Retira un cultivo del registro (rollback de mod desactivado; también lo
 * usa el arnés para el assert de congelación). Los registros de granja de
 * ese cultivo quedan como datos en shell/farms.js, sin crecer.
 */
export function unregisterCrop(id) {
    if (typeof id !== 'string' || !state.crops[id])
        return false
    delete state.crops[id]
    delete state.cropOwners[id]
    try {
        const registries = getRegistries()
        if (registries.crops)
            delete registries.crops[id]
    } catch {}
    return true
}

export function listCrops() {
    return Object.values(allCrops())
}

/** Def del cultivo cuyo bloque-etapa es `blockId`, o null (salvaje no incluido). */
export function cropForStage(blockId) {
    const id = typeof blockId === 'string' ? blockId : idOf(blockId)
    if (!id)
        return null
    for (const def of listCrops()) {
        const idx = def.stages.indexOf(id)
        if (idx >= 0)
            return { crop: def, stageIndex: idx, final: idx === def.stages.length - 1 }
    }
    return null
}

/** Def del cultivo plantable con `itemId` en mano (semilla o alternativa). */
export function cropForSeed(itemId) {
    const id = typeof itemId === 'string' ? itemId : idOf(itemId)
    if (!id)
        return null
    for (const def of listCrops()) {
        if (def.seedItem === id || def.seedAlternatives.includes(id))
            return def
    }
    return null
}

/** Índice de etapa para unos segundos agrícolas ACUMULADOS (ya con ×2 si húmedo). */
export function stageIndexAt(def, effectiveSeconds) {
    if (!def || !Array.isArray(def.stages) || !def.stages.length)
        return 0
    let elapsed = Math.max(0, Number(effectiveSeconds) || 0)
    let idx = 0
    for (let i = 0; i < def.growSeconds.length; i++) {
        if (elapsed < def.growSeconds[i])
            break
        elapsed -= def.growSeconds[i]
        idx = i + 1
    }
    return Math.min(idx, def.stages.length - 1)
}

export const isSoilId = id => id === 'labrada' || id === 'labrada-humeda'
export const isWetSoilId = id => id === 'labrada-humeda'

const idAt = (map, x, y) => {
    const block = typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })
    return idOf(block)
}

/** ¿Hay `agua` en alguna de las 4 direcciones de la celda (x, y)? */
export function adjacentToWater(map, x, y) {
    if (!map)
        return false
    return idAt(map, x + 1, y) === 'agua' || idAt(map, x - 1, y) === 'agua' ||
        idAt(map, x, y + 1) === 'agua' || idAt(map, x, y - 1) === 'agua'
}

/** La labrada (x, y) debe ser húmeda si tiene agua adyacente en 4-dir. */
export const soilBlockIdFor = (map, x, y) =>
    adjacentToWater(map, x, y) ? 'labrada-humeda' : 'labrada'

// --- Cultivos vanilla ---
registerCrop({
    id: 'trigo',
    seedItem: 'semilla-trigo',
    seedAlternatives: ['trigo-4'],
    stages: ['trigo', 'trigo-2', 'trigo-3', 'trigo-4'],
    growSeconds: [60, 70, 80],
    drops: [
        { item: 'trigo-4', amount: 1, chance: 1 },
        { item: 'semilla-trigo', amount: 1, chance: 0.5 },
    ],
})

registerCrop({
    id: 'papa',
    seedItem: 'semilla-papa',
    seedAlternatives: ['papa'],
    stages: ['papa-1', 'papa-2', 'papa-3'],
    growSeconds: [50, 60],
    drops: [
        { item: 'papa', amount: 1, chance: 1 },
        { item: 'semilla-papa', amount: 1, chance: 0.5 },
    ],
})

registerCrop({
    id: 'zanahoria',
    // La zanahoria cosechada es a la vez semilla y comida (simplificado):
    // plantar consume 1 zanahoria y la cosecha devuelve 1 (no hay semilla
    // separada) — la economía se sostiene sin ítem extra.
    seedItem: 'zanahoria',
    seedAlternatives: [],
    stages: ['zanahoria-1', 'zanahoria-2', 'zanahoria-3'],
    growSeconds: [45, 55],
    drops: [
        { item: 'zanahoria', amount: 1, chance: 1 },
    ],
})

export default { registerCrop, unregisterCrop, getCrop, listCrops, cropForStage, cropForSeed, stageIndexAt }
