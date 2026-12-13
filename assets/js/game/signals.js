"use strict"

/**
 * Motor de señales (Etapa IV-A): definiciones PURAS de componentes core y
 * reglas del planificador. Sin DOM ni acceso directo al mundo: una def es
 * `{id, kind, orientable?, portsIn, portsOut, channels?, init?, eval?,
 * onInteract?, pollEvery?}` y su `eval(st, inVals, ctx)` devuelve
 * `{puerto: nivel}` (o un número para el primer puerto de salida).
 * `ctx = {x, y, facing, facingNum, env, tick, services}`.
 *
 * Semántica cerrada (COORDINATION Etapa IV, decisiones 1-5):
 *  - Niveles enteros 0..15 por puerto; la combinación de entradas es el MÁXIMO.
 *  - Un nodo cable vale el máximo de sus vecinos aportantes, menos 1 SOLO si
 *    el vecino que aporta es un cable del mismo canal (mínimo 0). Entrar en
 *    un cable desde una fuente no atenúa; recorrer cables sí, 1/tile.
 *  - Tick lógico de 100 ms con presupuesto de 1500 evaluaciones (lo aplica
 *    el host en shell/circuits.js); los osciladores duermen con `st.wakeAt`.
 *  - Facing 0=este, 1=sur, 2=oeste, 3=norte (rotación horaria vista con
 *    +y hacia arriba: sur = (0,-1), norte = (0,1)). Los puertos se definen
 *    en el marco facing=este: front (+1,0), back (-1,0), left (0,+1),
 *    right (0,-1); `rotateOffset` los gira.
 *  - Drivers SIMÉTRICOS documentados (salida por los 4 lados): palanca,
 *    botón, placa, fuente y todos los sensores. El resto sale por su
 *    puerto orientado (front salvo el comparador, que sale por back como
 *    en Minecraft, y el bloque de comandos virtual del host).
 *
 * Puertas analógicas (extensiones que conservan las tablas booleanas):
 *  AND = min(a,b) · OR = max(a,b) · XOR = a≠b ? max(a,b) : 0 · NOT = 15−a.
 */

export const SIGNAL_TICK_MS = 100
export const SIGNAL_BUDGET_PER_TICK = 1500
export const SIGNAL_MAX_NODES = 20000
export const SIGNAL_ACTIVE_RADIUS = 64
export const SIGNAL_KINDS = new Set(['wire', 'source', 'gate', 'sensor', 'actuator'])

export const FACING_NAMES = ['east', 'south', 'west', 'north']
export const FACING_DIRS = [[1, 0], [0, -1], [-1, 0], [0, 1]]

export function facingToNum(value, fallback = 0) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 4)
        return value
    if (typeof value === 'string') {
        const idx = FACING_NAMES.indexOf(value.toLowerCase())
        if (idx >= 0)
            return idx
        const n = Number(value)
        if (Number.isInteger(n) && n >= 0 && n < 4)
            return n
    }
    return fallback
}

export function facingDir(value) {
    return FACING_DIRS[facingToNum(value)]
}

/** Rota un offset local (marco este) al mundo según el facing numérico. */
export function rotateOffset(dx, dy, facingNum) {
    let x = Math.floor(Number(dx)) || 0
    let y = Math.floor(Number(dy)) || 0
    const turns = ((Math.floor(Number(facingNum)) % 4) + 4) % 4
    for (let i = 0; i < turns; i++) {
        const nx = y
        const ny = -x
        x = nx
        y = ny
    }
    return [x, y]
}

export function clampLevel(value) {
    const n = Number(value)
    if (!Number.isFinite(n))
        return 0
    return Math.min(15, Math.max(0, Math.floor(n)))
}

const boolLevel = value => (Number(value) > 0 ? 15 : 0)

function intInRange(value, min, max, fallback) {
    const n = Number(value)
    if (!Number.isFinite(n))
        return fallback
    return Math.min(max, Math.max(min, Math.floor(n)))
}

const cycleInt = (value, min, max, fallback) => {
    const n = intInRange(value, min, max, fallback)
    return n >= max ? min : n + 1
}

const P = (name, dx, dy) => ({ name, dx, dy })
const symOut = () => [P('out-e', 1, 0), P('out-w', -1, 0), P('out-n', 0, 1), P('out-s', 0, -1)]
const symIn = () => [P('in-e', 1, 0), P('in-w', -1, 0), P('in-n', 0, 1), P('in-s', 0, -1)]
const symResult = level => ({ 'out-e': level, 'out-w': level, 'out-n': level, 'out-s': level })
const FRONT_OUT = [P('out', 1, 0)]
const BACK_IN = [P('in', -1, 0)]

