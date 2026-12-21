"use strict"

/**
 * Mesa de trabajo vanilla: instala `WorkbenchView` en el overlay y la abre
 * con clic derecho sobre el bloque `trabajo` (patrón `shell/furnace.js`).
 *
 * STASH PERSISTENTE POR MUNDO (semántica elegida, cons2-B): lo que quede en
 * la rejilla 3×3 al cerrar con la bolsa llena, al hacer dispose, al romper/
 * retirar la mesa con el panel abierto o al ocultar/cerrar la pestaña se
 * guarda POR COORDENADA en `mcp.world.workbench.<worldId>` (v1 vía
 * storage.js, debounce 700 ms + flush en pagehide/visibilitychange, como
 * el horno). Al abrir una mesa en ESA coordenada se restaura sin pisar
 * celdas ocupadas y el stash queda limpio.
 *
 * Huérfano: si el bloque deja de ser `trabajo`, el stash se CONSERVA
 * persistido (no se entrega solo a la bolsa ni se purga) y se restaura si
 * vuelve a haber una mesa en la misma coordenada — espejo de la
 * conservación de horno/cofre, sin su entrega automática. La clave lleva
 * worldId: jamás se mezcla entre mundos. Ítems de un mod desactivado
 * quedan como datos por id: al restaurar se resuelven con
 * BLOCKS/ITEMS/blockForId (fantasma con su id si el mod está off), nunca
 * se descartan.
 *
 * Mundo `debug` (y sin worldId): efímero — solo el stash de sesión de
 * cons1 (memoria del módulo, restaurado al reinstalar), sin persistir.
 */
import { addHook, onChange, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf, isToolId } from "../game/blocks.js"
import { clampDurability } from "../game/inventory.js"
import { WorkbenchView } from "../ui/WorkbenchView.js"
import { Cord } from "../ui/measures/cord.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const typeForId = id => BLOCKS[id] ?? ITEMS[id] ?? blockForId(id)
const coordKeyOf = (x, y) => `${Math.floor(x)},${Math.floor(y)}`

/**
 * Stash de sesión (solo debug/sin mundo): vive en memoria del módulo. Si
 * `dispose()` desmonta la vista con la bolsa llena y quedan celdas sin
 * devolver, se guardan aquí. Un segundo dispose re-guarda el mismo resto
 * (reemplaza, no duplica) — comportamiento cons1 que verifican b2/b3.
 */
let sessionStash = null

function snapshotCells(cells) {
    return (cells ?? []).slice(0, 9).map(cell => {
        if (!cell || cell.amount <= 0)
            return null
        const snap = { type: cell.type, amount: cell.amount }
        // Durabilidad espejo (corrección crítico Etapa III): el stash no
        // devuelve herramientas plenas por arte de magia.
        if (cell.durability != null && isToolId(cell.type))
            snap.durability = clampDurability(cell.durability)
        return snap
    })
}

function stashCellsSession(cells) {
    const snap = snapshotCells(cells)
    sessionStash = snap.some(Boolean) ? snap : null
}

function restoreStashSession(view) {
    if (!sessionStash || !view?.cells)
        return
    let remaining = false
    for (let i = 0; i < sessionStash.length; i++) {
        const stashed = sessionStash[i]
        if (!stashed)
            continue
        if (view.cells[i] && view.cells[i].amount > 0) {
            remaining = true
            continue
        }
        view.cells[i] = stashed.durability != null
            ? { type: stashed.type, amount: stashed.amount, durability: stashed.durability }
            : { type: stashed.type, amount: stashed.amount }
        sessionStash[i] = null
    }
    if (!remaining)
        sessionStash = null
    try { view.refresh?.() } catch {}
}

