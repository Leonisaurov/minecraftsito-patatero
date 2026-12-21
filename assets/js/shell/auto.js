"use strict"

/**
 * Host de transporte y agricultura automática (Etapa IV-B).
 *
 * Tolva (buffer 5): cada paso extrae 1 ítem del adaptador del bloque
 * superior y empuja 1 al de su facing (defecto sur/abajo). Señal >0 en su
 * tesela ⇒ parada (lee `shell.circuits.powerAt` defensivamente si existe;
 * nunca importa circuits.js). Conducto (1 stack de tránsito): mueve 1 ítem
 * a su facing si hay hueco; procedencia + TTL 64 saltos, sin volver a la
 * tesela anterior sin cambio de facing. Clasificador: como el conducto,
 * pero los ítems que no casan con el filtro salen por la derecha. Segadora:
 * caja 5×5, 1 cosecha/2 s vía `farms.harvestInto`, con replante vía
 * `farms.plantInto` solo si hay semilla en su buffer (nunca inventa).
 *
 * Reloj: acumulador propio de 400 ms por paso de transporte en hook
 * `frame/after` (un solo reloj, documentado; prohibido depender de dos).
 * Presupuesto: 200 transfers/paso, orden determinista (y, x). Radio activa
 * ≤64 teselas del jugador (§5). Persistencia `mcp.world.auto.<id>` v1
 * (debounce 700 ms + flush pagehide; debug efímero).
 *
 * Al romperse/cambiar el bloque: el contenido se entrega a la bolsa en
 * cuanto quepa (purge por paso de transporte); lo que no quepa se conserva
 * en el estado huérfano y se reintenta, nunca se descarta. `canBreak`/
 * `takeAll` quedan expuestos para el seam de rotura del orquestador.
 */
import { addHook, getRegistries, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { idOf } from "../game/blocks.js"
import { cropForStage } from "../game/crops.js"
import {
    BufferAdapter, ChestAdapter, FurnaceAdapter, createInventoryAdapter,
    drainTransferTransit, fitsStacks, normalizeStack, transferOnce,
    transferTransit, transferTransitOrphans,
} from "../game/containers.js"
import { AutoPanelView } from "../ui/AutoViews.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

export const AUTO_TYPES = new Set(['tolva', 'conducto', 'clasificador', 'segadora'])
const TYPE_SLOTS = { tolva: 5, conducto: 1, clasificador: 1, segadora: 9 }
const TYPE_FACING = { tolva: 'south', conducto: 'east', clasificador: 'east', segadora: 'east' }
const TYPE_TITLE = { tolva: 'Tolva', conducto: 'Conducto', clasificador: 'Clasificador', segadora: 'Segadora' }
export const FACING_CYCLE = ['east', 'south', 'west', 'north']
export const FACING_VEC = { east: [1, 0], south: [0, -1], west: [-1, 0], north: [0, 1] }
const TRANSPORT_SECONDS = 0.4
const SEGDORA_SECONDS = 2
const TRANSFER_BUDGET = 200
const TTL_HOPS = 64
const ACTIVE_RADIUS = 64

const keyOf = (x, y) => `${Math.floor(x)},${Math.floor(y)}`
const blockAt = (map, x, y) =>
    (typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })) ?? null
const idAt = (map, x, y) => idOf(blockAt(map, x, y))
const nextFacing = facing => FACING_CYCLE[(FACING_CYCLE.indexOf(facing) + 1) % 4] ?? 'east'
const rightFacing = nextFacing

