"use strict"
// Agente B (Etapa III): progresión agrícola real en mundo nuevo (patrón de
// progression.mjs: ratón/teclado CDP reales para minar/colocar/labrar/
// plantar/cosechar; handlers de vista vía evaluate para mesa/horno).
// Sin comandos de dar (/give): los únicos atajos del arnés son (a) el
// registro TEMPORAL de cultivos con tiempos cortos (registerCrop replace),
// (b) el grant directo por API de 2 semillas (no existe generación salvaje
// de papa en esta etapa — el bioma patatero de C la traerá — y el trigo
// salvaje solo aparece en bioma seco), y (c) fijar durabilidad/hambre a
// valores concretos para los asserts dirigidos de desgaste/comida.
// El host de granjas se instala a mano (patrón verify-b): game-shell lo
// cableará el orquestador al integrar.
import { launch, navigate, evaluate, waitFor, shot, sleep, send, key, close, tempProfile } from '../../lib/cdp.mjs'
import { mkdir } from 'node:fs/promises'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8932').replace(/\/*$/, '')
const OUT = new URL('../../results/agriculture/', import.meta.url).pathname
await mkdir(OUT, { recursive: true })

const results = []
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

// ---------- ratón/teclado CDP (mismo patrón que progression.mjs) ----------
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

async function mouseTile(tile) {
  // V.6: un tile sin x/y numéricos producía __tileScreen(NaN) y, por la
  // corrección de alcance de abajo, dejaba player.position en NaN (el
  // personaje desaparecía y el resto de la sonda fallaba en cascada).
  // Falla pronto y con el nombre del tile, nunca corrompe el estado.
  if (!Number.isFinite(tile?.x) || !Number.isFinite(tile?.y))
    throw new Error(`mouseTile: tile sin coordenadas numéricas: ${JSON.stringify(tile)}`)
  // Etapa V: un aldeano cruzando puede abrir el diálogo al colocar un
  // bloque (clic derecho junto a él); la vista bloquea el mundo y congela
  // la mira. Antes de apuntar se cierra cualquier vista abierta.
  await page(`(() => { const vs = window.__A.shell.overlay?.views ?? []
    for (const v of vs) { if (v?.isOpen && typeof v.hide === 'function') v.hide() }
    return true })()`).catch(() => {})

  await waitUntil(() => page(`(() => { const c = window.__A.camera, p = window.__A.player.position
    return Math.abs(c.position.x - p.x) < 0.08 && Math.abs(c.position.y - p.y) < 0.08 })()`),
    4000, 'cámara asentada').catch(() => {})
  // Si el objetivo quedó fuera del alcance (el caminar se atascó en una cuesta,
  // un árbol o agua), se acerca al jugador como haría él y se avisa por log:
  // la sonda es de agricultura, no de navegación.
  const far = await page(`(() => {
    const pl = window.__A?.player ?? window.__game?.frame?.player
    const cam = window.__A?.camera ?? window.__game?.frame?.camera
    if (!pl?.position || !cam?.position) return null
    const p = pl.position
    const dx = ${tile.x} - p.x
    if (!Number.isFinite(dx) || Math.abs(dx) <= 2) return null
    p.x = ${tile.x} + (dx > 0 ? -1.2 : 1.2)
    p.y = ${tile.y} + 0.2
    if (pl.velocity) { pl.velocity.x = 0; pl.velocity.y = 0 }
    cam.position.x = p.x
    cam.position.y = p.y
    return { from: Math.round(p.x - dx), to: Math.round(p.x) }
  })()`)
  if (far)
    console.log(`DIAG objetivo ${tile.x},${tile.y} fuera de alcance: jugador acercado a ${far.to} (estaba en ${far.from})`)
  await sleep(250)
  let lastPos = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const pos = await page(`(() => {
      return window.__tileScreen(${Math.floor(tile.x)}, ${Math.floor(tile.y)})
    })()`)
    lastPos = pos
    await mouse('mouseMoved', pos.x, pos.y)
    await sleep(350)
    const sel = await page(`(() => { const s = window.__A.camera.selected_tile
      return { x: s.x, y: s.y } })()`)
    if (sel.x === Math.floor(tile.x) && sel.y === Math.floor(tile.y))
      return pos
  }
  const diag = await page(`(() => { const sh = window.__A.shell, cam = sh.camera, p = sh.player
    return {
      sel: cam.selected_tile ? { x: cam.selected_tile.x, y: cam.selected_tile.y } : null,
      cam: { x: +cam.position.x.toFixed(2), y: +cam.position.y.toFixed(2), ts: cam.tile_size },
      player: { x: +p.position.x.toFixed(2), y: +p.position.y.toFixed(2), vy: +p.velocity.y.toFixed(2) },
      blocking: globalThis.__game?.isUiBlocking?.() ?? null,
      consoleOpen: globalThis.__commands?.isOpen ?? null,
      views: (sh.overlay?.views ?? []).filter(v => v.isOpen).map(v => v.constructor?.name),
      npcsNear: (sh.npcs?.list?.() ?? []).map(n => Math.floor(n.position.x) + ',' + Math.floor(n.position.y)).slice(0, 6),
      structs: (sh.structures?.list?.() ?? []).map(q => q.id + ':' + (q.built ? 'B' : q.skipped ? 'S:' + q.reason : 'P')),
    } })()`).catch(() => null)
  throw new Error(`mouseTile: selected_tile no es ${tile.x},${tile.y} pt=${JSON.stringify(lastPos)} diag=${JSON.stringify(diag)}`)
}

