"use strict"
// Frente B (Etapa V.6): construcción y minería con ratón/teclado REALES.
// Cubre lo que el brief pedía y no existía: los cinco estados del indicador,
// colocación continuada, rechazo de posición inválida, minería, y que abrir un
// cofre NO mine ni coloque encima.
//
// Uso: node tests/browser/consolidation/v6-build-probe.mjs [http://127.0.0.1:8765/]
import { launch, navigate, evaluate, waitFor, sleep, send, shot, close } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765').replace(/\/*$/, '')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + String(detail).slice(0, 320) : ''}`)
  ok ? pass++ : fail++
}
const page = expr => evaluate(expr)

const mouse = (type, x, y, button = 'left') => send('Input.dispatchMouseEvent', {
  type, x: Math.round(x), y: Math.round(y), button,
  buttons: type === 'mousePressed' ? (button === 'right' ? 2 : 1) : 0, clickCount: 1,
})

const idAt = (x, y) => page(`(() => { const b = window.__game.shell.map.getXY(${Math.floor(x)}, ${Math.floor(y)})
  return b?.name ?? b?.id ?? null })()`)

const pos = () => page(`(() => ({ x: window.__game.shell.player.position.x,
  y: window.__game.shell.player.position.y }))()`)

const count = id => page(`(() => { const inv = window.__game.shell.player.inventory
  let n = 0
  for (const row of inv.data) for (const e of row)
    if ((e?.type?.name ?? e?.type?.id) === ${JSON.stringify(id)}) n += e.amount || 0
  return n })()`)

const selectId = id => page(`(() => { const inv = window.__game.shell.player.inventory
  for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
    const e = inv.data[y][x]
    if (e && e.amount > 0 && (e.type?.name ?? e.type?.id) === ${JSON.stringify(id)}) {
      window.__game.shell.player.selected_slot = y * 9 + x; return true } }
  return false })()`)

const handId = () => page(`window.__game.shell.player.hand?.type?.name ?? null`)

/**
 * Apunta a una tesela como un jugador y devuelve el modo del indicador.
 * OJO: `tileAt` recorta la selección a la caja de alcance del jugador
 * (pcx±2, py -2.5/+3) como asistencia de puntería, así que fuera de esa caja
 * la selección NO es la tesela pedida. Se devuelve también cuál quedó.
 */
async function aim(x, y, tries = 8) {
  const tx = Math.floor(x), ty = Math.floor(y)
  for (let i = 0; i < tries; i++) {
    const pt = await page(`window.__tileScreen(${tx}, ${ty})`)
    await mouse('mouseMoved', pt.x, pt.y)
    await sleep(180)
    const sel = await page(`(() => { const s = window.__game.shell.camera.selected_tile
      return s ? { x: s.x, y: s.y } : null })()`)
    if (sel && Math.abs(sel.x - tx) <= 2 && Math.abs(sel.y - ty) <= 3) {
      await sleep(140)
      return await page(`(() => ({ mode: window.__game.shell.camera.__selectionMode ?? null,
        sel: (s => s ? { x: s.x, y: s.y } : null)(window.__game.shell.camera.selected_tile) }))()`)
    }
  }
  return null
}

async function rightClickTile(x, y) {
  const pt = await page(`window.__tileScreen(${Math.floor(x)}, ${Math.floor(y)})`)
  await mouse('mouseMoved', pt.x, pt.y)
  await sleep(250)
  const sel = await page(`(() => { const s = window.__game.shell.camera.selected_tile
    return s ? { x: s.x, y: s.y } : null })()`)
  if (!sel || sel.x !== Math.floor(x) || sel.y !== Math.floor(y))
    return { placed: false, reason: 'no-aim', sel }
  await mouse('mousePressed', pt.x, pt.y, 'right')
  await sleep(130)
  await mouse('mouseReleased', pt.x, pt.y, 'right')
  await sleep(380)
  return { placed: true }
}

/** Primera tesela de aire dentro del alcance y sin solapar el cuerpo. */
const freeTile = (dxFrom = -2, dxTo = 2) => page(`(() => {
  const sh = window.__game.shell, p = sh.player.position
  const idAt = (x, y) => { const b = sh.map.getXY(x, y); return b?.name ?? b?.id ?? null }
  const empty = id => !id || id === 'air' || id === 'agua'
  for (let dy = -1; dy <= 2; dy++) for (let dx = ${dxFrom}; dx <= ${dxTo}; dx++) {
    const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy
    if (!empty(idAt(x, y))) continue
    if (!empty(idAt(x, y - 1))) return { x, y }
  }
  return null })()`)

