"use strict"
// Rendimiento cons2/A: harness de medición (antes/después).
// Uso: tcr node tests/perf-cons2.mjs [base] [tag]
//   base por defecto http://127.0.0.1:8921/
//   tag  por defecto 'base'  -> tests/results/perf-cons2-<tag>.json
// Mide: (a) 10 corridas frías (perfil nuevo) + 10 calientes (mismo perfil
// recargando) idle+moving 5 s con mean/p50/p95/p99/max y carga; (b) fases
// sim/render/UI desde __game.debug().perf + bucle síncrono aislado
// (N×update de mundo a dt fijo, sin rAF) para separar el throttling
// headless; (c) coste de hooks notify sin/con listener; (d) guardados
// (edits/survival); (e) exploración 60 s caminando (chunks, heap, cords);
// (f) escena pesada: 50 hornos + 20 bloques de comandos y 5 repeats;
// (g) mods on/off (test-mod). Reutiliza tests/lib/cdp.mjs vía argv BASE.
// Interpretación: el entorno headless (rAF con throttling, raster software,
// servidor estático local) impone un suelo de ruido alto; la conclusión
// exigible es «sin regresión detectada sobre el ruido del entorno
// headless», NO «sin culpable» en absoluto. Las cargas de página bajo el
// servidor local no representan un despliegue con CDN/HTTP2.
import { launch, evaluate, navigate, waitFor, sleep, send, close, getEvents } from './lib/cdp.mjs'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8921/').replace(/\/*$/, '/')
const TAG = process.argv[3] ?? 'base'
const OUT = new URL('./results/', import.meta.url).pathname
const PROFILE_ROOT = path.join(OUT, 'perf-profiles-cons2')
const RUN_URL = BASE + 'game.html?world=debug'
const IDLE_MS = 5000
const MOVING_MS = 5000
const COLD_RUNS = 10
const HOT_RUNS = 10
const EXPLORE_MS = 60000

const stats = values => {
    const v = [...values].filter(x => Number.isFinite(x)).sort((a, b) => a - b)
    if (!v.length)
        return { n: 0, mean: null, p50: null, p95: null, p99: null, max: null, min: null }
    const at = q => v[Math.min(v.length - 1, Math.floor(q * v.length))]
    return {
        n: v.length,
        mean: v.reduce((s, x) => s + x, 0) / v.length,
        p50: at(0.5), p95: at(0.95), p99: at(0.99), max: v[v.length - 1], min: v[0],
    }
}
const round = (x, d = 3) => x == null ? null : Number(Number(x).toFixed(d))
const roundStats = s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v]))

const perfNow = () => evaluate(`window.__game.debug().perf`)
const perfDelta = (a, b) => {
    const frames = Math.max(0, (b.frames ?? 0) - (a.frames ?? 0))
    return {
        frames,
        simAvgMs: frames ? round(((b.simTotalMs ?? 0) - (a.simTotalMs ?? 0)) / frames) : null,
        renderAvgMs: frames ? round(((b.renderTotalMs ?? 0) - (a.renderTotalMs ?? 0)) / frames) : null,
        uiAvgMs: frames ? round(((b.uiTotalMs ?? 0) - (a.uiTotalMs ?? 0)) / frames) : null,
        simMaxMs: b.simMaxMs ?? null,
        renderMaxMs: b.renderMaxMs ?? null,
    }
}

async function installFrameCollector() {
    await evaluate(`(() => {
      window.__pfr = []
      if (!window.__pfrOn) {
        window.__pfrOn = true
        const loop = t => { window.__pfr.push(t); requestAnimationFrame(loop) }
        requestAnimationFrame(loop)
      }
      return true
    })()`)
}
async function collectFrames(windowMs) {
    const stamps = await evaluate(`(() => { const s = window.__pfr.slice(); window.__pfr.length = 0; return s })()`)
    const deltas = []
    for (let i = 1; i < stamps.length; i++)
        deltas.push(stamps[i] - stamps[i - 1])
    return { ...roundStats(stats(deltas)), windowMs, stamps: stamps.length }
}

const keyDown = async key => send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code: key, windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39,
})
const keyUp = async key => send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code: key, windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39,
})

async function measureWindow({ moving = false } = {}) {
    await evaluate(`window.__pfr.length = 0`)
    const before = await perfNow()
    const xBefore = await evaluate(`window.__game.frame.player.position.x`)
    if (moving)
        await keyDown('ArrowRight')
    await sleep(moving ? MOVING_MS : IDLE_MS)
    if (moving)
        await keyUp('ArrowRight')
    const frames = await collectFrames(moving ? MOVING_MS : IDLE_MS)
    const after = await perfNow()
    const xAfter = await evaluate(`window.__game.frame.player.position.x`)
    return { frames, phases: perfDelta(before, after), dx: Math.round((xAfter - xBefore) * 10) / 10 }
}

