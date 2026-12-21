"use strict"

/**
 * Animales y criaturas vanilla (Etapa III, owner `core`).
 *
 * Cableado del orquestador (en shell/game-shell.js, ANTES de
 * installEntities para que las instancias persistidas encuentren su tipo):
 *
 *   import { registerVanillaAnimals } from '../game/vanilla-animals.js'
 *   registerVanillaAnimals(api)   // api = mods/api.js (o __mods.api)
 *
 * Registra 5 comportamientos (wander/graze/flee/follow/idle) y 6 especies
 * con frames/drops/natural/hostile/interact de registerEntity. Las especies
 * NO comparten una sola IA con distinta textura: cada una usa un
 * comportamiento base distinto y `behaviorParams` propios (velocidad de
 * huida, cabeceo al pastar, salto de escalón, rangos...).
 *
 * Interact (vía ctx {player, heldId} del seam de game.js):
 * - Alimentar (mano con comida de la especie): consume 1, entra en
 *   loveMode (data.loveUntil, 20 s) y baja cooldowns; dos adultos en amor
 *   a <6 teselas crían un bebé (escala 0.6) con cooldown global por especie.
 *   Mano vacía o comida ajena: false (no alimenta ni procrea).
 * - Vaca + cubo (no se consume): item `leche` si cabe, cooldown 60 s.
 * - Oveja: el daño da lana solo la primera vez hasta que se la alimenta
 *   (data.hasWool); matar a una oveja con lana también la da (onDeath).
 * - Gallina: pone `huevo` periódicamente (data.nextEggAt) si el jugador
 *   está a <24 teselas y cabe en su bolsa.
 */
import { BLOCKS, ITEMS, ENTITY_GRAPHICS, dry } from '../graphics/game_assets.js'
import { idOf } from './blocks.js'
import { materialForId } from './entities.js'
import { registerBehavior as coreRegisterBehavior, registerEntity as coreRegisterEntity, setCurrentMod } from '../mods/api.js'

const nowSec = () => Date.now() / 1000
const LOVE_SECONDS = 20
const BREED_COOLDOWN_SEC = 60

export const VANILLA_ANIMAL_IDS = ['gallina', 'cerdo', 'vaca', 'oveja', 'papaseta', 'acechador']
export const VANILLA_BEHAVIOR_IDS = ['wander', 'graze', 'flee', 'follow', 'idle']

// V6-C: la IA guarda su modo en `behaviorState.mode`; el host llama a
// framesFor(inst) CADA frame, así que la pose puede seguir a la actividad
// real sin tocar game/entities.js (dueño del motor).
const ACTIVITY_FRAMES = Object.freeze({ graze: 2, flee: 2, jump: 1 })
function installActivityGraphics() {
    for (const id of VANILLA_ANIMAL_IDS)
        for (const [name, count] of Object.entries(ACTIVITY_FRAMES))
            ENTITY_GRAPHICS[`${id}-${name}`] = Array.from(
                { length: count }, (_, i) => dry(`${id}-${name}-${i}`))
}
installActivityGraphics()

export function framesForAnimal(id) {
    return inst => {
        const mode = inst?.behaviorState?.mode
        if (mode === 'graze' || mode === 'flee') {
            const n = ACTIVITY_FRAMES[mode]
            const list = Array.from({ length: n }, (_, i) => `${id}-${mode}-${i}`)
            return { idle: list, walk: list }
        }
        if (!inst?.on_ground && Math.abs(Number(inst?.velocity?.y) || 0) > 0.5)
            return { idle: [`${id}-jump-0`], walk: [`${id}-jump-0`] }
        return null
    }
}

// Cooldown global de cría por especie, por capas: (1) meta persistida en el
// host (speciesBredAt, readyAt por especie — vale tras recargar para
// CUALQUIER pareja, condición 2b), (2) data de cada instancia
// (breedReadyAt + lastBredAt serializados; tryBreedPair exige cooldown
// cumplido en AMBOS socios), (3) Map de sesión como caché extra.
const lastBredAt = new Map()

