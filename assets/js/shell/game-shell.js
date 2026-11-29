"use strict"

// Punto de enganche único: game.js solo añade una importación y una llamada
// installShell({ map, player, world, camera, seed, worldId }).
import { worlds, settings } from './worlds.js'
import { edits } from './edits.js'
import { createCommands, bridgeApi } from './commands.js'
import { installConsole } from './console.js'
import { installTouchControls, clear_pressed } from './controls.js'
import { api as modApi } from '../mods/api.js'
import { applyAssets, installAssetsBridge } from '../mods/assets-bridge.js'

const SHELL = Symbol.for('mcp.shell.installed')

function fallbackOverlay() {
    return {
        viewport: { w: globalThis.innerWidth ?? 1280, h: globalThis.innerHeight ?? 720 },
        add() {},
        invalidate() {},
        tick() {},
        resize() {},
        click() { return false },
    }
}

/** Crea camera.overlay con ViewRoot de ui/ sin editar game/camera.js. */
export async function createOverlay(camera) {
    for (const specifier of ['../ui/ViewRoot.js', '../view/core.js']) {
        let module = null
        try { module = await import(specifier) } catch {}
        const ViewRoot = module?.ViewRoot ?? module?.default
        if (typeof ViewRoot !== 'function')
            continue
        try {
            const overlay = new ViewRoot({})
            overlay.resize?.(document.querySelector('canvas'))
            return overlay
        } catch (error) {
            console.warn('[shell] ViewRoot no disponible:', error?.message ?? error)
        }
    }
    return fallbackOverlay()
}

/** Dibuja el overlay tras el frame del juego; respeta un draw_overlay propio. */
export function attachOverlayDraw(camera) {
    const original = typeof camera.draw === 'function' ? camera.draw.bind(camera) : null
    camera.draw = function (...args) {
        const result = original ? original(...args) : undefined
        const overlay = camera.overlay
        try {
            if (typeof camera.draw_overlay === 'function')
                camera.draw_overlay()
            else if (overlay && typeof overlay.tick === 'function')
                overlay.tick()
        } catch (error) {
            if (!camera.__overlayWarned) {
                camera.__overlayWarned = true
                console.warn('[shell] overlay draw:', error?.message ?? error)
            }
        }
        return result
    }
    return () => { if (camera.draw !== undefined) camera.draw = original ?? camera.draw }
}

/** Asegura un mundo persistente con la semilla de la sesión actual. */
function ensureWorld(worldId, seed) {
    if (worldId && worlds.get(worldId))
        return worldId
    let id = worlds.create(`Mundo ${seed}`.slice(0, 24))
    if (!id)
        return null
    try {
        const key = 'mcp.worlds.v1'
        const state = JSON.parse(globalThis.localStorage?.getItem(key) ?? '{}')
        const entry = Array.isArray(state.worlds)
            ? state.worlds.find(world => world?.id === id) : null
        if (entry) {
            entry.seed = seed
            globalThis.localStorage.setItem(key, JSON.stringify(state))
        }
    } catch {}
    return id
}

/**
 * Instala mods, mundos, ediciones, consola y táctil sobre la base del usuario.
 * No modifica game.js, canvas.js, inputs.js ni ui/.
 */
export async function installShell(options = {}) {
    const { map, player, world, camera } = options
    if (!map || !camera || !world)
        throw new TypeError('installShell necesita map, world y camera')
    if (world[SHELL])
        return world[SHELL]

    const seed = options.seed ?? 'sample-world'
    // boot.js exporta sus utilidades, pero el bridge con whenReady vive en
    // window.__mods; importarlo primero garantiza que exista en cualquier orden.
    if (!globalThis.__mods)
        await import('../mods/boot.js')
    const boot = globalThis.__mods
    // whenReady es la promesa de carga, no una función.
    await boot?.whenReady
    const disposeAssets = installAssetsBridge()
    applyAssets()

    const fromUrl = new URLSearchParams(globalThis.location?.search ?? '').get('world')
    const worldId = ensureWorld(options.worldId ?? fromUrl ?? worlds.last(), seed)
    if (worldId)
        worlds.play(worldId)
    const meta = worldId ? worlds.get(worldId) : null
    const detachEdits = edits.attach(map, worldId, meta)

    world.map ??= map
    world.player ??= player
    world.camera ??= camera
    const overlay = await createOverlay(camera)
    camera.overlay = overlay
    // No se mete en camera.ui: Camera.draw() espera layouts con draw(). El
    // overlay se acopla envolviendo resize/click y el dibujo se hace aparte.
    const originalResize = camera.resize?.bind(camera)
    if (originalResize) {
        camera.resize = function (canvas) {
            const result = originalResize(canvas)
            try { overlay.resize?.(canvas) } catch {}
            return result
        }
    }
    const originalClick = camera.click?.bind(camera)
    if (originalClick) {
        camera.click = function (cord) {
            try {
                if (typeof overlay.click === 'function' && overlay.click(cord))
                    return true
            } catch {}
            return originalClick(cord)
        }
    }
    attachOverlayDraw(camera)

    let consoleFacade = null
    try {
        consoleFacade = await installConsole(world, {
            seed, worldId, api: modApi, mods: boot.loader ?? options.mods,
            map, player, camera, inventory: player?.inventory ?? null,
        })
    } catch (error) {
        console.warn('[shell] consola no instalada:', error?.message ?? error)
    }
    const commands = consoleFacade?.commands ?? createCommands({
        world, map, player, camera, seed, worldId,
        api: modApi, mods: boot.loader ?? options.mods,
        inventory: player?.inventory ?? null,
    })
    bridgeApi(commands, modApi)
    if (!consoleFacade)
        globalThis.__commands = commands

    const disposeTouch = installTouchControls({ mode: settings.get().touch })

    globalThis.__world = { map, player, world, camera, seed, worldId }
    globalThis.__worlds = worlds
    globalThis.__settings = settings
    globalThis.__edits = {
        worldId, map,
        attach: (target = map, id = worldId, info = meta) => edits.attach(target, id, info),
        save: (target = map, id = worldId, info = worlds.get(id)) => edits.save(target, id, info),
        load: (id = worldId, info = meta) => edits.load(id, info),
        clear: (id = worldId) => edits.clear(id),
        cancel: (id = worldId) => edits.cancel(id),
        stats: (id = worldId) => edits.stats(id),
        reset: () => edits.reset(map, worldId),
        detach: detachEdits,
    }
    globalThis.__mods = boot
    if (!globalThis.__game)
        globalThis.__game = { map, player, world, camera, seed, worldId, shell: null }

    const facade = {
        installed: true,
        worldId,
        seed,
        world,
        map,
        player,
        camera,
        overlay,
        commands,
        console: consoleFacade,
        mods: boot,
        get isOpen() { return !!consoleFacade?.isOpen },
        openConsole: () => consoleFacade?.open(),
        closeConsole: () => consoleFacade?.close(),
        clearPressed: clear_pressed,
        dispose() {
            disposeTouch()
            disposeAssets()
            detachEdits()
            consoleFacade?.dispose?.()
            if (world[SHELL] === facade)
                delete world[SHELL]
        },
    }
    if (globalThis.__game?.shell === null)
        globalThis.__game.shell = facade
    world[SHELL] = facade
    return facade
}

export default installShell
