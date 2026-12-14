"use strict"
// Rendimiento Etapa IV: estrés de circuitos/transporte/máquinas con
// escenarios escalonados (100 / 1000 / 5000 nodos), en bucle síncrono
// in-page (sin rAF: se mide el coste real del tick, no el throttling).
// Uso: tcr node tests/perf-etapa4.mjs [base] [tag]
// Escribe tests/results/perf-etapa4-<tag>.json.
// Honestidad: Chromium headless en esta máquina; los ms son de ESTE
// entorno (Ryzen 3 7335U, raster software) y sirven para comparar
// escenarios entre sí, no como garantía en hardware real.
import { launch, evaluate, navigate, waitFor, sleep, close } from './lib/cdp.mjs'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8921/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'run'

await launch({ url: 'about:blank', width: 1280, height: 720 })
await navigate(`${BASE}game.html?world=debug`)
await waitFor(`Boolean(globalThis.__game?.shell?.circuits && globalThis.__game?.shell?.auto && globalThis.__game?.shell?.machines)`, 30000)
await sleep(800)

const result = await evaluate(`(async () => {
  const sh = window.__game.shell
  const C = sh.circuits
  const GA = await import('/assets/js/graphics/game_assets.js')
  const out = { heapStart: performance.memory?.usedJSHeapSize ?? null }
  const set = (x, y, id) => sh.map.set_map({ x, y }, GA.BLOCKS[id] ?? GA.ITEMS[id], 'player')
  const clear = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) sh.map.set_map({ x, y }, GA.BLOCKS.air, 'player')
  }
  const stats = () => { try { return C.stats() } catch { return {} } }
  const steps = (n) => { const t0 = performance.now(); const times = []; for (let i = 0; i < n; i++) { const s = performance.now(); C.step(); times.push(performance.now() - s) } times.sort((a, b) => a - b); return { totalMs: performance.now() - t0, perStepP50: times[Math.floor(times.length / 2)] ?? 0, perStepMax: times[times.length - 1] ?? 0 } }

  // ---- Circuitos: serpiente de cables + compuertas en rejilla W x H ----
  function circuitScenario(name, w, h) {
    const ox = 300, oy = 40
    clear(ox - 2, oy - 2, w + 4, h + 4)
    const tBuild0 = performance.now()
    set(ox - 1, oy, 'fuente-senal')
    let placed = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const kind = (x + y) % 17 === 0 ? 'compuerta-or' : 'cable'
        set(ox + x, oy + y, kind); placed++
      }
    }
    // jugador al centro para radio activo <=64
    sh.player.position.x = ox + (w >> 1); sh.player.position.y = oy + (h >> 1)
    const buildMs = performance.now() - tBuild0
    // asentar
    let settleSteps = 0
    const tSettle = performance.now()
    while (settleSteps < 800) {
      C.step(); settleSteps++
      const st = stats()
      if ((st.pending ?? 0) === 0 && (st.deferred ?? 0) === 0) break
    }
    const settleMs = performance.now() - tSettle
    const steady = steps(50)
    return { name, nodes: placed, buildMs, settleSteps, settleMs, steady, stats: stats() }
  }
  out.circuits100 = circuitScenario('circuitos-100', 10, 10)
  out.circuits1000 = circuitScenario('circuitos-1000', 40, 25)
  out.circuits5000 = circuitScenario('circuitos-5000', 80, 63)

  // ---- Propagación:_toggle de palanca sobre línea de 1000 cables ----
  {
    const ox = 300, oy = 120
    clear(ox - 2, oy - 2, 42, 28)
    set(ox - 1, oy, 'palanca')
    for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) set(ox + x, oy + y, 'cable')
    sh.player.position.x = ox + 20; sh.player.position.y = oy + 12
    for (let i = 0; i < 10; i++) C.step()
    const runs = []
    for (let t = 0; t < 3; t++) {
      C.interactAt(ox - 1, oy)
      const t0 = performance.now(); let n = 0
      while (n < 800) { C.step(); n++; const st = stats(); if ((st.pending ?? 0) === 0 && (st.deferred ?? 0) === 0) break }
      runs.push({ steps: n, ms: performance.now() - t0 })
    }
    out.toggle1000 = { runs, stats: stats() }
  }

  // ---- Oscilador: anillo de 2 inversores (quema presupuesto) ----
  // Layout: inv1 en (ox+1,oy) lee su oeste (ox,oy); inv2 en (ox+2,oy) lee
  // el cable (ox+1..) — el retorno entra por el OESTE de inv1 desde abajo.
  {
    const ox = 300, oy = 160
    clear(ox - 2, oy - 2, 7, 5)
    set(ox + 1, oy, 'inversor'); set(ox + 2, oy, 'cable'); set(ox + 3, oy, 'inversor'); set(ox + 4, oy, 'cable')
    set(ox + 4, oy + 1, 'cable'); set(ox + 3, oy + 1, 'cable'); set(ox + 2, oy + 1, 'cable')
    set(ox + 1, oy + 1, 'cable'); set(ox, oy + 1, 'cable'); set(ox, oy, 'cable')
    sh.player.position.x = ox + 2; sh.player.position.y = oy + 1
    for (let i = 0; i < 5; i++) C.step()
    const osc = steps(100)
    out.oscillatorRing2 = { ...osc, stats: stats() }
  }

  // ---- Transporte: cadena tolva -> N conductos -> cofre ----
  function transportScenario(name, nDucts) {
    const ox = 400, oy = 40
    clear(ox - 2, oy - 2, nDucts + 5, 5)
    set(ox, oy + 1, 'cofre'); set(ox, oy, 'tolva')
    for (let i = 1; i <= nDucts; i++) set(ox + i, oy, 'conducto')
    set(ox + nDucts + 1, oy, 'cofre')
    const src = sh.chest.at(ox, oy + 1); src.add(GA.ITEMS.tronco ?? GA.BLOCKS.tronco, 64)
    sh.auto.setFacingAt(ox, oy, 'east')
    for (let i = 1; i <= nDucts; i++) {
      sh.auto.setFacingAt(ox + i, oy, 'east')
      // precargar cada conducto con 1 ítem: cada step intenta N transfers
      sh.auto.bufferAt(ox + i, oy)?.insert({ id: 'tronco', amount: 1 })
    }
    sh.player.position.x = ox; sh.player.position.y = oy
    const t0 = performance.now(); const times = []
    const stepCount = nDucts + 200
    for (let i = 0; i < stepCount; i++) {
      const s = performance.now(); sh.auto.stepTransport(); times.push(performance.now() - s)
    }
    // Fase 2 (sin cronometrar): acercar al jugador al final de la cadena
    // (radio activo) y dejar llegar — la entrega valida el enrutado largo.
    sh.player.position.x = ox + nDucts; sh.player.position.y = oy
    for (let i = 0; i < nDucts + 200; i++) sh.auto.stepTransport()
    const dst = sh.chest.at(ox + nDucts + 1, oy).contents().reduce((a, s) => a + (s.amount || 0), 0)
    times.sort((a, b) => a - b)
    return { name, ducts: nDucts, steps: stepCount, totalMs: performance.now() - t0, perStepP50: times[Math.floor(times.length / 2)] ?? 0, perStepMax: times[times.length - 1] ?? 0, delivered: dst }
  }
  out.transport10 = transportScenario('transporte-10', 10)
  out.transport100 = transportScenario('transporte-100', 100)
  out.transport500 = transportScenario('transporte-500', 500)

  // ---- Máquinas: 200 fábricas con receta y entrada ----
  {
    const ox = 300, oy = 200
    clear(ox - 2, oy - 2, 24, 12)
    let placed = 0
    for (let y = 0; y < 10; y++) for (let x = 0; x < 20; x++) {
      set(ox + x, oy + y, 'fabrica')
      const ads = sh.machines.adaptersAt(ox + x, oy + y)
      if (ads) { ads.in.insert({ id: 'lingote-cobre', amount: 2 }); sh.machines.setRecipeAt(ox + x, oy + y, 'cable'); placed++ }
    }
    sh.player.position.x = ox + 10; sh.player.position.y = oy + 5
    const t0 = performance.now(); const times = []
    for (let i = 0; i < 100; i++) { const s = performance.now(); sh.machines.tick(0.1); times.push(performance.now() - s) }
    times.sort((a, b) => a - b)
    out.machines200 = { placed, totalMs: performance.now() - t0, perTickP50: times[50] ?? 0, perTickMax: times[times.length - 1] ?? 0 }
  }
  out.heapEnd = performance.memory?.usedJSHeapSize ?? null
  return out
})()`)

await mkdir(new URL('./results/', import.meta.url).pathname, { recursive: true })
const file = new URL(`./results/perf-etapa4-${TAG}.json`, import.meta.url).pathname
await writeFile(file, JSON.stringify({ tag: TAG, base: BASE, at: new Date().toISOString(), ...result }, null, 1))
console.log('circuits100 steady p50 ms/step:', result.circuits100?.steady?.perStepP50)
console.log('circuits1000 steady p50:', result.circuits1000?.steady?.perStepP50, 'settle steps:', result.circuits1000?.settleSteps)
console.log('circuits5000 steady p50:', result.circuits5000?.steady?.perStepP50, 'settle:', result.circuits5000?.settleSteps, 'stats:', JSON.stringify(result.circuits5000?.stats))
console.log('oscillator ring2 p50:', result.oscillatorRing2?.perStepP50)
console.log('transport500 p50:', result.transport500?.perStepP50, 'delivered:', result.transport500?.delivered)
console.log('machines200 p50:', result.machines200?.perTickP50, 'placed:', result.machines200?.placed)
console.log('JSON:', file)
await close()
