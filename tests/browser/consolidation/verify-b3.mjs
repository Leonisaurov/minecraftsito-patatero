"use strict"
// Agente B3: asserts de la 2ª ronda de critico (stash mesa, horno congelado, N1).
import { launch, navigate, evaluate, waitFor, sleep, close, getEvents } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765').replace(/\/*$/, '')
const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const page = expr => evaluate(expr)

await launch({ url: 'about:blank', width: 1280, height: 800 })
await navigate(`${BASE}/game.html?world=debug`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.player)`, 20000)
await sleep(700)

await page(`(async () => {
  const shell = globalThis.__game.shell
  const G = await import('/assets/js/graphics/game_assets.js')
  const inv = shell.player.inventory
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id)?.toLowerCase() === id) n += e.amount || 0; return n }
  const fillAll = type => { for (const row of inv.data) for (const e of row) { e.type = type; e.amount = 64 } inv.bump() }
  const freeSlots = n => { let c = 0; for (const e of inv.data.flat()) { if (c >= n) break; if (!e.type || (e.type?.name ?? e.type?.id) === 'air' || e.amount === 0) continue; e.type = G.BLOCKS.air; e.amount = 0; c++ } inv.bump(); return c }
  window.__B3 = { shell, G, inv, count, fillAll, freeSlots, map: shell.map, player: shell.player }
  return 'ok'
})()`)

// ---------- (1) Sonda D: stash de mesa ----------
const sondaD1 = await page(`(async () => {
  const B = window.__B3
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  const wb = installWorkbench(null, { overlay: B.shell.overlay, player: B.player, map: B.map, camera: B.shell.camera, worldId: 'debug' })
  B.fillAll(B.G.BLOCKS.cobblestone)
  wb.view.cells[0] = { type: B.G.BLOCKS.tierra, amount: 5 }
  wb.view.cells[1] = { type: B.G.BLOCKS.tronco, amount: 3 }
  wb.dispose()
  wb.dispose() // x2 como la sonda: no debe duplicar ni perder el stash
  return { tierraInBag: B.count('tierra'), troncoInBag: B.count('tronco') }
})()`)
check('sonda D: dispose x2 con bolsa llena no entrega nada (aún)', sondaD1.tierraInBag === 0 && sondaD1.troncoInBag === 0, JSON.stringify(sondaD1))

const sondaD2 = await page(`(async () => {
  const B = window.__B3
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  const wb2 = installWorkbench(null, { overlay: B.shell.overlay, player: B.player, map: B.map, camera: B.shell.camera, worldId: 'debug' })
  const restored = wb2.view.cells.filter(Boolean).map(c => (c.type?.name ?? c.type?.id) + 'x' + c.amount).sort()
  // liberar hueco y cerrar: todo vuelve a la bolsa exactamente una vez
  B.freeSlots(2)
  wb2.open(27, 8)
  const closed = wb2.close()
  const after = { tierra: B.count('tierra'), tronco: B.count('tronco'), cellsLeft: wb2.view.cells.filter(Boolean).length }
  wb2.dispose()
  return { restored, closed, after }
})()`)
check('sonda D: la rejilla se restaura desde el stash al reinstalar', sondaD2.restored.join(',') === 'tierrax5,troncox3', JSON.stringify(sondaD2.restored))
check('sonda D: al liberar hueco y cerrar vuelve todo sin duplicar', sondaD2.closed === true && sondaD2.after.tierra === 5 && sondaD2.after.tronco === 3 && sondaD2.after.cellsLeft === 0,
  JSON.stringify(sondaD2))

const sondaD3 = await page(`(async () => {
  const B = window.__B3
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  const wb3 = installWorkbench(null, { overlay: B.shell.overlay, player: B.player, map: B.map, camera: B.shell.camera, worldId: 'debug' })
  return { cells: wb3.view.cells.filter(Boolean).length }
})()`)
check('sonda D: stash limpio tras restaurar (sin duplicados)', sondaD3.cells === 0, JSON.stringify(sondaD3))

// ---------- (2) Horno huérfano congelado ----------
await page(`(() => {
  localStorage.setItem('mcp.world.furnaces.b3orphan', JSON.stringify({ v: 1, furnaces: { '42,8': {
    input: { id: 'trigo-4', amount: 4 }, fuel: { id: 'tronco', amount: 2 },
    output: { id: 'empanadillas', amount: 3 }, burnTime: 0, burnTotal: 0, cookTime: 0 } } }))
  return 'seeded'
})()`)
const orphanTile = await page(`(async () => {
  const B = window.__B3
  B.fillAll(B.G.BLOCKS.cobblestone)
  const { installFurnace } = await import('/assets/js/shell/furnace.js')
  B.shell.furnaceOrphan3 = installFurnace(null, { overlay: B.shell.overlay, player: B.player, map: B.map, camera: B.shell.camera, worldId: 'b3orphan' })
  return { tile: B.map.getXY(42, 8)?.name ?? B.map.getXY(42, 8)?.id }
})()`)
await sleep(3000)
const frozen = await page(`(() => {
  const f = window.__B3.shell.furnaceOrphan3.furnaces.get(42, 8)
  return f ? { input: [f.inputType?.name, f.inputAmount], fuel: [f.fuelType?.name, f.fuelAmount],
    output: [f.outputType?.name, f.outputAmount], burnTime: f.burnTime, cookTime: f.cookTime, tile: '${orphanTile.tile}' } : null
})()`)
check('horno huérfano congelado 3s: input/fuel/output intactos', frozen && frozen.tile !== 'horno' &&
  frozen.input.join() === 'trigo-4,4' && frozen.fuel.join() === 'tronco,2' && frozen.output.join() === 'Empanadillas,3' && frozen.burnTime === 0,
  JSON.stringify(frozen))
await page(`window.__B3.freeSlots(4)`)
await sleep(800)
const delivered = await page(`(() => {
  const B = window.__B3
  return { gone: !B.shell.furnaceOrphan3.furnaces.get(42, 8),
    trigo4: B.count('trigo-4'), tronco: B.count('tronco'), emp: B.count('empanadillas') }
})()`)
check('huérfano congelado: purgeBroken entrega el contenido original sin transformar', delivered.gone &&
  delivered.trigo4 === 4 && delivered.tronco === 2 && delivered.emp === 3, JSON.stringify(delivered))

await sleep(200)
await page(`(() => {
  const B = window.__B3
  // Horno del fixture: se busca junto al spawn (la coordenada cambió en V.5).
  const id = (x, y) => { const b = B.shell.map.getXY(x, y); return b?.name ?? b?.id ?? null }
  const p = B.shell.player.position
  const px = Math.floor(p.x), py = Math.floor(p.y)
  let pos = null
  for (let d = 0; d <= 8 && !pos; d++)
    for (let dx = -d; dx <= d && !pos; dx++)
      for (let dy = -d; dy <= d && !pos; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue
        if (id(px + dx, py + dy) === 'horno') pos = { x: px + dx, y: py + dy }
      }
  window.__B3.hornoPos = pos
  if (!pos) return 'sin horno'
  const f = B.shell.furnace.at(pos.x, pos.y)
  f.addInput(B.G.BLOCKS['trigo-4'], 2); f.addFuel(B.G.BLOCKS.tronco, 1)
  return 'primed'
})()`)
// Bajo carga de la batería el cocinado puede tardar más que 1,8 s de reloj:
// se espera al estado final en vez de a un sueño fijo.
await page(`new Promise(r => { const t0 = performance.now()
  const tick = () => {
    const hp = window.__B3.hornoPos
    const f = hp ? window.__B3.shell.furnace.at(hp.x, hp.y) : null
    if (!f || f.outputAmount >= 1 || performance.now() - t0 > 5000) return r(true)
    setTimeout(tick, 100)
  }; tick() })`)
const normalCooks = await page(`(() => {
  const hp = window.__B3.hornoPos
  const f = hp ? window.__B3.shell.furnace.at(hp.x, hp.y) : null
  return { output: f?.outputAmount ?? -1, outputId: f?.outputType?.name, at: hp }
})()`)
check('horno normal (bloque presente) sigue cocinando', normalCooks.output >= 1, JSON.stringify(normalCooks))

// ---------- (3) N1 fantasma amount=0 ----------
const n1 = await page(`(async () => {
  const B = window.__B3
  const { Chests, chestFitsInInventory } = await import('/assets/js/game/chest.js')
  const mkChest = () => { const c = new Chests().getOrCreate(0, 0); c.add(B.G.BLOCKS.cobblestone, 64); return c }
  // Caso dirigido: bolsa cobble x64 en todo menos un fantasma tierrax0
  B.fillAll(B.G.BLOCKS.cobblestone)
  const ghost = B.inv.data.flat().find(e => e.amount === 64)
  ghost.type = B.G.BLOCKS.tierra; ghost.amount = 0
  B.inv.bump()
  const simWrong = chestFitsInInventory(mkChest(), B.inv, null)
  const realWrong = B.inv.add_item(B.G.BLOCKS.cobblestone, 64)
  // Simétrico: fantasma del MISMO tipo (cobble x0) sí fusiona
  ghost.type = B.G.BLOCKS.cobblestone; ghost.amount = 0
  B.inv.bump()
  const simRight = chestFitsInInventory(mkChest(), B.inv, null)
  const realRight = B.inv.add_item(B.G.BLOCKS.cobblestone, 64)
  return { simWrong, realWrong, simRight, realRight }
})()`)
check('N1: fantasma de otro tipo no es hueco (sim=false, real=0)', n1.simWrong === false && n1.realWrong === 0, JSON.stringify(n1))
check('N1: fantasma del mismo tipo fusiona (sim=true, real=64)', n1.simRight === true && n1.realRight === 64, JSON.stringify(n1))

const ev = getEvents()
const realErrors = ev.exception.filter(e => !/favicon|404/.test(e.text))
console.log(`\nExcepciones JS: ${realErrors.length}`)
for (const e of realErrors.slice(0, 5)) console.log('  EXC', e.text, e.url, e.line)
const passed = results.filter(r => r.pass).length
console.log(`TOTAL-B3 ${passed}/${results.length} PASS`)
await close()
process.exit(passed === results.length && realErrors.length === 0 ? 0 : 1)
