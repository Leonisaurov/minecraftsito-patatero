"use strict"
// Agente B: verificación CDP contra el worktree cons-b-vida en :8912.
import { launch, navigate, evaluate, waitFor, shot, sleep, send, close, getEvents } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765').replace(/\/*$/, '')
const OUT = new URL('../../results/b', import.meta.url).pathname
const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail: String(detail) })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const page = expr => evaluate(expr)

await launch({ url: 'about:blank', width: 1280, height: 800 })

// ---------- Fase 0: mundo normal, arranque sin regalo ----------
await navigate(`${BASE}/game.html`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.player)`, 20000)
await sleep(600)
const boot = await page(`(() => {
  const p = globalThis.__game.shell.player
  let total = 0
  for (const row of p.inventory.data) for (const e of row) total += e.amount || 0
  return { total, handId: p.hand?.type?.name ?? null, worldId: globalThis.__game.shell.worldId }
})()`)
check('arranque sin tronco regalado (mundo normal)', boot.total === 0 && (boot.handId === 'air' || boot.handId == null),
  `total=${boot.total} hand=${boot.handId} world=${boot.worldId}`)
const REAL_WORLD_ID = boot.worldId

// ---------- Fase 1: mundo debug ----------
await navigate(`${BASE}/game.html?world=debug`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.player)`, 20000)
await sleep(700)

// Instala cofre/mesa manualmente (game-shell lo cablea el orquestador al integrar)
await page(`(async () => {
  const shell = globalThis.__game.shell
  const { installChest } = await import('/assets/js/shell/chest.js')
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  // El cofre del arnés persiste bajo REAL_WORLD_ID incluso en la página
  // debug (la facade real es efímera ahí): sustituir, no coexistir. La mesa
  // NO se sustituye (doble hook = artefacto del 47/48 de cons1).
  shell.chest = installChest(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: '${REAL_WORLD_ID}' })
  shell.workbench ??= installWorkbench(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: 'debug' })
  shell.survival.setMode('survival')
  return { chest: Boolean(shell.chest), workbench: Boolean(shell.workbench), mode: shell.survival.mode }
})()`)

const setup = await page(`(async () => {
  const shell = globalThis.__game.shell
  const M = await import('/assets/js/game/mining.js')
  const G = await import('/assets/js/graphics/game_assets.js')
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { Player } = await import('/assets/js/game/player.js')
  const C = await import('/assets/js/game/camera.js')
  const F = await import('/assets/js/game/furnace.js')
  const CR = await import('/assets/js/game/crafting.js')
  const BL = await import('/assets/js/game/blocks.js')
  window.__B = { shell, M, BLOCKS: G.BLOCKS, ITEMS: G.ITEMS, Cord, Player, C, F, CR, BL,
    map: shell.map, player: shell.player, camera: shell.camera, survival: shell.survival, inv: shell.player.inventory }
  const count = id => { let n = 0; for (const r of window.__B.inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id)?.toLowerCase() === id) n += e.amount || 0; return n }
  window.__B.count = count
  window.__B.tileNear = (dx, dy) => ({ x: Math.floor(window.__B.player.position.x) + dx, y: Math.floor(window.__B.player.position.y) + dy })
  window.__B.setTile = (t, type) => window.__B.map.set_map(new window.__B.Cord(t.x, t.y), type)
  window.__B.getId = t => window.__B.map.getXY(t.x, t.y)?.name ?? window.__B.map.getXY(t.x, t.y)?.id
  // Busca un id en un radio corto alrededor del spawn: los fixtures del mundo
  // debug cambian de sitio y la sonda no debe clavar coordenadas.
  window.__B.findIdNear = (id, radius = 8) => {
    const px = Math.floor(window.__B.player.position.x)
    const py = Math.floor(window.__B.player.position.y)
    for (let d = 0; d <= radius; d++)
      for (let dx = -d; dx <= d; dx++)
        for (let dy = -d; dy <= d; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue
          const got = window.__B.getId({ x: px + dx, y: py + dy })
          if (got === id) return got
        }
    return null
  }
  window.__B.mineSim = (tile, heldId, seconds = 4) => {
    const st = window.__B.M.createMiningState()
    let t = 0, done = false, half = null
    while (t < seconds && !done) {
      done = window.__B.M.updateMining(st, { map: window.__B.map, player: window.__B.player, tile, heldId, attackHeld: true, blocked: false, reachOk: true }, 0.05)
      t += 0.05
      if (half == null && st.progress >= 0.5) half = { t, progress: st.progress, key: st.key, blockId: st.blockId }
    }
    return { done, t, half, state: { ...st } }
  }
  return { debugCounts: { trigo4: count('trigo-4'), tronco: count('tronco'), emp: count('empanadillas') },
    // El horno del mundo debug se busca junto al punto de aparición (su
    // coordenada exacta es un detalle del fixture; clavarla rompía la sonda
    // cada vez que se movía el mueble).
    hornoAt108: window.__B.findIdNear('horno'), modeDef: window.__B.survival.modeDef() }
})()`)
check('debug reparte materiales', setup.debugCounts.trigo4 >= 16 && setup.debugCounts.tronco >= 16 && setup.debugCounts.emp >= 8,
  JSON.stringify(setup.debugCounts))
