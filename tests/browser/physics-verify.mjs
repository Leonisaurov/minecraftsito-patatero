"use strict"
// Verificacion de camara y colision sobre un servidor estatico del worktree.
// Uso: node physics-verify.mjs http://127.0.0.1:8766/
import {
  launch, send, evaluate, navigate, waitFor, sleep,
  shot, getEvents, clearEvents, close,
} from '../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8766/').replace(/\/*$/, '/')
const GAME_URL = BASE + 'game.html'
const OUT = new URL('../results/', import.meta.url).pathname
const SHOT = OUT + '/game.png'
const EPS = 1e-6

const results = {}
let failures = 0

function record(name, pass, detail) {
  results[name] = { ...detail, pass }
  if (!pass) failures++
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}: ${JSON.stringify(detail)}`)
}

async function ready() {
  await waitFor('Boolean(window.__game && typeof window.__game.snapshot === "function")', 20000)
  await sleep(120)
}

async function keyEvent(type, key, code, vk) {
  await send('Input.dispatchKeyEvent', {
    type, key, code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
  })
}

async function hold(key, code, vk, ms) {
  await keyEvent('keyDown', key, code, vk)
  await sleep(ms)
  await keyEvent('keyUp', key, code, vk)
}

async function startSampler() {
  await evaluate(`(() => {
    window.__samples = []
    window.__sampling = true
    // setInterval lee el dt publicado sin depender del orden de los callbacks
    // de rAF (en headless el sampler podía leer siempre el frame anterior).
    window.__sampleTimer = setInterval(() => {
      if (!window.__sampling) return
      window.__samples.push(window.__game.debug())
    }, 16)
    return true
  })()`)
}

async function stopSampler() {
  return evaluate(`(() => {
    window.__sampling = false
    clearInterval(window.__sampleTimer)
    return window.__samples || []
  })()`)
}

function overlaps(px, py, sx, sy, tx, ty) {
  const ox = Math.min(px + sx, tx + 1) - Math.max(px, tx)
  const oy = Math.min(py + sy, ty + 1) - Math.max(py, ty)
  return ox > EPS && oy > EPS
}

async function testDtClamp() {
  await navigate(GAME_URL)
  await ready()
  await startSampler()
  const stalled = await evaluate(`(() => {
    const t0 = performance.now()
    while (performance.now() - t0 < 140) {}
    return performance.now() - t0
  })()`)
  // Polling: en CI el rAF puede tardar en entregar el frame post-stall;
  // la ventana fija de 220 ms no siempre lo capturaba (falso negativo).
  // El contrato no cambia: todo lastDt entregado debe ser ≤ 0.05.
  let samples = []
  for (let i = 0; i < 25; i++) {
    await sleep(120)
    samples = await evaluate(`window.__samples || []`)
    if (samples.some(s => s.rawDt > 0.05)) break
  }
  samples = await stopSampler()
  const maxRaw = Math.max(0, ...samples.map(s => s.rawDt))
  const maxDelivered = Math.max(0, ...samples.map(s => s.lastDt))
  const overClamp = samples.filter(s => s.lastDt > 0.05 + EPS).length
  const pass = stalled > 100 && maxRaw > 0.05 && overClamp === 0 && maxDelivered <= 0.05 + EPS
  record('dt_clamp', pass, {
    stall_ms: Math.round(stalled),
    max_rawDt: +maxRaw.toFixed(4),
    max_lastDt: +maxDelivered.toFixed(4),
    frames_over_50ms: overClamp,
  })
}

async function testCamera() {
  await navigate(GAME_URL)
  await ready()
  // Paso despejado a la altura del jugador para medir solo el seguimiento.
  await evaluate(`(() => {
    const s = __game.snapshot()
    const x0 = Math.floor(s.player.x)
    const y0 = Math.floor(s.player.y)
    for (let x = x0 + 1; x <= x0 + 6; x++) {
      __game.setSolid(x, y0, false)
      __game.setSolid(x, y0 + 1, false)
    }
    return true
  })()`)
  await startSampler()
  await hold('ArrowRight', 'ArrowRight', 39, 700)
  const releasedAt = await evaluate('performance.now()')
  await sleep(700)
  const samples = await stopSampler()
  const xs = samples.map(s => s.snapshot.camera.x)
  const settled = samples.filter(s => s.snapshot.t >= releasedAt)
  let reversals = 0
  let prevSign = 0
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i] - xs[i - 1]
    if (Math.abs(d) < 1e-7) continue
    const sign = Math.sign(d)
    if (prevSign !== 0 && sign !== prevSign) reversals++
    prevSign = sign
  }
  const released = settled[0] ?? samples[samples.length - 1]
  const dir = Math.sign(released.snapshot.player.x - released.snapshot.camera.x) || 1
  let overshoot = 0
  for (const s of settled)
    overshoot = Math.max(overshoot, (s.snapshot.camera.x - s.snapshot.player.x) * dir)
  const lag = Math.max(...samples.map(s => Math.abs(s.snapshot.camera.x - s.snapshot.player.x)))
  const traveled = samples[samples.length - 1].snapshot.player.x - samples[0].snapshot.player.x
  const pass = reversals === 0 && overshoot <= 0.05 && lag <= 0.8 && traveled > 0.5
  record('cam_sin_rebote', pass, {
    reversals,
    overshoot: +Math.max(0, overshoot).toFixed(4),
    lag: +lag.toFixed(4),
    traveled_tiles: +traveled.toFixed(3),
  })
}

async function testWall() {
  await navigate(GAME_URL)
  await ready()
  const wall = await evaluate(`(() => {
    const s = __game.snapshot()
    const wx = Math.floor(s.player.x) + 2
    const wy = Math.floor(s.player.y)
    for (let x = Math.floor(s.player.x); x <= wx + 2; x++)
      __game.setSolid(x, wy - 1, true) // suelo continuo hasta el muro
    const p = __game.frame.player
    p.position.y = wy
    p.velocity.y = 0
    __game.setSolid(wx - 1, wy, false)
    __game.setSolid(wx - 1, wy + 1, false)
    for (let y = wy; y <= wy + 1; y++) {
      __game.setSolid(wx, y, true)
      __game.setSolid(wx + 1, y, true)
    }
    return { wx, wy, solid: __game.solid(wx, wy) && __game.solid(wx + 1, wy + 1) }
  })()`)
  await startSampler()
  await hold('ArrowRight', 'ArrowRight', 39, 2000)
  await sleep(80)
  const samples = await stopSampler()
  let intrusions = 0
  let maxX = -Infinity
  for (const s of samples) {
    const p = s.snapshot.player
    maxX = Math.max(maxX, p.x)
    for (let ty = wall.wy; ty <= wall.wy + 1; ty++) {
      for (let tx = wall.wx; tx <= wall.wx + 1; tx++) {
        if (overlaps(p.x, p.y, p.size.x, p.size.y, tx, ty))
          intrusions++
      }
    }
  }
  const stats = samples[samples.length - 1].stats
  const bodyW = samples[samples.length - 1].snapshot.player.size.x
  const pass = wall.solid && intrusions === 0 && maxX + bodyW <= wall.wx + EPS && stats.wall > 0
  record('pared_2s', pass, {
    intrusions,
    wall_x: wall.wx,
    max_x: +maxX.toFixed(4),
    wall_contacts: stats.wall,
    wall_placed: wall.solid,
  })
}

async function testCeiling() {
  await navigate(GAME_URL)
  await ready()
  const ceiling = await evaluate(`(() => {
    const s = __game.snapshot()
    const tx = Math.floor(s.player.x)
    const ty = Math.ceil(s.player.y + 1)
    __game.setSolid(tx, ty, true)
    return { tx, ty, solid: __game.solid(tx, ty) }
  })()`)
  await startSampler()
  await hold(' ', 'Space', 140, 80)
  await sleep(520)
  const samples = await stopSampler()
  let intrusion = 0
  let maxHead = -Infinity
  for (const s of samples) {
    const p = s.snapshot.player
    maxHead = Math.max(maxHead, p.y + 1)
    if (overlaps(p.x, p.y, p.size.x, p.size.y, ceiling.tx, ceiling.ty)) intrusion++
  }
  const stats = samples[samples.length - 1].stats
  const vyContacto = stats.last_ceiling_vy_after
  const pass = ceiling.solid && intrusion === 0 && maxHead <= ceiling.ty + EPS
    && stats.ceiling >= 1 && stats.last_ceiling_vy_before > 0
    && vyContacto === 0
  record('techo', pass, {
    intrusion,
    ceiling_y: ceiling.ty,
    max_head_y: +maxHead.toFixed(4),
    ceiling_contacts: stats.ceiling,
    vy_before: stats.last_ceiling_vy_before,
    vy_at_contact: vyContacto,
  })
}

async function main() {
  clearEvents()
  const browser = await launch({ url: 'about:blank', width: 1280, height: 720 })
  try {
    await testDtClamp()
    await testCamera()
    await testWall()
    await testCeiling()
    await navigate(GAME_URL)
    await ready()
    await sleep(250)
    await shot(SHOT)
    const ev = getEvents()
    const exceptions = ev.exception.length
    const consoleErrors = ev.console.filter(e => e.type === 'error').length
    const networkFailures = ev.network.length
    record('excepciones', exceptions === 0 && consoleErrors === 0 && networkFailures === 0, {
      exceptions,
      console_errors: consoleErrors,
      network_failures: networkFailures,
    })
    console.log(`screenshot: ${SHOT}`)
    console.log(`resultado: ${failures === 0 ? 'TODO OK' : failures + ' FALLOS'}`)
    console.log(JSON.stringify(results, null, 2))
  } finally {
    await close()
  }
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch(err => {
  console.error(String(err?.stack ?? err))
  process.exitCode = 1
})
