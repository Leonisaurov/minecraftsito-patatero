"use strict"
// Agente B (cons2): progresión completa desde cero en mundo REAL nuevo.
// Sin ?world=debug y sin comandos de dar: el perfil CDP es nuevo en cada
// corrida (localStorage limpio) y el mundo se crea solo al entrar.
// Método honesto: minar/colocar/abrir menús/caminar con ratón y teclado
// CDP reales (Input.dispatchMouseEvent/KeyEvent mantenidos y polling, sin
// sleeps cortos: el dt-clamp headless puede estirar el tiempo de juego).
// Las transferencias dentro de menús usan los mismos handlers que invoca
// la UI (insertFromBag/returnCell/craft de WorkbenchView, Furnace.add* con
// consume de 1 unidad, transferFromBag de ChestView) vía evaluate, como en
// verify-b/b2/b3; el crafteo personal 2x2 sí va con clics reales de ratón
// sobre los slots (InventoryView.slotPos). Al final incluye la fase de
// ciclo de vida (mod-off, seams de efectos, stash huérfano) con asserts
// dirigidos. Capturas en tests/results/progression/*.png (no commitear).
import { launch, navigate, evaluate, waitFor, shot, sleep, send, key, close, getEvents, tempProfile } from '../../lib/cdp.mjs'
import { mkdir } from 'node:fs/promises'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8922').replace(/\/*$/, '')
const OUT = new URL('../../results/progression/', import.meta.url).pathname
await mkdir(OUT, { recursive: true })

const results = []
const timings = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const page = expr => evaluate(expr)
const idName = t => (t?.name ?? t?.id ?? null)

async function waitUntil(fn, timeoutMs = 30000, label = '') {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    try { last = await fn(); if (last) return last } catch (e) { last = e?.message }
    await sleep(200)
  }
  throw new Error(`waitUntil timeout (${timeoutMs}ms) ${label}: ${last}`)
}

// ---------- ratón/teclado CDP ----------
const mouse = (type, x, y, button = 'left') => send('Input.dispatchMouseEvent', {
  type, x: Math.round(x), y: Math.round(y), button,
  buttons: type === 'mousePressed' ? (button === 'right' ? 2 : 1) : 0, clickCount: 1,
})
const keyDownRaw = k => send('Input.dispatchKeyEvent', {
  type: 'keyDown', key: k, code: k === ' ' ? 'Space' : `Key${k.toUpperCase()}`,
  windowsVirtualKeyCode: k === ' ' ? 32 : k.toUpperCase().charCodeAt(0),
  nativeVirtualKeyCode: k === ' ' ? 32 : k.toUpperCase().charCodeAt(0),
})
const keyUpRaw = k => send('Input.dispatchKeyEvent', {
  type: 'keyUp', key: k, code: k === ' ' ? 'Space' : `Key${k.toUpperCase()}`,
  windowsVirtualKeyCode: k === ' ' ? 32 : k.toUpperCase().charCodeAt(0),
  nativeVirtualKeyCode: k === ' ' ? 32 : k.toUpperCase().charCodeAt(0),
})
const tapSpace = async () => { await keyDownRaw(' '); await sleep(60); await keyUpRaw(' '); await sleep(120) }
const snap = async f => {
  await sleep(400)
  try { await shot(f) } catch (e) {
    console.log(`DIAG captura falló ${f}: ${e.message}; reintento`)
    try { await sleep(600); await shot(f) } catch (e2) { console.log(`DIAG captura fallida ${f}: ${e2.message}`) }
  }
}

/** Posición de pantalla de un tile, inversa de Camera.tileAt. Espera a que
 *  la cámara se asiente sobre el jugador (tras caminar puede ir rezagada) y
 *  reintenta si el tile seleccionado no coincide: tileAt usa la posición de
 *  la cámara de ESE frame, así que un cálculo con cámara en movimiento falla. */
async function mouseTile(tile) {
  // Etapa V: cerrar vistas que un habitante pudiera haber abierto (el
  // diálogo bloquea el mundo y congela la mira).
  await page(`(() => { for (const v of window.__P.shell.overlay?.views ?? [])
    if (v?.isOpen && typeof v.hide === 'function') v.hide()
    return true })()`).catch(() => {})
  await waitUntil(() => page(`(() => { const c = window.__P.camera, p = window.__P.player.position
    return Math.abs(c.position.x - p.x) < 0.08 && Math.abs(c.position.y - p.y) < 0.08 })()`),
    15000, 'cámara asentada').catch(() => {})
  let lastPos = null
  for (let attempt = 0; attempt < 10; attempt++) {
    // La cámara puede ir rezagada tras caminar (dt clamp en CI lento):
    // reesperar asentamiento antes de recalcular la posición en pantalla.
    await waitUntil(() => page(`(() => { const c = window.__P.camera, p = window.__P.player.position
      return Math.abs(c.position.x - p.x) < 0.08 && Math.abs(c.position.y - p.y) < 0.08 })()`),
      6000, 'cámara asentada (reintento)').catch(() => {})
    const pos = await page(`(() => {
      const cam = window.__P.camera
      return window.__tileScreen(${Math.floor(tile.x)}, ${Math.floor(tile.y)})
    })()`)
    lastPos = pos
    await mouse('mouseMoved', pos.x, pos.y)
    await sleep(350)
    const sel = await page(`(() => { const s = window.__P.camera.selected_tile
      return { x: s.x, y: s.y } })()`)
    if (sel.x === Math.floor(tile.x) && sel.y === Math.floor(tile.y))
      return pos
  }
  throw new Error(`mouseTile: selected_tile no es ${tile.x},${tile.y} pt=${JSON.stringify(lastPos)}`)
}

/** Mantiene el botón izquierdo hasta que el tile deja de existir. */
async function mineTile(tile, timeoutMs = 45000) {
  const pos = await mouseTile(tile)
  const t0 = Date.now()
  let ok = false
  await mouse('mousePressed', pos.x, pos.y)
  try {
    await waitUntil(async () => {
      const id = idName(await page(`window.__P.idAt(${tile.x}, ${tile.y})`))
      return id === 'air' || id === null
    }, timeoutMs, `tile ${tile.x},${tile.y}`)
    ok = true
  } catch { ok = false } finally {
    await mouse('mouseReleased', pos.x, pos.y).catch(() => {})
  }
  await sleep(250)
  return { ok, ms: Date.now() - t0 }
}

async function holdRightUntil(tile, wantId, timeoutMs = 8000) {
  const pos = await mouseTile(tile)
  const t0 = Date.now()
  let ok = false
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(pos.x), y: Math.round(pos.y), button: 'right', buttons: 2, clickCount: 1 })
  try {
    await waitUntil(async () => idName(await page(`window.__P.idAt(${tile.x}, ${tile.y})`)) === wantId,
      timeoutMs, `tile=${wantId}`)
    ok = true
  } catch { ok = false } finally {
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(pos.x), y: Math.round(pos.y), button: 'right', buttons: 0, clickCount: 1 }).catch(() => {})
  }
  await sleep(250)
  return { ok, ms: Date.now() - t0 }
}

async function rightClickTile(tile) {
  const pos = await mouseTile(tile)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(pos.x), y: Math.round(pos.y), button: 'right', buttons: 2, clickCount: 1 })
  await sleep(300)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(pos.x), y: Math.round(pos.y), button: 'right', buttons: 0, clickCount: 1 })
  await sleep(300)
}

/** Mina los tiles de enfrente (cuerpo, sobre la cabeza y peldaño): un muro
 *  de 2 tiles no se supera saltando (ápice ~1.45); un jugador lo excava. */
async function clearAhead(dir) {
  const targets = await page(`(() => {
    const p = window.__P.player, pos = p.position
    const aheadX = ${dir} > 0 ? Math.floor(pos.x + (p.size?.x ?? 0.876))
      : Math.floor(pos.x - 0.01)
    const by = Math.floor(pos.y)
    return [by, by + 1, by - 1].map(y => {
      const b = window.__P.map.getXY(aheadX, y)
      return { x: aheadX, y, id: b?.name ?? b?.id }
    })
  })()`)
  for (const t of targets) {
    if (!t.id || ['air', 'agua', 'bedrock', 'command', 'bloque-comandos'].includes(t.id)) continue
    try { await mineTile({ x: t.x, y: t.y }, 20000) } catch { /* siguiente tile */ }
  }
}

async function walkToX(tx, timeoutMs = 40000) {
  let held = null
  let lastPos = null
  let lastMoveAt = Date.now()
  const t0 = Date.now()
  try {
    while (Date.now() - t0 < timeoutMs) {
      const pos = await page(`({ x: window.__P.player.position.x, y: window.__P.player.position.y })`)
      if (Math.abs(pos.x - tx) < 0.55)
        return { ok: true, pos, ms: Date.now() - t0 }
      const want = pos.x < tx ? 'd' : 'a'
      if (held !== want) {
        if (held) await keyUpRaw(held)
        await keyDownRaw(want)
        held = want
      }
      if (lastPos && Math.abs(pos.x - lastPos.x) > 0.05) {
        lastMoveAt = Date.now(); lastPos = pos
      } else if (!lastPos) {
        lastPos = pos
      } else if (Date.now() - lastMoveAt > 900) {
        await tapSpace()
        lastMoveAt = Date.now()
        // ¿Sigue atascado tras saltar? Excavar el obstáculo (sin soltar la
        // dirección más que para minar) y reintentar el paseo.
        await sleep(500)
        const pos2 = await page(`window.__P.pos()`)
        if (Math.abs(pos2.x - lastPos.x) < 0.05) {
          if (held) { await keyUpRaw(held); held = null }
          await clearAhead(want === 'd' ? 1 : -1)
          lastPos = await page(`window.__P.pos()`)
          lastMoveAt = Date.now()
        }
      }
      await sleep(150)
    }
    const pos = await page(`({ x: window.__P.player.position.x, y: window.__P.player.position.y })`)
    return { ok: false, pos, ms: Date.now() - t0 }
  } finally {
    if (held) await keyUpRaw(held).catch(() => {})
    await sleep(150)
  }
}

