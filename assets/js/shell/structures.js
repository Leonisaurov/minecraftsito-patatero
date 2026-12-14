"use strict"

/**
 * Host de estructuras del mundo (Etapa V-C, contrato §6):
 * `installStructures({map,player,world,worldId,...})` ->
 * `__game.shell.structures` = {buildAt, placementAt, list, dispose,
 * candidateFor, scanNow, regionOf}.
 *
 * Regiones de 48×48; hash determinista `alea(seed|structId|rx,ry|vN)`
 * (STRUCTURES_VERSION constante: cambiarla re-decide las regiones, nunca
 * el terreno). Evaluación perezosa: un escaneo 1×/s acotado materializa
 * como máximo UNA estructura por escaneo alrededor del jugador.
 *
 * Garantías:
 *  - Colocación registrada y PERSISTIDA (`mcp.world.structures.<id>`)
 *    ANTES de construir; si el build falla, la colocación queda (no se
 *    reconstruye encima de medio construir).
 *  - Omisión PERMANENTE (placement con `skipped:true`) si hay ediciones
 *    con origen 'player' dentro del bbox expandido al materializar.
 *    Las ediciones se siguen encadenando `map.onSet` (patrón mechanisms)
 *    y se siembran al instalar desde `map.cords` contra el baseline de
 *    `generatedEntries()`, excluyendo lo ya cubierto por colocaciones.
 *  - Tras construir se fuerza `__edits.save()`: los bloques 'mod' no
 *    disparan el flush de edits y sin esto la estructura se perdería al
 *    recargar. Dos colocaciones nunca se solapan (guarda por bbox).
 *  - Botín de cofre UNA sola vez: la tirada va sembrada por colocación y
 *    las claves `x,y` llenadas se guardan en la colocación; recargar la
 *    región/página nunca re-tira (el cofre persiste vía shell/chest).
 *  - `buildAt` es para demos/orquestador: sin chequeo de región,
 *    frecuencia, bioma ni veto de jugador, pero SÍ registro (en mundos
 *    `demo-*`/`debug` queda en el sku efímero en memoria).
 *
 * Facades de A/B perezosas y defensivas: `npcs.spawnInhabitant` (A) y
 * `settlements.create/addHome/addWorkplace/assign*` (B). Sin ellas se
 * guardan stubs serializables en la propia colocación (`spawned[]`,
 * `settlementId` sintético) y el orquestador re-verifica integrado.
 */
import alea from "../game/alea.js"
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf, isSolidBlock } from "../game/blocks.js"
import { getRegistries } from "../mods/api.js"
import { Cord } from "../ui/measures/cord.js"
import { ChestAdapter } from "../game/containers.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"
import { registerVanillaStructures } from "../game/structures.js"

export const STRUCTURES_VERSION = 1
export const REGION_SIZE = 48
const SCAN_MS = 1000
const FOOTPRINT_W = {
    // V6-C: la aldea añade plaza de 5 + hueco 3, así que escribe hasta
    // ~x+54. 56 cubre el alcance real y mantiene el veto de ediciones del
    // jugador; las colocaciones ya guardadas conservan su bbox (sin migrar).
    'aldea-llanura': 56, 'aldea-bosque': 56, 'mina-vieja': 11,
    'ruina': 8, 'cabana': 7, 'santuario-patatero': 8, 'colmenar': 6,
}
const HINT_H = 9