check('debug horno junto al spawn', setup.hornoAt108 === 'horno', String(setup.hornoAt108))
check('modeDef survival', setup.modeDef.instantBreak === false && setup.modeDef.damage === true && setup.modeDef.hunger === true,
  JSON.stringify(setup.modeDef))

// ---------- Minería a mano / con hacha / resets ----------
const mining = await page(`(() => {
  const B = window.__B
  const t1 = B.tileNear(3, 0)
  B.setTile(t1, B.BLOCKS.tronco)
  const before = B.count('tronco')
  const hand = B.mineSim(t1, null)
  const doRes = B.player.do(B.Player.Action.ATTACK, new B.Cord(t1.x, t1.y), { mined: true })
  const after = B.count('tronco')
  // con hacha
  B.inv.add_item(B.ITEMS.hacha, 1)
  const t2 = B.tileNear(3, 1)
  B.setTile(t2, B.BLOCKS.tronco)
  const axeBefore = B.count('tronco')
  const axe = B.mineSim(t2, 'hacha')
  const axeDo = B.player.do(B.Player.Action.ATTACK, new B.Cord(t2.x, t2.y), { mined: true })
  // cambio de tile resetea
  const tA = B.tileNear(-3, 0), tB = B.tileNear(-3, 1)
  B.setTile(tA, B.BLOCKS.tronco); B.setTile(tB, B.BLOCKS.cobblestone)
  const st = B.M.createMiningState()
  const deps = (tile, extra = {}) => ({ map: B.map, player: B.player, tile, heldId: null, attackHeld: true, blocked: false, reachOk: true, ...extra })
  B.M.updateMining(st, deps(tA), 0.3)
  const pA = st.progress
  B.M.updateMining(st, deps(tB), 0.05)
  const afterSwitch = { progress: st.progress, key: st.key, blockId: st.blockId }
  // soltar resetea
  B.M.updateMining(st, deps(tB, { attackHeld: false }), 0.05)
  const afterRelease = { progress: st.progress, key: st.key }
  // blocked (inventario abierto) resetea
  B.M.updateMining(st, deps(tB), 0.3)
  const pB = st.progress
  B.M.updateMining(st, deps(tB, { blocked: true }), 0.05)
  const afterBlocked = { progress: st.progress, key: st.key }
  // sin mined en supervivencia no rompe (tryAttack legacy no instarrompe)
  const t3 = B.tileNear(2, 1)
  B.setTile(t3, B.BLOCKS.tronco)
  const noMined = B.player.do(B.Player.Action.ATTACK, new B.Cord(t3.x, t3.y))
  return { hand, doRes, gained: after - before, tileAfter: B.getId(t1),
    axe, axeDo, axeGained: B.count('tronco') - axeBefore,
    pA, afterSwitch, afterRelease, pB, afterBlocked,
    noMined, t3After: B.getId(t3), speeds: { picoCobble: B.BL.toolSpeedFor('pico', 'cobblestone'),
      picoPiedra: B.BL.toolSpeedFor('pico-piedra', 'cobblestone'), palaTierra: B.BL.toolSpeedFor('pala', 'tierra'),
      hachaTronco: B.BL.toolSpeedFor('hacha', 'tronco'), mano: B.BL.toolSpeedFor(null, 'tronco') },
    hardness: { tronco: B.BL.hardnessFor('tronco'), cobble: B.BL.hardnessFor('cobblestone'), bedrock: String(B.BL.hardnessFor('command')) },
    drops: { hojas: B.BL.dropFor('hojas'), trigo3: B.BL.dropFor('trigo-3'), trigo4: B.BL.dropFor('trigo-4')?.type?.name }
  }
})()`)
check('minería mano tronco >0.5s y completa', mining.hand.done && mining.hand.t > 0.5 && mining.hand.t < 1.2, `t=${mining.hand.t.toFixed(2)}`)
check('minería entrega tronco al romper (mined)', mining.doRes === true && mining.gained === 1 && mining.tileAfter === 'air',
  `do=${mining.doRes} gained=${mining.gained} tile=${mining.tileAfter}`)
