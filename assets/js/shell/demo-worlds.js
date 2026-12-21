"use strict"

/**
 * Mundos demo efímeros `?world=demo-*` (Etapa IV-C), patrón debug-world:
 * plataforma plana propia (independiente del terreno generado), fixtures
 * con origen 'mod' y jugador recolocado. Nunca persisten.
 *
 * Cableado del orquestador (en shell/game-shell.js, igual que debug):
 *  1. resolveWorld: si el candidato es `demo-*` conocido, devolver
 *     {worldId: id, meta:{id, name, seed:id, ...}, seed:id} SIN crear mundo
 *     en localStorage (texto exacto en la entrega de C).
 *  2. installShell: tras installDebugWorld, llamar
 *     installDemoWorlds({map, player, seed, worldId, mechanisms}) y guardar
 *     la fachada como `demoWorlds` en la facade del shell.
 *
 * Las demos se construyen SOLO con APIs reales vía facades defensivas
 * (circuits/auto/machines/farms si están; mechanisms.setAt para facing/
 * puerta/pistón/plataforma). Sin host de A/B, los bloques quedan colocados
 * y visibles (la lógica completa se valida tras integrar A/B).
 */
import { Cord } from '../ui/measures/cord.js'
import { getRegistries } from '../mods/api.js'
import { BLOCKS, ITEMS } from '../graphics/game_assets.js'
import { installDemoAgricultor, installDemoComercio, installDemoHerreria } from './economy.js'
import { installDemoNavegacion } from './npcs.js'
import { installDemoAldea, installDemoExpedicion } from './structures.js'
import { installVillageDemo } from './villages.js'

export const DEMO_IDS = [
    'demo-puerta', 'demo-logica', 'demo-almacen', 'demo-fundicion',
    'demo-granja', 'demo-programable', 'demo-mod', 'demo-contador',
    'demo-agricultor', 'demo-comercio', 'demo-herreria', 'demo-navegacion',
    'demo-aldea', 'demo-expedicion', 'demo-aldea-v6',
]
const DEMO_NAMES = {
    'demo-puerta': 'Puerta y placa',
    'demo-logica': 'Puertas lógicas',
    'demo-almacen': 'Almacén automático',
    'demo-fundicion': 'Fundición automática',
    'demo-granja': 'Granja automática',
    'demo-programable': 'Cadena programable',
    'demo-mod': 'Máquina de mod',
    'demo-contador': 'Contador binario',
    'demo-agricultor': 'Agricultor patatero',
    'demo-comercio': 'Comercio patatero',
    'demo-herreria': 'Herrería patatera',
    'demo-navegacion': 'Navegación de habitantes',
    'demo-aldea': 'Aldea patatera',
    'demo-expedicion': 'Expedición: ruinas y santuario',
    'demo-aldea-v6': 'Aldea V.6: plaza, pozo y calles',
}

export function resolveDemoWorld(id) {
    if (typeof id !== 'string' || !DEMO_IDS.includes(id))
        return null
    return {
        worldId: id,
        meta: { id, name: DEMO_NAMES[id], seed: id, mods: [], generator: 'default', genVersion: 1 },
        seed: id,
        demo: true,
    }
}

