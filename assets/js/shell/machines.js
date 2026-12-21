"use strict"

/**
 * Host genérico de máquinas (Etapa IV-B, decisión cerrada §9).
 *
 * Def: `{id, blockId, inSlots, outSlots, processSeconds, process?(ctx),
 * recipeId?, manualProgress?}`. El host llama `def.process(ctx)` por tick de
 * proceso (dt real del frame, o el de `facade.tick(dt)` en arneses) con
 * `ctx = {x, y, def, state, in, out, inputs, outputs, dt, progress,
 * processSeconds, complete(stack?), resetProgress(), consumeIn(f,n),
 * pushOut(stack)}`. Salvo `manualProgress:true`, el host acumula
 * `state.progress` (segundos) antes de llamar; si process devuelve `true`
 * o llama a `complete()`, el progreso vuelve a 0. Si el mod está off (la
 * def desaparece del registro), la máquina no procesa y sus buffers se
 * conservan como datos.
 *
 * Registro: este módulo mantiene un Map propio (`machineDefs`) con la
 * fábrica vanilla y ESPeja/lee `getRegistries().machines` defensivamente:
 * al integrar, `api.registerMachine` de A poblará ese mismo registro y el
 * host lo leerá en vivo (sin cachear defs), así que las máquinas de mod
 * registradas por la API pública funcionan sin tocar este archivo.
 *
 * Persistencia: `mcp.world.machines.<id>` (v1, debounce 700 ms + flush;
 * mundo debug efímero). Radio activa ≤64 teselas del jugador (§5).
 */
import { addHook, getRegistries, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { BLOCKS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import {
    BufferAdapter, MachineAdapter, createInventoryAdapter, fitsStacks,
    graphicForId, metaKeyOf, normalizeStack,
} from "../game/containers.js"
import { listRecipes, matchRecipe } from "../game/crafting.js"
import { AutoPanelView } from "../ui/AutoViews.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const MAX_MACHINES_PER_TICK = 200
const ACTIVE_RADIUS = 64
const ID_PATTERN = /^[a-z0-9-]+$/
const keyOf = (x, y) => `${Math.floor(x)},${Math.floor(y)}`
const blockAt = (map, x, y) =>
    (typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })) ?? null
const idAt = (map, x, y) => idOf(blockAt(map, x, y))

/** Registro propio de defs (vanilla + espejo defensivo del registro de A). */
export const machineDefs = new Map()

function normalizeDef(raw, owner = 'core') {
    if (!raw || typeof raw !== 'object')
        return null
    const id = raw.id
    const blockId = raw.blockId ?? raw.block ?? id
    if (typeof id !== 'string' || !ID_PATTERN.test(id) ||
        typeof blockId !== 'string' || !ID_PATTERN.test(blockId))
        return null
    const num = (v, fallback, min, max) => {
        const n = Number(v)
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
    }
    return {
        ...raw,
        id, blockId,
        inSlots: Math.floor(num(raw.inSlots, 9, 0, 36)),
        outSlots: Math.floor(num(raw.outSlots, 4, 0, 36)),
        processSeconds: num(raw.processSeconds, 2, 0.01, 3600),
        process: typeof raw.process === 'function' ? raw.process : null,
        manualProgress: raw.manualProgress === true,
        recipeId: raw.recipeId ?? null,
        mod: raw.mod ?? owner,
    }
}

export function registerMachine(def = {}, options = {}) {
    const entry = normalizeDef(def, options.owner ?? def.mod ?? 'core')
    if (!entry) {
        console.warn(`[machines] definición no válida: ${JSON.stringify(def?.id ?? def)}`)
        return null
    }
    const existing = machineDefs.get(entry.id)
    if (existing && options.replace !== true) {
        console.warn(`[machines] ${entry.id} ya existe (usa {replace:true})`)
        return existing
    }
    machineDefs.set(entry.id, entry)
    try {
        const reg = getRegistries()
        reg.machines ??= Object.create(null)
        if (!reg.machines[entry.id])
            reg.machines[entry.id] = entry
    } catch {}
    return entry
}

/** Def vigente: el registro de A (mods) manda sobre el Map propio si difiere. */
export function getMachineDef(id) {
    let regDef = null
    try { regDef = getRegistries()?.machines?.[id] ?? null } catch {}
    const own = machineDefs.get(id) ?? null
    if (regDef && regDef !== own)
        return normalizeDef(regDef, regDef.mod ?? 'mod') ?? own
    return own ?? (regDef ? normalizeDef(regDef) : null)
}

