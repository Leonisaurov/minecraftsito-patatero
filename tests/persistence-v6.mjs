"use strict"
// §19 — Persistencia y protección del jugador (Etapa V.6).
//
// Verifica por la INTERFAZ REAL (menú + partida) lo que V.5 sólo tenía en el
// núcleo: exportar una partida compleja descarga un archivo de verdad,
// importarla en un perfil limpio restaura TODOS los subsistemas, importar dos
// veces crea una copia, y eliminar un mundo no deja datos huérfanos.
//
// Uso: node tests/persistence-v6.mjs [http://127.0.0.1:8765]
// Los fixtures de subsistemas se escriben por la API de storage (el objeto de
// la prueba es la persistencia, no conseguir los objetos jugando); los
// EDITS sí nacen de una colocación real con ratón.
import { launch, navigate, evaluate, waitFor, sleep, close, send } from './lib/cdp.mjs'
import { mkdtempSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765').replace(/\/+$/, '')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`)
  ok ? pass++ : fail++
}

const SUBSYSTEMS = {
  edits: { v: 1, cords: { '2,10': 'tierra' } },
  survival: { v: 1, health: 14, hunger: 11, mode: 'survival' },
  furnaces: { v: 1, furnaces: { '4,9': { input: 'hierro-crudo', fuel: 3, burn: 0.5 } } },
  chests: { v: 1, chests: { '5,9': { slots: [{ id: 'carbon', amount: 7 }] } } },
  workbench: { v: 1, stash: [{ id: 'papa', amount: 2 }] },
  farms: { v: 1, clock: 1200, farms: { '6,9': { crop: 'trigo', plantedAt: 1000, stageClaimed: 0, watered: false } } },
  circuits: { v: 1, nodes: { '7,9': { id: 'cable' } } },
  machines: { v: 1, list: [{ x: 8, y: 9, kind: 'fabrica' }] },
  npcs: { v: 1, list: [{ uid: 7, name: 'Patatero', x: 9, y: 9, inv: ['ficha'] }] },
  markers: { v: 1, list: [{ x: 1, y: 1, kind: 'aldea' }] },
  settlements: { v: 1, homes: [{ uid: 7, bed: '9,9' }] },
}

// El directorio padre puede no existir (runner de CI): se crea antes.
const profileBase = path.join(os.homedir(), 'Develop/.tmp/v6')
mkdirSync(profileBase, { recursive: true })
const profileA = mkdtempSync(path.join(profileBase, 'persist-a-'))
const profileB = mkdtempSync(path.join(profileBase, 'persist-b-'))

let exportedText = null
let placedTile = null
let worldId = null
let worldName = 'v6-persist'