function expandChannels(def) {
    if (Array.isArray(def?.channels) && def.channels.length)
        return def.channels
    return [{ name: 'all', dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]] }]
}

/** Canales de un cable tras normalizar (los usa el planificador del host). */
export function channelsOf(def) {
    return expandChannels(def).map(ch => ({
        name: String(ch.name ?? 'all'),
        dirs: (Array.isArray(ch.dirs) ? ch.dirs : [])
            .map(d => Array.isArray(d) ? [Math.floor(Number(d[0])) || 0, Math.floor(Number(d[1])) || 0] : null)
            .filter(d => d && (d[0] !== 0 || d[1] !== 0)),
    }))
}

export function channelAllows(channel, dx, dy) {
    if (!channel)
        return false
    return channel.dirs.some(([x, y]) => x === dx && y === dy)
}

// --- Lecturas defensivas de env (sensores): método ausente o que lanza ⇒ 0.
const safe = (fn, fallback) => {
    try {
        const v = typeof fn === 'function' ? fn() : undefined
        return v === undefined ? fallback : v
    } catch {
        return fallback
    }
}

function playerPosOf(env) {
    const direct = safe(() => env?.playerPosition?.(), null)
    const pos = direct ?? env?.player?.position ?? env?.player?.pos ?? null
    if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y)))
        return { x: Math.floor(Number(pos.x)), y: Math.floor(Number(pos.y)) }
    if (env?.player && Number.isFinite(Number(env.player.x)) && Number.isFinite(Number(env.player.y)))
        return { x: Math.floor(Number(env.player.x)), y: Math.floor(Number(env.player.y)) }
    return null
}

function entitiesOf(env) {
    const raw = safe(() => (typeof env?.entities?.list === 'function' ? env.entities.list() : env?.entities), null)
    return Array.isArray(raw) ? raw : []
}

function entityTileOf(entity) {
    const pos = entity?.position ?? entity
    if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y)))
        return null
    return { x: Math.floor(Number(pos.x)), y: Math.floor(Number(pos.y)) }
}

function hourPhaseOf(env) {
    const v = safe(() => env?.timePhase?.(), undefined)
    if (Number.isFinite(Number(v)) && v !== undefined && v !== null && typeof v !== 'function') {
        const n = Number(v)
        // Contrato env: 0..1 (fracción del ciclo) o 0..24000 (ticks de mundo).
        return n > 1.5 ? Math.min(1, Math.max(0, n / 24000)) : Math.min(1, Math.max(0, n))
    }
    const t = safe(() => env?.time?.value ?? env?.time?.getWorldTime?.() ?? env?.getWorldTime?.(), undefined)
    if (Number.isFinite(Number(t)))
        return Math.min(1, Math.max(0, Number(t) / 24000))
    return 0
}

/** Luz aproximada sin lighting: amanecer→mediodía→crepúsculo→noche (0.15). */
function approxLight(env) {
    const phase = hourPhaseOf(env)
    if (phase >= 0.5)
        return 0.15
    return 0.4 + 0.6 * Math.sin(Math.PI * phase / 0.5)
}

function lightLevelOf(env, x, y) {
    const v = safe(() => env?.lightAt?.(x, y) ?? env?.lighting?.levelAt?.(x, y) ?? env?.lighting?.lightAt?.(x, y), undefined)
    if (v === undefined || v === null || !Number.isFinite(Number(v)))
        return clampLevel(approxLight(env) * 15)
    const n = Number(v)
    // levelAt de lighting.js devuelve 0..1 (se redondea a 0..15); un 0..15 se respeta tal cual.
    return clampLevel(n <= 1.5 ? Math.round(n * 15) : n)
}

function radiusOf(st) {
    st.radius = intInRange(st.radius, 1, 5, 3)
    return st.radius
}

function cycleRadius(st) {
    st.radius = cycleInt(st.radius, 1, 5, 3)
    return true
}

const NEIGHBOURS_4 = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]

// --- Sensores ---------------------------------------------------------------

