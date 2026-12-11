"use strict"
// C1 contra la facade REAL integrada: bolsa con 1 hueco, cofre con 2 stacks -> no rompe; parcial conserva resto.
import { launch, evaluate, navigate, waitFor, sleep, close } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
await launch({ url: 'about:blank', width: 1280, height: 800 })
await navigate(BASE + 'game.html?world=debug')
await waitFor('Boolean(window.__game?.shell?.chest)', 20000)
await sleep(600)
const res = await evaluate(`(async () => {
  const shell = window.__game.shell
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
  const { Player } = await import('/assets/js/game/player.js')
  const inv = shell.player.inventory
  // bolsa llena de cobblestone x64 salvo exactamente 1 hueco vacio
  let airSet = false
  for (const row of inv.data) for (const e of row) {
    if (!airSet) { e.type = BLOCKS.air; e.amount = 0; airSet = true }
    else { e.type = BLOCKS.cobblestone; e.amount = 64 }
  }
  inv.bump()
  const t = { x: 30, y: 8 }
  shell.map.set_map(new Cord(t.x, t.y), BLOCKS.cofre)
  const chest = shell.chest.at(t.x, t.y)
  chest.add(BLOCKS.tierra, 64)
  chest.add(BLOCKS.cobblestone, 64)
  const canBreak = shell.chest.canBreak(t.x, t.y, inv)
  const doRes = shell.player.do(Player.Action.ATTACK, new Cord(t.x, t.y), { mined: true })
  const afterBreak = { tile: shell.map.getXY(t.x, t.y)?.name, slots: chest.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount) }
  // takeAll parcial: debe entregar solo lo que cabe (1 stack en el hueco) y conservar el resto + la entrada
  const delivered = shell.chest.takeAll(t.x, t.y)
  const afterTake = { delivered: delivered.map?.(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount), slots: chest.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount), entryAlive: Boolean(shell.chest.state(t.x, t.y) ?? shell.chest.at(t.x, t.y)) }
  return { canBreak, doRes, afterBreak, afterTake }
})()`).catch(e => ({ error: String(e).slice(0, 400) }))
console.log(JSON.stringify(res, null, 1))
const pass = res.canBreak === false && res.doRes === false && res.afterBreak.tile === 'cofre' &&
  res.afterBreak.slots.join(',') === 'tierrax64,cobblestonex64' &&
  Array.isArray(res.afterTake?.delivered) && res.afterTake.delivered.length === 1 &&
  res.afterTake.slots.join(',') === 'cobblestonex64'
console.log('C1-PROBE', pass ? 'PASS' : 'FAIL')
await close()
process.exitCode = pass ? 0 : 1