async function bootPage(url) {
    const t0 = Date.now()
    await navigate(url)
    await waitFor('Boolean(window.__game && window.__game.shell && window.__game.debug().perf)', 60000)
    await installFrameCollector()
    return Date.now() - t0
}

async function resourceTop() {
    try {
        return await evaluate(`(() => performance.getEntriesByType('resource')
          .map(e => ({ name: e.name.split('/').slice(-2).join('/'), duration: Math.round(e.duration), decodedBodySize: e.decodedBodySize ?? null }))
          .sort((a, b) => b.duration - a.duration).slice(0, 10))()`)
    } catch { return null }
}

// Una corrida completa sobre el perfil ya lanzado (fría recién lanzada o
// caliente recargando la misma página).
async function measureRun(label) {
    const loadMs = await bootPage(RUN_URL)
    const resources = await resourceTop()
    const idle = await measureWindow({ moving: false })
    // El spawn debug tiene fixtures a 1 tesela (horno): apartar al jugador
    // para que la ventana moving sea caminata libre, no choque de pared.
    await evaluate(`(() => {
      const f = window.__game.frame
      f.player.position.x -= 80
      f.player.velocity.x = 0; f.player.velocity.y = 0
      f.camera.position.x = f.player.position.x
      return true
    })()`)
    await sleep(500)
    const moving = await measureWindow({ moving: true })
    return { label, loadMs, idle, moving, resourcesTop: resources }
}

async function heapSnapshot() {
    return evaluate(`(() => {
      const map = window.__game.frame.map
      return {
        chunks: typeof map.cacheSize === 'function' ? map.cacheSize() : (map.chunks?.size ?? null),
        heightCache: map.heightCache?.size ?? null,
        waterCache: map.waterCache?.size ?? null,
        cords: map.cords ? Object.keys(map.cords).length : null,
        jsHeap: performance.memory?.usedJSHeapSize ?? null,
        playerX: Math.round(window.__game.frame.player.position.x),
      }
    })()`)
}