export function installDemoWorlds({ map, player, seed = null, worldId = null, mechanisms = null,
    structures = null, npcs = null, economy = null, settlements = null, entities = null, farms = null, chest = null } = {}) {
    // Las facades de Etapa V se pasan EXPLÍCITAS: durante installShell
    // `__game.shell` aún es null (se publica al final), así que los
    // builders que resuelven vía __game.shell verían null y caerían a
    // hosts efímeros o no harían nada (verificado en demo-aldea).
    const id = DEMO_IDS.includes(worldId) ? worldId
        : DEMO_IDS.includes(seed) ? seed : null
    if (!id || !map || !player)
        return null

    const registry = getRegistries()?.blocks ?? {}
    const graphic = name => BLOCKS[name] ?? registry[name] ?? ITEMS[name] ?? null
    const placed = []
    const putPositions = []
    const put = (x, y, name) => {
        const g = graphic(name)
        if (!g)
            return false
        map.set_map(new Cord(x, y), g, 'mod')
        placed.push(name)
        putPositions.push({ x, y, name })
        return true
    }
    const give = (name, n = 1) => {
        const g = graphic(name)
        if (!g)
            return
        for (let i = 0; i < n; i++)
            player.inventory?.add_item?.(g)
    }
    const mech = () => {
        try { return mechanisms ?? globalThis.__game?.shell?.mechanisms ?? null } catch { return null }
    }
    const setFacing = (x, y, facing) => {
        try { mech()?.setAt?.(x, y, { facing }) } catch {}
    }

    // Plataforma propia: suelo en y=6 (x 0..34), aire limpio encima. Así la
    // demo se ve igual sea cual sea el terreno de la semilla `demo-*`.
    for (let x = 0; x <= 34; x++) {
        put(x, 6, 'cobblestone')
        for (let y = 7; y <= 12; y++)
            put(x, y, 'air')
    }

    const F = 7 // fila de fixtures sobre el suelo
    // Spawn propio para las demos de Etapa V (su builder aplana su parcela
    // en el terreno real, no en la plataforma genérica de arriba).
    let spawnOverride = null
    switch (id) {
        case 'demo-puerta': {
            // Muro con puerta en x=10, placa delante, palanca y pistón+bloques.
            for (let y = F; y <= F + 2; y++)
                if (y !== F)
                    put(10, y, 'cobblestone')
            put(10, F, 'puerta')
            mech()?.setAt?.(10, F, { manualOpen: false })
            put(8, F, 'placa-presion')
            put(9, F, 'cable')
            put(12, F, 'palanca')
            put(14, F, 'piston')
            setFacing(14, F, 0)
            put(15, F, 'cobblestone'); put(16, F, 'tierra')
            put(18, F, 'piston-adhesivo')
            setFacing(18, F, 0)
            put(19, F, 'tronco')
            put(21, F, 'plataforma')
            setFacing(21, F, 0)
            give('llave', 1); give('puerta', 1); give('piston', 1)
            break
        }
        case 'demo-logica': {
            const row = ['fuente-senal', 'palanca', 'compuerta-and', 'compuerta-or',
                'inversor', 'compuerta-xor', 'memoria-sr', 'temporizador',
                'detector-flanco', 'repetidor', 'comparador', 'contador']
            row.forEach((name, i) => put(2 + i * 2, F, name))
            for (let i = 0; i < row.length - 1; i++)
                put(3 + i * 2, F, 'cable')
            put(4, F + 2, 'lampara-senal'); put(8, F + 2, 'lampara-senal-encendida')
            put(12, F + 2, 'lampara-senal'); put(16, F + 2, 'lampara-senal')
            setFacing(2 + row.indexOf('repetidor') * 2, F, 0)
            give('cable', 8); give('temporizador', 1); give('repetidor', 1)
            break
        }
        case 'demo-almacen': {
            put(4, F, 'cofre')
            put(5, F, 'tolva'); setFacing(5, F, 0)
            put(6, F, 'conducto'); setFacing(6, F, 0)
            put(7, F, 'conducto'); setFacing(7, F, 0)
            put(8, F, 'clasificador'); setFacing(8, F, 0)
            put(9, F, 'cofre')
            put(10, F, 'fabrica'); setFacing(10, F, 2)
            put(14, F, 'tolva'); setFacing(14, F, 3)
            put(18, F, 'sensor-inventario')
            give('tolva', 2); give('conducto', 4); give('clasificador', 1)
            break
        }
        case 'demo-fundicion': {
            put(4, F, 'cofre')
            put(5, F, 'tolva'); setFacing(5, F, 0)
            put(6, F, 'horno')
            put(7, F, 'tolva'); setFacing(7, F, 0)
            put(8, F, 'conducto'); setFacing(8, F, 0)
            put(9, F, 'cofre')
            put(12, F, 'sensor-horno')
            give('trigo-4', 8); give('tronco', 4)
            break
        }
        case 'demo-granja': {
            for (let x = 4; x <= 10; x++) {
                put(x, F, 'labrada-humeda')
                put(x, F + 1, 'trigo-4')
            }
            put(4, F + 3, 'agua')
            put(12, F, 'segadora'); setFacing(12, F, 2)
            put(14, F, 'sensor-cultivo')
            // Si farms está instalado, planta de verdad en dos surcos.
            try {
                const farms = globalThis.__game?.shell?.farms
                farms?.plantAt?.(4, F + 1)
                farms?.plantAt?.(6, F + 1)
            } catch {}
            give('semilla-trigo', 8); give('segadora', 1)
            break
        }
        case 'demo-programable': {
            // Cadena en L: tres bloques de comandos hacia el este y giro.
            put(3, F, 'bloque-comandos'); setFacing(3, F, 0)
            put(4, F, 'bloque-comandos'); setFacing(4, F, 0)
            put(5, F, 'bloque-comandos'); setFacing(5, F, 1)
            put(5, F + 1, 'bloque-comandos'); setFacing(5, F + 1, 1)
            put(3, F + 2, 'palanca')
            put(4, F + 2, 'cable')
            put(6, F + 2, 'lampara-senal')
            // Config vía facade de A si existe (facing/trigger/conditional).
            try {
                const cb = globalThis.__game?.shell?.commandBlock
                for (const [x, y] of [[3, F], [4, F], [5, F + 1]])
                    cb?.configure?.(x, y, { trigger: 'signal-edge', conditional: x !== 3 })
            } catch {}
            give('bloque-comandos', 2); give('llave', 1)
            break
        }
        case 'demo-mod': {
            // Prensa del test-mod (B): si el bloque no está registrado, se
            // deja marcador de lámpara (la evidencia lo anota).
            const hasPrensa = Boolean(graphic('prensa-patata'))
            if (hasPrensa) {
                put(6, F, 'prensa-patata')
                setFacing(6, F, 0)
            } else {
                put(6, F, 'lampara-senal-encendida')
            }
            put(8, F, 'sensor-jugador')
            put(10, F, 'contador')
            put(3, F, 'cofre')
            give('papa', 8); give('pure-papa', 2)
            break
        }
        case 'demo-contador': {
            put(3, F, 'boton')
            put(4, F, 'contador')
            for (let i = 0; i < 4; i++)
                put(5 + i, F, 'lampara-senal')
            put(3, F + 2, 'memoria-sr')
            put(6, F + 2, 'temporizador')
            put(9, F + 2, 'inversor')
            put(11, F, 'sensor-hora')
            put(13, F, 'sensor-luz')
            for (let x = 3; x <= 9; x++)
                put(x, F + 1, 'cable-h')
            give('contador', 1); give('cable', 8)
            break
        }
        case 'demo-agricultor':
        case 'demo-comercio':
        case 'demo-herreria': {
            // Builders de Etapa V-B (shell/economy.js): resuelven facades
            // perezosas y devuelven el uid del habitante (o null sin host).
            const builder = id === 'demo-agricultor' ? installDemoAgricultor
                : id === 'demo-comercio' ? installDemoComercio : installDemoHerreria
            try {
                const bx = Math.floor(player.position.x ?? 0) + 9
                const by = typeof map.heightAt === 'function'
                    ? Math.floor(map.heightAt(bx)) + 2 : F + 1
                builder({ map, player, economy, settlements, npcs, entities, farms, chests: chest })
                spawnOverride = { x: bx, y: by }
            } catch {}
            break
        }
        case 'demo-navegacion': {
            // Builder de Etapa V-A (shell/npcs.js): corredor con escalón,
            // escaleras, pozo y puerta sobre la plataforma genérica.
            try {
                const built = installDemoNavegacion({ map, player, npcs, origin: { x: 6, y: F } })
                if (built?.origin)
                    spawnOverride = { x: built.origin.x, y: built.origin.y }
            } catch {}
            break
        }
        case 'demo-aldea-v6': {
            try {
                const demo = installVillageDemo({ map, player, structures })
                if (demo?.placement)
                    spawnOverride = { x: demo.placement.x + 1, y: demo.placement.y + 1 }
            } catch {}
            break
        }
        case 'demo-aldea':
        case 'demo-expedicion': {
            // Builders de Etapa V-C (shell/structures.js): materializan
            // estructuras reales (con habitantes vía npcs) en la plataforma.
            try {
                const builder = id === 'demo-aldea' ? installDemoAldea : installDemoExpedicion
                const res = builder({ map, player, worldId, structures })
                // El builder recoloca al jugador junto a su estructura,
                // pero el spawn genérico de abajo lo pisaría: conservarlo.
                const pl = res?.placement ?? res?.placements?.[0] ?? null
                if (pl)
                    spawnOverride = { x: pl.x + 1, y: pl.y + 2 }
            } catch {}
            break
        }
        default:
            break
    }

    // Facade de mecanismos para que facing/pistón/puerta/plataforma queden
    // registrados aunque la demo se instale antes que mechanisms
    // (observe() también registra al colocar, pero el facing necesita
    // setAt explícito). IV-C/5: se iteran los pares REALES de put()
    // ({x,y,name}); antes se desestructuraba placed.entries() como
    // [x,y,name] y el bucle era un no-op.
    try {
        const m = mech()
        if (m) {
            for (const p of putPositions)
                m.setAt?.(p.x, p.y, {})
        }
    } catch {}

    // Spawn con los primeros fixtures en cámara (tiles=5: se ve ±3).
    player.position.x = spawnOverride?.x ?? 6
    player.position.y = spawnOverride?.y ?? F
    const counts = {}
    for (const name of placed)
        counts[name] = (counts[name] ?? 0) + 1
    return { id, placed: placed.length, counts, demo: true }
}

export default installDemoWorlds