const sensorJugador = {
    id: 'sensor-jugador',
    kind: 'sensor',
    orientable: false,
    pollEvery: 2,
    portsIn: [],
    portsOut: symOut(),
    init(st) { st.radius ??= 3 },
    onInteract(st) { radiusOf(st); return cycleRadius(st) },
    eval(st, _in, ctx) {
        const r = radiusOf(st)
        const pos = playerPosOf(ctx.env)
        if (!pos)
            return symResult(0)
        const d = Math.max(Math.abs(pos.x - ctx.x), Math.abs(pos.y - ctx.y))
        if (d > r)
            return symResult(0)
        return symResult(clampLevel(Math.round(15 * (r + 1 - d) / (r + 1))))
    },
}

const sensorCriatura = {
    id: 'sensor-criatura',
    kind: 'sensor',
    orientable: false,
    pollEvery: 2,
    portsIn: [],
    portsOut: symOut(),
    init(st) { st.radius ??= 3 },
    onInteract(st) { radiusOf(st); return cycleRadius(st) },
    eval(st, _in, ctx) {
        const r = radiusOf(st)
        const custom = safe(() => ctx.env?.creatureCount?.(ctx.x, ctx.y, r), undefined)
        if (custom !== undefined && custom !== null && Number.isFinite(Number(custom)))
            return symResult(clampLevel(Number(custom)))
        let count = 0
        for (const entity of entitiesOf(ctx.env)) {
            if (entity && Number.isFinite(Number(entity.health)) && Number(entity.health) <= 0)
                continue
            const tile = entityTileOf(entity)
            if (!tile)
                continue
            const d = Math.max(Math.abs(tile.x - ctx.x), Math.abs(tile.y - ctx.y))
            if (d <= r)
                count++
        }
        return symResult(clampLevel(count))
    },
}

const sensorLuz = {
    id: 'sensor-luz',
    kind: 'sensor',
    orientable: false,
    pollEvery: 2,
    portsIn: [],
    portsOut: symOut(),
    eval(_st, _in, ctx) {
        return symResult(lightLevelOf(ctx.env, ctx.x, ctx.y))
    },
}

const sensorHora = {
    id: 'sensor-hora',
    kind: 'sensor',
    orientable: false,
    pollEvery: 2,
    portsIn: [],
    portsOut: symOut(),
    eval(_st, _in, ctx) {
        return symResult(clampLevel(Math.floor(hourPhaseOf(ctx.env) * 16)))
    },
}

const sensorCultivo = {
    id: 'sensor-cultivo',
    kind: 'sensor',
    orientable: false,
    pollEvery: 4,
    portsIn: [],
    portsOut: symOut(),
    eval(_st, _in, ctx) {
        const custom = safe(() => ctx.env?.cropMatureAt?.(ctx.x, ctx.y), undefined)
        if (custom !== undefined && custom !== null)
            return symResult(custom ? 15 : 0)
        const crops = ctx.services?.registries?.crops ?? {}
        const matureIds = new Set(['trigo-4', 'papa-3', 'zanahoria-3'])
        for (const def of Object.values(crops)) {
            const stages = def?.stages
            if (Array.isArray(stages) && stages.length)
                matureIds.add(String(stages[stages.length - 1]))
        }
        for (const [dx, dy] of NEIGHBOURS_4) {
            const tx = ctx.x + dx
            const ty = ctx.y + dy
            const view = safe(() => ctx.env?.farms?.materialize?.(tx, ty), null)
            if (view && view.def && Array.isArray(view.def.stages) && view.def.stages.length &&
                Number(view.stage) === view.def.stages.length - 1)
                return symResult(15)
            const id = safe(() => ctx.services?.blockIdAt?.(tx, ty), null)
            if (id && matureIds.has(String(id)))
                return symResult(15)
        }
        return symResult(0)
    },
}

const sensorInventario = {
    id: 'sensor-inventario',
    kind: 'sensor',
    orientable: false,
    pollEvery: 4,
    portsIn: [],
    portsOut: symOut(),
    eval(_st, _in, ctx) {
        const measure = ctx.env?.measureAt
        if (typeof measure !== 'function')
            return symResult(0)
        const own = safe(() => measure(ctx.x, ctx.y), undefined)
        if (own !== undefined && own !== null && Number.isFinite(Number(own)))
            return symResult(clampLevel(Number(own)))
        let best = 0
        for (const [dx, dy] of NEIGHBOURS_4.slice(1)) {
            const v = safe(() => measure(ctx.x + dx, ctx.y + dy), undefined)
            if (v !== undefined && v !== null && Number.isFinite(Number(v)))
                best = Math.max(best, clampLevel(Number(v)))
        }
        return symResult(best)
    },
}

