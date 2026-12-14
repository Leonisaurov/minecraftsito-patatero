"use strict"
// Q-V5-006: sonda de sesión larga. Explora 2000 teselas, abre/cierra 100 Menús
// y cambia 5 veces de mundo; mide heap (con GC forzado), chunks, entidades,
// vistas, listeners y temporizadores vivos. Sin dependencias.
// Uso: node tests/long-session-v5.mjs <base-url> <tag> [archivo.json]
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, navigate, waitFor, evaluate, send, sleep, close } from './lib/cdp.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'run'
const OUT = process.argv[4] ?? path.join(ROOT, 'tests/results', `long-session-v5-${TAG}.json`)
const PROBE = `
window.__probe = { added: 0, removed: 0, timers: new Set() }
const ae = EventTarget.prototype.addEventListener
const re = EventTarget.prototype.removeEventListener
EventTarget.prototype.addEventListener = function (...a) { window.__probe.added++; return ae.apply(this, a) }
EventTarget.prototype.removeEventListener = function (...a) { window.__probe.removed++; return re.apply(this, a) }
const st = setTimeout, ct = clearTimeout, si = setInterval, ci = clearInterval
window.setTimeout = function (...a) { const id = st(...a); window.__probe.timers.add(id); return id }
window.clearTimeout = function (id) { window.__probe.timers.delete(id); return ct(id) }
window.setInterval = function (...a) { const id = si(...a); window.__probe.timers.add(id); return id }
window.clearInterval = function (id) { window.__probe.timers.delete(id); return ci(id) }
`
const snapshot = async label => {
  await send('HeapProfiler.collectGarbage').catch(() => {})
  const heap = await send('Runtime.getHeapUsage').catch(() => null)
  const state = await evaluate(`(() => {
    const m = __game.frame.map, o = __game.shell.overlay, e = __game.shell.entities
    const count = c => c?.size ?? (c ? Object.keys(c).length : 0)
    return {
      chunks: count(m.chunks), cords: count(m.cords),
      entities: e?.list?.().length ?? 0, views: o?.views?.length ?? 0,
      listenersAdded: window.__probe.added, listenersRemoved: window.__probe.removed,
      timersLive: window.__probe.timers.size,
      domNodes: document.getElementsByTagName('*').length,
      storageKeys: Object.keys(localStorage).length,
      worldId: __game.shell.worldId,
      frames: __game.debug().perf.frames,
    }
  })()`)
  return { label, heapUsed: heap?.usedSize ?? null, heapTotal: heap?.totalSize ?? null, ...state }
}

await launch({ url: null, width: 1280, height: 720 })
const report = { tag: TAG, base: BASE, at: new Date().toISOString(), phases: [] }
try {
  await send('HeapProfiler.enable').catch(() => {})
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE })
  await navigate(BASE + 'game.html?world=debug')
  await waitFor('window.__game?.debug().perf.frames > 8', 30000)
  report.phases.push(await snapshot('inicio'))

  // 2000 teselas: el LRU de 64 chunks y las cachés deben quedarse acotados.
  await evaluate(`(() => { const m = __game.frame.map
    for (let x = -1000; x <= 1000; x++) m.getXY(x, 8)
    return true })()`)
  await sleep(200)
  report.phases.push(await snapshot('2000-teselas'))

  // 100 aperturas/cierres del menú de creativo ( Examinar vistas y listeners ).
  await evaluate(`(() => { const c = __game.shell.creative
    if (!c) return false
    for (let i = 0; i < 100; i++) { c.open(); c.close() }
    return true })()`)
  await sleep(300)
  report.phases.push(await snapshot('100-menus'))

  // 5 mundos nuevos: se recarga la página y se mide la huella de cada arranque.
  for (let i = 1; i <= 5; i++) {
    const id = await evaluate(`window.__worlds.create(${JSON.stringify('perf-v5-' + TAG + '-' + i)})`)
    await evaluate(`window.__worlds.play(${JSON.stringify(id)})`)
    await navigate(BASE + `game.html?world=${encodeURIComponent(id)}`)
    await waitFor('window.__game?.debug().perf.frames > 5', 30000)
    report.phases.push(await snapshot(`mundo-${i}`))
  }
} catch (err) {
  report.error = String(err?.stack ?? err)
} finally {
  await close()
}
await mkdir(path.dirname(OUT), { recursive: true })
await writeFile(OUT, JSON.stringify(report, null, 2))
console.log(JSON.stringify({ tag: TAG, out: OUT, error: report.error ?? null,
  phases: report.phases.map(p => ({ label: p.label, heapUsed: p.heapUsed, chunks: p.chunks,
    entities: p.entities, views: p.views, listenersLive: p.listenersAdded - p.listenersRemoved,
    timersLive: p.timersLive, storageKeys: p.storageKeys })) }, null, 1))