function heldIdOf(ctx) {
    // heldId explícito en ctx (null = mano vacía declarada por el seam);
    // solo sin la propiedad se lee la mano del jugador.
    if ('heldId' in ctx)
        return typeof ctx.heldId === 'string' && ctx.heldId ? ctx.heldId : null
    return idOf(ctx.player?.hand?.type) ?? null
}

function consumeHeld(ctx, n = 1) {
    const player = ctx.player
    const hand = player?.hand
    if (!player || !hand)
        return false
    const inv = player.inventory
    if (typeof inv?.consume === 'function') {
        try { return inv.consume(hand, n) === true } catch { return false }
    }
    if (!(hand.amount >= n))
        return false
    hand.amount -= n
    if (hand.amount <= 0) {
        hand.type = BLOCKS.air
        hand.amount = 0
    }
    try { inv?.bump?.() } catch {}
    return true
}

function giveToPlayer(player, itemId, amount = 1) {
    const inv = player?.inventory
    if (!inv || typeof inv.add_item !== 'function' || !itemId)
        return false
    const type = BLOCKS[itemId] ?? ITEMS[itemId] ?? materialForId(itemId)
    try {
        if (typeof inv.canFit === 'function' && !inv.canFit(type, amount))
            return false
        return inv.add_item(type, amount) > 0
    } catch { return false }
}

function centerOf(e) {
    return { x: e.x + (e.w ?? 1) / 2, y: e.y + (e.h ?? 1) / 2 }
}

const breedReady = data => {
    const now = nowSec()
    if (data?.breedReadyAt > now)
        return false
    if (data?.lastBredAt > 0 && data.lastBredAt + BREED_COOLDOWN_SEC > now)
        return false
    return true
}

function tryBreedPair(ctx) {
    const e = ctx.entity
    const data = e.data
    if (data.baby || !(data.loveUntil > nowSec()))
        return false
    if (!breedReady(data))
        return false
    const host = ctx.host
    if (!host || typeof host.list !== 'function' || typeof host.spawn !== 'function')
        return false
    const def = ctx.def
    if (!def)
        return false
    const speciesCooldownUntil = lastBredAt.get(e.typeId) ?? 0
    // Marca de especie persistida en el host (sobrevive a la recarga y vale
    // para cualquier pareja de la especie, no solo para los padres).
    let hostCooldownUntil = 0
    try {
        hostCooldownUntil = typeof host.speciesBredAt === 'function'
            ? Number(host.speciesBredAt(e.typeId)) || 0 : 0
    } catch {}
    if (nowSec() < Math.max(speciesCooldownUntil, hostCooldownUntil))
        return false
    const me = centerOf(e)
    const partner = host.list().find(other =>
        other !== e && other.typeId === e.typeId && !other.data?.baby &&
        other.data?.loveUntil > nowSec() && breedReady(other.data) &&
        Math.hypot(centerOf(other).x - me.x, centerOf(other).y - me.y) < 6)
    if (!partner)
        return false
    const baby = host.spawn(e.typeId, e.x + (e.w ?? 1) / 2 + 0.4, e.y, {
        w: Math.max(0.1, def.width * 0.6),
        h: Math.max(0.1, def.height * 0.6),
        health: def.health,
        data: { baby: true, bornAt: nowSec(), loveUntil: 0, breedReadyAt: 0, lastBredAt: 0 },
    })
    if (!baby)
        return false
    const now = nowSec()
    const readyAt = now + BREED_COOLDOWN_SEC
    data.loveUntil = 0
    partner.data.loveUntil = 0
    data.breedReadyAt = readyAt
    partner.data.breedReadyAt = readyAt
    data.lastBredAt = now
    partner.data.lastBredAt = now
    lastBredAt.set(e.typeId, readyAt)
    try { host.setSpeciesBredAt?.(e.typeId, readyAt) } catch {}
    return true
}

