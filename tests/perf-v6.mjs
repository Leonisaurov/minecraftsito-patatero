"use strict"
// Frente A (Etapa V.6): benchmark preparado para el orquestador. Sin
// dependencias, sobre tests/lib/cdp.mjs. Acepta --tag y escribe JSON con
// p50/p95/p99, frame más largo, heap y fases internas, por resolución y escena.
//   node tests/perf-v6.mjs http://127.0.0.1:8801/ --tag v6 [--ms 1200]
// Escenas: idle, moving, mining, entities20, circuit, menu, cave (subsuelo),
// zoomNear, zoomFar. Resoluciones: 1920×1080, 1366×768, 844×390, 390×844.
// Añade la geometría y una estimación DIFERENCIAL del coste de la pared de
// subsuelo (columnas y sondas por frame; delta render cave-idle).
// NO corre en la batería: es medición, no PASS/FAIL.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, navigate, waitFor, evaluate, send, sleep, close, key, OUT } from './lib/cdp.mjs'

const argv = process.argv.slice(2)
const tagAt = argv.indexOf('--tag')
const TAG = tagAt >= 0 ? (argv[tagAt + 1] ?? 'v6') : (argv.find(a => !a.startsWith('--')) ?? 'v6')
const BASE = (argv.find(a => a.startsWith('http')) ?? 'http://127.0.0.1:8801').replace(/\/*$/, '')
const msAt = argv.indexOf('--ms')
const MS = Number(msAt >= 0 ? argv[msAt + 1] : 1200)
const OUT_FILE = path.join(OUT, `perf-v6-${TAG}.json`)
const RESOLUTIONS = [
  { w: 1920, h: 1080 }, { w: 1366, h: 768 },
  { w: 844, h: 390 }, { w: 390, h: 844 },
]
const SCENES = ['idle', 'moving', 'mining', 'entities20', 'circuit', 'menu', 'cave', 'zoomNear', 'zoomFar']

const sample = ms => evaluate(`new Promise(resolve => {
  const d = []; let last = null; const t0 = performance.now()
  function frame(t) {
    if (last !== null) d.push(t - last)
    last = t
    if (performance.now() - t0 < ${ms}) requestAnimationFrame(frame)
    else resolve(d)
  }
  requestAnimationFrame(frame)
})`)
const stats = values => {
  const a = values.filter(v => Number.isFinite(v) && v >= 0).sort((x, y) => x - y)
  if (!a.length) return { n: 0 }
  const at = p => a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))]
  return {
    n: a.length,
    mean: +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(3),
    p50: +at(0.5).toFixed(3), p95: +at(0.95).toFixed(3), p99: +at(0.99).toFixed(3),
    max: +a[a.length - 1].toFixed(3),
  }
}
const phases = (a, b) => {
  const df = b.frames - a.frames
  if (!df) return null
  const avg = k => +((b[k] - a[k]) / df).toFixed(4)
  return {
    frames: df,
    simAvgMs: avg('simTotalMs'), renderAvgMs: avg('renderTotalMs'), uiAvgMs: avg('uiTotalMs'),
    simMaxMs: b.simMaxMs, renderMaxMs: b.renderMaxMs, uiMaxMs: b.uiMaxMs,
  }
}

async function setupScene(scene, res) {
  if (scene === 'entities20') {
    await evaluate(`(() => { const s = __game.shell.entities, p = __game.frame.player.position
      window.__perfUids = []
      for (let i = 0; i < 20; i++) {
        const e = s.spawn('cerdo', p.x + 1 + (i % 5) * 0.6, p.y)
        if (e) window.__perfUids.push(e.uid)
      }
      return window.__perfUids.length })()`)
  }
  if (scene === 'circuit') {
    await evaluate(`(() => { const c = __game.shell.circuits
      c.placeAt(30, 10, 'fuente-senal')
      for (let x = 31; x <= 70; x++) c.placeAt(x, 10, 'cable')
      c.setAutoTick(true)
      return c.list().length })()`)
  }
  if (scene === 'moving')
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
  if (scene === 'mining') {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(res.w / 2), y: Math.round(res.h / 2) })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(res.w / 2), y: Math.round(res.h / 2), button: 'left', buttons: 1, clickCount: 1 })
  }
  if (scene === 'menu') { await key('e', 'KeyE', 69); await sleep(150) }
  if (scene === 'cave') {
    // Escena (no entrega recursos): cavar una cámara cerrada bajo el jugador
    // para que la pared de subsuelo tenga aire encerrado que pintar. Se usa
    // el bloque air del registro (idOf lee .id/.name), vía set_map con origen
    // 'mod': es configuración de escena, nunca entrega de materiales.
    await evaluate(`(() => { const m = __game.shell.map, p = __game.frame.player.position
      const cx = Math.floor(p.x), cy = Math.floor(p.y)
      let n = 0
      for (let x = cx - 4; x <= cx + 4; x++) for (let y = cy - 3; y <= cy - 1; y++)
        if (y > 0) { m.set_map({ x, y }, { id: 'air', name: 'air' }, 'mod'); n++ }
      return n })()`)
  }
  if (scene === 'zoomNear' || scene === 'zoomFar') {
    await evaluate(`(() => { const c = __game.frame.camera
      window.__perfBaseTile = c.tile_size
      c.tile_size = c.tile_size * ${scene === 'zoomNear' ? '1.7' : '0.6'}
      return c.tile_size })()`)
  }
}
async function teardownScene(scene, res) {
  if (scene === 'moving')
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
  if (scene === 'mining')
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(res.w / 2), y: Math.round(res.h / 2), button: 'left', buttons: 0, clickCount: 1 })
  if (scene === 'menu') { await key('e', 'KeyE', 69); await sleep(100) }
  if (scene === 'entities20')
    await evaluate(`(() => { for (const u of window.__perfUids ?? []) __game.shell.entities.despawn(u, 'perf')
      window.__perfUids = [] })()`).catch(() => {})
  if (scene === 'circuit')
    await evaluate(`(() => { const c = __game.shell.circuits
      for (let x = 70; x >= 30; x--) c.removeAt?.(x, 10)
      c.setAutoTick(false) })()`).catch(() => {})
  if (scene === 'cave')
    await evaluate(`(() => { window.__game.shell.map.reset?.() ?? true; return true })()`).catch(() => {})
  if (scene === 'zoomNear' || scene === 'zoomFar')
    await evaluate(`(() => { __game.frame.camera.tile_size = window.__perfBaseTile; return true })()`).catch(() => {})
}

const result = {
  tag: TAG, base: BASE, at: new Date().toISOString(), sceneMs: MS,
  method: 'rAF deltas (p50 representativo: throttling headless declarado) + __game.debug().perf',
  limitations: 'luz/partículas/generación NO están instrumentadas por separado en debug().perf: sus costes quedan dentro de render/sim. El coste de la pared de subsuelo es una estimación DIFERENCIAL (render cave − render idle), no un cronómetro por llamada.',
  resolutions: [],
}
for (const res of RESOLUTIONS) {
  await launch({ url: 'about:blank', width: res.w, height: res.h })
  const entry = { ...res, scenes: {}, wall: null }
  try {
    await navigate(`${BASE}/game.html?world=debug&noautostruct=1&nonpcs=1&nofauna=1`)
    await waitFor('Boolean(window.__game?.debug?.().perf)', 30000)
    await waitFor('window.__game.debug().perf.frames > 8', 30000)
    await sleep(250)
    for (const scene of SCENES) {
      await setupScene(scene, res)
      await sleep(120)
      const p0 = await evaluate(`__game.debug().perf`)
      const frames = await sample(MS)
      const p1 = await evaluate(`__game.debug().perf`)
      const heap = await send('Runtime.getHeapUsage').catch(() => null)
      entry.scenes[scene] = {
        ...stats(frames),
        heapUsed: heap?.usedSize ?? null,
        phases: phases(p0, p1),
        state: await evaluate(`({
          entities: __game.shell.entities?.list?.().length ?? 0,
          circuits: __game.shell.circuits?.list?.().length ?? 0,
          menu: Boolean(__game.frame.player.is_inventory_open),
          frames: __game.debug().perf.frames,
        })`).catch(() => null),
      }
      await teardownScene(scene, res)
    }
    // Geometría de la pared de subsuelo: columnas y sondas por frame.
    entry.wall = await evaluate(`(() => { const c = __game.frame.camera
      return { cols: c.cols, rows: c.rows, tileSize: c.tile_size,
        columnsTraversed: c.cols + 3, probesPerFrame: (c.cols + 3) * (c.rows + 2) }
    })()`)
    entry.wall.renderDeltaCaveMinusIdleMs =
      entry.scenes.cave?.phases?.renderAvgMs != null && entry.scenes.idle?.phases?.renderAvgMs != null
        ? +(entry.scenes.cave.phases.renderAvgMs - entry.scenes.idle.phases.renderAvgMs).toFixed(4)
        : null
  } catch (err) {
    entry.error = String(err?.stack ?? err)
  }
  result.resolutions.push(entry)
  await close()
}
await mkdir(path.dirname(OUT_FILE), { recursive: true })
await writeFile(OUT_FILE, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify({
  tag: TAG, out: OUT_FILE,
  rows: result.resolutions.map(r => ({
    res: `${r.w}x${r.h}`,
    p50: Object.fromEntries(Object.entries(r.scenes).map(([k, v]) => [k, v.p50 ?? null])),
    wall: r.wall, error: r.error ?? null,
  })),
}, null, 1))