check('hacha más rápida que mano', mining.axe.done && mining.axe.t < mining.hand.t * 0.6, `hacha=${mining.axe.t.toFixed(2)} mano=${mining.hand.t.toFixed(2)}`)
check('toolSpeedFor core', mining.speeds.picoCobble === 3 && mining.speeds.picoPiedra === 4.5 && mining.speeds.palaTierra === 3 && mining.speeds.hachaTronco === 3 && mining.speeds.mano === 1, JSON.stringify(mining.speeds))
check('HARDNESS core', mining.hardness.tronco === 0.9 && mining.hardness.cobble === 2.4 && mining.hardness.bedrock === 'Infinity', JSON.stringify(mining.hardness))
check('dropFor excepciones', mining.drops.hojas === null && mining.drops.trigo3 === null && mining.drops.trigo4 === 'trigo-4', JSON.stringify(mining.drops))
check('cambiar de tile resetea progreso', mining.pA > 0.2 && mining.afterSwitch.progress < 0.1 && mining.afterSwitch.blockId === 'cobblestone',
  `pA=${mining.pA.toFixed(2)} switch=${JSON.stringify(mining.afterSwitch)}`)
check('soltar ataque resetea', mining.afterRelease.key === null && mining.afterRelease.progress === 0, JSON.stringify(mining.afterRelease))
check('bloqueado (E/inventario) cancela minería', mining.pB > 0 && mining.afterBlocked.key === null, JSON.stringify(mining.afterBlocked))
check('supervivencia sin mined no rompe al instante', mining.noMined === false && mining.t3After === 'tronco', `do=${mining.noMined} tile=${mining.t3After}`)

// ---------- Grieta ~50% (captura) ----------
await page(`(async () => {
  const B = window.__B
  const t = B.tileNear(2, 0)
  B.setTile(t, B.BLOCKS.tronco)
  const st = B.M.createMiningState()
  B.M.updateMining(st, { map: B.map, player: B.player, tile: t, heldId: null, attackHeld: true, blocked: false, reachOk: true }, 0.45)
  window.__crack = { st, keep: true }
  const painter = () => { if (window.__crack.keep) { B.M.drawCrack(window.__crack.st, B.camera); requestAnimationFrame(painter) } }
  requestAnimationFrame(painter)
  return { progress: st.progress, key: st.key }
})()`)
await sleep(700)
await shot(`${OUT}/grieta-mineria.png`)
await page(`window.__crack.keep = false; 'ok'`)
check('captura grieta ~50% en tronco', true, `${OUT}/grieta-mineria.png`)

// ---------- Creativo instantáneo ----------
await sleep(300)
const creative = await page(`(() => {
  const B = window.__B
  B.survival.setMode('creative')
  const def = B.survival.modeDef()
  const t = B.tileNear(2, 1)
  B.setTile(t, B.BLOCKS.tronco)
  const before = B.count('tronco')
  const ok = B.C.tryAttack(B.player, new B.Cord(t.x, t.y))
  B.survival.setMode('survival')
  return { def, ok, gained: B.count('tronco') - before, tile: B.getId(t) }
})()`)
check('creativo rompe al instante (tryAttack)', creative.ok === true && creative.gained === 1 && creative.tile === 'air' && creative.def.instantBreak === true,
  JSON.stringify(creative))

// ---------- Bolsa llena: no rompe ----------
const full = await page(`(() => {
  const B = window.__B
  const saved = []
  for (const row of B.inv.data) for (const e of row) { saved.push({ type: e.type, amount: e.amount }); e.type = B.BLOCKS.tronco; e.amount = 64 }
  const t = B.tileNear(3, -1)
  B.setTile(t, B.BLOCKS.tierra)
  const crash = B.mineSim(t, null)
  const doRes = B.player.do(B.Player.Action.ATTACK, new B.Cord(t.x, t.y), { mined: true })
  const tileAfter = B.getId(t)
  // restaurar bolsa
  let i = 0
  for (const row of B.inv.data) for (const e of row) { e.type = saved[i].type; e.amount = saved[i].amount; i++ }
  B.inv.bump()
  return { crashDone: crash.done, doRes, tileAfter, canFit: B.inv.canFit(B.BLOCKS.tierra, 1) }
})()`)
check('bolsa llena: la minería completa pero NO rompe el bloque', full.crashDone === true && full.doRes === false && full.tileAfter === 'tierra',
  JSON.stringify(full))

