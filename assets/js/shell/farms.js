"use strict"

/**
 * Host de cultivos (Etapa III-B): reloj agrícola persistido y materialización
 * de etapas por presupuesto, sin tick por bloque.
 *
 * Estado por MUNDO en `mcp.world.farms.<worldId>` (v1 vía shell/storage.js):
 * `{clock, savedAt, farms:{'x,y':{crop, plantedAt, stageClaimed, watered}}}`
 * donde la clave es la coordenada de la PLANTA y el suelo es `(x, y-1)`
 * (`labrada`/`labrada-humeda`). `clock` son segundos agrícolas: avanza solo
 * con el juego corriendo (hook de frame, acumulado y aplicado 1 vez/s), y al
 * recargar se acredita el tiempo real transcurrido hasta un tope de 8 h
 * usando el `savedAt` (Date.now) del blob.
 *
 * La etapa de cada cultivo se calcula desde `plantedAt` (con ×2 si la labrada
 * estaba húmeda —el host re-basa `plantedAt` al cambiar la humedad para no
 * regalar ni quitar crecimiento ya acumulado—) y se MATERIALIZA como bloque
 * solo: (a) al consultar el cultivo (plantar/cosechar/materialize explícito),
 * o (b) en el tick de 1 Hz para cultivos en pantalla o con etapa ya lista
 * según el reloj, con presupuesto de 32 materializaciones/s. Sin monkey-
 * patching de `map.get`: el terreno no se entera; el host escribe el bloque
 * de etapa con `set_map(..., 'player')` para que persista en `edits`.
 *
 * Purga: si al materializar el suelo dejó de ser labrada (o la planta ya no
 * es una etapa del cultivo), el registro se purga SIN entregar ítems (la
 * planta puesta no se devuelve: documentado). Si el cultivo fue registrado
 * por un mod desactivado, el registro se CONSERVA como dato (no crece, no
 * transmuta, nunca crash) hasta que el mod vuelva; cosecharlo a mano lo
 * rompe como bloque normal y purga el registro. La congelación es real:
 * CADA avance del reloj (tick de frame, advanceClock y crédito offline al
 * cargar) re-basa `plantedAt` de los cultivos sin def, así el tiempo que
 * pasan off no madura el cultivo al reactivarse (corrección crítico).
 *
 * Mundo `debug`: efímero (sin persistencia). Cableado: lo instala el
 * orquestador en game-shell al integrar; hasta entonces la instalación
 * manual (patrón de los arneses) publica la facade en `__game.shell.farms`.
 */
import { addHook, removeHook } from "../mods/api.js"
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { BufferAdapter, metaKeyOf, normalizeStack } from "../game/containers.js"
import {
    getCrop, cropForStage, cropForSeed, stageIndexAt, isSoilId, isWetSoilId,
    adjacentToWater, soilBlockIdFor,
} from "../game/crops.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const OFFLINE_CAP_SECONDS = 8 * 3600
const TICK_SECONDS = 1
const MATERIALIZE_BUDGET = 32
const VIEW_RADIUS_X = 24
const VIEW_RADIUS_Y = 16

const keyOf = (x, y) => `${Math.floor(x)},${Math.floor(y)}`

const blockAt = (map, x, y) => {
    if (!map)
        return null
    return typeof map.getXY === 'function' ? map.getXY(x, y) : map.get?.({ x, y })
}
const idAt = (map, x, y) => idOf(blockAt(map, x, y))

const resolveType = id => BLOCKS[id] ?? ITEMS[id] ?? blockForId(id)