async function returnToSurface(surfX, surfY, timeoutMs = 60000) {
  let held = null
  let lastPos = null
  let lastMoveAt = Date.now()
  const t0 = Date.now()
  try {
    while (Date.now() - t0 < timeoutMs) {
      const pos = await page(`({ x: window.__P.player.position.x, y: window.__P.player.position.y })`)
      if (pos.x >= surfX - 0.6 && pos.y >= surfY - 0.6)
        return { ok: true, pos, ms: Date.now() - t0 }
      if (!held) { await keyDownRaw('d'); held = 'd' }
      if (lastPos && Math.abs(pos.x - lastPos.x) + Math.abs(pos.y - lastPos.y) > 0.05) {
        lastMoveAt = Date.now(); lastPos = pos
      } else if (!lastPos) lastPos = pos
      else if (Date.now() - lastMoveAt > 800) {
        await tapSpace(); lastMoveAt = Date.now()
        await sleep(500)
        const pos2 = await page(`window.__P.pos()`)
        if (Math.abs(pos2.x - lastPos.x) < 0.05 && Math.abs(pos2.y - lastPos.y) < 0.05) {
          if (held) { await keyUpRaw(held); held = null }
          await clearAhead(1)
          lastPos = await page(`window.__P.pos()`)
          lastMoveAt = Date.now()
        }
      }
      await sleep(150)
    }
    const pos = await page(`({ x: window.__P.player.position.x, y: window.__P.player.position.y })`)
    return { ok: false, pos, ms: Date.now() - t0 }
  } finally {
    if (held) await keyUpRaw(held).catch(() => {})
    await sleep(200)
  }
}

