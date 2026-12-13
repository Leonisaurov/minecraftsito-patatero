"use strict"

/**
 * Lógica pura del bloque de comandos (sin DOM ni ui/): estado por coordenada,
 * presupuesto global por tick y cadena en la dirección de `facing`. La shell
 * (shell/command-block.js) instala la UI, persiste y llama aquí; el registro
 * central de comandos se invoca siempre vía services.runCommand(text, ctx).
 *
 * Estado v2 (Etapa IV-A): `{facing:'east'|'south'|'west'|'north',
 * trigger:'auto'|'manual'|'signal-edge'|'signal-level', conditional:bool}`.
 * Los estados viejos (sin esos campos) equivalen a facing east, trigger auto
 * si mode=repeat / manual si no, conditional false ⇒ comportamiento previo
 * exacto (cadena en +x). `facingDir`: este (+1,0), sur (0,-1), oeste (-1,0),
 * norte (0,+1) porque +y es hacia arriba en el mundo.
 */

export const COMMAND_BLOCK_ID = 'bloque-comandos'
export const MAX_COMMANDS_PER_TICK = 8
export const MAX_CHAIN_DEPTH = 8
export const REPEAT_MS = 2000
export const COMMAND_BLOCK_MODES = ['impulse', 'repeat', 'chain']
export const COMMAND_BLOCK_FACINGS = ['east', 'south', 'west', 'north']
export const COMMAND_BLOCK_TRIGGERS = ['auto', 'manual', 'signal-edge', 'signal-level']
const FACING_DIRS = { east: [1, 0], south: [0, -1], west: [-1, 0], north: [0, 1] }

export const facingDir = facing =>
    FACING_DIRS[COMMAND_BLOCK_FACINGS.includes(facing) ? facing : 'east'] ?? [1, 0]

export function normalizeFacing(value, fallback = 'east') {
    return COMMAND_BLOCK_FACINGS.includes(value) ? value
        : COMMAND_BLOCK_FACINGS.includes(fallback) ? fallback : 'east'
}

export function normalizeTrigger(value, mode) {
    if (COMMAND_BLOCK_TRIGGERS.includes(value))
        return value
    return mode === 'repeat' ? 'auto' : 'manual'
}

/**
 * Normaliza los campos v2 de un estado (los muta y devuelve). Inválido o
 * ausente ⇒ default derivado del modo, nunca lanza ni corrompe el estado.
 */
export function normalizeCommandBlockState(state) {
    if (!state || typeof state !== 'object')
        return state
    if (typeof state.text !== 'string')
        state.text = ''
    state.text = state.text.slice(0, 256)
    if (!COMMAND_BLOCK_MODES.includes(state.mode))
        state.mode = 'impulse'
    state.facing = normalizeFacing(state.facing)
    state.trigger = normalizeTrigger(state.trigger, state.mode)
    state.conditional = state.conditional === true
    state.lastRunAt = Number.isFinite(Number(state.lastRunAt)) ? Math.floor(Number(state.lastRunAt)) : 0
    state.runCount = Number.isFinite(Number(state.runCount)) && Number(state.runCount) >= 0
        ? Math.floor(Number(state.runCount)) : 0
    return state
}

/** ¿Debe dispararse hoy un trigger por señal? (lo usa la shell por tick). */
export function signalDue(state, power, prevPower) {
    const level = Number.isFinite(Number(power)) ? Number(power) : 0
    const prev = Number.isFinite(Number(prevPower)) ? Number(prevPower) : 0
    if (state?.trigger === 'signal-level')
        return level > 0
    if (state?.trigger === 'signal-edge')
        return level > 0 && prev <= 0
    return false
}

export function coordKeyOf(x, y) {
    return `${Math.floor(Number(x))},${Math.floor(Number(y))}`
}

function normalizeCoord(coord, maybeY) {
    if (coord && typeof coord === 'object')
        return { x: Math.floor(Number(coord.x)), y: Math.floor(Number(coord.y)) }
    return { x: Math.floor(Number(coord)), y: Math.floor(Number(maybeY)) }
}

