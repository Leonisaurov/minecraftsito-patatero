"use strict"
// Etapa IV-B: transporte, máquinas y automatización.
// Arranque real del juego (mundo nuevo) + instalación manual de auto/machines
// (game-shell los cableará el orquestador al integrar; hasta entonces el
// patrón manual de los arneses, como en agriculture-probe). La lógica se
// ejercita con pasos síncronos de facade (stepTransport/tick) dentro de un
// mismo evaluate para que el hook de frames no introduzca carreras; el
// horno automático sí usa el tiempo real (su hook cocina por frames).
import { launch, navigate, evaluate, waitFor, shot, sleep, close, getEvents } from '../../lib/cdp.mjs'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8982').replace(/\/*$/, '')
const EVIDENCE = process.env.AUTOMATION_EVIDENCE
  ?? path.join(homedir(), 'Develop', '.tmp', 'etapa4-evidence', 'b')
await mkdir(EVIDENCE, { recursive: true })

const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const pageCall = fn => evaluate(`(${fn.toString()})()`)
async function waitUntil(fn, timeoutMs = 30000, label = '') {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    try { last = await fn(); if (last) return last } catch (e) { last = e?.message }
    await sleep(200)
  }
  throw new Error(`waitUntil timeout (${timeoutMs}ms) ${label}: ${last}`)
}
// Encuadre para capturas: coloca al jugador junto a la estructura (la
// cámara lo sigue) y deja que el lerp de cámara asiente.
const nearShot = async (x, y) => {
  await evaluate(`(() => { const p = globalThis.__game.shell.player
    p.position.x = ${Math.floor(x)}; p.position.y = ${Math.floor(y)}
    try { p.vx = 0; p.vy = 0 } catch {}
    return true })()`)
  await sleep(900)
}
const snap = async f => {
  await sleep(350)
  try { await shot(path.join(EVIDENCE, f)) } catch (e) {
    console.log(`DIAG captura falló ${f}: ${e.message}`)
  }
}

// ---------------------------------------------------------- página: setup
async function setupPage() {
  const shell = globalThis.__game.shell
  const GA = await import('/assets/js/graphics/game_assets.js')
  const containers = await import('/assets/js/game/containers.js')
  const crafting = await import('/assets/js/game/crafting.js')
  const blocks = await import('/assets/js/game/blocks.js')
  const furnaceGame = await import('/assets/js/game/furnace.js')
  const chestGame = await import('/assets/js/game/chest.js')
  const { installAuto, FACING_VEC } = await import('/assets/js/shell/auto.js')
  const { installMachines } = await import('/assets/js/shell/machines.js')
  const api = globalThis.__mods.api
  const reg = api.getRegistries()
  globalThis.__power = {}
  // Integración IV: el shell ya instala auto/machines (facades vivas);
  // instalar una segunda instancia duplicaría el tick sobre los mismos
  // nodos y perdería ítems entre hosts. Solo se instala si faltan.
  const auto = shell.auto ?? installAuto({
    map: shell.map, player: shell.player, camera: shell.camera,
    overlay: shell.camera.overlay, worldId: shell.worldId,
    chests: shell.chest, furnaces: shell.furnace, farms: shell.farms,
    powerAt: (x, y) => globalThis.__power[x + ',' + y] ?? 0,
  })
  const machines = shell.machines ?? installMachines({
    map: shell.map, player: shell.player, camera: shell.camera,
    overlay: shell.camera.overlay, worldId: shell.worldId,
  })
  const idOf = t => t?.id ?? t?.name ?? null
  const B = {
    shell, map: shell.map, player: shell.player, inv: shell.player.inventory,
    GA, containers, crafting, blocks, furnaceGame, chestGame, api, reg,
    auto, machines, FACING_VEC, coords: {},
    idAt: (x, y) => idOf(shell.map.getXY(x, y)),
    place: (id, x, y) => {
      const g = GA.BLOCKS[id] ?? GA.ITEMS[id]
      if (!g) throw new Error('sin gráfico para ' + id)
      shell.map.set_map({ x, y }, g, 'player')
      return id
    },
    setAir: (x, y) => shell.map.set_map({ x, y }, GA.BLOCKS.air, 'player'),
    chestAt: (x, y) => shell.chest.at(x, y),
    furnaceAt: (x, y) => shell.furnace.at(x, y),
    addToChest: (x, y, id, n, opts = {}) =>
      shell.chest.at(x, y).add(GA.BLOCKS[id] ?? GA.ITEMS[id], n, opts),
    chestTotal: (x, y, id) => shell.chest.at(x, y).contents()
      .filter(s => idOf(s.type) === id).reduce((a, s) => a + s.amount, 0),
    totalsByKey: adapter => {
      const out = {}
      for (const s of adapter.slots()) {
        if (!s) continue
        const kkey = containers.stackKey(s)
        out[kkey] = (out[kkey] ?? 0) + s.amount
      }
      return out
    },
  }
  globalThis.__B = B
  const px = Math.floor(shell.player.position.x)
  B.coords.ox = px + 4
  B.coords.oy = shell.map.heightAt(px + 4) + 4
  return {
    worldId: shell.worldId,
    hasAuto: !!auto.adapterAt, hasMachines: !!machines.adapterAt,
    tolvaGraphic: !!GA.BLOCKS.tolva, cobreGraphic: !!GA.BLOCKS['cobre-mineral'],
    prensaGraphic: !!GA.BLOCKS['prensa-patata'],
    prensaDef: !!reg.machines?.['prensa-patata'],
    sensorDef: !!reg.signalComponents?.['sensor-bulto'],
    purePapa: !!GA.ITEMS['pure-papa'],
    ox: B.coords.ox, oy: B.coords.oy,
  }
}