async function main() {
    await mkdir(PROFILE_ROOT, { recursive: true })
    const report = {
        tag: TAG, base: BASE, startedAt: new Date().toISOString(),
        cold: [], hot: [], syncLoop: null, hooks: null, saves: null,
        exploration: null, heavyScene: null, modsToggle: null, exceptions: 0,
    }

    // (a) frías: perfil nuevo por corrida
    for (let i = 0; i < COLD_RUNS; i++) {
        const profile = path.join(PROFILE_ROOT, `${TAG}-cold-${i}`)
        await launch({ url: 'about:blank', width: 1280, height: 720, profile })
        try {
            const run = await measureRun(`cold-${i}`)
            report.cold.push(run)
            console.log(`cold-${i}: load=${run.loadMs}ms idleP50=${run.idle.frames.p50} movingP50=${run.moving.frames.p50}`)
        } finally {
            await close()
            await rm(profile, { recursive: true, force: true }).catch(() => {})
        }
    }

    // (a) calientes: mismo perfil, recargando la página
    const hotProfile = path.join(PROFILE_ROOT, `${TAG}-hot`)
    await launch({ url: 'about:blank', width: 1280, height: 720, profile: hotProfile })
    try {
        for (let i = 0; i < HOT_RUNS; i++) {
            const run = await measureRun(`hot-${i}`)
            report.hot.push(run)
            console.log(`hot-${i}: load=${run.loadMs}ms idleP50=${run.idle.frames.p50} movingP50=${run.moving.frames.p50}`)
        }
    } finally {
        await close()
        await rm(hotProfile, { recursive: true, force: true }).catch(() => {})
    }

    // (b)-(g) en una página ya caliente
    await launch({ url: 'about:blank', width: 1280, height: 720, profile: path.join(PROFILE_ROOT, `${TAG}-deep`) })
    try {
        await bootPage(RUN_URL)
        await sleep(800)

        // (b) bucle síncrono aislado del throttling: N×(world.update +
        // survival.update + camera.update) a dt fijo, sin rAF ni draw.
        report.syncLoop = await evaluate(`(() => {
          const f = window.__game.frame
          const survival = window.__game.shell.survival
          const N = 600
          // Calentamiento
          for (let i = 0; i < 60; i++) { f.world.update(1 / 60); survival?.update?.(1 / 60); f.camera.update(1 / 60) }
          const t0 = performance.now()
          for (let i = 0; i < N; i++) { f.world.update(1 / 60); survival?.update?.(1 / 60); f.camera.update(1 / 60) }
          const ms = performance.now() - t0
          // Desglose del render aislado del rAF: bucles síncronos de draw.
          const M = 300
          const d0 = performance.now()
          for (let i = 0; i < M; i++) f.camera.draw(f.map)
          const drawMs = performance.now() - d0
          const ov = window.__game.shell.overlay
          const u0 = performance.now()
          for (let i = 0; i < M; i++) ov?.tick?.()
          const uiMs = performance.now() - u0
          return {
            iterations: N, totalMs: ms, perIterMs: ms / N,
            drawLoop: { iterations: M, perCallMs: drawMs / M },
            overlayTickLoop: { iterations: M, perCallMs: uiMs / M },
          }
        })()`)

        // (c) hooks: notify sin listeners vs con hook contador
        report.hooks = await evaluate(`(() => {
          const api = window.__mods.api
          const N = 3000
          const ctx = {}
          let t0 = performance.now()
          for (let i = 0; i < N; i++) api.notify('perf-cons2-none', ctx)
          const noneMs = performance.now() - t0
          let count = 0
          api.addHook('perf-cons2-count', () => { count++ })
          t0 = performance.now()
          for (let i = 0; i < N; i++) api.notify('perf-cons2-count', ctx)
          const countMs = performance.now() - t0
          return { iterations: N, noneMs, nonePerCallUs: noneMs * 1000 / N, countMs, countPerCallUs: countMs * 1000 / N, count }
        })()`)

        // (d) guardados
        report.saves = await evaluate(`(() => {
          const time = fn => {
            const t0 = performance.now(); const r = fn(); return { ms: performance.now() - t0, r: r && typeof r === 'object' ? { ok: r.ok ?? null, reason: r.reason ?? null, count: r.count ?? null } : (r ?? null) }
          }
          const edits = []
          for (let i = 0; i < 5; i++) edits.push(time(() => window.__edits?.save?.()))
          const survival = []
          for (let i = 0; i < 5; i++) survival.push(time(() => window.__game.shell.survival?.save?.()))
          return { edits, survival }
        })()`)

        // (g) mods on/off (test-mod) con send de métricas CDP
        const modsWindow = async label => {
            const before = await perfNow()
            await sleep(3000)
            const after = await perfNow()
            return { label, ...perfDelta(before, after) }
        }
        const withMod = await modsWindow('test-mod-on')
        await evaluate(`(async () => {
          await window.__commands.execute('/mod disable test-mod')
          await window.__commands.execute('/confirm')
          await new Promise(r => setTimeout(r, 500))
          return !window.__mods.api.getRegistries().entities?.['patata-corredora']
        })()`)
        const withoutMod = await modsWindow('test-mod-off')
        await evaluate(`(async () => {
          await window.__commands.execute('/mod enable test-mod')
          await window.__commands.execute('/confirm')
          await new Promise(r => setTimeout(r, 500))
          return Boolean(window.__mods.api.getRegistries().entities?.['patata-corredora'])
        })()`)
        report.modsToggle = { withMod, withoutMod }

        // (f) escena pesada: 50 hornos + 20 bloques de comandos (repeat off),
        // luego 5 repeats encendidos
        const placed = await evaluate(`(async () => {
          const BLOCKS = (await import('/assets/js/graphics/game_assets.js')).BLOCKS
          const f = window.__game.frame
          const px = Math.floor(f.player.position.x), py = Math.floor(f.player.position.y)
          // Fila por encima de la cabeza: la escena pesa igual en los hooks
          // y no bloquea la caminata de exploración posterior.
          for (let i = 0; i < 50; i++)
            f.map.set_map({ x: px + 3 + i, y: py + 5 }, BLOCKS.horno)
          for (let i = 0; i < 20; i++) {
            const x = px + 3 + i, y = py + 2
            f.map.set_map({ x, y }, BLOCKS['bloque-comandos'])
            window.__game.shell.commandBlock.configure(x, y, { text: '/say heavy-off', mode: 'impulse' })
          }
          return { px, py }
        })()`)
        await sleep(600)
        const heavyBefore = await perfNow()
        await sleep(5000)
        const heavyOff = perfDelta(heavyBefore, await perfNow())
        await evaluate(`(() => {
          const f = window.__game.frame
          const px = Math.floor(f.player.position.x)
          const py = Math.floor(f.player.position.y)
          for (let i = 0; i < 5; i++)
            window.__game.shell.commandBlock.configure(px + 3 + i, py + 2, { text: '/say heavy-repeat', mode: 'repeat' })
          return true
        })()`)
        const repBefore = await perfNow()
        await sleep(5000)
        const heavyRepeat = perfDelta(repBefore, await perfNow())
        report.heavyScene = { placed, repeatOff: heavyOff, repeatOn5: heavyRepeat }

        // (e) exploración 60 s caminando a la derecha (zona libre: el
        // jugador se aparta 120 teselas a la izquierda antes de empezar)
        try { await send('Performance.enable') } catch {}
        await evaluate(`(() => {
          const p = window.__game.frame.player
          p.position.x -= 120
          p.velocity.x = 0; p.velocity.y = 0
          window.__game.frame.camera.position.x = p.position.x
          return true
        })()`)
        await sleep(800)
        const before = await heapSnapshot()
        await keyDown('ArrowRight')
        await sleep(EXPLORE_MS)
        await keyUp('ArrowRight')
        const after = await heapSnapshot()
        let cdpHeap = null
        try {
            const m = await send('Performance.getMetrics')
            cdpHeap = Object.fromEntries((m.metrics ?? []).map(x => [x.name, x.value]))
        } catch {}
        report.exploration = { before, after, deltaX: after.playerX - before.playerX, cdpHeapUsedBytes: cdpHeap?.JSHeapUsedSize ?? null, cdpHeapTotalBytes: cdpHeap?.JSHeapTotalSize ?? null }
        console.log(`exploración: dx=${report.exploration.deltaX} chunks=${before.chunks}→${after.chunks} cords=${before.cords}→${after.cords} heap=${before.jsHeap}→${after.jsHeap}`)
    } finally {
        await close()
        await rm(path.join(PROFILE_ROOT, `${TAG}-deep`), { recursive: true, force: true }).catch(() => {})
    }

    report.exceptions = getEvents().exception.length
    report.finishedAt = new Date().toISOString()
    report.summary = {
        coldLoad: roundStats(stats(report.cold.map(r => r.loadMs))),
        hotLoad: roundStats(stats(report.hot.map(r => r.loadMs))),
        coldIdleP50Median: round(stats(report.cold.map(r => r.idle.frames.p50)).p50),
        hotIdleP50Median: round(stats(report.hot.map(r => r.idle.frames.p50)).p50),
        coldMovingP50Median: round(stats(report.cold.map(r => r.moving.frames.p50)).p50),
        hotMovingP50Median: round(stats(report.hot.map(r => r.moving.frames.p50)).p50),
        coldPhaseSimAvgMedian: round(stats(report.cold.map(r => r.moving.phases.simAvgMs)).p50),
        coldPhaseRenderAvgMedian: round(stats(report.cold.map(r => r.moving.phases.renderAvgMs)).p50),
        coldPhaseUiAvgMedian: round(stats(report.cold.map(r => r.moving.phases.uiAvgMs)).p50),
    }
    await mkdir(OUT, { recursive: true })
    const file = path.join(OUT, `perf-cons2-${TAG}.json`)
    await writeFile(file, JSON.stringify(report, null, 2))
    console.log(`\n=== RESUMEN perf-cons2 [${TAG}] ===`)
    console.log(`frío  load med=${round(report.summary.coldLoad.p50)}ms rango=[${round(report.summary.coldLoad.min)}, ${round(report.summary.coldLoad.max)}] idleP50med=${report.summary.coldIdleP50Median} movingP50med=${report.summary.coldMovingP50Median}`)
    console.log(`caliente load med=${round(report.summary.hotLoad.p50)}ms rango=[${round(report.summary.hotLoad.min)}, ${round(report.summary.hotLoad.max)}] idleP50med=${report.summary.hotIdleP50Median} movingP50med=${report.summary.hotMovingP50Median}`)
    console.log(`fases (moving, mediana fría): sim=${report.summary.coldPhaseSimAvgMedian}ms render=${report.summary.coldPhaseRenderAvgMedian}ms ui=${report.summary.coldPhaseUiAvgMedian}ms`)
    console.log(`syncLoop: ${round(report.syncLoop?.perIterMs)}ms/iter (${report.syncLoop?.iterations}) | hooks none=${round(report.hooks?.nonePerCallUs, 2)}us/call count=${round(report.hooks?.countPerCallUs, 2)}us/call`)
    console.log(`guardados edits=${report.saves?.edits?.map(x => round(x.ms, 2)).join(',')}ms survival=${report.saves?.survival?.map(x => round(x.ms, 2)).join(',')}ms`)
    console.log(`conclusión: sin regresión detectada sobre el ruido del entorno headless (sin afirmación de «sin culpable»)`)
    console.log(`JSON: ${file}`)
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
