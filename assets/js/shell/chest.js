"use strict"

/**
 * Cofre vanilla: instala el menú en el overlay y lo abre con clic derecho
 * sobre el bloque `cofre` (patrón `shell/furnace.js`). El estado vive por
 * coordenada y se persiste por mundo en `mcp.world.chests.<id>` (el mundo
 * `debug` es efímero y no se guarda). Romper el cofre exige que todo el
 * contenido quepa en la bolsa: lo comprueba `player.do(ATTACK)` vía
 * `canBreak`/`takeAll` de esta facade.
 */
import { addHook, onChange, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { idOf } from "../game/blocks.js"
import { Chests, chestFitsInInventory } from "../game/chest.js"
import { ChestView } from "../ui/ChestView.js"
import { Cord } from "../ui/measures/cord.js"
import { blockForId } from "./edits.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

// ITEMS primero junto a BLOCKS: sin esto, un ítem puro (stick, carbon) se
// restauraba como fantasma con textura de hierba aunque su gráfico real
// existiera. Id de mod desactivado → fantasma de blockForId con su id:
// el dato se conserva y purgeBroken/takeAll lo entregan por id.
const typeForId = id => BLOCKS[id] ?? ITEMS[id] ?? blockForId(id)

export function installChest(world, {
    overlay, player, map, camera, worldId = null,
} = {}) {
    if (!overlay || !player || !map || !camera)
        return { dispose() {}, open: () => null, close: () => false }

    const chests = new Chests()
    let saveTimer = null
    const persist = typeof worldId === "string" && worldId !== "" && worldId !== "debug"
    const key = persist ? `mcp.world.chests.${worldId}` : null

    const view = new ChestView({
        inventory: player.inventory, player,
        onChange: () => scheduleSave(),
    })
    overlay.add(view)

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === "object" ? data : { chests: {} },
            },
            validate: value => value && typeof value === "object" ? null
                : new Error("estado del cofre inválido"),
        })
        // Versión futura: tratar como vacío (writeVersioned protege al escribir).
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        const entries = saved?.chests
        if (entries && typeof entries === "object") {
            for (const [coord, slots] of Object.entries(entries)) {
                const [x, y] = String(coord).split(",").map(Number)
                if (!Number.isFinite(x) || !Number.isFinite(y))
                    continue
                // El estado huérfano (bloque ya roto, p. ej. roto con la
                // bolsa llena) SÍ se restaura: purgeBroken lo entregará o
                // lo conservará. Descartarlo aquí perdía el contenido al
                // recargar aunque save() lo hubiera serializado.
                chests.getOrCreate(x, y).deserialize(slots, typeForId)
            }
        }
    }

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        return writeVersioned(key, 1, { chests: chests.serialize(idOf), savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    const open = (x, y) => {
        const chest = chests.getOrCreate(x, y)
        view.open(chest)
        overlay.invalidate?.()
        return chest
    }
    const close = () => {
        view.hide()
        overlay.invalidate?.()
        return true
    }

    /** ¿Puede romperse el cofre de (x,y) entregando contenido + cofre? */
    const canBreak = (x, y, inventory = player.inventory) => {
        const chest = chests.get(Math.floor(x), Math.floor(y))
        if (!chest)
            return inventory?.canFit?.(BLOCKS.cofre, 1) ?? false
        return chestFitsInInventory(chest, inventory, { type: BLOCKS.cofre, amount: 1 })
    }

    /**
     * Entrega ranura a ranura lo que quepa en la bolsa. Lo no entregado
     * PERMANECE en su ranura (nunca se descarta); la entrada del cofre
     * solo se borra cuando queda vacío, igual que `purgeBroken`.
     * Devuelve lo entregado ({type, amount} por ranura).
     */
    const takeAll = (x, y) => {
        const chest = chests.get(Math.floor(x), Math.floor(y))
        if (!chest)
            return []
        const delivered = []
        for (let i = 0; i < chest.slots.length; i++) {
            const slot = chest.slots[i]
            if (!slot || slot.amount <= 0)
                continue
            const added = player.inventory?.add_item?.(slot.type, slot.amount,
                { durability: slot.durability }) ?? 0
            slot.amount -= added
            if (slot.amount <= 0)
                chest.slots[i] = null
            if (added > 0)
                delivered.push(slot.durability != null
                    ? { type: slot.type, amount: added, durability: slot.durability }
                    : { type: slot.type, amount: added })
        }
        if (chest.isEmpty) {
            chests.remove(chest.x, chest.y)
            if (view.chest === chest)
                view.hide()
        } else if (view.chest === chest) {
            view.refresh?.()
        }
        scheduleSave()
        overlay.invalidate?.()
        return delivered
    }

    /**
     * Si el bloque ya no es un cofre (p. ej. /set), entrega lo que quepa;
     * lo que no quepa se queda en el estado huérfano y se reintenta.
     */
    const purgeBroken = () => {
        let touched = false
        for (const chest of [...chests.byKey.values()]) {
            // Sin `new Cord` por frame (getXY por coordenada; objeto plano
            // solo en stubs sin getXY), espejo del fix del horno.
            const block = typeof map.getXY === "function"
                ? map.getXY(chest.x, chest.y)
                : map.get({ x: chest.x, y: chest.y })
            if (idOf(block) === "cofre")
                continue
            touched = true
            // Por índice sobre las ranuras reales: contents() devuelve
            // copias, y descontar sobre la copia nunca limpiaba la ranura
            // (reentregaba lo mismo cada frame).
            for (let i = 0; i < chest.slots.length; i++) {
                const slot = chest.slots[i]
                if (!slot || slot.amount <= 0)
                    continue
                const added = player.inventory?.add_item?.(slot.type, slot.amount,
                    { durability: slot.durability }) ?? 0
                slot.amount -= added
                if (slot.amount <= 0)
                    chest.slots[i] = null
            }
            if (view.chest === chest)
                view.hide()
            if (chest.isEmpty)
                chests.remove(chest.x, chest.y)
        }
        if (touched) {
            overlay.invalidate?.()
            scheduleSave()
        }
    }

    // §16 (Etapa V-B): fantasmas visuales — al cambiar los registros se
    // re-resuelve entry.type a gráfico real (patrón unlinkGhostRefresh de
    // game-shell) sin tocar cantidades ni pilas. Solo gráfico REAL:
    // blockForId crearía un placeholder nuevo por llamada.
    const refreshGhosts = () => {
        let changedAny = false
        for (const chest of chests.byKey.values()) {
            let changed = false
            for (const slot of chest.slots) {
                if (!slot || !(slot.amount > 0))
                    continue
                const id = idOf(slot.type)
                if (!id || id === 'air')
                    continue
                const resolved = BLOCKS[id] ?? ITEMS[id] ?? null
                if (resolved && resolved !== slot.type) {
                    slot.type = resolved
                    changed = true
                }
            }
            if (changed) {
                chest.bump?.()
                changedAny = true
                if (view.chest === chest)
                    view.refresh?.()
            }
        }
        if (changedAny)
            overlay.invalidate?.()
    }
    const unlinkGhosts = onChange(() => refreshGhosts())

    let rightWasDown = false
    const hook = ctx => {
        if (ctx.phase !== "after")
            return
        purgeBroken()
        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            const block = selected && ctx.map?.get(new Cord(selected.x, selected.y))
            if (idOf(block) === "cofre")
                open(selected.x, selected.y)
        }
        rightWasDown = down
    }
    addHook("frame", hook)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    document.addEventListener("visibilitychange", onVisibility)
    globalThis.addEventListener?.("pagehide", onPageHide)

    const facade = {
        chests,
        view,
        open,
        close,
        at: (x, y) => chests.getOrCreate(x, y),
        state: () => view.chest,
        canBreak,
        takeAll,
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
    // Auto-publicación si el shell ya existe (el game-shell del orquestador
    // también asignará `shell.chest` al integrar).
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.chest)
            shell.chest = facade
    } catch {}
    return facade
}

export default installChest