export function installWorkbench(world, {
    overlay, player, map, camera, worldId = null,
} = {}) {
    if (!overlay || !player || !map || !camera)
        return { dispose() {}, open: () => false, close: () => false }

    const view = new WorkbenchView({ inventory: player.inventory, player })
    overlay.add(view)

    const persist = typeof worldId === "string" && worldId !== "" && worldId !== "debug"
    const key = persist ? `mcp.world.workbench.${worldId}` : null
    /** @type {Map<string, {x:number, y:number, cells:Array<{type:any,amount:number}|null>}>} */
    const stashes = new Map()
    let saveTimer = null
    let at = null
    let rightWasDown = false
    let lastSig = null
    let disposed = false

    const cellsSig = cells => (cells ?? []).map(cell => cell && cell.amount > 0
        ? `${idOf(cell.type)}:${cell.amount}:${cell.durability ?? ''}` : '').join('|')

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === "object" && !Array.isArray(data)
                    ? data : { stashes: {} },
            },
            validate: value => value && typeof value === "object" && !Array.isArray(value)
                ? null : new Error("stash de mesa inválido"),
        })
        // Versión futura: tratar como vacío (writeVersioned protege al escribir).
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        const rawStashes = saved?.stashes
        const records = Array.isArray(rawStashes)
            ? rawStashes.map(rec => [null, rec])
            : rawStashes && typeof rawStashes === "object"
                ? Object.entries(rawStashes).map(([k, rec]) => [k, rec]) : []
        for (const [rawKey, rec] of records) {
            if (!rec || typeof rec !== "object" || !Array.isArray(rec.cells))
                continue
            const x = Math.floor(Number(rec.x ?? String(rawKey).split(",")[0]) || 0)
            const y = Math.floor(Number(rec.y ?? String(rawKey).split(",")[1]) || 0)
            if (!Number.isFinite(x) || !Number.isFinite(y))
                continue
            // Resolución por id al restaurar: un ítem de mod desactivado se
            // conserva como dato (fantasma de blockForId con su id), jamás
            // se descarta ni se transmuta a otro tipo.
            const cells = rec.cells.slice(0, 9).map(cell => {
                if (!cell || typeof cell !== "object")
                    return null
                const amount = Math.floor(Number(cell.amount) || 0)
                if (amount <= 0)
                    return null
                const type = typeForId(cell.id ?? cell.type)
                if (!type || idOf(type) === "air")
                    return null
                // Durabilidad espejo: presente con clamp; 0 = rota, no resucita.
                if (isToolId(type) && cell.durability != null) {
                    const durability = clampDurability(cell.durability)
                    return durability > 0 ? { type, amount, durability } : null
                }
                return { type, amount }
            })
            while (cells.length < 9)
                cells.push(null)
            if (cells.some(Boolean))
                stashes.set(coordKeyOf(x, y), { x, y, cells })
        }
    } else {
        // Debug/sin mundo: stash de sesión legacy (cons1), al reinstalar.
        restoreStashSession(view)
    }

    const serializeCells = cells => snapshotCells(cells).map(cell => {
        if (!cell)
            return null
        const out = { id: idOf(cell.type), amount: cell.amount }
        if (cell.durability != null)
            out.durability = cell.durability
        return out
    })

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        const snapshots = {}
        for (const [coord, rec] of stashes) {
            if (rec.cells.some(Boolean))
                snapshots[coord] = { x: rec.x, y: rec.y, cells: serializeCells(rec.cells) }
        }
        // La rejilla viva manda sobre su coordenada: mientras el panel está
        // abierto (o recién cerrado/dispuesto) lo no devuelto es lo que hay
        // en view.cells; si se devolvió todo, la entrada desaparece. Las
        // celdas del stash que quedaron bloqueadas tras una celda ocupada
        // se conservan en sus índices (merge por índice, viva primero).
        if (at) {
            const coord = coordKeyOf(at.x, at.y)
            const live = serializeCells(view.cells)
            const prev = snapshots[coord]?.cells
            const merged = live.map((cell, i) => cell ?? prev?.[i] ?? null)
            if (merged.some(Boolean))
                snapshots[coord] = { x: at.x, y: at.y, cells: merged }
            else
                delete snapshots[coord]
        }
        return writeVersioned(key, 1, { stashes: snapshots, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    const captureLive = () => {
        if (!persist || !at)
            return
        const coord = coordKeyOf(at.x, at.y)
        const prev = stashes.get(coord)?.cells
        // Merge por índice: lo vivo primero; lo bloqueado del stash que
        // nunca llegó a la rejilla sigue guardado en su índice.
        const cells = snapshotCells(view.cells).map((cell, i) => cell ?? prev?.[i] ?? null)
        if (cells.some(Boolean))
            stashes.set(coord, { x: at.x, y: at.y, cells })
        else
            stashes.delete(coord)
    }

    /** Restaura el stash de UNA coordenada sin pisar celdas ocupadas. */
    const restoreAt = (x, y) => {
        const coord = coordKeyOf(x, y)
        const rec = stashes.get(coord)
        if (!rec)
            return false
        let restored = false
        for (let i = 0; i < 9; i++) {
            const cell = rec.cells[i]
            if (!cell)
                continue
            if (view.cells[i] && view.cells[i].amount > 0)
                continue // ocupada: el stash no pisa; queda guardado
            view.cells[i] = cell.durability != null
                ? { type: cell.type, amount: cell.amount, durability: cell.durability }
                : { type: cell.type, amount: cell.amount }
            rec.cells[i] = null
            restored = true
        }
        if (!rec.cells.some(Boolean))
            stashes.delete(coord)
        if (restored) {
            try { view.refresh?.() } catch {}
            scheduleSave()
        }
        return restored
    }

    // §16 (Etapa V-B): fantasmas visuales — al cambiar los registros se
    // re-resuelven las celdas vivas y del stash a gráfico real (patrón
    // unlinkGhostRefresh de game-shell) sin tocar cantidades. Solo
    // gráfico REAL (BLOCKS/ITEMS), nunca un placeholder nuevo.
    const refreshGhosts = () => {
        const resolveCell = cell => {
            if (!cell || cell.amount <= 0)
                return false
            const id = idOf(cell.type)
            if (!id || id === 'air')
                return false
            const resolved = BLOCKS[id] ?? ITEMS[id] ?? null
            if (resolved && resolved !== cell.type) {
                cell.type = resolved
                return true
            }
            return false
        }
        let changed = false
        for (const cell of view.cells ?? [])
            changed = resolveCell(cell) || changed
        for (const rec of stashes.values())
            for (const cell of rec.cells ?? [])
                changed = resolveCell(cell) || changed
        if (sessionStash)
            for (const cell of sessionStash)
                changed = resolveCell(cell) || changed
        if (changed) {
            try { view.refresh?.() } catch {}
            overlay.invalidate?.()
        }
    }
    const unlinkGhosts = onChange(() => refreshGhosts())

    const blockIdAt = (x, y) => {
        const block = typeof map.getXY === "function"
            ? map.getXY(x, y)
            : map.get({ x, y })
        return idOf(block)
    }

    const open = (x, y) => {
        at = { x: Math.floor(x), y: Math.floor(y) }
        if (persist)
            restoreAt(at.x, at.y)
        else
            restoreStashSession(view)
        view.open()
        lastSig = cellsSig(view.cells)
        overlay.invalidate?.()
        return true
    }
    const close = () => {
        const closed = view.requestClose()
        if (persist) {
            // Cierre limpio: rejilla vacía → entrada borrada. Cierre con la
            // bolsa llena: el panel sigue abierto y el stash refleja lo vivo
            // (save() captura view.cells); se persiste igual por si la
            // pestaña muere con el panel abierto.
            captureLive()
            scheduleSave()
        }
        lastSig = cellsSig(view.cells)
        overlay.invalidate?.()
        return closed
    }

    const hook = ctx => {
        if (ctx.phase !== "after")
            return
        // Mesa rota/retirada con el panel abierto: se cierra SIN tocar la
        // rejilla (no se fuerza la devolución a una bolsa quizá llena): lo
        // vivo pasa al stash de su coordenada (o al de sesión en debug).
        if (view.isOpen && at && blockIdAt(at.x, at.y) !== "trabajo") {
            if (persist) {
                captureLive()
                scheduleSave()
            } else {
                stashCellsSession(view.cells)
            }
            view.hide()
            overlay.invalidate?.()
        }
        // Detección de cambios de la rejilla viva para el debounce: lo que
        // el jugador mete/saca/fabrica se persiste sin esperar al cierre.
        if (persist && at) {
            const sig = cellsSig(view.cells)
            if (sig !== lastSig) {
                lastSig = sig
                scheduleSave()
            }
        }
        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            if (selected && blockIdAt(Math.floor(selected.x), Math.floor(selected.y)) === "trabajo")
                open(selected.x, selected.y)
        }
        rightWasDown = down
    }
    addHook("frame", hook)

    const onVisibility = () => { if (document.hidden) { captureLive(); save() } }
    const onPageHide = () => { captureLive(); save() }
    document.addEventListener("visibilitychange", onVisibility)
    globalThis.addEventListener?.("pagehide", onPageHide)

    const facade = {
        view,
        /** Etapa V.6: el libro 3×3 comparte esta rejilla y el matcher real. */
        recipebook: view.recipeBook,
        recipeBookView: view.recipeBookView,
        open,
        close,
        save,
        state: () => (view.isOpen ? { at, cells: view.cells } : null),
        at: () => at,
        /** Copia del stash persistido de una coordenada (o null). */
        stashAt: (x, y) => {
            const rec = stashes.get(coordKeyOf(x, y))
            return rec ? { x: rec.x, y: rec.y, cells: snapshotCells(rec.cells) } : null
        },
        stashes,
        get isOpen() { return view.isOpen },
        dispose() {
            if (disposed)
                return
            disposed = true
            try { unlinkGhosts?.() } catch {}
            removeHook("frame", hook)
            document.removeEventListener("visibilitychange", onVisibility)
            globalThis.removeEventListener?.("pagehide", onPageHide)
            if (saveTimer != null)
                clearTimeout(saveTimer)
            if (persist) {
                // Best effort a la bolsa; el resto queda en el stash de su
                // coordenada (nunca se pierde ni se mezcla con otro mundo).
                try { view.tryReturnAll?.() } catch {}
                captureLive()
                save()
            } else {
                try { view.tryReturnAll?.() } catch {}
                stashCellsSession(view.cells)
            }
            view.hide()
            try { view.dispose?.() } catch {}
            overlay.views = (overlay.views ?? []).filter(v => v !== view)
            overlay.invalidate?.()
        },
    }
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.workbench)
            shell.workbench = facade
        if (shell && !shell.recipebook)
            shell.recipebook = facade.recipebook
    } catch {}
    return facade
}

export default installWorkbench