export function installStructures({
    map = null, player = null, world = null, worldId = null,
    seed = null, npcs = null, settlements = null, chest = null,
} = {}) {
    const shellNow = () => { try { return globalThis.__game?.shell ?? null } catch { return null } }
    const existing = shellNow()?.structures
    // Integración V: un segundo instalador (sondas que reinstalan con map)
    // NO debe crear un host paralelo con su propio escaneo y la misma
    // clave de persistencia — devolvemos la facade viva (patrón mechanisms).
    if (existing && typeof existing.dispose === 'function') {
        // Reinstalar sin dispose (sondas): drenar lo pendiente por si esta
        // llamada trajo la facade de cofre que faltaba (crítico C r3).
        try { existing.drainLootPending?.() } catch {}
        return existing
    }
    if (!map || !player)
        return { dispose() {}, buildAt: () => null, placementAt: () => null, list: () => [], scanNow: () => null, candidateFor: () => null }

    registerVanillaStructures()
    const worldSeed = String(seed ?? map.seed ?? worldId ?? 'sample-world')
    const persist = typeof worldId === 'string' && worldId !== '' &&
        worldId !== 'debug' && !worldId.startsWith('demo-')
    const key = persist ? `mcp.world.structures.${worldId}` : null

    /** @type {Array<object>} colocaciones (persistidas o efímeras) */
    const placements = []
    const byId = new globalThis.Map()
    let saveTimer = null
    let disposed = false

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        return writeVersioned(key, 1, { placements, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 300)
    }
    const saveNow = () => {
        if (saveTimer != null) {
            clearTimeout(saveTimer)
            saveTimer = null
        }
        return save()
    }

    if (persist && key) {
        registerSchema(key, {
            version: 1,
            migrations: { 0: d => d && typeof d === 'object' ? d : { placements: [] } },
            validate: v => v && typeof v === 'object' ? null : new Error('estructuras inválidas'),
        })
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        for (const p of saved?.placements ?? []) {
            if (p && typeof p === 'object' && p.id && !byId.has(p.id)) {
                placements.push(p)
                byId.set(p.id, p)
            }
        }
    }

    // ---- facades perezosas (A/B en paralelo) -------------------------------
    const npcsFacade = () => {
        try { return npcs ?? shellNow()?.npcs ?? null } catch { return null }
    }
    const settlementsFacade = () => {
        try { return settlements ?? shellNow()?.settlements ?? null } catch { return null }
    }
    const chestFacade = () => {
        try { return chest ?? shellNow()?.chest ?? null } catch { return null }
    }

    // ---- suelo real por columna --------------------------------------------
    const blockIdAt = (x, y) => idOf(map.getXY(x, y))
    const surfaceY = x => {
        for (let y = 64; y >= 1; y--) {
            const b = map.getXY(x, y)
            const id = idOf(b)
            if (id === 'tronco' || id === 'hojas')
                continue // copa/raíz: el suelo está debajo
            if (isSolidBlock(b))
                return y
        }
        return 1
    }
    const graphicFor = id => BLOCKS[id] ?? ITEMS[id] ?? blockForId(id) ?? { id, name: id }

    // ---- ediciones de jugador (veto permanente) ----------------------------
    const playerEdits = new Set()
    const editKey = (x, y) => `${x},${y}`
    const footprintOf = p => ({
        x0: p.bbox?.x0 ?? (p.x - 4), x1: p.bbox?.x1 ?? (p.x + (FOOTPRINT_W[p.structId] ?? 8) + 4),
        y0: p.bbox?.y0 ?? (p.y - 2), y1: p.bbox?.y1 ?? (p.y + HINT_H),
    })
    const insideAnyPlacement = (x, y) => placements.some(p => {
        const f = footprintOf(p)
        return x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1
    })
    // Siembra: cords que difieren del baseline generado y no los cubre una
    // colocación ya registrada (lo que construyó una estructura es 'mod').
    try {
        const baseline = new globalThis.Map()
        const gen = typeof map.generatedEntries === 'function' ? map.generatedEntries() : []
        for (const pair of gen ?? []) {
            const [k, b] = Array.isArray(pair) ? pair : [pair?.[0], pair?.[1]]
            if (typeof k === 'string')
                baseline.set(k, idOf(b))
        }
        for (const [k, b] of Object.entries(map.cords ?? {})) {
            const m = String(k).match(/(-?\d+)\D+(-?\d+)/)
            if (!m)
                continue
            const x = Number(m[1]), y = Number(m[2])
            const base = baseline.get(k) ?? baseline.get(`${x},${y}`) ?? baseline.get(`(${x}, ${y})`)
            if (base !== undefined && base === idOf(b))
                continue
            if (insideAnyPlacement(x, y))
                continue
            playerEdits.add(editKey(x, y))
        }
    } catch {}
    const prevOnSet = map.onSet
    let applyingOwnBuild = false
    const chainedOnSet = (cord, block, origin) => {
        try { prevOnSet?.(cord, block, origin) } catch {}
        try {
            const x = Math.round(Number(cord?.x)), y = Math.round(Number(cord?.y))
            if (!Number.isFinite(x) || !Number.isFinite(y))
                return
            if (origin === 'player' || origin === undefined) {
                playerEdits.add(editKey(x, y))
            } else if (origin === 'mod' && !applyingOwnBuild && !insideAnyPlacement(x, y)) {
                // Crítico C: coherencia con la siembra al instalar (que
                // vetoa todo cord ≠ baseline): un bloque movido por un
                // pistón esta sesión también protege su tesela en vivo,
                // no solo tras recargar. Lo que escribe ESTE host durante
                // su propio build no cuenta (su huella ya está registrada).
                playerEdits.add(editKey(x, y))
            }
        } catch {}
    }
    map.onSet = chainedOnSet
    const hasPlayerEditIn = (x0, x1, y0, y1) => {
        for (const k of playerEdits) {
            const [x, y] = k.split(',').map(Number)
            if (x >= x0 && x <= x1 && y >= y0 && y <= y1)
                return true
        }
        return false
    }

    // ---- candidatos por región ----------------------------------------------
    const regionOf = (x, y) => ({
        rx: Math.floor(Number(x) / REGION_SIZE),
        ry: Math.floor(Number(y) / REGION_SIZE),
    })
    const structureDef = structId => {
        try { return getRegistries()?.structures?.[structId] ?? null } catch { return null }
    }
    /**
     * Candidato determinista de una estructura en una región SIN tocar el
     * terreno ya editado: la frecuencia y el desplazamiento salen solo de
     * `alea(seed|structId|rx,ry|vN)`; el bioma se lee de `map.biomeAt`
     * (función pura de la semilla del mundo). Devuelve {structId,rx,ry,x}
     * o null. La y (superficie) se resuelve al materializar.
     */
    const candidateFor = (structId, rx, ry) => {
        const def = structureDef(structId)
        if (!def)
            return null
        const rng = alea(`${worldSeed}|${structId}|${rx},${ry}|s${STRUCTURES_VERSION}`)
        if (rng() >= (def.frequency ?? 0.1))
            return null
        const w = FOOTPRINT_W[structId] ?? 16
        const slack = Math.max(1, REGION_SIZE - w - 8)
        const x = rx * REGION_SIZE + 4 + Math.floor(rng() * slack)
        if (Array.isArray(def.biomes) && def.biomes.length && typeof map.biomeAt === 'function') {
            let biome = null
            try { biome = map.biomeAt(x) } catch {}
            if (biome && !def.biomes.includes(biome))
                return null
        }
        return { structId, rx, ry, x }
    }
    const registeredStructIds = () => {
        try { return Object.keys(getRegistries()?.structures ?? {}) } catch { return [] }
    }

    // ---- botín (una sola tirada por cofre y colocación) ---------------------
    const lootTableOf = lootTableId => {
        if (Array.isArray(lootTableId))
            return lootTableId
        try { return getRegistries()?.lootTables?.[lootTableId] ?? null } catch { return null }
    }
    const fillChest = (placement, x, y, lootTableId) => {
        const ck = editKey(Math.floor(x), Math.floor(y))
        if (placement.chests?.includes(ck))
            return false
        const table = lootTableOf(lootTableId)
        if (!table)
            return false
        const rolls = Array.isArray(table) ? table : (table.rolls ?? [])
        const cf = chestFacade()
        let adapter = null
        try {
            const chestObj = typeof cf?.at === 'function' ? cf.at(Math.floor(x), Math.floor(y)) : null
            if (chestObj)
                adapter = new ChestAdapter(chestObj, { onChange: () => cf.save?.() })
        } catch {}
        const rng = alea(`${placement.seedStr}|loot|${ck}`)
        if (adapter) {
            for (const roll of rolls) {
                const chance = roll.chance === undefined ? 1 : Number(roll.chance)
                if (rng() < chance)
                    adapter.insert({ id: roll.id, amount: roll.amount ?? 1 })
            }
            try { cf.save?.() } catch {}
            placement.chests = [...(placement.chests ?? []), ck]
            return true
        } else {
            // Sin facade de cofre instalada: la tirada queda registrada en
            // la colocación (determinista) aunque no haya dónde escribirla;
            // al integrar shell/chest, el cofre nace vacío. Se documenta en
            // la colocación para no re-tirar en silencio.
            const rolled = []
            for (const roll of rolls)
                if (rng() < (roll.chance === undefined ? 1 : Number(roll.chance)))
                    rolled.push({ id: roll.id, amount: roll.amount ?? 1 })
            // Crítico C r2: dedup por `at` — reanudar sin facade no apila
            // entradas idénticas (misma semilla ⇒ misma tirada).
            const pending = (placement.lootPending ?? []).filter(e => e?.at !== ck)
            pending.push({ at: ck, table: String(lootTableId), rolled })
            placement.lootPending = pending
            // Crítico C: SIN adaptador NO se marca el cofre como tirado —
            // al reanudar la colocación (crash/zombi) fillChest reintenta
            // con la misma semilla en vez de perder el botín en silencio.
            return true
        }
    }

    /**
     * Crítico C r2: drena el botín que se tiró sin facade de cofre
     * (`lootPending`) en cuanto hay facade: entrega EXACTAMENTE la tirada
     * registrada, marca el cofre y limpia la entrada. Idempotente.
     */
    const drainLootPending = () => {
        const cf = chestFacade()
        if (!cf || typeof cf.at !== 'function')
            return 0
        let drained = 0
        let progress = false
        for (const placement of placements) {
            if (!placement.lootPending?.length)
                continue
            const keep = []
            const seenAts = new Set()
            for (const entry of placement.lootPending) {
                // Crítico C r3: dedup por `at` también al drenar (datos
                // legacy con entradas repetidas) y nada que entregar si el
                // cofre ya quedó marcado en una entrega anterior.
                if (seenAts.has(entry.at))
                    continue
                seenAts.add(entry.at)
                if ((placement.chests ?? []).includes(entry.at)) {
                    progress = true // limpia la entrada obsoleta al guardar
                    continue
                }
                const [x, y] = String(entry.at).split(',').map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y)) {
                    keep.push(entry)
                    continue
                }
                let adapter = null
                try {
                    const chestObj = cf.at(x, y)
                    if (chestObj)
                        adapter = new ChestAdapter(chestObj, { onChange: () => cf.save?.() })
                } catch {}
                if (!adapter) {
                    keep.push(entry)
                    continue
                }
                const remaining = []
                for (const roll of entry.rolled ?? []) {
                    const want = roll.amount ?? 1
                    const got = Math.max(0, adapter.insert({ id: roll.id, amount: want }))
                    if (got > 0)
                        progress = true
                    if (got < want)
                        remaining.push({ id: roll.id, amount: want - got })
                }
                if (remaining.length) {
                    keep.push({ ...entry, rolled: remaining })
                } else {
                    drained++
                    if (!(placement.chests ?? []).includes(entry.at))
                        placement.chests = [...(placement.chests ?? []), entry.at]
                }
            }
            placement.lootPending = keep
        }
        // Crítico C r3: guardar ante CUALQUIER progreso (parcial incluido):
        // si el resto persistido volviera a ser la tirada completa, la
        // recarga re-entregaría lo ya insertado (duplicado).
        if (drained || progress)
            saveNow()
        return drained
    }

    // ---- ctx de construcción (§6) -------------------------------------------
    const makeCtx = placement => {
        const rng = alea(placement.seedStr)
        const homes = []
        const workplaces = []
        let homeCursor = 0
        let workCursor = 0
        let settlementId = placement.settlementId ?? null
        let minX = placement.x, maxX = placement.x, minY = placement.y, maxY = placement.y
        const ctx = {
            x: placement.x,
            y: placement.y,
            structId: placement.structId,
            seedStr: placement.seedStr,
            placement,
            rng,
            rand: rng,
            map,
            set(x, y, id) {
                const xi = Math.round(Number(x)), yi = Math.round(Number(y))
                if (!Number.isFinite(xi) || !Number.isFinite(yi) || !id)
                    return false
                minX = Math.min(minX, xi); maxX = Math.max(maxX, xi)
                minY = Math.min(minY, yi); maxY = Math.max(maxY, yi)
                try {
                    map.set_map(new Cord(xi, yi), graphicFor(String(id)), 'mod')
                    return true
                } catch { return false }
            },
            local(dx, dy, id) {
                return ctx.set(ctx.x + Math.round(Number(dx) || 0),
                    ctx.y + Math.round(Number(dy) || 0), id)
            },
            surfaceY,
            blockAt: (x, y) => blockIdAt(Math.round(Number(x)), Math.round(Number(y))),
            biomeAt: x => { try { return map.biomeAt?.(Math.round(Number(x))) ?? null } catch { return null } },
            heightAt: x => { try { return map.heightAt?.(Math.round(Number(x))) ?? null } catch { return null } },
            chest(x, y, lootTableId) {
                // El bloque cofre lo coloca la plantilla (ctx.set); aquí solo
                // se tira el botín una vez.
                return fillChest(placement, x, y, lootTableId)
            },
            settlement({ name } = {}) {
                if (settlementId)
                    return settlementId
                const sf = settlementsFacade()
                let created = null
                try {
                    if (typeof sf?.create === 'function')
                        created = sf.create({ name: name ?? '', x: placement.x, y: placement.y })
                } catch {}
                settlementId = (created && typeof created === 'object')
                    ? (created.id ?? null)
                    : (typeof created === 'string' ? created : null)
                if (!settlementId)
                    settlementId = `stl-${placement.id}` // stub efímero documentado
                placement.settlementId = settlementId
                if (name)
                    placement.name = name
                return settlementId
            },
            home(x, y, bed = null) {
                const rec = {
                    x: Math.round(Number(x)), y: Math.round(Number(y)),
                    bed: bed ? { x: Math.round(Number(bed.x)), y: Math.round(Number(bed.y)) } : null,
                }
                homes.push(rec)
                try {
                    const sf = settlementsFacade()
                    if (settlementId && !settlementId.startsWith('stl-') && typeof sf?.addHome === 'function')
                        sf.addHome(settlementId, rec)
                } catch {}
                return homes.length - 1
            },
            workplace(kind, x, y) {
                const rec = {
                    kind: String(kind ?? 'trabajo'),
                    x: Math.round(Number(x)), y: Math.round(Number(y)),
                }
                workplaces.push(rec)
                try {
                    const sf = settlementsFacade()
                    if (settlementId && !settlementId.startsWith('stl-') && typeof sf?.addWorkplace === 'function')
                        sf.addWorkplace(settlementId, rec)
                } catch {}
                return workplaces.length - 1
            },
            spawnNpc(opts = {}) {
                const role = opts.role === 'work' ? 'work' : 'home'
                let home = null, wp = null
                if (role === 'work') {
                    const idx = Number.isInteger(opts.index) ? opts.index : workCursor++
                    wp = workplaces[idx] ?? null
                } else {
                    const idx = Number.isInteger(opts.index) ? opts.index : homeCursor++
                    home = homes[idx] ?? null
                    if (!home && opts.x != null)
                        home = { x: Math.round(Number(opts.x)), y: Math.round(Number(opts.y)), bed: null }
                }
                if (role === 'home' && Number.isInteger(opts.workplaceIndex))
                    wp = workplaces[opts.workplaceIndex] ?? null
                const req = {
                    species: opts.species ?? 'patatero',
                    profession: opts.profession ?? 'vecino',
                    name: opts.name ?? null,
                    variant: opts.variant ?? 0,
                    x: Math.round(Number(opts.x) || placement.x),
                    y: Math.round(Number(opts.y) || placement.y),
                    role,
                    home: home ? { x: home.x, y: home.y, bed: home.bed ?? null } : null,
                    workplace: wp ? { kind: wp.kind, x: wp.x, y: wp.y } : null,
                    settlementId: opts.settlementId ?? settlementId,
                }
                let inst = null
                try {
                    const nf = npcsFacade()
                    if (typeof nf?.spawnInhabitant === 'function')
                        inst = nf.spawnInhabitant({
                            species: req.species, profession: req.profession,
                            name: req.name ?? undefined, variant: req.variant,
                            x: req.x, y: req.y,
                            home: req.home ? { x: req.home.x, y: req.home.y } : undefined,
                            workplace: req.workplace ?? undefined,
                            settlementId: req.settlementId ?? undefined,
                        }) ?? null
                } catch {}
                const rec = inst
                    ? { ...req, uid: inst.uid ?? inst.id ?? null, stub: false }
                    : { ...req, uid: null, stub: true }
                placement.spawned = [...(placement.spawned ?? []), rec]
                try {
                    const sf = settlementsFacade()
                    const uid = rec.uid
                    if (uid && settlementId && !settlementId.startsWith('stl-')) {
                        if (req.home && typeof sf?.assignHome === 'function')
                            sf.assignHome(uid, settlementId)
                        if (req.workplace && typeof sf?.assignWorkplace === 'function')
                            sf.assignWorkplace(uid, settlementId)
                    }
                } catch {}
                return inst ?? { ...req, stub: true }
            },
            _extent: () => ({ x0: minX, x1: maxX, y0: minY, y1: maxY }),
            _homes: homes,
            _workplaces: workplaces,
        }
        return ctx
    }

    // ---- materialización ------------------------------------------------------
    const registerPlacement = p => {
        placements.push(p)
        byId.set(p.id, p)
        saveNow() // ANTES de construir (contrato §6)
        return p
    }
    const rectsOverlap = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1
    // Los bloques de origen 'mod' NO disparan el flush de edits (solo una
    // edición de jugador marca el delta sucio): sin este guardado, la
    // estructura desaparecería al recargar aunque la colocación y los
    // cofres persistan. Se fuerza el guardado del delta tras construir.
    const flushEdits = () => {
        try { globalThis.__edits?.save?.() } catch {}
        try { shellNow()?.edits?.save?.(map, worldId) } catch {}
    }
    const materialize = (placement, { manual = false } = {}) => {
        if (!placement || placement.built || placement.skipped)
            return placement
        const def = structureDef(placement.structId)
        if (!def || typeof def.build !== 'function') {
            placement.error = `sin build para ${placement.structId}`
            saveNow()
            return placement
        }
        if (!manual) {
            const f = footprintOf(placement)
            // Nunca construir SOBRE el jugador: si su rect solapa la huella,
            // se difiere (la colocación queda built:false y scanNow la
            // reintenta cuando la zona quede libre). Sin esto, nivelar el
            // terreno empujaba/enterraba al jugador (y rompía arneses de
            // puntero que trabajan en la parcela).
            try {
                const pp = player?.position, ps = player?.size
                if (pp && Number.isFinite(pp.x) && Number.isFinite(pp.y)) {
                    const pr = {
                        x0: pp.x, x1: pp.x + (ps?.x ?? 1),
                        y0: pp.y, y1: pp.y + (ps?.y ?? 1),
                    }
                    if (rectsOverlap(pr, f))
                        return placement
                }
            } catch {}
            const overlaps = placements.find(p => p !== placement && p.built &&
                rectsOverlap(f, footprintOf(p)))
            if (overlaps) {
                placement.skipped = true
                placement.reason = 'solape-estructura'
                saveNow()
                return placement
            }
            if (hasPlayerEditIn(f.x0, f.x1, f.y0, f.y1)) {
                placement.skipped = true
                placement.reason = 'edicion-jugador'
                saveNow()
                return placement
            }
        }
        const ctx = makeCtx(placement)
        try {
            applyingOwnBuild = true
            def.build(ctx)
        } catch (err) {
            placement.error = String(err?.message ?? err)
        } finally {
            applyingOwnBuild = false
        }
        placement.built = true
        placement.bbox = ctx._extent()
        placement.homes = ctx._homes
        placement.workplaces = ctx._workplaces
        flushEdits()
        saveNow()
        return placement
    }

    /**
     * Colocación explícita (demos/orquestador/probes): sin región,
     * frecuencia, bioma ni veto. `seedStr` opcional fija la semilla de la
     * colocación (determinismo entre sesiones con el mismo string).
     */
    const buildAt = (structId, x, y, seedStr = null) => {
        if (!structureDef(structId))
            return null
        const xi = Math.round(Number(x)), yi = Math.round(Number(y))
        if (!Number.isFinite(xi) || !Number.isFinite(yi))
            return null
        const id = `${structId}@${xi},${yi}`
        const existing = byId.get(id)
        if (existing) {
            // Crítico C: una colocación a medias se reanuda, no se devuelve zombi.
            if (!existing.built && !existing.skipped)
                return materialize(existing, { manual: true })
            return existing
        }
        const surface = surfaceY(xi)
        const { rx, ry } = regionOf(xi, yi)
        const placement = {
            id, structId, rx, ry, x: xi, y: surface,
            seedStr: String(seedStr ?? `${worldSeed}|${structId}|${xi},${yi}|s${STRUCTURES_VERSION}`),
            chests: [], spawned: [], manual: true, built: false,
        }
        // Crítico C: `buildAt` manual TAMBIÉN respeta lo ya construido —
        // solape contra el bbox REAL de lo construido (no pisa aldeas con
        // cabañas de demo vecinas: el rect núcleo no lleva los márgenes).
        const core = {
            x0: xi, x1: xi + (FOOTPRINT_W[structId] ?? 8),
            y0: surface - 2, y1: surface + HINT_H,
        }
        if (placements.some(p => p.built && rectsOverlap(core, p.bbox ?? footprintOf(p)))) {
            placement.skipped = true
            placement.reason = 'solape-estructura'
            registerPlacement(placement)
            saveNow()
            return placement
        }
        registerPlacement(placement)
        return materialize(placement, { manual: true })
    }

    /** Escaneo acotado: máx. 1 materialización; devuelve la colocación o null. */
    const scanNow = (centerX = null, centerY = null) => {
        if (disposed)
            return null
        const px = Number(centerX ?? player.position?.x ?? 0)
        const py = Number(centerY ?? player.position?.y ?? 0)
        const { rx: prx, ry: pry } = regionOf(px, py)
        const ids = registeredStructIds()
        try {
            for (let ry = pry - 1; ry <= pry + 1; ry++) {
                for (let rx = prx - 1; rx <= prx + 1; rx++) {
                    for (const structId of ids) {
                        const cand = candidateFor(structId, rx, ry)
                        if (!cand)
                            continue
                        const id = `${structId}@${rx},${ry}`
                        const existing = byId.get(id)
                        if (existing) {
                            // Reintentar las diferidas (p. ej. jugador en la
                            // huella al primer escaneo): si sigue ocupada,
                            // materialize devuelve sin construir y se sigue.
                            if (!existing.built && !existing.skipped) {
                                const retried = materialize(existing)
                                if (retried?.built || retried?.skipped)
                                    return retried
                            }
                            continue
                        }
                        const placement = {
                            id, structId, rx, ry, x: cand.x, y: surfaceY(cand.x),
                            seedStr: `${worldSeed}|${structId}|${rx},${ry}|s${STRUCTURES_VERSION}`,
                            chests: [], spawned: [], built: false,
                        }
                        registerPlacement(placement)
                        return materialize(placement, { manual: false })
                    }
                }
            }
        } catch {}
        return null
    }

    const placementAt = (x, y) => {
        const xi = Number(x), yi = Number(y)
        for (const p of placements) {
            if (p.skipped)
                continue
            const f = footprintOf(p)
            if (xi >= f.x0 && xi <= f.x1 && yi >= f.y0 && yi <= f.y1)
                return p
        }
        return null
    }

    // Crítico C: colocaciones a medias (crash entre registerPlacement —
    // que ya persistió built:false — y built=true): reanudar al instalar
    // en vez de dejar zombis que scanNow/buildAt nunca construirían.
    for (const p of [...placements]) {
        if (!p.built && !p.skipped) {
            try { materialize(p) } catch {}
        }
    }
    try { drainLootPending() } catch {}

    // Arnés: `?noautostruct=1` congela el escaneo DESDE el primer frame
    // (evita carreras con probes que comprueban el terreno primitivo).
    let autoScan = !new URLSearchParams(globalThis.location?.search ?? '')
        .has('noautostruct')
    const scanTimer = setInterval(() => { try { if (autoScan) scanNow() } catch {} }, SCAN_MS)
    try { scanTimer?.unref?.() } catch {}

    const facade = {
        installed: true,
        version: STRUCTURES_VERSION,
        regionSize: REGION_SIZE,
        buildAt,
        placementAt,
        list: () => placements.map(p => ({ ...p })),
        candidateFor,
        scanNow,
        regionOf,
        surfaceY,
        placements: () => placements.map(p => ({ ...p })),
        getPlacement: id => byId.get(id) ?? null,
        drainLootPending,
        setAutoScan(on) { autoScan = on !== false; return autoScan },
        get autoScan() { return autoScan },
        save,
        dispose() {
            disposed = true
            clearInterval(scanTimer)
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            if (map && map.onSet === chainedOnSet)
                map.onSet = prevOnSet
            const sh = shellNow()
            if (sh && sh.structures === facade)
                delete sh.structures
        },
    }

    try {
        const sh = shellNow()
        if (sh && typeof sh === 'object' && !sh.structures)
            sh.structures = facade
    } catch {}
    return facade
}

