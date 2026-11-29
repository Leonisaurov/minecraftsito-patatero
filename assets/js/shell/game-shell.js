"use strict"

// Punto de enganche único: game.js solo añade una importación y una llamada
// installShell({ map, player, world, camera, seed, worldId }).
import { worlds, settings } from './worlds.js'
import { edits } from './edits.js'
import { createCommands, bridgeApi } from './commands.js'
import { installConsole } from './console.js'
import { installTouchControls, clear_pressed } from './controls.js'
import { ViewRoot } from '../ui/ViewRoot.js'
import { api as modApi, getRegistries, onChange } from '../mods/api.js'
import { applyAssets, installAssetsBridge } from '../mods/assets-bridge.js'
import { publishGlobals, lookup, clearGlobals } from './globals.js'

const SHELL = Symbol.for('mcp.shell.installed')

/** Crea camera.overlay con la raíz real de ui/ sin editar game/camera.js. */
export function createOverlay(camera) {
    const overlay = new ViewRoot({})
    overlay.resize?.(document.querySelector('canvas'))
    return overlay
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
    const id = worlds.create(`Mundo ${seed}`.slice(0, 24))
    if (!id)
        return null
    // La semilla la escribe el dueño de la clave, no este módulo.
    worlds.setSeed(id, seed)
    return id
}

/**
 * Resuelve de forma idempotente el mundo de la partida antes de crear el Map.
 * La semilla guardada en el mundo manda: así `?world=<id>` regenera el terreno
 * con la semilla de ese mundo y no con la de la sesión. Llamarlo dos veces con
 * el mismo `worldId` devuelve el mismo mundo y la misma semilla, sin crear un
 * duplicado; por eso game.js y installShell pueden compartirlo.
 *
 * @param {string} seed semilla de reserva cuando no hay mundo previo.
 * @param {string|null} worldId mundo explícito (game.js ya lo resolvió).
 * @returns {{worldId: string|null, meta: object|null, seed: string}}
 */
export function resolveWorld(seed, worldId = null) {
    const fallbackSeed = typeof seed === 'string' && seed ? seed : 'sample-world'
    const fromUrl = new URLSearchParams(globalThis.location?.search ?? '').get('world')
    const candidate = worldId ?? fromUrl ?? worlds.last()
    let id = typeof candidate === 'string' && candidate ? candidate : null
    let meta = id ? worlds.get(id) : null
    if (!meta)
        id = ensureWorld(id, fallbackSeed)
    if (id) {
        worlds.play(id)
        meta = worlds.get(id)
    }
    const effectiveSeed = meta?.seed || fallbackSeed
    return { worldId: id ?? null, meta: meta ?? null, seed: String(effectiveSeed) }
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

    let commands = null
    // edits.js avisa aquí; la consola puede no existir todavía al hacer attach.
    const editsLog = line => { try { commands?.pushLog?.(line) } catch {} }

    const fallbackSeed = options.seed ?? 'sample-world'
    // boot.js exporta sus utilidades, pero el bridge con whenReady vive en
    // __mods; importarlo primero garantiza que exista en cualquier orden.
    if (!lookup('__mods'))
        await import('../mods/boot.js')
    const boot = lookup('__mods')
    // whenReady es la promesa de carga, no una función.
    await boot?.whenReady
    const disposeAssets = installAssetsBridge()
    applyAssets()

    // game.js ya resolvió mundo/semilla antes de construir el Map; repetir la
    // misma resolución aquí es idempotente y evita crear un mundo duplicado.
    const resolved = resolveWorld(fallbackSeed, options.worldId)
    const { worldId, meta } = resolved
    const seed = resolved.seed

    world.map ??= map
    world.player ??= player
    world.camera ??= camera

    // Un mod puede grabar un generador de mundo. Se enlaza al Map UNA sola vez
    // (map.js no importa api.js) y se avisa a los hooks con un único evento
    // 'world:generate', no una notificación por tesela. Si el generador cambia
    // en caliente se reenlaza y se devuelve al jugador a un punto despejado.
    let firstLink = true
    const linkGenerator = () => {
        const active = modApi.getActiveGenerator()
        map.setGenerator(active.fn, active.name, getRegistries().blocks)
        modApi.notify('world:generate', {
            map, seed, worldId, generator: active.name, version: active.version,
        })
        if (!firstLink)
            world.respawn?.()
        firstLink = false
        return active
    }
    linkGenerator()
    const unlinkGeneration = onChange((_registry, event = {}) => {
        if (event.type === 'generation')
            linkGenerator()
    })

    const detachEdits = edits.attach(map, worldId, meta, editsLog)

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
    commands = consoleFacade?.commands ?? createCommands({
        world, map, player, camera, seed, worldId,
        api: modApi, mods: boot.loader ?? options.mods,
        inventory: player?.inventory ?? null,
    })
    bridgeApi(commands, modApi)

    // El parámetro de URL manda sobre la preferencia guardada (útil para
    // probar y para forzar la UI táctil en escritorio o desactivarla en móvil).
    const touchParam = new URLSearchParams(location.search).get('touch')
    const touchMode = touchParam === '1' ? 'on'
        : touchParam === '0' ? 'off'
            : settings.get().touch
    const disposeTouch = installTouchControls({ mode: touchMode })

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
        // Enganche opcional: attachOverlayDraw ya lo llama tras camera.draw().
        // Si el orquestador prefiere hacerlo desde camera.draw, basta con
        // `lookup('__game.shell')?.drawOverlay?.()` al final de ese método.
        drawOverlay: () => overlay.tick(),
        clearPressed: clear_pressed,
        dispose() {
            disposeTouch()
            disposeAssets()
            unlinkGeneration()
            detachEdits()
            consoleFacade?.dispose?.()
            overlay.dispose?.()
            // Sólo lo publicado por el shell; el hook de game.js permanece.
            clearGlobals(facade)
            if (world[SHELL] === facade)
                delete world[SHELL]
        },
    }

    // Un único dueño publica los aliases de la partida. La facade viva va en
    // el slot `shell` del hook de depuración, que no se sustituye.
    const globalsToPublish = {
        __world: { map, player, world, camera, seed, worldId },
        __worlds: worlds,
        __settings: settings,
        __edits: {
            worldId, map,
            attach: (target = map, id = worldId, info = meta, log = editsLog) =>
                edits.attach(target, id, info, log),
            save: (target = map, id = worldId, info = worlds.get(id)) => edits.save(target, id, info),
            load: (id = worldId, info = meta) => edits.load(id, info),
            clear: (id = worldId) => edits.clear(id),
            cancel: (id = worldId) => edits.cancel(id),
            stats: (id = worldId) => edits.stats(id),
            reset: () => edits.reset(map, worldId),
            detach: detachEdits,
        },
        __mods: boot,
        '__game.shell': facade,
    }
    // Con consola instalada, console.js es el dueño de __commands (su facade).
    if (!consoleFacade)
        globalsToPublish.__commands = commands
    publishGlobals(globalsToPublish, facade)

    world[SHELL] = facade
    return facade
}

export default installShell
