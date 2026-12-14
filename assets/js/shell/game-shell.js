"use strict"

// Punto de enganche único: game.js solo añade una importación y una llamada
// installShell({ map, player, world, camera, seed, worldId }).
import { worlds, settings } from './worlds.js'
import { edits } from './edits.js'
import { BLOCKS as ASSET_BLOCKS, ITEMS as ASSET_ITEMS } from '../graphics/game_assets.js'
import { createCommands, bridgeApi, getWorldTime, setWorldTime } from './commands.js'
import { installConsole } from './console.js'
import { installTouchControls, clear_pressed } from './controls.js'
import { installCreative } from './creative.js'
import { installFurnace } from './furnace.js'
import { installWorkbench } from './workbench.js'
import { installChest } from './chest.js'
import { installEffects } from '../game/effects.js'
import { installEntities } from './entities.js'
import { registerVanillaAnimals } from '../game/vanilla-animals.js'
import { installSpawner } from './spawn.js'
import { installAudio } from '../game/audio.js'
import { installTime } from './time.js'
import { installFarms } from './farms.js'
import { installCircuits } from './circuits.js'
import { installAuto } from './auto.js'
import { installMachines } from './machines.js'
import { installLighting } from '../game/lighting.js'
import { installParticles } from '../game/particles.js'
import { installCommandBlock } from './command-block.js'
import { ViewRoot } from '../ui/ViewRoot.js'
import { api as modApi, getRegistries, onChange } from '../mods/api.js'
import { applyAssets, installAssetsBridge } from '../mods/assets-bridge.js'
import { publishGlobals, lookup, clearGlobals } from './globals.js'
import { installDebugWorld } from './debug-world.js'
import { installMechanisms } from './mechanisms.js'
import { installDemoWorlds, resolveDemoWorld } from './demo-worlds.js'
import { installEconomy } from './economy.js'
import { installSettlements } from './settlements.js'
import { registerInhabitants } from '../game/npcs.js'
import { installNpcs } from './npcs.js'
import { installStructures } from './structures.js'
import { installExploration } from './exploration.js'
import { openDialogFor } from '../ui/DialogView.js'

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
        try {
            camera.drawCrosshair?.()
        } catch (error) {
            if (!camera.__crosshairWarned) {
                camera.__crosshairWarned = true
                console.warn('[shell] crosshair draw:', error?.message ?? error)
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
    // Mundo de pruebas efímero: no se crea en localStorage ni contamina saves.
    if (candidate === 'debug')
        return {
            worldId: 'debug',
            meta: { id: 'debug', name: 'Depuración', seed: 'debug', mods: [], generator: 'default', genVersion: 1 },
            seed: 'debug',
        }
    // Mundos demo efímeros de la Etapa IV (?world=demo-*): tampoco se
    // crean en localStorage ni persisten (patrón debug).
    const demo = resolveDemoWorld(candidate)
    if (demo)
        return demo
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
    const { map, player, world, camera, survival } = options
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
    let prevGen = null
    const linkGenerator = () => {
        const active = modApi.getActiveGenerator()
        // Registrar un generador que no es el activo NO debe re-enlazar ni
        // vaciar la caché de terreno: setGenerator() limpia chunks y se
        // llevaba por delante los fixtures del mundo debug al activar un mod.
        const unchanged = prevGen && prevGen.fn === active.fn &&
            prevGen.name === active.name && prevGen.version === active.version
        if (!unchanged) {
            // Contrato único: ctx.registry es getRegistries() completo; los mods
            // leen ctx.registry.blocks.* (antes recibían sólo el mapa de bloques).
            map.setGenerator(active.fn, active.name, getRegistries())
            modApi.notify('world:generate', {
                map, seed, worldId, generator: active.name, version: active.version,
            })
        }
        // Un cambio real de generador devuelve al jugador a un punto despejado
        // (R5Q-01: registrar otro generador no debe respawnear).
        const changed = prevGen && !unchanged
        if (!firstLink && changed)
            world.respawn?.()
        firstLink = false
        prevGen = { fn: active.fn, name: active.name, version: active.version }
        return active
    }
    linkGenerator()
    const unlinkGeneration = onChange((_registry, event = {}) => {
        if (event.type === 'generation')
            linkGenerator()
    })

    // Fantasmas de bolsa (pendiente III): una entrada cuyo tipo era de un
    // mod apagado se restauró como placeholder sin imagen; al cambiar el
    // registro (reactivar el mod) se re-resuelve SOLO si ahora hay gráfico
    // real, y la bolsa se repinta con la revisión nueva. Sin resoluble, la
    // entrada queda intacta (id/cantidad/durabilidad se conservan).
    const unlinkGhostRefresh = onChange(() => {
        const inv = player.inventory
        if (!inv?.data)
            return
        let changed = false
        for (const row of inv.data) {
            for (const entry of row ?? []) {
                if (!entry || !(entry.amount > 0))
                    continue
                const id = entry.type?.id ?? entry.type?.name
                if (!id || id === 'air')
                    continue
                // Solo gráfico REAL: blockForId crearía un placeholder nuevo
                // por llamada (churn de identidad + bump en cada emit).
                let resolved = null
                try { resolved = ASSET_BLOCKS[id] ?? ASSET_ITEMS[id] ?? null } catch {}
                if (resolved && resolved !== entry.type) {
                    entry.type = resolved
                    changed = true
                }
            }
        }
        if (changed) {
            try { inv.bump?.() } catch {}
        }
    })

    const detachEdits = edits.attach(map, worldId, meta, editsLog)

    const overlay = await createOverlay(camera)
    camera.overlay = overlay
    // clearMod() retira los listeners del mod ANTES de emitir 'mod-disabled',
    // así que un mod no puede limpiar su propia vista. El shell (core) sí oye
    // el evento y retira las vistas que el mod marcó con `modOwner`.
    const unlinkModViews = onChange((_registry, event = {}) => {
        if (event.type !== 'mod-disabled' || !event.mod)
            return
        const stale = (overlay.views ?? []).filter(v => v?.modOwner === event.mod)
        if (!stale.length)
            return
        overlay.views = overlay.views.filter(view => !stale.includes(view))
        for (const view of stale)
            view.dispose?.()
        overlay.invalidate?.()
    })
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
    const restoreDraw = attachOverlayDraw(camera)

    let consoleFacade = null
    try {
        consoleFacade = await installConsole(world, {
            seed, worldId, api: modApi, mods: boot.loader ?? options.mods,
            map, player, camera, inventory: player?.inventory ?? null, survival,
        })
    } catch (error) {
        console.warn('[shell] consola no instalada:', error?.message ?? error)
    }
    commands = consoleFacade?.commands ?? createCommands({
        world, map, player, camera, seed, worldId,
        api: modApi, mods: boot.loader ?? options.mods,
        inventory: player?.inventory ?? null, survival,
    })
    bridgeApi(commands, modApi)

    // Mundo debug: terreno plano, horno y materiales listos para probar.
    installDebugWorld({ map, player, seed })

    // El parámetro de URL manda sobre la preferencia guardada (útil para
    // probar y para forzar la UI táctil en escritorio o desactivarla en móvil).
    const touchParam = new URLSearchParams(location.search).get('touch')
    const touchMode = touchParam === '1' ? 'on'
        : touchParam === '0' ? 'off'
            : settings.get().touch
    const disposeTouch = installTouchControls({ mode: touchMode })
    const creative = installCreative(world, { overlay, player })
    const furnace = installFurnace(world, { overlay, player, map, camera, worldId })
    const workbench = installWorkbench(world, { overlay, player, map, camera, worldId })
    const chest = installChest(world, { overlay, player, map, camera, worldId })
    const commandBlock = installCommandBlock({ map, player, camera, worldId, overlay, commands, world })
    const effects = installEffects()
    registerVanillaAnimals()
    registerInhabitants()
    const entities = installEntities({ map, world, camera, worldId, effects })
    const spawner = installSpawner({ map, world, camera, worldId, entities, effects })
    // Arnés: `?nofauna=1` desactiva la fauna natural (spawner y
    // comportamientos de animales) para que las pruebas de persistencia y de
    // progresión no vean llegar huevos de gallina entre dos medidas.
    const faunaPaused = new URLSearchParams(globalThis.location?.search ?? '').has('nofauna')
    if (faunaPaused) {
        try { spawner.tick = () => null } catch {}
    }
    // Etapa V-A: habitantes autónomos sobre el EntityHost (cerebro único
    // vía setNpcBrain; suspensión regional al host de entidades).
    const npcs = installNpcs({ map, world, camera, worldId, entities, player })
    const audio = installAudio({ settingsFacade: settings })
    const dayCycle = installTime({ worldId })
    const lighting = installLighting({ map, camera })
    const particles = installParticles({ map, camera, player })
    const farms = installFarms({ map, player, camera, world, worldId })
    // Etapa V-B: asentamientos + economía (se autopublican en shell;
    // resolveBuilderCtx de los demos los lee de __game.shell). van ANTES
    // de installDemoWorlds para que sus builders encuentren las facades.
    const settlements = installSettlements({ map, worldId, world, player, camera })
    const economy = installEconomy({ map, player, worldId, world, camera, overlay, entities, inventory: player.inventory })
    // Etapa V-C: estructuras deterministas (aldeas/POIs, sin tocar la
    // generación de terreno) + exploración/mapa + diálogo social.
    const structures = installStructures({ map, player, world, worldId, seed, npcs, settlements, chest })
    const exploration = installExploration({ map, player, worldId, overlay, structures, settlements })
    try {
        npcs.onDialogRequest = inst => openDialogFor(inst, { overlay, player, economy })
    } catch {}
    // Etapa IV-C: mecanismos físicos (resuelve circuits perezosamente por
    // tick a través de su facade; tolera cualquier orden de instalación) y
    // mundos demo efímeros ?world=demo-* (null fuera de esos mundos).
    const mechanisms = installMechanisms({ overlay, player, map, camera, world, worldId })
    // Etapa IV-A: host de circuitos (tick lógico 100 ms). El env de
    // sensores se alimenta de las facades reales; measureAt/adapterAt
    // miran auto/machines vía holder (rellenado justo tras instalarlos).
    const autoEnv = { auto: null, machines: null }
    const circuits = installCircuits({ map, player, camera, world, worldId, env: {
        lightAt: (x, y) => lighting.levelAt(x, y),
        // Fracción del ciclo 0..1 con módulo diario (getWorldTime crece
        // sin límite; sin módulo el sensor-hora quedaría saturado a 15).
        timePhase: () => (((getWorldTime() % 24000) + 24000) % 24000) / 24000,
        farms,
        // furnace.at es get-or-create: sin esta guarda el sensor-horno
        // leería un horno fantasma vacío en su propia tesela.
        furnaceAt: (x, y) => {
            const block = map.getXY?.(x, y)
            const id = block?.id ?? block?.name
            return id === 'horno' ? furnace.at(x, y) : null
        },
        entities,
        player,
        // measureAt devuelve undefined sin contenedor en la tesela: el
        // sensor-inventario usa ese hueco para mirar las vecinas (un 0
        // en la propia tesela lo cortocircuitaría). stateAt es lectura
        // pura (adapterAt de machines aseguraría estado fantasma).
        adapterAt: (x, y) => autoEnv.auto?.adapterAt?.(x, y) ?? autoEnv.machines?.stateAt?.(x, y)?.adapter ?? null,
        measureAt: (x, y) => {
            const adapter = autoEnv.auto?.adapterAt?.(x, y) ?? autoEnv.machines?.stateAt?.(x, y)?.adapter ?? null
            return adapter?.measure?.() ?? undefined
        },
        totalOfAt: (x, y, id) => autoEnv.auto?.adapterAt?.(x, y)?.totalOf?.(id)
            ?? autoEnv.machines?.adapterAt?.(x, y)?.totalOf?.(id) ?? 0,
    } })
    // Etapa IV-B: máquinas genéricas + transporte (tolvas/conductos).
    // auto lee la señal en vivo de __game.shell.circuits (facade ya
    // publicada abajo) y resuelve cofre/horno vía sus facades.
    const machines = installMachines({ map, player, camera, world, worldId, overlay, inventory: player.inventory })
    const auto = installAuto({ map, player, camera, world, worldId, overlay, chests: chest, furnaces: furnace, machines, farms, inventory: player.inventory })
    autoEnv.auto = auto
    autoEnv.machines = machines
    // Las demos se colocan AL FINAL: circuits/auto/machines se suscriben a
    // map.onSet al instalar y no hidrata bloques previos; colocar antes
    // dejaría sus fixtures sordos (sin nodos ni buffers registrados).
    const demoWorlds = installDemoWorlds({ map, player, seed, worldId, mechanisms,
        structures, npcs, economy, settlements, entities, farms, chest })

    // HUDs de mods (api.registerHud): create() debe devolver una vista con
    // draw(); se monta en camera.ui (patrón SurvivalHud) y se retira al
    // desactivar el mod. Sin draw() no se monta nada en el árbol de dibujo.
    const mountedHuds = new Map()
    const mountHud = entry => {
        if (!entry || mountedHuds.has(entry.id) || typeof entry.create !== 'function')
            return
        let view = null
        try { view = entry.create() } catch (error) {
            console.warn('[shell] hud de mod no creado:', entry.id, error?.message ?? error)
            return
        }
        if (!view || typeof view.draw !== 'function') {
            console.warn(`[shell] hud «${entry.id}» sin draw(): create() no devolvió una vista dibujable; no montado`)
            return
        }
        if (!Array.isArray(camera.ui))
            return
        // Contrato mínimo: solo draw() es obligatorio. resize/click se
        // completan con no-ops seguros (camera.ui los invoca si existen).
        if (typeof view.resize !== 'function')
            view.resize = () => {}
        if (typeof view.click !== 'function')
            view.click = () => false
        view.modOwner = entry.mod ?? null
        camera.ui.push(view)
        mountedHuds.set(entry.id, { view, mod: entry.mod ?? null })
    }
    const mountModHuds = () => {
        try {
            for (const entry of Object.values(getRegistries().huds ?? {}))
                mountHud(entry)
        } catch {}
    }
    mountModHuds()
    const unlinkModHuds = onChange((_registry, event = {}) => {
        if (event.type === 'mod-disabled' && event.mod) {
            for (const [id, rec] of [...mountedHuds]) {
                if (rec.mod !== event.mod)
                    continue
                const index = Array.isArray(camera.ui) ? camera.ui.indexOf(rec.view) : -1
                if (index >= 0)
                    camera.ui.splice(index, 1)
                rec.view.dispose?.()
                mountedHuds.delete(id)
            }
            return
        }
        mountModHuds()
    })

    const timeFacade = {
        get value() { return getWorldTime() },
        get time() { return getWorldTime() },
        getWorldTime,
        // Escribir por la fachada pública persiste ya (día/noche cons2-C).
        setWorldTime: value => dayCycle.setWorldTime(value),
        get: () => getWorldTime(),
        set: value => dayCycle.setWorldTime(value),
    }

    const facade = {
        installed: true,
        worldId,
        seed,
        world,
        map,
        player,
        camera,
        survival,
        overlay,
        commands,
        console: consoleFacade,
        creative,
        furnace,
        workbench,
        chest,
        commandBlock,
        effects,
        entities,
        npcs,
        spawner,
        audio,
        dayCycle,
        lighting,
        particles,
        farms,
        settlements,
        economy,
        structures,
        exploration,
        mechanisms,
        demoWorlds,
        circuits,
        machines,
        auto,
        time: timeFacade,
        getWorldTime,
        setWorldTime,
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
            creative.dispose()
            furnace.dispose()
            workbench.dispose()
            chest.dispose()
            commandBlock.dispose()
            npcs?.dispose?.()
            entities.dispose()
            effects.dispose()
            spawner.dispose()
            audio.dispose()
            dayCycle.dispose()
            lighting.dispose?.()
            particles.dispose?.()
            farms.dispose?.()
            economy?.dispose?.()
            exploration?.dispose?.()
            structures?.dispose?.()
            settlements?.dispose?.()
            mechanisms.dispose?.()
            circuits.dispose?.()
            auto.dispose?.()
            machines.dispose?.()
            unlinkModHuds()
            for (const rec of mountedHuds.values()) {
                const index = Array.isArray(camera.ui) ? camera.ui.indexOf(rec.view) : -1
                if (index >= 0)
                    camera.ui.splice(index, 1)
                rec.view.dispose?.()
            }
            mountedHuds.clear()
            survival?.dispose?.()
            disposeAssets()
            unlinkModViews()
            unlinkGeneration()
            unlinkGhostRefresh()
            detachEdits()
            consoleFacade?.dispose?.()
            overlay.dispose?.()
            restoreDraw?.()
            if (originalResize) camera.resize = originalResize
            if (originalClick) camera.click = originalClick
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

    // Exportar/importar un mundo desde la partida y desde el menú: el núcleo
    // vive en world-store.js y aquí sólo se publica en la facade.
    try {
        const { installWorldTransfer } = await import('./world-store.js')
        installWorldTransfer(facade)
    } catch (error) {
        console.warn('[shell] export/import de mundos no disponible:', error?.message ?? error)
    }

    world[SHELL] = facade
    return facade
}

export default installShell