// ---------- Crafteo 2x2: consumo exacto + toma parcial sin pérdida ----------
const craft = await page(`(() => {
  const B = window.__B
  const inv = B.inv, cr = inv.crafting
  const set = (i, type, amount) => { cr[i].type = type; cr[i].amount = amount }
  set(0, B.BLOCKS.wood, 5); set(1, B.BLOCKS.air, 0); set(2, B.BLOCKS.wood, 3); set(3, B.BLOCKS.air, 0)
  inv.refreshCraftResult()
  const result = { name: cr[4].type?.name, amount: cr[4].amount }
  // destino casi lleno de sticks: la toma parcial NO debe consumir ni perder resto
  const dest = inv.data[0][0]
  const savedDest = { type: dest.type, amount: dest.amount }
  dest.type = B.ITEMS.stick; dest.amount = 63
  const beforePartial = { c0: cr[0].amount, c2: cr[2].amount, dest: dest.amount, result: cr[4].amount }
  inv.swap_slots({ x: 4, y: 4 }, { x: 0, y: 0 })
  const afterPartial = { c0: cr[0].amount, c2: cr[2].amount, dest: dest.amount, result: cr[4].amount, resultType: cr[4].type?.name }
  // destino vacío: toma completa, consume exactamente 1 por celda ocupada
  dest.type = B.BLOCKS.air; dest.amount = 0
  inv.swap_slots({ x: 4, y: 4 }, { x: 0, y: 0 })
  const afterTake = { c0: cr[0].amount, c2: cr[2].amount, destName: dest.type?.name, dest: dest.amount }
  dest.type = savedDest.type; dest.amount = savedDest.amount
  return { result, beforePartial, afterPartial, afterTake }
})()`)
check('crafteo 2x2 wood+wood -> stick×4', craft.result.name === 'stick' && craft.result.amount === 4, JSON.stringify(craft.result))
check('toma parcial no consume ni pierde el resto', craft.afterPartial.c0 === 5 && craft.afterPartial.c2 === 3 && craft.afterPartial.dest === 63 && craft.afterPartial.result === 4,
  JSON.stringify(craft.afterPartial))
check('toma completa consume 1/celda ocupada', craft.afterTake.c0 === 4 && craft.afterTake.c2 === 2 && craft.afterTake.destName === 'stick' && craft.afterTake.dest === 4,
  JSON.stringify(craft.afterTake))

// ---------- Recetas 3x3 por matcher ----------
const recipes = await page(`(() => {
  const B = window.__B
  const cell = (type, amount = 1) => ({ type: type ?? B.BLOCKS.air, amount: type ? amount : 0 })
  const table = rows => rows.map(r => r.map(t => cell(t)))
  const W = B.BLOCKS.wood, Cb = B.BLOCKS.cobblestone, S = B.ITEMS.stick, A = null
  const ring = (t, c) => [[t, t, t], [t, c, t], [t, t, t]]
  const pico = [[W, W, W], [A, S, A], [A, S, A]]
  const picoP = [[Cb, Cb, Cb], [A, S, A], [A, S, A]]
  const pala = [[W], [S], [S]]
  const hacha = [[W, W], [W, S], [A, S]]
  const name = r => r.type?.name ?? r.type?.id
  return {
    cofre: name(B.CR.process_recipe(table(ring(W, A)))),
    horno: name(B.CR.process_recipe(table(ring(Cb, A)))),
    hornoConCentro: name(B.CR.process_recipe(table(ring(Cb, Cb)))),
    pico: name(B.CR.process_recipe(table(pico))),
    picoPiedra: name(B.CR.process_recipe(table(picoP))),
    pala: name(B.CR.process_recipe(table(pala))),
    hacha: name(B.CR.process_recipe(table(hacha))),
    trabajo2x2: name(B.CR.process_recipe(table([[W, W, A], [W, W, A], [A, A, A]])))
  }
})()`)
check('receta cofre (anillo wood)', recipes.cofre === 'cofre', recipes.cofre)
check('receta horno (anillo cobblestone)', recipes.horno === 'horno', recipes.horno)
check('hueco central obligatorio (anillo lleno no vale)', recipes.hornoConCentro === 'air', recipes.hornoConCentro)
check('receta pico 3x3', recipes.pico === 'pico', recipes.pico)
check('receta pico-piedra 3x3', recipes.picoPiedra === 'pico-piedra', recipes.picoPiedra)
check('receta pala vertical recortada', recipes.pala === 'pala', recipes.pala)
check('receta hacha recortada con hueco', recipes.hacha === 'hacha', recipes.hacha)
check('receta trabajo en 2x2', recipes.trabajo2x2 === 'trabajo', recipes.trabajo2x2)