export function createCommandBlockState(coord = null) {
    const at = coord && typeof coord === 'object' && Number.isFinite(coord.x) && Number.isFinite(coord.y)
        ? { x: Math.floor(coord.x), y: Math.floor(coord.y) } : null
    return {
        ...(at ? { x: at.x, y: at.y } : {}),
        text: '',
        mode: 'impulse',
        // Nuevos: auto (repeatDue exige además mode=repeat, así que un
        // impulse con auto solo dispara desde su UI). Los migrados sin
        // trigger reciben el derivado por modo en normalizeCommandBlockState.
        facing: 'east',
        trigger: 'auto',
        conditional: false,
        lastResult: null,
        lastError: null,
        lastRunAt: 0,
        runCount: 0,
    }
}

/** Registro por "x,y". Compatible con COORDINATION §8 (`createCommandBlocks()`). */
export function createCommandBlocks() {
    const states = new Map()
    const registry = {
        states,
        at(x, y) {
            const key = coordKeyOf(x, y)
            let state = states.get(key)
            if (!state) {
                const c = normalizeCoord(x, y)
                state = createCommandBlockState(c)
                states.set(key, state)
            }
            return state
        },
        get(x, y) {
            if (x && typeof x === 'object' && y === undefined)
                return states.get(coordKeyOf(x.x, x.y)) ?? null
            return states.get(coordKeyOf(x, y)) ?? null
        },
        set(x, y, patch) {
            if (x && typeof x === 'object' && y && typeof y === 'object') {
                // set(coord, state|patch)
                const key = coordKeyOf(x.x, x.y)
                const next = { ...createCommandBlockState(x), ...states.get(key), ...y }
                states.set(key, next)
                return next
            }
            const state = registry.at(x, y)
            if (patch && typeof patch === 'object')
                Object.assign(state, patch)
            return state
        },
        configure(x, y, patch = {}) {
            const state = registry.at(x, y)
            if (typeof patch.text === 'string')
                state.text = patch.text.slice(0, 256)
            if (patch.mode !== undefined) {
                if (!COMMAND_BLOCK_MODES.includes(patch.mode))
                    throw new Error(`Modo de bloque de comandos no válido: ${patch.mode}`)
                state.mode = patch.mode
            }
            if (patch.facing !== undefined) {
                if (!COMMAND_BLOCK_FACINGS.includes(patch.facing))
                    throw new Error(`Facing de bloque de comandos no válido: ${patch.facing}`)
                state.facing = patch.facing
            }
            if (patch.trigger !== undefined) {
                if (!COMMAND_BLOCK_TRIGGERS.includes(patch.trigger))
                    throw new Error(`Disparo de bloque de comandos no válido: ${patch.trigger}`)
                state.trigger = patch.trigger
            }
            if (patch.conditional !== undefined) {
                if (typeof patch.conditional !== 'boolean')
                    throw new Error(`Conditional de bloque de comandos no válido: ${patch.conditional}`)
                state.conditional = patch.conditional
            }
            return state
        },
        remove(x, y) {
            if (x && typeof x === 'object' && y === undefined)
                return states.delete(coordKeyOf(x.x, x.y))
            return states.delete(coordKeyOf(x, y))
        },
        has(x, y) {
            if (x && typeof x === 'object' && y === undefined)
                return states.has(coordKeyOf(x.x, x.y))
            return states.has(coordKeyOf(x, y))
        },
        keys() { return [...states.keys()] },
        list() {
            return [...states.entries()].map(([key, state]) => {
                const [xs, ys] = key.split(',')
                return {
                    key, x: Number(xs), y: Number(ys),
                    text: state.text, mode: state.mode,
                    facing: normalizeFacing(state.facing),
                    trigger: normalizeTrigger(state.trigger, state.mode),
                    conditional: state.conditional === true,
                    lastResult: state.lastResult, lastError: state.lastError,
                    lastRunAt: state.lastRunAt, runCount: state.runCount,
                }
            })
        },
        clear() { states.clear() },
        get size() { return states.size },
    }
    return registry
}