await launch({ url: 'about:blank', width: 1280, height: 720 })
try {
  await navigate(`${BASE}/game.html?world=debug`)
  await waitFor('Boolean(globalThis.__game?.shell?.camera)', 25000)
  await sleep(1100)
  const p0 = await pos()

  // ranura vacía (mano vacía) para el estado "seleccionable"
  await page(`(() => { const inv = window.__game.shell.player.inventory
    for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
      const e = inv.data[y][x]
      if (!e || !e.amount || !e.type || e.type.name === 'air') {
        window.__game.shell.player.selected_slot = y * 9 + x; return true } }
    return false })()`)

  // ---------- 1. Estados del indicador ----------
  const floorTile = { x: Math.floor(p0.x), y: Math.floor(p0.y) - 1 }
  const modeSelect = await aim(floorTile.x, floorTile.y)
  check('indicador: bloque seleccionable (mano vacía sobre sólido)', modeSelect?.mode === 'select',
    `aim=${JSON.stringify(modeSelect)} mano=${await handId()}`)

  // (b) colocación válida con bloque en mano
  const hasStone = await selectId('cobblestone')
  const airTile = await freeTile(-2, 2)
  const modeValid = await aim(airTile.x, airTile.y)
  check('indicador: posición válida de colocación (cian)', modeValid?.mode === 'valid',
    `aim=${JSON.stringify(modeValid)} tile=${JSON.stringify(airTile)} mano=${await handId()} stone=${hasStone}`)

  // (c) fuera de alcance: tesela visible pero a >2.5 del centro del jugador
  // La caja de puntería recorta x a ±2 (siempre dentro de 2.5), pero y llega a
  // +3: ahí sí se puede apuntar más lejos que el alcance real.
  const farTile = await page(`(() => { const sh = window.__game.shell, p = sh.player.position
    const idAt = (x, y) => { const b = sh.map.getXY(x, y); return b?.name ?? b?.id ?? null }
    for (let x = Math.floor(p.x) - 2; x <= Math.floor(p.x) + 2; x++) {
      const y = Math.floor(p.y) + 3
      if (idAt(x, y) && idAt(x, y) !== 'air') return { x, y } }
    return null })()`)
  const modeFar = farTile ? await aim(farTile.x, farTile.y) : null
  check('indicador: objetivo fuera de alcance (discontinuo)', modeFar?.mode === 'out-of-reach',
    `aim=${JSON.stringify(modeFar)} tile=${JSON.stringify(farTile)}`)

  // (d) inválido: bloque en mano apuntando al propio cuerpo
  const bodyTile = { x: Math.floor(p0.x), y: Math.floor(p0.y) + 1 }
  const modeInvalid = await aim(bodyTile.x, bodyTile.y)
  check('indicador: posición inválida (rojo discontinuo) al apuntar al cuerpo',
    modeInvalid?.mode === 'invalid', `aim=${JSON.stringify(modeInvalid)} cuerpo=${JSON.stringify(bodyTile)}`)

  // ---------- 2. Colocar un cofre cerca y comprobar el estado interactuable ----------
  await selectId('cofre')
  const chestSpot = await freeTile(-2, 2)
  await rightClickTile(chestSpot.x, chestSpot.y)
  const chestPlaced = (await idAt(chestSpot.x, chestSpot.y)) === 'cofre'
  check('interacción: el cofre se coloca con clic derecho', chestPlaced,
    `tile=${JSON.stringify(chestSpot)} id=${await idAt(chestSpot.x, chestSpot.y)}`)

  await selectId('cobblestone')
  const modeInteract = await aim(chestSpot.x, chestSpot.y)
  check('indicador: objeto interactuable (ámbar) con bloque en mano', modeInteract?.mode === 'interact',
    `aim=${JSON.stringify(modeInteract)}`)

  const stoneBefore = await count('cobblestone')
  const chestBefore = await idAt(chestSpot.x, chestSpot.y)
  await rightClickTile(chestSpot.x, chestSpot.y)
  const chestOpen = await page(`Boolean(window.__game.shell.chest?.isOpen)`)
  const after = { chest: await idAt(chestSpot.x, chestSpot.y), stone: await count('cobblestone') }
  check('cofre: el clic derecho lo abre sin minar ni colocar encima',
    after.chest === chestBefore && after.stone === stoneBefore && chestOpen,
    JSON.stringify({ chestBefore, after, chestOpen }))
  await page(`(() => { window.__game.shell.chest?.close?.(); return true })()`)
  await sleep(300)

  // ---------- 3. Construcción continuada ----------
  await selectId('cobblestone')
  const start = await count('cobblestone')
  let placed = 0
  for (let i = 0; i < 20; i++) {
    const spot = await freeTile(-2, 2)
    if (!spot) { console.log(`DIAG construccion ${i}: sin hueco`); break }
    const r = await rightClickTile(spot.x, spot.y)
    const got = await idAt(spot.x, spot.y)
    if (got === 'cobblestone') placed++
    else console.log(`DIAG construccion ${i}: spot=${JSON.stringify(spot)} r=${JSON.stringify(r)} got=${got} blocking=${await page(`window.__game.isUiBlocking()`)}`)
  }
  const left = await count('cobblestone')
  check('construcción: 16+ colocaciones seguidas con clic derecho', placed >= 16,
    `colocados=${placed} stock ${start}→${left}`)
  check('construcción: el stock baja exactamente lo colocado', start - left === placed,
    `${start} - ${left} = ${start - left} vs ${placed}`)
  await shot('/data/home/Develop/.tmp/v6/o/build-colocacion.png')

  // ---------- 4. Minería: mano vs pico ----------
  async function mineMs(tile, toolId) {
    if (toolId) await selectId(toolId)
    const pt = await page(`window.__tileScreen(${Math.floor(tile.x)}, ${Math.floor(tile.y)})`)
    await mouse('mouseMoved', pt.x, pt.y)
    await sleep(200)
    const t0 = Date.now()
    await mouse('mousePressed', pt.x, pt.y)
    let ok = false
    for (let i = 0; i < 160; i++) {
      await sleep(50)
      const id = await idAt(tile.x, tile.y)
      if (id === 'air' || id === null) { ok = true; break }
    }
    await mouse('mouseReleased', pt.x, pt.y).catch(() => {})
    return { ok, ms: Date.now() - t0 }
  }
  const targetA = await freeTile(-2, 2)
  await selectId('cobblestone')
  await rightClickTile(targetA.x, targetA.y)
  const blockA = await idAt(targetA.x, targetA.y)
  const hand = blockA === 'cobblestone' ? await mineMs(targetA, null) : { ok: false, ms: null }
  check('minería: la mano rompe un bloque de piedra', hand.ok, JSON.stringify({ blockA, ...hand }))

  const targetB = await freeTile(-2, 2)
  await selectId('cobblestone')
  await rightClickTile(targetB.x, targetB.y)
  const pico = (await idAt(targetB.x, targetB.y)) === 'cobblestone' ? await mineMs(targetB, 'pico') : null
  check('minería: el pico de madera también rompe piedra', !!pico?.ok, JSON.stringify(pico))

  // ---------- 5. Pistas contextuales ----------
  const hints = await page(`(() => { const h = window.__game.shell.hints
    return h ? { enabled: h.enabled, seen: h.seen().length, visible: h.isVisible } : null })()`)
  check('pistas: host instalado y activo', !!hints && hints.enabled === true, JSON.stringify(hints))
  const toggled = await page(`(() => { const h = window.__game.shell.hints
    h.setEnabled(false)
    const off = { enabled: h.enabled, visible: h.isVisible }
    h.setEnabled(true)
    return { off, on: h.enabled } })()`)
  check('pistas: se desactivan y reactivan sin tocar la modalidad',
    toggled.off.enabled === false && toggled.off.visible === false && toggled.on === true,
    JSON.stringify(toggled))
  const noBlock = await page(`window.__game.isUiBlocking?.() ?? null`)
  check('pistas: no bloquean el mundo (isUiBlocking sigue falso)', noBlock === false, `blocking=${noBlock}`)

  const errors = await page(`(() => (globalThis.__pageErrors ?? []).length)()`).catch(() => null)
  check('sin excepciones JS durante toda la interacción', errors === null || errors === 0, `errors=${errors}`)
} finally {
  await close()
}

console.log(`\nTOTAL-BUILD-V6 ${pass}/${pass + fail} PASS · FAIL=${fail}`)
process.exit(fail === 0 ? 0 : 1)