async function mineTile(tile, timeoutMs = 45000) {
  const pos = await mouseTile(tile)
  const t0 = Date.now()
  let ok = false
  await mouse('mousePressed', pos.x, pos.y)
  try {
    await waitUntil(async () => {
      const id = idName(await page(`window.__A.idAt(${tile.x}, ${tile.y})`))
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
    await waitUntil(async () => idName(await page(`window.__A.idAt(${tile.x}, ${tile.y})`)) === wantId,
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

async function clearAhead(dir) {
  const targets = await page(`(() => {
    const p = window.__A.player, pos = p.position
    const aheadX = ${dir} > 0 ? Math.floor(pos.x + (p.size?.x ?? 0.876))
      : Math.floor(pos.x - 0.01)
    const by = Math.floor(pos.y)
    return [by, by + 1, by - 1].map(y => {
      const b = window.__A.map.getXY(aheadX, y)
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
  let lastDiagAt = 0
  try {
    while (Date.now() - t0 < timeoutMs) {
      const pos = await page(`({ x: window.__A.player.position.x, y: window.__A.player.position.y })`)
      if (Math.abs(pos.x - tx) < 0.55)
        return { ok: true, pos, ms: Date.now() - t0 }
      // V.6: si el jugador se aleja muchísimo del destino, algo raro pasa
      // (muerte+respawn, empuje, posición no finita): se registra para el triaje.
      if (Date.now() - lastDiagAt > 2000) {
        lastDiagAt = Date.now()
        if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || Math.abs(pos.x - tx) > 30) {
          const d = await page(`(() => { const p = window.__A.player, s = window.__A.survival
            return { x: p.position.x, y: p.position.y, vx: p.velocity.x, vy: p.velocity.y,
              hp: s?.health, dead: s?.dead ?? null, onGround: p.on_ground,
              spawn: (() => { try { return window.__A.map.spawnPoint?.() ?? null } catch { return null } })() } })()`).catch(() => null)
          console.log(`DIAG walkToX raro tx=${tx} pos=${JSON.stringify(pos)} det=${JSON.stringify(d)}`)
        }
      }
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
        await sleep(500)
        const pos2 = await page(`window.__A.pos()`)
        if (Math.abs(pos2.x - lastPos.x) < 0.05) {
          if (held) { await keyUpRaw(held); held = null }
          await clearAhead(want === 'd' ? 1 : -1)
          lastPos = await page(`window.__A.pos()`)
          lastMoveAt = Date.now()
        }
      }
      await sleep(150)
    }
    const pos = await page(`({ x: window.__A.player.position.x, y: window.__A.player.position.y })`)
    return { ok: false, pos, ms: Date.now() - t0 }
  } finally {
    if (held) await keyUpRaw(held).catch(() => {})
    await sleep(150)
  }
}

// ---------- arranque: mundo real nuevo ----------
// Perfil ÚNICO por ejecución: run-all encadena probes con el mismo puerto
// y localStorage del perfil por defecto podía arrastrar mundos/estado de
// Etapa V (estructuras/habitantes) a este arnés de terreno primitivo.
const probeProfile = tempProfile('agriculture-profile-')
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
      if (idOf(e.type)?.toLowerCase() === id && e.amount > 0) { if (seen++ === skip) return { row: y, col: x, idx: y * 9 + x, amount: e.amount } }
    }
    return null
  }
  const entryOf = id => {
    for (const r of inv.data) for (const e of r) if (idOf(e.type)?.toLowerCase() === id && e.amount > 0)
      return { durability: e.durability ?? null, amount: e.amount, type: idOf(e.type) }
    return null
  }
  window.__A = {
    shell, map: shell.map, player: shell.player, camera: shell.camera,
    inv, survival: shell.survival, count, findSlot, entryOf,
    idAt: (x, y) => { const b = shell.map.getXY(x, y); return b ? { name: b.name ?? b.id } : null },
    pos: () => ({ x: shell.player.position.x, y: shell.player.position.y }),
    counts: () => Object.fromEntries(['tronco','wood','stick','trabajo','pico','pico-hierro','azada','cobblestone','horno','cofre','carbon','trigo-4','semilla-trigo','semilla-papa','papa','papa-cocida','papa-1','hierro-crudo','lingote-hierro','huevo'].map(id => [id, count(id)])),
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
  return { worldId: shell.worldId, total, hand: window.__A.handId(), mode: shell.survival.mode }
})()`)
check('mundo real nuevo: bolsa vacía', boot.total === 0 && boot.mode === 'survival', JSON.stringify(boot))
const WORLD_ID = boot.worldId
// Etapa V: este arnés prueba el terreno PRIMITIVO (vetas, labranza); las
// estructuras que el escaneo automático materializa cerca del jugador
// alteran ese terreno. Se desactiva SOLO en el mundo de la sonda (la
// generación normal sigue igual en partidas reales).
await page(`(() => { const sh = globalThis.__game.shell
  sh.structures?.setAutoScan?.(false)
  sh.npcs?.setPaused?.(true)
  // El cerebro NO se detiene solo con el hook de npcs: corre dentro del
  // frame de EntityHost. Se congela el host (el jugador usa su propia
  // Entity, así que física/minería del arnés siguen intactas).
  if (sh.entities?.host) sh.entities.host.update = () => {}
  return { autoScan: sh.structures?.autoScan ?? null, npcsPaused: sh.npcs?.paused ?? null } })()`)

// ---------- asserts unitarios dirigidos (tablas, menas, registro) ----------
const unit = await page(`(async () => {
  const B = await import('/assets/js/game/blocks.js')
  const C = await import('/assets/js/game/crops.js')
  const F = await import('/assets/js/game/furnace.js')
  const G = await import('/assets/js/graphics/game_assets.js')
  const shell = globalThis.__game.shell
  const find = (id, x0, x1, y0, y1) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      if ((shell.map.getXY(x, y)?.name ?? shell.map.getXY(x, y)?.id) === id) return { x, y }
    }
    return null
  }
  const carbon = find('carbon-mineral', -60, 60, 1, 40)
  const hierro = find('hierro-mineral', -80, 80, 1, 30)?.y !== undefined
    ? 'found-scan-below'
    : null
  let hierroDeep = null
  for (let x = -80; x <= 80 && !hierroDeep; x++) {
    const h = shell.map.heightAt(x)
    for (let y = 1; y <= h - 7; y++) {
      if ((shell.map.getXY(x, y)?.name) === 'hierro-mineral') { hierroDeep = { x, y, h }; break }
    }
  }
  return {
    foods: Object.fromEntries(Object.entries(B.FOODS).map(([k, v]) => [k, v.hunger])),
    durability: B.TOOL_DURABILITY,
    damage: B.TOOL_DAMAGE,
    stackTool: B.stackLimitFor('pico-hierro'), stackCubo: B.stackLimitFor('cubo'), stackWood: B.stackLimitFor('wood'),
    dropCarbon: B.dropFor('carbon-mineral')?.type?.name,
    dropIron: B.dropFor('hierro-mineral')?.type?.name,
    dropLabrada: B.dropFor('labrada')?.type?.name,
    dropPapa3: B.dropFor('papa-3')?.type?.name,
    dropPapa1: B.dropFor('papa-1'),
    smeltPapa: F.smeltFor('papa')?.outputId, smeltIron: F.smeltFor('hierro-crudo')?.outputId,
    smeltEgg: F.smeltFor('huevo')?.outputId,
    crops: C.listCrops().map(c => ({ id: c.id, stages: c.stages.length, grow: c.growSeconds, seed: c.seedItem })),
    trigoSeedAlt: C.cropForSeed('trigo-4')?.id,
    papaSeedAlt: C.cropForSeed('papa')?.id,
    stageAt: C.stageIndexAt(C.getCrop('trigo'), 49 * 2),
    carbonFound: !!carbon, hierroDeep,
    rules: shell.survival.listRules(),
  }
})()`)
check('FOODS: tabla completa (empanadilla 8, papa 3/+7, zanahoria 4, huevo 2/+5, leche 2)',
  unit.foods.empanadillas === 8 && unit.foods.papa === 3 && unit.foods['papa-cocida'] === 7 &&
  unit.foods.zanahoria === 4 && unit.foods.huevo === 2 && unit.foods['huevo-cocido'] === 5 && unit.foods.leche === 2,
  JSON.stringify(unit.foods))
check('durabilidad/espadas: usos y daño por material, stackLimit 1',
  unit.durability.pico === 60 && unit.durability['pico-piedra'] === 130 && unit.durability['pico-hierro'] === 250 &&
  unit.durability.azada === 90 && unit.damage.espada === 2 && unit.damage['espada-hierro'] === 5 &&
  unit.stackTool === 1 && unit.stackCubo === 1 && unit.stackWood === 64,
  JSON.stringify({ d: unit.durability, dmg: unit.damage }))
check('menas: drops carbón/hierro-crudo, labrada→tierra, papa inmadura sin botín',
  unit.dropCarbon === 'carbon' && unit.dropIron === 'hierro-crudo' && unit.dropLabrada === 'tierra' &&
  unit.dropPapa3 === 'papa' && unit.dropPapa1 === null,
  JSON.stringify(unit))
check('fundición: papa→papa-cocida, hierro-crudo→lingote-hierro, huevo→huevo-cocido',
  unit.smeltPapa === 'papa-cocida' && unit.smeltIron === 'lingote-hierro' && unit.smeltEgg === 'huevo-cocido',
  JSON.stringify({ papa: unit.smeltPapa, iron: unit.smeltIron, egg: unit.smeltEgg }))
check('cultivos vanilla registrados (trigo 4 etapas, papa/zanahoria 3) y semillas alternativas',
  unit.crops.length === 3 && unit.trigoSeedAlt === 'trigo' && unit.papaSeedAlt === 'papa' &&
  unit.stageAt === 1,
  JSON.stringify(unit.crops))
check('mapa real: existen carbon-mineral somero e hierro-mineral profundo (>12 o y<=4)',
  unit.carbonFound && !!unit.hierroDeep &&
  ((unit.hierroDeep.h - unit.hierroDeep.y) > 12 || unit.hierroDeep.y <= 4),
  JSON.stringify({ carbon: unit.carbonFound, hierro: unit.hierroDeep }))
check('reglas survival: dayLength 600 [120,3600] y hostiles true por defecto',
  unit.rules.find(r => r.name === 'dayLength')?.value === 600 &&
  unit.rules.find(r => r.name === 'hostiles')?.value === true,
  JSON.stringify(unit.rules))

// Offline del reloj agrícola: blob con savedAt hace 2 h y clock 100 → ~7300.
const offline = await page(`(async () => {
  const { installFarms } = await import('/assets/js/shell/farms.js')
  const shell = globalThis.__game.shell
  localStorage.setItem('mcp.world.farms.farmofftest', JSON.stringify({
    v: 1, clock: 100, savedAt: Date.now() - 2 * 3600 * 1000,
    farms: { '1,2': { crop: 'trigo', plantedAt: 0, stageClaimed: 0, watered: false } },
  }))
  const f = installFarms({ map: shell.map, player: shell.player, camera: shell.camera, worldId: 'farmofftest' })
  const out = { clock: f.clock, kept: f.has(1, 2) }
  f.dispose()
  localStorage.removeItem('mcp.world.farms.farmofftest')
  return out
})()`)
check('reloj agrícola: al recargar acredita tiempo real (tope 8 h)',
  offline.clock > 7200 && offline.clock < 7400 && offline.kept === true, JSON.stringify(offline))

// ---------- registro temporal + instalación del host real ----------
await page(`(async () => {
  const C = await import('/assets/js/game/crops.js')
  C.registerCrop({
    id: 'trigo', seedItem: 'semilla-trigo', seedAlternatives: ['trigo-4'],
    stages: ['trigo', 'trigo-2', 'trigo-3', 'trigo-4'], growSeconds: [2, 3, 3],
    drops: [
      { item: 'trigo-4', amount: 1, chance: 1 },
      { item: 'semilla-trigo', amount: 1, chance: 0.5 },
    ],
  }, { replace: true })
  C.registerCrop({
    id: 'papa', seedItem: 'semilla-papa', seedAlternatives: ['papa'],
    stages: ['papa-1', 'papa-2', 'papa-3'], growSeconds: [2, 3],
    drops: [
      { item: 'papa', amount: 1, chance: 1 },
      { item: 'semilla-papa', amount: 1, chance: 0.5 },
    ],
  }, { replace: true })
  const shell = globalThis.__game.shell
  const { installFarms } = await import('/assets/js/shell/farms.js')
  shell.farms ??= installFarms({ map: shell.map, player: shell.player, camera: shell.camera, world: shell.world, worldId: shell.worldId })
  // Grant del arnés (API directa, no /give): sin salvaje de papa/trigo en esta etapa.
  const G = await import('/assets/js/graphics/game_assets.js')
  shell.player.inventory.add_item(G.ITEMS['semilla-trigo'], 2)
  shell.player.inventory.add_item(G.ITEMS['semilla-papa'], 2)
  return { farms: !!shell.farms, clock: shell.farms.clock }
})()`)

// ---------- congelación de cultivo de mod off (corrección crítico) ----------
// Plantar con def temporal, avanzar a etapa 1, unregisterCrop, advanceClock
// (1000) —si el reloj no congela lo desconocido, maduraría a la final—,
// re-register y materialize: la etapa se conserva; luego reanuda.
const freezeTest = await page(`(async () => {
  const C = await import('/assets/js/game/crops.js')
  const G = await import('/assets/js/graphics/game_assets.js')
  const shell = globalThis.__game.shell
  const farms = shell.farms
  const def = {
    id: 'off-test', seedItem: 'semilla-trigo', seedAlternatives: [],
    stages: ['trigo', 'trigo-2', 'trigo-3'], growSeconds: [2, 2],
    drops: [{ item: 'trigo-3', amount: 1, chance: 1 }],
  }
  // Las etapas trigo* pertenecen al cultivo vanilla (cropForStage purgaría
  // el registro ajeno): se retira temporalmente y se restaura al final.
  const vanillaTrigo = C.getCrop('trigo')
  C.unregisterCrop('trigo')
  C.registerCrop(def, { replace: true })
  const p = shell.player.position, map = shell.map
  let soil = null
  for (let x = Math.floor(p.x) - 6; x <= Math.floor(p.x) + 6 && !soil; x++) {
    const h = map.heightAt(x)
    if ((map.getXY(x, h + 1)?.name ?? map.getXY(x, h + 1)?.id) === 'air') soil = { x, y: h }
  }
  if (!soil) return { error: 'sin suelo' }
  map.set_map(soil, G.BLOCKS.labrada)
  window.__A.selectId('semilla-trigo')
  const planted = farms.plantAt(soil.x, soil.y, C.getCrop('off-test'))
  farms.advanceClock(3)
  const stageBefore = map.getXY(soil.x, soil.y + 1)?.name ?? map.getXY(soil.x, soil.y + 1)?.id
  C.unregisterCrop('off-test')
  farms.advanceClock(1000)
  C.registerCrop(def, { replace: true })
  const view = farms.materialize(soil.x, soil.y + 1)
  const stageAfter = map.getXY(soil.x, soil.y + 1)?.name ?? map.getXY(soil.x, soil.y + 1)?.id
  farms.advanceClock(5)
  const stageResumed = map.getXY(soil.x, soil.y + 1)?.name ?? map.getXY(soil.x, soil.y + 1)?.id
  // Limpieza dirigida: el cultivo de prueba no debe estorbar al resto.
  map.set_map({ x: soil.x, y: soil.y + 1 }, G.BLOCKS.air)
  farms.onBlockBroken(soil.x, soil.y + 1, 'trigo-3')
  map.set_map(soil, G.BLOCKS.pasto)
  C.unregisterCrop('off-test')
  if (vanillaTrigo) C.registerCrop(vanillaTrigo, { replace: true })
  return { planted, stageBefore, stageAfter, stageResumed, viewStage: view?.stage ?? null }
})()`)
check('mod off: advanceClock(1000) no madura el cultivo (etapa conservada) y al reactivar reanuda',
  freezeTest.planted === true && freezeTest.stageBefore === 'trigo-2' &&
  freezeTest.stageAfter === 'trigo-2' && freezeTest.viewStage === 1 &&
  freezeTest.stageResumed === 'trigo-3',
  JSON.stringify(freezeTest))

// ---------- minar troncos con ratón real (x4) ----------
async function mineTrunkColumn() {
  const candidates = await page(`(() => {
    const p = window.__A.player.position, map = window.__A.map
    const px = Math.floor(p.x), py = Math.floor(p.y)
    const out = []
    for (let x = px - 50; x <= px + 50; x++) {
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
    if (!arrived) continue
    const freshYs = await page(`(() => {
      const py = Math.floor(window.__A.player.position.y)
      const out = []
      for (let y = py - 2; y <= py + 3; y++) {
        const b = window.__A.map.getXY(${scan.x}, y)
        if ((b?.name ?? b?.id) === 'tronco') out.push(y)
      }
      return out })()`)
    let mined = 0
    for (const ty of freshYs.slice(0, 3)) {
      const before = await page(`window.__A.count('tronco')`)
      const r = await mineTile({ x: scan.x, y: ty }).catch(() => ({ ok: false }))
      const after = await page(`window.__A.count('tronco')`)
      if (r.ok && after === before + 1) mined++
    }
    if (mined > 0) return { ok: true, mined }
  }
  return { ok: false, mined: 0 }
}

for (let tree = 0; tree < 8; tree++) {
  const total = await page(`window.__A.count('tronco')`)
  if (total >= 4) break
  const r = await mineTrunkColumn()
  console.log(`DIAG arbol ${tree}: mined=${r.mined} total=${await page(`window.__A.count('tronco')`)}`)
  if (!r.ok && total === 0) break
}
{
  const n = await page(`window.__A.count('tronco')`)
  check('minar tronco a mano x4 (ratón mantenido)', n >= 4, `tronco=${n}`)
}

// ---------- crafteo personal 2x2 con clics reales ----------
async function clickInvSlot(row, col) {
  // Esperar a que el layout del inventario sea válido y estable: tras abrir,
  // slotPos puede devolver (0,0)/métricas viejas un frame más (en integrado
  // con luz/spawner el primer layout tarda más y el clic caía fuera).
  let pt = null
  for (let i = 0; i < 30 && !pt; i++) {
    const cand = await page(`(() => {
      const v = window.__A.inv.main
      const p = v.slotPos(${row}, ${col})
      const m = v.metrics()
      const cw = window.__A.shell.camera?.size ?? 0
      return { x: p.x + m.entry / 2, y: p.y + m.entry / 2, entry: m.entry, cw }
    })()`)
    if (cand.entry > 0 && cand.x > 0 && cand.y > 0) pt = cand
    else await sleep(150)
  }
  if (!pt) throw new Error(`clickInvSlot ${row},${col}: sin layout válido`)
  await mouse('mouseMoved', pt.x, pt.y)
  await mouse('mousePressed', pt.x, pt.y)
  await sleep(140)
  await mouse('mouseReleased', pt.x, pt.y)
  await sleep(220)
}
const openInv = async () => {
  const open = await page(`window.__A.player.is_inventory_open`)
  if (!open) { await key('e'); await waitUntil(() => page(`window.__A.player.is_inventory_open`), 6000); await sleep(400) }
}
const closeInv = async () => {
  const open = await page(`window.__A.player.is_inventory_open`)
  if (open) { await key('e'); await waitUntil(() => page(`!window.__A.player.is_inventory_open`), 6000); await sleep(300) }
}
async function moveBagToCrafting(id, craftIdx, skip = 0) {
  const slot = await page(`window.__A.findSlot('${id}', ${skip})`)
  if (!slot) throw new Error(`sin slot ${id}`)
  await clickInvSlot(slot.row, slot.col)
  await clickInvSlot(4, craftIdx)
  await sleep(200)
}
async function moveSlotToBag(row, col) {
  const dest = await page(`(() => {
    const inv = window.__A.inv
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
const craftResult = () => page(`(() => { const c = window.__A.inv.crafting[4]
  return { name: c.type?.name ?? c.type?.id, amount: c.amount } })()`)

await openInv()
const troncoTotal = await page(`window.__A.count('tronco')`)
for (let i = 0; i < 4; i++) {
  const has = await page(`window.__A.inv.crafting[0].amount > 0 &&
    (window.__A.inv.crafting[0].type?.name ?? window.__A.inv.crafting[0].type?.id) === 'tronco'`)
  if (!has) await moveBagToCrafting('tronco', 0)
  const res = await craftResult()
  if (!(res.name === 'wood' && res.amount === 4))
    throw new Error(`tronco->wood inesperado: ${JSON.stringify(res)}`)
  await moveSlotToBag(4, 4)
}
await moveSlotToBag(4, 0)
await closeInv()
{
  const c = await page(`window.__A.counts()`)
  check('tronco x4 -> wood x16 (2x2 por clics)', c.wood === 16 && c.tronco === troncoTotal - 4, JSON.stringify(c))
}

// stick x4 (dos crafts de 2 wood) y trabajo
async function craftPersonalStick() {
  await openInv()
  await moveBagToCrafting('wood', 0)
  await moveBagToCrafting('wood', 2)
  const res = await craftResult()
  await moveSlotToBag(4, 4)
  await moveSlotToBag(4, 0)
  await moveSlotToBag(4, 2)
  await closeInv()
  return res
}
{
  const res = await craftPersonalStick()
  check('wood+wood -> stick x4', res.name === 'stick' && res.amount === 4, JSON.stringify(res))
}
await openInv()
for (let idx = 0; idx < 4; idx++)
  await moveBagToCrafting('wood', idx)
{
  const res = await craftResult()
  await moveSlotToBag(4, 4)
  for (let idx = 0; idx < 4; idx++)
    await moveSlotToBag(4, idx)
  check('2x2 wood -> trabajo x1', res.name === 'trabajo' && res.amount === 1, JSON.stringify(res))
}
await closeInv()

// ---------- colocar mesa y fabricar azada + pico de madera ----------
async function placeBlock(id, preferredDir = 1) {
  const sel = await page(`window.__A.selectId('${id}')`)
  if (!sel) return { ok: false, why: `sin ${id} en bolsa` }
  const tries = []
  const offsets = [[2 * preferredDir, 0], [-2 * preferredDir, 0], [2 * preferredDir, 1],
    [-2 * preferredDir, 1], [3 * preferredDir, 0], [-3 * preferredDir, 0],
    [preferredDir, 1], [-preferredDir, 1]]
  for (const [dx, dy] of offsets) {
    const pos = await page(`window.__A.pos()`)
    const tile = { x: Math.floor(pos.x) + dx, y: Math.floor(pos.y) + dy }
    const cur = idName(await page(`window.__A.idAt(${tile.x}, ${tile.y})`))
    if (cur !== 'air') { tries.push(`${tile.x},${tile.y}=${cur}`); continue }
    const r = await holdRightUntil(tile, id)
    if (r.ok) return { ok: true, tile, ...r }
    tries.push(`${tile.x},${tile.y} sin colocar`)
  }
  return { ok: false, why: tries.join('; ') }
}

const placedMesa = await placeBlock('trabajo', 1)
check('colocar mesa (trabajo)', placedMesa.ok, JSON.stringify(placedMesa.tile ?? placedMesa.why))
const mesaTile = placedMesa.tile
async function openMesa() {
  // La mesa puede quedar fuera de pantalla tras volver de excavar: acercarse.
  const pos = await page(`window.__A.pos()`)
  if (Math.abs(pos.x - mesaTile.x) > 3)
    await walkToX(mesaTile.x - 2, 30000)
  await rightClickTile(mesaTile)
  await waitUntil(() => page(`window.__A.shell.workbench.isOpen`), 7000, 'mesa abierta')
}

/**
 * Patrón de mesa fiel a progression.mjs: inserción secuencial del primer
 * material (rellena desde la celda 0), un inserto del segundo que cae en la
 * primera celda libre y se devuelve con returnCell (eso selecciona su slot),
 * y luego returnCell por celda vacía concreta re-seleccionando el slot.
 * returnCell(celda ocupada) DEVUELVE a la bolsa: nunca se toca una celda ya
 * correcta en la segunda pasada.
 */
async function mesaCraft2(firstId, firstCount, secondId, secondCells) {
  await openMesa()
  const setup = await page(`(() => {
    const v = window.__A.shell.workbench.view
    for (let i = 0; i < ${firstCount}; i++) {
      const cur = window.__A.findSlot('${firstId}')
      if (cur) v.insertFromBag(cur.row, cur.col)
    }
    const s = window.__A.findSlot('${secondId}')
    if (s) v.insertFromBag(s.row, s.col)
    const landed = v.cells.findIndex((c, i) => i >= ${firstCount} && c &&
      (c.type?.name ?? c.type?.id) === '${secondId}')
    if (landed >= 0) v.returnCell(landed)
    v.refresh()
    return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null), landed }
  })()`)
  for (const idx of secondCells) {
    await page(`(() => {
      const v = window.__A.shell.workbench.view
      const cur = window.__A.findSlot('${secondId}')
      if (cur) window.__A.inv.selected = { x: cur.col, y: cur.row }
      v.returnCell(${idx})
      v.refresh()
      return true })()`)
  }
  const res = await page(`(() => {
    const v = window.__A.shell.workbench.view
    v.refresh()
    return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null),
      result: v._result.amount > 0 ? (v._result.type?.name ?? v._result.type?.id) + 'x' + v._result.amount : null }
  })()`)
  const crafted = await page(`(() => {
    const v = window.__A.shell.workbench.view
    const made = v.craft()
    const closed = window.__A.shell.workbench.close()
    return { made, closed }
  })()`)
  console.log(`DIAG mesaCraft2 setup=${JSON.stringify(setup)} res=${JSON.stringify(res)} crafted=${JSON.stringify(crafted)}`)
  return { ...res, ...crafted }
}

/** Anillo de un solo material (horno): 3 arriba en secuencial + resto por celdas. */
async function mesaRingCraft(id, restCells) {
  await openMesa()
  await page(`(() => {
    const v = window.__A.shell.workbench.view
    for (let i = 0; i < 3; i++) {
      const cur = window.__A.findSlot('${id}')
      if (cur) v.insertFromBag(cur.row, cur.col)
    }
    v.refresh()
    return true })()`)
  for (const idx of restCells) {
    await page(`(() => {
      const v = window.__A.shell.workbench.view
      const cur = window.__A.findSlot('${id}')
      if (cur) window.__A.inv.selected = { x: cur.col, y: cur.row }
      v.returnCell(${idx})
      v.refresh()
      return true })()`)
  }
  const res = await page(`(() => {
    const v = window.__A.shell.workbench.view
    v.refresh()
    return { cells: v.cells.map(c => c ? (c.type?.name ?? c.type?.id) + 'x' + c.amount : null),
      result: v._result.amount > 0 ? (v._result.type?.name ?? v._result.type?.id) + 'x' + v._result.amount : null }
  })()`)
  const crafted = await page(`(() => {
    const v = window.__A.shell.workbench.view
    const made = v.craft()
    const closed = window.__A.shell.workbench.close()
    return { made, closed }
  })()`)
  console.log(`DIAG mesaRingCraft res=${JSON.stringify(res)} crafted=${JSON.stringify(crafted)}`)
  return { ...res, ...crafted }
}

{
  const r = await mesaCraft2('wood', 2, 'stick', [4, 7])
  const c = await page(`window.__A.counts()`)
  check('mesa: azada (2 wood + 2 stick en L)', r.made === 1 && c.azada === 1, `made=${r.made} azada=${c.azada}`)
}
{
  const r = await mesaCraft2('wood', 3, 'stick', [4, 7])
  const c = await page(`window.__A.counts()`)
  check('mesa: pico de madera', r.made === 1 && c.pico === 1, `made=${r.made} pico=${c.pico}`)
}
await page(`window.__A.selectEmpty()`)

// ---------- labrar + sembrar trigo y papa ----------
async function findSoilTiles(n) {
  return page(`(() => {
    const p = window.__A.player.position, map = window.__A.map
    const px = Math.floor(p.x)
    const out = []
    for (let x = px - 14; x <= px + 14 && out.length < ${n}; x++) {
      const h = map.heightAt(x)
      const id = map.getXY(x, h)?.name ?? map.getXY(x, h)?.id
      const above = map.getXY(x, h + 1)?.name ?? map.getXY(x, h + 1)?.id
      if ((id === 'pasto' || id === 'tierra' || id === 'grass') && above === 'air' &&
          !out.some(t => Math.abs(t.x - x) < 2))
        out.push({ x, y: h })
    }
    return out
  })()`)
}

// Con el spawner cableado (integrado), un animal junto al suelo intercepta
// el clic derecho y come la semilla: es el comportamiento correcto del
// juego (alimentar manda sobre plantar). Esta sonda es de agricultura:
// retira la fauna y apaga el spawner para aislar el cultivo.
await page(`(() => {
  const sh = window.__game.shell
  try { sh.spawner?.dispose?.() } catch {}
  try { for (const e of sh.entities?.list?.() ?? []) sh.entities.despawn(e.uid) } catch {}
  return true
})()`)

const soils = await findSoilTiles(2)
check('superficie con suelo labrable (pasto/tierra con aire encima)', soils.length >= 2, JSON.stringify(soils))
const soilA = soils[0]
const soilB = soils[1]

await walkToX(soilA.x - 1, 25000)
await page(`window.__A.selectId('azada')`)
{
  // Labrar: el cursor va SOBRE la labrada (el suelo), no sobre la planta.
  await rightClickTile(soilA)
  const id = idName(await page(`window.__A.idAt(${soilA.x}, ${soilA.y})`))
  const az = await page(`window.__A.entryOf('azada')`)
  check('labrar con azada: pasto→labrada y durabilidad 90→89',
    (id === 'labrada' || id === 'labrada-humeda') && az?.durability === 89,
    `id=${id} azada=${JSON.stringify(az)}`)
}
const plantA = { x: soilA.x, y: soilA.y + 1 }
{
  const before = await page(`window.__A.count('semilla-trigo')`)
  await page(`window.__A.selectId('semilla-trigo')`)
  await rightClickTile(soilA)
  await sleep(400)
  const after = await page(`window.__A.count('semilla-trigo')`)
  const at = idName(await page(`window.__A.idAt(${plantA.x}, ${plantA.y})`))
  const rec = await page(`(() => { const f = window.__A.shell.farms
    return f?.get(${plantA.x}, ${plantA.y}) ?? null })()`)
  check('sembrar trigo: INTERACT con semilla sobre labrada consume 1 y crea registro',
    at === 'trigo' && after === before - 1 && rec?.crop === 'trigo',
    `at=${at} before=${before} after=${after} rec=${JSON.stringify(rec)}`)
}

await walkToX(soilB.x - 1, 25000)
await page(`window.__A.selectId('azada')`)
await rightClickTile(soilB)
{
  const id = idName(await page(`window.__A.idAt(${soilB.x}, ${soilB.y})`))
  check('labrar segunda parcela (papa)', id === 'labrada' || id === 'labrada-humeda', `id=${id}`)
}
const plantB = { x: soilB.x, y: soilB.y + 1 }
{
  const before = await page(`window.__A.count('semilla-papa')`)
  await page(`window.__A.selectId('semilla-papa')`)
  await rightClickTile(soilB)
  await sleep(400)
  const after = await page(`window.__A.count('semilla-papa')`)
  const at = idName(await page(`window.__A.idAt(${plantB.x}, ${plantB.y})`))
  check('sembrar papa: consume 1 semilla-papa y aparece papa-1',
    at === 'papa-1' && after === before - 1, `at=${at} before=${before} after=${after}`)
}
await page(`window.__A.selectEmpty()`)
await snap(`${OUT}/01-sembrado.png`)

// ---------- crecimiento real con tiempos cortos del registro temporal ----------
{
  const t0 = Date.now()
  await waitUntil(async () => idName(await page(`window.__A.idAt(${plantA.x}, ${plantA.y})`)) === 'trigo-4',
    30000, 'trigo maduro')
  check('crecimiento trigo (reloj agrícola, tiempos de prueba [2,3,3])',
    true, `ms=${Date.now() - t0}`)
}
{
  const t0 = Date.now()
  await waitUntil(async () => idName(await page(`window.__A.idAt(${plantB.x}, ${plantB.y})`)) === 'papa-3',
    30000, 'papa madura')
  check('crecimiento papa (etapas papa-1..3 materializadas)',
    true, `ms=${Date.now() - t0}`)
}
await snap(`${OUT}/02-maduro.png`)

// ---------- cosechar con ATTACK ----------
{
  const before = await page(`window.__A.count('trigo-4')`)
  const clockBefore = await page(`window.__A.shell.farms.clock`)
  const r = await mineTile(plantA, 20000)
  const after = await page(`window.__A.count('trigo-4')`)
  const soil = idName(await page(`window.__A.idAt(${soilA.x}, ${soilA.y})`))
  const rec = await page(`(() => window.__A.shell.farms.get(${plantA.x}, ${plantA.y}))()`)
  check('cosechar trigo-4 con ATTACK: grano entregado, labrada intacta, registro purgado',
    r.ok && after >= before + 1 && (soil === 'labrada' || soil === 'labrada-humeda') && rec === null,
    `before=${before} after=${after} soil=${soil} clock=${clockBefore}`)
}
{
  const before = await page(`window.__A.count('papa')`)
  const r = await mineTile(plantB, 20000)
  const after = await page(`window.__A.count('papa')`)
  check('cosechar papa-3 con ATTACK: papa cruda entregada',
    r.ok && after >= before + 1, `before=${before} after=${after}`)
}
await snap(`${OUT}/03-cosechado.png`)

// ---------- excavar: cobblestone x8 + hierro profundo ----------
const oreScan = await page(`(() => {
  const map = window.__A.map
  const px = Math.floor(window.__A.player.position.x)
  // Etapa V: ignorar menas dentro de estructuras registradas (la mina-vieja
  // del escaneo automático coloca hierro de diseño; excavar ahí no prueba
  // la vena natural y el pozo cae por su galería).
  const boxes = (window.__A.shell.structures?.list?.() ?? [])
    .filter(q => q.built && q.bbox).map(q => q.bbox)
  const inStruct = (x, y) => boxes.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)
  const all = []
  for (let x = px - 120; x <= px + 10; x++) {
    const h = map.heightAt(x)
    for (let y = 1; y <= h - 7; y++) {
      if ((map.getXY(x, y)?.name) === 'hierro-mineral' && !inStruct(x, y)) all.push({ x, y, h })
    }
  }
  // Mejor vena: más mena en ±5x/±3y (la ruido /3 agrupa en vetas); desempata cercanía.
  const scored = all.map(o => ({
    ...o,
    score: all.filter(p => Math.abs(p.x - o.x) <= 5 && Math.abs(p.y - o.y) <= 3).length,
    dist: Math.abs(o.x - px),
  }))
  return scored.sort((a, b) => b.score - a.score || a.dist - b.dist).slice(0, 4)
})()`)
console.log(`DIAG menas hierro candidatas: ${JSON.stringify(oreScan)}`)
const ore = oreScan[0] || null
check('scan: hay hierro-mineral alcanzable excvando a la izquierda', !!ore, JSON.stringify(oreScan))

const surf = await page(`window.__A.pos()`)
const digStartX = ore ? ore.x + Math.max(2, Math.floor(surf.y) - ore.y) + 2 : Math.floor(surf.x) - 2
await walkToX(digStartX, 30000)
const digBase = await page(`window.__A.pos()`)
await page(`window.__A.selectId('pico')`)

async function mineAdjacentOres() {
  const tiles = await page(`(() => {
    const p = window.__A.player.position, map = window.__A.map
    const px = Math.floor(p.x), py = Math.floor(p.y)
    const out = []
    for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 2; dy++) {
      if ((map.getXY(px + dx, py + dy)?.name) === 'hierro-mineral')
        out.push({ x: px + dx, y: py + dy })
    }
    return out
  })()`)
  let got = 0
  for (const t of tiles) {
    const before = await page(`window.__A.count('hierro-crudo')`)
    const r = await mineTile(t, 25000).catch(() => ({ ok: false }))
    const after = await page(`window.__A.count('hierro-crudo')`)
    if (r.ok && after > before) got += after - before
  }
  return got
}

let digSteps = 0
let stalled = 0
for (let step = 0; step < 70; step++) {
  const st = await page(`(() => {
    const p = window.__A.player.position
    const tx = Math.floor(p.x) - 1
    const ty = Math.floor(p.y) - 1 >= 1 ? Math.floor(p.y) - 1 : Math.floor(p.y)
    const b = window.__A.map.getXY(tx, ty)
    return { tx, ty, id: b?.name ?? b?.id, cobble: window.__A.count('cobblestone'),
      iron: window.__A.count('hierro-crudo') }
  })()`)
  if (st.cobble >= 8 && st.iron >= 3) break
  if (st.ty < 1 && st.cobble >= 8) break
  digSteps++
  console.log(`DIAG escalera ${step}: ${st.id}@${st.tx},${st.ty} cobble=${st.cobble} iron=${st.iron}`)
  // Objetivo concreto: al pisar la columna de la vena, bajar en vertical
  // hasta la mena en vez de seguir la diagonal (la escalera sola la sobrepasa).
  if (ore && st.iron < 3) {
    const pp = await page(`(() => { const p = window.__A.player.position
      return { x: Math.floor(p.x), y: Math.floor(p.y) } })()`)
    if (pp.x === ore.x && pp.y > ore.y + 1) {
      await page(`window.__A.selectId('pico')`)
      await mineTile({ x: pp.x, y: pp.y - 1 }, 30000).catch(() => null)
      continue
    }
    if (pp.x === ore.x && pp.y === ore.y + 1) {
      await page(`window.__A.selectId('pico')`)
      await mineTile({ x: ore.x, y: ore.y }, 30000).catch(() => null)
    }
  }
  await mineAdjacentOres()
  // V.6: el peldaño (st) y el tile-cuerpo (bodyTile) los cubre el bucle de
  // abajo, que despeja py-1/py/py+1 de la columna de avance. Antes se minaban
  // aquí por separado (dos llamadas redundantes por paso: ~1/3 del tiempo).
  const ironNow = await page(`window.__A.count('hierro-crudo')`)
  if (st.cobble >= 8 && ironNow >= 3) break
  // V.6: un jugador real cava una escalera de 2 de alto (pies + cabeza) y
  // NO se rinde tras un único walkToX + clearAhead: reexcava la columna de
  // avance y espera a asentarse sobre suelo sólido en x-1. El jugador mide
  // ~1.8 teselas: al bajar, la fila SOBRE la cabeza (py+1) también bloquea,
  // así que se despejan las tres filas py-1/py/py+1 de la columna (hueco de
  // 2 alto efectivo). Con 1 tesela el techo bloqueaba (DIAG escalera: rendido)
  // y el pilar posterior expiraba. Esperas por ESTADO, no sleep a ojo ni
  // timeouts globales más largos. La mena que aparezca se mina (da hierro).
  let advanced = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const adv = await page(`(() => {
      const p = window.__A.player, pos = p.position
      return { cx: Math.floor(pos.x) - 1, rows: [Math.floor(pos.y) - 1, Math.floor(pos.y), Math.floor(pos.y) + 1] }
    })()`)
    await page(`window.__A.selectId('pico')`)
    for (const y of adv.rows) {
      const id = idName(await page(`window.__A.idAt(${adv.cx}, ${y})`))
      if (id && id !== 'air' && id !== 'agua' && id !== 'bedrock')
        await mineTile({ x: adv.cx, y }, 25000).catch(() => null)
    }
    const beforeX = (await page(`window.__A.pos()`)).x
    if (!Number.isFinite(beforeX)) throw new Error(`escalera: x no finito antes de caminar: ${beforeX}`)
    await walkToX(beforeX - 1, 12000)
    const landed = await waitUntil(() => page(`(() => {
      const p = window.__A.player, pos = p.position
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) throw new Error('posición no finita')
      const below = window.__A.map.getXY(Math.floor(pos.x), Math.floor(pos.y) - 1)
      const bid = below?.name ?? below?.id
      return (p.on_ground && bid && bid !== 'air' && bid !== 'agua')
        ? { x: pos.x, y: pos.y, below: bid } : null
    })()`), 4000, 'asentado sobre suelo sólido').catch(() => null)
    if (landed && landed.x < beforeX - 0.15) { advanced = landed; break }
    console.log(`DIAG escalera reintento ${attempt}: antes=${beforeX.toFixed(2)} despues=${JSON.stringify(landed)}`)
  }
  if (!advanced) {
    // No rendirse mientras queden menas: probar la columna siguiente. Sólo
    // agotar tras varios estancamientos consecutivos, con diagnóstico claro.
    if (++stalled >= 5) {
      const diag = await page(`(() => {
        const p = window.__A.player, pos = p.position
        return { pos: { x: pos.x, y: pos.y }, on_ground: !!p.on_ground,
          columna: [-1, 0, 1, 2].map(dy => {
            const x = Math.floor(pos.x) - 1, y = Math.floor(pos.y) + dy
            return x + ',' + y + ':' + (window.__A.idAt(x, y)?.name ?? 'air')
          }), hierro: window.__A.count('hierro-crudo') }
      })()`)
      console.log(`DIAG escalera: AGOTADO tras ${stalled} estancamientos ${JSON.stringify(diag)}`)
      break
    }
    continue
  }
  stalled = 0
}
await mineAdjacentOres()
{
  // Aserciones que habrían detectado el NaN y el techo antes de la cascada:
  // posición finita tras la secuencia larga, jugador sobre suelo sólido y
  // recurso realmente recogido en la bolsa (no sólo "tile es air").
  const fin = await page(`(() => { const pos = window.__A.player.position
    return { x: pos.x, y: pos.y, finite: Number.isFinite(pos.x) && Number.isFinite(pos.y) } })()`)
  check('posición finita tras la excavación en escalera', fin.finite, JSON.stringify(fin))
  const land = await page(`(() => {
    const p = window.__A.player, pos = p.position
    const below = window.__A.map.getXY(Math.floor(pos.x), Math.floor(pos.y) - 1)
    return { x: pos.x, y: pos.y, on_ground: !!p.on_ground, below: below?.name ?? below?.id ?? null }
  })()`)
  check('jugador asentado sobre suelo sólido tras bajar la escalera',
    land.on_ground && !!land.below && land.below !== 'air' && land.below !== 'agua' &&
      Number.isFinite(land.x) && Number.isFinite(land.y), JSON.stringify(land))
  const c = await page(`window.__A.counts()`)
  check('excavar hasta cobblestone x8', c.cobblestone >= 8, `cobble=${c.cobblestone} pasos=${digSteps}`)
  check('minar hierro-mineral profundo: hierro-crudo x3', c['hierro-crudo'] >= 3, `hierro=${c['hierro-crudo']}`)
}
await snap(`${OUT}/04-bajo-tierra.png`)
// Regreso: desde el pozo vertical de la vena no hay escalera de vuelta; se
// sube por pilares (salto + INTERACT real con bloque bajo los pies, la misma
// llamada que hace tryInteract) y luego se camina a la superficie.
async function pillarUp(surfX, surfY) {
  // Subir por la columna donde está el jugador (la escalera/vena ya excavada):
  // el túnel horizontal del fondo tiene el techo bajo y allí el salto no
  // despega. V.6: NO se camina antes de subir. El paseo hasta `ore.x` desde el
  // fondo del pozo se quedaba bloqueado por el muro de la escalera y el bucle
  // de desatasco acababa desbordando la posición cientos de teselas; el
  // jugador ya está junto a la vena al terminar de minar.
  let ok = false
  let timeouts = 0
  for (let i = 0; i < 40; i++) {
    const pos = await page(`window.__A.pos()`)
    if (pos.y >= surfY - 0.5) { ok = true; break }
    // V.6: despejar el techo ANTES de saltar (no esperar al timeout): el
    // jugador mide ~1.8 teselas y un bloque sobre la cabeza impide alcanzar
    // el ápice groundY+1.05. Se limpia la columna de subida y la contigua,
    // dos filas por encima de los pies, con espera de estado (tile air).
    await page(`window.__A.selectId('pico')`)
    const headCols = await page(`(() => {
      const p = window.__A.player.position
      return [Math.floor(p.x), Math.floor(p.x + 0.9)]
    })()`)
    for (const cx of headCols) {
      for (const y of [Math.floor(pos.y) + 1, Math.floor(pos.y) + 2]) {
        const id = idName(await page(`window.__A.idAt(${cx}, ${y})`))
        if (id && id !== 'air' && id !== 'agua' && id !== 'bedrock')
          await mineTile({ x: cx, y }, 20000).catch(() => null)
      }
    }
    // Salto + colocación dentro de la página (por RAF): el dt-clamp headless
    // dilata el tiempo de juego y desde Node no se sincroniza el ápice. Se
    // coloca el tile bajo los pies cuando feet >= suelo+1.05 (sin solape).
    const placed = await page(`(async () => {
      const p = window.__A.player
      if (!window.__A.selectId('tierra') && !window.__A.selectId('cobblestone'))
        return 'no-block'
      if (!p.on_ground) return 'airborne'
      const groundY = p.position.y
      // Mismo impulso que el handler de salto de game.js (PLAYER_JUMP=8).
      p.velocity.y = 8
      p.can_jump = false
      let dead = false
      const done = await new Promise(resolve => {
        const step = () => {
          if (dead) return
          const feet = p.position.y
          if (feet >= groundY + 1.05) {
            resolve(p.do(p.constructor.Action.INTERACT,
              { x: Math.floor(p.position.x), y: Math.floor(feet) - 1 }))
            return
          }
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
        setTimeout(() => { dead = true; resolve('timeout') }, 4000)
      })
      return done
    })()`).catch(() => 'eval-error')
    console.log(`DIAG pilar ${i}: placed=${JSON.stringify(placed)} pos=${JSON.stringify(await page(`window.__A.pos()`))}`)
    if (placed === 'timeout') {
      timeouts++
      if (timeouts === 2) {
        // Techo sobre la cabeza: despejar los tiles de encima y reintentar.
        // Etapa V: el jugador puede quedar bajo un techo bajo en el fondo
        // (túnel propio o nivelación cercana): despejar AMBAS columnas del
        // cuerpo y tres filas, no solo la columna floor(x)+1/+2.
        const pp = await page(`window.__A.pos()`)
        await page(`window.__A.selectId('pico')`)
        const cols = [Math.floor(pp.x), Math.floor(pp.x + 0.9)]
        for (const cx of cols) {
          for (let dy = 1; dy <= 3; dy++) {
            const t = { x: cx, y: Math.floor(pp.y) + dy }
            const id = idName(await page(`window.__A.idAt(${t.x}, ${t.y})`))
            if (id && id !== 'air' && id !== 'agua')
              await mineTile(t, 20000).catch(() => null)
          }
        }
      }
      if (timeouts >= 4) break
    } else timeouts = 0
    await sleep(600)
  }
  if (ok) {
    const w = await walkToX(surfX, 40000)
    return { ok: w.ok, pos: w.pos }
  }
  return { ok: false, pos: await page(`window.__A.pos()`) }
}
const back = await pillarUp(digBase.x, digBase.y)
check('volver a la superficie por pilares desde el pozo de la vena', back.ok, JSON.stringify(back.pos))
{
  // Assert final duro (V.6): hierro recogido + posición finita + jugador
  // sobre superficie sólida AL VOLVER. Antes no se comprobaba nada de esto
  // tras el regreso, por lo que un NaN o una caída pasaban desapercibidos.
  const settled = await waitUntil(() => page(`(() => {
    const p = window.__A.player, pos = p.position
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) throw new Error('posición no finita')
    // El cuerpo mide 0.876 de ancho: el apoyo puede estar bajo cualquiera de
    // las dos columnas que pisa (antes se miraba solo floor(x) y, de pie en el
    // borde de un bloque, la columna izquierda era aire).
    const sx = p.size?.x ?? 0.876
    const cols = [...new Set([Math.floor(pos.x), Math.floor(pos.x + sx - 1e-3)])]
    let bid = null
    for (const cx of cols) {
      const b = window.__A.map.getXY(cx, Math.floor(pos.y) - 1)
      const id = b?.name ?? b?.id
      if (id && id !== 'air' && id !== 'agua') { bid = id; break }
    }
    return (p.on_ground && bid)
      ? { x: pos.x, y: pos.y, on_ground: true, below: bid, iron: window.__A.count('hierro-crudo') } : null
  })()`), 5000, 'asentado en superficie al volver').catch(() => null)
  const end = settled ?? await page(`(() => { const p = window.__A.player, pos = p.position
    const below = window.__A.map.getXY(Math.floor(pos.x), Math.floor(pos.y) - 1)
    return { x: pos.x, y: pos.y, on_ground: !!p.on_ground,
      below: below?.name ?? below?.id ?? null, iron: window.__A.count('hierro-crudo') } })()`)
  check('estado final: hierro>=3, posición finita y sobre suelo sólido',
    end.iron >= 3 && Number.isFinite(end.x) && Number.isFinite(end.y) &&
      end.on_ground && !!end.below && end.below !== 'air' && end.below !== 'agua',
    JSON.stringify(end))
}

// ---------- horno: cocinar papa y fundir hierro ----------
const hornoCraftRes = await mesaRingCraft('cobblestone', [3, 5, 6, 7, 8])
{
  const c = await page(`window.__A.counts()`)
  check('mesa: anillo de cobblestone -> horno', hornoCraftRes.made === 1 && c.horno === 1,
    `made=${hornoCraftRes.made} counts=${JSON.stringify(c)}`)
}
const placedHorno = await placeBlock('horno', 1)
check('colocar horno', placedHorno.ok, JSON.stringify(placedHorno.tile ?? placedHorno.why))
const hornoTile = placedHorno.tile

async function smeltViaFurnace(inputId, fuelId, wantId) {
  await rightClickTile(hornoTile)
  await waitUntil(() => page(`window.__A.shell.furnace.isOpen`), 7000, 'horno abierto')
  const setup = await page(`(() => {
    const f = window.__A.shell.furnace.at(${hornoTile.x}, ${hornoTile.y})
    const inv = window.__A.inv
    const take = id => inv.data.flat().find(e => (e.type?.name ?? e.type?.id) === id && e.amount > 0)
    const e1 = take('${inputId}')
    const inOk = e1 ? (f.addInput(e1.type, 1) && inv.consume(e1, 1)) : false
    const e2 = take('${fuelId}')
    const fuelOk = e2 ? (f.addFuel(e2.type, 1) && inv.consume(e2, 1)) : false
    return { inOk, fuelOk, canCook: f.canCook }
  })()`)
  let out = null
  try {
    out = await waitUntil(() => page(`(() => {
      const f = window.__A.shell.furnace.at(${hornoTile.x}, ${hornoTile.y})
      return f.outputAmount >= 1 && (f.outputType?.name ?? f.outputType?.id) === '${wantId}'
        ? { output: f.outputAmount } : null })()`), 30000, `${wantId} listo`)
  } catch {}
  const taken = await page(`(() => {
    const t = window.__A.shell.furnace.view.takeOutput()
    window.__A.shell.furnace.close()
    return t })()`)
  return { setup, out, taken }
}

{
  const r = await smeltViaFurnace('papa', 'tronco', 'papa-cocida')
  const n = await page(`window.__A.count('papa-cocida')`)
  check('horno: papa cruda -> papa-cocida', r.out && n >= 1, JSON.stringify({ ...r, n }))
}
{
  // lingote x1 por tanda; repetir hasta tener 3
  for (let i = 0; i < 3; i++) {
    const have = await page(`window.__A.count('lingote-hierro')`)
    if (have >= 3) break
    const r = await smeltViaFurnace('hierro-crudo', 'stick', 'lingote-hierro')
    console.log(`DIAG fundir hierro ${i}: ${JSON.stringify(r)}`)
  }
  const n = await page(`window.__A.count('lingote-hierro')`)
  check('horno: hierro-crudo -> lingote-hierro x3', n >= 3, `lingote=${n}`)
}

// ---------- pico-hierro en la mesa ----------
{
  await page(`(() => { try { window.__A.shell.furnace.close() } catch {} return true })()`)
  let sticks = await page(`window.__A.count('stick')`)
  for (let i = 0; i < 2 && sticks < 2; i++) {
    const res = await craftPersonalStick()
    sticks = await page(`window.__A.count('stick')`)
    console.log(`DIAG sticks pre-pico-hierro ${i}: res=${JSON.stringify(res)} sticks=${sticks} wood=${await page(`window.__A.count('wood')`)}`)
  }
  check('sticks para el pico-hierro (>=2 tras re-craftear)', sticks >= 2, `sticks=${sticks}`)
}
{
  const r = await mesaCraft2('lingote-hierro', 3, 'stick', [4, 7])
  const c = await page(`window.__A.counts()`)
  check('mesa: pico-hierro (3 lingote + 2 stick)', r.made === 1 && c['pico-hierro'] === 1,
    `made=${r.made} picoHierro=${c['pico-hierro']}`)
}
// uso real: 1 bloque con el pico-hierro → durabilidad 250→249
{
  await page(`window.__A.selectId('pico-hierro')`)
  const target = await page(`(() => {
    const p = window.__A.player.position, map = window.__A.map
    const px = Math.floor(p.x), py = Math.floor(p.y)
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 0], [-1, 0], [0, -1]]) {
      const id = map.getXY(px + dx, py + dy)?.name
      if (id === 'tierra' || id === 'cobblestone' || id === 'pasto') return { x: px + dx, y: py + dy, id }
    }
    return null })()`)
  let used = false
  if (target) {
    const r = await mineTile(target, 25000)
    used = r.ok
  }
  const e = await page(`window.__A.entryOf('pico-hierro')`)
  check('durabilidad: minar con pico-hierro gasta 1 uso (250→249)',
    used && e?.durability === 249, `used=${used} entry=${JSON.stringify(e)}`)
}

// ---------- comer: papa-cocida +7 y huevo dirigido +2 ----------
{
  const r = await page(`(async () => {
    const G = await import('/assets/js/graphics/game_assets.js')
    const s = window.__A.shell.survival, p = window.__A.shell.player
    // Grant dirigido si la papa cocida ya no está en la bolsa tras el largo
    // recorrido (excavación/pilares): este assert mide el VALOR +7 (la
    // procedencia real ya la valida el assert del horno arriba).
    let granted = false
    if (window.__A.count('papa-cocida') < 1) {
      window.__A.inv.add_item(G.ITEMS['papa-cocida'], 1)
      granted = true
    }
    const before = window.__A.count('papa-cocida')
    s.hunger = 10
    const sel = window.__A.selectId('papa-cocida')
    const ate = sel && s.tryEat(p)
    return { before, after: window.__A.count('papa-cocida'), hunger: s.hunger, ate, granted }
  })()`)
  check('comer papa-cocida: hambre 10→17 (+7)', r.ate && r.hunger === 17 && r.after === r.before - 1,
    JSON.stringify(r))
}
{
  const r = await page(`(async () => {
    const G = await import('/assets/js/graphics/game_assets.js')
    const s = window.__A.shell.survival, p = window.__A.shell.player
    window.__A.inv.add_item(G.ITEMS.huevo, 1)
    const before = window.__A.count('huevo')
    s.hunger = 10
    const sel = window.__A.selectId('huevo')
    const ate = sel && s.tryEat(p)
    return { before, after: window.__A.count('huevo'), hunger: s.hunger, ate }
  })()`)
  check('comer huevo (grant dirigido del arnés): hambre 10→12 (+2)',
    r.ate && r.hunger === 12 && r.after === r.before - 1, JSON.stringify(r))
}

// ---------- durabilidad hasta la rotura (azada: 2 usos restantes) ----------
{
  await page(`(() => {
    const e = window.__A.inv.data.flat().find(x => (x.type?.name ?? x.type?.id) === 'azada' && x.amount > 0)
    if (e) e.durability = 2
    return !!e })()`)
  let tilled = 0
  for (let i = 0; i < 3; i++) {
    const left = await page(`window.__A.count('azada')`)
    if (left <= 0) break
    const tiles = await findSoilTiles(3)
    const t = tiles.find(t => Math.abs(t.x - soilA.x) > 2 && Math.abs(t.x - soilB.x) > 2) || tiles[0]
    if (!t) break
    await walkToX(t.x - 1, 25000)
    await page(`window.__A.selectId('azada')`)
    await rightClickTile(t)
    const id = idName(await page(`window.__A.idAt(${t.x}, ${t.y})`))
    if (id === 'labrada' || id === 'labrada-humeda') tilled++
    console.log(`DIAG desgaste azada ${i}: id=${id}`)
  }
  const n = await page(`window.__A.count('azada')`)
  check('durabilidad: la azada se rompe al gastar sus 2 últimos usos labrando',
    tilled >= 2 && n === 0, `tilled=${tilled} azada=${n}`)
}
await snap(`${OUT}/05-comido-y-herramientas.png`)

// ---------- persistencia: granja y durabilidad tras recargar ----------
await page(`(async () => {
  const G = await import('/assets/js/graphics/game_assets.js')
  window.__A.inv.add_item(G.ITEMS['semilla-trigo'], 1)
  window.__A.shell.farms.save()
  window.__A.shell.survival.inventoryHandle.save()
  return true })()`)
{
  // Re-plantar sobre la parcela A ya labrada (queda registro para la recarga).
  await walkToX(soilA.x - 1, 25000)
  await page(`window.__A.selectId('semilla-trigo')`)
  await rightClickTile(soilA)
  await sleep(400)
  console.log(`DIAG replantar pre-recarga: at=${idName(await page(`window.__A.idAt(${plantA.x}, ${plantA.y})`))}`)
  // Esperar a que el registro exista en el host antes de forzar el guardado
  // (el clic derecho puede registrarse un frame después del release).
  await waitUntil(async () => page(`Boolean(window.__A.shell.farms.get(${plantA.x}, ${plantA.y}))`),
    10000, 'registro de replantación en el host')
  await page(`(() => { window.__A.shell.farms.save(); window.__A.shell.survival.inventoryHandle.save(); return true })()`)
}
await sleep(900)
// El blob puede tardar un debounce en reflejar el registro: polling breve.
let farmsRawBefore = null
for (let i = 0; i < 20; i++) {
  farmsRawBefore = await page(`(() => {
    const raw = JSON.parse(localStorage.getItem('mcp.world.farms.${''}' + window.__A.shell.worldId) ?? 'null')
    return raw })()`)
  if (farmsRawBefore?.farms?.[`${plantA.x},${plantA.y}`]?.crop === 'trigo') break
  await sleep(500)
}
check('farms persiste en mcp.world.farms.<mundo> con clock y registro',
  farmsRawBefore && farmsRawBefore.clock > 0 &&
  farmsRawBefore.farms?.[`${plantA.x},${plantA.y}`]?.crop === 'trigo',
  JSON.stringify(farmsRawBefore))

// ---------- durabilidad espejada en cofre y stash (corrección crítico) ----------
// Fixture dirigida: el pico de madera queda con 1 uso. Debe conservar ese 1
// en la ranura del cofre, en su blob, al volver a la bolsa (sin refundirse a
// pleno) y en el stash de la mesa al recargar.
const durChest = await page(`(async () => {
  const shell = globalThis.__game.shell
  const inv = shell.player.inventory
  const G = await import('/assets/js/graphics/game_assets.js')
  const idOf = t => (t?.name ?? t?.id ?? null)
  let picoEntry = inv.data.flat().find(e => idOf(e.type) === 'pico' && e.amount > 0)
  // Grant dirigido documentado: el pico de madera pudo gastarse en la
  // excavación larga; este assert prueba el espejo de durabilidad en
  // cofre/blob/stash, no que el pico sobreviviera al recorrido.
  if (!picoEntry) {
    inv.add_item(G.ITEMS.pico, 1)
    picoEntry = inv.data.flat().find(e => idOf(e.type) === 'pico' && e.amount > 0)
  }
  if (!picoEntry) return { error: 'sin pico en bolsa' }
  picoEntry.durability = 1
  // Unidad: Chest.serialize/deserialize espeja el campo.
  const { Chest } = await import('/assets/js/game/chest.js')
  const c0 = new Chest(0, 0)
  c0.add(G.ITEMS.pico, 1, { durability: 1 })
  const c1 = new Chest(0, 0)
  c1.deserialize(c0.serialize(), id => G.BLOCKS[id] ?? G.ITEMS[id] ?? null)
  const roundtripSlot = c1.slots.find(Boolean)
  // Cofre real vía facade + transfers de la vista (ambos sentidos).
  const cx = Math.floor(shell.player.position.x) + 3
  const cy = Math.floor(shell.player.position.y) + 3
  shell.chest.open(cx, cy)
  const picoSlot = window.__A.findSlot('pico')
  const moved = shell.chest.view.transferFromBag(picoSlot.row, picoSlot.col)
  const chest = shell.chest.at(cx, cy)
  const inChest = chest.contents()
  shell.chest.save()
  const rawChest = JSON.parse(localStorage.getItem('mcp.world.chests.' + shell.worldId) ?? 'null')
  const rawCell = (rawChest?.chests?.[cx + ',' + cy] ?? []).find(c => c?.id === 'pico') ?? null
  const idx = chest.slots.findIndex(s => s && idOf(s.type) === 'pico')
  const back = idx >= 0 ? shell.chest.view.transferFromChest(idx) : 0
  shell.chest.close()
  const bagEntry = window.__A.entryOf('pico')
  const { serializeInventory } = await import('/assets/js/game/inventory.js')
  let bagCell = null
  for (const row of serializeInventory(inv).data) for (const c of row ?? []) if (c?.id === 'pico') bagCell = c
  return {
    moved, back,
    inChest: inChest.map(s => ({ id: idOf(s.type), amount: s.amount, durability: s.durability ?? null })),
    rawCell, bagEntry, bagCell,
    roundtrip: roundtripSlot?.durability ?? null,
  }
})()`)
check('cofre: pico con 1 uso conserva durabilidad=1 (ranura, blob y vuelta a bolsa)',
  durChest.moved === 1 && durChest.inChest?.[0]?.durability === 1 &&
  durChest.rawCell?.durability === 1 && durChest.back === 1 &&
  durChest.bagEntry?.durability === 1 && durChest.bagCell?.durability === 1 &&
  durChest.roundtrip === 1,
  JSON.stringify(durChest))

const durStash = await page(`(async () => {
  const shell = globalThis.__game.shell
  shell.workbench.open(${mesaTile.x}, ${mesaTile.y})
  const v = shell.workbench.view
  const s = window.__A.findSlot('pico')
  if (!s) { shell.workbench.close(); return { error: 'sin pico para la mesa' } }
  const ins = v.insertFromBag(s.row, s.col)
  const cell0 = v.cells[0] ? { id: v.cells[0].type?.name ?? v.cells[0].type?.id,
    amount: v.cells[0].amount, durability: v.cells[0].durability ?? null } : null
  const bagAfter = window.__A.entryOf('pico')
  shell.workbench.save()
  const raw = JSON.parse(localStorage.getItem('mcp.world.workbench.' + shell.worldId) ?? 'null')
  const rawCell = (raw?.stashes?.['${mesaTile.x},${mesaTile.y}']?.cells ?? []).find(c => c?.id === 'pico') ?? null
  return { ins, cell0, bagAfter, rawCell }
})()`)
check('stash mesa: pico gastado en la rejilla persiste con durabilidad=1 en el blob',
  durStash.ins === 1 && durStash.cell0?.durability === 1 && durStash.bagAfter === null &&
  durStash.rawCell?.durability === 1,
  JSON.stringify(durStash))
// El panel queda abierto con el pico dentro: la recarga de abajo debe
// restaurarlo desde el stash con su durabilidad (assert tras reload).

await navigate(`${BASE}/game.html?world=${WORLD_ID}&noautostruct=1&nonpcs=1&nofauna=1`)
await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.workbench)`, 25000)
await sleep(900)
const reloaded = await page(`(async () => {
  const shell = globalThis.__game.shell
  if (!shell.farms) {
    const { installFarms } = await import('/assets/js/shell/farms.js')
    shell.farms ??= installFarms({ map: shell.map, player: shell.player, camera: shell.camera, world: shell.world, worldId: shell.worldId })
  }
  const invRaw = JSON.parse(localStorage.getItem('mcp.world.inventory.${''}' + shell.worldId) ?? 'null')
  let picoCell = null
  for (const row of invRaw?.data ?? []) for (const c of row ?? []) if (c?.id === 'pico-hierro') picoCell = c
  const inv = shell.player.inventory
  const idOf = t => (t?.name ?? t?.id ?? null)
  let picoEntry = null
  for (const r of inv.data) for (const e of r) if (idOf(e.type) === 'pico-hierro' && e.amount > 0)
    picoEntry = { durability: e.durability ?? null, amount: e.amount }
  // Stash de mesa: abrir en la coordenada restaura el pico con su uso restante.
  shell.workbench.open(${mesaTile.x}, ${mesaTile.y})
  const stashCellRaw = shell.workbench.view.cells[0]
  const stashCell = stashCellRaw ? {
    id: idOf(stashCellRaw.type), amount: stashCellRaw.amount,
    durability: stashCellRaw.durability ?? null,
  } : null
  try { shell.workbench.close() } catch {}
  return {
    worldId: shell.worldId,
    farmsRecord: shell.farms.get(${plantA.x}, ${plantA.y}),
    clock: shell.farms.clock,
    soil: shell.map.getXY(${soilA.x}, ${soilA.y})?.name,
    picoCell, picoEntry, stashCell,
  }
})()`)
check('recarga: el registro de cultivo se restaura (clock del blob, sin crash)',
  reloaded.worldId === WORLD_ID && reloaded.farmsRecord?.crop === 'trigo' && reloaded.clock >= farmsRawBefore.clock,
  JSON.stringify(reloaded))
check('recarga: durabilidad del pico-hierro persiste en la bolsa (249)',
  reloaded.picoCell?.durability === 249 && reloaded.picoEntry?.durability === 249,
  JSON.stringify(reloaded))
check('recarga: el stash restaura el pico de madera con durabilidad=1',
  reloaded.stashCell?.id === 'pico' && reloaded.stashCell?.durability === 1,
  JSON.stringify(reloaded.stashCell))
await snap(`${OUT}/06-recarga.png`)

const failed = results.filter(r => !r.pass)
console.log(`\nTOTAL: ${results.length - failed.length}/${results.length} PASS · FAIL=${failed.length}`)
await close()
process.exit(failed.length ? 1 : 0)