export function listMachineDefs() {
    const ids = new Set(machineDefs.keys())
    try {
        for (const id of Object.keys(getRegistries()?.machines ?? {}))
            ids.add(id)
    } catch {}
    return [...ids].map(getMachineDef).filter(Boolean)
}

export function defForBlockId(blockId) {
    return listMachineDefs().find(d => d.blockId === blockId) ?? null
}

// ---------------------------------------------------------------- fábrica vanilla
function fabricaProcess(ctx) {
    const state = ctx.state
    const inSlots = ctx.in.slots()
    const table = []
    for (let y = 0; y < 3; y++) {
        const row = []
        for (let x = 0; x < 3; x++) {
            const slot = inSlots[y * 3 + x]
            row.push(slot ? { type: graphicForId(slot.id), amount: slot.amount, durability: slot.durability } : { type: BLOCKS.air, amount: 0 })
        }
        table.push(row)
    }
    const match = matchRecipe(table)
    if (!match) {
        state.progress = 0
        return false
    }
    const resultId = idOf(match.result.type)
    if (state.recipeKey && state.recipeKey !== match.key && state.recipeKey !== resultId) {
        state.progress = 0
        return false
    }
    const result = normalizeStack({
        id: resultId, amount: match.result.amount, durability: match.result.durability,
    })
    if (!result || ctx.out.canInsert(result) < result.amount) {
        state.progress = 0
        return false
    }
    const need = ctx.processSeconds || 2
    state.progress = (Number(state.progress) || 0) + ctx.dt
    if (state.progress < need)
        return false
    // Consume solo al completar (patrón mesa): 1 por celda de la receta.
    const extracted = []
    for (const cell of match.consumed) {
        const slot = ctx.in.slots()[cell.y * 3 + cell.x]
        if (!slot) {
            for (const done of extracted.reverse())
                ctx.in.insert(done)
            state.progress = 0
            return false
        }
        const got = ctx.in.extract({ id: slot.id, durability: slot.durability, meta: slot.meta }, 1)
        if (!got || got.amount < 1) {
            for (const done of extracted.reverse())
                ctx.in.insert(done)
            state.progress = 0
            return false
        }
        extracted.push(got)
    }
    const moved = ctx.out.insert(result)
    if (moved < result.amount) {
        if (moved > 0)
            ctx.out.extract({ id: result.id, durability: result.durability, meta: result.meta }, moved)
        for (const done of extracted.reverse())
            ctx.in.insert(done)
        state.progress = 0
        return false
    }
    state.progress = 0
    return true
}

registerMachine({
    id: 'fabrica',
    blockId: 'fabrica',
    inSlots: 9,
    outSlots: 4,
    processSeconds: 2,
    manualProgress: true,
    process: fabricaProcess,
}, { owner: 'core' })

