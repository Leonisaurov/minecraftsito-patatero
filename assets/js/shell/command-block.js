"use strict"

/**
 * Bloque de comandos: instala su UI en camera.overlay (primitivas ui/
 * existentes, patrón de shell/furnace.js + shell/console.js), la abre con
 * clic derecho sobre el bloque `bloque-comandos` consumiendo el clic, y
 * ejecuta vía el registro central (commands.execute con ctx.source).
 *
 * Persiste por mundo en `mcp.world.cmdblocks.<id>` (v2 vía storage.js; la
 * v1 migra con facing/disparo derivados del modo, comportamiento previo); el
 * mundo `debug` es efímero. Si el bloque deja de ser `bloque-comandos` se
 * purga su estado. Los bloques en modo `repeat` se ejecutan cada 2000 ms
 * con un setInterval limpiable en dispose().
 *
 * Etapa IV-A: selectores de facing, disparo (auto/manual/signal-edge/
 * signal-level) y condicional. El tick de señales (100 ms) lee la potencia
 * adyacente de `__game.shell.circuits.powerAt` cuando el host está
 * instalado y dispara edge/level con el presupuesto compartido; tras cada
 * ejecución con éxito avisa a circuits.noteCommandSuccess (salida de señal).
 * El edge usa `circuits.roseSince(tesela, lastSeenTick)`: los relojes de
 * circuits y de este tick son independientes y un pulso de 1 tick entre
 * muestreos no se pierde (signal-level sigue leyendo el nivel presente).
 */
import { addHook, removeHook } from "../mods/api.js"
import { keys } from "../inputs.js"
import { idOf } from "../game/blocks.js"
import {
    COMMAND_BLOCK_ID, COMMAND_BLOCK_MODES, COMMAND_BLOCK_FACINGS, COMMAND_BLOCK_TRIGGERS,
    MAX_COMMANDS_PER_TICK,
    createBudget, createCommandBlocks, executeBlock, repeatDue,
    normalizeCommandBlockState, signalDue,
} from "../game/commandblock.js"
import InputView from "../ui/InputView.js"
import LinearLayout from "../ui/LinearLayout.js"
import TextView from "../ui/TextView.js"
import Button from "../ui/Button.js"
import { Cord } from "../ui/measures/cord.js"
import { VISIBILITY } from "../ui/View.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

const panelWidth = (_parent, container) => Math.min(640, Math.max(320, container.x - 40))
const panelHeight = () => 326
const nextMode = mode => COMMAND_BLOCK_MODES[
    (COMMAND_BLOCK_MODES.indexOf(mode) + 1) % COMMAND_BLOCK_MODES.length]
const nextIn = (list, value) => list[
    (list.indexOf(value) + 1) % list.length]