/**
 * Builders de demos efímeros que cablea el orquestador en
 * `shell/demo-worlds.js` (NO se edita aquí). Aceptan el ctx flexible de
 * las demos (`{map, player, structures?, worldId?}`) o resuelven la facade
 * ya instalada en `__game.shell.structures`; si falta y hay map, instalan
 * una efímera para este mundo demo.
 */
function resolveFacade(ctx = {}, worldId, x = 6) {
    try {
        const f = ctx.structures ?? globalThis.__game?.shell?.structures ?? null
        if (f && typeof f.buildAt === 'function')
            return f
    } catch {}
    if (ctx.map && ctx.player)
        return installStructures({
            map: ctx.map, player: ctx.player,
            worldId: ctx.worldId ?? worldId, seed: ctx.seed ?? worldId,
        })
    void x
    return null
}

export function installDemoAldea(ctx = {}) {
    const facade = resolveFacade(ctx, 'demo-aldea')
    if (!facade)
        return null
    const placement = facade.buildAt('aldea-llanura', 3, 7, 'demo-aldea|aldea-llanura|3,7|s1')
    try {
        const p = ctx.player ?? globalThis.__game?.frame?.player ?? globalThis.__game?.shell?.player
        if (p?.position && placement) {
            p.position.x = placement.x + 1
            p.position.y = placement.y + 1
        }
    } catch {}
    return { id: 'demo-aldea', placement, structures: facade }
}

export function installDemoExpedicion(ctx = {}) {
    const facade = resolveFacade(ctx, 'demo-expedicion')
    if (!facade)
        return null
    const placements = [
        facade.buildAt('ruina', 3, 7, 'demo-expedicion|ruina|3,7|s1'),
        facade.buildAt('mina-vieja', 14, 7, 'demo-expedicion|mina-vieja|14,7|s1'),
        facade.buildAt('santuario-patatero', 27, 7, 'demo-expedicion|santuario-patatero|27,7|s1'),
        facade.buildAt('cabana', 37, 7, 'demo-expedicion|cabana|37,7|s1'),
    ].filter(Boolean)
    try {
        const p = ctx.player ?? globalThis.__game?.frame?.player ?? globalThis.__game?.shell?.player
        if (p?.position && placements[0]) {
            p.position.x = placements[0].x + 1
            p.position.y = placements[0].y + 2
        }
    } catch {}
    return { id: 'demo-expedicion', placements, structures: facade }
}

export default installStructures