// ---------------------------------------------------------- página: unidades
async function unitAdapters() {
  const B = globalThis.__B
  const C = B.containers
  const out = {}
  // --- cofre: durabilidad + meta ---
  const chest = new B.chestGame.Chest(0, 0)
  const chestAd = new C.ChestAdapter(chest)
  out.chestInsert = chestAd.insert({ id: 'pico', amount: 1, durability: 37, meta: { tag: 'x' } })
  out.chestMismatch = chestAd.extract({ id: 'pico', meta: { tag: 'y' } }, 1)
  const got = chestAd.extract({ id: 'pico', durability: 37, meta: { tag: 'x' } }, 1)
  out.chestGot = got ? { id: got.id, amount: got.amount, durability: got.durability, meta: got.meta } : null
  out.chestAfter = chestAd.totalOf('pico')
  // extractSlot directo del cofre (contrato §B)
  chest.add(B.GA.ITEMS.stick, 3, { meta: { n: 7 } })
  const slotGot = chest.extractSlot({ id: 'stick', meta: { n: 7 } }, 2)
  out.slotGot = slotGot ? slotGot.amount : null
  out.slotMetaLeft = chest.contents()
    .filter(s => s.meta && s.meta.n === 7).reduce((a, s) => a + s.amount, 0)
  // --- bolsa: meta sin perder la entrada real ---
  const bagAd = new C.InventoryAdapter(B.inv)
  const baseStick = bagAd.totalOf('stick')
  out.bagInsert = bagAd.insert({ id: 'stick', amount: 3, meta: { n: 1 } })
  out.bagBadMeta = bagAd.extract({ id: 'stick', meta: { n: 2 } }, 1)
  const bagGot = bagAd.extract({ id: 'stick', meta: { n: 1 } }, 2)
  out.bagGotMeta = bagGot?.meta?.n ?? null
  bagAd.extract({ id: 'stick', meta: { n: 1 } }, 1)
  out.bagRestored = bagAd.totalOf('stick') === baseStick
  // rechazo de cantidades inválidas
  out.badAmounts = [
    C.transferOnce(bagAd, chestAd, 'stick', -1),
    C.transferOnce(bagAd, chestAd, 'stick', NaN),
    bagAd.insert({ id: 'stick', amount: -3 }),
    bagAd.insert({ id: 'stick', amount: NaN }),
  ]
  // --- horno: enrutado fundible/combustible y extracción solo de salida ---
  const furnace = new B.furnaceGame.Furnace(0, 0)
  const furAd = new C.FurnaceAdapter(furnace)
  out.furTrigo = furAd.insert({ id: 'trigo-4', amount: 4 })
  out.furTroncoToFuel = furAd.insert({ id: 'tronco', amount: 2 })
  out.furSlots = furAd.slots().map(s => s ? s.id : null)
  out.furExtractInput = furAd.extract({ id: 'trigo-4' }, 1)
  out.furCantInsertCarbon = furAd.canInsert({ id: 'carbon', amount: 1 })
  for (let i = 0; i < 12; i++) furnace.update(0.5)
  out.furOutputPre = furAd.slots()[2]?.id ?? null
  const emp = furAd.extract({ id: 'empanadillas' }, 1)
  out.furEmp = emp ? emp.amount : 0
  return out
}

async function rollbackPage() {
  const B = globalThis.__B
  const C = B.containers
  // Máquina con `in` LLENO y un stack en `out`; destino que miente en la
  // simulación (canInsert promete todo, insert acepta solo 1) para forzar
  // el rollback de transferOnce. El resto debe volver a `out`, no a `in`.
  const inBuf = new C.BufferAdapter({ slotCount: 2 })
  inBuf.deserialize([{ id: 'carbon', amount: 64 }, { id: 'stick', amount: 64 }])
  const outBuf = new C.BufferAdapter({ slotCount: 4 })
  outBuf.insert({ id: 'papa', amount: 3, meta: { m: 1 } })
  const machine = new C.MachineAdapter(inBuf, outBuf)
  const realDst = new C.BufferAdapter({ slotCount: 4 })
  const shortDst = {
    slots: () => realDst.slots(),
    canInsert: stack => stack?.amount ?? 0,
    insert: stack => (stack && stack.amount >= 1 ? realDst.insert({ ...stack, amount: 1 }) : 0),
    extract: (f, a) => realDst.extract(f, a),
    canExtract: (f, a) => realDst.canExtract(f, a),
    totalOf: id => realDst.totalOf(id),
    measure: () => realDst.measure(),
    get revision() { return realDst.revision },
  }
  const keyTotals = (...adapters) => {
    const out = {}
    for (const a of adapters)
      for (const [k, v] of Object.entries(B.totalsByKey(a)))
        out[k] = (out[k] ?? 0) + v
    return out
  }
  const before = keyTotals(machine, shortDst, C.transferTransit)
  const inBefore = JSON.stringify(inBuf.slots())
  const moved = C.transferOnce(machine, shortDst, { id: 'papa', meta: { m: 1 } }, 3)
  const after = keyTotals(machine, shortDst, C.transferTransit)
  const canon = obj => JSON.stringify(Object.entries(obj).sort())
  return {
    moved,
    conserved: canon(before) === canon(after),
    inUnchanged: JSON.stringify(inBuf.slots()) === inBefore,
    outPapa: outBuf.totalOf('papa'),
    outMetaLeft: outBuf.slots().find(s => s)?.meta ?? null,
    dstPapa: realDst.totalOf('papa'),
    transitPapa: C.transferTransit?.totalOf('papa') ?? null,
    before, after,
  }
}