// ---------- arranque: mundo real nuevo (perfil limpio, sin debug) ----------
// Etapa V: aislamiento del arnés frente a las sistemas nuevas (escaneo de
// estructuras y cerebros de habitantes) que alteran el terreno primitivo
// que esta sonda comprueba. No cambia el juego en partidas normales.
const probeProfile = tempProfile('progression-profile-')
await launch({ url: 'about:blank', width: 1280, height: 720, profile: probeProfile })
await navigate(`${BASE}/game.html?noautostruct=1&nonpcs=1&nofauna=1`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.workbench)`, 25000)
await sleep(900)

const boot = await page(`(() => {
  const shell = globalThis.__game.shell
  const inv = shell.player.inventory
  const idOf = t => (t?.name ?? t?.id ?? null)
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if (idOf(e.type)?.toLowerCase() === id) n += e.amount || 0; return n }
  const findSlot = (id, skip = 0) => {
    let seen = 0
    for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
      const e = inv.data[y][x]
      // Solo primitivas: devolver la entry (vistas cíclicas) a Node vía
      // returnByValue revienta CDP ("Object reference chain is too long").
      if (idOf(e.type)?.toLowerCase() === id && e.amount > 0) { if (seen++ === skip) return { row: y, col: x, idx: y * 9 + x, amount: e.amount } }
    }
    return null
  }
  window.__P = {
    shell, map: shell.map, player: shell.player, camera: shell.camera,
    inv, survival: shell.survival, count, findSlot,
    idAt: (x, y) => { const b = shell.map.getXY(x, y); return b ? { name: b.name ?? b.id } : null },
    pos: () => ({ x: shell.player.position.x, y: shell.player.position.y }),
    counts: () => Object.fromEntries(['tronco','wood','stick','trabajo','pico','cobblestone','horno','cofre','carbon'].map(id => [id, count(id)])),
    selectId: id => { const s = findSlot(id); if (!s) return false; shell.player.selected_slot = s.idx; return true },
    selectEmpty: () => {
      for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
        const e = inv.data[y][x]
        if (!e.amount || idOf(e.type) === 'air') { shell.player.selected_slot = y * 9 + x; return true }
      }
      return false
    },
    handId: () => idOf(shell.player.hand?.type),
  }
  let total = 0
  for (const row of inv.data) for (const e of row) total += e.amount || 0
  return { worldId: shell.worldId, total, hand: window.__P.handId(),
    mode: shell.survival.mode, pos: window.__P.pos() }
})()`)
check('mundo real nuevo: bolsa vacía y mano vacía', boot.total === 0 && (boot.hand === 'air' || boot.hand == null),
  `world=${boot.worldId} total=${boot.total} hand=${boot.hand} mode=${boot.mode}`)
check('arranca en supervivencia (minería temporizada)', boot.mode === 'survival', String(boot.mode))
const WORLD_ID = boot.worldId
const isolate = () => page(`(() => { const sh = globalThis.__game.shell
  sh.structures?.setAutoScan?.(false)
  sh.npcs?.setPaused?.(true)
  if (sh.entities?.host) sh.entities.host.update = () => {}
  return true })()`)
await isolate()
await snap(`${OUT}/01-superficie.png`)

// ---------- minar troncos a mano (ratón mantenido) ----------
const excludedColumns = new Set()
async function mineTrunkColumn() {
  const candidates = await page(`(() => {
    const p = window.__P.player.position, map = window.__P.map
    const px = Math.floor(p.x), py = Math.floor(p.y)
    const excl = new Set([...window.__P.excluded ?? []])
    const out = []
    for (let x = px - 50; x <= px + 50; x++) {
      if (${'globalThis.__exclProg'}?.has?.(x)) continue
      const ys = []
      for (let y = py - 3; y <= py + 6; y++) {
        const b = map.getXY(x, y)
        if ((b?.name ?? b?.id) === 'tronco') ys.push(y)
      }
      if (ys.length) out.push({ x, ys, score: Math.abs(x - px) })
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 6)
  })()`)
  for (const scan of candidates) {
    const walk = await walkToX(scan.x - 1, 20000)
    const arrived = walk.ok || Math.abs(walk.pos.x - (scan.x - 1)) <= 1.3
    if (!arrived) {
      console.log(`DIAG arbol: paseo fallido a x=${scan.x} pos=${JSON.stringify(walk.pos)}`)
      excludedColumns.add(scan.x)
      await page(`(globalThis.__exclProg ??= new Set()).add(${scan.x})`)
      continue
    }
    // Reescaneo fresco de la columna: las ys del principio pueden ya no
    // estar en alcance si el terreno junto al árbol difiere del de origen.
    const freshYs = await page(`(() => {
      const py = Math.floor(window.__P.player.position.y)
      const out = []
      for (let y = py - 2; y <= py + 3; y++) {
        const b = window.__P.map.getXY(${scan.x}, y)
        if ((b?.name ?? b?.id) === 'tronco') out.push(y)
      }
      return out })()`)
    const times = []
    let mined = 0
    for (const ty of freshYs.slice(0, 3)) {
      const before = await page(`window.__P.count('tronco')`)
      let r
      try { r = await mineTile({ x: scan.x, y: ty }) } catch (e) { r = { ok: false, ms: null, err: String(e.message ?? e) } }
      const after = await page(`window.__P.count('tronco')`)
      times.push({ ty, ...r, gained: after - before })
      if (r.ok && after === before + 1) mined++
    }
    if (mined > 0)
      return { ok: true, scan, walk, times, mined }
    excludedColumns.add(scan.x)
    await page(`(globalThis.__exclProg ??= new Set()).add(${scan.x})`)
  }
  return { ok: false, times: [] }
}

const tStart = Date.now()
let troncoTotal = await page(`window.__P.count('tronco')`)
let firstMineMs = null
// Presupuesto: 5 para wood + 2 para fundición = 7; objetivo 10 con margen.
for (let tree = 0; tree < 10 && troncoTotal < 10; tree++) {
  const r = await mineTrunkColumn()
  if (r.times?.length && firstMineMs == null) firstMineMs = r.times.find(t => t.ok)?.ms
  troncoTotal = await page(`window.__P.count('tronco')`)
  console.log(`DIAG arbol ${tree}: mined=${r.mined} totalTronco=${troncoTotal} times=${JSON.stringify(r.times ?? [])}`)
  if (!r.ok && troncoTotal === 0)
    break
}
timings.push(['tronco mano (primer tile)', firstMineMs])
check('minar tronco a mano con ratón mantenido', troncoTotal >= 10, `tronco=${troncoTotal} primerTileMs=${firstMineMs}`)
await snap(`${OUT}/02-tronco-manual.png`)

// ---------- crafteo personal 2x2 con clics reales ----------
async function clickInvSlot(row, col) {
  const pt = await page(`(() => {
    const v = window.__P.inv.main
    const p = v.slotPos(${row}, ${col})
    const m = v.metrics()
    return { x: p.x + m.entry / 2, y: p.y + m.entry / 2 }
  })()`)
  await mouse('mouseMoved', pt.x, pt.y)
  await mouse('mousePressed', pt.x, pt.y)
  await sleep(140)
  await mouse('mouseReleased', pt.x, pt.y)
  await sleep(220)
}
const openInv = async () => {
  const open = await page(`window.__P.player.is_inventory_open`)
  if (!open) { await key('e'); await waitUntil(() => page(`window.__P.player.is_inventory_open`), 6000); await sleep(400) }
}
const closeInv = async () => {
  const open = await page(`window.__P.player.is_inventory_open`)
  if (open) { await key('e'); await waitUntil(() => page(`!window.__P.player.is_inventory_open`), 6000); await sleep(300) }
}
async function moveBagToCrafting(id, craftIdx, skip = 0) {
  const slot = await page(`window.__P.findSlot('${id}', ${skip})`)
  if (!slot) throw new Error(`sin slot ${id}`)
  await clickInvSlot(slot.row, slot.col)
  await clickInvSlot(4, craftIdx)
  await sleep(200)
}
async function moveSlotToBag(row, col) {
  const dest = await page(`(() => {
    const inv = window.__P.inv
    for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
      const e = inv.data[y][x]
      if (!e.amount || (e.type?.name ?? e.type?.id) === 'air') return { row: y, col: x }
    } return null })()`)
  if (!dest) throw new Error('sin destino en bolsa')
  await clickInvSlot(row, col)
  await clickInvSlot(dest.row, dest.col)
  await sleep(200)
  return dest
}
const craftResult = () => page(`(() => { const c = window.__P.inv.crafting[4]
  return { name: c.type?.name ?? c.type?.id, amount: c.amount } })()`)

// tronco -> wood x5 en 5 pilas separadas (clic por clic)
console.log('DIAG fase: crafteo personal tronco->wood')
await openInv()
const troncoBeforeCraft = await page(`window.__P.count('tronco')`)
for (let i = 0; i < 5; i++) {
  const hasTroncoCraft = await page(`window.__P.inv.crafting[0].amount > 0 &&
    (window.__P.inv.crafting[0].type?.name ?? window.__P.inv.crafting[0].type?.id) === 'tronco'`)
  if (!hasTroncoCraft)
    await moveBagToCrafting('tronco', 0)
  const res = await craftResult()
  console.log(`DIAG conversion ${i}: ${JSON.stringify(res)}`)
  if (!(res.name === 'wood' && res.amount === 4))
    throw new Error(`resultado tronco->wood inesperado: ${JSON.stringify(res)}`)
  await moveSlotToBag(4, 4) // resultado -> bolsa (destino vacío nuevo)
}
// El resto de troncos quedó en crafting[0] (la pila entera se movió al
// fabricar): se devuelve a la bolsa antes de contar.
await moveSlotToBag(4, 0)
await closeInv()
{
  const c = await page(`window.__P.counts()`)
  check('tronco x5 -> wood x20 en pilas separadas (crafteo 2x2 por clics)',
    c.wood === 20 && c.tronco === troncoBeforeCraft - 5,
    `wood=${c.wood} tronco=${c.tronco} (antes=${troncoBeforeCraft})`)
}

// stick: wood en crafting[0] y crafting[2] (pilas distintas)
await openInv()
await moveBagToCrafting('wood', 0)
await moveBagToCrafting('wood', 2)
{
  const res = await craftResult()
  check('wood+wood vertical -> stick x4', res.name === 'stick' && res.amount === 4, JSON.stringify(res))
  await moveSlotToBag(4, 4)
  await moveSlotToBag(4, 0)
  await moveSlotToBag(4, 2)
}
await closeInv()
{
  const c = await page(`window.__P.counts()`)
  check('stick x4 y wood 18 tras fabricar palos', c.stick === 4 && c.wood === 18, JSON.stringify(c))
}

// trabajo 2x2: 4 pilas de wood a las 4 celdas
await openInv()
for (let idx = 0; idx < 4; idx++)
  await moveBagToCrafting('wood', idx)
{
  const res = await craftResult()
  check('2x2 de wood -> trabajo x1', res.name === 'trabajo' && res.amount === 1, JSON.stringify(res))
  await moveSlotToBag(4, 4)
  for (let idx = 0; idx < 4; idx++)
    await moveSlotToBag(4, idx)
}
await closeInv()
{
  const c = await page(`window.__P.counts()`)
  check('bolsa tras la mesa: wood 14, trabajo 1', c.wood === 14 && c.trabajo === 1, JSON.stringify(c))
}

console.log('DIAG fase: colocar mesa')
// ---------- colocar y abrir la mesa (ratón real) ----------
async function placeBlock(id, preferredDir = 1) {
  const sel = await page(`window.__P.selectId('${id}')`)
  if (!sel) return { ok: false, why: `sin ${id} en bolsa` }
  const tries = []
  // Candidatos alrededor del jugador (la zona de la mesa se congestiona:
  // mesa a un lado, horno al otro). Se exige aire y no solapar al jugador.
  const offsets = [[2 * preferredDir, 0], [-2 * preferredDir, 0], [2 * preferredDir, 1],
    [-2 * preferredDir, 1], [3 * preferredDir, 0], [-3 * preferredDir, 0],
    [preferredDir, 1], [-preferredDir, 1]]
  for (const [dx, dy] of offsets) {
    const pos = await page(`window.__P.pos()`)
    const tile = { x: Math.floor(pos.x) + dx, y: Math.floor(pos.y) + dy }
    const cur = idName(await page(`window.__P.idAt(${tile.x}, ${tile.y})`))
    if (cur !== 'air') { tries.push(`${tile.x},${tile.y}=${cur}`); continue }
    const r = await holdRightUntil(tile, id)
    if (r.ok) return { ok: true, tile, ...r }
    tries.push(`${tile.x},${tile.y} sin colocar`)
  }
  return { ok: false, why: tries.join('; ') }
}

const placedMesa = await placeBlock('trabajo', 1)
check('colocar mesa (trabajo) con clic derecho', placedMesa.ok, JSON.stringify(placedMesa.tile ?? placedMesa.why))
const mesaTile = placedMesa.tile
await snap(`${OUT}/03-mesa-colocada.png`)

async function openMesa() {
  await rightClickTile(mesaTile)
  await waitUntil(() => page(`window.__P.shell.workbench.isOpen`), 7000, 'mesa abierta')
}

// pico: 3 wood (fila superior) + 2 stick (celdas 4 y 7)
await openMesa()
await snap(`${OUT}/04-mesa-abierta.png`)
const picoSetup = await page(`(() => {
  const v = window.__P.shell.workbench.view
  // Rebuscar el slot en cada inserción: la primera pila de wood puede
  // tener solo 2 unidades y agotarse antes de la tercera.
  for (let i = 0; i < 3; i++) {
    const wood = window.__P.findSlot('wood')
    v.insertFromBag(wood.row, wood.col)
  }
  const stick = window.__P.findSlot('stick')
  v.insertFromBag(stick.row, stick.col) // cae en celda 3 (hueco del patrón)
  v.returnCell(3)                        // de vuelta a la bolsa
  v.returnCell(4); v.returnCell(7)       // celda vacía + selección: 1 stick c/u
  v.refresh()
  return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null),
    result: v._result.amount > 0 ? (v._result.type?.name ?? v._result.type?.id) + 'x' + v._result.amount : null }
})()`)
check('mesa: patrón del pico con resultado pico x1',
  picoSetup.result === 'picox1' && picoSetup.cells[3] === null, JSON.stringify(picoSetup))
const picoCraft = await page(`(() => {
  const v = window.__P.shell.workbench.view
  const crafted = v.craft()
  const closed = window.__P.shell.workbench.close()
  return { crafted, closed, counts: window.__P.counts(),
    cellsLeft: v.cells.filter(Boolean).length }
})()`)
check('mesa: fabricar pico consume solo al fabricar',
  // trabajo=0: la única mesa fabricada ya está colocada en el mundo.
  picoCraft.crafted === 1 && picoCraft.counts.pico === 1 && picoCraft.counts.wood === 11 &&
  picoCraft.counts.stick === 2 && picoCraft.counts.trabajo === 0 && picoCraft.cellsLeft === 0,
  JSON.stringify(picoCraft.counts))
await sleep(300)

console.log('DIAG fase: excavar hasta cobblestone')
// ---------- excavar hasta cobblestone: mano vs pico ----------
const surf = await page(`window.__P.pos()`)
const digStartX = Math.floor(surf.x) - 2
await walkToX(digStartX, 30000)
const digBase = await page(`window.__P.pos()`)
let cobbleHandMs = null, cobblePicoMs = null
let digSteps = 0
// Escalera diagonal hacia abajo-izquierda; al acercarse a la bedrock
// (y<=2) se pasa a excavar horizontal por la franja de cobblestone a la
// altura del cuerpo, que es donde está la piedra (bajo 3-5 de tierra).
for (let step = 0; step < 40; step++) {
  const st = await page(`(() => {
    const p = window.__P.player.position
    const tx = Math.floor(p.x) - 1
    // Diagonal hasta casi la bedrock; a py=1, horizontal por la franja
    // de cobblestone (y=1 es piedra bajo cualquier superficie normal).
    const ty = Math.floor(p.y) - 1 >= 1 ? Math.floor(p.y) - 1 : Math.floor(p.y)
    const b = window.__P.map.getXY(tx, ty)
    return { tx, ty, id: b?.name ?? b?.id, cobble: window.__P.count('cobblestone') }
  })()`)
  if (st.ty < 1) break // ty=1 es cobblestone minable; la bedrock es y<=0 y nunca se apunta
  if (st.cobble >= 10) break
  digSteps++
  console.log(`DIAG escalera paso ${step}: tile ${st.id}@${st.tx},${st.ty} cobble=${st.cobble}`)
  if (st.id !== 'air') {
    if (st.id === 'cobblestone' && cobbleHandMs == null) {
      await page(`window.__P.selectEmpty()`)
      const hand = await page(`window.__P.handId()`)
      const r = await mineTile({ x: st.tx, y: st.ty })
      cobbleHandMs = r.ok ? r.ms : null
      console.log(`DIAG cobble a mano hand=${hand}: ${JSON.stringify(r)}`)
    } else {
      if (cobbleHandMs != null) await page(`window.__P.selectId('pico')`)
      const r = await mineTile({ x: st.tx, y: st.ty })
      if (st.id === 'cobblestone' && cobblePicoMs == null) cobblePicoMs = r.ok ? r.ms : null
      console.log(`DIAG paso escalera ${st.id}@${st.tx},${st.ty}: ${JSON.stringify(r)}`)
    }
  }
  // El tile a la altura del cuerpo en la columna vecina puede tapar el
  // paso aunque el de abajo esté minado (depende del terreno): abrirlo.
  const bodyTile = await page(`(() => {
    const p = window.__P.player.position
    const tx = Math.floor(p.x) - 1, ty = Math.floor(p.y)
    const b = window.__P.map.getXY(tx, ty)
    return { tx, ty, id: b?.name ?? b?.id } })()`)
  if (bodyTile.id && bodyTile.id !== 'air' && bodyTile.id !== 'agua' && bodyTile.ty !== st.ty) {
    if (cobbleHandMs != null) await page(`window.__P.selectId('pico')`)
    const rb = await mineTile({ x: bodyTile.tx, y: bodyTile.ty }, 20000).catch(() => ({ ok: false }))
    console.log(`DIAG escalera tile-cuerpo ${bodyTile.id}@${bodyTile.tx},${bodyTile.ty}: ${JSON.stringify(rb)}`)
    if (bodyTile.id === 'cobblestone' && cobbleHandMs == null) cobbleHandMs = rb.ok ? rb.ms : cobbleHandMs
  }
  // V.6: misma fragilidad que agriculture-probe: un único walkToX +
  // clearAhead y renuncia. El jugador mide ~1.8 teselas, así que al bajar
  // hay que despejar pies/cuerpo/cabeza (py-1/py/py+1) de la columna de
  // avance y ESPERAR al estado observable "sobre suelo sólido en x-1",
  // sin subir timeouts globales ni rendirse a un intento.
  let advanced = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const adv = await page(`(() => {
      const p = window.__P.player, pos = p.position
      return { cx: Math.floor(pos.x) - 1, rows: [Math.floor(pos.y) - 1, Math.floor(pos.y), Math.floor(pos.y) + 1] }
    })()`)
    await page(`window.__P.selectId('pico')`)
    for (const y of adv.rows) {
      const id = idName(await page(`window.__P.idAt(${adv.cx}, ${y})`))
      if (id && id !== 'air' && id !== 'agua' && id !== 'bedrock')
        await mineTile({ x: adv.cx, y }, 25000).catch(() => null)
    }
    const beforeX = (await page(`window.__P.pos()`)).x
    if (!Number.isFinite(beforeX)) throw new Error(`escalera: x no finito antes de caminar: ${beforeX}`)
    await walkToX(beforeX - 1, 12000)
    advanced = await waitUntil(() => page(`(() => {
      const p = window.__P.player, pos = p.position
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) throw new Error('posición no finita')
      const below = window.__P.map.getXY(Math.floor(pos.x), Math.floor(pos.y) - 1)
      const bid = below?.name ?? below?.id
      return (p.on_ground && bid && bid !== 'air' && bid !== 'agua')
        ? { x: pos.x, y: pos.y, below: bid } : null
    })()`), 4000, 'asentado sobre suelo sólido').catch(() => null)
    if (advanced && advanced.x < beforeX - 0.15) break
    console.log(`DIAG escalera reintento ${attempt}: antes=${beforeX.toFixed(2)} despues=${JSON.stringify(advanced)}`)
    advanced = null
  }
  if (!advanced) {
    const diag = await page(`(() => { const p = window.__P.player, pos = p.position
      return { pos: { x: pos.x, y: pos.y }, on_ground: !!p.on_ground,
        columna: [-1, 0, 1, 2].map(dy => {
          const x = Math.floor(pos.x) - 1, y = Math.floor(pos.y) + dy
          return x + ',' + y + ':' + (window.__P.idAt(x, y)?.name ?? 'air')
        }) } })()`)
    console.log(`DIAG escalera: AGOTADO en paso ${step} ${JSON.stringify(diag)}`)
    break
  }
}
timings.push(['cobble mano', cobbleHandMs], ['cobble pico', cobblePicoMs])
{
  // Aserciones ausentes antes: posición finita tras la secuencia larga,
  // jugador sobre suelo sólido tras bajar y recurso realmente en la bolsa.
  const fin = await page(`(() => { const pos = window.__P.player.position
    return { x: pos.x, y: pos.y, finite: Number.isFinite(pos.x) && Number.isFinite(pos.y) } })()`)
  check('posición finita tras la excavación en escalera', fin.finite, JSON.stringify(fin))
  const land = await page(`(() => {
    const p = window.__P.player, pos = p.position
    const below = window.__P.map.getXY(Math.floor(pos.x), Math.floor(pos.y) - 1)
    return { x: pos.x, y: pos.y, on_ground: !!p.on_ground, below: below?.name ?? below?.id ?? null }
  })()`)
  check('jugador asentado sobre suelo sólido tras bajar la escalera',
    land.on_ground && !!land.below && land.below !== 'air' && land.below !== 'agua' &&
      Number.isFinite(land.x) && Number.isFinite(land.y), JSON.stringify(land))
  const c = await page(`window.__P.counts()`)
  check('excavar hasta cobblestone x10 (escalera)', c.cobblestone >= 10,
    `cobble=${c.cobblestone} pasos=${digSteps}`)
}
check('cobblestone con pico más rápido que a mano',
  cobbleHandMs != null && cobblePicoMs != null && cobblePicoMs < cobbleHandMs * 0.6,
  `mano=${cobbleHandMs}ms pico=${cobblePicoMs}ms`)
await snap(`${OUT}/05-bajo-tierra.png`)

const back = await returnToSurface(digBase.x, digBase.y, 60000)
check('volver a la superficie por la escalera', back.ok, JSON.stringify(back.pos))
await page(`window.__P.selectEmpty()`)

// ---------- horno en la mesa (anillo de cobblestone) ----------
await walkToX(mesaTile.x - 2, 30000)
let ringMs = Date.now()
async function mesaRing(id, pattern) {
  await openMesa()
  const setup = await page(`(() => {
    const v = window.__P.shell.workbench.view
    const s = window.__P.findSlot('${id}')
    if (!s) return { error: 'sin ' + '${id}' + ' en bolsa' }
    // fila superior por inserción secuencial (rebuscando el slot por si
    // la pila se agota); el resto a celdas concretas con celda vacía +
    // selección (returnCell mete 1 de la selección).
    for (let i = 0; i < 3; i++) {
      const cur = window.__P.findSlot('${id}')
      if (cur) v.insertFromBag(cur.row, cur.col)
    }
    v.refresh()
    return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) : null) }
  })()`)
  for (const idx of pattern) {
    const r = await page(`(() => {
      const v = window.__P.shell.workbench.view
      // La selección puede haberse agotado en la celda anterior: repuntar
      // a un slot con material antes de insertar en la celda vacía.
      const cur = window.__P.findSlot('${id}')
      if (cur) window.__P.inv.selected = { x: cur.col, y: cur.row }
      const before = v.cells[${idx}] ? v.cells[${idx}].amount : 0
      v.returnCell(${idx})
      v.refresh()
      return { after: v.cells[${idx}] ? v.cells[${idx}].amount : 0, before }
    })()`)
    if (!r.after || r.after <= r.before)
      console.log(`DIAG mesa anillo ${id} celda ${idx}: ${JSON.stringify(r)}`)
  }
  return page(`(() => {
    const v = window.__P.shell.workbench.view
    v.refresh()
    return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null),
      result: v._result.amount > 0 ? (v._result.type?.name ?? v._result.type?.id) + 'x' + v._result.amount : null,
      counts: window.__P.counts() }
  })()`)
}
const cobbleBeforeHorno = await page(`window.__P.count('cobblestone')`)
const hornoSetup = await mesaRing('cobblestone', [3, 5, 6, 7, 8])
check('mesa: anillo de cobblestone -> horno x1 en resultado',
  hornoSetup.result === 'hornox1' && hornoSetup.cells[4] === null, JSON.stringify(hornoSetup))
const hornoCraft = await page(`(() => {
  const v = window.__P.shell.workbench.view
  const crafted = v.craft()
  const closed = window.__P.shell.workbench.close()
  return { crafted, closed, counts: window.__P.counts() }
})()`)
check('fabricar horno: quedan cobble = total-8',
  hornoCraft.crafted === 1 && hornoCraft.counts.horno === 1 &&
  hornoCraft.counts.cobblestone === cobbleBeforeHorno - 8,
  `${JSON.stringify(hornoCraft.counts)} cobbleAntes=${cobbleBeforeHorno}`)

const placedHorno = await placeBlock('horno', 1)
check('colocar horno', placedHorno.ok, JSON.stringify(placedHorno.tile ?? placedHorno.why))
// Fallback solo para que el resto de la suite reporte en vez de morir aquí.
const hornoTile = placedHorno.ok ? placedHorno.tile : mesaTile

// ---------- fundir tronco -> carbón usándolo de combustible ----------
await rightClickTile(hornoTile)
await waitUntil(() => page(`window.__P.shell.furnace.isOpen`), 7000, 'horno abierto').catch(e => console.log(`DIAG horno no abrió: ${e.message}`))
const troncoBeforeSmelt = await page(`window.__P.count('tronco')`)
const carbonBefore = await page(`window.__P.count('carbon')`)
const smeltSetup = await page(`(() => {
  const f = window.__P.shell.furnace.at(${hornoTile.x}, ${hornoTile.y})
  const inv = window.__P.inv
  const entry = inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === 'tronco' && e.amount > 0)
  if (!entry) return { error: 'sin tronco' }
  const inOk = f.addInput(entry.type, 1) && inv.consume(entry, 1)
  const entry2 = inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === 'tronco' && e.amount > 0)
  const fuelOk = entry2 ? (f.addFuel(entry2.type, 1) && inv.consume(entry2, 1)) : false
  return { inOk, fuelOk, input: [f.inputType?.name, f.inputAmount],
    fuel: [f.fuelType?.name, f.fuelAmount], canCook: f.canCook }
})()`)
check('horno: 1 tronco de entrada + 1 de combustible', smeltSetup.inOk && smeltSetup.fuelOk,
  JSON.stringify(smeltSetup))
{
  const t0 = Date.now()
  let cooked = null
  try {
    cooked = await waitUntil(() => page(`(() => {
      const f = window.__P.shell.furnace.at(${hornoTile.x}, ${hornoTile.y})
      return f.outputAmount >= 1 && (f.outputType?.name ?? f.outputType?.id) === 'carbon'
        ? { output: f.outputAmount, burnTotal: f.burnTotal, burnTime: f.burnTime } : null })()`),
      30000, 'carbón listo')
  } catch {}
  timings.push(['fundición tronco->carbón', cooked ? Date.now() - t0 : null])
  check('horno funde tronco -> carbón', Boolean(cooked), JSON.stringify(cooked))
  await snap(`${OUT}/06-horno-fundiendo.png`)
}
await sleep(900) // debounce de persistencia del horno
const furnaceRaw = await page(`(() => {
  const raw = localStorage.getItem('mcp.world.furnaces.${''}' + window.__P.shell.worldId)
  return raw ? JSON.parse(raw) : null })()`)
check('horno persiste carbón en mcp.world.furnaces.<mundo>',
  furnaceRaw?.furnaces?.[`${hornoTile.x},${hornoTile.y}`]?.output?.id === 'carbon',
  JSON.stringify(furnaceRaw?.furnaces?.[`${hornoTile.x},${hornoTile.y}`] ?? null))
const takeOut = await page(`(() => {
  const taken = window.__P.shell.furnace.view.takeOutput()
  window.__P.shell.furnace.close()
  return { taken, carbon: window.__P.count('carbon'), tronco: window.__P.count('tronco') }
})()`)
check('recoger el carbón: tronco consumidos entrada+combustible (2)',
  takeOut.taken >= 1 && takeOut.carbon === carbonBefore + takeOut.taken &&
  takeOut.tronco === troncoBeforeSmelt - 2,
  `taken=${takeOut.taken} carbon=${takeOut.carbon} tronco=${takeOut.tronco} antes=${troncoBeforeSmelt}`)

// ---------- cofre en la mesa y guardar/recuperar ----------
await walkToX(mesaTile.x - 2, 30000)
const woodBeforeChest = await page(`window.__P.count('wood')`)
const cofreSetup = await mesaRing('wood', [3, 5, 6, 7, 8])
check('mesa: anillo de wood -> cofre x1', cofreSetup.result === 'cofrex1', JSON.stringify(cofreSetup.result))
const cofreCraft = await page(`(() => {
  const v = window.__P.shell.workbench.view
  const crafted = v.craft()
  const closed = window.__P.shell.workbench.close()
  return { crafted, closed, counts: window.__P.counts() }
})()`)
check('fabricar cofre: wood -8',
  cofreCraft.crafted === 1 && cofreCraft.counts.cofre === 1 &&
  cofreCraft.counts.wood === woodBeforeChest - 8,
  `wood=${cofreCraft.counts.wood} antes=${woodBeforeChest}`)
const placedCofre = await placeBlock('cofre', 1)
check('colocar cofre', placedCofre.ok, JSON.stringify(placedCofre.tile ?? placedCofre.why))
const cofreTile = placedCofre.ok ? placedCofre.tile : mesaTile

await rightClickTile(cofreTile)
await waitUntil(() => page(`window.__P.shell.chest.isOpen`), 7000, 'cofre abierto').catch(e => console.log(`DIAG cofre no abrió: ${e.message}`))
const stickBagBefore = await page(`window.__P.count('stick')`)
const chestStore = await page(`(() => {
  const chest = window.__P.shell.chest
  const slot = window.__P.findSlot('stick')
  const moved = chest.view.transferFromBag(slot.row, slot.col)
  const c = chest.at(${cofreTile.x}, ${cofreTile.y})
  return { moved, contents: c.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount),
    stickBag: window.__P.count('stick') }
})()`)
check('cofre: guardar los sticks de la bolsa',
  chestStore.moved === stickBagBefore && chestStore.stickBag === 0 &&
  chestStore.contents.join(',') === `stickx${stickBagBefore}`,
  JSON.stringify(chestStore))
const chestTake = await page(`(() => {
  const chest = window.__P.shell.chest
  const c = chest.at(${cofreTile.x}, ${cofreTile.y})
  const idx = c.slots.findIndex(s => s)
  const got = chest.view.transferFromChest(idx)
  chest.close()
  return { got, contents: c.contents().length, stickBag: window.__P.count('stick') }
})()`)
check('cofre: recuperar los sticks de la bolsa',
  chestTake.got === stickBagBefore && chestTake.contents === 0 && chestTake.stickBag === stickBagBefore,
  JSON.stringify(chestTake))
// volver a guardar para la aserción de persistencia tras recargar
await rightClickTile(cofreTile)
await waitUntil(() => page(`window.__P.shell.chest.isOpen`), 7000, 'cofre reabierto').catch(e => console.log(`DIAG cofre no reabrió: ${e.message}`))
await page(`(() => {
  const chest = window.__P.shell.chest
  const slot = window.__P.findSlot('stick')
  chest.view.transferFromBag(slot.row, slot.col)
  chest.close()
  return true })()`)
await snap(`${OUT}/07-cofre.png`)

// ---------- stash de mesa listo para recargar ----------
await walkToX(mesaTile.x - 2, 30000)
await openMesa()
const stashSetup = await page(`(() => {
  const v = window.__P.shell.workbench.view
  const s = window.__P.findSlot('cobblestone')
  v.insertFromBag(s.row, s.col)
  return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null),
    cobbleBag: window.__P.count('cobblestone') }
})()`)
check('stash: 1 cobble queda en la rejilla antes de recargar',
  (stashSetup.cells[0] ?? '').includes('cobblestonex1'), JSON.stringify(stashSetup))
await sleep(1200) // > debounce 700ms del stash
const bagBeforeReload = await page(`(() => {
  let total = 0
  for (const r of window.__P.inv.data) for (const e of r) total += e.amount || 0
  return { counts: window.__P.counts(), total, slot: window.__P.player.selected_slot,
    hand: window.__P.handId() }
})()`)
console.log(`DIAG bolsa antes de recargar: ${JSON.stringify(bagBeforeReload)}`)
await snap(`${OUT}/08-antes-de-recargar.png`)

// ---------- recarga: persistencia de mundo + cofre + stash ----------
await navigate(`${BASE}/game.html?world=${WORLD_ID}&noautostruct=1&nonpcs=1&nofauna=1`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.workbench)`, 25000)
await sleep(900)
await isolate()
const afterReload = await page(`(() => {
  const shell = globalThis.__game.shell
  const idAt = (x, y) => shell.map.getXY(x, y)?.name ?? shell.map.getXY(x, y)?.id
  const chestRaw = JSON.parse(localStorage.getItem('mcp.world.chests.${''}' + shell.worldId) ?? 'null')
  const wbRaw = JSON.parse(localStorage.getItem('mcp.world.workbench.${''}' + shell.worldId) ?? 'null')
  const chest = shell.chest.chests.get(${cofreTile.x}, ${cofreTile.y})
  const inv = shell.player.inventory
  const idOf = t => (t?.name ?? t?.id ?? null)
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if (idOf(e.type)?.toLowerCase() === id) n += e.amount || 0; return n }
  let invTotal = 0
  for (const r of inv.data) for (const e of r) invTotal += e.amount || 0
  const bagAll = {}
  for (const r of inv.data) for (const e of r) {
    const id = idOf(e.type)
    if (id && (e.amount || 0) > 0) bagAll[id] = (bagAll[id] ?? 0) + (e.amount || 0)
  }
  return {
    bagCounts: Object.fromEntries(['tronco','wood','stick','pico','cobblestone','carbon'].map(id => [id, count(id)])),
    bagAll,
    bagTotal: invTotal,
    slot: shell.player.selected_slot,
    hand: idOf(shell.player.hand?.type),
    craftingTotal: (inv.crafting ?? []).reduce((n, e) => n + (e.amount || 0), 0),
    invKey: localStorage.getItem('mcp.world.inventory.${''}' + shell.worldId) != null,
    worldId: shell.worldId,
    tiles: { mesa: idAt(${mesaTile.x}, ${mesaTile.y}), horno: idAt(${hornoTile.x}, ${hornoTile.y}),
      cofre: idAt(${cofreTile.x}, ${cofreTile.y}) },
    chestRaw: chestRaw?.chests?.['${cofreTile.x},${cofreTile.y}'] ?? null,
    chestContents: chest ? chest.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount) : null,
    wbRaw: wbRaw?.stashes?.['${mesaTile.x},${mesaTile.y}'] ?? null,
    wbKeys: Object.keys(localStorage).filter(k => k.startsWith('mcp.world.workbench.')),
    invTotal,
  }
})()`)
check('recarga: mundo correcto y bloques colocados persisten',
  afterReload.worldId === WORLD_ID && afterReload.tiles.mesa === 'trabajo' &&
  afterReload.tiles.horno === 'horno' && afterReload.tiles.cofre === 'cofre',
  JSON.stringify(afterReload.tiles))
