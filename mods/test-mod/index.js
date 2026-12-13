"use strict"

import {
    registerBehavior, registerBlock, registerCommand, registerEffect, registerEntity,
    registerFood, registerGenerator, registerItem,
} from '../../assets/js/mods/api.js'
// Namespace para las APIs de Etapa IV (registerMachine/registerSignalComponent
// las implementa A en api.js): se consultan defensivamente en tiempo de
// ejecución — importar un nombre inexistente sería error de enlace.
import * as modApi from '../../assets/js/mods/api.js'

// El trigo conserva su textura: el mod de prueba no debe teñir la vegetación.

// Bloque registrado por el mod: permite comprobar que el delta guarda y
// restaura bloques de mods, no solo las identidades de BLOCKS.
registerBlock('bloque-patata', { texture: 'pasto' })

const saluda = () => 'Hola desde el mod de prueba'

// "saluda" es el comando del registro de mods; "modsaludo" es el alias que
// usa la consola de comandos del juego. La forma objeto ejercita los
// metadatos (usage/description/args) que /help y el autocompletado exponen.
registerCommand('saluda', {
    run: saluda,
    usage: '/saluda',
    description: 'Saluda desde el mod de prueba.',
    args: [],
})
registerCommand('modsaludo', saluda)

// Generador opcional: devuelve undefined para no alterar el terreno base.
// Un mod puede elegirlo con worlds.generator = 'test-mod-plano'.
registerGenerator('test-mod-plano', context => {
    if (context.y === context.height)
        return context.registry.blocks.grass
    if (context.y < context.height)
        return context.registry.blocks.tierra
    return context.registry.blocks.air
})

// Comportamiento demo de mod (Etapa III-A registerBehavior): si el jugador
// se queda cerca (entre 1.5 y 6 teselas) durante 3 s seguidos, la patata se
// queda quieta (marco) mirándolo — micro-vx hacia él solo para girar el
// frente (la histéresis del host exige |vx|>0.15). El retardo evita que el
// paseo heredado se congele al pasar junto al jugador.
registerBehavior('patata-marco', ctx => {
    const e = ctx.entity
    const pp = ctx.ia.playerPos()
    const dist = ctx.ia.distToPlayer()
    const near = pp && dist >= 1.5 && dist < 6
    ctx.state.nearFor = near ? (ctx.state.nearFor ?? 0) + (ctx.dt ?? 0.25) : 0
    if (near && ctx.state.nearFor >= 3) {
        ctx.data.marco = true
        const dir = pp.x >= e.x + e.w / 2 ? 1 : -1
        e.vx = e._facing === dir ? 0 : dir * 0.2
    } else {
        ctx.data.marco = false
        e.vx = 0
    }
})

// Entidad demo (cons2/A): camina en la dirección guardada en data.dir y
// gira al chocar con una pared (hitWall lo fija el host tras el golpe) o
// al quedarse sin suelo delante. Vida 6; data persiste por mundo. Con el
// comportamiento patata-marco activo cerca del jugador, onUpdate cede.
registerEntity({
    id: 'patata-corredora',
    texture: 'flor',
    frames: { idle: ['flor'], walk: ['flor'] },
    width: 0.8,
    height: 0.8,
    health: 6,
    gravity: 22,
    speed: 2,
    collide: true,
    persistent: true,
    behavior: 'patata-marco',
    onSpawn(ctx) {
        if (ctx.data.dir !== 1 && ctx.data.dir !== -1)
            ctx.data.dir = 1
        ctx.entity.vx = ctx.data.dir * 2
    },
    onUpdate(ctx) {
        const e = ctx.entity
        if (ctx.data.marco)
            return
        if (e.hitWall)
            ctx.data.dir = ctx.data.dir === 1 ? -1 : 1
        e.vx = ctx.data.dir * 2
    },
    onDamage(ctx) {
        ctx.data.hits = (ctx.data.hits ?? 0) + 1
    },
})

// --- Demo avanzada Etapa IV-B (§17): máquina, sensor y alimento ---
// Solo APIs públicas: si A ya expuso registerMachine/registerSignalComponent
// se usan; si no, las defs van al registro central (getRegistries) de forma
// defensiva y el host de máquinas/señales las lee en vivo en cada tick.
registerBlock('prensa-patata', { texture: 'prensa-patata' })
registerBlock('sensor-bulto', { texture: 'sensor-bulto' })
registerItem('pure-papa', { texture: 'pure-papa' })
registerFood('pure-papa', 5)

function registerMachineDemo(def) {
    try {
        if (typeof modApi.registerMachine === 'function') {
            modApi.registerMachine(def)
            return
        }
        const reg = modApi.getRegistries()
        reg.machines ??= Object.create(null)
        reg.machines[def.id] = def
        reg.machineOwners ??= Object.create(null)
        reg.machineOwners[def.id] = 'test-mod'
    } catch {}
}
function registerSignalDemo(def) {
    try {
        if (typeof modApi.registerSignalComponent === 'function') {
            modApi.registerSignalComponent(def)
            return
        }
        const reg = modApi.getRegistries()
        reg.signalComponents ??= Object.create(null)
        reg.signalComponents[def.id] = def
        reg.signalComponentOwners ??= Object.create(null)
        reg.signalComponentOwners[def.id] = 'test-mod'
    } catch {}
}

