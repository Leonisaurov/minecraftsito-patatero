"use strict"

/**
 * Horno vanilla: instala el menú en el overlay, actualiza todos los hornos
 * aunque estén cerrados y lo abre con clic derecho sobre el bloque `horno`.
 *
 * El estado vive por coordenada y se persiste por mundo en
 * `mcp.world.furnaces.<id>` (el mundo `debug` es efímero y no se guarda).
 * Al romper el bloque se devuelven sus contenidos a la bolsa y se borra el
 * estado, para que un horno nuevo en esa coordenada no herede nada.
 */
import { addHook, onChange, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { COOK_TIME, Furnaces, resolveGraphic } from "../game/furnace.js"
import { FurnaceView } from "../ui/FurnaceView.js"
import { Cord } from "../ui/measures/cord.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const clampAmount = value => {
    const n = Math.floor(Number(value) || 0)
    return n <= 0 ? 0 : n >= 64 ? 64 : n
}

export function installFurnace(world, {
    overlay, player, map, camera, worldId = null,
} = {}) {
    if (!overlay || !player || !map || !camera)
        return { dispose() {}, open: () => null, close: () => false }

    const furnaces = new Furnaces()
    const view = new FurnaceView({ inventory: player.inventory, player })
    overlay.add(view)

    const persist = typeof worldId === "string" && worldId !== "" && worldId !== "debug"
    const key = persist ? `mcp.world.furnaces.${worldId}` : null
    /** @type {Map<string, number>} */
    const seenRevisions = new Map()
    let saveTimer = null
    let rightWasDown = false

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === "object" ? data : { furnaces: {} },
            },
            validate: value => value && typeof value === "object" ? null
                : new Error("estado del horno inválido"),
        })
        // Versión futura: tratar como vacío (writeVersioned protege al escribir).
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        const entries = saved?.furnaces
        if (entries && typeof entries === "object") {
            for (const [coord, record] of Object.entries(entries)) {
                const [x, y] = String(coord).split(",").map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y) ||
                    !record || typeof record !== "object")
                    continue
                // El estado huérfano (bloque ya roto, p. ej. roto con la
                // bolsa llena) SÍ se restaura: purgeBroken lo entregará o
                // lo conservará. Descartarlo aquí perdía el contenido al
                // recargar aunque save() lo hubiera serializado.
                const furnace = furnaces.at(x, y)
                // Restore SIN pérdida (cons2-B): entrada/combustible/salida se
                // conservan como datos por id aunque su receta/combustible ya
                // no exista (mod desactivado al recargar). Antes, un input no
                // fundible o un fuel no reconocido se descartaban aquí y el
                // ítem desaparecía; la salida de mod off se transmutaba a
                // empanadillas. Con el mod de vuelta, todo vuelve a ser usable;
                // roto el horno, purgeBroken entrega por id el fantasma.
                const inputType = resolveGraphic(record.input?.id) ?? blockForId(record.input?.id)
                const inputAmount = clampAmount(record.input?.amount)
                if (inputType && idOf(inputType) !== "air" && inputAmount > 0) {
                    furnace.inputType = inputType
                    furnace.inputAmount = inputAmount
                }
                const fuelType = resolveGraphic(record.fuel?.id) ?? blockForId(record.fuel?.id)
                const fuelAmount = clampAmount(record.fuel?.amount)
                if (fuelType && idOf(fuelType) !== "air" && fuelAmount > 0) {
                    furnace.fuelType = fuelType
                    furnace.fuelAmount = fuelAmount
                }
                // Formato nuevo: {id, amount}; legacy: número (empanadillas).
                if (record.output && typeof record.output === "object") {
                    furnace.outputAmount = clampAmount(record.output.amount)
                    furnace.outputType = resolveGraphic(record.output.id)
                        ?? blockForId(record.output.id) ?? BLOCKS.empanadillas
                } else {
                    furnace.outputAmount = clampAmount(record.output)
                    if (furnace.outputAmount > 0)
                        furnace.outputType = BLOCKS.empanadillas
                }
                furnace.burnTime = Math.max(0, Math.min(600, Number(record.burnTime) || 0))
                furnace.burnTotal = Math.max(0, Math.min(600, Number(record.burnTotal) || 0))
                furnace.cookTime = Math.max(0, Math.min(COOK_TIME * 10,
                    Number(record.cookTime) || 0))
                if (Number(record.cookTotal) > 0)
                    furnace.cookTotal = Math.min(COOK_TIME * 10, Number(record.cookTotal))
                furnace.bump()
            }
        }
    }

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        const snapshots = {}
        for (const [coord, furnace] of furnaces.byKey) {
            if (!furnace.inputAmount && !furnace.fuelAmount &&
                !furnace.outputAmount && furnace.burnTime <= 0)
                continue
            snapshots[coord] = {
                input: furnace.inputAmount
                    ? { id: idOf(furnace.inputType), amount: furnace.inputAmount }
                    : null,
                fuel: furnace.fuelAmount
                    ? { id: idOf(furnace.fuelType), amount: furnace.fuelAmount }
                    : null,
                output: furnace.outputAmount
                    ? { id: idOf(furnace.outputType) ?? "empanadillas", amount: furnace.outputAmount }
                    : 0,
                burnTime: furnace.burnTime,
                burnTotal: furnace.burnTotal,
                cookTime: furnace.cookTime,
                cookTotal: furnace.cookTotal,
            }
        }
        return writeVersioned(key, 1, { furnaces: snapshots, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }
    const trackRevisions = () => {
        let changed = false
        for (const [coord, furnace] of furnaces.byKey) {
            if (seenRevisions.get(coord) !== furnace.revision) {
                seenRevisions.set(coord, furnace.revision)
                changed = true
            }
        }
        for (const coord of seenRevisions.keys()) {
            if (!furnaces.byKey.has(coord)) {
                seenRevisions.delete(coord)
                changed = true
            }
        }
        if (changed)
            scheduleSave()
    }

    /** Entrega lo que quepa y devuelve cuántas unidades entraron. */
    const give = (type, amount) => {
        if (!type || idOf(type) === "air" || amount <= 0)
            return 0
        const inv = player.inventory
        let delivered = 0
        for (let i = 0; i < amount; i++) {
            if (!inv?.add_item?.(type))
                break
            delivered++
        }
        return delivered
    }

    /**
     * Si el bloque ya no es un horno, devuelve el contenido y borra el estado.
     * Lo que NO quepa en la bolsa se queda en la ranura del horno huérfano y
     * se reintenta cada frame: nunca se purga contenido no entregado.
     */
    const purgeBroken = () => {
        const broken = []
        for (const furnace of furnaces.byKey.values()) {
            // Sin `new Cord` por frame: getXY por coordenada, como el bucle
            // de update de este mismo hook (fallback a objeto plano solo en
            // stubs de arnés sin getXY).
            const block = typeof map.getXY === "function"
                ? map.getXY(furnace.x, furnace.y)
                : map.get({ x: furnace.x, y: furnace.y })
            if (idOf(block) === "horno")
                continue
            broken.push(furnace)
        }
        for (const furnace of broken) {
            const inDelivered = give(furnace.inputType, furnace.inputAmount)
            furnace.inputAmount -= inDelivered
            if (furnace.inputAmount <= 0) {
                furnace.inputAmount = 0
                furnace.inputType = null
            }
            const fuelDelivered = give(furnace.fuelType, furnace.fuelAmount)
            furnace.fuelAmount -= fuelDelivered
            if (furnace.fuelAmount <= 0) {
                furnace.fuelAmount = 0
                furnace.fuelType = null
            }
            const outType = furnace.outputType ?? BLOCKS.empanadillas
            const outDelivered = give(outType, furnace.outputAmount)
            furnace.outputAmount -= outDelivered
            if (furnace.outputAmount <= 0) {
                furnace.outputAmount = 0
                furnace.outputType = null
            }
            if (view.furnace === furnace)
                view.hide()
            if (!furnace.inputAmount && !furnace.fuelAmount && !furnace.outputAmount)
                furnaces.remove(furnace.x, furnace.y)
        }
        if (broken.length) {
            overlay.invalidate?.()
            scheduleSave()
        }
        return broken.length
    }

    const open = (x, y) => {
        const furnace = furnaces.at(x, y)
        view.open(furnace)
        overlay.invalidate?.()
        return furnace
    }
    const close = () => {
        view.hide()
        overlay.invalidate?.()
        return true
    }

    // §16 (Etapa V-B): fantasmas visuales — al cambiar los registros se
    // re-resuelven input/fuel/output a gráfico real (patrón
    // unlinkGhostRefresh de game-shell) sin tocar cantidades. Solo
    // gráfico REAL (BLOCKS/ITEMS), nunca un placeholder nuevo.
    const refreshGhosts = () => {
        let changedAny = false
        for (const furnace of furnaces.byKey.values()) {
            let changed = false
            for (const field of ["inputType", "fuelType", "outputType"]) {
                const current = furnace[field]
                const id = current ? idOf(current) : null
                if (!id || id === "air")
                    continue
                const resolved = BLOCKS[id] ?? ITEMS[id] ?? null
                if (resolved && resolved !== current) {
                    furnace[field] = resolved
                    changed = true
                }
            }
            if (changed) {
                furnace.bump()
                changedAny = true
                if (view.furnace === furnace)
                    view.refresh?.()
            }
        }
        if (changedAny)
            overlay.invalidate?.()
    }
    const unlinkGhosts = onChange(() => refreshGhosts())

    const hook = ctx => {
        if (ctx.phase !== "after")
            return
        // Cocina también con el menú cerrado, pero SOLO los hornos cuyo
        // bloque sigue en el map: un huérfano restaurado queda congelado
        // (no transforma ni quema) hasta que purgeBroken lo entregue.
        const dt = ctx.dt ?? 0
        if (dt > 0) {
            for (const furnace of furnaces.byKey.values()) {
                const block = typeof map.getXY === 'function'
                    ? map.getXY(furnace.x, furnace.y)
                    : map.get(new Cord(furnace.x, furnace.y))
                if (idOf(block) === "horno")
                    furnace.update(dt)
            }
        }
        purgeBroken()
        trackRevisions()

        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            const block = selected && ctx.map?.get(new Cord(selected.x, selected.y))
            if (idOf(block) === "horno")
                open(selected.x, selected.y)
        }
        rightWasDown = down
    }
    addHook("frame", hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    document.addEventListener("visibilitychange", onVisibility)
    globalThis.addEventListener?.("pagehide", onPageHide)

    return {
        furnaces,
        view,
        open,
        close,
        at: (x, y) => furnaces.at(x, y),
        state: () => view.furnace,
        save,
        get isOpen() { return view.isOpen },
        dispose() {
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            try { unlinkGhosts?.() } catch {}
            removeHook("frame", hook)
            document.removeEventListener("visibilitychange", onVisibility)
            globalThis.removeEventListener?.("pagehide", onPageHide)
            view.dispose?.()
            overlay.views = (overlay.views ?? []).filter(v => v !== view)
            overlay.invalidate?.()
        },
    }
}

export default installFurnace