function makeInteract({ feeds = [], milkCow = false, onFed = null } = {}) {
    return ctx => {
        const player = ctx.player
        if (!player)
            return false
        const held = heldIdOf(ctx)
        if (!held || held === 'air')
            return false
        const data = ctx.entity.data
        if (milkCow && held === 'cubo') {
            if (data.milkReadyAt > nowSec())
                return false
            if (!giveToPlayer(player, 'leche', 1))
                return false
            data.milkReadyAt = nowSec() + 60
            return true
        }
        if (!feeds.includes(held) || data.baby)
            return false
        if (!consumeHeld(ctx, 1))
            return false
        const now = nowSec()
        data.loveUntil = now + LOVE_SECONDS
        // Alimentar NO baja el cooldown de cría (condición 2 del crítico):
        // breedReadyAt/lastBredAt persistidos mandan también tras recargar.
        if (typeof onFed === 'function')
            onFed(ctx)
        tryBreedPair(ctx)
        return true
    }
}

function ensureSpeciesData(ctx) {
    const data = ctx.entity.data
    if (data.dir !== 1 && data.dir !== -1)
        data.dir = ctx.ia.random() < 0.5 ? -1 : 1
    data.loveUntil ??= 0
    data.breedReadyAt ??= 0
    // Saves previos sin lastBredAt: se deriva del breedReadyAt persistido.
    data.lastBredAt ??= data.breedReadyAt > 0
        ? Math.max(0, data.breedReadyAt - BREED_COOLDOWN_SEC) : 0
}

