"use strict"
// Sonda integrada: hook cancelable de rotura, /gamemode de mod aplicado, blockOrigin no arma confirm.
import { launch, evaluate, navigate, waitFor, sleep, close } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
await launch({ url: 'about:blank', width: 1280, height: 800 })
await navigate(BASE + 'game.html?world=debug')
await waitFor('Boolean(window.__game?.shell?.player && window.__commands)', 20000)
await sleep(500)
const res = await evaluate(`(async () => {
  const out = {}
  const shell = window.__game.shell
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
  const { Player } = await import('/assets/js/game/player.js')
  const api = await import('/assets/js/mods/api.js')
  const { idOf } = await import('/assets/js/game/blocks.js')
  const t = { x: 20, y: 8 }
  shell.map.set_map(new Cord(t.x, t.y), BLOCKS.tronco)
  // 1) hook cancelable: veta la rotura
  const veto = ctx => { ctx.cancelled = true }
  api.addHook('block:break:before', veto)
  out.vetoed = shell.player.do(Player.Action.ATTACK, new Cord(t.x, t.y), { mined: true })
  out.tileAfterVeto = idOf(shell.map.getXY(t.x, t.y))
  api.removeHook('block:break:before', veto)
  out.afterRemove = shell.player.do(Player.Action.ATTACK, new Cord(t.x, t.y), { mined: true })
  out.tileAfterRemove = idOf(shell.map.getXY(t.x, t.y))
  // 2) gamemode registrado aplicable
  api.registerGamemode({ id: 'prueba-x' })
  const gm = await window.__commands.execute('/gamemode prueba-x')
  out.gamemodeResult = String(gm)
  out.modeNow = shell.survival.mode
  out.modeDef = shell.survival.modeDef()
  await window.__commands.execute('/gamemode survival')
  api.clearMod?.(null)
  // 3) blockOrigin: /reset desde "bloque" no arma confirmación
  const r = await window.__commands.execute('/reset', { source: { x: 5, y: 5 }, fromBlock: { x: 5, y: 5 }, blockOrigin: true })
  out.resetFromBlock = String(r)
  const c = await window.__commands.execute('/confirm')
  out.confirmAfter = String(c)
  return out
})()`).catch(e => ({ error: String(e).slice(0, 500) }))
console.log(JSON.stringify(res, null, 1))
const pass = res.vetoed === false && res.tileAfterVeto === 'tronco' && res.afterRemove === true && res.tileAfterRemove === 'air' &&
  res.modeNow === 'prueba-x' && res.modeDef?.instantBreak === false &&
  /no puede pedir confirmación/.test(res.resetFromBlock ?? '') &&
  /[Nn]ada/.test(res.confirmAfter ?? '')
console.log('HOOKS-PROBE', pass ? 'PASS' : 'FAIL')
await close()
process.exitCode = pass ? 0 : 1