export function installFarms({ map, player, camera, world = null, worldId = null } = {}) {
    if (!map || !player)
        return {
            dispose() {}, clock: 0, farms: new Map(),
            plantAt: () => false, plantInto: () => false, tillAt: () => false,
            harvestAt: () => false, harvestInto: () => false,
            materialize: () => null, save: () => false,
        }

    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.farms.${worldId}` : null

    /** @type {Map<string, {crop:string, plantedAt:number, stageClaimed:number, watered:boolean}>} */
    const farms = new Map()
    let clock = 0
    let disposed = false

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' && !Array.isArray(data)
                    ? data : { clock: 0, farms: {} },
            },
            validate: value => value && typeof value === 'object' && !Array.isArray(value)
                ? null : new Error('estado de granjas inválido'),
        })
        // Versión futura: tratar como vacío (writeVersioned protege al escribir).
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        if (saved && typeof saved === 'object') {
            clock = Math.max(0, Number(saved.clock) || 0)
            // Offline: acreditar el tiempo real transcurrido con tope de 8 h.
            const savedAt = Number(saved.savedAt)
            if (Number.isFinite(savedAt) && savedAt > 0) {
                const away = Math.min(OFFLINE_CAP_SECONDS,
                    Math.max(0, (Date.now() - savedAt) / 1000))
                clock += away
            }
            const raw = saved.farms && typeof saved.farms === 'object' ? saved.farms : {}
            for (const [coord, rec] of Object.entries(raw)) {
                const [x, y] = String(coord).split(',').map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y) ||
                    !rec || typeof rec !== 'object' || typeof rec.crop !== 'string' || !rec.crop)
                    continue
                farms.set(keyOf(x, y), {
                    crop: rec.crop,
                    plantedAt: Number.isFinite(Number(rec.plantedAt)) ? Number(rec.plantedAt) : clock,
                    stageClaimed: Math.max(0, Math.floor(Number(rec.stageClaimed) || 0)),
                    watered: rec.watered === true,
                })
            }
            // El crédito offline no cuenta para cultivos sin def al cargar:
            // se re-basa su plantedAt en la misma cantidad (congelación).
            if (Number.isFinite(savedAt) && savedAt > 0) {
                const away = Math.min(OFFLINE_CAP_SECONDS,
                    Math.max(0, (Date.now() - savedAt) / 1000))
                for (const rec of farms.values())
                    if (!getCrop(rec.crop))
                        rec.plantedAt += away
            }
        }
    }

    let saveTimer = null
    const save = () => {
        if (!persist || disposed)
            return false
        saveTimer = null
        const snapshot = {}
        for (const [coord, rec] of farms)
            snapshot[coord] = { ...rec }
        return writeVersioned(key, 1, { clock, savedAt: Date.now(), farms: snapshot })
    }
    const scheduleSave = () => {
        if (!persist || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    const effectiveElapsed = rec =>
        Math.max(0, clock - rec.plantedAt) * (rec.watered ? 2 : 1)

    /**
     * Congela el crecimiento de los cultivos sin def (mod off): cuando el
     * reloj avanza `delta`, su plantedAt avanza lo mismo y su elapsed
     * efectivo no cambia. Se aplica en CADA avance (tick, advanceClock y
     * crédito offline), nunca solo al materializar.
     */
    const freezeUnknown = delta => {
        const d = Math.max(0, Number(delta) || 0)
        if (!(d > 0))
            return
        for (const rec of farms.values())
            if (!getCrop(rec.crop))
                rec.plantedAt += d
    }

    /** Re-basa plantedAt para conservar el crecimiento efectivo al cambiar ×2. */
    const rebaseWet = (rec, wet) => {
        if (rec.watered === wet)
            return
        const effective = effectiveElapsed(rec)
        rec.plantedAt = clock - effective / (wet ? 2 : 1)
        rec.watered = wet
    }

    /**
     * Materializa (y valida) un cultivo: devuelve {stage, def, unknown} o
     * null si no hay registro (o se purgó). Con def ausente (mod off) el
     * registro se conserva sin crecer.
     */
    const materialize = (x, y) => {
        const px = Math.floor(x), py = Math.floor(y)
        const coord = keyOf(px, py)
        const rec = farms.get(coord)
        if (!rec)
            return null
        const def = getCrop(rec.crop)
        if (!def)
            return { stage: rec.stageClaimed, def: null, unknown: true, rec }
        const soilId = idAt(map, px, py - 1)
        if (!isSoilId(soilId)) {
            farms.delete(coord)
            scheduleSave()
            return null
        }
        const plantId = idAt(map, px, py)
        const inDef = cropForStage(plantId)
        if (!inDef || inDef.crop.id !== def.id) {
            farms.delete(coord)
            scheduleSave()
            return null
        }
        // Humedad al día: convierte la labrada vecina al agua y re-basa.
        const wetNow = isWetSoilId(soilId) || adjacentToWater(map, px, py - 1)
        if (wetNow !== isWetSoilId(soilId)) {
            map.set_map({ x: px, y: py - 1 }, resolveType(soilBlockIdFor(map, px, py - 1)), 'player')
        }
        rebaseWet(rec, wetNow)
        const stage = stageIndexAt(def, effectiveElapsed(rec))
        if (stage !== rec.stageClaimed || plantId !== def.stages[stage]) {
            map.set_map({ x: px, y: py }, resolveType(def.stages[stage]), 'player')
            rec.stageClaimed = stage
            scheduleSave()
        }
        return { stage, def, unknown: false, rec }
    }

    /** ¿Debe revisarse este cultivo en el tick? En pantalla o etapa lista. */
    const isCandidate = (x, y, rec) => {
        const px = player.position?.x ?? 0
        const py = player.position?.y ?? 0
        if (Math.abs(x - px) <= VIEW_RADIUS_X && Math.abs(y - py) <= VIEW_RADIUS_Y)
            return true
        const def = getCrop(rec.crop)
        if (!def)
            return false
        const stage = stageIndexAt(def, effectiveElapsed(rec))
        return stage > rec.stageClaimed
    }

    const tick = () => {
        let budget = MATERIALIZE_BUDGET
        for (const [coord, rec] of farms) {
            if (budget <= 0)
                break
            const [x, y] = coord.split(',').map(Number)
            if (!isCandidate(x, y, rec))
                continue
            materialize(x, y)
            budget--
        }
    }

    let accumulated = 0
    const hook = ctx => {
        if (ctx.phase !== 'after' || disposed)
            return
        const dt = Math.max(0, Number(ctx.dt) || 0)
        if (dt <= 0)
            return
        accumulated += dt
        if (accumulated >= TICK_SECONDS) {
            clock += accumulated
            freezeUnknown(accumulated)
            accumulated = 0
            tick()
            scheduleSave()
        }
    }
    addHook('frame', hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    try {
        document.addEventListener('visibilitychange', onVisibility)
        globalThis.addEventListener?.('pagehide', onPageHide)
    } catch {}

    /** Labrar: el llamador (player.do) ya comprobó azada en mano y suelo. */
    const tillAt = (x, y) => {
        const tx = Math.floor(x), ty = Math.floor(y)
        const targetId = idAt(map, tx, ty)
        if (targetId !== 'pasto' && targetId !== 'tierra' && targetId !== 'grass')
            return false
        const soil = resolveType(soilBlockIdFor(map, tx, ty))
        if (!soil)
            return false
        map.set_map({ x: tx, y: ty }, soil, 'player')
        // Coste de durabilidad 1 (defensivo: player.consumeUse puede no existir).
        try { player.consumeUse?.(player.hand) } catch {}
        try {
            globalThis.__mods?.api?.notify?.('crop:till', {
                x: tx, y: ty, wet: soilBlockIdFor(map, tx, ty) === 'labrada-humeda',
                player, map,
            })
        } catch {}
        // Las labradas ya plantadas vecinas pueden hidratarse/desHidratarse.
        scheduleSave()
        return true
    }

    /**
     * Núcleo de plantación compartido (Etapa IV-B): mismas comprobaciones y
     * registro que el histórico `plantAt`; `takeSeed()` aporta (y consume)
     * la semilla SOLO tras pasar todas las comprobaciones previas.
     */
    const plantCore = (tx, ty, def, takeSeed) => {
        const soilId = idAt(map, tx, ty)
        if (!isSoilId(soilId) || !def || typeof takeSeed !== 'function')
            return false
        if (idAt(map, tx, ty + 1) !== 'air')
            return false
        const stageType = resolveType(def.stages[0])
        if (!stageType)
            return false
        if (!takeSeed())
            return false
        map.set_map({ x: tx, y: ty + 1 }, stageType, 'player')
        farms.set(keyOf(tx, ty + 1), {
            crop: def.id,
            plantedAt: clock,
            stageClaimed: 0,
            watered: isWetSoilId(soilId),
        })
        scheduleSave()
        try {
            globalThis.__mods?.api?.notify?.('crop:plant', {
                x: tx, y: ty + 1, crop: def.id, player, map,
            })
        } catch {}
        return true
    }

    /**
     * Plantar sobre la labrada (tx,ty): el llamador comprobó semilla en mano.
     * Consume 1 semilla y crea el registro con la etapa 0 sobre el suelo.
     */
    const plantAt = (x, y, cropDef = null) => {
        const hand = player.hand
        if (!cropDef || !hand || !(hand.amount > 0))
            return false
        return plantCore(Math.floor(x), Math.floor(y), cropDef, () =>
            typeof player.inventory?.consume === 'function'
                ? player.inventory.consume(hand, 1) : false)
    }

    /**
     * Etapa IV-B: plantar consumiendo 1 semilla de un adaptador de destino
     * (p. ej. el buffer de una segadora), con las mismas reglas que plantAt.
     * Nunca inventa semillas: si el adaptador no tiene seedItem ni
     * alternativas del cultivo, devuelve false sin tocar el mapa.
     * `cropDef`: def, id de cultivo, o null (se deriva de la primera
     * semilla que el adaptador pueda plantar).
     */
    const plantInto = (source, x, y, cropDef = null) => {
        if (!source || typeof source.slots !== 'function' ||
            typeof source.extract !== 'function' || typeof source.totalOf !== 'function')
            return false
        let def = null
        if (typeof cropDef === 'string')
            def = getCrop(cropDef)
        else if (cropDef && typeof cropDef === 'object')
            def = getCrop(cropDef.id) ?? cropDef
        if (!def) {
            for (const raw of source.slots()) {
                const norm = normalizeStack(raw)
                const found = norm ? cropForSeed(norm.id) : null
                if (found) { def = found; break }
            }
        }
        if (!def)
            return false
        const seedIds = [def.seedItem, ...(def.seedAlternatives ?? [])]
        return plantCore(Math.floor(x), Math.floor(y), def, () => {
            for (const seedId of seedIds) {
                if (!(source.totalOf(seedId) > 0))
                    continue
                const slot = source.slots().map(s => normalizeStack(s))
                    .find(s => s && s.id === seedId)
                if (!slot)
                    continue
                const taken = source.extract(
                    { id: slot.id, durability: slot.durability, meta: slot.meta }, 1)
                if (taken && taken.amount >= 1)
                    return true
            }
            return false
        })
    }

    /**
     * Núcleo de cosecha compartido (Etapa IV-B): mismas comprobaciones,
     * rolls (misma probabilidad por drop) y purga que el histórico
     * `harvestAt`; `deliver(rolls)` debe entregar TODO o devolver false
     * sin dejar nada a medias, y solo entonces se tala la planta.
     */
    const harvestCore = (x, y, deliver) => {
        const px = Math.floor(x), py = Math.floor(y)
        const coord = keyOf(px, py)
        const rec = farms.get(coord)
        if (!rec)
            return false
        const view = materialize(px, py)
        if (!view || view.unknown || !view.def)
            return false
        if (view.stage !== view.def.stages.length - 1)
            return false
        const rolls = []
        for (const drop of view.def.drops) {
            if (Math.random() > drop.chance)
                continue
            const type = resolveType(drop.item)
            if (!type || idOf(type) === 'air')
                continue
            rolls.push({ type, amount: drop.amount, item: drop.item })
        }
        if (!rolls.length)
            return false
        if (!deliver(rolls))
            return false
        map.set_map({ x: px, y: py }, BLOCKS.air, 'player')
        farms.delete(coord)
        scheduleSave()
        try {
            globalThis.__mods?.api?.notify?.('crop:harvest', {
                x: px, y: py, crop: view.def.id,
                drops: rolls.map(r => ({ item: r.item, amount: r.amount })),
                player, map,
            })
        } catch {}
        return true
    }

    /**
     * Cosechar la PLANTA (x,y) (etapa final madurada): entrega los drops de la
     * tabla si todo cabe (pre-chequeo, nunca a medias), deja la labrada y
     * purga el registro. Devuelve true solo si cosechó.
     */
    const harvestAt = (x, y) => harvestCore(x, y, rolls => {
        const inv = player.inventory
        for (const roll of rolls) {
            if (typeof inv?.canFit === 'function' && !inv.canFit(roll.type, roll.amount))
                return false
        }
        for (const roll of rolls)
            inv?.add_item?.(roll.type, roll.amount)
        return true
    })

    /**
     * Etapa IV-B: cosechar entregando los drops a un adaptador (p. ej. el
     * buffer de una segadora) con las mismas reglas de rolls/pre-chequeo.
     * Pre-chequeo agregado sobre una copia de las ranuras del destino; si
     * la inserción real quedara corta, se extrae de vuelta lo insertado y
     * la planta queda intacta. Nunca pierde ni duplica.
     */
    const harvestInto = (dst, x, y) => {
        if (!dst || typeof dst.slots !== 'function' || typeof dst.insert !== 'function' ||
            typeof dst.extract !== 'function')
            return false
        return harvestCore(x, y, rolls => {
            const grouped = new Map()
            for (const roll of rolls) {
                const norm = normalizeStack({ id: idOf(roll.type), amount: roll.amount })
                if (!norm)
                    continue
                const key = JSON.stringify([norm.id, metaKeyOf(norm.meta)])
                const prev = grouped.get(key) ?? { ...norm, amount: 0 }
                prev.amount += norm.amount
                grouped.set(key, prev)
            }
            if (!grouped.size)
                return false
            const sim = new BufferAdapter({ slotCount: Math.max(1, dst.slots().length) })
            sim.deserialize(dst.slots())
            for (const group of grouped.values())
                if (sim.insert(group) < group.amount)
                    return false
            const inserted = []
            for (const group of grouped.values()) {
                const moved = dst.insert(group)
                if (moved > 0)
                    inserted.push({ ...group, amount: moved })
                if (moved < group.amount) {
                    for (const done of inserted.reverse()) {
                        try { dst.extract({ id: done.id, durability: done.durability, meta: done.meta }, done.amount) } catch {}
                    }
                    return false
                }
            }
            return true
        })
    }

    /** El bloque (x,y) se rompió: purga el cultivo afectado, si lo hay. */
    const onBlockBroken = (x, y, blockId) => {
        let changed = farms.delete(keyOf(x, y))
        if (isSoilId(blockId))
            changed = farms.delete(keyOf(x, y + 1)) || changed
        if (changed)
            scheduleSave()
        return changed
    }

    /** Avance explícito del reloj agrícola (tests/arneses y futuro /time). */
    const advanceClock = seconds => {
        const delta = Math.max(0, Number(seconds) || 0)
        clock += delta
        freezeUnknown(delta)
        // Materializa todo lo que el presupuesto de un tick no cubriría solo
        // si el llamador lo pide en bloque (uso explícito, no por frame).
        let budget = MATERIALIZE_BUDGET * 32
        for (const coord of [...farms.keys()]) {
            if (budget-- <= 0)
                break
            const [x, y] = coord.split(',').map(Number)
            materialize(x, y)
        }
        scheduleSave()
        return clock
    }

    const facade = {
        farms,
        get clock() { return clock },
        advanceClock,
        advance: advanceClock,
        tillAt,
        plantAt,
        plantInto,
        harvestAt,
        harvestInto,
        materialize,
        onBlockBroken,
        has: (x, y) => farms.has(keyOf(x, y)),
        get: (x, y) => farms.get(keyOf(x, y)) ?? null,
        state: () => ({ clock, farms: Object.fromEntries(farms) }),
        save,
        dispose() {
            if (disposed)
                return
            disposed = true
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            removeHook('frame', hook)
            try {
                document.removeEventListener('visibilitychange', onVisibility)
                globalThis.removeEventListener?.('pagehide', onPageHide)
            } catch {}
            try {
                const shell = globalThis.__game?.shell
                if (shell && shell.farms === facade)
                    delete shell.farms
            } catch {}
        },
    }

    // Publicación en la facade del shell si ya existe (patrón workbench):
    // el orquestador lo cableará en game-shell al integrar; la instalación
    // manual de un arnés queda visible igual para player.do defensivo.
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.farms)
            shell.farms = facade
    } catch {}

    return facade
}

export default installFarms