export function installAuto({
    map, player, camera = null, world = null, worldId = null, overlay = null,
    chests = null, furnaces = null, machines = null, machineAdapterAt = null,
    farms = null, inventory = null, powerAt = null,
} = {}) {
    const inv = inventory ?? player?.inventory ?? null
    const stub = {
        dispose() {}, save: () => false, step: () => 0, stepTransport: () => 0,
        stepSegadoras: () => 0, adapterAt: () => null, bufferAt: () => null,
        at: () => null, ensureAt: () => null, rotateAt: () => null,
        setFacingAt: () => null, setFilterAt: () => [], getFilterAt: () => [],
        measureAt: () => 0, canBreak: () => true, takeAll: () => [],
        open: () => null, close: () => false, nodes: new Map(),
        transit: () => transferTransit.slots()
            .reduce((sum, s) => sum + (s ? s.amount : 0), 0),
        transitOrphans: () => transferTransitOrphans(),
        drainTransit: () => drainTransferTransit(),
    }
    if (!map || !player)
        return stub

    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.auto.${worldId}` : null
    /** @type {Map<string, any>} */
    const nodes = new Map()
    const adapterCache = new Map()
    let disposed = false
    let saveTimer = null

    const scheduleSave = () => {
        if (!persist || disposed || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }
    const save = () => {
        if (!persist || disposed)
            return false
        saveTimer = null
        const snapshot = {}
        for (const [coord, node] of nodes) {
            snapshot[coord] = {
                type: node.type, facing: node.facing,
                filter: [...node.filter],
                hops: node.hops, lastFromKey: node.lastFromKey,
                facingAtEntry: node.facingAtEntry,
                buffer: node.buffer.serialize(),
            }
        }
        return writeVersioned(key, 1, { nodes: snapshot, savedAt: Date.now() })
    }

    function makeNode(x, y, type, rec = null) {
        const node = {
            x: Math.floor(x), y: Math.floor(y), type,
            facing: FACING_VEC[rec?.facing] ? rec.facing : TYPE_FACING[type],
            filter: Array.isArray(rec?.filter)
                ? rec.filter.filter(f => typeof f === 'string').slice(0, 9) : [],
            hops: Math.max(0, Math.min(TTL_HOPS, Math.floor(Number(rec?.hops) || 0))),
            lastFromKey: typeof rec?.lastFromKey === 'string' ? rec.lastFromKey : null,
            facingAtEntry: FACING_VEC[rec?.facingAtEntry] ? rec.facingAtEntry : null,
            buffer: new BufferAdapter({
                slotCount: TYPE_SLOTS[type] ?? 1,
                onChange: () => scheduleSave(),
            }),
        }
        if (Array.isArray(rec?.buffer))
            node.buffer.deserialize(rec.buffer)
        return node
    }

    function ensureNode(x, y, type = null) {
        const px = Math.floor(x), py = Math.floor(y)
        const resolved = type ?? idAt(map, px, py)
        if (!AUTO_TYPES.has(resolved))
            return null
        const k = keyOf(px, py)
        let node = nodes.get(k)
        if (node && node.type === resolved)
            return node
        if (node) {
            const fresh = makeNode(px, py, resolved, {
                facing: node.facing, filter: node.filter,
                hops: node.hops, lastFromKey: node.lastFromKey,
                facingAtEntry: node.facingAtEntry, buffer: node.buffer.serialize(),
            })
            nodes.set(k, fresh)
            scheduleSave()
            return fresh
        }
        node = makeNode(px, py, resolved)
        nodes.set(k, node)
        scheduleSave()
        return node
    }

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object' && !Array.isArray(data)
                    ? data : { nodes: {} },
            },
            validate: value => value && typeof value === 'object' && !Array.isArray(value)
                ? null : new Error('estado de automatización inválido'),
        })
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        const entries = saved?.nodes
        if (entries && typeof entries === 'object') {
            for (const [coord, rec] of Object.entries(entries)) {
                const [x, y] = String(coord).split(',').map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y) || !rec || typeof rec !== 'object')
                    continue
                if (!AUTO_TYPES.has(rec.type))
                    continue
                nodes.set(keyOf(x, y), makeNode(x, y, rec.type, rec))
            }
        }
    }

    // ---- resolución de adaptadores ----
    const shellOf = () => {
        try { return globalThis.__game?.shell ?? null } catch { return null }
    }
    const chestObjAt = (x, y) => {
        const facade = chests ?? shellOf()?.chest
        const reg = facade?.chests && typeof facade.chests.at === 'function' ? facade.chests : facade
        try { return reg?.at?.(x, y) ?? null } catch { return null }
    }
    const furnaceObjAt = (x, y) => {
        const facade = furnaces ?? shellOf()?.furnace
        const reg = facade?.furnaces && typeof facade.furnaces.at === 'function' ? facade.furnaces : facade
        try { return reg?.at?.(x, y) ?? null } catch { return null }
    }
    const machineAdapter = (x, y) => {
        try {
            const fn = machineAdapterAt ?? machines?.adapterAt ?? shellOf()?.machines?.adapterAt
            return fn ? (fn.call(machines ?? shellOf()?.machines, x, y) ?? null) : null
        } catch { return null }
    }
    const modAdapter = (x, y, blockId) => {
        try {
            const factory = getRegistries()?.containerAdapters?.[blockId]
            if (typeof factory !== 'function')
                return null
            const made = factory({ x, y, map, player, blockId, worldId })
            return made && typeof made.slots === 'function' ? made : null
        } catch { return null }
    }

    function adapterAt(x, y) {
        const px = Math.floor(x), py = Math.floor(y)
        const blockId = idAt(map, px, py)
        if (!blockId || blockId === 'air')
            return null
        if (AUTO_TYPES.has(blockId)) {
            const node = ensureNode(px, py, blockId)
            return node?.buffer ?? null
        }
        if (blockId === 'cofre') {
            const chest = chestObjAt(px, py)
            if (!chest)
                return null
            const ck = `chest:${keyOf(px, py)}`
            if (!adapterCache.has(ck))
                adapterCache.set(ck, new ChestAdapter(chest, { onChange: () => scheduleSave() }))
            return adapterCache.get(ck)
        }
        if (blockId === 'horno') {
            const furnace = furnaceObjAt(px, py)
            if (!furnace)
                return null
            const ck = `furnace:${keyOf(px, py)}`
            if (!adapterCache.has(ck))
                adapterCache.set(ck, new FurnaceAdapter(furnace, { onChange: () => scheduleSave() }))
            return adapterCache.get(ck)
        }
        const mach = machineAdapter(px, py)
        if (mach)
            return mach
        return modAdapter(px, py, blockId)
    }

    const powerOf = (x, y) => {
        try {
            if (powerAt)
                return Number(powerAt(x, y)) || 0
            // powerInto (vecinas que entregan hacia esta tesela respetando
            // puertos/canales) es la lectura correcta para una máquina;
            // powerAt sería el nivel del nodo en la propia tesela (0).
            const circuitsFacade = globalThis.__game?.shell?.circuits
            return Number(circuitsFacade?.powerInto?.(x, y) ?? circuitsFacade?.powerAt?.(x, y)) || 0
        } catch { return 0 }
    }
    const inRange = (x, y) => {
        const pos = player.position
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y))
            return true
        return Math.abs(x - pos.x) <= ACTIVE_RADIUS && Math.abs(y - pos.y) <= ACTIVE_RADIUS
    }
    const bagAdapter = () => (inv ? createInventoryAdapter(inv) : null)

    function deliverNodeToBag(node) {
        const bag = bagAdapter()
        if (!bag)
            return []
        const delivered = []
        for (const stack of node.buffer.slots().filter(Boolean)) {
            const moved = bag.insert(stack)
            if (moved > 0) {
                node.buffer.extract({ id: stack.id, durability: stack.durability, meta: stack.meta }, moved)
                delivered.push({ ...stack, amount: moved })
            }
        }
        return delivered
    }

    function purgeOrphans() {
        let changed = false
        for (const node of [...nodes.values()]) {
            if (idAt(map, node.x, node.y) === node.type)
                continue
            deliverNodeToBag(node)
            if (node.buffer.slots().every(s => !s)) {
                nodes.delete(keyOf(node.x, node.y))
                changed = true
            }
        }
        if (changed)
            scheduleSave()
    }

    const sortedNodes = () =>
        [...nodes.values()].sort((a, b) => a.y - b.y || a.x - b.x)

    const destOf = (node, facing) => {
        const [dx, dy] = FACING_VEC[facing] ?? [1, 0]
        return [node.x + dx, node.y + dy]
    }

    function noteTransitIn(destNode, fromNode, wasEmpty) {
        if (!destNode || !wasEmpty)
            return
        destNode.hops = 0
        destNode.lastFromKey = keyOf(fromNode.x, fromNode.y)
        destNode.facingAtEntry = destNode.facing
    }

    function stepTransport() {
        if (disposed)
            return 0
        // §16 (Etapa V-B): drenaje del buffer de tránsito de transferOnce
        // en cada paso de transporte (al destino/origen registrados).
        try { drainTransferTransit() } catch {}
        let transfers = 0
        const budgetLeft = () => TRANSFER_BUDGET - transfers

        // 1) Tolvas: extrae del superior y empuja a facing.
        for (const node of sortedNodes()) {
            if (budgetLeft() <= 0)
                break
            if (node.type !== 'tolva' || !inRange(node.x, node.y))
                continue
            if (idAt(map, node.x, node.y) !== 'tolva')
                continue
            if (powerOf(node.x, node.y) > 0)
                continue
            const above = adapterAt(node.x, node.y + 1)
            if (above && above !== node.buffer) {
                const moved = transferOnce(above, node.buffer, null, 1)
                transfers += moved
            }
            if (budgetLeft() <= 0)
                break
            const [tx, ty] = destOf(node, node.facing)
            const dest = adapterAt(tx, ty)
            if (!dest || dest === node.buffer)
                continue
            const destNode = nodes.get(keyOf(tx, ty)) ?? null
            const wasEmpty = destNode ? destNode.buffer.slots().every(s => !s) : false
            const moved = transferOnce(node.buffer, dest, null, 1)
            if (moved > 0) {
                transfers += moved
                if (destNode && (destNode.type === 'conducto' || destNode.type === 'clasificador'))
                    noteTransitIn(destNode, node, wasEmpty)
            }
        }

        // 2) Conductos y clasificadores: 1 ítem por paso a su salida.
        for (const node of sortedNodes()) {
            if (budgetLeft() <= 0)
                break
            if (node.type !== 'conducto' && node.type !== 'clasificador')
                continue
            if (!inRange(node.x, node.y) || idAt(map, node.x, node.y) !== node.type)
                continue
            const stack = node.buffer.slots().find(Boolean)
            if (!stack)
                continue
            const outFacing = node.type === 'clasificador' &&
                node.filter.length && !node.filter.includes(stack.id)
                ? rightFacing(node.facing) : node.facing
            const [tx, ty] = destOf(node, outFacing)
            if (node.lastFromKey === keyOf(tx, ty) && node.facingAtEntry === node.facing)
                continue
            if (node.hops >= TTL_HOPS)
                continue
            const dest = adapterAt(tx, ty)
            if (!dest || dest === node.buffer)
                continue
            const candidate = { ...normalizeStack(stack), amount: 1 }
            if (!candidate || dest.canInsert(candidate) < 1)
                continue
            const destNode = nodes.get(keyOf(tx, ty)) ?? null
            const wasEmpty = destNode ? destNode.buffer.slots().every(s => !s) : false
            const extracted = node.buffer.extract(
                { id: stack.id, durability: stack.durability, meta: stack.meta }, 1)
            if (!extracted) {
                continue
            }
            const moved = dest.insert(extracted)
            if (moved < 1) {
                node.buffer.insert(extracted)
                continue
            }
            transfers++
            const hops = node.hops + 1
            node.hops = node.buffer.slots().some(Boolean) ? hops : 0
            if (!node.buffer.slots().some(Boolean)) {
                node.lastFromKey = null
                node.facingAtEntry = null
            }
            if (destNode && (destNode.type === 'conducto' || destNode.type === 'clasificador') && wasEmpty) {
                destNode.hops = hops
                destNode.lastFromKey = keyOf(node.x, node.y)
                destNode.facingAtEntry = destNode.facing
            }
        }
        if (transfers > 0)
            scheduleSave()
        return transfers
    }

    function stepSegadoras() {
        if (disposed)
            return 0
        const farmsFacade = farms ?? shellOf()?.farms
        if (!farmsFacade || typeof farmsFacade.harvestInto !== 'function')
            return 0
        let harvested = 0
        for (const node of sortedNodes()) {
            if (node.type !== 'segadora' || !inRange(node.x, node.y))
                continue
            if (idAt(map, node.x, node.y) !== 'segadora')
                continue
            const candidates = new Map()
            const consider = (x, y) => candidates.set(keyOf(x, y), { x, y })
            try {
                for (const coord of farmsFacade.farms?.keys?.() ?? [])
                    consider(...String(coord).split(',').map(Number))
            } catch {}
            for (let y = node.y - 2; y <= node.y + 2; y++)
                for (let x = node.x - 2; x <= node.x + 2; x++) {
                    const info = cropForStage(idAt(map, x, y))
                    if (info?.final)
                        consider(x, y)
                }
            const ordered = [...candidates.values()]
                .filter(c => Math.abs(c.x - node.x) <= 2 && Math.abs(c.y - node.y) <= 2)
                .sort((a, b) => a.y - b.y || a.x - b.x)
            for (const cand of ordered) {
                const before = farmsFacade.get?.(cand.x, cand.y)
                const cropId = before?.crop ?? cropForStage(idAt(map, cand.x, cand.y))?.crop?.id
                let ok = false
                try { ok = farmsFacade.harvestInto(node.buffer, cand.x, cand.y) === true } catch {}
                if (!ok)
                    continue
                harvested++
                if (cropId) {
                    try { farmsFacade.plantInto?.(node.buffer, cand.x, cand.y - 1, cropId) } catch {}
                }
                break
            }
        }
        if (harvested > 0)
            scheduleSave()
        return harvested
    }

    const rotateAt = (x, y) => {
        const node = ensureNode(x, y)
        if (!node)
            return null
        node.facing = nextFacing(node.facing)
        // Al girar, la procedencia deja de bloquear el retorno (§B).
        node.facingAtEntry = node.facing
        scheduleSave()
        return node.facing
    }
    const setFacingAt = (x, y, facing) => {
        if (!FACING_VEC[facing])
            return null
        const node = ensureNode(x, y)
        if (!node)
            return null
        node.facing = facing
        node.facingAtEntry = facing
        scheduleSave()
        return node.facing
    }
    const setFilterAt = (x, y, ids) => {
        const node = ensureNode(x, y)
        if (!node)
            return []
        node.filter = (Array.isArray(ids) ? ids.filter(f => typeof f === 'string') : []).slice(0, 9)
        scheduleSave()
        return [...node.filter]
    }

    const canBreak = (x, y, inventory = inv) => {
        const node = nodes.get(keyOf(Math.floor(x), Math.floor(y)))
        const blockId = idAt(map, Math.floor(x), Math.floor(y))
        if (!inventory)
            return false
        const bag = createInventoryAdapter(inventory)
        const stacks = node ? node.buffer.slots().filter(Boolean) : []
        if (blockId && blockId !== 'air')
            stacks.push({ id: blockId, amount: 1 })
        return fitsStacks(bag, stacks)
    }

    const takeAll = (x, y) => {
        const node = nodes.get(keyOf(Math.floor(x), Math.floor(y)))
        if (!node)
            return []
        const delivered = deliverNodeToBag(node)
        if (node.buffer.slots().every(s => !s))
            nodes.delete(keyOf(node.x, node.y))
        scheduleSave()
        return delivered
    }

    // ---- vistas ----
    const views = new Map()
    function viewForType(type) {
        if (views.has(type))
            return views.get(type)
        const isFilter = type === 'clasificador'
        const view = new AutoPanelView({
            inventory: inv, player,
            title: TYPE_TITLE[type] ?? type,
            mainCount: TYPE_SLOTS[type] ?? 1,
            filterCount: isFilter ? 9 : 0,
            bagTarget: isFilter ? 'filter' : 'main',
            getMainAdapter: ctx => ensureNode(ctx.x, ctx.y)?.buffer ?? null,
            getFilter: ctx => ensureNode(ctx.x, ctx.y)?.filter ?? [],
            setFilter: (ctx, ids) => setFilterAt(ctx.x, ctx.y, ids),
            getFacing: ctx => (type === 'segadora' ? null : (ensureNode(ctx.x, ctx.y)?.facing ?? null)),
            onRotate: ctx => rotateAt(ctx.x, ctx.y),
            onChange: () => scheduleSave(),
        })
        views.set(type, view)
        if (overlay)
            overlay.add(view)
        return view
    }
    const open = (x, y) => {
        const node = ensureNode(x, y)
        if (!node || !overlay)
            return node
        viewForType(node.type).openFor({ x: Math.floor(x), y: Math.floor(y) })
        overlay.invalidate?.()
        return node
    }
    const close = () => {
        for (const v of views.values())
            v.hide?.()
        overlay?.invalidate?.()
        return true
    }

    const prevOnSet = map.onSet
    const wrappedOnSet = (cord, block, origin) => {
        try {
            const id = idOf(block)
            if (id && AUTO_TYPES.has(id)) {
                const x = Math.floor(cord?.x ?? cord?.[0] ?? 0)
                const y = Math.floor(cord?.y ?? cord?.[1] ?? 0)
                if (Number.isFinite(x) && Number.isFinite(y))
                    ensureNode(x, y, id)
            }
        } catch {}
        return prevOnSet?.(cord, block, origin)
    }
    try { map.onSet = wrappedOnSet } catch {}

    let transportAcc = 0
    let segadoraAcc = 0
    let rightWasDown = false
    const hook = ctx => {
        if (ctx?.phase !== 'after' || disposed)
            return
        const dt = Math.max(0, Number(ctx.dt) || 0)
        if (dt > 0) {
            transportAcc += dt
            while (transportAcc >= TRANSPORT_SECONDS) {
                transportAcc -= TRANSPORT_SECONDS
                purgeOrphans()
                stepTransport()
            }
            segadoraAcc += dt
            while (segadoraAcc >= SEGDORA_SECONDS) {
                segadoraAcc -= SEGDORA_SECONDS
                stepSegadoras()
            }
        }
        if (overlay) {
            const down = !!keys.mouseRight
            if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
                !globalThis.__commands?.isOpen &&
                !ctx.player?.is_inventory_open &&
                !globalThis.__game?.isUiBlocking?.()) {
                const selected = ctx.camera?.selected_tile
                const id = selected ? idAt(map, selected.x, selected.y) : null
                if (id && AUTO_TYPES.has(id))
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
        nodes,
        ensureAt: (x, y, type) => ensureNode(x, y, type ?? undefined),
        at: (x, y) => ensureNode(x, y),
        bufferAt: (x, y) => ensureNode(x, y)?.buffer ?? null,
        adapterAt,
        rotateAt, setFacingAt, setFilterAt,
        getFilterAt: (x, y) => [...(ensureNode(x, y)?.filter ?? [])],
        stepTransport, stepSegadoras,
        step: () => stepTransport(),
        tick: () => stepTransport(),
        measureAt: (x, y) => adapterAt(x, y)?.measure() ?? 0,
        transit: () => transferTransit.slots()
            .reduce((sum, s) => sum + (s ? s.amount : 0), 0),
        transitOrphans: () => transferTransitOrphans(),
        drainTransit: () => drainTransferTransit(),
        canBreak, takeAll, open, close,
        get isOpen() { return [...views.values()].some(v => v.isOpen) },
        save, dispose,
    }
    function dispose() {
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
            if (shell && shell.auto === facade)
                delete shell.auto
        } catch {}
    }
    facade.dispose = dispose

    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.auto)
            shell.auto = facade
    } catch {}

    return facade
}

export default installAuto