const sensorHorno = {
    id: 'sensor-horno',
    kind: 'sensor',
    orientable: false,
    pollEvery: 4,
    portsIn: [],
    portsOut: symOut(),
    // Tabla fija (documentada): cocinando ⇒ round(progreso*15) (mín. 1);
    // si no, ardiendo (burnRatio>0 o burnTime>0) ⇒ 15; si no, con producto
    // listo (outputAmount>0) ⇒ 7; en otro caso 0. La rama "cocinando" va
    // primero: un horno cocinando siempre arde, y es el progreso lo útil.
    eval(_st, _in, ctx) {
        let furnace = null
        // Si hay proveedor por coordenada (furnaceAt), sus null son
        // autoritativos: el fallback furnaces.at es get-or-create y
        // devolvería un horno fantasma vacío en la propia tesela.
        const byCoord = typeof ctx.env?.furnaceAt === 'function'
        for (const [dx, dy] of NEIGHBOURS_4) {
            const tx = ctx.x + dx
            const ty = ctx.y + dy
            furnace = byCoord
                ? safe(() => ctx.env.furnaceAt(tx, ty), null)
                : safe(() => ctx.env?.furnaces?.at?.(tx, ty) ?? ctx.env?.furnaces?.get?.(tx, ty), null)
            if (furnace)
                break
        }
        if (!furnace)
            return symResult(0)
        let cook = Number(furnace.cookProgress)
        if (!Number.isFinite(cook)) {
            const total = Number(furnace.cookTotal)
            cook = Number.isFinite(Number(furnace.cookTime)) && total > 0
                ? Number(furnace.cookTime) / total : 0
        }
        cook = Math.min(1, Math.max(0, cook))
        if (cook > 0)
            return symResult(Math.max(1, clampLevel(Math.round(cook * 15))))
        const burning = Number(furnace.burnRatio) > 0 || Number(furnace.burnTime) > 0
        if (burning)
            return symResult(15)
        const ready = Number(furnace.outputAmount ?? furnace.output?.amount ?? furnace.out ?? 0)
        if (Number.isFinite(ready) && ready > 0)
            return symResult(7)
        return symResult(0)
    },
}

// --- Componentes core --------------------------------------------------------