async function furnaceGatePage() {
  const B = globalThis.__B
  const C = B.containers
  const furnace = new B.furnaceGame.Furnace(0, 0)
  const ad = new C.FurnaceAdapter(furnace)
  ad.insert({ id: 'trigo-4', amount: 2 })
  ad.insert({ id: 'tronco', amount: 1 })
  for (let i = 0; i < 10; i++) furnace.update(0.5)
  const outBefore = ad.slots().map(s => s ? s.id : null)
  // output = empanadillas; papa es fundible incompatible (→ papa-cocida)
  const rejected = ad.insert({ id: 'papa', amount: 2 })
  const afterReject = ad.slots().map(s => s ? s.id + 'x' + s.amount : null)
  // trigo-4 es compatible con la salida ⇒ acepta en input
  const accepted = ad.insert({ id: 'trigo-4', amount: 2 })
  return {
    outBefore,
    rejected,
    afterReject,
    accepted,
    slotsAfter: ad.slots().map(s => s ? s.id + 'x' + s.amount : null),
  }
}

async function fuzzPage() {
  const B = globalThis.__B
  const C = B.containers
  const adapters = [
    new C.BufferAdapter({ slotCount: 9 }),
    new C.BufferAdapter({ slotCount: 9 }),
    new C.ChestAdapter(new B.chestGame.Chest(0, 0)),
    new C.BufferAdapter({ slotCount: 4 }),
  ]
  adapters[0].insert({ id: 'stick', amount: 10 })
  adapters[0].insert({ id: 'pico', amount: 1, durability: 37, meta: { a: 1 } })
  adapters[1].insert({ id: 'carbon', amount: 5 })
  adapters[1].insert({ id: 'pico', amount: 1, durability: 60 })
  adapters[2].insert({ id: 'papa', amount: 7, meta: { b: [1, 2] } })
  const sumTotals = () => {
    const out = {}
    for (const a of adapters)
      for (const [k, v] of Object.entries(B.totalsByKey(a)))
        out[k] = (out[k] ?? 0) + v
    return out
  }
  const before = sumTotals()
  let seed = 12345
  const rnd = () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  let moved = 0
  for (let i = 0; i < 600; i++) {
    const si = Math.floor(rnd() * adapters.length)
    let di = Math.floor(rnd() * adapters.length)
    if (di === si) di = (di + 1) % adapters.length
    const present = adapters[si].slots().filter(Boolean)
    if (!present.length) continue
    const pick = present[Math.floor(rnd() * present.length)]
    const amount = 1 + Math.floor(rnd() * 4)
    moved += C.transferOnce(adapters[si], adapters[di],
      { id: pick.id, durability: pick.durability, meta: pick.meta }, amount)
  }
  const after = sumTotals()
  const canon = obj => JSON.stringify(Object.entries(obj).sort())
  return { before, after, moved, same: canon(before) === canon(after) }
}

async function copperPage() {
  const B = globalThis.__B
  const { Map: GameMap } = await import('/assets/js/game/map.js')
  const findFirst = seed => {
    const m = new GameMap(seed)
    for (let x = -120; x <= 120; x++) {
      const h = m.heightAt(x)
      for (let y = h - 5; y >= 2; y--) {
        const b = m.getXY(x, y)
        const id = b?.name ?? b?.id
        if (id === 'cobre-mineral')
          return { x, y, depth: h - y }
      }
    }
    return null
  }
  const first = findFirst('semilla-cobre-iv')
  const again = findFirst('semilla-cobre-iv')
  const drop = B.blocks.dropFor('cobre-mineral')
  const smelt = B.furnaceGame.smeltFor('cobre-crudo')
  const lig = B.GA.ITEMS['lingote-cobre']
  const table = [
    [{ type: lig, amount: 1 }, { type: B.GA.BLOCKS.air, amount: 0 }, { type: B.GA.BLOCKS.air, amount: 0 }],
    [{ type: lig, amount: 1 }, { type: B.GA.BLOCKS.air, amount: 0 }, { type: B.GA.BLOCKS.air, amount: 0 }],
    [{ type: B.GA.BLOCKS.air, amount: 0 }, { type: B.GA.BLOCKS.air, amount: 0 }, { type: B.GA.BLOCKS.air, amount: 0 }],
  ]
  const crafted = B.crafting.process_recipe(table)
  // registerBlockMobility (API real) debe surtir efecto en movableFor
  let mobilityForced = null, mobilityRestored = null
  try {
    B.api.registerBlockMobility?.('tronco', false)
    mobilityForced = B.blocks.movableFor('tronco')
    B.api.registerBlockMobility?.('tronco', true)
    mobilityRestored = B.blocks.movableFor('tronco')
  } catch {}
  return {
    mobilityForced, mobilityRestored,
    first, deterministic: JSON.stringify(first) === JSON.stringify(again),
    dropId: drop?.type?.name ?? drop?.type?.id ?? null,
    smeltOut: smelt?.outputId ?? null,
    cableId: crafted.type?.name ?? crafted.type?.id ?? null,
    cableAmount: crafted.amount,
    movableTolva: B.blocks.movableFor('tolva'),
    movableTierra: B.blocks.movableFor('tierra'),
  }
}

