"use strict"

/**
 * Habitantes vanilla (Etapa V-A, contratos §§1-2 y 8): especie core
 * `patatero`, nombres propios locales y helpers de inventario por pilas.
 *
 * Cableado del orquestador (en shell/game-shell.js, ANTES de
 * installEntities, igual que registerVanillaAnimals):
 *
 *   import { registerInhabitants } from '../game/npcs.js'
 *   registerInhabitants(api)   // api = mods/api.js (o __mods.api)
 *
 * El comportamiento `habitante` se registra SOLO como id-función puente:
 * la lógica (rutinas, navegación, profesiones) vive en shell/npcs.js y se
 * inyecta con `setNpcBrain(fn)` — un único runtime (EntityHost), sin crear
 * un segundo host de entidades al spawnear habitantes. Sin cerebro
 * inyectado, el puente deja vx=0 (nunca inercia zombie).
 *
 * Frames: `patatero-<profesion>-0/1/2` (arte de C aún no integrado; el
 * nombre es seguro y materialForId devuelve stub tolerado → rectángulo).
 */
import {
    registerBehavior as coreRegisterBehavior,
    registerEntity as coreRegisterEntity,
    registerInhabitantType as coreRegisterInhabitantType,
    setCurrentMod,
} from '../mods/api.js'
import { stackLimitFor } from './blocks.js'
import { ENTITY_GRAPHICS, dry } from '../graphics/game_assets.js'

export const PATATERO_TYPE = 'patatero'
export const NPC_BEHAVIOR_ID = 'habitante'
export const DEFAULT_PROFESSION = 'vecino'
export const NPC_WIDTH = 0.8
export const NPC_HEIGHT = 1.7

// Conjuntos de nombres propios locales (3-4, deterministas por semilla).
export const NPC_NAME_SETS = [
    ['Papa', 'Tato', 'Patera', 'Semillín', 'Bruto', 'Tusta', 'Molla', 'Papo'],
    ['Xana', 'Rulo', 'Tita', 'Kiko', 'Luma', 'Fito', 'Nora', 'Berto'],
    ['Gala', 'Tito', 'Sira', 'Milo', 'Pinta', 'Rosa', 'Tano', 'Ula'],
    ['Alba', 'Paco', 'Tutú', 'Selva', 'Rina', 'Tute', 'Onda', 'Pire'],
]

/** Hash entero estable de una semilla (string o número). */
export function hashSeed(seed) {
    const s = String(seed ?? '')
    let h = 2166136261
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    return (h >>> 0) || 1
}

/** Nombre propio determinista para (semilla, conjunto). */
export function nameFor(seed, setIndex = null) {
    const h = hashSeed(seed)
    const set = setIndex == null
        ? NPC_NAME_SETS[h % NPC_NAME_SETS.length]
        : NPC_NAME_SETS[Math.abs(Math.floor(Number(setIndex)) || 0) % NPC_NAME_SETS.length]
    return set[(h >>> 8) % set.length]
}

// ---------------------------------------------------------------- inventario
// Pilas {id, amount, durability?} (contrato §2). Puros sobre el array dado:
// mutan `stacks` y devuelven el resultado; el dueño (economía B) decide.

function saneStack(stack) {
    if (!stack || typeof stack !== 'object')
        return null
    const id = typeof stack.id === 'string' ? stack.id : null
    const amount = Math.floor(Number(stack.amount))
    if (!id || !Number.isFinite(amount) || amount < 1)
        return null
    const out = { id, amount }
    if (stack.durability != null && Number.isFinite(Number(stack.durability)))
        out.durability = Number(stack.durability)
    return out
}

export function countInStacks(stacks, id) {
    if (!Array.isArray(stacks) || typeof id !== 'string')
        return 0
    let n = 0
    for (const s of stacks) {
        if (s?.id === id)
            n += Math.max(0, Math.floor(Number(s.amount)) || 0)
    }
    return n
}

/**
 * Añade n a pilas existentes del mismo id (y durabilidad) y crea pilas
 * nuevas hasta el tope por pila de `stackLimitFor`. Devuelve lo añadido.
 */
export function addToStacks(stacks, id, n) {
    if (!Array.isArray(stacks) || typeof id !== 'string' || !id)
        return 0
    let need = Math.floor(Number(n))
    if (!Number.isFinite(need) || need <= 0)
        return 0
    const limit = Math.max(1, Math.floor(Number(stackLimitFor(id))) || 64)
    let added = 0
    for (const s of stacks) {
        if (need <= 0)
            break
        if (!s || s.id !== id || s.durability != null)
            continue
        const room = limit - (Math.floor(Number(s.amount)) || 0)
        if (room <= 0)
            continue
        const put = Math.min(room, need)
        s.amount = (Math.floor(Number(s.amount)) || 0) + put
        added += put
        need -= put
    }
    while (need > 0) {
        const put = Math.min(limit, need)
        stacks.push({ id, amount: put })
        added += put
        need -= put
    }
    return added
}