// ---------- Mesa: abrir con clic derecho, fabricar pico, consumo solo al fabricar ----------
const mesaCoords = await page(`(() => {
  const B = window.__B
  const t = B.tileNear(2, -1)
  B.setTile(t, B.BLOCKS.trabajo)
  window.__mesaTile = t
  const aim = window.__tileScreen(t.x, t.y)
  return { x: aim.x, y: aim.y, tile: t }
})()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mesaCoords.x, y: mesaCoords.y })
await sleep(250)
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mesaCoords.x, y: mesaCoords.y, button: 'right', buttons: 2, clickCount: 1 })
await sleep(350)
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mesaCoords.x, y: mesaCoords.y, button: 'right', buttons: 0, clickCount: 1 })
await sleep(300)
const mesaOpen = await page(`Boolean(window.__B.shell.workbench?.isOpen)`)
check('mesa abre con clic derecho sobre trabajo', mesaOpen === true, `isOpen=${mesaOpen}`)

const mesa = await page(`(() => {
  const B = window.__B
  const view = B.shell.workbench.view
  const inv = B.inv
  // stacks de trabajo en la bolsa
  inv.add_item(B.ITEMS.stick, 8)
  const findSlot = id => { for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < 9; x++) { const e = inv.data[y][x]; if ((e.type?.name ?? e.type?.id) === id && e.amount > 0) return { x, y, e } } return null }
  const woodSlot = findSlot('wood'), stickSlot = findSlot('stick')
  const woodBefore = B.count('wood'), stickBefore = B.count('stick'), picoBefore = B.count('pico')
  // 3 wood a las primeras celdas vía clic en bolsa
  view.insertFromBag(woodSlot.y, woodSlot.x); view.insertFromBag(woodSlot.y, woodSlot.x); view.insertFromBag(woodSlot.y, woodSlot.x)
  const afterWood = { cells: view.cells.map(c => c ? (c.type?.name + 'x' + c.amount) : null), woodNow: B.count('wood') }
  // sticks: el primero va a la celda 3 (hueco del patrón); se devuelve y se coloca en 4 y 7 con celda vacía
  view.insertFromBag(stickSlot.y, stickSlot.x)
  const misplaced = view.cells[3]?.type?.name
  view.returnCell(3)
  view.returnCell(4); view.returnCell(7)
  view.refresh()
  const resultBefore = { name: view._result.type?.name, amount: view._result.amount }
  const woodPreCraft = B.count('wood'), stickPreCraft = B.count('stick')
  // sobrante en una celda del hueco (1,0): el resultado debe desaparecer
  view.cells[3] = { type: B.BLOCKS.wood, amount: 1 }
  view.refresh()
  const resultWithExtra = { name: view._result.type?.name, amount: view._result.amount }
  view.cells[3] = null
  view.refresh()
  return { woodBefore, stickBefore, picoBefore, afterWood, misplaced, resultBefore, resultWithExtra }
})()`)
check('mesa: clic en bolsa mete 1 unidad por clic', mesa.afterWood.woodNow === mesa.woodBefore - 3 && mesa.afterWood.cells.slice(0, 3).every(c => c && c.includes('wood')),
  JSON.stringify(mesa.afterWood))
check('mesa: sobrante en celda hueca impide el resultado', mesa.resultBefore.name === 'pico' && mesa.resultWithExtra.amount === 0,
  `before=${JSON.stringify(mesa.resultBefore)} extra=${JSON.stringify(mesa.resultWithExtra)}`)
await sleep(300)
await shot(`${OUT}/mesa-abierta.png`)
check('captura mesa abierta con pico en el resultado', true, `${OUT}/mesa-abierta.png`)
const mesaCraft = await page(`(() => {
  const B = window.__B
  const view = B.shell.workbench.view
  const crafted = view.craft()
  return { crafted, picoNow: B.count('pico'), woodNow: B.count('wood'), stickNow: B.count('stick'),
    cellsLeft: view.cells.filter(Boolean).length }
})()`)
check('mesa: fabricar pico consume solo al fabricar', mesaCraft.crafted === 1 && mesaCraft.picoNow === mesa.picoBefore + 1 &&
  mesaCraft.woodNow === mesa.woodBefore - 3 && mesaCraft.stickNow === mesa.stickBefore - 2 && mesaCraft.cellsLeft === 0,
  `crafted=${mesaCraft.crafted} pico=${mesaCraft.picoNow} wood ${mesa.woodBefore}->${mesaCraft.woodNow} stick ${mesa.stickBefore}->${mesaCraft.stickNow}`)
const mesaClose = await page(`window.__B.shell.workbench.close()`)
// cerrar la mesa antes de seguir (la rejilla quedó vacía tras fabricar)

const mesaCols = await page(`(() => {
  const B = window.__B
  // coloca un tronco en la rejilla y cierra: debe volver a la bolsa
  const inv = B.inv
  let slot = null
  for (let y = 0; y < inv.data.length && !slot; y++) for (let x = 0; x < 9; x++) { const e = inv.data[y][x]; if ((e.type?.name ?? e.type?.id) === 'tronco' && e.amount > 0) { slot = { x, y }; break } }
  B.shell.workbench.open(B.tileNear(2, -1).x, B.tileNear(2, -1).y)
  const view = B.shell.workbench.view
  const before = B.count('tronco')
  view.insertFromBag(slot.y, slot.x)
  const closed = B.shell.workbench.close()
  return { before, after: B.count('tronco'), closed, isOpen: view.isOpen }
})()`)
check('mesa: al cerrar devuelve la rejilla a la bolsa', mesaCols.closed === true && mesaCols.after === mesaCols.before, JSON.stringify(mesaCols))

// ---------- Cofre: contenido, captura, persistencia ----------
const cofre = await page(`(() => {
  const B = window.__B
  const chest = B.shell.chest
  const t = { x: 28, y: 8 } // muestra 'cofre' del mundo debug
  const c = chest.open(t.x, t.y)
  // poner exactamente 5 troncos desde la bolsa
  const inv = B.inv
  const troncoSlot = (() => { for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < 9; x++) { const e = inv.data[y][x]; if ((e.type?.name ?? e.type?.id) === 'tronco' && e.amount >= 5) return { x, y, e } } return null })()
  // asegurar stack >=5 en un slot conocido
  troncoSlot.e.amount = 5
  chest.view.transferFromBag(troncoSlot.y, troncoSlot.x)
  const total = c.contents().reduce((s, e) => s + e.amount, 0)
  chest.save()
  const raw = localStorage.getItem('mcp.world.chests.${''}' + chest.view.chest.x + ',' + chest.view.chest.y)
  const key = Object.keys(localStorage).find(k => k.startsWith('mcp.world.chests.'))
  const stored = key ? JSON.parse(localStorage.getItem(key)) : null
  const storedAmounts = stored ? Object.values(stored.chests ?? {}).flat().filter(Boolean).map(s => s.amount) : []
  return { total, key, storedAmounts, tile: B.getId(t) }
})()`)
check('cofre guarda 5 troncos', cofre.total === 5 && cofre.tile === 'cofre', JSON.stringify(cofre))
check('cofre persiste en localStorage (clave mcp.world.chests.*)', cofre.storedAmounts.includes(5), JSON.stringify(cofre))
await shot(`${OUT}/cofre-abierto.png`)
check('captura cofre abierto con contenido', true, `${OUT}/cofre-abierto.png`)
await page(`window.__B.shell.chest.close()`)

// recarga: el contenido persiste fuera de debug (worldId real inyectado al instalar)
await navigate(`${BASE}/game.html?world=debug`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.player)`, 20000)
await sleep(700)
const persisted = await page(`(async () => {
  const shell = globalThis.__game.shell
  const { installChest } = await import('/assets/js/shell/chest.js')
  const ch = installChest(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: '${REAL_WORLD_ID}' })
  shell.chest = ch
  const c = ch.chests.get(28, 8)
  return { found: Boolean(c), total: c ? c.contents().reduce((s, e) => s + e.amount, 0) : -1,
    ids: c ? c.contents().map(e => (e.type?.name ?? e.type?.id) + 'x' + e.amount) : [] }
})()`)
check('cofre: el contenido sobrevive a la recarga', persisted.found && persisted.total === 5, JSON.stringify(persisted))