export function createBudget(limit = MAX_COMMANDS_PER_TICK) {
    const n = Number.isFinite(Number(limit)) ? Math.max(0, Math.floor(Number(limit))) : MAX_COMMANDS_PER_TICK
    return { remaining: n, limit: n, used: 0 }
}

function normalizeBudget(budget) {
    if (budget && typeof budget === 'object' && Number.isFinite(budget.remaining))
        return budget
    if (Number.isFinite(Number(budget)))
        return createBudget(budget)
    return createBudget()
}

function normalizeServices(services) {
    if (typeof services === 'function')
        return { runCommand: services }
    return services ?? {}
}

function errorTextOf(result) {
    if (result && typeof result === 'object') {
        if (result.error)
            return String(result.error)
        if (typeof result.result === 'string' && result.result.startsWith('Error:'))
            return result.result
        return null
    }
    if (typeof result === 'string' && result.startsWith('Error:'))
        return result
    return null
}

function resultTextOf(result) {
    if (result == null)
        return ''
    if (typeof result === 'object')
        return String(result.error ?? result.result ?? result.text ?? '')
    return String(result)
}

function nextChainState(services, x, y) {
    // El llamador ya pasó la coordenada del vecino (+x).
    const nx = x
    if (typeof services.getStateAt === 'function') {
        try { return services.getStateAt(nx, y) ?? null } catch { return null }
    }
    if (typeof services.getState === 'function') {
        try { return services.getState({ x: nx, y }) ?? services.getState(nx, y) ?? null } catch { return null }
    }
    const source = services.states ?? services.blocks ?? null
    if (source instanceof Map)
        return source.get(coordKeyOf(nx, y)) ?? null
    if (source && typeof source.get === 'function') {
        try { return source.get(nx, y) ?? source.get({ x: nx, y }) ?? null } catch { return null }
    }
    if (source && typeof source === 'object') {
        try { return source.at?.(nx, y) ?? source[coordKeyOf(nx, y)] ?? null } catch { return null }
    }
    return null
}

function blockIdAt(services, x, y) {
    if (typeof services.getBlockId === 'function') {
        try { return services.getBlockId(x, y) ?? null } catch { return null }
    }
    if (typeof services.isCommandBlock === 'function') {
        try { return services.isCommandBlock(x, y) ? COMMAND_BLOCK_ID : null } catch { return null }
    }
    return null
}

/**
 * Ejecuta un bloque y, en cadena, los bloques `bloque-comandos` en modo
 * 'chain' situados en la dirección de `facing` del bloque actual (hasta
 * MAX_CHAIN_DEPTH), compartiendo `budget`. Un bloque `conditional` solo
 * entra si el predecesor acabó con ok (options.prevOk === false lo salta
 * sin gastar presupuesto; la cadena se corta ahí). Sin `facing` (estados
 * viejos) la cadena sigue en +x, como antes.
 * services: {runCommand(text, ctx), getBlockId?(x,y), getStateAt?(x,y),
 * onExecuted?({x,y,ok,result})} o una función runCommand directamente.
 */