// ---------------------------------------------------------- página: transporte
async function transportSetup() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  // --- parada por señal: tolva con fuente y destino propios ---
  const sx = ox, sy = oy + 10
  B.place('cofre', sx, sy + 1)
  B.place('tolva', sx, sy)
  B.place('cofre', sx + 1, sy)
  B.addToChest(sx, sy + 1, 'papa', 3)
  B.auto.setFacingAt(sx, sy, 'east')
  // Integración IV: parada por señal REAL — fuente-senal simétrica al
  // oeste alimenta la tolva (powerInto>0) vía circuits ya instalado.
  B.place('fuente-senal', sx - 1, sy)
  for (let i = 0; i < 60 && !(B.shell.circuits?.powerInto?.(sx, sy) > 0); i++) {
    B.shell.circuits?.step?.()
    await new Promise(r => setTimeout(r, 30))
  }
  B.auto.stepTransport(); B.auto.stepTransport(); B.auto.stepTransport()
  const stoppedSource = B.chestTotal(sx, sy + 1, 'papa')
  const stoppedDest = B.chestTotal(sx + 1, sy, 'papa')
  B.setAir(sx - 1, sy)
  B.auto.stepTransport(); B.auto.stepTransport()
  const resumedDest = B.chestTotal(sx + 1, sy, 'papa')
  // --- cadena tolva -> conducto -> conducto -> cofre ---
  const cx0 = ox + 6, cy0 = oy + 10
  B.place('cofre', cx0, cy0 + 1)
  B.place('tolva', cx0, cy0)
  B.place('conducto', cx0 + 1, cy0)
  B.place('conducto', cx0 + 2, cy0)
  B.place('cofre', cx0 + 3, cy0)
  B.addToChest(cx0, cy0 + 1, 'papa', 5)
  B.auto.setFacingAt(cx0, cy0, 'east')
  B.auto.setFacingAt(cx0 + 1, cy0, 'east')
  B.auto.setFacingAt(cx0 + 2, cy0, 'east')
  B.auto.stepTransport()
  const chainTotal = () => B.chestTotal(cx0, cy0 + 1, 'papa')
    + (B.auto.bufferAt(cx0, cy0)?.totalOf('papa') ?? 0)
    + (B.auto.bufferAt(cx0 + 1, cy0)?.totalOf('papa') ?? 0)
    + (B.auto.bufferAt(cx0 + 2, cy0)?.totalOf('papa') ?? 0)
    + B.chestTotal(cx0 + 3, cy0, 'papa')
  const mid = {
    source: B.chestTotal(cx0, cy0 + 1, 'papa'),
    dest: B.chestTotal(cx0 + 3, cy0, 'papa'),
    transit: (B.auto.bufferAt(cx0 + 1, cy0)?.totalOf('papa') ?? 0)
      + (B.auto.bufferAt(cx0 + 2, cy0)?.totalOf('papa') ?? 0),
    total: chainTotal(),
  }
  B.coords.signal = { sx, sy, stoppedSource, stoppedDest, resumedDest }
  B.coords.chain = { cx0, cy0 }
  return { mid, signal: B.coords.signal }
}

async function chainFinish() {
  const B = globalThis.__B
  const { cx0, cy0 } = B.coords.chain
  for (let i = 0; i < 16; i++) B.auto.stepTransport()
  return {
    source: B.chestTotal(cx0, cy0 + 1, 'papa'),
    dest: B.chestTotal(cx0 + 3, cy0, 'papa'),
    transit: (B.auto.bufferAt(cx0 + 1, cy0)?.totalOf('papa') ?? 0)
      + (B.auto.bufferAt(cx0 + 2, cy0)?.totalOf('papa') ?? 0),
  }
}

async function clogTtlPage() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  // clog: conducto mirando a aire (sin adaptador)
  const gx = ox + 12, gy = oy + 10
  B.place('conducto', gx, gy)
  B.setAir(gx, gy - 1)
  B.auto.setFacingAt(gx, gy, 'south')
  B.auto.bufferAt(gx, gy).insert({ id: 'papa', amount: 2 })
  B.auto.stepTransport(); B.auto.stepTransport()
  const clogged = B.auto.bufferAt(gx, gy).totalOf('papa')
  // TTL: conducto -> cofre con hops agotados
  const tx = ox + 14, ty = oy + 10
  B.place('conducto', tx, ty)
  B.place('cofre', tx + 1, ty)
  B.auto.setFacingAt(tx, ty, 'east')
  B.auto.bufferAt(tx, ty).insert({ id: 'papa', amount: 1 })
  const node = B.auto.at(tx, ty)
  node.hops = 64
  B.auto.stepTransport(); B.auto.stepTransport()
  const ttlHeld = B.auto.bufferAt(tx, ty).totalOf('papa')
  const ttlDest = B.chestTotal(tx + 1, ty, 'papa')
  node.hops = 0
  B.auto.stepTransport(); B.auto.stepTransport()
  const ttlReleased = B.chestTotal(tx + 1, ty, 'papa')
  return { clogged, ttlHeld, ttlDest, ttlReleased }
}