export const CORE_SIGNAL_COMPONENTS = [
    {
        id: 'cable', kind: 'wire', orientable: false,
        channels: [{ name: 'all', dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]] }],
        portsIn: [], portsOut: [],
    },
    {
        id: 'cable-h', kind: 'wire', orientable: false,
        channels: [{ name: 'h', dirs: [[1, 0], [-1, 0]] }],
        portsIn: [], portsOut: [],
    },
    {
        id: 'cable-v', kind: 'wire', orientable: false,
        channels: [{ name: 'v', dirs: [[0, 1], [0, -1]] }],
        portsIn: [], portsOut: [],
    },
    {
        // Dos canales aislados en la misma tesela: nodos (x,y,'h') y (x,y,'v').
        id: 'cable-x', kind: 'wire', orientable: false,
        channels: [
            { name: 'h', dirs: [[1, 0], [-1, 0]] },
            { name: 'v', dirs: [[0, 1], [0, -1]] },
        ],
        portsIn: [], portsOut: [],
    },
    {
        id: 'palanca', kind: 'source', orientable: false, blockId: 'palanca',
        portsIn: [], portsOut: symOut(),
        init(st) { st.on ??= false },
        onInteract(st) { st.on = !st.on; return true },
        eval(st) { return symResult(st.on ? 15 : 0) },
    },
    {
        id: 'boton', kind: 'source', orientable: false, blockId: 'boton',
        portsIn: [], portsOut: symOut(),
        // Pulso de 10 ticks al interactuar: activo durante las 10
        // evaluaciones siguientes (tick+1..tick+10); wakeAt apaga el pulso
        // sin esperar a otra suciedad.
        onInteract(st, ctx) { st.pulseUntil = ctx.tick + 10; return true },
        eval(st, _in, ctx) {
            const until = Number(st.pulseUntil)
            const active = Number.isFinite(until) && ctx.tick <= until
            if (active)
                st.wakeAt = Math.floor(until) + 1
            return symResult(active ? 15 : 0)
        },
    },
    {
        id: 'placa-presion', kind: 'sensor', orientable: false, pollEvery: 2, blockId: 'placa-presion',
        portsIn: [], portsOut: symOut(),
        eval(_st, _in, ctx) {
            const custom = safe(() => ctx.env?.plateAt?.(ctx.x, ctx.y), undefined)
            if (custom !== undefined && custom !== null)
                return symResult(Number(custom) > 0 ? 15 : 0)
            const pos = playerPosOf(ctx.env)
            if (pos && pos.x === ctx.x && pos.y === ctx.y)
                return symResult(15)
            for (const entity of entitiesOf(ctx.env)) {
                const tile = entityTileOf(entity)
                if (tile && tile.x === ctx.x && tile.y === ctx.y)
                    return symResult(15)
            }
            return symResult(0)
        },
    },
    {
        id: 'fuente-senal', kind: 'source', orientable: false, blockId: 'fuente-senal',
        portsIn: [], portsOut: symOut(),
        eval() { return symResult(15) },
    },
    {
        // Actuator sin swap de textura en A: refleja la potencia recibida en
        // su estado (powerAt/at lo exponen); C/B podrán permutar el tile a
        // `lampara-encendida` si su host lo soporta.
        id: 'lampara-senal', kind: 'actuator', orientable: false, blockId: 'lampara-senal',
        portsIn: symIn(), portsOut: [],
        init(st) { st.level ??= 0 },
        eval(st, inVals) {
            const level = clampLevel(Math.max(
                inVals['in-e'] ?? 0, inVals['in-w'] ?? 0, inVals['in-n'] ?? 0, inVals['in-s'] ?? 0))
            st.level = level
            return {}
        },
    },
    {
        id: 'repetidor', kind: 'gate', orientable: true, blockId: 'repetidor',
        portsIn: BACK_IN, portsOut: FRONT_OUT,
        init(st) { st.delay ??= 1; st.out ??= 0 },
        onInteract(st) {
            st.delay = cycleInt(st.delay, 1, 4, 1)
            st.queue = []
            return true
        },
        // Diodo: solo lee el puerto trasero. Cola de (tickVencimiento, nivel);
        // wakeAt = vencimiento de la cabeza para despertar al tick exacto.
        eval(st, inVals, ctx) {
            st.delay = intInRange(st.delay, 1, 4, 1)
            if (!Array.isArray(st.queue))
                st.queue = []
            const input = clampLevel(inVals.in ?? 0)
            const lastTarget = st.queue.length ? st.queue[st.queue.length - 1].level : (st.out ?? 0)
            if (input !== lastTarget)
                st.queue.push({ at: ctx.tick + st.delay, level: input })
            let out = clampLevel(st.out ?? 0)
            while (st.queue.length && Number(st.queue[0].at) <= ctx.tick)
                out = clampLevel(st.queue.shift().level)
            st.out = out
            if (st.queue.length)
                st.wakeAt = Math.max(ctx.tick + 1, Math.floor(Number(st.queue[0].at)) || ctx.tick + 1)
            return { out }
        },
    },
    {
        id: 'inversor', kind: 'gate', orientable: true, blockId: 'inversor',
        portsIn: BACK_IN, portsOut: FRONT_OUT,
        eval(_st, inVals) { return { out: clampLevel(15 - clampLevel(inVals.in ?? 0)) } },
    },
    {
        id: 'temporizador', kind: 'gate', orientable: true, blockId: 'temporizador',
        portsIn: [], portsOut: FRONT_OUT,
        init(st) { st.period ??= 4 },
        onInteract(st, ctx) {
            st.period = cycleInt(st.period, 2, 16, 4)
            st.startTick = ctx.tick
            return true
        },
        // Onda cuadrada: ON durante ceil(periodo/2) ticks de cada periodo.
        // wakeAt = tick+1 siempre: el temporizador se reevalúa cada tick.
        eval(st, _in, ctx) {
            st.period = intInRange(st.period, 2, 16, 4)
            if (!Number.isFinite(Number(st.startTick)))
                st.startTick = ctx.tick
            const period = st.period
            const phase = ((ctx.tick - st.startTick) % period + period) % period
            const on = phase < Math.ceil(period / 2)
            st.wakeAt = ctx.tick + 1
            return { out: on ? 15 : 0 }
        },
    },
    {
        id: 'detector-flanco', kind: 'gate', orientable: true, blockId: 'detector-flanco',
        portsIn: BACK_IN, portsOut: FRONT_OUT,
        init(st) { st.prevIn ??= 0 },
        // Pulso de 1 tick ante un flanco ascendente (0 → >0).
        eval(st, inVals, ctx) {
            const input = clampLevel(inVals.in ?? 0)
            const prev = clampLevel(st.prevIn ?? 0)
            if (input > 0 && prev === 0)
                st.pulseTick = ctx.tick
            st.prevIn = input
            const active = Number.isFinite(Number(st.pulseTick)) && Number(st.pulseTick) === ctx.tick
            if (active)
                st.wakeAt = ctx.tick + 1
            return { out: active ? 15 : 0 }
        },
    },
    {
        id: 'compuerta-and', kind: 'gate', orientable: true, blockId: 'compuerta-and',
        portsIn: [P('a', -1, 0), P('b', 0, 1)], portsOut: FRONT_OUT,
        eval(_st, inVals) { return { out: clampLevel(Math.min(inVals.a ?? 0, inVals.b ?? 0)) } },
    },
    {
        id: 'compuerta-or', kind: 'gate', orientable: true, blockId: 'compuerta-or',
        portsIn: [P('a', -1, 0), P('b', 0, 1)], portsOut: FRONT_OUT,
        eval(_st, inVals) { return { out: clampLevel(Math.max(inVals.a ?? 0, inVals.b ?? 0)) } },
    },
    {
        id: 'compuerta-xor', kind: 'gate', orientable: true, blockId: 'compuerta-xor',
        portsIn: [P('a', -1, 0), P('b', 0, 1)], portsOut: FRONT_OUT,
        eval(_st, inVals) {
            const a = clampLevel(inVals.a ?? 0)
            const b = clampLevel(inVals.b ?? 0)
            return { out: a !== b ? clampLevel(Math.max(a, b)) : 0 }
        },
    },
    {
        id: 'memoria-sr', kind: 'gate', orientable: true, blockId: 'memoria-sr',
        portsIn: [P('set', -1, 0), P('reset', 0, 1)], portsOut: FRONT_OUT,
        init(st) { st.mem ??= false },
        // Set tiene prioridad si ambos llegan en el mismo tick (documentado).
        eval(st, inVals) {
            if ((inVals.set ?? 0) > 0)
                st.mem = true
            else if ((inVals.reset ?? 0) > 0)
                st.mem = false
            return { out: st.mem ? 15 : 0 }
        },
    },
    {
        id: 'contador', kind: 'gate', orientable: true, blockId: 'contador',
        portsIn: [P('clk', -1, 0), P('rst', 0, 1)], portsOut: FRONT_OUT,
        init(st) { st.value ??= 0 },
        onInteract(st) { st.value = 0; st.prevClk = false; return true },
        // Flanco ascendente suma 1; salida = valor mod 16; rst>0 pone a 0
        // (y tiene prioridad sobre el flanco de ese tick).
        eval(st, inVals) {
            let value = Number(st.value)
            if (!Number.isFinite(value) || value < 0)
                value = 0
            value = Math.floor(value) % 16
            if ((inVals.rst ?? 0) > 0) {
                value = 0
            } else {
                const clk = (inVals.clk ?? 0) > 0
                if (clk && !st.prevClk)
                    value = (value + 1) % 16
            }
            st.prevClk = (inVals.clk ?? 0) > 0
            st.value = value
            return { out: value }
        },
    },
    {
        id: 'comparador', kind: 'gate', orientable: true, blockId: 'comparador',
        // Entradas: front (delante) y side (izquierda); salida por BACK.
        portsIn: [P('front', 1, 0), P('side', 0, 1)], portsOut: [P('out', -1, 0)],
        eval(_st, inVals) {
            const front = clampLevel(inVals.front ?? 0)
            const side = clampLevel(inVals.side ?? 0)
            return { out: front >= side ? front : 0 }
        },
    },
    sensorJugador,
    sensorCriatura,
    sensorLuz,
    sensorHora,
    sensorCultivo,
    sensorInventario,
    sensorHorno,
]

export const CORE_SIGNAL_IDS = CORE_SIGNAL_COMPONENTS.map(def => def.id)

/**
 * Registra las defs core a través de `registerFn` (api.registerSignalComponent
 * con currentMod='core'); el llamador decide el dueño. Devuelve las entradas.
 */
export function registerCoreSignalComponents(registerFn) {
    if (typeof registerFn !== 'function')
        return []
    const out = []
    for (const def of CORE_SIGNAL_COMPONENTS) {
        try {
            const entry = registerFn(def)
            if (entry)
                out.push(entry)
        } catch {}
    }
    return out
}

export { boolLevel }