check('recarga: cofre persiste (raw + estado restaurado)',
  afterReload.chestContents?.join(',') === `stickx${stickBagBefore}` &&
  (afterReload.chestRaw ?? []).some(s => s && s.id === 'stick' && s.amount === stickBagBefore),
  JSON.stringify(afterReload.chestContents))
check('recarga: stash de mesa persistido por mundo (sin mezclar mundos)',
  afterReload.wbRaw && (afterReload.wbRaw.cells ?? []).some(c => c && c.id === 'cobblestone' && c.amount === 1) &&
  afterReload.wbKeys.every(k => k === `mcp.world.workbench.${WORLD_ID}`),
  `wbKeys=${JSON.stringify(afterReload.wbKeys)}`)
check('recarga: bolsa persistida por mundo (cantidades exactas, slot y crafting volátil limpio)',
  afterReload.invKey && afterReload.bagTotal === bagBeforeReload.total &&
  afterReload.bagTotal > 0 &&
  ['tronco', 'wood', 'stick', 'pico', 'cobblestone', 'carbon'].every(id =>
    afterReload.bagCounts[id] === bagBeforeReload.counts[id]) &&
  afterReload.slot === bagBeforeReload.slot && afterReload.craftingTotal === 0,
  `antes=${JSON.stringify(bagBeforeReload)} despuesTotal=${afterReload.bagTotal} slot=${afterReload.slot} hand=${afterReload.hand} diff=${JSON.stringify(afterReload.bagAll ?? null)}`)