// Prensa: papa×2 → pure-papa en 3 s. Consume solo al completar y solo si
// la salida tiene hueco (si no, el progreso se reinicia, nada se pierde).
registerMachineDemo({
    id: 'prensa-patata',
    blockId: 'prensa-patata',
    inSlots: 2,
    outSlots: 2,
    processSeconds: 3,
    process(ctx) {
        const seconds = ctx.processSeconds ?? 3
        if ((ctx.progress ?? 0) < seconds)
            return false
        if (!ctx.in || ctx.in.totalOf('papa') < 2) {
            ctx.resetProgress?.()
            return false
        }
        const out = { id: 'pure-papa', amount: 1 }
        if (!ctx.out || ctx.out.canInsert(out) < 1) {
            ctx.resetProgress?.()
            return false
        }
        const taken = ctx.in.extract({ id: 'papa' }, 2)
        if (!taken || taken.amount < 2) {
            if (taken)
                ctx.in.insert(taken)
            ctx.resetProgress?.()
            return false
        }
        if (ctx.out.insert(out) < 1) {
            ctx.in.insert(taken)
            ctx.resetProgress?.()
            return false
        }
        ctx.complete?.()
        return true
    },
})

// Sensor-bulto: cuenta `papa` en el contenedor adyacente ⇒ salida analógica
// 0..15 (1 por papa, capada). Lee el adaptador vía env/services/auto de
// forma defensiva; sin adaptador en las 4 vecinas, lee 0.
function readSensorBulto(ctx = {}) {
    const x = Math.floor(Number(ctx.x) || 0)
    const y = Math.floor(Number(ctx.y) || 0)
    const resolvers = [
        ctx.env?.adapterAt, ctx.env?.containerAt, ctx.services?.auto?.adapterAt,
        ctx.containers?.adapterAt, ctx.env?.measureAdapterAt,
        globalThis.__game?.shell?.auto?.adapterAt,
    ].filter(fn => typeof fn === 'function')
    for (const resolve of resolvers) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            let adapter = null
            try { adapter = resolve(x + dx, y + dy) } catch {}
            if (adapter && typeof adapter.totalOf === 'function') {
                const n = adapter.totalOf('papa')
                if (n > 0)
                    return Math.max(0, Math.min(15, Math.floor(n)))
            }
        }
    }
    if (typeof ctx.env?.totalOfAt === 'function') {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const n = Number(ctx.env.totalOfAt(x + dx, y + dy, 'papa')) || 0
            if (n > 0)
                return Math.max(0, Math.min(15, Math.floor(n)))
        }
    }
    return 0
}
const sensorBultoDef = {
    id: 'sensor-bulto',
    kind: 'sensor',
    blockId: 'sensor-bulto',
    pollEvery: 2,
    portsIn: [],
    portsOut: [{ name: 'out', dx: 1, dy: 0 }],
    read: ctx => readSensorBulto(ctx),
    measure: ctx => readSensorBulto(ctx),
    eval: (st, inVals, ctx) => ({ out: readSensorBulto(ctx) }),
}
registerSignalDemo(sensorBultoDef)

// /patatometro: cuenta las papas de entrada de la prensa más cercana.
registerCommand('patatometro', {
    run: (tokens, ctx) => {
        const shell = globalThis.__game?.shell
        const machines = shell?.machines
        if (!machines || typeof machines.list !== 'function')
            return 'No hay máquinas instaladas en este mundo.'
        const pos = ctx?.player?.position ?? shell?.player?.position ?? { x: 0, y: 0 }
        const presses = machines.list().filter(m => m.defId === 'prensa-patata')
        if (!presses.length)
            return 'No hay prensa-patata en este mundo.'
        presses.sort((a, b) => {
            const da = Math.abs(a.x - pos.x) + Math.abs(a.y - pos.y)
            const db = Math.abs(b.x - pos.x) + Math.abs(b.y - pos.y)
            return da - db
        })
        const nearest = presses[0]
        let count = 0
        try {
            count = typeof nearest.totalIn === 'function'
                ? nearest.totalIn('papa')
                : (machines.adaptersAt?.(nearest.x, nearest.y)?.in?.totalOf?.('papa') ?? 0)
        } catch {}
        return `Prensa en (${nearest.x},${nearest.y}): ${count} papa(s)`
    },
    usage: '/patatometro',
    description: 'Cuenta las papas de la prensa más cercana.',
    args: [],
})

// Efecto demo: viento ×1.5 de velocidad durante 30 s (hasta nivel 4).
registerEffect({
    id: 'viento',
    name: 'Viento',
    duration: 30,
    maxLevel: 4,
    modifiers: { speed: 1.5 },
})