// Paso compartido de locomoción. opts se fusiona sobre behaviorParams de la
// especie: {fleeRange, grazeChance, idleSeconds, jumpOnWall, jumpVel,
// wanderRange, followRange}. Escribe vx (y vy al saltar escalones).
function stepLocomotion(ctx, modeBase, opts = {}) {
    const e = ctx.entity
    const ia = ctx.ia
    const st = ctx.state
    const p = { ...ctx.behaviorParams, ...opts }
    const baseSpeed = Math.max(0, Number(ctx.def?.speed) || 1)
    const jumpVel = Number.isFinite(Number(p.jumpVel)) ? Number(p.jumpVel) : 8.5
    ensureSpeciesData(ctx)
    st.mode ??= modeBase === 'graze' && ia.random() < (p.grazeChance ?? 0.5) ? 'graze' : 'idle'
    st.dir ??= e.data.dir || 1
    st.timer ??= 0
    st.startX ??= e.x

    const pp = ia.playerPos()
    const distP = pp ? Math.hypot(pp.x - (e.x + e.w / 2), pp.y - (e.y + e.h / 2)) : Infinity

    // Huida: jugador cerca (con su propio rango por especie).
    const fleeRange = Number(p.fleeRange) || 0
    if (fleeRange > 0 && pp && distP < fleeRange && e.age >= (st.fleeUntil ?? 0)) {
        st.mode = 'flee'
        st.dir = pp.x >= e.x + e.w / 2 ? -1 : 1
        st.fleeUntil = e.age + (Number(p.fleeCooldown) || 2)
    }

    // Persecución (hostil): línea directa, sin pathfinding.
    if (modeBase === 'follow') {
        const range = Number(p.followRange) || Number(ctx.def?.hostile?.range) || 8
        if (pp && distP < range && Math.abs(pp.y - (e.y + e.h / 2)) < 4) {
            st.mode = 'follow'
            st.dir = pp.x >= e.x + e.w / 2 ? 1 : -1
        } else if (st.mode === 'follow') {
            st.mode = 'idle'
            st.timer = 0
        }
    }

    const tryStep = dir => {
        if (e.on_ground && ia.wallAhead(dir)) {
            if (p.jumpOnWall) {
                e.vy = jumpVel
                return true
            }
            return false
        }
        return true
    }
    const edgeBlocked = dir =>
        p.avoidEdges !== false && e.on_ground && ia.dropAhead(1, dir)

    st.timer -= (ctx.dt ?? 0.25)
    if (st.mode === 'graze') {
        e.vx = 0
        if (st.timer <= 0) {
            st.mode = 'idle'
            st.timer = Number(p.idleSeconds) || 1.5
        }
        return
    }
    if (st.mode === 'idle') {
        e.vx = 0
        if (st.timer <= 0) {
            if (modeBase === 'idle') {
                st.timer = Number(p.idleSeconds) || 2
                return
            }
            if ((modeBase === 'graze' || p.grazeChance > 0) &&
                ia.random() < (p.grazeChance ?? 0)) {
                st.mode = 'graze'
                st.timer = 2 + ia.random() * 3
                return
            }
            st.dir = ia.random() < 0.5 ? -1 : 1
            st.mode = 'walk'
            st.timer = Number(p.walkSeconds) || 4
            st.startX = e.x
        }
        return
    }
    // walk | flee | follow
    const speedMul = st.mode === 'flee' ? (Number(p.fleeSpeedMul) || 1.6) : 1
    if (edgeBlocked(st.dir) && st.mode !== 'follow') {
        if (st.mode === 'flee') {
            e.vx = 0
        } else {
            st.dir = -st.dir
            st.mode = 'idle'
            st.timer = 0.6
            e.vx = 0
        }
        e.data.dir = st.dir
        return
    }
    if (e.hitWall || (e.on_ground && ia.wallAhead(st.dir) && !p.jumpOnWall)) {
        if (st.mode !== 'flee' && st.mode !== 'follow') {
            st.dir = -st.dir
            st.mode = 'idle'
            st.timer = 0.6
            e.vx = 0
            e.data.dir = st.dir
            return
        }
    }
    if (!tryStep(st.dir) && st.mode !== 'flee' && st.mode !== 'follow') {
        st.dir = -st.dir
        e.vx = 0
        e.data.dir = st.dir
        return
    }
    e.vx = st.dir * baseSpeed * speedMul
    e.data.dir = st.dir
    if (st.mode === 'walk' && st.timer <= 0) {
        st.mode = 'idle'
        st.timer = Number(p.idleSeconds) || 1.5
        e.vx = 0
    }
    const wanderRange = Number(p.wanderRange) || 0
    if (st.mode === 'walk' && wanderRange > 0 && Math.abs(e.x - (st.startX ?? e.x)) > wanderRange) {
        st.mode = 'idle'
        st.timer = Number(p.idleSeconds) || 1.5
        e.vx = 0
    }
    if (st.mode === 'flee' && distP >= fleeRange * 1.6) {
        st.mode = 'idle'
        st.timer = 0.5
        e.vx = 0
    }
}

function speciesOnSpawn(extra = {}) {
    return ctx => {
        ensureSpeciesData(ctx)
        const now = nowSec()
        if (typeof extra.nextEggSeconds === 'number')
            ctx.data.nextEggAt ??= now + extra.nextEggSeconds + ctx.ia.random() * 20
        if (extra.milk)
            ctx.data.milkReadyAt ??= now + 10
        if (extra.wool)
            ctx.data.hasWool ??= true
        if (ctx.data.baby)
            ctx.data.hasWool = false
    }
}