// restaurar el stash abriendo la mesa en su coordenada
await page(`window.__game.shell.workbench.open(${mesaTile.x}, ${mesaTile.y})`)
await sleep(600)
const stashRestored = await page(`(() => {
  const wb = window.__game.shell.workbench
  return { isOpen: wb.isOpen,
    cells: wb.view.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null) }
})()`)
check('recarga: el stash se restaura al abrir la mesa en su coordenada',
  stashRestored.isOpen && (stashRestored.cells[0] ?? '').includes('cobblestone'),
  JSON.stringify(stashRestored.cells))
await page(`window.__game.shell.workbench.close()`)
await snap(`${OUT}/09-recarga.png`)

// ---------- fase ciclo de vida (asserts dirigidos, tras la progresión) ----------
const setupLife = await page(`(async () => {
  const shell = globalThis.__game.shell
  const G = await import('/assets/js/graphics/game_assets.js')
  const inv = shell.player.inventory
  const idOf = t => (t?.name ?? t?.id ?? null)
  const count = id => { let n = 0; for (const r of inv.data) for (const e of r) if (idOf(e.type)?.toLowerCase() === id) n += e.amount || 0; return n }
  const fillAll = type => { for (const row of inv.data) for (const e of row) { e.type = type; e.amount = 64 } inv.bump() }
  const freeSlots = n => { let c = 0; for (const e of inv.data.flat()) { if (c >= n) break; if (!e.type || idOf(e.type) === 'air' || e.amount === 0) continue; e.type = G.BLOCKS.air; e.amount = 0; c++ } inv.bump(); return c }
  window.__L = { shell, G, inv, count, fillAll, freeSlots, map: shell.map, player: shell.player }
  return 'ok'
})()`)

