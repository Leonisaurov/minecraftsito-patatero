"use strict"
// Secuencia del critico C test #1: press que nace DENTRO del menú, mantenido al cerrar, no debe actuar.
import { launch, evaluate, navigate, waitFor, sleep, send, close, getEvents } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')

async function key(type, keyName, code, vk) {
  await send('Input.dispatchKeyEvent', { type, key: keyName, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: keyName.length === 1 ? keyName : undefined })
}
const mouseEv = (type, x, y, btn, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: btn, buttons, clickCount: 1 })

await launch({ url: 'about:blank', width: 1280, height: 800 })
await navigate(BASE + 'game.html?world=debug')
await waitFor('Boolean(window.__game?.shell?.player)', 20000)
await sleep(700)

const setup = await evaluate(`(async () => {
  const shell = window.__game.shell
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
  const s = window.__game.snapshot()
  const t = { x: Math.floor(s.player.x) + 2, y: Math.floor(s.player.y) }
  shell.map.set_map(new Cord(t.x, t.y), BLOCKS.tronco)
  const aim = window.__tileScreen(t.x, t.y)
  return { x: Math.round(aim.x), y: Math.round(aim.y), tile: t, mode: shell.survival.mode }
})()`)
console.log('setup', JSON.stringify(setup))
const tileName = () => evaluate(`(async () => {
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { idOf } = await import('/assets/js/game/blocks.js')
  return idOf(window.__game.shell.map.get(new Cord(${setup.tile.x}, ${setup.tile.y})))
})()`)

await mouseEv('mouseMoved', setup.x, setup.y, 'none', 0)
await sleep(250)
// 1) empezar a minar (supervivencia: necesita 0.9s a mano; estamos en bare hand)
await mouseEv('mousePressed', setup.x, setup.y, 'left', 1)
await sleep(300)
// 2) abrir inventario con E manteniendo el raton
await key('keyDown', 'e', 'KeyE', 69); await key('keyUp', 'e', 'KeyE', 69)
await sleep(300)
// 3) soltar el raton DENTRO del menu (sobre el panel, no fuera: el dim
//    cierra al clicar fuera, comportamiento correcto de C)
await mouseEv('mouseReleased', 640, 360, 'left', 0)
await sleep(250)
// 4) pulsar de nuevo DENTRO del menu (sobre el panel) y mantener
await mouseEv('mousePressed', 640, 360, 'left', 1)
await sleep(250)
// 5) cerrar con E manteniendo el boton pulsado
await key('keyDown', 'e', 'KeyE', 69); await key('keyUp', 'e', 'KeyE', 69)
await sleep(1400)
const afterCloseWhileHeld = await tileName()
console.log('tras cerrar manteniendo (esperado tronco):', afterCloseWhileHeld)
// 6) soltar y volver a pulsar: ahora SI debe minar (~0.9s)
await mouseEv('mouseReleased', setup.x, setup.y, 'left', 0)
await sleep(200)
await mouseEv('mousePressed', setup.x, setup.y, 'left', 1)
// Bajo carga (batería completa) la minería a mano tarda más que 0,9 s de
// reloj: se espera al estado final, no a un sueño fijo que flaquea.
await waitFor(`(() => { const b = __game.shell.map.getXY(${setup.tile.x}, ${setup.tile.y})
  return (b?.id ?? b?.name) === 'air' })()`, 6000).catch(() => {})
const afterFreshPress = await tileName()
console.log('tras pulsacion nueva (esperado air):', afterFreshPress)
await mouseEv('mouseReleased', setup.x, setup.y, 'left', 0)
const pass = afterCloseWhileHeld === 'tronco' && afterFreshPress === 'air'
console.log(JSON.stringify({ pass, exceptions: getEvents().exception.length }))
await close()
process.exitCode = pass ? 0 : 1
