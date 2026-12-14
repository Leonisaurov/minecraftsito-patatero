"use strict"
/**
 * Captura de secuencias reales del juego por CDP (Etapa V.6, Frente C).
 * Sin dependencias: reutiliza tests/lib/cdp.mjs. Cada frame es un PNG real de
 * Page.captureScreenshot; con tools/gif.py se convierten en GIF animado.
 *
 * Uso simple:
 *   node tools/capture-anim.mjs \
 *     'http://127.0.0.1:8803/game.html?world=debug&animDebug=1' \
 *     ~/Develop/.tmp/v6/c/marcha --frames 20 --fps 8 \
 *     --setup 'window.__playerAnimDebug.set("walk", null)'
 *
 * Uso con Several scenes (JSON):
 *   node tools/capture-anim.mjs --config escenas.json ~/Develop/.tmp/v6/c
 *
 * Config:
 *   { "url": "...", "width": 1280, "height": 720, "fps": 8,
 *     "scenes": [
 *       { "name": "marcha", "frames": 20, "fps": 8,
 *         "setup": "window.__playerAnimDebug.set('walk', null)",
 *         "step": "window.__playerAnimDebug.set('walk', window.__f)",
 *         "wait": 40,
 *         "clip": { "x": 400, "y": 200, "width": 300, "height": 300, "scale": 3 } }
 *     ] }
 *
 * En `setup`/`step` hay una variable global `window.__f` con el índice del
 * frame. Ambas se evalúan como expresión (pueden ser async). `wait` es el
 * tiempo de asentamiento tras `step`, antes de capturar.
 */
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { launch, navigate, waitFor, evaluate, send, sleep, close } from '../tests/lib/cdp.mjs'

const OUT = process.env.MCP_TEST_OUT ?? '/data/home/Develop/.tmp/v6/c'

function parseArgs(argv) {
  const positional = []
  const opts = { frames: 20, fps: 8, width: 1280, height: 720, wait: 60, prefix: 'frame' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--config') opts.config = argv[++i]
    else if (a === '--frames') opts.frames = Number(argv[++i])
    else if (a === '--fps') opts.fps = Number(argv[++i])
    else if (a === '--width') opts.width = Number(argv[++i])
    else if (a === '--height') opts.height = Number(argv[++i])
    else if (a === '--wait') opts.wait = Number(argv[++i])
    else if (a === '--setup') opts.setup = argv[++i]
    else if (a === '--step') opts.step = argv[++i]
    else if (a === '--prefix') opts.prefix = argv[++i]
    else if (a === '--clip') opts.clip = JSON.parse(argv[++i])
    else if (a === '--clipExpr') opts.clipExpr = argv[++i]
    else if (a === '--ready') opts.ready = argv[++i]
    else if (a.startsWith('--')) throw new Error(`opción desconocida: ${a}`)
    else positional.push(a)
  }
  opts.url = positional[0] ?? null
  opts.outdir = positional[1] ?? OUT
  return opts
}

async function evalExpr(expr, frame) {
  if (!expr) return undefined
  const wrapped = `(async () => { window.__f = ${JSON.stringify(frame)}; return (${expr}); })()`
  return evaluate(wrapped)
}

async function captureFrame(file, clip = null) {
  const params = { format: 'png', captureBeyondViewport: false }
  if (clip) params.clip = clip
  const r = await send('Page.captureScreenshot', params)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, Buffer.from(r.data, 'base64'))
  return file
}

async function runScene(scene, base) {
  const frames = scene.frames ?? base.frames ?? 20
  const fps = scene.fps ?? base.fps ?? 8
  const wait = scene.wait ?? base.wait ?? 60
  const prefix = scene.name ?? base.prefix ?? 'frame'
  const dir = path.resolve(base.outdir)
  await mkdir(dir, { recursive: true })

  // Escena nueva: recargar para que `setup` siempre parte de un estado limpio. Las escenas
  // con `reload:false` comparten estado (útil para secuencias encadenadas).
  const url = scene.url ?? base.url
  if (scene.reload !== false && url) {
    await navigate(url)
    await waitFor(base.ready ?? 'Boolean(window.__game && window.__game.snapshot)', 25000)
    await sleep(500)
  }
  await evalExpr(scene.setup ?? base.setup, 0)
  await sleep(Math.max(wait, 120))
  // clipExpr se evalúa tras el setup: permite recortar alrededor del jugador
  // usando sus coordenadas reales (p. ej. window.__tileScreen).
  const clip = (scene.clipExpr ?? base.clipExpr)
    ? await evalExpr(scene.clipExpr ?? base.clipExpr, 0)
    : (scene.clip ?? base.clip ?? null)

  const files = []
  const period = Math.max(1, Math.round(1000 / fps))
  for (let i = 0; i < frames; i++) {
    await evalExpr(scene.step ?? base.step, i)
    if (wait) await sleep(wait)
    const file = path.join(dir, `${prefix}-${String(i).padStart(3, '0')}.png`)
    files.push(await captureFrame(file, clip))
    const rest = period - wait
    if (rest > 0) await sleep(rest)
  }
  console.log(`CAPTURADA escena "${prefix}": ${files.length} frames @ ${fps} fps → ${dir}`)
  return files
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  let scenes = null
  let base = opts
  if (opts.config) {
    const cfg = JSON.parse(readFileSync(opts.config, 'utf8'))
    base = { ...opts, ...cfg, outdir: opts.outdir }
    scenes = cfg.scenes
  }
  if (!base.url)
    throw new Error('falta la URL (o "url" en el config)')

  await launch({ url: 'about:blank', width: base.width, height: base.height })
  try {
    if (!scenes) {
      await navigate(base.url)
      await waitFor(base.ready ?? 'Boolean(window.__game && window.__game.snapshot)', 25000)
      await sleep(500)
    }
    const todo = scenes ?? [{ name: base.prefix, frames: base.frames, fps: base.fps }]
    for (const scene of todo) await runScene(scene, base)
  } finally { await close() }
}

main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