// L1: seams de efectos (minería y daño), con fachada falsa y sin ella
const effectsLife = await page(`(async () => {
  const L = window.__L
  const M = await import('/assets/js/game/mining.js')
  const stubMap = { getXY: () => ({ name: 'tronco', id: 'tronco' }) }
  const steps = (mult) => {
    if (mult == null) delete L.shell.effects
    else L.shell.effects = { miningOf: () => mult, damageTakenOf: () => mult }
    const st = M.createMiningState()
    let n = 0
    while (n < 100 && !M.updateMining(st, { map: stubMap, tile: { x: 3, y: 3 }, heldId: null, attackHeld: true }, 0.1)) n++
    return n
  }
  const baseSteps = steps(null)
  const fxSteps = steps(2)
  delete L.shell.effects // steps(2) la dejó instalada: el daño base va sin fachada
  // daño: sin efectos 4 -> 4; con x2 -> 8; al quitar la fachada vuelve a 1
  const s = L.shell.survival
  const dmg = () => { s.health = 20; s.lastDamageAt = -Infinity; return s.damage(4, 'test') }
  const baseDmg = dmg()
  L.shell.effects = { miningOf: () => 2, damageTakenOf: () => 2 }
  const fxDmg = dmg()
  delete L.shell.effects
  const afterDmg = dmg()
  return { baseSteps, fxSteps, baseDmg, fxDmg, afterDmg, health: s.health }
})()`)
check('L1 efectos minería: miningOf x2 reduce los pasos', effectsLife.fxSteps < effectsLife.baseSteps * 0.7,
  JSON.stringify(effectsLife))
check('L1 efectos daño: damageTakenOf x2 duplica y al quitar es no-op',
  effectsLife.baseDmg === 4 && effectsLife.fxDmg === 8 && effectsLife.afterDmg === 4,
  JSON.stringify({ base: effectsLife.baseDmg, fx: effectsLife.fxDmg, after: effectsLife.afterDmg }))

// L2: horno — receta retirada congela; combustible agotado conserva progreso
const furnaceLife = await page(`(async () => {
  const F = await import('/assets/js/game/furnace.js')
  const G = window.__L.G
  // receta desaparecida: input fantasma sin smelt -> nada se quema ni se pierde
  const f1 = new F.Furnace(0, 0)
  f1.inputType = { name: 'insumo-sin-receta', id: 'insumo-sin-receta' }
  f1.inputAmount = 3
  f1.fuelType = G.BLOCKS.tronco; f1.fuelAmount = 2
  f1.burnTime = 5; f1.burnTotal = 15; f1.cookTime = 0.4; f1.cookTotal = 1.2
  f1.update(2)
  const frozen = { input: f1.inputAmount, fuel: f1.fuelAmount, burnTime: f1.burnTime, cookTime: f1.cookTime }
  // combustible agotado a mitad de cocción: el progreso se conserva y reanuda
  const f2 = new F.Furnace(0, 0)
  f2.addInput(G.BLOCKS['trigo-4'], 2); f2.addFuel(G.ITEMS.stick, 1)
  f2.burnTime = 0.3; f2.burnTotal = 5; f2.cookTime = 0.5; f2.fuelAmount = 0; f2.fuelType = null
  f2.update(1)
  const mid = { cookTime: +f2.cookTime.toFixed(3), input: f2.inputAmount, output: f2.outputAmount, burnTime: f2.burnTime }
  f2.addFuel(G.BLOCKS.tronco, 1)
  f2.update(0.5) // reenciende (consume la unidad)
  f2.update(0.5) // la cocción conservada (0.8) + 0.5 completa la receta
  const resumed = { output: f2.outputAmount, outputId: f2.outputType?.name ?? f2.outputType?.id, input: f2.inputAmount }
  return { frozen, mid, resumed }
})()`)
check('L2 horno sin receta: congela quema y cocción, no pierde nada',
  furnaceLife.frozen.input === 3 && furnaceLife.frozen.fuel === 2 &&
  furnaceLife.frozen.burnTime === 5 && furnaceLife.frozen.cookTime === 0.4,
  JSON.stringify(furnaceLife.frozen))
check('L2 combustible agotado a mitad: progreso conservado y reanudado',
  Math.abs(furnaceLife.mid.cookTime - 0.8) < 0.01 && furnaceLife.mid.input === 2 &&
  furnaceLife.mid.output === 0 && furnaceLife.resumed.output === 1 &&
  furnaceLife.resumed.outputId?.toLowerCase() === 'empanadillas' && furnaceLife.resumed.input === 0,
  JSON.stringify({ mid: furnaceLife.mid, resumed: furnaceLife.resumed }))

// L3: horno mod-off al recargar (restore sin pérdida) + entrega por id al purgar
await page(`(() => {
  localStorage.setItem('mcp.world.furnaces.progmodoff', JSON.stringify({ v: 1, furnaces: { '90,40': {
    input: { id: 'insumo-mod-off', amount: 3 }, fuel: { id: 'tronco', amount: 2 },
    output: { id: 'salida-mod-off', amount: 2 }, burnTime: 3, burnTotal: 15, cookTime: 0.4, cookTotal: 1.2 } } }))
  window.__L.fillAll(window.__L.G.BLOCKS.cobblestone)
  return 'seeded' })()`)
const modoffFurn1 = await page(`(async () => {
  const { installFurnace } = await import('/assets/js/shell/furnace.js')
  const L = window.__L
  L.furnModOff = installFurnace(null, { overlay: L.shell.overlay, player: L.player, map: L.map, camera: L.shell.camera, worldId: 'progmodoff' })
  const f = L.furnModOff.furnaces.get(90, 40)
  return f ? { input: [f.inputType?.name ?? f.inputType?.id, f.inputAmount],
    fuel: [f.fuelType?.name ?? f.fuelType?.id, f.fuelAmount],
    output: [f.outputType?.name ?? f.outputType?.id, f.outputAmount],
    burnTime: f.burnTime, cookTime: f.cookTime, tile: L.map.getXY(90, 40)?.name } : null })()`)
check('L3 horno mod-off: restore conserva ids (sin transmuta ni descartes)',
  modoffFurn1 && modoffFurn1.input.join() === 'insumo-mod-off,3' &&
  modoffFurn1.output.join() === 'salida-mod-off,2' && modoffFurn1.fuel.join() === 'tronco,2',
  JSON.stringify(modoffFurn1))
await page(`window.__L.freeSlots(4)`)
await waitUntil(() => page(`!window.__L.furnModOff.furnaces.get(90, 40)`), 8000, 'purge entrega mod-off')
const modoffFurn2 = await page(`(() => ({ insumo: window.__L.count('insumo-mod-off'),
  salida: window.__L.count('salida-mod-off'), tronco: window.__L.count('tronco') }))()`)
check('L3 horno mod-off: al romper entrega por id (fantasmas con su id)',
  modoffFurn2.insumo === 3 && modoffFurn2.salida === 2 && modoffFurn2.tronco === 2,
  JSON.stringify(modoffFurn2))
await page(`window.__L.furnModOff.dispose()`)

// L4: cofre mod-off al recargar + entrega por id
await page(`(() => {
  const slots = new Array(27).fill(null)
  slots[0] = { id: 'item-mod-off', amount: 7 }
  slots[1] = { id: 'stick', amount: 5 }
  localStorage.setItem('mcp.world.chests.progmodoff', JSON.stringify({ v: 1, chests: { '91,40': slots } }))
  window.__L.fillAll(window.__L.G.BLOCKS.cobblestone)
  return 'seeded' })()`)
const modoffChest1 = await page(`(async () => {
  const { installChest } = await import('/assets/js/shell/chest.js')
  const L = window.__L
  L.chestModOff = installChest(null, { overlay: L.shell.overlay, player: L.player, map: L.map, camera: L.shell.camera, worldId: 'progmodoff' })
  const c = L.chestModOff.chests.get(91, 40)
  return c ? c.contents().map(s => (s.type?.name ?? s.type?.id) + 'x' + s.amount) : null })()`)
