"use strict"

/**
 * Mesa de trabajo vanilla: instala `WorkbenchView` en el overlay y la abre
 * con clic derecho sobre el bloque `trabajo` (patrón `shell/furnace.js`).
 * La rejilla 3×3 NO persiste: al cerrar devuelve todo lo que haya a la
 * bolsa; si no cabe, el panel se queda abierto con aviso.
 */
import { addHook, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { idOf } from "../game/blocks.js"
import { WorkbenchView } from "../ui/WorkbenchView.js"
import { Cord } from "../ui/measures/cord.js"

/**
 * Stash de sesión de la rejilla: solo vive en memoria del módulo (sin
 * persistencia, igual que la propia rejilla). Si `dispose()` desmonta la
 * vista con la bolsa llena y quedan celdas sin devolver, se guardan aquí
 * y la siguiente instalación/apertura las restaura sin pisar celdas
 * ocupadas. Si se devuelve todo, el stash queda vacío. Un segundo
 * dispose de la misma facade re-guarda el mismo resto (reemplaza, no
 * duplica).
 */
let sessionStash = null

function stashCells(cells) {
    sessionStash = (cells ?? []).map(cell => cell && cell.amount > 0
        ? { type: cell.type, amount: cell.amount } : null)
    if (!sessionStash.some(Boolean))
        sessionStash = null
}

function restoreStash(view) {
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
        view.cells[i] = { type: stashed.type, amount: stashed.amount }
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
    restoreStash(view)
    let at = null
    let rightWasDown = false

    const open = (x, y) => {
        at = { x: Math.floor(x), y: Math.floor(y) }
        restoreStash(view)
        view.open()
        overlay.invalidate?.()
        return true
    }
    const close = () => {
        const closed = view.requestClose()
        overlay.invalidate?.()
        return closed
    }

    const hook = ctx => {
        if (ctx.phase !== "after")
            return
        // Si la mesa desaparece bajo el panel abierto, se cierra sin tocar
        // la rejilla: devolver lo que haya (best effort lo hace requestClose,
        // pero con el bloque roto no forzamos: queda en la vista sesión).
        const down = !!keys.mouseRight
        if (down && !rightWasDown &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            const block = selected && ctx.map?.get(new Cord(selected.x, selected.y))
            if (idOf(block) === "trabajo")
                open(selected.x, selected.y)
        }
        rightWasDown = down
    }
    addHook("frame", hook)

    const facade = {
        view,
        open,
        close,
        state: () => (view.isOpen ? { at, cells: view.cells } : null),
        at: () => at,
        get isOpen() { return view.isOpen },
        dispose() {
            removeHook("frame", hook)
            // Best effort: entrega a la bolsa lo que quepa antes de
            // desmontar; el resto va al stash de sesión para la siguiente
            // mesa (la vista se descarta en el teardown de game-shell).
            try { view.tryReturnAll?.() } catch {}
            stashCells(view.cells)
            view.hide()
            overlay.views = (overlay.views ?? []).filter(v => v !== view)
            overlay.invalidate?.()
        },
    }
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.workbench)
            shell.workbench = facade
    } catch {}
    return facade
}

export default installWorkbench
