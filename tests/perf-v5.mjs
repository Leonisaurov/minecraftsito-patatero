"use strict"
// Q-V5-005: benchmark reproducible y sin dependencias. Mide p50/p95/p99,
// frame más largo y heap JS por resolución y escena, con el MISMO arnés antes
// y después de los cambios. Uso:
//   node tests/perf-v5.mjs <base-url> <tag> [archivo.json] [ms-por-escena]
// Sesgo: en Chromium headless requestAnimationFrame está throttleado; el
// criterio comparable es p50, no la media ni el fps derivado de ella.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, navigate, waitFor, evaluate, send, sleep, close, key } from './lib/cdp.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'run'
const OUT = process.argv[4] ?? path.join(ROOT, 'tests/results', `perf-v5-${TAG}.json`)
const MS = Number(process.argv[5] ?? 1500)
const RESOLUTIONS = [
  { w: 1920, h: 1080 }, { w: 1366, h: 768 },
  { w: 844, h: 390 }, { w: 390, h: 844 },
]
const SCENES = ['idle', 'moving', 'mining', 'entities20', 'circuit', 'menu']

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

function stats(values) {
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

const result = {
  tag: TAG, base: BASE, at: new Date().toISOString(),
  method: 'rAF deltas; p50 representativo (throttling headless declarado)',
  sceneMs: MS, resolutions: [],
}
for (const res of RESOLUTIONS) {
  await launch({ url: 'about:blank', width: res.w, height: res.h })
  const entry = { ...res, scenes: {} }
  try {
    await navigate(BASE + 'game.html?world=debug&noautostruct=1&nonpcs=1')
    // Condición compatible con la base (sin data-boot) y con el arnés actual.
    await waitFor('Boolean(window.__game?.snapshot)', 30000)
    // La base espera a las texturas ANTES de arrancar el bucle: sin esto el
    // muestreo medía un rAF vacío (16.7 ms) y parecía más rápida. Esperar a
    // frames REALES es obligatorio para comparar el mismo estado.
    await waitFor('window.__game.debug().perf.frames > 8', 30000)
    await sleep(250)
    for (const scene of SCENES) {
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
      if (scene === 'moving') {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
      }
      if (scene === 'mining') {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(res.w / 2), y: Math.round(res.h / 2) })
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(res.w / 2), y: Math.round(res.h / 2), button: 'left', buttons: 1, clickCount: 1 })
      }
      if (scene === 'menu') {
        await key('e', 'KeyE', 69)
        await sleep(150)
      }
      const frames = await sample(MS)
      const heap = await send('Runtime.getHeapUsage').catch(() => null)
      const jsHeap = await evaluate(`performance.memory?.usedJSHeapSize ?? null`).catch(() => null)
      entry.scenes[scene] = {
        ...stats(frames),
        heapUsed: heap?.usedSize ?? null,
        jsHeap,
        state: await evaluate(`({
          entities: __game.shell.entities?.list?.().length ?? 0,
          circuits: __game.shell.circuits?.list?.().length ?? 0,
          menu: Boolean(__game.frame.player.is_inventory_open),
          frames: __game.debug().perf.frames,
        })`).catch(() => null),
      }
      if (scene === 'moving') {
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
      }
      if (scene === 'mining') {
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(res.w / 2), y: Math.round(res.h / 2), button: 'left', buttons: 0, clickCount: 1 })
      }
      if (scene === 'menu') {
        await key('e', 'KeyE', 69)
        await sleep(100)
      }
      if (scene === 'entities20') {
        await evaluate(`(() => { const s = __game.shell.entities
          for (const uid of window.__perfUids ?? []) s.despawn(uid, 'perf-cleanup')
          window.__perfUids = [] })()`)
      }
    }
  } catch (err) {
    entry.error = String(err?.stack ?? err)
  }
  result.resolutions.push(entry)
  await close()
}
await mkdir(path.dirname(OUT), { recursive: true })
await writeFile(OUT, JSON.stringify(result, null, 2))
console.log(JSON.stringify({
  tag: TAG, out: OUT,
  rows: result.resolutions.map(r => ({
    res: `${r.w}x${r.h}`,
    p50: Object.fromEntries(Object.entries(r.scenes).map(([k, v]) => [k, v.p50 ?? null])),
    max: Math.max(...Object.values(r.scenes).map(v => v.max ?? 0)),
    error: r.error ?? null,
  })),
}, null, 1))