check('L4 cofre mod-off: restore conserva fantasma y stick real (ITEMS)',
  modoffChest1?.join(',') === 'item-mod-offx7,stickx5', JSON.stringify(modoffChest1))
await page(`window.__L.freeSlots(3)`)
await waitUntil(() => page(`!window.__L.chestModOff.chests.get(91, 40)`), 8000, 'purge entrega cofre mod-off')
const modoffChest2 = await page(`(() => ({ fantasma: window.__L.count('item-mod-off'),
  stick: window.__L.count('stick') }))()`)
check('L4 cofre mod-off: entrega por id al purgar huérfano',
  modoffChest2.fantasma === 7 && modoffChest2.stick === 5, JSON.stringify(modoffChest2))
await page(`window.__L.chestModOff.dispose()`)

// L5: mesa huérfana — cerrar con bolsa llena no pierde; al romper con panel
// abierto el stash persiste por su coordenada y vuelve si hay mesa de nuevo
const mesaLife1 = await page(`(() => {
  const wb = window.__game.shell.workbench
  const L = window.__L
  L.inv.clearAll()
  L.inv.add_item(L.G.BLOCKS.cobblestone, 3)
  wb.open(${mesaTile.x}, ${mesaTile.y})
  const v = wb.view
  const cobbleSlot = (() => { for (let y = 0; y < L.inv.data.length; y++) for (let x = 0; x < 9; x++) {
    const e = L.inv.data[y][x]; if ((e.type?.name ?? e.type?.id) === 'cobblestone' && e.amount > 0) return { row: y, col: x } } return null })()
  v.insertFromBag(cobbleSlot.row, cobbleSlot.col)
  L.fillAll(L.G.BLOCKS.cobblestone) // bolsa llena: ya no cabe la celda al cerrar
  const closedFull = wb.close()
  return { closedFull, isOpen: wb.isOpen, cell0: v.cells[0] ? v.cells[0].amount : null }
})()`)
check('L5 mesa: cerrar con bolsa llena mantiene el panel abierto (sin pérdida)',
  mesaLife1.closedFull === false && mesaLife1.isOpen && mesaLife1.cell0 === 1,
  JSON.stringify(mesaLife1))
await page(`window.__L.map.set_map({ x: ${mesaTile.x}, y: ${mesaTile.y} }, window.__L.G.BLOCKS.air)`)
await waitUntil(() => page(`!window.__game.shell.workbench.isOpen`), 8000, 'auto-cierre mesa rota')
// El stash se escribe con debounce de 700 ms: esperar al raw, no leer al instante.
await waitUntil(() => page(`(() => {
  const raw = JSON.parse(localStorage.getItem('mcp.world.workbench.${''}' + window.__game.shell.worldId) ?? 'null')
  return raw?.stashes?.['${mesaTile.x},${mesaTile.y}']?.cells?.[0]?.id === 'cobblestone' })()`),
  8000, 'stash persistido tras romper la mesa')
const mesaLife2 = await page(`(() => {
  const raw = JSON.parse(localStorage.getItem('mcp.world.workbench.${''}' + window.__game.shell.worldId) ?? 'null')
  const c0 = window.__game.shell.workbench.stashAt(${mesaTile.x}, ${mesaTile.y})?.cells?.[0]
  return { raw: raw?.stashes?.['${mesaTile.x},${mesaTile.y}'] ?? null,
    stashAt: c0 ? { id: c0.type?.name ?? c0.type?.id, amount: c0.amount } : null }
})()`)
check('L5 mesa rota con panel abierto: stash persistido en su coordenada (no entregado solo)',
  mesaLife2.raw?.cells?.[0]?.id === 'cobblestone' && mesaLife2.raw?.cells?.[0]?.amount === 1,
  JSON.stringify(mesaLife2.raw))
await page(`(() => {
  window.__L.map.set_map({ x: ${mesaTile.x}, y: ${mesaTile.y} }, window.__L.G.BLOCKS.trabajo)
  window.__game.shell.workbench.open(${mesaTile.x}, ${mesaTile.y})
  return true })()`)
await sleep(500)
const mesaLife3 = await page(`(() => {
  const wb = window.__game.shell.workbench
  return { isOpen: wb.isOpen, cell0: wb.view.cells[0] ? (wb.view.cells[0].type?.name ?? wb.view.cells[0].type?.id) + 'x' + wb.view.cells[0].amount : null }
})()`)
check('L5 mesa huérfana: si vuelve la mesa a la coordenada, el stash se restaura',
  mesaLife3.isOpen && mesaLife3.cell0 === 'cobblestonex1', JSON.stringify(mesaLife3))
await page(`(() => { window.__L.freeSlots(2); return window.__game.shell.workbench.close() })()`)

// L6: purgeBroken de horno sin `new Cord` por frame (fuente)
const purgeSrc = await page(`(async () => {
  const text = await (await fetch('/assets/js/shell/furnace.js')).text()
  const start = text.indexOf('const purgeBroken')
  const end = text.indexOf('const open', start)
  return text.slice(start, end) })()`)
check('L6 purgeBroken (horno) sin new Cord y con getXY',
  purgeSrc.includes('getXY') && !purgeSrc.includes('new Cord('), purgeSrc.slice(0, 120).replace(/\s+/g, ' '))

// ---------- L7: mod real desactivado — rotura de cofre/horno por id ----------
// Camino real completo: test-mod activado aporta bloque-patata; se mete en
// un cofre y como salida de un horno; se desactiva el mod (clearMod real del
// loader) y se rompen los bloques con el camino de player.do/purgeBroken.
const modReal = await page(`(async () => {
  const L = window.__L
  const idOf = t => t?.id ?? t?.name ?? null
  L.countId = id => { let n = 0; for (const r of L.inv.data) for (const e of r) if (idOf(e.type) === id) n += e.amount || 0; return n }
  const reg = () => { try { return globalThis.__mods?.api?.getRegistries?.() ?? null } catch { return null } }
  let wasEnabled = Boolean(reg()?.blocks?.['bloque-patata'])
  if (!wasEnabled && globalThis.__mods?.loader?.enable)
    await globalThis.__mods.loader.enable('test-mod')
  const type = L.G.BLOCKS['bloque-patata'] ?? reg()?.blocks?.['bloque-patata'] ?? null
  L._patataType = type
  return { wasEnabled, hasType: Boolean(type), id: type ? idOf(type) : null }
})()`)
check('L7 mod real: test-mod aporta bloque-patata (id propio)', modReal.hasType && modReal.id === 'bloque-patata',
  JSON.stringify(modReal))

await page(`(async () => {
  const L = window.__L
  const { Player } = await import('/assets/js/game/player.js')
  L._Player = Player
  L.shell.survival.setMode('survival')
  L.inv.clearAll()
  const type = L._patataType
  L.map.set_map({ x: 95, y: 40 }, L.G.BLOCKS.cofre)
  const chest = L.shell.chest.at(95, 40)
  chest.add(type, 3)
  return { inChest: chest.contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount) }
})()`)
const modDisabled = await page(`(() => {
  globalThis.__mods.loader.disable('test-mod')
  let registered = null
  try { registered = Boolean(globalThis.__mods.api.getRegistries()?.blocks?.['bloque-patata']) } catch {}
  return { registered }
})()`)
console.log(`DIAG L7 tras disable: bloque-patata en registro=${modDisabled.registered}`)
const chestFull = await page(`(() => {
  const L = window.__L
  L.fillAll(L.G.BLOCKS.cobblestone)
  const canBreak = L.shell.chest.canBreak(95, 40, L.inv)
  const doRes = L.player.do(L._Player.Action.ATTACK, { x: 95, y: 40 }, { mined: true })
  const chest = L.shell.chest.chests.get(95, 40)
  return { canBreak, doRes, tile: L.map.getXY(95, 40)?.name ?? L.map.getXY(95, 40)?.id,
    contents: chest ? chest.contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount) : null,
    patataBag: L.countId('bloque-patata') }
})()`)
check('L7 cofre mod-off con bolsa llena: no rompe y el contenido queda intacto',
  chestFull.canBreak === false && chestFull.doRes === false && chestFull.tile === 'cofre' &&
  chestFull.contents?.join(',') === 'bloque-patatax3' && chestFull.patataBag === 0,
  JSON.stringify(chestFull))
const chestFree = await page(`(() => {
  const L = window.__L
  L.freeSlots(2)
  const doRes = L.player.do(L._Player.Action.ATTACK, { x: 95, y: 40 }, { mined: true })
  return { doRes, tile: L.map.getXY(95, 40)?.name ?? L.map.getXY(95, 40)?.id,
    patataBag: L.countId('bloque-patata'), cofreBag: L.count('cofre') }
})()`)
check('L7 cofre mod-off con sitio: rompe y entrega por id (sin transmutar)',
  chestFree.doRes === true && chestFree.tile === 'air' &&
  chestFree.patataBag === 3 && chestFree.cofreBag === 1, JSON.stringify(chestFree))

