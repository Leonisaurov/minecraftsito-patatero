"use strict"
// Sonda: la mesa REAL (cableada por game-shell) abre con clic derecho, sin instalar nada a mano.
import { launch, evaluate, navigate, waitFor, sleep, send, shot, close } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const OUT = new URL('../../results/', import.meta.url).pathname
await launch({ url: 'about:blank', width: 1280, height: 800 })
await navigate(BASE + 'game.html?world=debug')
await waitFor('Boolean(window.__game?.shell?.workbench && window.__game?.shell?.chest)', 20000)
// La cámara interpola desde el origen hasta el spawn: si el clic se calcula
// antes de que asiente, cae fuera de pantalla (flake histórico de esta sonda).
await waitFor(`(Math.abs(__game.frame.camera.position.x - __game.frame.player.position.x) < 0.05 &&
  Math.abs(__game.frame.camera.position.y - __game.frame.player.position.y) < 0.05)`, 15000)
await sleep(150)
const coords = await evaluate(`(async () => {
  const shell = window.__game.shell
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
  const s = window.__game.snapshot()
  const t = { x: Math.floor(s.player.x) + 2, y: Math.floor(s.player.y) }
  shell.map.set_map(new Cord(t.x, t.y), BLOCKS.trabajo)
  const cam = shell.camera
  // Mapeo canónico (CONTRATO_V5 §1): columna = bx - floor(cam.x) + tile_offset_x.
  const gx = t.x - Math.floor(cam.position.x) + cam.tile_offset_x
  const gy = Math.floor(cam.position.y) - t.y + cam.tile_offset
  return { x: cam.offset.x + (gx + 0.5) * cam.tile_size, y: cam.offset.y + (gy + 0.5) * cam.tile_size, tile: t }
})()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: coords.x, y: coords.y })
await sleep(300)
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: coords.x, y: coords.y, button: 'right', buttons: 2, clickCount: 1 })
await sleep(400)
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: coords.x, y: coords.y, button: 'right', buttons: 0, clickCount: 1 })
await sleep(300)
const open = await evaluate(`Boolean(window.__game.shell.workbench?.isOpen)`)
await shot(`${OUT}/mesa-integrada.png`)
console.log(JSON.stringify({ coords, open, pass: open === true }))
await close()
process.exitCode = open === true ? 0 : 1