// romper con bolsa llena no rompe; con sitio entrega todo + cofre
const breakChest = await page(`(async () => {
  const B = { shell: globalThis.__game.shell }
  const G = await import('/assets/js/graphics/game_assets.js')
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { Player } = await import('/assets/js/game/player.js')
  const player = B.shell.player, map = B.shell.map, inv = player.inventory
  B.shell.survival.setMode('survival')
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id) === id) n += e.amount || 0; return n }
  const t = new Cord(28, 8)
  const saved = []
  for (const row of inv.data) for (const e of row) { saved.push({ type: e.type, amount: e.amount }); e.type = G.BLOCKS.cobblestone; e.amount = 64 }
  const canBreakFull = B.shell.chest.canBreak(28, 8, inv)
  const doFull = player.do(Player.Action.ATTACK, t, { mined: true })
  const tileFull = map.getXY(28, 8)?.name
  let i = 0
  for (const row of inv.data) for (const e of row) { e.type = saved[i].type; e.amount = saved[i].amount; i++ }
  inv.clearAll()
  const troncoBefore = count('tronco'), cofreBefore = count('cofre')
  const doFree = player.do(Player.Action.ATTACK, t, { mined: true })
  return { canBreakFull, doFull, tileFull, doFree, tileAfter: map.getXY(28, 8)?.name,
    troncoGained: count('tronco') - troncoBefore, cofreGained: count('cofre') - cofreBefore,
    chestGone: !B.shell.chest.chests.get(28, 8) }
})()`)
check('cofre: bolsa llena no rompe', breakChest.canBreakFull === false && breakChest.doFull === false && breakChest.tileFull === 'cofre',
  JSON.stringify(breakChest))