function speciesOnUpdate(extra = {}) {
    return ctx => {
        // Barato por frame: solo comparaciones de marcas de tiempo.
        if (extra.egg) {
            // `?nofauna=1` (arnés): una gallina restaurada del mundo seguía
            // poniendo huevos en la bolsa entre dos medidas de persistencia
            // (Q-V5-001 reaparecía como +2 huevos tras recargar). Solo se
            // pausa la puesta; el resto del comportamiento sigue igual.
            let faunaPaused = false
            try {
                faunaPaused = new URLSearchParams(globalThis.location?.search ?? '').has('nofauna')
            } catch {}
            const data = ctx.entity.data
            if (faunaPaused) {
                // sin puesta
            } else if (data.nextEggAt == null)
                data.nextEggAt = nowSec() + 45
            else if (!data.baby && nowSec() >= data.nextEggAt) {
                const ia = ctx.ia
                if (ia.distToPlayer() < 24 && giveToPlayer(ctx.player, 'huevo', 1))
                    data.nextEggAt = nowSec() + 45 + ia.random() * 45
                else
                    data.nextEggAt = nowSec() + 10
            }
        }
        if (ctx.entity.data.loveUntil > nowSec())
            tryBreedPair(ctx)
    }
}

const SPECIES = [
    {
        id: 'gallina', width: 0.6, height: 0.7, health: 4, speed: 1.8,
        frames: { idle: ['gallina-0'], walk: ['gallina-1', 'gallina-0', 'gallina-2'] },
        behavior: 'wander',
        behaviorParams: { fleeRange: 2, fleeCooldown: 2, grazeChance: 0.35, jumpOnWall: true, wanderRange: 6 },
        drops: [{ item: 'huevo', amount: 1, chance: 0.35 }],
        natural: { biomes: ['llano', 'bosque', 'húmedo'], weight: 3, maxNearby: 4, hours: 'day' },
        feeds: ['trigo-4', 'trigo', 'semilla-trigo'],
        extra: { nextEggSeconds: 45, egg: true },
    },
    {
        id: 'cerdo', width: 0.9, height: 0.8, health: 10, speed: 1.2,
        frames: { idle: ['cerdo-0'], walk: ['cerdo-1', 'cerdo-0', 'cerdo-2'] },
        behavior: 'graze',
        behaviorParams: { grazeChance: 0.6, fleeRange: 0, jumpOnWall: false, wanderRange: 5 },
        drops: [{ item: 'empanadillas', amount: 1, chance: 0.6 }],
        natural: { biomes: ['llano', 'bosque'], weight: 2, maxNearby: 3, hours: 'day' },
        feeds: ['papa', 'zanahoria'],
        extra: {},
    },
    {
        id: 'vaca', width: 1.1, height: 1.0, health: 12, speed: 0.9,
        frames: { idle: ['vaca-0'], walk: ['vaca-1', 'vaca-0', 'vaca-2'] },
        behavior: 'graze',
        behaviorParams: { grazeChance: 0.65, fleeRange: 0, jumpOnWall: false, wanderRange: 4, idleSeconds: 2.5 },
        drops: [{ item: 'empanadillas', amount: 1, chance: 0.7 }],
        natural: { biomes: ['llano', 'húmedo'], weight: 2, maxNearby: 3, hours: 'day' },
        feeds: ['trigo-4', 'trigo'],
        extra: { milk: true },
        milkCow: true,
    },
    {
        id: 'oveja', width: 0.9, height: 0.9, health: 8, speed: 1.1,
        frames: { idle: ['oveja-0'], walk: ['oveja-1', 'oveja-0', 'oveja-2'] },
        behavior: 'graze',
        behaviorParams: { grazeChance: 0.55, fleeRange: 1.5, fleeCooldown: 2.5, jumpOnWall: false, wanderRange: 5 },
        drops: [{ item: 'empanadillas', amount: 1, chance: 0.5 }],
        natural: { biomes: ['llano', 'seco', 'bosque'], weight: 2, maxNearby: 4, hours: 'day' },
        feeds: ['trigo-4', 'trigo'],
        extra: { wool: true },
        onFed: ctx => { ctx.entity.data.hasWool = true },
        onDamage(ctx) {
            const data = ctx.entity.data
            if (data.baby || !data.hasWool)
                return
            data.hasWool = false
            if (giveToPlayer(ctx.player, 'lana', 1)) {
                // lana entregada
            } else {
                data.hasWool = true
            }
        },
        onDeath(ctx) {
            const data = ctx.entity.data
            if (!data.baby && data.hasWool) {
                data.hasWool = false
                giveToPlayer(ctx.player, 'lana', 1)
            }
        },
    },
    {
        id: 'papaseta', width: 0.7, height: 0.9, health: 6, speed: 1.4,
        frames: { idle: ['papaseta-0'], walk: ['papaseta-1', 'papaseta-0'] },
        behavior: 'wander',
        behaviorParams: { fleeRange: 1.4, fleeCooldown: 1.5, grazeChance: 0.2, jumpOnWall: true, jumpVel: 9, wanderRange: 5 },
        drops: [{ item: 'papa', amount: 1, chance: 0.9 }, { item: 'papa', amount: 1, chance: 0.4 }],
        natural: { biomes: ['llano', 'seco', 'patatero'], weight: 1.5, maxNearby: 3, hours: 'day' },
        feeds: ['papa', 'trigo-4'],
        extra: {},
    },
    {
        id: 'acechador', width: 0.9, height: 1.3, health: 14, speed: 2.4,
        frames: { idle: ['acechador-0'], walk: ['acechador-1', 'acechador-0'], hurt: ['acechador-0'] },
        behavior: 'follow',
        behaviorParams: { followRange: 9, jumpOnWall: true, avoidEdges: false },
        drops: [{ item: 'carbon', amount: 1, chance: 0.75 }],
        natural: { weight: 0.6, maxNearby: 2, hours: 'night' },
        hostile: { damage: 2, range: 9, cooldownMs: 1000 },
        feeds: [],
        extra: {},
        neverBreed: true,
    },
]