async function classifierPage() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  const x = ox + 18, y = oy + 10
  B.place('clasificador', x, y)
  B.place('cofre', x + 1, y)
  B.place('cofre', x, y - 1)
  B.auto.setFacingAt(x, y, 'east')
  B.auto.setFilterAt(x, y, ['papa'])
  const buffer = B.auto.bufferAt(x, y)
  // El clasificador tiene 1 stack de tránsito (como el conducto): se
  // ejercita en dos fases secuenciales, no con dos stacks a la vez.
  const trace = []
  buffer.insert({ id: 'papa', amount: 2 })
  for (let i = 0; i < 4; i++) B.auto.stepTransport()
  trace.push('fase-papa east=' + B.chestTotal(x + 1, y, 'papa'))
  buffer.insert({ id: 'trigo-4', amount: 2 })
  for (let i = 0; i < 4; i++) B.auto.stepTransport()
  trace.push('fase-trigo south=' + B.chestTotal(x, y - 1, 'trigo-4'))
  const idsOf = (cx, cy) => B.shell.chest.at(cx, cy).contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount)
  return {
    eastPapa: B.chestTotal(x + 1, y, 'papa'),
    southTrigo: B.chestTotal(x, y - 1, 'trigo-4'),
    bufferLeft: buffer.slots().filter(Boolean).reduce((a, s) => a + s.amount, 0),
    filter: [...B.auto.getFilterAt(x, y)],
    eastIds: idsOf(x + 1, y), southIds: idsOf(x, y - 1), trace,
  }
}

// ---------------------------------------------------------- página: horno auto
async function hornoSetup() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  const hx = ox + 2, hy = oy - 2
  B.place('horno', hx, hy)
  B.place('tolva', hx, hy + 1)
  B.place('cofre', hx, hy + 2)
  B.place('tolva', hx, hy - 1)
  B.place('cofre', hx + 1, hy - 1)
  B.auto.setFacingAt(hx, hy + 1, 'south')
  B.auto.setFacingAt(hx, hy - 1, 'east')
  B.addToChest(hx, hy + 2, 'trigo-4', 4)
  // combustible sembrado por el adaptador: primero entrada (trigo), luego fuel
  const furAd = B.auto.adapterAt(hx, hy)
  furAd.insert({ id: 'trigo-4', amount: 2 })
  furAd.insert({ id: 'tronco', amount: 2 })
  const fuel0 = furAd.slots()[1]?.amount ?? 0
  B.auto.stepTransport(); B.auto.stepTransport(); B.auto.stepTransport()
  B.coords.horno = { hx, hy, fuel0 }
  return { hx, hy, fuel0 }
}

async function hornoLedger() {
  const B = globalThis.__B
  const { hx, hy } = B.coords.horno
  for (let i = 0; i < 6; i++) B.auto.stepTransport()
  const furAd = B.auto.adapterAt(hx, hy)
  const trigo = B.chestTotal(hx, hy + 2, 'trigo-4')
    + (B.auto.bufferAt(hx, hy + 1)?.totalOf('trigo-4') ?? 0)
    + (furAd?.slots()[0]?.amount ?? 0)
  const emp = B.chestTotal(hx + 1, hy - 1, 'empanadillas')
    + (furAd?.slots()[2]?.amount ?? 0)
    + (B.auto.bufferAt(hx, hy - 1)?.totalOf('empanadillas') ?? 0)
  return {
    trigo, emp, ledger: trigo + 2 * emp,
    destEmp: B.chestTotal(hx + 1, hy - 1, 'empanadillas'),
    outEmp: furAd?.slots()[2]?.amount ?? 0,
    fuel: furAd?.slots()[1]?.amount ?? 0,
    debugFur: furAd?.slots().map(s => s ? s.id + 'x' + s.amount : null),
    debugBelow: B.auto.bufferAt(hx, hy - 1)?.slots().filter(Boolean).map(s => s.id + 'x' + s.amount),
    debugSource: B.chestTotal(hx, hy + 2, 'trigo-4'),
    debugDest: B.shell.chest.at(hx + 1, hy - 1).contents().map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount),
  }
}

// ---------------------------------------------------------- página: fábrica
async function fabricaPage() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  const fx = ox + 24, fy = oy + 6
  B.place('fabrica', fx, fy)
  const ads = B.machines.adaptersAt(fx, fy)
  B.coords.fabrica = { fx, fy }
  const out = {}
  // receta cable: progreso sin consumir a mitad, consume al completar.
  // La rejilla consume 1 por CELDA: los 2 lingotes van en 2 slots (deserialize).
  const lingPair = [
    { id: 'lingote-cobre', amount: 1 }, null, null,
    { id: 'lingote-cobre', amount: 1 }, null, null, null, null, null,
  ]
  B.machines.setRecipeAt(fx, fy, 'cable')
  ads.in.deserialize(lingPair)
  B.machines.tick(0.5)
  out.midIn = ads.in.totalOf('lingote-cobre')
  B.machines.tick(2)
  out.doneIn = ads.in.totalOf('lingote-cobre')
  out.doneOut = ads.out.totalOf('cable')
  // bloqueo sin hueco: salida llena de cobblestone (tras vaciar el cable)
  ads.out.extract({ id: 'cable' }, 3)
  for (let i = 0; i < 4; i++) ads.out.insert({ id: 'cobblestone', amount: 64 })
  ads.in.deserialize(lingPair)
  B.machines.tick(3)
  out.blockedIn = ads.in.totalOf('lingote-cobre')
  out.blockedCobble = ads.out.totalOf('cobblestone')
  ads.out.extract({ id: 'cobblestone' }, 256)
  // cambio de receta: tronco -> wood x4 (rejilla limpia, 1 celda)
  ads.in.deserialize([null, null, null, null, null, null, null, null, null])
  B.machines.setRecipeAt(fx, fy, 'wood')
  ads.in.deserialize([{ id: 'tronco', amount: 1 }])
  B.machines.tick(3)
  out.woodOut = ads.out.totalOf('wood')
  out.lingoteLeft = ads.in.totalOf('lingote-cobre')
  out.recipeKey = B.machines.stateAt(fx, fy)?.recipeKey ?? null
  return out
}