/**
 * Retira n del id: si no hay suficiente NO toca nada (false). Si hay,
 * consume de las primeras pilas, borra las vacías y devuelve true.
 */
export function takeFromStacks(stacks, id, n) {
    if (!Array.isArray(stacks) || typeof id !== 'string')
        return false
    let need = Math.floor(Number(n))
    if (!Number.isFinite(need) || need < 0)
        return false
    if (need === 0)
        return true
    if (countInStacks(stacks, id) < need)
        return false
    for (let i = stacks.length - 1; i >= 0 && need > 0; i--) {
        const s = stacks[i]
        if (!s || s.id !== id)
            continue
        const have = Math.floor(Number(s.amount)) || 0
        const take = Math.min(have, need)
        s.amount = have - take
        need -= take
        if (s.amount <= 0)
            stacks.splice(i, 1)
    }
    return need === 0
}

// ------------------------------------------------------------------- data.npc

const clamp01 = v => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
}

const sanePoint = p => (p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    ? { x: Math.floor(Number(p.x)), y: Math.floor(Number(p.y)) } : null

/** data.npc completo (contrato §2) desde opts saneados. */
export function makeNpcData(opts = {}) {
    const species = typeof opts.species === 'string' && opts.species ? opts.species : PATATERO_TYPE
    const profession = typeof opts.profession === 'string' && opts.profession
        ? opts.profession : DEFAULT_PROFESSION
    const uid = Number.isInteger(Number(opts.uid)) ? Number(opts.uid) : null
    const name = typeof opts.name === 'string' && opts.name
        ? opts.name : nameFor(opts.seed ?? `${species}:${profession}:${uid ?? ''}`)
    const inventory = []
    for (const raw of Array.isArray(opts.inventory) ? opts.inventory : []) {
        const s = saneStack(raw)
        if (s)
            inventory.push(s)
    }
    const needs = (opts.needs && typeof opts.needs === 'object') ? opts.needs : {}
    return {
        species,
        profession,
        name,
        variant: Number.isInteger(Number(opts.variant)) ? Math.abs(Number(opts.variant)) : 0,
        home: sanePoint(opts.home),
        workplace: (opts.workplace && typeof opts.workplace === 'object')
            ? {
                kind: typeof opts.workplace.kind === 'string' ? opts.workplace.kind : profession,
                ...sanePoint(opts.workplace),
            } : null,
        settlementId: typeof opts.settlementId === 'string' && opts.settlementId ? opts.settlementId : null,
        needs: {
            hunger: clamp01(needs.hunger),
            sleep: clamp01(needs.sleep),
            safety: clamp01(needs.safety ?? 1),
        },
        inventory,
        tradeStock: (opts.tradeStock && typeof opts.tradeStock === 'object' && !Array.isArray(opts.tradeStock))
            ? { ...opts.tradeStock } : {},
        quest: opts.quest && typeof opts.quest === 'object' ? { ...opts.quest } : null,
        relations: {
            player: clamp01(opts.relations?.player),
            ...(opts.relations && typeof opts.relations === 'object' ? opts.relations : {}),
        },
        knownUids: Array.isArray(opts.knownUids)
            ? opts.knownUids.filter(u => Number.isInteger(Number(u))).map(Number) : [],
        routineSeed: Number.isInteger(Number(opts.routineSeed))
            ? Number(opts.routineSeed) : hashSeed(opts.seed ?? name),
    }
}

/** Garantiza data.npc en una instancia (saves viejos / spawns de mod). */
export function ensureNpcData(inst, opts = {}) {
    if (!inst || typeof inst !== 'object')
        return null
    inst.data ??= {}
    if (!inst.data.npc || typeof inst.data.npc !== 'object' || Array.isArray(inst.data.npc)) {
        inst.data.npc = makeNpcData({ uid: inst.uid, ...opts })
    }
    const npc = inst.data.npc
    npc.inventory ??= []
    if (!Array.isArray(npc.inventory))
        npc.inventory = []
    npc.needs ??= { hunger: 0, sleep: 0, safety: 1 }
    npc.tradeStock ??= {}
    npc.relations ??= { player: 0 }
    npc.knownUids ??= []
    return npc
}

export const isNpcInstance = inst => Boolean(inst?.data?.npc) ||
    String(inst?.data?.npc?.species ?? inst?.typeId) === PATATERO_TYPE

/**
 * V6-C: el arte de trabajo se deriva del sprite de la profesión; se registra
 * en ENTITY_GRAPHICS con la misma convención `clave-N` que materialForId.
 * El cerebro guarda la fase en behaviorState (`profPhase === 'work'`).
 */
const NPC_PROFESSIONS = ['vecino', 'agricultor', 'minero', 'herrero',
    'comerciante', 'transportista']
const NPC_VARIANTS = ['', '-v1', '-v2']
for (const prof of NPC_PROFESSIONS)
    for (const variant of NPC_VARIANTS) {
        const stem = `patatero-${prof}${variant}`
        ENTITY_GRAPHICS[`${stem}-work`] = [dry(`${stem}-work-0`), dry(`${stem}-work-1`)]
    }

/** Frames por profesión (contrato §8): textura segura aunque C no exista. */
export function framesForNpc(inst) {
    const profRaw = inst?.data?.npc?.profession
    const prof = (typeof profRaw === 'string' && /^[a-z0-9-]+$/.test(profRaw))
        ? profRaw : DEFAULT_PROFESSION
    const rawVariant = Number(inst?.data?.npc?.variant)
    const variant = rawVariant === 1 ? '-v1' : rawVariant === 2 ? '-v2' : ''
    const stem = `patatero-${prof}${variant}`
    const state = inst?.behaviorState
    // El agricultor en fase de trabajo mueve la azada: dos frames de gesto,
    // no el ciclo de marcha disfrazado de "trabajo".
    if (state?.profPhase === 'work' || state?.activity === 'trabajar')
        return { idle: [`${stem}-work-0`], walk: [`${stem}-work-0`, `${stem}-work-1`] }
    // Dormir/comer también tienen pose propia reutilizando el frame de reposo.
    return {
        idle: [`${stem}-0`],
        walk: [`${stem}-1`, `${stem}-0`, `${stem}-2`],
    }
}

// ------------------------------------------------------------ cerebro (shell)

let npcBrain = null
let brainWarned = false

/** Inyecta el cerebro de shell/npcs.js. Devuelve el cerebro anterior. */
export function setNpcBrain(fn) {
    const prev = npcBrain
    npcBrain = typeof fn === 'function' ? fn : null
    return prev
}

export function getNpcBrain() {
    return npcBrain
}

function habitanteBehavior(ctx, dt) {
    if (!npcBrain) {
        ctx.entity.vx = 0
        return
    }
    try {
        npcBrain(ctx, dt)
    } catch (error) {
        if (!brainWarned) {
            brainWarned = true
            console.warn('[npcs] cerebro:', error?.message ?? error)
        }
        ctx.entity.vx = 0
    }
}

/** Interact de la especie core: punto de extensión al diálogo de C. */
function patateroInteract(ctx) {
    const inst = ctx.entity
    ensureNpcData(inst)
    try {
        const facade = globalThis.__game?.shell?.npcs
        if (typeof facade?.onDialogRequest === 'function')
            return facade.onDialogRequest(inst, ctx) ?? true
        if (typeof facade?.onInteract === 'function')
            return facade.onInteract(inst, ctx) ?? true
    } catch (error) {
        if (!brainWarned) {
            brainWarned = true
            console.warn('[npcs] interact:', error?.message ?? error)
        }
    }
    // Sin C aún: se consume en silencio (no colocar bloques sobre el NPC).
    return true
}

export function registerInhabitants(apiArg = null) {
    const registerEntity = typeof apiArg?.registerEntity === 'function'
        ? apiArg.registerEntity : coreRegisterEntity
    const registerBehavior = typeof apiArg?.registerBehavior === 'function'
        ? apiArg.registerBehavior : coreRegisterBehavior
    const registerInhabitantType = typeof apiArg?.registerInhabitantType === 'function'
        ? apiArg.registerInhabitantType : coreRegisterInhabitantType
    setCurrentMod('core')

    const behaviors = []
    if (registerBehavior(NPC_BEHAVIOR_ID, habitanteBehavior))
        behaviors.push(NPC_BEHAVIOR_ID)

    const entities = []
    const entry = registerEntity({
        id: PATATERO_TYPE,
        texture: `patatero-${DEFAULT_PROFESSION}-0`,
        frames: framesForNpc(null),
        framesFor: framesForNpc,
        width: NPC_WIDTH, height: NPC_HEIGHT,
        health: 20, speed: 2.2,
        gravity: 22, collide: true, persistent: true,
        behavior: NPC_BEHAVIOR_ID,
        behaviorParams: { wanderRange: 6, socialRange: 8 },
        onSpawn(ctx) {
            ensureNpcData(ctx.entity)
        },
        interact: patateroInteract,
    })
    // registerEntity saneado no copia framesFor: se injerta en la entrada
    // viva del registro (el host lo lee vía typeOf en cada frame).
    if (entry) {
        entry.framesFor = framesForNpc
        entities.push(PATATERO_TYPE)
    }

    const inhabitantTypes = []
    if (registerInhabitantType({
        id: PATATERO_TYPE, entityType: PATATERO_TYPE,
        name: 'Patatero',
        professions: [DEFAULT_PROFESSION, 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista'],
        names: NPC_NAME_SETS.flat(),
    }))
        inhabitantTypes.push(PATATERO_TYPE)

    setCurrentMod('core')
    return { behaviors, entities, inhabitantTypes }
}

export default registerInhabitants