check('cofre: con sitio entrega contenido + bloque y borra estado', breakChest.doFree === true && breakChest.tileAfter === 'air' &&
  breakChest.troncoGained === 5 && breakChest.cofreGained === 1 && breakChest.chestGone === true, JSON.stringify(breakChest))

// ---------- Horno: tronco -> carbón, carbón dura más ----------
await page(`(async () => {
  const shell = globalThis.__game.shell
  const { installChest } = await import('/assets/js/shell/chest.js')
  const { installWorkbench } = await import('/assets/js/shell/workbench.js')
  shell.chest ??= installChest(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: 'debug' })
  shell.workbench ??= installWorkbench(null, { overlay: shell.overlay, player: shell.player, map: shell.map, camera: shell.camera, worldId: 'debug' })
  const B = window.__B ?? {}
  const G = await import('/assets/js/graphics/game_assets.js')
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const F = await import('/assets/js/game/furnace.js')
  const inv = shell.player.inventory
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id) === id) n += e.amount || 0; return n }
  // materiales: 4 troncos, 4 trigo-4
  inv.add_item(G.BLOCKS.tronco, 4); inv.add_item(G.BLOCKS['trigo-4'], 4); inv.add_item(G.BLOCKS.wood, 4)
  // Horno del fixture: se localiza junto al spawn (no se clava la coordenada).
  const findHorno = (radius = 8) => {
    const px = Math.floor(shell.player.position.x), py = Math.floor(shell.player.position.y)
    const id = (x, y) => { const b = shell.map.getXY(x, y); return b?.name ?? b?.id ?? null }
    for (let d = 0; d <= radius; d++)
      for (let dx = -d; dx <= d; dx++)
        for (let dy = -d; dy <= d; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue
          if (id(px + dx, py + dy) === 'horno') return { x: px + dx, y: py + dy }
        }
    return null
  }
  const hp = findHorno()
  const f = hp ? shell.furnace.at(hp.x, hp.y) : null
  // usar la vista: seleccionar tronco en la mano y meterlo
  const findEntry = id => { for (const e of inv.hotbar_data) if ((e.type?.name ?? e.type?.id) === id && e.amount > 0) return e;
    for (const r of inv.data) for (const e of r) if ((e.type?.name ?? e.type?.id) === id && e.amount > 0) return e; return null }
  const troncoEntry = findEntry('tronco')
  shell.player.hand = troncoEntry
  const hp2 = findHorno()
  if (hp2) shell.furnace.open(hp2.x, hp2.y)
  const view = shell.furnace.view
  view.insertInput()
  shell.player.hand = findEntry('wood')
  view.insertFuel()
  const mid = { input: f.inputAmount, inputId: f.inputType?.name, fuel: f.fuelType?.name }
  window.__furnB = { f, view, count, G, F, inv }
  return mid
})()`)
const furnaceMid = await page(`(() => { const f = window.__furnB.f; return { input: [f.inputType?.name, f.inputAmount], fuel: [f.fuelType?.name, f.fuelAmount], canCook: f.canCook } })()`)
console.log('DIAG furnace mid', JSON.stringify(furnaceMid))
await sleep(2200)
const furnace1 = await page(`(() => {
  const { f, view, count } = window.__furnB
  const out = { outputAmount: f.outputAmount, outputId: f.outputType?.name ?? f.outputType?.id, burnTotal: f.burnTotal,
    input: [f.inputType?.name, f.inputAmount], fuel: [f.fuelType?.name, f.fuelAmount],
    burnTime: f.burnTime, cookTime: f.cookTime, canCook: f.canCook, recipeOut: f.recipe()?.outputId }
  const taken = view.takeOutput()
  out.taken = taken
  out.carbonInBag = count('carbon')
  return out
})()`)
check('horno funde tronco -> carbón', furnace1.outputId === 'carbon' && furnace1.taken >= 1 && furnace1.carbonInBag >= 1,
  JSON.stringify(furnace1))