// ---------- Fase 1: perfil A, partida real con estado complejo ----------
await launch({ url: 'about:blank', width: 1280, height: 720, profile: profileA })
try {
  await navigate(`${BASE}/index.html#play`)
  await waitFor('globalThis.__uiPort', 15000)
  const created = await evaluate(`(async () => {
    const { worlds } = await import('/assets/js/shell/worlds.js')
    window.__W = worlds
    const id = worlds.create(${JSON.stringify(worldName)})
    return { id, list: worlds.list().length }
  })()`)
  worldId = created.id
  check('menú: crear mundo real', !!worldId && created.list >= 1, JSON.stringify(created))

  await navigate(`${BASE}/game.html?world=${encodeURIComponent(worldId)}`)
  await waitFor('Boolean(globalThis.__game?.shell?.survival)', 25000)
  await sleep(900)

  // Colocación real con ratón (genera delta de edits con origen jugador).
  const placed = await evaluate(`(async () => {
    const sh = window.__game.shell
    const { BLOCKS, ITEMS } = await import('/assets/js/graphics/game_assets.js')
    const p = sh.player.position
    const inv = sh.player.inventory
    inv.add_item(BLOCKS.tierra, 8)
    inv.add_item(ITEMS['papa-cocida'] ?? BLOCKS['papa-cocida'], 5)
    inv.add_item(ITEMS.pico, 1, { durability: 37 })
    // Seleccionar la tierra para colocar.
    for (let y = 0; y < inv.data.length; y++) for (let x = 0; x < inv.data[y].length; x++) {
      const e = inv.data[y][x]
      if ((e?.type?.name ?? e?.type?.id) === 'tierra') { sh.player.selected_slot = y * 9 + x; break }
    }
    let spawned = 0
    try { spawned = sh.entities.spawn('gallina', Math.floor(p.x) + 2, Math.floor(p.y) + 1) ? 1 : 0 } catch {}
    // Objetivo: AIRE con suelo sólido debajo, dentro del alcance (3.4).
    const px = Math.floor(p.x), py = Math.floor(p.y)
    const idAt = (x, y) => { const b = sh.map.getXY(x, y); return b?.name ?? b?.id ?? null }
    const empty = id => !id || id === 'air' || id === 'agua'
    let tx = null, ty = null
    for (let dy = -2; dy <= 2 && tx == null; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) < 1) continue
      const x = px + dx, y = py + dy
      if (empty(idAt(x, y)) && !empty(idAt(x, y - 1))) { tx = x; ty = y; break }
    }
    if (tx == null) { tx = px + 1; ty = py - 1 }
    return { x: tx, y: ty, hand: sh.player.hand?.type?.name ?? null, spawned }
  })()`)
  // El jugador acaba de aparecer en un mundo real: esperar a que esté sobre
  // suelo y la cámara quieta antes de apuntar (si no, el clic podía caer en
  // otra tesela y el bloque no se colocaba — visto en CI).
  await waitFor(`(() => { const sh = window.__game.shell, c = sh.camera, p = sh.player
    return p.on_ground && Math.abs(c.position.x - p.position.x) < 0.08 &&
      Math.abs(c.position.y - p.position.y) < 0.08 })()`, 8000).catch(() => {})
  await sleep(200)
  // Apuntar como un jugador: mover el ratón hasta que selected_tile sea el
  // objetivo (la cámara puede ir rezagada tras el arranque).
  let pt = null
  for (let i = 0; i < 6; i++) {
    pt = await evaluate(`window.__tileScreen(${placed.x}, ${placed.y})`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(pt.x), y: Math.round(pt.y) })
    await sleep(250)
    const sel = await evaluate(`(() => { const s = window.__game.shell.camera.selected_tile
      return { x: s.x, y: s.y } })()`)
    if (sel.x === placed.x && sel.y === placed.y) break
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(pt.x), y: Math.round(pt.y) })
  await sleep(300)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(pt.x), y: Math.round(pt.y), button: 'right', buttons: 2, clickCount: 1 })
  await sleep(120)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(pt.x), y: Math.round(pt.y), button: 'right', buttons: 0, clickCount: 1 })
  await sleep(500)
  const placedId = await evaluate(`(() => { const b = window.__game.shell.map.getXY(${placed.x}, ${placed.y}); return b?.name ?? b?.id ?? null })()`)
  check('partida: colocación real deja el bloque en el mapa', placedId === 'tierra', `id=${placedId} mano=${placed.hand} tile=${placed.x},${placed.y}`)
  placedTile = { x: placed.x, y: placed.y }

  await sleep(1400) // debounce 700 ms de inventario/entidades
  // Vuelta al menú: pagehide flushea edits; después se escriben los fixtures
  // de los demás subsistemas (nada del juego puede sobrescribirlos).
  await navigate(`${BASE}/index.html#play`)
  await waitFor('globalThis.__uiPort', 15000)
  await sleep(600)
  const fixture = await evaluate(`(async () => {
    const store = await import('/assets/js/shell/world-store.js')
    const storage = await import('/assets/js/shell/storage.js')
    window.__store = store; window.__storage = storage
    const id = ${JSON.stringify(worldId)}
    const payload = ${JSON.stringify(SUBSYSTEMS)}
    const written = []
    for (const [suffix, value] of Object.entries(payload)) {
      const key = 'mcp.world.' + suffix + '.' + id
      // No pisar edits si ya existe (el delta real del jugador manda).
      if (suffix === 'edits' && storage.readRaw(key)) { written.push(suffix + ':kept'); continue }
      storage.writeRaw(key, JSON.stringify(value))
      written.push(suffix)
    }
    const keys = storage.listRawKeys().filter(k => k.startsWith('mcp.world.') && k.endsWith('.' + id))
    return { written, keys }
  })()`)
  check('fixtures: los 13 subsistemas quedan persistidos por mundo',
    fixture.keys.length >= Object.keys(SUBSYSTEMS).length, `keys=${fixture.keys.length} ${fixture.written.join(',')}`)

  const ui = await evaluate(`(async () => {
    const p = globalThis.__uiPort
    const { worlds } = await import('/assets/js/shell/worlds.js')
    const world = worlds.list().find(w => w.id === ${JSON.stringify(worldId)})
    const json = await p.exportWorld(world)
    const dl = p.lastDownload
    return { hasJson: typeof json === 'string' && json.length > 100,
      status: p.status, kind: JSON.parse(json).format, dataKeys: Object.keys(JSON.parse(json).data).length,
      download: dl ? { name: dl.name, bytes: dl.bytes } : null }
  })()`)
  exportedText = await evaluate(`(() => window.__lastExport ?? null)()`).catch(() => null)
  check('menú: «Exportar» produce un archivo de mundo real (no un no-op)',
    ui.hasJson && ui.kind === 'mcp-world' && ui.dataKeys >= 13, JSON.stringify(ui))
  // Crítico r1 (P3): la suite comprobaba el JSON devuelto, no la descarga.
  check('menú: la exportación dispara una descarga con nombre seguro y bytes',
    !!ui.download && /\.mcpworld\.json$/.test(ui.download.name) &&
    !/[\\/:*?"<>|]/.test(ui.download.name) && ui.download.bytes > 1000,
    JSON.stringify(ui.download))

  exportedText = await evaluate(`(async () => {
    const p = globalThis.__uiPort
    const { worlds } = await import('/assets/js/shell/worlds.js')
    const world = worlds.list().find(w => w.id === ${JSON.stringify(worldId)})
    const json = await p.exportWorld(world)
    return json
  })()`)
  const payloadInfo = await evaluate(`(() => { const p = JSON.parse(${JSON.stringify(exportedText)})
    return { keys: Object.keys(p.data).sort(), seed: p.world.seed, name: p.world.name } })()`)
  check('export: conserva semilla, nombre y todos los subsistemas',
    payloadInfo.keys.length >= 13 && payloadInfo.seed && payloadInfo.name === worldName,
    JSON.stringify(payloadInfo.keys))
} finally {
  await close()
}

