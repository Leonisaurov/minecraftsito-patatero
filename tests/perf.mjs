"use strict"
// Benchmark reproducible. Uso: node perf.mjs http://127.0.0.1:8765/ [tag]
import { launch, evaluate, navigate, waitFor, sleep, send, close } from './lib/cdp.mjs'
import { writeFile } from 'node:fs/promises'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'run'
const OUT = new URL('./results/', import.meta.url).pathname

async function frameStats(label, seconds) {
  return evaluate(`new Promise(res => {
    const times = []
    let last = performance.now()
    const t0 = last
    function f(t) {
      times.push(t - last); last = t
      if (t - t0 < ${seconds * 1000}) requestAnimationFrame(f)
      else {
        times.shift()
        const s = [...times].sort((a, b) => a - b)
        const mean = times.reduce((a, b) => a + b, 0) / times.length
        res({ label: '${label}', frames: times.length, mean_ms: +mean.toFixed(3),
          p50_ms: +s[Math.floor(s.length * 0.5)].toFixed(3),
          p95_ms: +s[Math.floor(s.length * 0.95)].toFixed(3),
          p99_ms: +s[Math.floor(s.length * 0.99)].toFixed(3),
          max_ms: +s[s.length - 1].toFixed(3),
          fps: +(1000 / mean).toFixed(1),
          mem_mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null })
      }
    }
    requestAnimationFrame(f)
  })`)
}

async function main() {
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  const tLoad0 = Date.now()
  await navigate(BASE + 'game.html?world=debug')
  await waitFor('Boolean(window.__game && window.__game.snapshot)', 20000)
  await sleep(600)
  const loadMs = Date.now() - tLoad0
  const idle = await frameStats('debug-idle', 3)
  // Mover a la derecha 3 s (simula juego real caminando)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 })
  const moving = await frameStats('debug-moving-right', 3)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 })
  const snap = await evaluate(`__game.snapshot()`)
  const result = { tag: TAG, base: BASE, load_ms: loadMs, idle, moving, player_x_after: snap.player.x }
  console.log(JSON.stringify(result, null, 2))
  await writeFile(`${OUT}/perf-${TAG}.json`, JSON.stringify(result, null, 2))
  await close()
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