export function registerVanillaAnimals(apiArg = null) {
    const registerEntity = typeof apiArg?.registerEntity === 'function'
        ? apiArg.registerEntity : coreRegisterEntity
    const registerBehavior = typeof apiArg?.registerBehavior === 'function'
        ? apiArg.registerBehavior : coreRegisterBehavior
    setCurrentMod('core')

    const behaviors = []
    const behaviorDefs = {
        wander: (ctx, dt) => stepLocomotion({ ...ctx, dt }, 'wander'),
        graze: (ctx, dt) => stepLocomotion({ ...ctx, dt }, 'graze'),
        flee: (ctx, dt) => stepLocomotion({ ...ctx, dt }, 'flee', { fleeRange: 2 }),
        follow: (ctx, dt) => stepLocomotion({ ...ctx, dt }, 'follow'),
        idle: (ctx, dt) => stepLocomotion({ ...ctx, dt }, 'idle'),
    }
    for (const id of VANILLA_BEHAVIOR_IDS) {
        if (registerBehavior(id, behaviorDefs[id]))
            behaviors.push(id)
    }

    const entities = []
    for (const spec of SPECIES) {
        const entry = registerEntity({
            id: spec.id,
            texture: spec.frames.idle[0],
            frames: spec.frames,
            width: spec.width, height: spec.height,
            health: spec.health, speed: spec.speed,
            gravity: 22, collide: true, persistent: true,
            behavior: spec.behavior,
            behaviorParams: spec.behaviorParams,
            drops: spec.drops,
            natural: spec.natural,
            hostile: spec.hostile,
            onSpawn: speciesOnSpawn(spec.extra),
            onUpdate: speciesOnUpdate(spec.extra),
            onDamage: spec.onDamage,
            onDeath: spec.onDeath,
            interact: spec.neverBreed ? undefined
                : makeInteract({ feeds: spec.feeds, milkCow: spec.milkCow === true, onFed: spec.onFed }),
        })
        if (entry) {
            // registerEntity sanea las funciones: se injerta en la entrada
            // viva, igual que hace game/npcs.js con framesForNpc.
            entry.framesFor = framesForAnimal(spec.id)
            entities.push(spec.id)
        }
    }
    setCurrentMod('core')
    return { behaviors, entities }
}

export default registerVanillaAnimals