export function installCommandBlock(options = {}) {
    // Acepta installCommandBlock({map, player, camera, worldId, overlay, ...})
    // y, por compatibilidad con el patrón de furnace, (world, {...}).
    let worldArg = null
    let opts = options
    if (options && options.map === undefined && options.world && typeof options.world === 'object') {
        worldArg = options.world
        opts = options
    }
    const map = opts.map ?? worldArg?.map ?? null
    const player = opts.player ?? worldArg?.player ?? null
    const camera = opts.camera ?? worldArg?.camera ?? null
    const overlay = opts.overlay ?? camera?.overlay ?? null
    const worldId = opts.worldId ?? null
    const commands = opts.commands ?? null

    const stub = {
        blocks: createCommandBlocks(), view: null, panel: null, input: null,
        open: () => null, close: () => false, state: () => null,
        at: () => null, get: () => null, list: () => [],
        configure: () => null, executeAt: async () => ({ ok: false, executed: 0 }),
        tickSignals: async () => ({ executed: 0 }), adjacentPower: () => 0,
        save: () => false, dispose() {}, get isOpen() { return false },
    }
    if (!overlay || !map || typeof overlay.add !== 'function')
        return stub

    const blocks = createCommandBlocks()

    const runCommand = typeof opts.runCommand === 'function'
        ? opts.runCommand
        : (text, ctx) => {
            const target = commands ?? globalThis.__commands ?? globalThis.__game?.shell?.commands ?? null
            if (!target || typeof target.execute !== 'function')
                return `Error: sin registro de comandos para ejecutar «${text}».`
            return target.execute(text, ctx)
        }

    const blockIdAt = (x, y) => {
        try {
            const block = typeof map.getXY === 'function'
                ? map.getXY(x, y) : map.get?.(new Cord(x, y))
            return idOf(block)
        } catch {
            return null
        }
    }

    const circuitsFacade = () => {
        try {
            return opts.circuits ?? opts.circuitsFacade ?? globalThis.__game?.shell?.circuits ?? null
        } catch {
            return null
        }
    }

    // Tick lógico actual de circuits (null si el host aún no está): es la
    // base del edge al entrar en signal-edge, para no disparar por flancos
    // históricos ya pasados (ejecución fantasma).
    const currentCircuitsTick = () => {
        try {
            const circuits = circuitsFacade()
            if (!circuits)
                return null
            const t = Number(circuits.stats?.().tick ?? circuits.tick)
            return Number.isFinite(t) ? t : null
        } catch {
            return null
        }
    }

    const services = {
        runCommand,
        getBlockId: (x, y) => blockIdAt(x, y),
        getStateAt: (x, y) => blocks.get(x, y),
        // Abort en vuelo: executeBlock deja de seguir cadenas tras dispose.
        // `disposed` se declara más abajo; la flecha solo se invoca cuando
        // ya hay ejecuciones en curso, nunca durante la instalación.
        isDisposed: () => disposed,
        // Salida de señal (Etapa IV-A): un éxito expone potencia 15 un tick.
        onExecuted: info => {
            if (!info?.ok)
                return
            try { circuitsFacade()?.noteCommandSuccess?.(info.x, info.y) } catch {}
        },
    }

    // --- Persistencia -----------------------------------------------------
    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.cmdblocks.${worldId}` : null
    let saveTimer = null
    if (persist) {
        registerSchema(key, {
            version: 2,
            migrations: {
                0: data => data && typeof data === 'object' ? data : { blocks: {} },
                1: data => data && typeof data === 'object' ? data : { blocks: {} },
            },
            validate: value => value && typeof value === 'object' ? null
                : new Error('estado del bloque de comandos inválido'),
        })
        const read = readVersioned(key)
        const saved = read.status === 'future' ? null : read.value
        const entries = saved?.blocks
        if (entries && typeof entries === 'object') {
            for (const [coord, record] of Object.entries(entries)) {
                const [xs, ys] = String(coord).split(',')
                const x = Number(xs), y = Number(ys)
                if (!Number.isFinite(x) || !Number.isFinite(y) || !record || typeof record !== 'object')
                    continue
                if (blockIdAt(x, y) !== COMMAND_BLOCK_ID)
                    continue
                const state = blocks.at(Math.floor(x), Math.floor(y))
                state.text = typeof record.text === 'string' ? record.text.slice(0, 256) : ''
                state.mode = COMMAND_BLOCK_MODES.includes(record.mode) ? record.mode : 'impulse'
                state.facing = COMMAND_BLOCK_FACINGS.includes(record.facing) ? record.facing : 'east'
                state.trigger = COMMAND_BLOCK_TRIGGERS.includes(record.trigger) ? record.trigger
                    : (state.mode === 'repeat' ? 'auto' : 'manual')
                state.conditional = record.conditional === true
                state.lastResult = record.lastResult ?? null
                state.lastError = record.lastError ?? null
                state.lastRunAt = Number.isFinite(Number(record.lastRunAt)) ? Number(record.lastRunAt) : 0
                state.runCount = Number.isFinite(Number(record.runCount)) ? Number(record.runCount) : 0
                normalizeCommandBlockState(state)
            }
        }
    }

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        const snapshots = {}
        for (const entry of blocks.list())
            snapshots[entry.key] = {
                text: entry.text, mode: entry.mode,
                facing: entry.facing, trigger: entry.trigger, conditional: entry.conditional,
                lastResult: entry.lastResult, lastError: entry.lastError,
                lastRunAt: entry.lastRunAt, runCount: entry.runCount,
            }
        return writeVersioned(key, 2, { blocks: snapshots, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }

    // --- UI ---------------------------------------------------------------
    // Potencia adyacente vista en el tick anterior, por coordenada (flanco),
    // y tick lógico de circuits visto en el último muestreo (roseSince).
    const prevSignal = new Map()
    const lastSeenTick = new Map()
    const textProps = (size, color, font = 'monospace') =>
        ({ font_size: size, font, color })

    const title = new TextView({
        size: new Cord((_p, c) => Math.max(100, c.x - 16), 22),
        text: 'Bloque de comandos',
        textProperties: textProps(15, '#8fcc8f', 'sans-serif'),
    })
    const coordView = new TextView({
        size: new Cord((_p, c) => Math.max(100, c.x - 16), 18),
        text: '',
        textProperties: textProps(12, '#ffd777'),
    })
    const resultView = new TextView({
        size: new Cord((_p, c) => Math.max(100, c.x - 16), 36),
        text: '',
        textProperties: textProps(12, '#e8e8e8'),
    })
    resultView.resize_up = () => resultView.invalidatePaint?.()

    const input = new InputView({
        size: new Cord((_p, c) => Math.max(100, c.x - 16), 30),
        position: new Cord(0, 0),
        value: '',
        placeholder: '/say hola',
        maxLength: 256,
        bgcolor: '#ffffff',
        border: { width: 1, color: '#8fcc8f' },
        textProperties: textProps(15, '#111111'),
        onConfirm: () => { void executeCurrent() },
        onCancel: () => close(),
    })

    const modeButton = new Button({
        text: 'Modo: impulse',
        size: new Cord(220, 28),
        bgcolor: '#222222',
        border: { width: 1, color: '#8fcc8f' },
        textProperties: textProps(13, '#e8e8e8', 'sans-serif'),
        onclick: () => {
            if (!current)
                return
            syncFromInput()
            current.mode = nextMode(current.mode)
            modeButton.set_text(`Modo: ${current.mode}`)
            scheduleSave()
            overlay.invalidate?.()
        },
    })
    const selectorButtonProps = text => ({
        text,
        size: new Cord(220, 28),
        bgcolor: '#222222',
        border: { width: 1, color: '#8fcc8f' },
        textProperties: textProps(13, '#e8e8e8', 'sans-serif'),
    })
    const facingButton = new Button({
        ...selectorButtonProps('Dirección: east'),
        onclick: () => {
            if (!current)
                return
            syncFromInput()
            current.facing = nextIn(COMMAND_BLOCK_FACINGS, current.facing)
            facingButton.set_text(`Dirección: ${current.facing}`)
            scheduleSave()
            overlay.invalidate?.()
        },
    })
    const triggerButton = new Button({
        ...selectorButtonProps('Disparo: auto'),
        onclick: () => {
            if (!current)
                return
            syncFromInput()
            current.trigger = nextIn(COMMAND_BLOCK_TRIGGERS, current.trigger)
            triggerButton.set_text(`Disparo: ${current.trigger}`)
            if (current.trigger === 'signal-edge' || current.trigger === 'signal-level') {
                const key = `${currentCoord.x},${currentCoord.y}`
                prevSignal.delete(key)
                // Al entrar en edge la base es AHORA, no el origen: borrarla
                // haría que roseSince(…, 0) disparara por cualquier flanco
                // histórico aunque la señal esté a 0 (fantasma).
                const now = currentCircuitsTick()
                if (now !== null)
                    lastSeenTick.set(key, now)
                else
                    lastSeenTick.delete(key)
            }
            scheduleSave()
            overlay.invalidate?.()
        },
    })
    const conditionalButton = new Button({
        ...selectorButtonProps('Condicional: no'),
        onclick: () => {
            if (!current)
                return
            syncFromInput()
            current.conditional = current.conditional !== true
            conditionalButton.set_text(`Condicional: ${current.conditional ? 'sí' : 'no'}`)
            scheduleSave()
            overlay.invalidate?.()
        },
    })
    const executeButton = new Button({
        text: 'Ejecutar',
        size: new Cord(140, 28),
        bgcolor: '#1d331d',
        border: { width: 1, color: '#8fcc8f' },
        textProperties: textProps(13, '#c8ffc8', 'sans-serif'),
        onclick: () => { void executeCurrent() },
    })
    const closeButton = new Button({
        text: 'Cerrar',
        size: new Cord(100, 28),
        bgcolor: '#331d1d',
        border: { width: 1, color: '#ff9c9c' },
        textProperties: textProps(13, '#ffd0d0', 'sans-serif'),
        onclick: () => close(),
    })

    const panel = new LinearLayout({
        size: new Cord(panelWidth, panelHeight()),
        position: new Cord(
            (parent, container) => Math.max(8, (container.x - panelWidth(parent, container)) / 2),
            60,
        ),
        bgcolor: '#121212ee',
        border: { width: 2, color: '#8fcc8f' },
        views: [], gap: 4, padding: 6,
    })
    panel.blocksWorld = true
    panel.addView(title)
    panel.addView(coordView)
    panel.addView(input)
    panel.addView(modeButton)
    panel.addView(facingButton)
    panel.addView(triggerButton)
    panel.addView(conditionalButton)
    panel.addView(executeButton)
    panel.addView(resultView)
    panel.addView(closeButton)
    panel.visibility = VISIBILITY.GONE
    input.visibility = VISIBILITY.GONE
    overlay.add(panel)

    let current = null
    let currentCoord = null
    let rightWasDown = false
    let disposed = false
    let repeatRunning = false

    // Presupuesto ÚNICO por ventana de tick (50 ms), compartido por UI,
    // facade.executeAt y repeats: 9 ejecuciones en el mismo tick no pasan
    // de MAX_COMMANDS_PER_TICK aunque vengan de caminos distintos.
    const TICK_WINDOW_MS = 50
    let tickBudget = null
    let tickWindowStart = 0
    function budgetForTick(now = Date.now()) {
        if (!tickBudget || now - tickWindowStart >= TICK_WINDOW_MS) {
            tickBudget = createBudget()
            tickWindowStart = now
        }
        return tickBudget
    }

    function refreshSelectors() {
        if (!current)
            return
        modeButton.set_text(`Modo: ${current.mode}`)
        facingButton.set_text(`Dirección: ${current.facing ?? 'east'}`)
        triggerButton.set_text(`Disparo: ${current.trigger ?? 'auto'}`)
        conditionalButton.set_text(`Condicional: ${current.conditional ? 'sí' : 'no'}`)
    }

    function refreshResult() {
        const text = current?.lastError ?? current?.lastResult ?? ''
        resultView.set_text(text ? String(text).slice(0, 90) : 'Sin resultado todavía.')
        if (current)
            resultView.textProperties.color = current.lastError ? '#ff9c9c' : '#e8e8e8'
    }

    function syncFromInput() {
        if (!current)
            return
        current.text = String(input.value ?? '').slice(0, 256)
    }

    async function executeCurrent() {
        if (!current || !currentCoord)
            return { ok: false, executed: 0 }
        syncFromInput()
        const result = await executeBlock(current, currentCoord, services, budgetForTick())
        // Dispose durante el await: ni refrescar la vista ni reprogramar saves.
        if (disposed)
            return result
        refreshResult()
        refreshSelectors()
        scheduleSave()
        overlay.invalidate?.()
        return result
    }

    function open(x, y) {
        const cx = Math.floor(Number(x)), cy = Math.floor(Number(y))
        if (!Number.isFinite(cx) || !Number.isFinite(cy))
            return null
        current = blocks.at(cx, cy)
        currentCoord = { x: cx, y: cy }
        panel.visibility = VISIBILITY.VISIBLE
        input.visibility = VISIBILITY.VISIBLE
        input.setValue(current.text ?? '')
        refreshSelectors()
        coordView.set_text(`Bloque en (${cx}, ${cy}) · presupuesto ${MAX_COMMANDS_PER_TICK}/tick`)
        refreshResult()
        overlay.invalidate?.()
        input.focus()
        return current
    }

    function close() {
        if (current)
            syncFromInput()
        if (current)
            scheduleSave()
        panel.visibility = VISIBILITY.GONE
        input.visibility = VISIBILITY.GONE
        input.blur()
        current = null
        currentCoord = null
        overlay.invalidate?.()
        return true
    }

    /** Si el bloque ya no es bloque-comandos, se purga su estado. */
    const purgeBroken = () => {
        let changed = false
        for (const entry of blocks.list()) {
            if (blockIdAt(entry.x, entry.y) === COMMAND_BLOCK_ID)
                continue
            blocks.remove(entry.x, entry.y)
            prevSignal.delete(entry.key)
            lastSeenTick.delete(entry.key)
            changed = true
            if (currentCoord && currentCoord.x === entry.x && currentCoord.y === entry.y) {
                panel.visibility = VISIBILITY.GONE
                input.visibility = VISIBILITY.GONE
                input.blur()
                current = null
                currentCoord = null
            }
        }
        if (changed) {
            overlay.invalidate?.()
            scheduleSave()
        }
        return changed
    }

    const hook = ctx => {
        if (ctx.phase !== 'after')
            return
        purgeBroken()
        const down = !!keys.mouseRight
        if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() && panel.visibility !== VISIBILITY.VISIBLE &&
            !globalThis.__commands?.isOpen &&
            !ctx.player?.is_inventory_open &&
            !globalThis.__game?.isUiBlocking?.()) {
            const selected = ctx.camera?.selected_tile
            if (selected && blockIdAt(selected.x, selected.y) === COMMAND_BLOCK_ID)
                open(selected.x, selected.y)
        }
        rightWasDown = down
    }
    addHook('frame', hook)

    const tickRepeats = async () => {
        if (disposed || repeatRunning)
            return
        repeatRunning = true
        try {
            purgeBroken()
            const budget = budgetForTick()
            for (const entry of blocks.list()) {
                if (disposed)
                    break
                const state = blocks.get(entry.x, entry.y)
                if (!state || !repeatDue(state))
                    continue
                await executeBlock(state, { x: entry.x, y: entry.y }, services, budget)
                // Dispose durante el await: no seguir con el resto del tick.
                if (disposed)
                    break
                if (currentCoord && currentCoord.x === entry.x && currentCoord.y === entry.y)
                    refreshResult()
                scheduleSave()
            }
            if (budget.used)
                overlay.invalidate?.()
        } finally {
            repeatRunning = false
        }
    }
    const repeatTimer = setInterval(() => { void tickRepeats() }, 500)

    // Disparo por señal (Etapa IV-A): tick de 100 ms alineado con el tick
    // lógico de circuits. edge = flanco ascendente leído una vez por tick;
    // level = mientras haya potencia adyacente. Ambos comparten el
    // presupuesto global de comandos (budgetForTick) y el aviso de éxito
    // (services.onExecuted) con el resto de caminos.
    let signalRunning = false
    const adjacentPower = (circuits, x, y) => {
        let best = 0
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            try {
                const value = Number(circuits.powerAt(x + dx, y + dy))
                if (Number.isFinite(value))
                    best = Math.max(best, value)
            } catch {}
        }
        return best
    }
    const tickSignals = async () => {
        if (disposed || signalRunning)
            return { executed: 0 }
        const circuits = circuitsFacade()
        if (!circuits || typeof circuits.powerAt !== 'function')
            return { executed: 0 }
        signalRunning = true
        let executed = 0
        let circuitsTick = 0
        try {
            circuitsTick = Number(circuits.stats?.().tick ?? circuits.tick ?? 0) || 0
        } catch {}
        try {
            purgeBroken()
            const budget = budgetForTick()
            for (const entry of blocks.list()) {
                if (disposed)
                    break
                const state = blocks.get(entry.x, entry.y)
                if (!state || (state.trigger !== 'signal-edge' && state.trigger !== 'signal-level'))
                    continue
                const power = adjacentPower(circuits, entry.x, entry.y)
                const key = entry.key
                const prev = prevSignal.get(key) ?? 0
                // Tick en el MOMENTO de muestrear este bloque (no el de la
                // invocación): una invocación async puede abarcar steps de
                // circuits, y una base stale dejaría flancos ya ejecutados
                // por consumir (re-disparo fantasma en el siguiente muestreo).
                const tickNow = currentCircuitsTick() ?? circuitsTick
                let due
                if (state.trigger === 'signal-level') {
                    due = power > 0
                } else if (typeof circuits.roseSince === 'function') {
                    // Edge por flancos registrados en circuits: un pulso de
                    // 1 tick entre dos muestreos de este reloj no se pierde.
                    // Sin base registrada (bloque nuevo/recreado) la base es
                    // el tick ACTUAL, nunca 0: los flancos históricos no
                    // disparan un edge que no estaba armado.
                    const seen = lastSeenTick.get(key) ?? tickNow
                    let rose = false
                    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                        try {
                            if (circuits.roseSince(entry.x + dx, entry.y + dy, seen) === true) {
                                rose = true
                                break
                            }
                        } catch {}
                    }
                    due = rose
                } else {
                    due = signalDue(state, power, prev)
                }
                // El muestreo consume los flancos hasta tickNow (también
                // si luego no hay texto o el presupuesto no da, igual que el
                // borde clásico de prevSignal).
                lastSeenTick.set(key, tickNow)
                if (!due) {
                    prevSignal.set(key, power)
                    continue
                }
                prevSignal.set(key, power)
                if (!String(state.text ?? '').trim())
                    continue
                const result = await executeBlock(state, { x: entry.x, y: entry.y }, services, budget)
                executed += result.executed ?? 0
                if (disposed)
                    break
                if (currentCoord && currentCoord.x === entry.x && currentCoord.y === entry.y)
                    refreshResult()
                scheduleSave()
            }
            if (executed)
                overlay.invalidate?.()
        } finally {
            signalRunning = false
        }
        return { executed }
    }
    const signalTimer = setInterval(() => { void tickSignals() }, 100)

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    document.addEventListener('visibilitychange', onVisibility)
    globalThis.addEventListener?.('pagehide', onPageHide)

    const facade = {
        blocks,
        view: panel,
        panel,
        input,
        open,
        close,
        state: () => current,
        at: (x, y) => (x && typeof x === 'object' ? blocks.at(x.x, x.y) : blocks.at(x, y)),
        get: (x, y) => (x && typeof x === 'object' ? blocks.get(x) : blocks.get(x, y)),
        configure(x, y, patch = {}) {
            const coord = x && typeof x === 'object' ? { x: Math.floor(x.x), y: Math.floor(x.y) } : { x: Math.floor(x), y: Math.floor(y) }
            const state = blocks.configure(coord.x, coord.y, patch)
            if (patch.trigger === 'signal-edge' || patch.trigger === 'signal-level') {
                // Entrar en edge por API: base en el tick actual (mismo
                // criterio que el botón del panel), nunca en el origen.
                const key = `${coord.x},${coord.y}`
                const now = currentCircuitsTick()
                if (now !== null)
                    lastSeenTick.set(key, now)
                else
                    lastSeenTick.delete(key)
            }
            if (currentCoord && currentCoord.x === coord.x && currentCoord.y === coord.y) {
                input.setValue(state.text ?? '')
                refreshSelectors()
                refreshResult()
            }
            scheduleSave()
            return state
        },
        async executeAt(x, y) {
            const coord = x && typeof x === 'object' ? { x: Math.floor(x.x), y: Math.floor(x.y) } : { x: Math.floor(x), y: Math.floor(y) }
            const state = blocks.at(coord.x, coord.y)
            if (currentCoord && currentCoord.x === coord.x && currentCoord.y === coord.y)
                syncFromInput()
            const result = await executeBlock(state, coord, services, budgetForTick())
            if (disposed)
                return result
            scheduleSave()
            overlay.invalidate?.()
            return result
        },
        list: () => blocks.list(),
        tickSignals,
        // Diagnóstico del edge por señal (previsto para depuración/orquestador).
        signalState: () => ({
            prev: Object.fromEntries(prevSignal),
            lastSeenTick: Object.fromEntries(lastSeenTick),
        }),
        adjacentPower: (x, y) => {
            const circuits = circuitsFacade()
            return circuits ? adjacentPower(circuits, Math.floor(Number(x)), Math.floor(Number(y))) : 0
        },
        save,
        get isOpen() { return panel.visibility === VISIBILITY.VISIBLE },
        dispose() {
            if (disposed)
                return
            disposed = true
            clearInterval(repeatTimer)
            clearInterval(signalTimer)
            if (saveTimer != null)
                clearTimeout(saveTimer)
            if (current)
                syncFromInput()
            save()
            removeHook('frame', hook)
            document.removeEventListener('visibilitychange', onVisibility)
            globalThis.removeEventListener?.('pagehide', onPageHide)
            try { panel.dispose?.() } catch {}
            try { input.dispose?.() } catch {}
            overlay.views = (overlay.views ?? []).filter(v => v !== panel)
            overlay.invalidate?.()
        },
    }
    return facade
}

export default installCommandBlock
