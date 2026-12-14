"use strict"
// Sonda Etapa IV-A: motor de señales real en el juego (mundo debug).
// Uso: node tests/browser/consolidation/circuits-probe.mjs [base]
//   (base por defecto http://127.0.0.1:8981/)
// Instala circuits vía import dinámico (el cableado en game-shell lo hace el
// orquestador; la instalación es idempotente) con autoTick=false para medir
// retardos/periodos en ticks lógicos exactos vía step() manual.
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents, shot } from '../../lib/cdp.mjs'
import { mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8981/').replace(/\/*$/, '/')
const EVID = process.env.CIRCUITS_EVIDENCE
    ?? path.join(os.homedir(), 'Develop', '.tmp', 'etapa4-evidence', 'a')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 4000) : ''}`)
    ok ? pass++ : fail++
}

const ev = expr => evaluate(expr)

async function main() {
    clearEvents()
    mkdirSync(EVID, { recursive: true })
    await launch({ url: 'about:blank', width: 1280, height: 720 })
    try {
        await navigate(BASE + 'game.html?world=debug')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)

        const setup = await ev(`(async () => {
          window.__pState = { light: 0.5, phase: 0.25, measure: null, furnace: null }
          const mod = await import('/assets/js/shell/circuits.js')
          const frame = window.__game.frame
          const facade = mod.installCircuits({
            map: frame.map, player: frame.player, camera: frame.camera,
            world: frame.world, worldId: 'debug', autoTick: false,
            env: {
              player: frame.player,
              lightAt: () => window.__pState.light,
              timePhase: () => window.__pState.phase,
              measureAt: (x, y) => window.__pState.measure && window.__pState.measure[x + ',' + y],
              furnaceAt: (x, y) => window.__pState.furnace && window.__pState.furnace[x + ',' + y],
            },
          })
          window.__C = facade
          facade.setAutoTick(false)
          const regs = window.__mods.api.getRegistries()
          return {
            coreIds: Object.keys(regs.signalComponents ?? {}).sort(),
            tick: facade.tick,
            player: { x: frame.player.position.x, y: frame.player.position.y },
          }
        })()`)
        const coreExpected = ['cable', 'cable-h', 'cable-v', 'cable-x', 'palanca', 'boton',
            'placa-presion', 'fuente-senal', 'lampara-senal', 'repetidor', 'inversor',
            'temporizador', 'detector-flanco', 'compuerta-and', 'compuerta-or', 'compuerta-xor',
            'memoria-sr', 'contador', 'comparador', 'sensor-jugador', 'sensor-criatura',
            'sensor-luz', 'sensor-hora', 'sensor-cultivo', 'sensor-inventario', 'sensor-horno']
        check('defs core registradas por la API (owner core, 26 ids)',
            coreExpected.every(id => setup.coreIds.includes(id)),
            `registradas=${setup.coreIds.length} faltan=${coreExpected.filter(id => !setup.coreIds.includes(id)).join(',')}`)

        const clearArea = (x0, x1, y0, y1) => ev(`(() => {
          for (let y = ${y0}; y <= ${y1}; y++)
            for (let x = ${x0}; x <= ${x1}; x++) window.__C.removeAt(x, y)
          return true
        })()`)
        const steps = n => ev(`(() => { for (let i = 0; i < ${n}; i++) window.__C.step(); return window.__C.tick })()`)

        // --- Tablas de verdad AND / OR / XOR / NOT -------------------------------
        async function gateLevel(type, a, b) {
            return ev(`(() => {
              const C = window.__C
              for (let y = 11; y <= 14; y++) for (let x = 18; x <= 23; x++) C.removeAt(x, y)
              C.placeAt(20, 12, ${JSON.stringify(type)}, 'east')
              if (${a ? 'true' : 'false'}) C.placeAt(19, 12, 'fuente-senal')
              if (${b ? 'true' : 'false'}) C.placeAt(20, 13, 'fuente-senal')
              for (let i = 0; i < 6; i++) C.step()
              return C.powerAt(20, 12)
            })()`)
        }
        const combos = [[0, 0], [0, 1], [1, 0], [1, 1]]
        const tables = {
            'compuerta-and': [0, 0, 0, 15],
            'compuerta-or': [0, 15, 15, 15],
            'compuerta-xor': [0, 15, 15, 0],
        }
        for (const [type, expected] of Object.entries(tables)) {
            const got = []
            for (const [a, b] of combos)
                got.push(await gateLevel(type, !!a, !!b))
            check(`tabla de verdad ${type} = [${expected.join(',')}]`,
                JSON.stringify(got) === JSON.stringify(expected), `got=${got.join(',')}`)
        }
        const notLevel = async withSource => ev(`(() => {
          const C = window.__C
          for (let y = 11; y <= 14; y++) for (let x = 18; x <= 23; x++) C.removeAt(x, y)
          C.placeAt(20, 12, 'inversor', 'east')
          if (${withSource ? 'true' : 'false'}) C.placeAt(19, 12, 'fuente-senal')
          for (let i = 0; i < 6; i++) C.step()
          return C.powerAt(20, 12)
        })()`)
        const notGot = [await notLevel(false), await notLevel(true)]
        check('tabla de verdad inversor (NOT): 0->15, 15->0',
            notGot[0] === 15 && notGot[1] === 0, `got=${notGot.join(',')}`)

        // --- Atenuación de cable ---------------------------------------------------
        await clearArea(1, 8, 11, 13)
        const attenuation = await ev(`(() => {
          const C = window.__C
          C.placeAt(2, 12, 'fuente-senal')
          for (let x = 3; x <= 6; x++) C.placeAt(x, 12, 'cable')
          for (let i = 0; i < 8; i++) C.step()
          return [3, 4, 5, 6].map(x => C.powerAt(x, 12))
        })()`)
        check('atenuación de cable: fuente15 -> cable 15,14,13,12',
            JSON.stringify(attenuation) === '[15,14,13,12]', `got=${attenuation.join(',')}`)

        // --- Cruce cable-x aislado ---------------------------------------------------
        await clearArea(8, 14, 13, 19)
        const crossH = await ev(`(() => {
          const C = window.__C
          C.placeAt(9, 16, 'fuente-senal')
          C.placeAt(10, 16, 'cable-x')
          C.placeAt(11, 16, 'cable')
          C.placeAt(10, 17, 'cable')
          C.placeAt(10, 15, 'cable')
          for (let i = 0; i < 8; i++) C.step()
          return {
            east: C.powerAt(11, 16), north: C.powerAt(10, 17), south: C.powerAt(10, 15),
            levelH: C.levelAt(10, 16, 'h'), levelV: C.levelAt(10, 16, 'v'),
          }
        })()`)
        check('cable-x: canal h alimenta este sin tocar norte/sur',
            crossH.east === 14 && crossH.north === 0 && crossH.south === 0, JSON.stringify(crossH))
        check('levelAt con canal en cable-x: canal v === 0 aunque h esté encendido',
            crossH.levelV === 0 && crossH.levelH > 0, JSON.stringify(crossH))
        const crossV = await ev(`(() => {
          const C = window.__C
          C.removeAt(9, 16)
          C.placeAt(10, 17, 'fuente-senal')
          for (let i = 0; i < 8; i++) C.step()
          return { east: C.powerAt(11, 16), south: C.powerAt(10, 15) }
        })()`)
        check('cable-x: canal v alimenta sur sin tocar este',
            crossV.south === 14 && crossV.east === 0, JSON.stringify(crossV))

        // --- Repetidor: retardo en ticks + diodo --------------------------------------
        await clearArea(18, 23, 15, 17)
        const repeater = await ev(`(() => {
          const C = window.__C
          C.placeAt(20, 16, 'repetidor', 'east', { delay: 3 })
          for (let i = 0; i < 3; i++) C.step()
          C.placeAt(19, 16, 'fuente-senal')
          C.step()
          const tickIn = C.tick
          const outAtIn = C.powerAt(20, 16)
          let tickOut = -1
          for (let i = 0; i < 10 && tickOut < 0; i++) {
            C.step()
            if (C.powerAt(20, 16) > 0) tickOut = C.tick
          }
          C.removeAt(19, 16)
          for (let i = 0; i < 6; i++) C.step()
          const afterFall = C.powerAt(20, 16)
          C.placeAt(21, 16, 'fuente-senal')
          for (let i = 0; i < 6; i++) C.step()
          const diodeOut = C.powerAt(20, 16)
          return { tickIn, tickOut, diff: tickOut - tickIn, outAtIn, afterFall, diodeOut, delay: C.at(20, 16)?.state?.delay }
        })()`)
        check('repetidor delay=3: salida llega 3 ticks tras leer entrada',
            repeater.outAtIn === 0 && repeater.diff === 3 && repeater.afterFall === 0,
            JSON.stringify(repeater))
        check('repetidor es diodo: fuente frontal no alimenta la salida',
            repeater.diodeOut === 0, JSON.stringify(repeater))

        // --- Detector de flanco ---------------------------------------------------------
        await clearArea(18, 23, 17, 19)
        const edge = await ev(`(() => {
          const C = window.__C
          C.placeAt(20, 18, 'detector-flanco', 'east')
          for (let i = 0; i < 3; i++) C.step()
          C.placeAt(19, 18, 'fuente-senal')
          C.step()
          const pulse = C.powerAt(20, 18)
          C.step()
          const next = C.powerAt(20, 18)
          C.step(); C.step()
          const held = C.powerAt(20, 18)
          C.removeAt(19, 18)
          C.step()
          C.placeAt(19, 18, 'fuente-senal')
          C.step()
          const pulse2 = C.powerAt(20, 18)
          return { pulse, next, held, pulse2 }
        })()`)
        check('detector-flanco: pulso 1 tick por flanco ascendente (sin repetir con nivel alto)',
            edge.pulse === 15 && edge.next === 0 && edge.held === 0 && edge.pulse2 === 15,
            JSON.stringify(edge))

        // --- Temporizador (oscilador) ------------------------------------------------------
        await clearArea(18, 23, 19, 21)
        const timer = await ev(`(() => {
          const C = window.__C
          C.placeAt(20, 20, 'temporizador', 'east', { period: 4 })
          const seq = []
          for (let i = 0; i < 14; i++) {
            C.step()
            seq.push([C.tick, C.powerAt(20, 20)])
          }
          const rises = seq.filter(([, v], i) => v > 0 && (i === 0 || seq[i - 1][1] === 0)).map(([t]) => t)
          return { seq, rises, periodDiff: rises.length > 1 ? rises[1] - rises[0] : null, hasZero: seq.some(([, v]) => v === 0), hasOn: seq.some(([, v]) => v > 0) }
        })()`)
        check('temporizador periodo=4: oscila con flancos cada 4 ticks',
            timer.hasZero && timer.hasOn && timer.periodDiff === 4, JSON.stringify(timer))

        // --- Memoria SR ------------------------------------------------------------------------
        await clearArea(3, 8, 17, 21)
        const sr = await ev(`(() => {
          const C = window.__C
          C.placeAt(5, 18, 'memoria-sr', 'east')
          for (let i = 0; i < 3; i++) C.step()
          const initial = C.powerAt(5, 18)
          C.placeAt(4, 18, 'fuente-senal')
          for (let i = 0; i < 3; i++) C.step()
          const afterSet = C.powerAt(5, 18)
          C.removeAt(4, 18)
          for (let i = 0; i < 3; i++) C.step()
          const heldSet = C.powerAt(5, 18)
          C.placeAt(5, 19, 'fuente-senal')
          for (let i = 0; i < 3; i++) C.step()
          const afterReset = C.powerAt(5, 18)
          C.removeAt(5, 19)
          for (let i = 0; i < 3; i++) C.step()
          return { initial, afterSet, heldSet, afterReset, heldReset: C.powerAt(5, 18) }
        })()`)
        check('memoria-sr: set/reset por pulsos conserva el estado',
            sr.initial === 0 && sr.afterSet === 15 && sr.heldSet === 15 && sr.afterReset === 0 && sr.heldReset === 0,
            JSON.stringify(sr))

        // --- Contador + comparador (analógicos) ---------------------------------------------------
        await clearArea(3, 8, 19, 23)
        const counter = await ev(`(() => {
          const C = window.__C
          C.placeAt(5, 20, 'contador', 'east')
          for (let i = 0; i < 3; i++) C.step()
          const zero = C.powerAt(5, 20)
          C.placeAt(4, 20, 'fuente-senal')
          for (let i = 0; i < 4; i++) C.step()
          const one = C.powerAt(5, 20)
          C.removeAt(4, 20); C.step()
          C.placeAt(4, 20, 'fuente-senal'); C.step()
          const two = C.powerAt(5, 20)
          C.placeAt(5, 21, 'fuente-senal'); C.step()
          return { zero, one, two, afterReset: C.powerAt(5, 20) }
        })()`)
        check('contador: flanco ascendente suma (salida=valor mod 16) y rst pone a 0',
            counter.zero === 0 && counter.one === 1 && counter.two === 2 && counter.afterReset === 0,
            JSON.stringify(counter))
        await clearArea(10, 18, 19, 23)
        const comparator = await ev(`(() => {
          const C = window.__C
          C.placeAt(12, 20, 'comparador', 'east')
          C.placeAt(16, 20, 'fuente-senal')
          C.placeAt(15, 20, 'cable'); C.placeAt(14, 20, 'cable'); C.placeAt(13, 20, 'cable')
          C.placeAt(12, 21, 'fuente-senal')
          for (let i = 0; i < 8; i++) C.step()
          const frontLevel = C.powerAt(13, 20)
          const blocked = C.powerAt(12, 20)
          C.removeAt(12, 21)
          for (let i = 0; i < 6; i++) C.step()
          return { frontLevel, blocked, open: C.powerAt(12, 20) }
        })()`)
        check('comparador: front<side -> 0; front>=side -> front (13)',
            comparator.frontLevel === 13 && comparator.blocked === 0 && comparator.open === 13,
            JSON.stringify(comparator))

        // --- powerInto: entrega direccional desde vecinas -----------------------------------
        await clearArea(8, 14, 14, 18)
        await clearArea(18, 23, 14, 18)
        const into = await ev(`(() => {
          const C = window.__C
          C.placeAt(9, 16, 'fuente-senal')
          C.placeAt(10, 16, 'cable-x')
          C.placeAt(11, 16, 'cable')
          C.placeAt(10, 17, 'cable')
          C.placeAt(10, 15, 'cable')
          C.placeAt(20, 16, 'inversor', 'east')
          for (let i = 0; i < 8; i++) C.step()
          return {
            fuenteAlEste: C.powerInto(10, 16),
            cruzAlEste: C.powerInto(11, 16),
            cruzAlNorte: C.powerInto(10, 17),
            cruzAlSur: C.powerInto(10, 15),
            inversorNivel: C.powerAt(20, 16),
            inversorAlEste: C.powerInto(21, 16),
            inversorAlOeste: C.powerInto(19, 16),
            sinVecinos: C.powerInto(0, 25),
          }
        })()`)
        check('powerInto: fuente al oeste entrega al este; inversor (salida frontal) entrega al este y NO al oeste pese a nivel 15',
            into.fuenteAlEste === 15 && into.inversorNivel === 15 &&
            into.inversorAlEste === 15 && into.inversorAlOeste === 0,
            JSON.stringify(into))
        check('powerInto: cable-x entrega al este por canal h y 0 al norte/sur por canal v sin señal',
            into.cruzAlEste > 0 && into.cruzAlNorte === 0 && into.cruzAlSur === 0 && into.sinVecinos === 0,
            JSON.stringify(into))

        // --- Sensores por env REAL (integración IV: el shell ya instala
        // circuits con env real; se ejercita de extremo a extremo) -------
        await clearArea(22, 28, 21, 25)
        const sensors = await ev(`(async () => {
          const C = window.__C
          const sh = window.__game.shell
          const GA = await import('/assets/js/graphics/game_assets.js')
          const prevTime = sh.getWorldTime()
          C.placeAt(23, 22, 'sensor-luz'); C.placeAt(24, 22, 'sensor-hora')
          C.placeAt(25, 22, 'sensor-inventario'); C.placeAt(26, 22, 'sensor-horno')
          C.placeAt(27, 22, 'sensor-jugador', 'east', { radius: 2 })
          // Inventario real: cofre al sur del sensor con 1 stack y luego 10
          sh.map.set_map({ x: 25, y: 23 }, GA.BLOCKS.cofre, 'player')
          const chest = sh.chest.at(25, 23)
          sh.map.set_map({ x: 26, y: 23 }, GA.BLOCKS.horno, 'player')
          const furnace = sh.furnace.at(26, 23)
          // Hora exacta: fase 0.25 => 4 (floor(0.25*16)
          sh.setWorldTime(6000)
          chest.add(GA.BLOCKS.tronco, 64)
          for (let i = 0; i < 8; i++) C.step()
          const first = {
            luz: C.powerAt(23, 22), hora: C.powerAt(24, 22),
            inv: C.powerAt(25, 22),
          }
          const invPoco = first.inv
          // Más llenado => medida mayor o igual (monótona, acotada 0..15)
          for (let s = 0; s < 9; s++) chest.add(GA.BLOCKS.tronco, 64)
          // Horno listo: producto sin cocinar ni arder => 7 (tabla fija A)
          furnace.cookTime = 0; furnace.burnTime = 0; furnace.burnTotal = 10
          furnace.outputType = GA.ITEMS.empanadillas; furnace.outputAmount = 4
          for (let i = 0; i < 8; i++) C.step()
          first.hornoDone = C.powerAt(26, 22)
          first.invLleno = C.powerAt(25, 22)
          // Fase 0.5 => 8; horno cocinando al 50% => round(0.5*15)=8
          sh.setWorldTime(12000)
          furnace.cookTime = furnace.cookTotal / 2; furnace.burnTime = 5; furnace.burnTotal = 10
          furnace.outputAmount = 0
          for (let i = 0; i < 8; i++) C.step()
          const second = {
            luz: C.powerAt(23, 22), hora: C.powerAt(24, 22),
            inv: C.powerAt(25, 22), hornoCook: C.powerAt(26, 22),
          }
          // Ardiendo sin cocinar => 15; luz de noche < luz de día
          furnace.cookTime = 0; furnace.burnTime = 8; furnace.burnTotal = 10
          sh.setWorldTime(19000)
          for (let i = 0; i < 8; i++) C.step()
          const out = {
            first, second, hornoBurning: C.powerAt(26, 22),
            jugadorFar: C.powerAt(27, 22), luzNoche: C.powerAt(23, 22), invPoco,
          }
          sh.setWorldTime(prevTime)
          return out
        })()`)
        check('sensores env real: hora 0.25->4, horno listo=7, inventario crece con llenado',
            sensors.first.hora === 4 && sensors.first.hornoDone === 7
            && sensors.first.invLleno >= sensors.invPoco && sensors.first.invLleno > 0 && sensors.first.invLleno <= 15,
            JSON.stringify(sensors))
        check('sensores env real: hora 0.5->8, horno cocinando 50%->8, ardiendo->15, jugador lejos->0, luz noche<dia',
            sensors.second.hora === 8 && sensors.second.hornoCook === 8 && sensors.hornoBurning === 15
            && sensors.jugadorFar === 0 && sensors.luzNoche < sensors.first.luz,
            JSON.stringify(sensors))

        // --- Cmdblocks: cadena en L por facing + condicional (lógica pura) -----------------------------------
        const chain = await ev(`(async () => {
          const mod = await import('/assets/js/game/commandblock.js')
          const build = () => {
            const states = new Map()
            const mk = (x, y, patch) => {
              const s = mod.createCommandBlockState({ x, y })
              Object.assign(s, patch)
              states.set(x + ',' + y, s)
              return s
            }
            const A = mk(30, 20, { mode: 'impulse', facing: 'south', text: 'say A' })
            const B = mk(30, 19, { mode: 'chain', facing: 'east', conditional: true, text: 'say B' })
            const Cc = mk(31, 19, { mode: 'chain', facing: 'east', text: 'say C' })
            return { states, A }
          }
          const run = async failA => {
            const { states, A } = build()
            const order = []
            const services = {
              runCommand: async text => {
                order.push(text)
                return failA && text === 'say A' ? 'Error: boom' : 'ok'
              },
              getBlockId: (x, y) => (states.has(x + ',' + y) ? 'bloque-comandos' : 'air'),
              getStateAt: (x, y) => states.get(x + ',' + y) ?? null,
            }
            const res = await mod.executeBlock(A, { x: 30, y: 20 }, services, mod.createBudget())
            return { order, executed: res.executed, ok: res.ok }
          }
          const passRun = await run(false)
          const failRun = await run(true)
          // CONDITIONAL en depth 0 (decisión fijada): sin predecesor ejecuta
          // como eslabón inicial (solo un prevOk===false explícito bloquea).
          const firstOrder = []
          const firstState = mod.createCommandBlockState({ x: 50, y: 20 })
          firstState.mode = 'impulse'; firstState.conditional = true; firstState.text = 'say FIRST'
          const firstRes = await mod.executeBlock(firstState, { x: 50, y: 20 }, {
            runCommand: async t => { firstOrder.push(t); return 'ok' },
          }, mod.createBudget())
          const condFirst = { order: firstOrder, executed: firstRes.executed, ok: firstRes.ok }
          // Compat: estado viejo sin facing -> cadena en +x como antes.
          const legacyStates = new Map()
          const L1 = mod.createCommandBlockState({ x: 40, y: 20 })
          delete L1.facing; delete L1.trigger; delete L1.conditional
          L1.mode = 'impulse'; L1.text = 'say L1'
          const L2 = mod.createCommandBlockState({ x: 41, y: 20 })
          delete L2.facing; delete L2.trigger; delete L2.conditional
          L2.mode = 'chain'; L2.text = 'say L2'
          legacyStates.set('40,20', L1); legacyStates.set('41,20', L2)
          const legacyOrder = []
          await mod.executeBlock(L1, { x: 40, y: 20 }, {
            runCommand: async t => { legacyOrder.push(t); return 'ok' },
            getBlockId: (x, y) => (legacyStates.has(x + ',' + y) ? 'bloque-comandos' : 'air'),
            getStateAt: (x, y) => legacyStates.get(x + ',' + y) ?? null,
          }, mod.createBudget())
          return { passRun, failRun, legacyOrder, condFirst }
        })()`)
        check('cadena cmdblock en L por facing (sur→este) ejecuta A,B,C',
            JSON.stringify(chain.passRun.order) === '["say A","say B","say C"]' && chain.passRun.ok === true,
            JSON.stringify(chain.passRun))
        check('cmdblock condicional: si el predecesor falla, el condicional no entra',
            JSON.stringify(chain.failRun.order) === '["say A"]' && chain.failRun.executed === 1,
            JSON.stringify(chain.failRun))
        check('cmdblock condicional en depth 0 (sin predecesor) ejecuta como eslabón inicial',
            JSON.stringify(chain.condFirst.order) === '["say FIRST"]' && chain.condFirst.executed === 1 && chain.condFirst.ok === true,
            JSON.stringify(chain.condFirst))
        check('compat cmdblock viejo (sin facing): cadena en +x como antes',
            JSON.stringify(chain.legacyOrder) === '["say L1","say L2"]', JSON.stringify(chain.legacyOrder))

        // --- Comandos nuevos -------------------------------------------------------------------------------------
        const cmds = await ev(`(async () => {
          const run = async t => String(await window.__commands.execute(t))
          const out = {}
          out.addObj = await run('/scoreboard objectives add puntos')
          out.set = await run('/scoreboard players set jugador puntos 5')
          out.add = await run('/scoreboard players add jugador puntos 3')
          out.get = await run('/scoreboard players get jugador puntos')
          out.tagAdd = await run('/tag jugador add valiente')
          out.tagList = await run('/tag jugador list')
          out.testforOk = await run('/testfor jugador')
          out.testforBad = await run('/testfor #99999')
          return out
        })()`)
        check('/scoreboard objectives add + players set/add/get (5+3=8)',
            /creado/.test(cmds.addObj) && /puntos/.test(cmds.get) && /8/.test(cmds.get) &&
            !cmds.get.startsWith('Error'), JSON.stringify(cmds.get))
        check('/tag add/list sobre jugador',
            /valiente/.test(cmds.tagAdd) && /valiente/.test(cmds.tagList), JSON.stringify(cmds.tagList))
        check('/testfor jugador supera; #99999 falla',
            /superada/.test(cmds.testforOk) && /fallida/i.test(cmds.testforBad), JSON.stringify(cmds.testforBad))

        const execOut = await ev(`(async () => {
          const run = async t => String(await window.__commands.execute(t))
          const out = {}
          out.ifScore = await run('/execute if score jugador puntos matches 8..8 run scoreboard players add jugador puntos 1')
          out.afterIf = await run('/scoreboard players get jugador puntos')
          out.unlessScore = await run('/execute unless score jugador puntos matches 9 run scoreboard players add jugador puntos 100')
          out.afterUnless = await run('/scoreboard players get jugador puntos')
          out.chain = await run('/execute as jugador positioned ~ ~ run scoreboard players add jugador puntos 1')
          out.afterChain = await run('/scoreboard players get jugador puntos')
          // El horno del mundo debug se localiza por bloque (su coordenada es
          // un detalle del fixture y ya cambió dos veces).
          out.horno = (() => {
            const p = window.__game?.frame?.player?.position ?? { x: 0, y: 0 }
            const map = window.__game?.frame?.map
            const id = (x, y) => { const b = map?.getXY?.(x, y); return b?.name ?? b?.id ?? null }
            const px = Math.floor(p.x), py = Math.floor(p.y)
            for (let d = 0; d <= 8; d++)
              for (let dx = -d; dx <= d; dx++)
                for (let dy = -d; dy <= d; dy++) {
                  if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue
                  if (id(px + dx, py + dy) === 'horno') return { x: px + dx, y: py + dy }
                }
            return null
          })()
          out.ifBlock = out.horno
              ? await run('/execute if block ' + out.horno.x + ' ' + out.horno.y +
                  ' horno run scoreboard players add jugador puntos 1')
              : 'sin horno'
          out.afterBlock = await run('/scoreboard players get jugador puntos')
          return out
        })()`)
        check('/execute if score … matches run suma (8->9)',
            /9/.test(execOut.afterIf) && !execOut.afterIf.startsWith('Error'), JSON.stringify(execOut.afterIf))
        check('/execute unless score verdadero omite el comando',
            /9/.test(execOut.afterUnless), JSON.stringify(execOut.afterUnless))
        check('/execute as … positioned … run encadenado ejecuta (9->10)',
            /10/.test(execOut.afterChain), JSON.stringify(execOut.afterChain))
        check('/execute if block <horno del debug> run ejecuta (10->11)',
            /11/.test(execOut.afterBlock), JSON.stringify(execOut.afterBlock))

        const completion = await ev(`(() => ({
          scoreboard: window.__commands.complete('/scoreboard objectives a'),
          execute: window.__commands.complete('/execute if '),
          executeScore: window.__commands.complete('/execute if score jugador puntos matches '),
          tag: window.__commands.complete('/tag jugador a'),
        }))()`)
        check('autocompletado: /scoreboard, /execute if, /tag',
            completion.scoreboard.some(v => v.includes('add')) &&
            completion.execute.some(v => v.includes('score')) &&
            completion.tag.some(v => v.includes('add')),
            JSON.stringify(completion))

        // --- Trigger signal-edge en la shell (Circuits + CmdBlock) -------------------------------------------------
        const edgeSetup = await ev(`(async () => {
          const C = window.__C
          const frame = window.__game.frame
          const editsMod = await import('/assets/js/shell/edits.js')
          for (let y = 13; y <= 15; y++) for (let x = 6; x <= 10; x++) C.removeAt(x, y)
          frame.map.set_map({ x: 8, y: 14 }, editsMod.blockForId('bloque-comandos'), 'mod')
          const cb = window.__game.shell.commandBlock
          cb.configure(8, 14, {
            text: 'scoreboard players add jugador puntos 1',
            mode: 'impulse', trigger: 'signal-edge', facing: 'east',
          })
          return { state: cb.get(8, 14) }
        })()`)
        check('cmdblock con trigger signal-edge configurado y colocado (circuits lo ve)',
            edgeSetup.state?.trigger === 'signal-edge', JSON.stringify(edgeSetup.state?.trigger))
        await ev(`(() => { window.__C.placeAt(7, 14, 'fuente-senal'); window.__C.step(); return true })()`)
        const pollScore = async want => {
            for (let i = 0; i < 40; i++) {
                const text = await ev(`window.__commands.execute('/scoreboard players get jugador puntos')`)
                const m = /(\d+)/.exec(String(text))
                if (m && Number(m[1]) === want)
                    return Number(m[1])
                await sleep(200)
            }
            return null
        }
        const scoreAfterEdge = await pollScore(12)
        check('signal-edge: la fuente adyacente dispara el cmdblock una vez (11->12)',
            scoreAfterEdge === 12, String(scoreAfterEdge))
        await ev(`window.__game.shell.commandBlock.tickSignals()`)
        await sleep(450)
        const scoreHeld = await ev(`window.__commands.execute('/scoreboard players get jugador puntos')`)
        check('signal-edge: con la señal alta sostenida no redispara',
            /12/.test(String(scoreHeld)) && !/13/.test(String(scoreHeld)), String(scoreHeld))
        const retrigger = await ev(`(async () => {
          const C = window.__C
          C.removeAt(7, 14)
          C.placeAt(7, 14, 'cable')
          C.step()
          const before = C.powerAt(7, 14)
          C.step()
          const afterOneTick = C.powerAt(7, 14)
          // Sin muestreo aquí: el cable se retira y la fuente se repone en el
          // mismo evaluate síncrono; el flanco de la fuente es el que debe
          // contar (un tickSignals aquí consumiría la subida del cable).
          C.removeAt(7, 14)
          C.placeAt(7, 14, 'fuente-senal')
          C.step()
          return { before, afterOneTick }
        })()`)
        check('salida de señal del cmdblock: potencia 15 un tick tras el éxito y luego 0',
            retrigger.before === 15 && retrigger.afterOneTick === 0, JSON.stringify(retrigger))
        const scoreAfterRetrigger = await pollScore(13)
        check('signal-edge: nuevo flanco tras bajar la señal redispara (12->13)',
            scoreAfterRetrigger === 13, String(scoreAfterRetrigger))

        // Pulso de 1 tick entre dos muestreos del reloj de command-block:
        // detector-flanco -> cable adyacente al bloque; la señal vuelve a 0
        // ANTES de que tickSignals vuelva a muestrear esa tesela.
        const pulseMissed = await ev(`(async () => {
          const C = window.__C
          // Salida del bloque al sur (sin cable ahí): su pulso de salida ya
          // no realimenta el cable oeste de entrada en las fases siguientes.
          window.__game.shell.commandBlock.configure(8, 14, { facing: 'north' })
          await window.__game.shell.commandBlock.tickSignals()
          const seenTick = C.stats().tick
          C.removeAt(7, 14)
          C.placeAt(6, 14, 'detector-flanco', 'east')
          C.placeAt(7, 14, 'cable')
          C.placeAt(5, 14, 'fuente-senal')
          for (let i = 0; i < 4; i++) C.step()
          return {
            seenTick, tickNow: C.stats().tick,
            rose: C.roseSince(7, 14, seenTick),
            cableNow: C.powerAt(7, 14),
          }
        })()`)
        check('pulso de 1 tick apagado antes del siguiente muestreo: roseSince lo recuerda y el nivel ya es 0',
            pulseMissed.rose === true && pulseMissed.cableNow === 0 && pulseMissed.tickNow > pulseMissed.seenTick,
            JSON.stringify(pulseMissed))
        const scoreAfterPulse = await pollScore(14)
        const seenAfterPulse = await ev(`window.__game.shell.commandBlock.signalState?.()`)
        check('signal-edge: el pulso entre muestreos dispara igualmente el cmdblock (13->14)',
            scoreAfterPulse === 14, JSON.stringify(seenAfterPulse))

        // Fantasma: un bloque NUEVO armado en edge tras un flanco histórico
        // (señal ya a 0) no debe ejecutar; roseSince inválido ⇒ false.
        const phantom = await ev(`(async () => {
          const C = window.__C
          const frame = window.__game.frame
          const cb0 = window.__game.shell.commandBlock
          const snap = label => ({
            label, tick: C.stats().tick,
            mainLastSeen: cb0.signalState?.().lastSeenTick?.['8,14'] ?? null,
            mainRuns: cb0.get(8, 14)?.runCount ?? null,
            roseW223: C.roseSince(7, 14, 223), roseW219: C.roseSince(7, 14, 219),
            roseN: C.roseSince(8, 15, 223), roseS: C.roseSince(8, 13, 223), roseE: C.roseSince(9, 14, 223),
            westLevel: C.powerAt(7, 14),
          })
          const snaps = [snap('start')]
          C.placeAt(6, 17, 'fuente-senal')
          C.placeAt(7, 17, 'cable')
          for (let i = 0; i < 3; i++) C.step()
          snaps.push(snap('afterHistSteps'))
          const histRose = C.roseSince(7, 17, 0)
          C.removeAt(6, 17)
          for (let i = 0; i < 2; i++) C.step()
          snaps.push(snap('afterFallSteps'))
          const cableOff = C.powerAt(7, 17)
          const editsMod = await import('/assets/js/shell/edits.js')
          frame.map.set_map({ x: 8, y: 17 }, editsMod.blockForId('bloque-comandos'), 'mod')
          const cb = window.__game.shell.commandBlock
          const mainRunsBefore = cb.get(8, 14)?.runCount ?? null
          cb.configure(8, 17, {
            text: 'scoreboard players add jugador puntos 1',
            mode: 'impulse', trigger: 'signal-edge', facing: 'east',
          })
          const tickCfg = C.stats().tick
          await cb.tickSignals()
          return {
            histRose, cableOff, tickCfg, tickNow: C.stats().tick,
            roseAtCfg: C.roseSince(7, 17, tickCfg),
            mainRunsBefore, mainRunsAfter: cb.get(8, 14)?.runCount ?? null,
            newRuns: cb.get(8, 17)?.runCount ?? null, snaps,
            roseValid0: C.roseSince(7, 17, 0),
            roseInvalid: [C.roseSince(7, 17, NaN), C.roseSince(7, 17, undefined), C.roseSince(7, 17, -1)],
          }
        })()`)
        check('roseSince: entrada inválida (NaN/undefined/-1) ⇒ false; válida 0 recuerda el flanco histórico',
            phantom.histRose === true && phantom.roseValid0 === true &&
            phantom.roseInvalid.every(v => v === false),
            JSON.stringify(phantom))
        await sleep(450)
        const scorePhantom = await ev(`window.__commands.execute('/scoreboard players get jugador puntos')`)
        check('signal-edge fantasma: bloque armado tras el flanco histórico con señal a 0 NO ejecuta',
            phantom.cableOff === 0 && /14/.test(String(scorePhantom)) && !/15/.test(String(scorePhantom)),
            String(scorePhantom))
        await ev(`(async () => {
          const C = window.__C
          C.placeAt(6, 17, 'fuente-senal')
          for (let i = 0; i < 3; i++) C.step()
          await window.__game.shell.commandBlock.tickSignals()
          return true
        })()`)
        const scoreAfterNewFlank = await pollScore(15)
        check('signal-edge tras el fantasma: un flanco NUEVO sí ejecuta (14->15)',
            scoreAfterNewFlank === 15, String(scoreAfterNewFlank))
        await sleep(400)
        const scoreFlankOnce = await ev(`window.__commands.execute('/scoreboard players get jugador puntos')`)
        check('signal-edge tras el fantasma: ejecuta una sola vez por flanco',
            /15/.test(String(scoreFlankOnce)) && !/16/.test(String(scoreFlankOnce)), String(scoreFlankOnce))

        // --- Registro de componente de mod + rollback ---------------------------------------------------------------
        const modReg = await ev(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const api = window.__mods.api
          const C = window.__C
          for (let y = 11; y <= 13; y++) for (let x = 22; x <= 27; x++) C.removeAt(x, y)
          apiMod.setCurrentMod('probe-sigmod')
          const comp = api.registerSignalComponent({
            id: 'probe-sigfuente', kind: 'source', blockId: 'probe-sigfuente',
            portsOut: [{ name: 'out', dx: 1, dy: 0 }],
            eval: () => ({ out: 15 }),
          })
          const machine = api.registerMachine({ id: 'probe-maquina', blockId: 'probe-maquina', inSlots: 2, outSlots: 1, processSeconds: 1 })
          const adapter = api.registerContainerAdapter('probe-maquina', () => null)
          const mobility = api.registerBlockMobility('probe-maquina', false)
          apiMod.setCurrentMod('core')
          const placed = C.placeAt(24, 12, 'probe-sigfuente', 'east')
          C.placeAt(25, 12, 'cable')
          for (let i = 0; i < 6; i++) C.step()
          const during = C.powerAt(25, 12)
          const cleared = api.clearMod('probe-sigmod')
          for (let i = 0; i < 6; i++) C.step()
          const regs = api.getRegistries()
          return {
            comp: Boolean(comp), machine: Boolean(machine), adapter: Boolean(adapter), mobility: Boolean(mobility),
            placed: Boolean(placed), during,
            after: C.powerAt(25, 12),
            gone: !regs.signalComponents?.['probe-sigfuente'] && !regs.machines?.['probe-maquina'] &&
              !regs.containerAdapters?.['probe-maquina'] && !regs.blockMobilities?.['probe-maquina'],
            cleared,
          }
        })()`)
        check('mods: registerSignalComponent/Machine/ContainerAdapter/BlockMobility registran',
            modReg.comp && modReg.machine && modReg.adapter && modReg.mobility && modReg.placed && modReg.during === 15,
            JSON.stringify(modReg))
        check('mods rollback: clearMod retira los 4 registros y el nodo deja de evaluar (nivel 0)',
            modReg.cleared && modReg.gone && modReg.after === 0, JSON.stringify(modReg))

        // --- Captura: circuito visible en el debug ---------------------------------------------------------------------
        await ev(`(() => {
          const C = window.__C
          const frame = window.__game.frame
          for (let y = 9; y <= 12; y++) for (let x = 11; x <= 17; x++) C.removeAt(x, y)
          C.placeAt(12, 10, 'fuente-senal')
          C.placeAt(13, 10, 'cable')
          C.placeAt(14, 10, 'cable')
          C.placeAt(15, 10, 'lampara-senal')
          C.placeAt(12, 11, 'palanca')
          C.placeAt(13, 11, 'compuerta-and', 'east')
          C.placeAt(12, 12, 'temporizador', 'east', { period: 4 })
          for (let i = 0; i < 8; i++) C.step()
          frame.player.position.x = 13
          frame.player.position.y = 10
          frame.player.velocity.x = 0
          frame.player.velocity.y = 0
          return C.powerAt(14, 10)
        })()`)
        await sleep(800)
        await shot(path.join(EVID, 'circuits-debug.png'))
        check('captura del juego con circuito montado guardada en evidencia', true, path.join(EVID, 'circuits-debug.png'))

        // --- Presupuesto: red grande difiere trabajo sin colgar ------------------------------------------------------------
        for (let chunk = 0; chunk < 4; chunk++) {
            await ev(`(() => {
              const C = window.__C
              const x0 = -12, y0 = 14 + ${chunk * 10}
              for (let y = y0; y < y0 + 10; y++)
                for (let x = x0; x < x0 + 50; x++)
                  C.placeAt(x, y, 'cable')
              return C.stats().nodes
            })()`)
        }
        const budget1 = await ev(`(() => {
          window.__C.step()
          return window.__C.stats()
        })()`)
        check('presupuesto: 1 tick evalúa ≤1500 y difiere el resto (no cuelga)',
            budget1.lastTickEvals > 0 && budget1.lastTickEvals <= 1500 && budget1.deferred > 0,
            JSON.stringify(budget1))
        const drained = await ev(`(() => {
          for (let i = 0; i < 6 && window.__C.stats().deferred > 0; i++) window.__C.step()
          const raf = new Promise(resolve => requestAnimationFrame(() => resolve(true)))
          return Promise.race([raf, new Promise(r => setTimeout(() => r(false), 2000))])
            .then(ok => ({ ok, stats: window.__C.stats() }))
        })()`)
        check('tras drenar la cola el bucle sigue vivo (rAF responde, ticks avanzan)',
            drained.ok === true && drained.stats.deferred === 0 && drained.stats.tick > budget1.tick,
            JSON.stringify(drained.stats))

        // --- Comando /inspect (fachada circuits) ---
        const inspectRes = await ev(`(async () => {
          const sh = window.__game.shell
          await sh.commands.execute('/inspect on')
          const on = sh.circuits.inspect()
          await sh.commands.execute('/inspect off')
          const off = sh.circuits.inspect()
          return { on, off }
        })()`)
        check('comando /inspect on|off activa la inspección de circuitos', inspectRes.on === true && inspectRes.off === false, JSON.stringify(inspectRes))

        const events = getEvents()
        check('sin excepciones JS durante la sonda', events.exception.length === 0,
            JSON.stringify(events.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
    }
    console.log(`RESULTADO circuits-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(error => { console.error(String(error?.stack ?? error)); process.exitCode = 1 })