// ---------------------------------------------------------- página: segadora
async function segadoraPage() {
  const B = globalThis.__B
  const farms = B.shell.farms
  const { ox, oy } = B.coords
  const sx = ox + 30, sy = oy
  B.place('labrada', sx, sy)
  B.place('segadora', sx, sy + 3)
  B.place('labrada', sx + 4, sy)
  const buffer = B.auto.bufferAt(sx, sy + 3)
  buffer.insert({ id: 'semilla-trigo', amount: 2 })
  const planted = farms.plantInto(buffer, sx, sy, 'trigo')
  const seedsAfterPlant = buffer.totalOf('semilla-trigo')
  farms.advanceClock(250)
  const matureId = B.idAt(sx, sy + 1)
  const harvested = B.auto.stepSegadoras()
  const afterId = B.idAt(sx, sy + 1)
  const bufferTrigo = buffer.totalOf('trigo-4')
  // plantInto sin semillas: nunca inventa (suelo libre, buffer vacío)
  const emptyBuffer = new B.containers.BufferAdapter({ slotCount: 9 })
  const fakePlanted = farms.plantInto(emptyBuffer, sx + 4, sy, 'trigo')
  const fakeCell = B.idAt(sx + 4, sy + 1)
  B.coords.segadora = { sx, sy }
  return { planted, seedsAfterPlant, matureId, harvested, afterId, bufferTrigo, fakePlanted, fakeCell }
}

// ---------------------------------------------------------- página: demo mod
async function demoPage() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  const px = ox + 36, py = oy + 6
  B.place('prensa-patata', px, py)
  const ads = B.machines.adaptersAt(px, py)
  const out = { prensaOk: !!ads }
  ads.in.insert({ id: 'papa', amount: 2 })
  B.machines.tick(1)
  out.midPapa = ads.in.totalOf('papa')
  B.machines.tick(2.5)
  out.afterPapa = ads.in.totalOf('papa')
  out.pure = ads.out.totalOf('pure-papa')
  // sensor-bulto junto a un cofre con 7 papas
  const sx = px + 2, sy = py
  B.place('sensor-bulto', sx, sy)
  B.place('cofre', sx + 1, sy)
  B.addToChest(sx + 1, sy, 'papa', 7)
  const sensorDef = B.reg.signalComponents?.['sensor-bulto']
  const ctx = { x: sx, y: sy, env: { adapterAt: (x, y) => B.auto.adapterAt(x, y) } }
  out.sensorEval = sensorDef ? sensorDef.eval({}, {}, ctx) : null
  out.sensorLevel = out.sensorEval?.out ?? null
  // /patatometro con 3 papas en la prensa
  ads.in.insert({ id: 'papa', amount: 3 })
  const cmd = B.reg.commands?.get?.('patatometro')
  const run = typeof cmd === 'function' ? cmd : cmd?.run
  out.patatometro = run ? String(run([], { player: B.player })) : null
  B.coords.prensa = { px, py }
  return out
}

// ---------------------------------------------------------- página: persistencia
async function persistSeedPage() {
  const B = globalThis.__B
  const { ox, oy } = B.coords
  const tx = ox + 42, ty = oy + 10
  B.place('cofre', tx, ty + 1)
  B.place('tolva', tx, ty)
  B.setAir(tx, ty - 1)
  B.auto.setFacingAt(tx, ty, 'south')
  B.addToChest(tx, ty + 1, 'papa', 3)
  B.auto.stepTransport()
  const inTolva = B.auto.bufferAt(tx, ty)?.totalOf('papa') ?? 0
  const fx = ox + 44, fy = oy + 4
  B.place('fabrica', fx, fy)
  const ads = B.machines.adaptersAt(fx, fy)
  ads.in.insert({ id: 'lingote-cobre', amount: 1 })
  B.machines.setRecipeAt(fx, fy, 'cable')
  B.auto.save()
  B.machines.save()
  B.coords.persist = { tx, ty, fx, fy, inTolva }
  // Las coords deben sobrevivir al reload en el propio probe (node side las
  // lee del retorno de setup2 vía window.__B guardado en localStorage? no:
  // se devuelven y el probe las reinyecta tras reload)
  return { tx, ty, fx, fy, inTolva, worldId: B.shell.worldId }
}