export async function executeBlock(state, coordInput, servicesInput = {}, budgetInput = undefined, options = {}) {
    const services = normalizeServices(servicesInput)
    const budget = normalizeBudget(budgetInput)
    const coord = normalizeCoord(coordInput?.x !== undefined ? coordInput : options.coord ?? { x: state?.x ?? 0, y: state?.y ?? 0 })
    const depth = Number.isFinite(options.depth) ? options.depth : 0
    if (!state || typeof state !== 'object') {
        return { ok: false, executed: 0, depth, error: 'Estado de bloque de comandos no válido.', result: '' }
    }
    const text = String(state.text ?? '').trim()
    if (!text) {
        state.lastResult = ''
        state.lastError = null
        return { ok: true, skipped: true, executed: 0, depth, result: '', error: null }
    }
    // CONDITIONAL (decisión fijada Etapa IV, corrección post-crítico):
    // `conditional` SOLO bloquea con prevOk === false explícito, es decir,
    // cuando hay un predecesor en la cadena que falló. Un bloque inicial
    // (depth 0, sin predecesor: prevOk undefined) actúa como eslabón
    // inicial y ejecuta aunque sea conditional.
    if (state.conditional === true && options.prevOk === false) {
        state.lastResult = ''
        state.lastError = null
        return { ok: true, skipped: true, conditionalSkipped: true, executed: 0, depth, result: '', error: null }
    }
    if (typeof services.runCommand !== 'function') {
        state.lastError = 'Sin runCommand: no se puede ejecutar el bloque de comandos.'
        state.lastResult = state.lastError
        return { ok: false, executed: 0, depth, result: state.lastResult, error: state.lastError }
    }
    if (budget.remaining <= 0) {
        state.lastError = `Presupuesto de comandos agotado (${MAX_COMMANDS_PER_TICK}/tick).`
        state.lastResult = state.lastError
        return { ok: false, executed: 0, depth, result: state.lastResult, error: state.lastError }
    }
    budget.remaining--
    budget.used = (budget.used ?? 0) + 1
    let ok = true
    let resultText = ''
    try {
        const result = await services.runCommand(text, {
            source: { x: coord.x, y: coord.y },
            fromBlock: { x: coord.x, y: coord.y },
            coord: { x: coord.x, y: coord.y },
            depth,
            // Un bloque de comandos no puede armar la confirmación global
            // pendiente del jugador (seguridad: ver commands.js requireConfirm).
            blockOrigin: true,
        })
        resultText = resultTextOf(result)
        const err = errorTextOf(result)
        if (err) {
            ok = false
            state.lastError = err
        } else {
            state.lastError = null
        }
        state.lastResult = resultText
    } catch (error) {
        ok = false
        state.lastResult = String(error?.message ?? error)
        state.lastError = state.lastResult
        resultText = state.lastResult
    }
    state.lastRunAt = Date.now()
    state.runCount = (state.runCount ?? 0) + 1

    // Aviso de ejecución (la shell lo usa para la salida de señal del bloque:
    // potencia 15 un tick tras un éxito). Un listener que lanza no rompe la cadena.
    try { services.onExecuted?.({ x: coord.x, y: coord.y, ok, result: resultText }) } catch {}

    let executed = 1
    // Cadena: el siguiente bloque en +x sólo entra si hay getBlockId y el
    // vecino sigue siendo un bloque-comandos en modo 'chain'. Sin
    // getBlockId no hay cadena: nunca se inventa un vecino fantasma.
    // Abort en vuelo: si services.isDisposed?.() es true (p. ej. el shell
    // se dispuso durante el comando anterior), se corta sin seguir la
    // cadena. Sin isDisposed, compatibilidad total (comportamiento previo).
    let chainAborted = false
    try { chainAborted = typeof services.isDisposed === 'function' && services.isDisposed() === true } catch {}
    if (!chainAborted && depth < MAX_CHAIN_DEPTH && typeof services.getBlockId === 'function') {
        const [dx, dy] = facingDir(state.facing)
        const nx = coord.x + dx
        const ny = coord.y + dy
        const id = blockIdAt(services, nx, ny)
        if (id === COMMAND_BLOCK_ID) {
            const next = nextChainState(services, nx, ny)
            if (next && next !== state && next.mode === 'chain' && String(next.text ?? '').trim()) {
                const chained = await executeBlock(
                    next, { x: nx, y: ny }, services, budget, { depth: depth + 1, prevOk: ok })
                executed += chained.executed ?? 0
                if (!chained.ok)
                    ok = false
            }
        }
    }
    return { ok, executed, depth, result: resultText, error: state.lastError }
}

export const executeAt = executeBlock

export function repeatDue(state, now = Date.now()) {
    if (!state || state.mode !== 'repeat' || !String(state.text ?? '').trim())
        return false
    // Un repeat con trigger por señal ya no se auto-dispara; sin trigger
    // (estados viejos) el derivado es 'auto' y el comportamiento es el previo.
    if (normalizeTrigger(state.trigger, state.mode) !== 'auto')
        return false
    const last = Number(state.lastRunAt) || 0
    return now - last >= REPEAT_MS
}

export default createCommandBlocks