// ---------------------------------------------------------------- host
export function installMachines({
    map, player, camera = null, world = null, worldId = null, overlay = null,
    inventory = null,
} = {}) {
    const inv = inventory ?? player?.inventory ?? null
    const stub = {
        dispose() {}, save: () => false, tick: () => 0,
        adapterAt: () => null, adaptersAt: () => null, at: () => null,
        stateAt: () => null, ensureAt: () => null, setRecipeAt: () => null,
        measureAt: () => 0, canBreak: () => true, takeAll: () => [],
        list: () => [], open: () => null, registerMachine,
        getDef: getMachineDef, defs: machineDefs,
    }
    if (!map || !player)
        return stub

    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.machines.${worldId}` : null
    /** @type {Map<string, any>} */
    const states = new Map()
    let disposed = false
    let saveTimer = null

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' && !Array.isArray(data)
                    ? data : { machines: {} },
            },
            validate: value => value && typeof value === 'object' && !Array.isArray(value)
                ? null : new Error('estado de máquinas inválido'),
        })
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        const entries = saved?.machines
        if (entries && typeof entries === 'object') {
            for (const [coord, rec] of Object.entries(entries)) {
                const [x, y] = String(coord).split(',').map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y) || !rec || typeof rec !== 'object')
                    continue
                const defId = typeof rec.defId === 'string' ? rec.defId : null
                const state = makeState(x, y, defId, rec)
                states.set(keyOf(x, y), state)
            }
        }
    }

    function makeAdapters(def, rec = null) {
        const onChange = () => scheduleSave()
        const inA = new BufferAdapter({ slotCount: Math.max(1, def?.inSlots ?? 9), onChange })
        const outA = new BufferAdapter({ slotCount: Math.max(1, def?.outSlots ?? 4), onChange })
        if (rec) {
            if (Array.isArray(rec.in)) inA.deserialize(rec.in)
            if (Array.isArray(rec.out)) outA.deserialize(rec.out)
        }
        return { inA, outA }
    }

    function makeState(x, y, defId, rec = null) {
        const def = defId ? getMachineDef(defId) : defForBlockId(idAt(map, x, y))
        const resolvedId = def?.id ?? defId ?? 'fabrica'
        const { inA, outA } = makeAdapters(def, rec)
        const state = {
            x: Math.floor(x), y: Math.floor(y),
            defId: resolvedId,
            recipeKey: typeof rec?.recipeKey === 'string' ? rec.recipeKey : null,
            progress: Math.max(0, Number(rec?.progress) || 0),
            data: rec?.data && typeof rec.data === 'object' && !Array.isArray(rec.data) ? { ...rec.data } : {},
            in: inA, out: outA,
            inputs: inA, outputs: outA,
            adapter: null,
        }
        state.adapter = new MachineAdapter(inA, outA, { onChange: () => scheduleSave() })
        return state
    }

    function ensureState(x, y, defId = null) {
        const k = keyOf(x, y)
        let state = states.get(k)
        const blockId = idAt(map, x, y)
        const def = defId ? getMachineDef(defId) : defForBlockId(blockId)
        if (!state) {
            if (!def)
                return null
            state = makeState(x, y, def.id)
            states.set(k, state)
            return state
        }
        if (def && def.id !== state.defId) {
            // Cambió la máquina de la coordenada: buffers se conservan
            // (recortados/rellenados al nuevo tamaño de ranuras).
            const oldIn = state.in.serialize(), oldOut = state.out.serialize()
            const fresh = makeState(x, y, def.id, { in: oldIn, out: oldOut, recipeKey: state.recipeKey, progress: 0, data: state.data })
            states.set(k, fresh)
            return fresh
        }
        return state
    }

    const save = () => {
        if (!persist || disposed)
            return false
        saveTimer = null
        const snapshot = {}
        for (const [coord, st] of states) {
            const inData = st.in.serialize(), outData = st.out.serialize()
            const empty = inData.every(s => !s) && outData.every(s => !s)
            if (empty && !st.recipeKey && !(st.progress > 0))
                continue
            snapshot[coord] = {
                defId: st.defId, recipeKey: st.recipeKey ?? null,
                progress: st.progress, data: st.data,
                in: inData, out: outData,
            }
        }
        return writeVersioned(key, 1, { machines: snapshot, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    const bagAdapter = () => (inv ? createInventoryAdapter(inv) : null)

    function stacksOf(state) {
        return [...state.in.slots(), ...state.out.slots()].filter(Boolean)
    }

    const canBreak = (x, y, inventory = inv) => {
        const state = states.get(keyOf(x, y))
        const blockId = idAt(map, x, y)
        if (!inventory)
            return false
        const bag = createInventoryAdapter(inventory)
        const stacks = state ? stacksOf(state) : []
        if (blockId && blockId !== 'air')
            stacks.push({ id: blockId, amount: 1 })
        return fitsStacks(bag, stacks)
    }

    const takeAll = (x, y) => {
        const state = states.get(keyOf(x, y))
        if (!state)
            return []
        const bag = bagAdapter()
        const delivered = []
        if (bag) {
            for (const src of [state.in, state.out]) {
                for (const stack of src.slots().filter(Boolean)) {
                    const moved = bag.insert(stack)
                    if (moved > 0) {
                        // Descuenta SOLO lo entregado de ESTE buffer.
                        src.extract({ id: stack.id, durability: stack.durability, meta: stack.meta }, moved)
                        delivered.push({ ...stack, amount: moved })
                    }
                }
            }
            if (!stacksOf(state).length)
                states.delete(keyOf(x, y))
        }
        scheduleSave()
        return delivered
    }

    const inRange = (x, y) => {
        const pos = player.position
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y))
            return true
        return Math.abs(x - pos.x) <= ACTIVE_RADIUS && Math.abs(y - pos.y) <= ACTIVE_RADIUS
    }

    const purgeOrphan = state => {
        const def = getMachineDef(state.defId)
        const blockId = def ? def.blockId : state.defId
        if (idAt(map, state.x, state.y) === blockId)
            return false
        // El bloque dejó de ser la máquina: entrega lo que quepa y, si
        // queda algo, el estado huérfano se conserva y se reintenta.
        const bag = bagAdapter()
        if (bag) {
            for (const stack of stacksOf(state)) {
                const moved = bag.insert(stack)
                if (moved > 0) {
                    try {
                        if (!state.in.extract({ id: stack.id, durability: stack.durability, meta: stack.meta }, moved))
                            state.out.extract({ id: stack.id, durability: stack.durability, meta: stack.meta }, moved)
                    } catch {}
                }
            }
        }
        if (!stacksOf(state).length) {
            states.delete(keyOf(state.x, state.y))
            scheduleSave()
            return true
        }
        return false
    }

    function processMachines(dtRaw) {
        const dt = Math.max(0, Number(dtRaw) || 0)
        if (!(dt > 0) || disposed)
            return 0
        let budget = MAX_MACHINES_PER_TICK
        let completed = 0
        const sorted = [...states.values()].sort((a, b) => a.y - b.y || a.x - b.x)
        for (const state of sorted) {
            if (budget-- <= 0)
                break
            if (purgeOrphan(state))
                continue
            if (!inRange(state.x, state.y))
                continue
            const def = getMachineDef(state.defId)
            if (!def || !def.process)
                continue
            if (idAt(map, state.x, state.y) !== def.blockId)
                continue
            if (!def.manualProgress)
                state.progress = (Number(state.progress) || 0) + dt
            let flag = false
            const ctx = {
                x: state.x, y: state.y, def, state,
                in: state.in, out: state.out, inputs: state.in, outputs: state.out,
                dt, processSeconds: def.processSeconds,
                get progress() { return Number(state.progress) || 0 },
                complete(stack) {
                    flag = true
                    if (stack) {
                        const norm = normalizeStack(stack)
                        if (norm)
                            ctx.out.insert(norm)
                    }
                },
                resetProgress() { state.progress = 0 },
                consumeIn(filter, amount) { return state.in.extract(filter, amount) },
                pushOut(stack) {
                    const norm = normalizeStack(stack)
                    return norm ? state.out.insert(norm) : 0
                },
            }
            let done = false
            try { done = def.process(ctx) === true || flag } catch (e) {
                console.warn(`[machines] ${def.id} en ${state.x},${state.y}:`, e?.message ?? e)
            }
            if (done) {
                state.progress = 0
                completed++
                scheduleSave()
            }
        }
        return completed
    }

    // ---- vistas (overlay, clic derecho) ----
    const views = new Map()
    function fabricaView() {
        if (views.has('fabrica'))
            return views.get('fabrica')
        const view = new AutoPanelView({
            inventory: inv, player, title: 'Fábrica',
            mainCount: 9, outCount: 4, recipeCount: 18,
            getMainAdapter: ctx => ensureState(ctx.x, ctx.y)?.in ?? null,
            getOutAdapter: ctx => ensureState(ctx.x, ctx.y)?.out ?? null,
            getRecipes: () => {
                const recipes = listRecipes()
                const unique = new Map()
                for (const r of recipes) {
                    const k = `${r.result.id}|${r.result.amount}|${r.result.durability ?? ''}`
                    if (!unique.has(k))
                        unique.set(k, {
                            key: r.key, resultId: r.result.id,
                            resultType: graphicForId(r.result.id), amount: r.result.amount,
                        })
                }
                return [...unique.values()]
            },
            getRecipeKey: ctx => states.get(keyOf(ctx.x, ctx.y))?.recipeKey ?? null,
            onSelectRecipe: (ctx, recipeKey) => setRecipeAt(ctx.x, ctx.y, recipeKey),
            getProgress: ctx => {
                const st = states.get(keyOf(ctx.x, ctx.y))
                return st ? Math.min(1, (st.progress || 0) / 2) : 0
            },
            onChange: () => scheduleSave(),
        })
        views.set('fabrica', view)
        if (overlay)
            overlay.add(view)
        return view
    }

    function genericView(def) {
        const cacheKey = `def:${def.id}`
        if (views.has(cacheKey))
            return views.get(cacheKey)
        const view = new AutoPanelView({
            inventory: inv, player,
            title: def.title ?? def.id,
            mainCount: def.inSlots, outCount: def.outSlots,
            getMainAdapter: ctx => ensureState(ctx.x, ctx.y)?.in ?? null,
            getOutAdapter: ctx => ensureState(ctx.x, ctx.y)?.out ?? null,
            getProgress: ctx => {
                const st = states.get(keyOf(ctx.x, ctx.y))
                return st && def.processSeconds > 0
                    ? Math.min(1, (st.progress || 0) / def.processSeconds) : 0
            },
            onChange: () => scheduleSave(),
        })
        views.set(cacheKey, view)
        if (overlay)
            overlay.add(view)
        return view
    }

    const open = (x, y) => {
        const state = ensureState(x, y)
        if (!state || !overlay)
            return state
        const def = getMachineDef(state.defId)
        const view = def?.id === 'fabrica' ? fabricaView() : genericView(def ?? { id: state.defId, inSlots: 9, outSlots: 4 })
        view.openFor({ x: Math.floor(x), y: Math.floor(y) })
        overlay.invalidate?.()
        return state
    }
    const close = () => {
        for (const v of views.values())
            v.hide?.()
        overlay?.invalidate?.()
        return true
    }

    function setRecipeAt(x, y, recipe) {
        const state = ensureState(x, y)
        if (!state)
            return null
        let value = null
        if (typeof recipe === 'string' && recipe) {
            const recipes = listRecipes()
            const byKey = recipes.find(r => r.key === recipe)
            const byResult = recipes.find(r => r.result.id === recipe)
            value = byKey ? byKey.key : (byResult ? byResult.key : recipe)
        }
        state.recipeKey = value
        scheduleSave()
        return state.recipeKey
    }

    // Observa colocaciones: crea el estado al poner el bloque (sin estado
    // mágico: el tick también crea perezosamente desde el bloque).
    const prevOnSet = map.onSet
    const wrappedOnSet = (cord, block, origin) => {
        try {
            const id = idOf(block)
            if (id && defForBlockId(id)) {
                const x = Math.floor(cord?.x ?? cord?.[0] ?? 0)
                const y = Math.floor(cord?.y ?? cord?.[1] ?? 0)
                if (Number.isFinite(x) && Number.isFinite(y))
                    ensureState(x, y)
            }
        } catch {}
        return prevOnSet?.(cord, block, origin)
    }
    try { map.onSet = wrappedOnSet } catch {}

    let rightWasDown = false
    const hook = ctx => {
        if (ctx?.phase !== 'after' || disposed)
            return
        processMachines(Math.min(Math.max(0, Number(ctx.dt) || 0), 0.5))
        if (overlay) {
            const down = !!keys.mouseRight
            if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
                !globalThis.__commands?.isOpen &&
                !ctx.player?.is_inventory_open &&
                !globalThis.__game?.isUiBlocking?.()) {
                const selected = ctx.camera?.selected_tile
                const block = selected ? blockAt(map, selected.x, selected.y) : null
                if (block && defForBlockId(idOf(block)))
                    open(selected.x, selected.y)
            }
            rightWasDown = down
        }
    }
    addHook('frame', hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    try {
        document.addEventListener('visibilitychange', onVisibility)
        globalThis.addEventListener?.('pagehide', onPageHide)
    } catch {}

    const facade = {
        states,
        registerMachine,
        getDef: getMachineDef,
        defs: machineDefs,
        tick: dt => processMachines(dt),
        ensureAt: (x, y, defId) => ensureState(x, y, defId ?? undefined),
        at: (x, y) => ensureState(x, y),
        stateAt: (x, y) => states.get(keyOf(x, y)) ?? null,
        adaptersAt: (x, y) => {
            const state = ensureState(x, y)
            return state ? { state, in: state.in, out: state.out, adapter: state.adapter, def: getMachineDef(state.defId) } : null
        },
        adapterAt: (x, y) => ensureState(x, y)?.adapter ?? null,
        setRecipeAt,
        measureAt: (x, y) => ensureState(x, y)?.adapter.measure() ?? 0,
        canBreak, takeAll, open, close,
        get isOpen() { return [...views.values()].some(v => v.isOpen) },
        viewFor: (x, y) => {
            const state = ensureState(x, y)
            if (!state)
                return null
            const def = getMachineDef(state.defId)
            return def?.id === 'fabrica' ? fabricaView() : genericView(def)
        },
        list: () => [...states.values()]
            .sort((a, b) => a.y - b.y || a.x - b.x)
            .map(st => ({
                x: st.x, y: st.y, defId: st.defId, recipeKey: st.recipeKey,
                progress: st.progress,
                in: st.in.serialize(), out: st.out.serialize(),
                totalIn: id => st.in.totalOf(id), totalOut: id => st.out.totalOf(id),
            })),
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
            if (map.onSet === wrappedOnSet)
                map.onSet = prevOnSet ?? null
            for (const v of views.values()) {
                v.dispose?.()
                if (overlay)
                    overlay.views = (overlay.views ?? []).filter(x => x !== v)
            }
            views.clear()
            overlay?.invalidate?.()
            try {
                const shell = globalThis.__game?.shell
                if (shell && shell.machines === facade)
                    delete shell.machines
            } catch {}
        },
    }

    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.machines)
            shell.machines = facade
    } catch {}

    return facade
}

export default installMachines