// Horno con salida de mod (mod ya desactivado): rotura con la bolsa recién
// llenada por el drop conserva la salida huérfana; con sitio se entrega.
await page(`(() => {
  const L = window.__L
  L.map.set_map({ x: 96, y: 40 }, L.G.BLOCKS.horno)
  const f = L.shell.furnace.at(96, 40)
  f.outputType = L._patataType
  f.outputAmount = 2
  f.bump()
  // Sin pila de patatas en la bolsa (se fusionaría sin necesitar hueco):
  // sus huecos se rellenan de cobblestone y solo queda libre el del drop.
  for (const e of L.inv.data.flat())
    if (e.type?.id === 'bloque-patata') { e.type = L.G.BLOCKS.cobblestone; e.amount = 64 }
  const cobbleEntry = L.inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === 'cobblestone')
  if (cobbleEntry) { cobbleEntry.type = L.G.BLOCKS.air; cobbleEntry.amount = 0; L.inv.bump() }
  const doRes = L.player.do(L._Player.Action.ATTACK, { x: 96, y: 40 }, { mined: true })
  return { doRes, tile: L.map.getXY(96, 40)?.name ?? L.map.getXY(96, 40)?.id }
})()`)
await sleep(1200)
const furnOrphan = await page(`(() => {
  const f = window.__L.shell.furnace.furnaces.get(96, 40)
  return { alive: Boolean(f), output: f?.outputAmount ?? null,
    outputId: f?.outputType?.id ?? f?.outputType?.name ?? null,
    patataBag: window.__L.countId('bloque-patata') }
})()`)
check('L7 horno mod-off: sin sitio la salida se conserva huérfana (no se purga)',
  furnOrphan.alive && furnOrphan.output === 2 && furnOrphan.outputId === 'bloque-patata' &&
  furnOrphan.patataBag === 0, JSON.stringify(furnOrphan))
await page(`(() => {
  const L = window.__L
  let n = 0
  for (const e of L.inv.data.flat()) {
    if (n >= 2) break
    if ((e.type?.name ?? e.type?.id) === 'cobblestone') { e.type = L.G.BLOCKS.air; e.amount = 0; n++ }
  }
  L.inv.bump()
  return n })()`)
await waitUntil(() => page(`!window.__L.shell.furnace.furnaces.get(96, 40)`), 8000, 'purge horno mod-off')
const furnDelivered = await page(`window.__L.countId('bloque-patata')`)
check('L7 horno mod-off: con sitio purgeBroken entrega la salida por id',
  furnDelivered === 2, `patataBag=${furnDelivered} (2 del horno, sin pila previa en bolsa)`)
await page(`(async () => { await globalThis.__mods.loader.enable('test-mod'); return true })()`).catch(() => {})

// ---------- L8: fantasma por id tras RECARGAR con el mod desactivado ----------
// Camino que L7 no ejercita: deserialize real (cofre/horno/bolsa) resolviendo
// por id vía blockForId con el mod OFF tras una recarga de página.
const ghostSetup = await page(`(async () => {
  const L = window.__L
  const type = L.G.BLOCKS['bloque-patata'] ?? null
  L.map.set_map({ x: 97, y: 40 }, L.G.BLOCKS.cofre)
  const chest = L.shell.chest.at(97, 40)
  chest.add(type, 4)
  L.map.set_map({ x: 98, y: 40 }, L.G.BLOCKS.horno)
  const f = L.shell.furnace.at(98, 40)
  f.outputType = type
  f.outputAmount = 3
  f.bump()
  L.shell.chest.save()
  L.shell.furnace.save()
  return { chest: chest.contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount),
    bagPatata: L.countId('bloque-patata') }
})()`)
check('L8 setup: bloque-patata real en cofre x4 y salida de horno x3 antes de recargar',
  ghostSetup.chest.join(',') === 'bloque-patatax4', JSON.stringify(ghostSetup))
await page(`window.__mods.loader.disable('test-mod')`)
await sleep(1000)
await navigate(`${BASE}/game.html?world=${WORLD_ID}&noautostruct=1&nonpcs=1&nofauna=1`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.chest)`, 25000)
await sleep(900)
await isolate()
const ghostAfter = await page(`(async () => {
  const shell = globalThis.__game.shell
  const inv = shell.player.inventory
  const idOf = t => t?.id ?? t?.name ?? null
  const countId = id => { let n = 0; for (const r of inv.data) for (const e of r) if (idOf(e.type) === id) n += e.amount || 0; return n }
  const { Player } = await import('/assets/js/game/player.js')
  const G = await import('/assets/js/graphics/game_assets.js')
  window.__L = { shell, G, inv, map: shell.map, player: shell.player, countId, _Player: Player }
  let registered = null
  try { registered = Boolean(globalThis.__mods.api.getRegistries()?.blocks?.['bloque-patata']) } catch {}
  const chest = shell.chest.chests.get(97, 40)
  const f = shell.furnace.furnaces.get(98, 40)
  const slot0 = chest?.slots?.[0]
  return { registered,
    chestContents: chest ? chest.contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount) : null,
    chestSlotId: slot0 ? idOf(slot0.type) : null,
    chestSlotName: slot0 ? (slot0.type?.name ?? null) : null,
    furnOutput: f ? [idOf(f.outputType), f.outputAmount] : null,
    bagPatata: countId('bloque-patata') }
})()`)
check('L8 recarga con mod off: cofre/horno/bolsa restauran el fantasma por id (sin transmutar a pasto)',
  ghostAfter.registered === false &&
  ghostAfter.chestContents?.join(',') === 'bloque-patatax4' &&
  ghostAfter.chestSlotId === 'bloque-patata' && ghostAfter.chestSlotName === 'bloque-patata' &&
  ghostAfter.furnOutput?.join() === 'bloque-patata,3' && ghostAfter.bagPatata === 2,
  JSON.stringify(ghostAfter))
const ghostBreak = await page(`(() => {
  const L = window.__L
  const doChest = L.player.do(L._Player.Action.ATTACK, { x: 97, y: 40 }, { mined: true })
  const afterChest = { tile: L.map.getXY(97, 40)?.name ?? L.map.getXY(97, 40)?.id,
    patata: L.countId('bloque-patata') }
  const doFurn = L.player.do(L._Player.Action.ATTACK, { x: 98, y: 40 }, { mined: true })
  return { doChest, afterChest, doFurn }
})()`)
await waitUntil(() => page(`window.__L.countId('bloque-patata') === 9`), 8000, 'purge horno fantasma')
const ghostDelivered = await page(`(() => {
  const L = window.__L
  const stacks = []
  for (const r of L.inv.data) for (const e of r)
    if ((e.type?.id ?? e.type?.name) === 'bloque-patata') stacks.push({ id: e.type?.id, amount: e.amount })
  return { stacks, furnTile: L.map.getXY(98, 40)?.name ?? L.map.getXY(98, 40)?.id,
    furnGone: !L.shell.furnace.furnaces.get(98, 40) }
})()`)
check('L8 rotura con sitio: entrega fantasma por id exacta (4 cofre + 3 horno, sin transmutar)',
  ghostBreak.doChest === true && ghostBreak.afterChest.tile === 'air' &&
  ghostBreak.afterChest.patata === 6 && ghostBreak.doFurn === true &&
  ghostDelivered.furnTile === 'air' && ghostDelivered.furnGone &&
  ghostDelivered.stacks.length === 1 && ghostDelivered.stacks[0].amount === 9 &&
  ghostDelivered.stacks[0].id === 'bloque-patata',
  JSON.stringify({ ghostBreak, ghostDelivered }))
const ghostMerge = await page(`(async () => {
  const L = window.__L
  await globalThis.__mods.loader.enable('test-mod')
  const real = L.G.BLOCKS['bloque-patata'] ?? null
  const added = real ? L.inv.add_item(real, 1) : 0
  const stacks = []
  for (const r of L.inv.data) for (const e of r)
    if ((e.type?.id ?? e.type?.name) === 'bloque-patata') stacks.push(e.amount)
  return { realId: real?.id ?? null, added, stacks }
})()`)
check('L8 reactivar el mod: el tipo real se fusiona por id con el fantasma (sin duplicar stacks)',
  ghostMerge.realId === 'bloque-patata' && ghostMerge.added === 1 &&
  ghostMerge.stacks.length === 1 && ghostMerge.stacks[0] === 10, JSON.stringify(ghostMerge))

// ---------- L9: payload hostil de bolsa (amount sin clamp en el restore) ----------
await page(`(() => {
  localStorage.setItem('mcp.world.inventory.proghostil', JSON.stringify({ v: 1,
    data: [[{ id: 'tronco', amount: 9999 }, { id: 'wood', amount: -5 },
      { id: 'stick', amount: 0 }, { id: 'carbon', amount: 64.9 }]],
    selected: { x: 1, y: 2 }, slot: 27 }))
  return true })()`)
const hostile = await page(`(async () => {
  const L = window.__L
  const { attachInventoryPersistence } = await import('/assets/js/game/inventory.js')
  const handle = attachInventoryPersistence({
    inventory: L.inv, player: L.player, worldId: 'proghostil',
    resolveType: id => L.G.BLOCKS[id] ?? L.G.ITEMS[id] ?? null })
  const cells = L.inv.data[0].slice(0, 4).map(e => ({ id: e.type?.id ?? e.type?.name, amount: e.amount }))
  handle.dispose()
  return { cells, slot: L.player.selected_slot }
})()`)
check('L9 bolsa hostil: amount 9999 capa a 64, <=0 se descarta, slot restaurado',
  hostile.cells[0].id === 'tronco' && hostile.cells[0].amount === 64 &&
  hostile.cells[1].amount === 0 && hostile.cells[2].amount === 0 &&
  hostile.cells[3].id === 'carbon' && hostile.cells[3].amount === 64 &&
  hostile.slot === 27, JSON.stringify(hostile))

// ---------- resumen ----------
console.log('\nTABLA DE TIEMPOS (ms de reloj; headless puede estirarlos, las ratios mandan):')
for (const [k, v] of timings)
  console.log(`  ${k}: ${v == null ? 'null' : v}`)
console.log(`  partida total: ${Date.now() - tStart}ms`)
const ev = getEvents()
const realErrors = ev.exception.filter(e => !/favicon|404/.test(e.text))
console.log(`\nExcepciones JS: ${realErrors.length}`)
for (const e of realErrors.slice(0, 5)) console.log('  EXC', e.text, e.url, e.line)
const passed = results.filter(r => r.pass).length
console.log(`TOTAL-PROGRESSION ${passed}/${results.length} PASS`)
await close()
process.exit(passed === results.length && realErrors.length === 0 ? 0 : 1)