async function persistCheckPage(saved) {
  const B = globalThis.__B
  const { tx, ty, fx, fy } = saved
  const tolvaPapa = B.auto.bufferAt(tx, ty)?.totalOf('papa') ?? 0
  const chestAbove = B.chestTotal(tx, ty + 1, 'papa')
  const ads = B.machines.adaptersAt(fx, fy)
  return {
    tolvaPapa, chestAbove,
    fabricaIn: ads?.in.totalOf('lingote-cobre') ?? -1,
    recipeKey: B.machines.stateAt(fx, fy)?.recipeKey ?? null,
    blockTolva: B.idAt(tx, ty),
    blockFabrica: B.idAt(fx, fy),
  }
}

// ---------------------------------------------------------- node side
let boot = null
let persistCoords = null
try {
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  await navigate(`${BASE}/game.html`)
  await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.farms)`, 25000)
  await sleep(900)
  boot = await pageCall(setupPage)
  check('setup: mundo real + auto/machines instalados', boot.hasAuto && boot.hasMachines, JSON.stringify(boot))
  check('gráficos de reserva IV y demo del mod presentes', boot.tolvaGraphic && boot.cobreGraphic && boot.prensaGraphic && boot.purePapa, JSON.stringify(boot))
  check('mod demo: defs prensa/sensor registradas vía API pública', boot.prensaDef && boot.sensorDef, JSON.stringify(boot))

  const unit = await pageCall(unitAdapters)
  check('cofre: insert/extract con durabilidad y meta (mismatch=null)', unit.chestInsert === 1 && unit.chestMismatch === null && unit.chestGot?.durability === 37 && unit.chestGot?.meta?.tag === 'x' && unit.chestAfter === 0, JSON.stringify(unit))
  check('cofre extractSlot por grupo exacto con meta', unit.slotGot === 2 && unit.slotMetaLeft === 1, JSON.stringify(unit))
  check('bolsa: meta conserva y mismatch no extrae; bolsa restaurada', unit.bagInsert === 3 && unit.bagBadMeta === null && unit.bagGotMeta === 1 && unit.bagRestored === true, JSON.stringify(unit))
  check('cantidades negativas/NaN rechazadas en todo', unit.badAmounts.every(v => v === 0 || v === null), JSON.stringify(unit.badAmounts))
  check('horno: fundible→input, tronco→fuel con input ocupado, salida sola', unit.furTrigo === 4 && unit.furTroncoToFuel === 2 && unit.furSlots[0] === 'trigo-4' && unit.furSlots[1] === 'tronco' && unit.furExtractInput === null && unit.furCantInsertCarbon === 0, JSON.stringify(unit))
  check('horno: cocina vanilla y extract solo de output', unit.furOutputPre === 'empanadillas' && unit.furEmp === 1, JSON.stringify(unit))

  const rollback = await pageCall(rollbackPage)
  check('rollback transferOnce→MachineAdapter: resto vuelve a out (in lleno), sin pérdida', rollback.moved === 1 && rollback.conserved && rollback.inUnchanged && rollback.outPapa === 2 && rollback.dstPapa === 1 && rollback.transitPapa === 0, JSON.stringify(rollback))
  const gate = await pageCall(furnaceGatePage)
  check('horno puerta outOk en insert directo: incompatible⇒0 intacto, compatible⇒acepta', gate.outBefore[2] === 'empanadillas' && gate.rejected === 0 && gate.afterReject[2] === 'empanadillasx1' && gate.accepted === 2 && gate.slotsAfter[0] === 'trigo-4x2', JSON.stringify(gate))

  const fuzz = await pageCall(fuzzPage)
  check('fuzz conservación (600 transfers, semilla fija): totales intactos', fuzz.same && fuzz.moved > 50, `moved=${fuzz.moved} before=${JSON.stringify(fuzz.before)} after=${JSON.stringify(fuzz.after)}`)

  const copper = await pageCall(copperPage)
  check('cobre: mena determinista en semilla conocida (misma celda x2)', !!copper.first && copper.deterministic, JSON.stringify(copper))
  check('cobre: drop cobre-crudo y fundición a lingote-cobre', copper.dropId === 'cobre-crudo' && copper.smeltOut === 'lingote-cobre', JSON.stringify(copper))
  check('cobre: receta cable ×3 y movableFor', copper.cableId === 'cable' && copper.cableAmount === 3 && copper.movableTolva === false && copper.movableTierra === true, JSON.stringify(copper))
  check('movilidad registrada por API surte efecto en movableFor (y se restaura)', copper.mobilityForced === false && copper.mobilityRestored === true, JSON.stringify(copper))

  const trans = await pageCall(transportSetup)
  check('tolva parada por señal (stub): no extrae con potencia', trans.signal.stoppedSource === 3 && trans.signal.stoppedDest === 0, JSON.stringify(trans.signal))
  check('tolva reanuda al caer la señal', trans.signal.resumedDest >= 1, JSON.stringify(trans.signal))
  check('cadena: tras 1 paso el total se conserva (fuente+tolva+conductos+destino)', trans.mid.total === 5 && trans.mid.source < 5, JSON.stringify(trans.mid))
  await nearShot(boot.ox + 6, boot.oy + 11)
  await snap('tolva-conducto-cofre.png')
  const chain = await pageCall(chainFinish)
  check('conducto: ruta tolva→2 conductos→cofre completa', chain.dest === 5 && chain.source === 0 && chain.transit === 0, JSON.stringify(chain))

  const clog = await pageCall(clogTtlPage)
  check('conducto clog: sin destino válido el ítem espera', clog.clogged === 2, JSON.stringify(clog))
  check('conducto TTL: con 64 saltos no se mueve; con 0 sí', clog.ttlHeld === 1 && clog.ttlDest === 0 && clog.ttlReleased === 1, JSON.stringify(clog))

  const clas = await pageCall(classifierPage)
  check('clasificador: papa→facing, trigo→derecha, sin pérdida', clas.eastPapa === 2 && clas.southTrigo === 2 && clas.bufferLeft === 0, JSON.stringify(clas))

  const horno = await pageCall(hornoSetup)
  check('horno automático: combustible sembrado en fuel vía adaptador', horno.fuel0 === 2, JSON.stringify(horno))
  await sleep(4500)
  const ledger = await pageCall(hornoLedger)
  check('horno automático: tolva→horno→tolva→cofre con ledger trigo+2·emp=6', ledger.ledger === 6 && ledger.emp >= 1, JSON.stringify(ledger))
  await nearShot(boot.ox, boot.oy - 1)
  await snap('horno-automatico.png')

  const fab = await pageCall(fabricaPage)
  check('fábrica: no consume a mitad de proceso y cable al completar', fab.midIn === 2 && fab.doneIn === 0 && fab.doneOut === 3, JSON.stringify(fab))
  check('fábrica: bloqueada sin hueco en salida (no consume)', fab.blockedIn === 2 && fab.blockedCobble === 256, JSON.stringify(fab))
  check('fábrica: cambio de receta (tronco→wood×4)', fab.woodOut === 4 && fab.lingoteLeft === 0, JSON.stringify(fab))

  const seg = await pageCall(segadoraPage)
  check('segadora: planta con semilla del buffer y cosecha madura a buffer', seg.planted === true && seg.seedsAfterPlant === 1 && seg.matureId === 'trigo-4' && seg.harvested >= 1 && seg.bufferTrigo >= 1, JSON.stringify(seg))
  check('segadora: replanta tras cosechar (etapa 0, semilla consumida)', seg.afterId === 'trigo' && seg.seedsAfterPlant === 1, JSON.stringify(seg.afterId))
  check('farms plantInto sin semillas: nunca inventa', seg.fakePlanted === false && (seg.fakeCell === 'air' || seg.fakeCell === 'labrada'), JSON.stringify({ fakePlanted: seg.fakePlanted, fakeCell: seg.fakeCell }))

  const demo = await pageCall(demoPage)
  check('prensa demo: papa×2→pure-papa en 3 s (sin consumir a mitad)', demo.prensaOk && demo.midPapa === 2 && demo.afterPapa === 0 && demo.pure === 1, JSON.stringify(demo))
  check('sensor-bulto: lee conteo de papa adyacente (analógico)', demo.sensorLevel === 7 && demo.sensorEval?.out === 7, JSON.stringify(demo))
  check('/patatometro responde con el conteo de la prensa', typeof demo.patatometro === 'string' && demo.patatometro.includes('3 papa(s)'), JSON.stringify(demo))
  // vista de la prensa con el resultado dentro
  await pageCall(async () => {
    const B = globalThis.__B
    B.machines.open(B.coords.prensa.px, B.coords.prensa.py)
  })
  await snap('prensa-mod.png')
  await pageCall(async () => {
    const B = globalThis.__B
    B.machines.close()
  })

  // persistencia real: guardar, recargar la página, reinstalar hosts
  persistCoords = await pageCall(persistSeedPage)
  check('persistencia: tolva retiene 1 papa antes de guardar (destino aire)', persistCoords.inTolva === 1, JSON.stringify(persistCoords))
  await navigate(`${BASE}/game.html`)
  await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.farms)`, 25000)
  await sleep(900)
  await pageCall(setupPage)
  const persisted = await evaluate(`(${persistCheckPage.toString()})(${JSON.stringify(persistCoords)})`)
  // Integración IV: el host del shell tickea en vivo tras recargar y la
  // tolva puede haber seguido extrayendo; lo exigible es restauración +
  // conservación (buffer + cofre fuente = 3 papas), no una cifra fija.
  check('persistencia auto: buffer de tolva restaurado tras recargar (conservación)', persisted.tolvaPapa >= 1 && persisted.tolvaPapa + persisted.chestAbove === 3 && persisted.blockTolva === 'tolva', JSON.stringify(persisted))
  check('persistencia machines: entrada y receta restauradas tras recargar', persisted.fabricaIn === 1 && !!persisted.recipeKey && persisted.blockFabrica === 'fabrica', JSON.stringify(persisted))

  const exceptions = getEvents().exception?.length ?? 0
  check('sin excepciones de página durante el probe', exceptions === 0, `exceptions=${exceptions}`)
} catch (error) {
  console.log(`FAIL excepción del probe: ${error?.stack ?? error}`)
  results.push({ name: 'excepción del probe', pass: false })
  try {
    const ev = getEvents()
    console.log('eventos-evaluación:', JSON.stringify(ev.exception?.slice(-5)))
  } catch {}
} finally {
  try { await close() } catch {}
}

const pass = results.filter(r => r.pass).length
const fail = results.length - pass
console.log(`RESULTADO automation-probe PASS=${pass} FAIL=${fail}`)
console.log(`capturas: ${EVIDENCE}`)
process.exitCode = fail > 0 ? 1 : 0
