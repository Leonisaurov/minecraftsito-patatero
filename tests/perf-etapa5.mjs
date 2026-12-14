"use strict"
// Rendimiento Etapa V: civilización (habitantes/IA/navegación/suspensión)
// con escenarios escalonados (10 / 50 / 100 habitantes), en bucle
// síncrono in-page (sin rAF: se mide el coste real del update del host,
// no el throttling del navegador). Uso: tcr node tests/perf-etapa5.mjs
// [base] [tag]. Escribe tests/results/perf-etapa5-<tag>.json.
// Honestidad: Chromium headless en esta máquina; los ms son de ESTE
// entorno (Ryzen 3 7335U, raster software) y sirven para comparar
// escenarios entre sí, no como garantía en hardware real.
// Contadores: cada escenario reporta su delta propio Y el acumulado
// (los contadores del host son acumulativos por diseño).
import { launch, evaluate, navigate, waitFor, sleep, close } from './lib/cdp.mjs'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8921/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'run'

await launch({ url: 'about:blank', width: 1280, height: 720 })
await navigate(`${BASE}game.html?world=debug`)
await waitFor(`Boolean(globalThis.__game?.shell?.npcs && globalThis.__game?.shell?.entities)`, 30000)
await sleep(800)

const result = await evaluate(`(async () => {
  const sh = window.__game.shell
  const npcs = sh.npcs
  const host = sh.entities.host
  const GA = await import('/assets/js/graphics/game_assets.js')
  const NAV = await import('/assets/js/game/nav.js')
  const out = { heapStart: performance.memory?.usedJSHeapSize ?? null, scenarios: {} }

  // Corredor plano propio: suelo en y=20 de x=-40..220, aire encima.
  const FLOOR = 20
  const set = (x, y, id) => sh.map.set_map({ x, y }, GA.BLOCKS[id] ?? GA.ITEMS[id], 'player')
  for (let x = -40; x <= 220; x++) {
    set(x, FLOOR, 'cobblestone')
    for (let y = FLOOR + 1; y <= FLOOR + 4; y++) set(x, y, 'air')
  }
  // Obstáculos para forzar rutas con escalón/puerta en el bench de nav.
  for (let y = FLOOR + 1; y <= FLOOR + 3; y++) set(60, y, 'cobblestone')
  set(60, FLOOR + 1, 'air'); set(60, FLOOR + 2, 'air')

  const stat = arr => {
    const s = [...arr].sort((a, b) => a - b)
    return {
      n: s.length,
      totalMs: +arr.reduce((a, b) => a + b, 0).toFixed(2),
      p50Ms: +(s[Math.floor(s.length / 2)] ?? 0).toFixed(3),
      p95Ms: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(3),
      maxMs: +(s[s.length - 1] ?? 0).toFixed(3),
    }
  }
  const heap = () => performance.memory?.usedJSHeapSize ?? null
  const PROF = ['vecino', 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista']

  function scenario(name, count) {
    // Spawn con hogar y puesto cercanos para ejercitar goto/rutinas.
    const uids = []
    const t0 = performance.now()
    for (let i = 0; i < count; i++) {
      const x = -30 + (i % 25) * 2 + Math.floor(i / 25) * 3
      const inst = npcs.spawnInhabitant({
        profession: PROF[i % PROF.length],
        x, y: FLOOR + 1,
        home: { x: x - 2, y: FLOOR + 1 },
        workplace: { kind: 'puesto', x: x + 6, y: FLOOR + 1 },
      })
      if (inst) uids.push(inst.uid)
    }
    const spawnMs = performance.now() - t0
    // Asentar unos frames y medir updates síncronos del host (física+IA).
    for (let i = 0; i < 30; i++) host.update(1 / 60)
    const frameTimes = []
    for (let i = 0; i < 120; i++) {
      const s = performance.now()
      host.update(1 / 60)
      frameTimes.push(performance.now() - s)
    }
    // Bench de rutas: 100 findPath de 60 teselas cruzando el obstáculo.
    const pathTimes = []
    let pathsOk = 0
    for (let i = 0; i < 100; i++) {
      const s = performance.now()
      const p = NAV.findPath(sh.map, { x: -20 + (i % 10), y: FLOOR + 1 }, { x: 70, y: FLOOR + 1 }, { maxNodes: 4096 })
      pathTimes.push(performance.now() - s)
      if (p) pathsOk++
    }
    const heapActive = heap()
    // Suspensión regional: coste y liberación (activas -> suspendidas).
    const tS = performance.now()
    let suspended = 0
    for (const uid of uids) if (host.suspend(uid)) suspended++
    const suspendMs = performance.now() - tS
    const heapSuspended = heap()
    const tA = performance.now()
    let activated = 0
    for (const uid of uids) if (host.activate(uid)) activated++
    const activateMs = performance.now() - tA
    const heapBack = heap()
    // Limpieza: despawn (no contaminar el escenario siguiente).
    for (const uid of uids) host.despawn(uid, 'perf-cleanup')
    return {
      name, requested: count, spawned: uids.length, spawnMs: +spawnMs.toFixed(2),
      frame: stat(frameTimes), path: { ...stat(pathTimes), ok: pathsOk },
      suspend: { count: suspended, ms: +suspendMs.toFixed(2) },
      activate: { count: activated, ms: +activateMs.toFixed(2) },
      heap: { active: heapActive, suspended: heapSuspended, restored: heapBack },
    }
  }

  out.scenarios.npc10 = scenario('habitantes-10', 10)
  out.scenarios.npc50 = scenario('habitantes-50', 50)
  out.scenarios.npc100 = scenario('habitantes-100', 100)
  // Delta propio vs acumulado (los contadores del host crecen siempre):
  let acc = 0
  for (const key of Object.keys(out.scenarios)) {
    const s = out.scenarios[key]
    s.frame.deltaOwnTotalMs = s.frame.totalMs
    acc += s.frame.totalMs
    s.frame.cumulativeTotalMs = +acc.toFixed(2)
  }
  out.activeAfter = host.list().length
  out.suspendedAfter = host.inactiveLists?.().suspended?.length ?? null
  out.heapEnd = heap()
  return out
})()`)

await mkdir(new URL('./results/', import.meta.url), { recursive: true })
const path = new URL(`./results/perf-etapa5-${TAG}.json`, import.meta.url)
await writeFile(path, JSON.stringify(result, null, 2))
console.log(`perf-etapa5 -> ${path.pathname}`)
for (const [k, s] of Object.entries(result.scenarios)) {
  console.log(`${k}: spawn=${s.spawned} frameP50=${s.frame.p50Ms}ms p95=${s.frame.p95Ms}ms total=${s.frame.totalMs}ms (acum ${s.frame.cumulativeTotalMs}ms) pathsOk=${s.path.ok}/100 suspend=${s.suspend.count}/${s.suspend.ms}ms`)
}
console.log(`heap start=${result.heapStart} end=${result.heapEnd} activas=${result.activeAfter} suspendidas=${result.suspendedAfter}`)
await close()