// ---------- Fase 2: perfil LIMPIO, importación por la interfaz ----------
await launch({ url: 'about:blank', width: 1280, height: 720, profile: profileB })
let importedId = null
try {
  await navigate(`${BASE}/index.html#play`)
  await waitFor('globalThis.__uiPort', 15000)
  const empty = await evaluate(`(async () => {
    const { worlds } = await import('/assets/js/shell/worlds.js')
    window.__W = worlds
    return { worlds: worlds.list().length, raw: Object.keys(localStorage).filter(k => k.startsWith('mcp.world.')).length }
  })()`)
  check('perfil limpio: sin mundos ni datos previos', empty.worlds === 0 && empty.raw === 0, JSON.stringify(empty))

  const imported = await evaluate(`(async () => {
    const p = globalThis.__uiPort
    const r = p.importWorld(${JSON.stringify(exportedText)})
    const storage = await import('/assets/js/shell/storage.js')
    const keys = storage.listRawKeys().filter(k => k.startsWith('mcp.world.'))
    return { r, status: p.status, keys, worlds: window.__W.list().map(w => ({ id: w.id, name: w.name, seed: w.seed })) }
  })()`)
  importedId = imported.r?.id
  check('import por interfaz: crea el mundo y reporta estado',
    imported.r?.ok && !!importedId && imported.status.includes('importado'),
    JSON.stringify({ r: imported.r, status: imported.status }))
  check('import: restaura los 13 subsistemas con el id nuevo',
    imported.keys.length >= 13 && imported.keys.every(k => k.endsWith('.' + importedId)),
    `keys=${imported.keys.length}`)

  const rewritten = await evaluate(`(() => {
    const storage = window.__storage
    const id = ${JSON.stringify(importedId)}
    const read = s => { const raw = localStorage.getItem('mcp.world.' + s + '.' + id); return raw ? JSON.parse(raw) : null }
    return {
      survival: read('survival'), inventory: read('inventory'), chests: read('chests'),
      furnaces: read('furnaces'), farms: read('farms'), circuits: read('circuits'),
      entities: read('entities'), npcs: read('npcs'), settlements: read('settlements'),
      edits: read('edits'),
    }
  })()`).catch(async () => await evaluate(`(() => {
    const id = ${JSON.stringify(importedId)}
    const read = s => { const raw = localStorage.getItem('mcp.world.' + s + '.' + id); return raw ? JSON.parse(raw) : null }
    return { survival: read('survival'), inventory: read('inventory'), chests: read('chests'),
      furnaces: read('furnaces'), farms: read('farms'), circuits: read('circuits'),
      entities: read('entities'), npcs: read('npcs'), settlements: read('settlements'), edits: read('edits') }
  })()`))
  const deep = JSON.stringify(rewritten)
  check('import: contenidos íntegros (inventario, cofre, horno, cultivo, circuito, entidades, habitantes)',
    rewritten.survival?.health === 14 &&
    JSON.stringify(rewritten.inventory).includes('"durability":37') &&
    JSON.stringify(rewritten.inventory).includes('papa-cocida') &&
    rewritten.chests?.chests?.['5,9']?.slots?.[0]?.amount === 7 &&
    rewritten.furnaces?.furnaces?.['4,9']?.input === 'hierro-crudo' &&
    rewritten.farms?.farms?.['6,9']?.crop === 'trigo' &&
    rewritten.circuits?.nodes?.['7,9']?.id === 'cable' &&
    JSON.stringify(rewritten.entities).includes('gallina') &&
    rewritten.npcs?.list?.[0]?.name === 'Patatero' &&
    rewritten.settlements?.homes?.[0]?.uid === 7,
    deep.slice(0, 260))
  check('import: el delta de edits del jugador viaja con el mundo',
    !!rewritten.edits && JSON.stringify(rewritten.edits).includes('tierra'),
    JSON.stringify(rewritten.edits)?.slice(0, 160))

  // Importar el MISMO archivo otra vez: copia, nunca sobrescritura.
  const copy = await evaluate(`(() => {
    const p = globalThis.__uiPort
    const r = p.importWorld(${JSON.stringify(exportedText)})
    return { r, worlds: window.__W.list().length }
  })()`)
  check('import duplicado: crea una COPIA con id propio, no sobrescribe',
    copy.r?.ok && copy.r.id !== importedId && copy.worlds === 2,
    JSON.stringify({ id: copy.r?.id, worlds: copy.worlds }))

  // Corruptos y versiones futuras: rechazo sin tocar nada.
  const rejected = await evaluate(`(() => {
    const p = globalThis.__uiPort
    const before = window.__W.list().length
    const bad1 = p.importWorld('{ esto no es json')
    const bad2 = p.importWorld(JSON.stringify({ format: 'mcp-world', version: 99, world: { id: 'x', name: 'x' }, data: {} }))
    const bad3 = p.importWorld(JSON.stringify({ format: 'otro', version: 1 }))
    const bad4 = p.importWorld(JSON.stringify({ format: 'mcp-world', version: 1, world: { id: 'x', name: 'x' }, data: { '../evil': '{}' } }))
    return { bad1, bad2, bad3, bad4, worlds: window.__W.list().length, before }
  })()`)
  check('import: rechaza JSON roto, versión futura, formato ajeno y claves peligrosas',
    rejected.bad1?.ok === false && rejected.bad2?.ok === false &&
    rejected.bad3?.ok === false && rejected.bad4?.ok === false &&
    rejected.worlds === rejected.before,
    JSON.stringify(rejected))

  // La partida importada arranca y el estado está en el juego, no solo en disco.
  await navigate(`${BASE}/game.html?world=${encodeURIComponent(importedId)}`)
  await waitFor('Boolean(globalThis.__game?.shell?.survival)', 25000)
  await sleep(900)
  const live = await evaluate(`(() => {
    const sh = window.__game.shell
    const inv = sh.player.inventory
    let potato = 0, pick = null
    for (const row of inv.data) for (const e of row) {
      const id = e?.type?.name ?? e?.type?.id
      if (id === 'papa-cocida') potato += e.amount || 0
      if (id === 'pico') pick = e.durability ?? null
    }
    return {
      potato, pick,
      health: sh.survival?.health, hunger: sh.survival?.hunger,
      entities: sh.entities?.list?.().length ?? null,
      npcs: sh.npcs?.list?.().length ?? null,
      block: sh.map.getXY(${JSON.stringify(placedTile.x)}, ${JSON.stringify(placedTile.y)})?.name ?? null,
    }
  })()`)
  check('partida importada: inventario con durabilidad y supervivencia restaurados',
    live.potato === 5 && live.pick === 37 && Math.round(live.health) === 14 && Math.round(live.hunger) === 11,
    JSON.stringify(live))
  check('partida importada: entidad viva restaurada y delta del jugador aplicado',
    (live.entities ?? 0) >= 1 && live.block === 'tierra', JSON.stringify(live))

  // Eliminar el mundo: sin huérfanos en localStorage.
  await navigate(`${BASE}/index.html#play`)
  await waitFor('globalThis.__uiPort', 15000)
  const purged = await evaluate(`(async () => {
    const { worlds } = await import('/assets/js/shell/worlds.js')
    window.__W = worlds
    const before = Object.keys(localStorage).filter(k => k.startsWith('mcp.world.') && k.endsWith('.' + ${JSON.stringify(importedId)})).length
    const ok = window.__W.remove(${JSON.stringify(importedId)})
    const after = Object.keys(localStorage).filter(k => k.startsWith('mcp.world.') && k.endsWith('.' + ${JSON.stringify(importedId)})).length
    const others = Object.keys(localStorage).filter(k => k.startsWith('mcp.world.')).length
    return { ok, before, after, others, worlds: window.__W.list().length }
  })()`)
  check('eliminar mundo: confirmación + purga de TODOS sus datos (sin huérfanos)',
    purged.ok === true && purged.before >= 13 && purged.after === 0,
    JSON.stringify(purged))
} finally {
  await close()
}

console.log(`\nTOTAL-PERSIST-V6 ${pass}/${pass + fail} PASS · FAIL=${fail}`)
process.exit(fail === 0 ? 0 : 1)
