"use strict"
// Agente B2: asserts adversativos C1/C2/C3 (critico modo B) contra :8912.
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
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { installChest } = await import('/assets/js/shell/chest.js')
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  shell.survival.setMode('survival')
  shell.chestB2 = installChest(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: 'b2test' })
  // player.do consulta __game.shell.chest: en la pagina del arnes manda la facade b2
  shell.chest = shell.chestB2
  shell.workbenchB2 = installWorkbench(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: 'debug' })
  const inv = shell.player.inventory
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id)?.toLowerCase() === id) n += e.amount || 0; return n }
  const fillAll = (type, except) => {
    let skipped = false
    for (const row of inv.data) for (const e of row) {
      if (except && !skipped) { skipped = true; continue }
      e.type = type; e.amount = 64
    }
    inv.bump()
    return skipped
  }
  window.__B2 = { shell, G, Cord, inv, count, fillAll, map: shell.map, player: shell.player }
  return { tile408: shell.map.getXY(40, 8)?.name, tile418: shell.map.getXY(41, 8)?.name }
})()`)

// ---------- C1 (1): escenario exacto del crítico ----------
const c1 = await page(`(async () => {
  const B = window.__B2
  const { Player } = await import('/assets/js/game/player.js')
  const { chestFitsInInventory, Chests } = await import('/assets/js/game/chest.js')
  // bolsa: todo cobblestone x64 salvo 1 hueco vacío
  B.fillAll(B.G.BLOCKS.cobblestone, true)
  const empty = B.inv.data.flat().find(e => e.type?.name === 'air' || e.amount === 0)
  empty.type = B.G.BLOCKS.air; empty.amount = 0
  // cofre en (30,8) con tierra x64 + cobblestone x64
  const t = { x: 30, y: 8 }
  B.map.set_map(new B.Cord(t.x, t.y), B.G.BLOCKS.cofre)
  const chest = B.shell.chestB2.at(t.x, t.y)
  chest.add(B.G.BLOCKS.tierra, 64)
  chest.add(B.G.BLOCKS.cobblestone, 64)
  const fits = chestFitsInInventory(chest, B.inv, { type: B.G.BLOCKS.cofre, amount: 1 })
  const canBreak = B.shell.chestB2.canBreak(t.x, t.y, B.inv)
  const doRes = B.player.do(Player.Action.ATTACK, new B.Cord(t.x, t.y), { mined: true })
  const after = {
    tile: B.map.getXY(t.x, t.y)?.name,
    slots: chest.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount),
    entryAlive: Boolean(B.shell.chestB2.chests.get(t.x, t.y)),
    tierraInBag: B.count('tierra')
  }
  // unidad pura: inventario stub con 1 hueco y canFit permisivo NO debe colar
  const stubChests = new Chests()
  const sc = stubChests.getOrCreate(0, 0)
  sc.add(B.G.BLOCKS.tierra, 64); sc.add(B.G.BLOCKS.cobblestone, 64)
  const stub = { data: [[...Array(8)].map(() => ({ type: B.G.BLOCKS.cobblestone, amount: 64 })).concat([{ type: B.G.BLOCKS.air, amount: 0 }])], canFit: () => true }
  const stubFits = chestFitsInInventory(sc, stub, null)
  const stubFitsOneOnly = chestFitsInInventory(sc, { data: [[{ type: B.G.BLOCKS.air, amount: 0 }, { type: B.G.BLOCKS.air, amount: 0 }]].concat([[{ type: B.G.BLOCKS.cobblestone, amount: 64 }]]), canFit: () => true }, null)
  return { fits, canBreak, doRes, after, stubFits, stubFitsOneOnly }
})()`)
check('C1: chestFitsInInventory rechaza con 1 hueco para 2 stacks', c1.fits === false && c1.canBreak === false, JSON.stringify(c1))
check('C1: ATTACK no rompe y el contenido queda intacto', c1.doRes === false && c1.after.tile === 'cofre' &&
  c1.after.slots.join(',') === 'tierrax64,cobblestonex64' && c1.after.entryAlive && c1.after.tierraInBag === 0, JSON.stringify(c1.after))
check('C1 unidad: simulación secuencial no reutiliza el hueco', c1.stubFits === false, `stubFits=${c1.stubFits}`)
check('C1 unidad: con 2 huecos sí cabe el contenido', c1.stubFitsOneOnly === true, `=${c1.stubFitsOneOnly}`)

// ---------- C1 (2): takeAll parcial conserva el resto ----------
const c1b = await page(`(() => {
  const B = window.__B2
  // bolsa: todo pasto x64 salvo 1 hueco; el cofre (30,8) ya tiene tierra64+cobble64
  B.fillAll(B.G.BLOCKS.pasto, true)
  const empty = B.inv.data.flat().find(e => e.type?.name === 'air' || e.amount === 0)
  empty.type = B.G.BLOCKS.air; empty.amount = 0
  const delivered = B.shell.chestB2.takeAll(30, 8)
  const chest = B.shell.chestB2.chests.get(30, 8)
  return {
    delivered: delivered.map(d => (d.type?.name ?? d.type?.id) + 'x' + d.amount),
    entryAlive: Boolean(chest),
    remaining: chest ? chest.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount) : [],
    tierraInBag: B.count('tierra'), cobbleInBag: B.count('cobblestone')
  }
})()`)
check('C1: takeAll entrega el primer tipo y conserva el segundo intacto', c1b.entryAlive === true &&
  c1b.remaining.join(',') === 'cobblestonex64' && c1b.tierraInBag === 64, JSON.stringify(c1b))
check('C1: takeAll no borra la entrada si queda contenido', c1b.entryAlive === true, JSON.stringify(c1b.remaining))

// ---------- C2 (3): huérfanos al recargar ----------
await page(`(() => {
  const slots = new Array(27).fill(null); slots[0] = { id: 'tierra', amount: 7 }
  localStorage.setItem('mcp.world.chests.b2orphan', JSON.stringify({ v: 1, chests: { '40,8': slots } }))
  localStorage.setItem('mcp.world.furnaces.b2orphanf', JSON.stringify({ v: 1, furnaces: { '41,8': {
    input: { id: 'trigo-4', amount: 4 }, fuel: { id: 'tronco', amount: 2 },
    output: { id: 'empanadillas', amount: 3 }, burnTime: 0, burnTotal: 0, cookTime: 0 } } }))
  return 'seeded'
})()`)
const orphanSetup = await page(`(async () => {
  const B = window.__B2
  // bolsa LLENA antes de instalar: purgeBroken no podrá entregar
  B.fillAll(B.G.BLOCKS.cobblestone, false)
  const { installChest } = await import('/assets/js/shell/chest.js')
  const { installFurnace } = await import('/assets/js/shell/furnace.js')
  const shell = B.shell
  shell.chestOrphan = installChest(null, { overlay: shell.overlay, player: B.player, map: B.map, camera: shell.camera, worldId: 'b2orphan' })
  shell.furnaceOrphan = installFurnace(null, { overlay: shell.overlay, player: B.player, map: B.map, camera: shell.camera, worldId: 'b2orphanf' })
  return { tile40: B.map.getXY(40, 8)?.name, tile41: B.map.getXY(41, 8)?.name }
})()`)
await sleep(600)
const c2full = await page(`(() => {
  const B = window.__B2, shell = B.shell
  shell.chestOrphan.save(); shell.furnaceOrphan.save()
  const rawChest = JSON.parse(localStorage.getItem('mcp.world.chests.b2orphan'))
  const rawFurn = JSON.parse(localStorage.getItem('mcp.world.furnaces.b2orphanf'))
  const c = shell.chestOrphan.chests.get(40, 8)
  const f = shell.furnaceOrphan.furnaces.get(41, 8)
  return {
    tile40: B.map.getXY(40, 8)?.name, tile41: B.map.getXY(41, 8)?.name,
    chestAlive: Boolean(c), chestTotal: c ? c.contents().reduce((s, e) => s + e.amount, 0) : -1,
    furnAlive: Boolean(f), furnInput: f?.inputAmount ?? -1, furnFuel: f?.fuelAmount ?? -1, furnOutput: f?.outputAmount ?? -1,
    persistedChest: JSON.stringify(rawChest?.chests?.['40,8'] ?? null),
    persistedFurn: JSON.stringify(rawFurn?.furnaces?.['41,8'] ?? null),
    cobbleInBag: B.count('cobblestone')
  }
})()`)
check('C2: cofre huérfano se restaura y NO desaparece con bolsa llena', c2full.tile40 !== 'cofre' && c2full.chestAlive && c2full.chestTotal === 7,
  JSON.stringify(c2full))
// El horno huérfano restaurado puede seguir cocinando en segundo plano
// (consume combustible): se exige contenido vivo, no cantidades exactas.
check('C2: horno huérfano se restaura con su contenido', c2full.tile41 !== 'horno' && c2full.furnAlive && c2full.furnInput >= 2 && c2full.furnFuel >= 1 && c2full.furnOutput >= 3,
  JSON.stringify(c2full))
check('C2: el huérfano sigue persistido hasta entregarse', c2full.persistedChest.includes('"amount":7') && c2full.persistedFurn.includes('"amount":4'),
  `chest=${c2full.persistedChest} furn=${c2full.persistedFurn}`)
// liberar huecos (1 para el cofre, 3 tipos en el horno): purgeBroken
// debe entregar exactamente una vez y limpiar ambas entradas.
await page(`(() => { const es = window.__B2.inv.data.flat(); let n = 0; for (const e of es) { if (n >= 6) break; if (e.amount === 64) { e.type = window.__B2.G.BLOCKS.air; e.amount = 0; n++ } } window.__B2.inv.bump(); return n })()`)
await sleep(700)
const c2delivered = await page(`(() => {
  const B = window.__B2, shell = B.shell
  return {
    chestGone: !shell.chestOrphan.chests.get(40, 8),
    tierraInBag: B.count('tierra'),
    furnGone: !shell.furnaceOrphan.furnaces.get(41, 8),
    trigo4InBag: B.count('trigo-4'), troncoInBag: B.count('tronco'), empInBag: B.count('empanadillas')
  }
})()`)
check('C2: al liberar hueco purgeBroken entrega el cofre huérfano una sola vez', c2delivered.chestGone && c2delivered.tierraInBag === 7, JSON.stringify(c2delivered))
check('C2: al liberar hueco purgeBroken entrega el horno huérfano', c2delivered.furnGone &&
  c2delivered.trigo4InBag >= 2 && c2delivered.troncoInBag >= 1 && c2delivered.empInBag >= 3, JSON.stringify(c2delivered))

// ---------- C3 (4): dispose workbench devuelve la rejilla ----------
const c3 = await page(`(() => {
  const B = window.__B2
  const shell = B.shell
  const wb = shell.workbenchB2
  // bolsa: todo cobblestone x64 salvo stack de tronco x60 y 1 hueco
  B.fillAll(B.G.BLOCKS.cobblestone, false)
  const entries = B.inv.data.flat()
  entries[0].type = B.G.BLOCKS.tronco; entries[0].amount = 60
  entries[1].type = B.G.BLOCKS.air; entries[1].amount = 0
  B.inv.bump()
  wb.view.cells[0] = { type: B.G.BLOCKS.tronco, amount: 2 }
  wb.view.cells[1] = { type: B.G.BLOCKS.wood, amount: 3 }
  wb.view.cells[2] = { type: B.G.BLOCKS.cobblestone, amount: 5 }
  const before = { tronco: B.count('tronco'), wood: B.count('wood') }
  wb.dispose()
  return {
    before,
    after: { tronco: B.count('tronco'), wood: B.count('wood'), cobble: B.count('cobblestone') },
    remainingCell2: wb.view.cells[2] ? wb.view.cells[2].amount : null,
    cell0: wb.view.cells[0], cell1: wb.view.cells[1]
  }
})()`)
check('C3: dispose devuelve a la bolsa lo que cabe (tronco+wood)', c3.after.tronco === 62 && c3.after.wood === 3 && c3.cell0 === null && c3.cell1 === null,
  JSON.stringify(c3))
check('C3: lo que no cabe queda en la celda de la vista (sin pérdida silenciosa)', c3.remainingCell2 === 5, `cell2=${c3.remainingCell2}`)

const ev = getEvents()
const realErrors = ev.exception.filter(e => !/favicon|404/.test(e.text))
console.log(`\nExcepciones JS: ${realErrors.length}`)
for (const e of realErrors.slice(0, 5)) console.log('  EXC', e.text, e.url, e.line)
const passed = results.filter(r => r.pass).length
console.log(`TOTAL-B2 ${passed}/${results.length} PASS`)
await close()
process.exit(passed === results.length && realErrors.length === 0 ? 0 : 1)
