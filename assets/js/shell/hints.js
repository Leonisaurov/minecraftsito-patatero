"use strict"

/**
 * Host de pistas contextuales (Etapa V.6, frente B). Puente entre los eventos
 * reales del juego y las reglas puras de `game/hints.js`; dueño de la vista
 * (`ui/HintBanner.js`) y de la clave `mcp.world.hints.<id>` vía storage.js.
 *
 * No modifica la modalidad: la banda va en `camera.ui`, no en el overlay, no
 * tiene on_click y se oculta cuando `__game.isUiBlocking()` es cierto.
 */
import { addHook, removeHook } from "../mods/api.js"
import { createHintEngine } from "../game/hints.js"
import { HintBanner } from "../ui/HintBanner.js"
import { idOf } from "../game/blocks.js"
import { registerSchema, readVersioned, writeVersioned } from "./storage.js"
import { settings } from "./worlds.js"

const SAMPLE_MS = 420
const HINT_KEY = id => `mcp.world.hints.${id}`

export function installHints({ camera, player, map, worldId = null } = {}) {
    if (!camera)
        return { dispose() {}, show() { return false }, state: () => ({ enabled: false }) }

    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? HINT_KEY(worldId) : null
    const seen = new Set()
    let enabled = settings?.get?.()?.hints !== false
    let saveTimer = null

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => data && typeof data === 'object'
                    ? { seen: Array.isArray(data.seen) ? data.seen : Object.keys(data.seen ?? {}) }
                    : { seen: [] },
            },
            validate: value => value && Array.isArray(value.seen) ? null
                : new Error('pistas vistas inválidas'),
        })
        const loaded = readVersioned(key)
        if (loaded.status !== 'future' && loaded.status !== 'corrupt' && Array.isArray(loaded.value?.seen))
            for (const id of loaded.value.seen)
                if (typeof id === 'string')
                    seen.add(id)
    }

    const view = new HintBanner()
    view.resize?.()
    if (Array.isArray(camera.ui))
        camera.ui.push(view)

    const save = () => {
        saveTimer = null
        if (!persist)
            return false
        return writeVersioned(key, 1, { seen: [...seen], updatedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 400)
    }

    const engine = createHintEngine({ isSeen: id => seen.has(id) })

    const present = hint => {
        if (!hint || !enabled)
            return false
        seen.add(hint.id)
        scheduleSave()
        view.show(hint.text, hint.id)
        return true
    }

    const onBreak = ctx => {
        if (ctx?.phase != null && ctx.phase !== 'after')
            return
        const id = idOf(ctx?.blockId)
        if (!id)
            return
        present(engine.observe('break', { blockId: id }))
    }
    const onPlace = ctx => {
        if (ctx?.phase != null && ctx.phase !== 'after')
            return
        const id = idOf(ctx?.blockId)
        if (!id)
            return
        present(engine.observe('place', { blockId: id }))
    }

    const countIds = () => {
        const counts = {}
        try {
            for (const row of (player?.inventory?.data ?? []))
                for (const entry of (row ?? [])) {
                    const id = idOf(entry?.type)
                    if (id && id !== 'air' && entry.amount > 0)
                        counts[id] = (counts[id] ?? 0) + entry.amount
                }
        } catch {}
        return counts
    }

    const nearNpc = () => {
        try {
            const list = globalThis.__game?.shell?.entities?.list?.() ?? []
            const p = player?.position
            if (!p)
                return false
            const pcx = p.x + (player.size?.x ?? 1) / 2
            const pcy = p.y + (player.size?.y ?? 1) / 2
            for (const inst of list) {
                if (!inst || !(inst.health > 0))
                    continue
                if (!String(inst.typeId ?? '').startsWith('patatero'))
                    continue
                if (Math.hypot(inst.x - pcx, inst.y - pcy) <= 4)
                    return true
            }
        } catch {}
        return false
    }

    let lastSampleAt = -Infinity
    const onFrame = ctx => {
        if (ctx?.phase !== 'after')
            return
        view.update(typeof ctx.dt === 'number' ? ctx.dt * 1000 : 16)
        const now = Date.now()
        if (now - lastSampleAt < SAMPLE_MS)
            return
        lastSampleAt = now
        const shell = globalThis.__game?.shell
        present(engine.observe('state', {
            counts: countIds(),
            workbenchPlaced: !!shell?.workbench?.isOpen || !!shell?.workbench?.at?.(),
            furnacePlaced: !!shell?.furnace?.isOpen || !!shell?.furnace?.at?.(),
            chestPlaced: !!shell?.chest?.isOpen,
            workbenchOpen: !!shell?.workbench?.isOpen,
            nearNpc: nearNpc(),
        }))
    }

    addHook('block:break:after', onBreak)
    addHook('block:place:after', onPlace)
    addHook('frame', onFrame)

    const facade = {
        view,
        get enabled() { return enabled },
        setEnabled(value) {
            enabled = value !== false
            if (!enabled)
                view.dismiss()
            return enabled
        },
        get isVisible() { return view.visibility === 'VISIBLE' && view.alpha > 0 },
        isSeen: id => seen.has(id),
        seen: () => [...seen],
        show: hint => present(typeof hint === 'string' ? { id: 'custom', text: hint } : hint),
        dismiss: () => view.dismiss(),
        save,
        state: () => ({
            enabled, worldId, persistent: persist,
            visible: facade.isVisible,
            hintId: view.hintId, text: view.text,
            seen: [...seen],
        }),
        dispose() {
            removeHook('block:break:after', onBreak)
            removeHook('block:place:after', onPlace)
            removeHook('frame', onFrame)
            if (saveTimer != null) {
                clearTimeout(saveTimer)
                save()
            }
            const index = Array.isArray(camera.ui) ? camera.ui.indexOf(view) : -1
            if (index >= 0)
                camera.ui.splice(index, 1)
            view.dispose?.()
        },
    }
    try {
        const shell = globalThis.__game?.shell
        if (shell && !shell.hints)
            shell.hints = facade
    } catch {}
    return facade
}

export default installHints