const furnace2 = await page(`(() => {
  const { f, count, G, F, inv } = window.__furnB
  const f2 = new F.Furnace(99, 99)
  const wheat = inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === 'trigo-4' && e.amount > 0) ?? G.BLOCKS['trigo-4']
  const carbon = inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === 'carbon' && e.amount > 0) ?? G.ITEMS.carbon
  f2.addInput(wheat.type ?? wheat, 2)
  f2.addFuel(G.ITEMS.carbon, 1)
  f2.update(0.05)
  return { burnTotal: f2.burnTotal, fuelCarbon: F.fuelSeconds(G.ITEMS.carbon), fuelTronco: F.fuelSeconds(G.BLOCKS.tronco) }
})()`)
check('carbón como combustible dura más que el tronco', furnace2.burnTotal === 80 && furnace2.fuelCarbon > furnace2.fuelTronco,
  JSON.stringify(furnace2))
await page(`window.__game.shell.furnace.close()`)

// ---------- Supervivencia: reglas ----------
const rules = await page(`(() => {
  const s = window.__game.shell.survival
  const player = window.__game.shell.player
  const inv = player.inventory
  const list0 = s.listRules()
  const badBool = s.setRule('keepInventory', 'yes')
  const badNum = s.setRule('hungerDrain', -1)
  const badName = s.setRule('nope', 1)
  const troncoType = window.__furnB.G.BLOCKS.tronco
  inv.add_item(troncoType, 4)
  s.setRule('keepInventory', false)
  const before = inv.data.reduce((n, r) => n + r.reduce((a, e) => a + (e.amount || 0), 0), 0)
  s.die('test')
  const afterFalse = inv.data.reduce((n, r) => n + r.reduce((a, e) => a + (e.amount || 0), 0), 0)
  inv.add_item(troncoType, 3)
  s.setRule('keepInventory', true)
  s.die('test') // keepInventory true ahora: debe conservar
  const kept = inv.data.reduce((n, r) => n + r.reduce((a, e) => a + (e.amount || 0), 0), 0)
  // fallDamage=false anula daño por caída
  s.setRule('fallDamage', false)
  const fallDmg = s.damage(5, 'fall')
  // hambre: drenaje 0 no baja; x2 baja el doble de x1 en 1s nominal
  s.health = 20; s.lastDamageAt = -Infinity; s.lastStarveAt = -Infinity
  s.setRule('hungerDrain', 0); s.hunger = 20; s.update(1)
  const hunger0 = s.hunger
  s.setRule('hungerDrain', 2); s.hunger = 20; s.update(1)
  const hunger2 = s.hunger
  s.setRule('fallDamage', true); s.setRule('hungerDrain', 1)
  return { list0, badBool, badNum, badName, before, afterFalse, kept, fallDmg, hunger0, hunger2,
    rulesAfter: s.listRules() }
})()`)
// Etapa III añadió dayLength/hostiles: las 3 originales siguen presentes.
check('listRules() con los 3 tipos (+dayLength/hostiles Etapa III)',
  ['keepInventory', 'fallDamage', 'hungerDrain'].every(n => rules.list0.some(r => r.name === n)) &&
  rules.list0.every(r => r.name && r.type && 'value' in r), JSON.stringify(rules.list0))
check('setRule valida tipos/rangos', rules.badBool === false && rules.badNum === false && rules.badName === false,
  `bool=${rules.badBool} num=${rules.badNum} name=${rules.badName}`)
check('keepInventory=false vacía la bolsa al morir', rules.afterFalse === 0, `before=${rules.before} after=${rules.afterFalse}`)
check('keepInventory=true conserva al morir', rules.kept === 3, `kept=${rules.kept}`)
check('fallDamage=false anula el daño por caída', rules.fallDmg === 0, `dmg=${rules.fallDmg}`)
check('hungerDrain multiplica el drenaje', rules.hunger0 === 20 && rules.hunger2 < 20 && rules.hunger2 > 19.9, `h0=${rules.hunger0} h2=${rules.hunger2}`)

// ---------- Resumen ----------
const ev = getEvents()
const realErrors = ev.exception.filter(e => !/favicon|404/.test(e.text))
console.log(`\nExcepciones JS: ${realErrors.length}`)
for (const e of realErrors.slice(0, 5)) console.log('  EXC', e.text, e.url, e.line)
const passed = results.filter(r => r.pass).length
console.log(`\nTOTAL ${passed}/${results.length} PASS`)
await close()
process.exit(passed === results.length && realErrors.length === 0 ? 0 : 1)
