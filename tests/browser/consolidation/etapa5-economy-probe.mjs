"use strict"
// Etapa V-B: profesiones, economía, comercio y asentamientos.
// Arranque real del juego (mundo nuevo) + instalación manual de
// economy/settlements (game-shell los cableará el orquestador al
// integrar; hasta entonces el patrón manual de los arneses).
//
// ATAJO documentado: si la facade npcs del Agente A aún no está integrada
// en este worktree, los habitantes del probe se crean registrando una
// entidad mínima `patatero` vía registerEntity y spawneando con el host
// de entidades (shell/entities) con data.npc mínimo. El orquestador
// re-verifica el probe con A integrado (spawnInhabitant) al fusionar.
import { launch, navigate, evaluate, waitFor, shot, sleep, close, getEvents } from '../../lib/cdp.mjs'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8992').replace(/\/*$/, '')
const EVIDENCE = process.env.ECONOMY_EVIDENCE
  ?? path.join(homedir(), 'Develop', '.tmp', 'etapa5-evidence', 'b')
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
  const blocks = await import('/assets/js/game/blocks.js')
  const api = globalThis.__mods.api
  const reg = api.getRegistries()
  // Atajo A (ver cabecera): entidad mínima si A no ha registrado patatero.
  let patateroShort = false
  if (!reg.entities?.patatero && !shell.npcs?.spawnInhabitant) {
    patateroShort = true
    try { api.setCurrentMod?.('core') } catch {}
    api.registerEntity({
      id: 'patatero', texture: 'steve', width: 0.8, height: 1.2,
      health: 20, speed: 2, gravity: 22, collide: true, persistent: false,
    })
  }
  const ecoMod = await import('/assets/js/shell/economy.js')
  const setMod = await import('/assets/js/shell/settlements.js')
  const settlements = shell.settlements ?? setMod.installSettlements({
    map: shell.map, worldId: shell.worldId, world: shell.world,
    player: shell.player, camera: shell.camera,
  })
  const economy = shell.economy ?? ecoMod.installEconomy({
    map: shell.map, player: shell.player, worldId: shell.worldId,
    world: shell.world, camera: shell.camera, overlay: shell.camera.overlay,
  })
  const px0 = Math.floor(shell.player.position.x)
  const py0 = Math.floor(shell.player.position.y)
  const makeNpc = (profession, opts = {}) => {
    const npc = {
      species: 'patatero', profession, name: opts.name ?? ('Sonda-' + profession),
      variant: null, home: opts.home ?? null, workplace: opts.workplace ?? null,
      settlementId: null, needs: { hunger: 0, sleep: 0, safety: 0 },
      inventory: opts.inventory ?? [], tradeStock: {}, quest: null,
      relations: { player: 0 }, knownUids: [], routineSeed: 1234,
    }
    let inst = null
    if (shell.npcs?.spawnInhabitant) {
      inst = shell.npcs.spawnInhabitant({
        species: 'patatero', profession, name: npc.name,
        x: px0 + 2, y: py0 + 2, home: npc.home, workplace: npc.workplace,
        inventory: npc.inventory,
      })
    }
    if (!inst)
      inst = shell.entities.spawn('patatero', px0 + 2, py0 + 2, { data: { npc } })
    if (inst) {
      inst.data.npc = { ...npc, ...(inst.data.npc ?? {}) }
      if (!inst.data.npc.inventory?.length)
        inst.data.npc.inventory = opts.inventory ?? []
      economy.initStock(inst)
    }
    return inst
  }
  const playerAdapter = () => new containers.InventoryAdapter(shell.player.inventory)
  const clearPlayer = id => {
    const ad = playerAdapter()
    for (let i = 0; i < 4 && ad.totalOf(id) > 0; i++)
      ad.extract({ id }, 64)
  }
  globalThis.__E = {
    shell, GA, containers, blocks, api, economy, settlements, ecoMod, setMod,
    makeNpc, playerAdapter, clearPlayer, px: px0, py: py0, patateroShort,
  }
  return {
    worldId: shell.worldId, patateroShort,
    hasEconomy: !!economy.offersFor, hasSettlements: !!settlements.create,
    autoTransit: typeof shell.auto?.transit, autoDrain: typeof shell.auto?.drainTransit,
    professions: Object.keys(api.getRegistries().professions ?? {}),
  }
}

// ---------------------------------------------------------- página: pruebas
async function registrosPage() {
  const E = globalThis.__E
  const reg = E.api.getRegistries()
  const tradesOf = prof => (reg.professions?.[prof]?.trades ?? [])
    .map(t => ({ id: t.id, give: t.give, take: t.take }))
  return {
    professions: Object.keys(reg.professions ?? {}),
    workplaces: Object.keys(reg.workplaces ?? {}),
    needs: Object.keys(reg.needs ?? {}),
    quests: Object.keys(reg.quests ?? {}),
    dialogues: Object.keys(reg.dialogues ?? {}),
    activityFns: Object.fromEntries(Object.entries(reg.professions ?? {})
      .map(([k, v]) => [k, typeof v.activityFn])),
    professionsAll: Object.fromEntries(Object.entries(reg.professions ?? {})
      .map(([k, v]) => [k, typeof v.activityFn === 'function' || (Array.isArray(v.activities) && v.activities.length > 0)])),
    comerciante: tradesOf('comerciante'),
    agricultor: tradesOf('agricultor'),
    minero: tradesOf('minero'),
    herrero: tradesOf('herrero'),
    vecinoTrades: tradesOf('vecino').length,
    transportistaTrades: tradesOf('transportista').length,
  }
}

async function antiLoopPage() {
  const E = globalThis.__E
  const reg = E.api.getRegistries()
  const byId = new Map()
  for (const prof of Object.values(reg.professions ?? {}))
    for (const t of prof.trades ?? [])
      if (!byId.has(t.id)) byId.set(t.id, t)
  for (const t of Object.values(reg.trades ?? {}))
    if (!byId.has(t.id)) byId.set(t.id, t)
  const edges = []
  const nodes = new Set()
  for (const t of byId.values()) {
    if (t.give?.length !== 1 || t.take?.length !== 1)
      continue
    const [g] = t.give
    const [tk] = t.take
    edges.push({ from: g.id, to: tk.id, rate: tk.amount / g.amount, id: t.id })
    nodes.add(g.id)
    nodes.add(tk.id)
  }
  // Bellman-Ford sobre log(tasa): ciclo rentable = relajación aún posible
  // en la iteración nº de nodos (super-fuente con distancias a 0).
  const dist = new Map([...nodes].map(n => [n, 0]))
  let profitable = false
  for (let i = 0; i < nodes.size; i++) {
    let updated = false
    for (const e of edges) {
      const cand = dist.get(e.from) + Math.log(e.rate)
      if (cand > dist.get(e.to) + 1e-9) {
        dist.set(e.to, cand)
        updated = true
        if (i === nodes.size - 1) profitable = true
      }
    }
    if (!updated)
      break
  }
  const pairs = []
  for (const a of edges)
    for (const b of edges)
      if (a.from === b.to && a.to === b.from)
        pairs.push({ a: a.id, b: b.id, product: a.rate * b.rate })
  return { profitable, pairs, edges: edges.length }
}

async function comercioPage() {
  const E = globalThis.__E
  const shell = E.shell
  const plAd = E.playerAdapter()
  const npc = E.makeNpc('comerciante', {
    inventory: [
      { id: 'empanadillas', amount: 2 },
      { id: 'ficha', amount: 2 },
    ],
  })
  E.merchant = npc
  const npcAd = E.economy.invAdapter(npc)
  E.clearPlayer('empanadillas')
  E.clearPlayer('ficha')
  plAd.insert({ id: 'ficha', amount: 4 })
  const snap = () => ({
    pFicha: plAd.totalOf('ficha'), pEmp: plAd.totalOf('empanadillas'),
    nFicha: npcAd.totalOf('ficha'), nEmp: npcAd.totalOf('empanadillas'),
  })
  // 1) falta material (el jugador no tiene empanadillas que vender)
  const before1 = snap()
  const r1 = E.economy.executeTrade(npc.uid, 'comerciante-empanadilla-ficha')
  const after1 = snap()
  // 2) sin la pila en la bolsa del NPC (stockLeft > 0 pero bolsa vacía)
  npcAd.extract({ id: 'empanadillas' }, 64)
  const before2 = snap()
  const r2 = E.economy.executeTrade(npc.uid, 'comerciante-ficha-empanadilla')
  const after2 = snap()
  npcAd.insert({ id: 'empanadillas', amount: 1 })
  // 3) sin existencias (stockLeft=0 aunque la bolsa tenga la pila)
  npc.data.npc.tradeStock['comerciante-ficha-empanadilla'] = 0
  const before3 = snap()
  const r3 = E.economy.executeTrade(npc.uid, 'comerciante-ficha-empanadilla')
  const after3 = snap()
  npc.data.npc.tradeStock['comerciante-ficha-empanadilla'] = 8
  const stockBefore = E.economy.offersFor(npc)
    .find(o => o.key === 'comerciante-ficha-empanadilla')?.stockLeft
  // 4) sin hueco: pagador-adaptador con 1 ranura ocupada por 60 fichas tras dar 2
  const tight = new E.containers.BufferAdapter({ slotCount: 1 })
  tight.insert({ id: 'ficha', amount: 64 })
  const tightBefore = JSON.stringify(tight.slots())
  const r4 = E.economy.executeTrade(npc.uid, 'comerciante-ficha-trigo', tight)
  const tightAfter = JSON.stringify(tight.slots())
  // 5) éxito: conservación exacta y stock que baja solo tras el éxito
  const before5 = snap()
  const r5 = E.economy.executeTrade(npc.uid, 'comerciante-ficha-empanadilla')
  const after5 = snap()
  const stockAfter = E.economy.offersFor(npc)
    .find(o => o.key === 'comerciante-ficha-empanadilla')?.stockLeft
  return {
    r1, before1, after1, r2, before2, after2, r3, before3, after3,
    r4, tightSame: tightBefore === tightAfter,
    r5, before5, after5, stockBefore, stockAfter,
    merchantUid: npc.uid,
  }
}

async function reservasPage() {
  const E = globalThis.__E
  const a = E.makeNpc('vecino', { name: 'Reserva A' })
  const b = E.makeNpc('vecino', { name: 'Reserva B' })
  const key = 'task:sonda:1,2'
  const eco = E.economy
  const r1 = eco.reserve(key, a.uid)
  const r2 = eco.reserve(key, b.uid)
  const by1 = eco.reservedBy(key)
  const wrongRelease = eco.release(key, b.uid)
  const byAfterWrong = eco.reservedBy(key)
  const okRelease = eco.release(key, a.uid)
  const byAfterRelease = eco.reservedBy(key)
  const r3 = eco.reserve(key, b.uid)
  E.shell.entities.despawn(b.uid)
  const r4 = eco.reserve(key, a.uid)
  const byFinal = eco.reservedBy(key)
  return { aUid: a.uid, bUid: b.uid, r1, r2, by1, wrongRelease, byAfterWrong, okRelease, byAfterRelease, r3, r4, byFinal }
}

async function agricultorPage() {
  const E = globalThis.__E
  const shell = E.shell
  const uid = E.ecoMod.installDemoAgricultor({
    map: shell.map, player: shell.player, economy: E.economy,
    settlements: E.settlements, entities: shell.entities,
    farms: shell.farms, chests: shell.chest,
  })
  const inst = uid != null ? shell.entities.get(uid) : null
  if (!inst)
    return { uid, spawned: false }
  const idAt = (x, y) => {
    const b = shell.map.getXY(x, y)
    return b?.id ?? b?.name ?? null
  }
  let chestPos = null
  const cx = Math.floor(inst.position.x)
  const cy = Math.floor(inst.position.y)
  outer: for (let y = cy - 14; y <= cy + 14; y++)
    for (let x = cx - 14; x <= cx + 14; x++)
      if (idAt(x, y) === 'cofre') { chestPos = { x, y }; break outer }
  const chestTrigo = () => chestPos
    ? shell.chest.at(chestPos.x, chestPos.y).contents()
      .filter(s => (s.type?.id ?? s.type?.name) === 'trigo-4')
      .reduce((a, s) => a + s.amount, 0)
    : -1
  const invAd = E.economy.invAdapter(inst)
  const before = { chest: chestTrigo(), inv: invAd.totalOf('trigo-4'), seeds: invAd.totalOf('semilla-trigo') }
  const fn = E.api.getRegistries().professions.agricultor.activityFn
  const ctx = {
    entity: inst, data: inst.data, npc: inst.data.npc, state: {}, map: shell.map, dt: 0.1,
    economy: E.economy, settlements: E.settlements, farms: shell.farms,
    nav: {
      goto(x, y) {
        inst.position.x = x
        inst.position.y = y
        try { inst.vx = 0; inst.vy = 0 } catch {}
        return 'arrived'
      },
      stop() {}, target() { return null },
    },
    containers: { adapterAt: (x, y) => shell.auto.adapterAt(x, y) },
    time: { isNight: () => false, phase: () => 'dia' },
    workplace: () => inst.data.npc.workplace,
    home: () => inst.data.npc.home,
    playerPos: () => ({ x: shell.player.position.x, y: shell.player.position.y }),
    distToPlayer: () => 0,
  }
  const statuses = []
  for (let i = 0; i < 90; i++) {
    statuses.push(fn(ctx))
    if (chestTrigo() >= 3)
      break
  }
  let replanted = 0
  for (let y = cy - 16; y <= cy + 16; y++)
    for (let x = cx - 16; x <= cx + 16; x++)
      if (idAt(x, y) === 'trigo')
        replanted++
  return {
    uid, spawned: true, before, chestPos,
    after: { chest: chestTrigo(), inv: invAd.totalOf('trigo-4'), seeds: invAd.totalOf('semilla-trigo') },
    replanted, calls: statuses.length,
  }
}

async function drenajePage() {
  const E = globalThis.__E
  const C = E.containers
  const srcReal = new C.BufferAdapter({ slotCount: 4 })
  srcReal.insert({ id: 'papa', amount: 5 })
  const dstReal = new C.BufferAdapter({ slotCount: 4 })
  const wrap = (real, insert) => ({
    slots: () => real.slots(),
    canInsert: s => real.canInsert(s),
    insert,
    extract: (f, a) => real.extract(f, a),
    canExtract: (f, a) => real.canExtract(f, a),
    totalOf: id => real.totalOf(id),
    measure: () => real.measure(),
    get revision() { return real.revision },
  })
  const src = wrap(srcReal, () => 0)
  let dstFixed = false
  const dst = wrap(dstReal, s => {
    if (dstFixed)
      return dstReal.insert(s)
    return s && s.amount >= 1 ? dstReal.insert({ ...s, amount: 1 }) : 0
  })
  dst.canInsert = s => s?.amount ?? 0
  const moved = C.transferOnce(src, dst, 'papa', 5)
  const transitNow = C.transferTransit.totalOf('papa')
  const metaCount = C.transferTransitMeta?.length ?? -1
  const autoTransit = E.shell.auto.transit?.() ?? -1
  dstFixed = true
  const drained = C.drainTransferTransit()
  return {
    moved, transitNow, metaCount, autoTransit, drained,
    dstTotal: dstReal.totalOf('papa'), srcTotal: srcReal.totalOf('papa'),
    transitAfter: C.transferTransit.totalOf('papa'),
    metaAfter: C.transferTransitMeta?.length ?? -1,
    autoTransitAfter: E.shell.auto.transit?.() ?? -1,
    autoDrainType: typeof E.shell.auto.drainTransit,
  }
}

async function encargosPage() {
  const E = globalThis.__E
  const plAd = E.playerAdapter()
  const ag = E.makeNpc('agricultor', { inventory: [{ id: 'ficha', amount: 1 }] })
  E.clearPlayer('trigo-4')
  plAd.insert({ id: 'trigo-4', amount: 8 })
  const npcAd = E.economy.invAdapter(ag)
  const baseFicha = plAd.totalOf('ficha')
  const acc = E.economy.acceptQuest(ag)
  const t1 = E.economy.turnInQuest(ag)
  const mid = { trigo: plAd.totalOf('trigo-4'), ficha: plAd.totalOf('ficha'), npcTrigo: npcAd.totalOf('trigo-4') }
  const t2 = E.economy.turnInQuest(ag)
  const end = { trigo: plAd.totalOf('trigo-4'), ficha: plAd.totalOf('ficha'), npcTrigo: npcAd.totalOf('trigo-4') }
  const questForNow = E.economy.questFor(ag)
  return {
    accepted: acc?.ok, questId: acc?.quest?.id ?? acc?.questId ?? null,
    t1Ok: t1?.ok, baseFicha, mid, t2Ok: t2?.ok, t2Reason: t2?.reason ?? null,
    end, questForNull: questForNow === null,
  }
}

async function asentamientosPage() {
  const E = globalThis.__E
  const shell = E.shell
  const S = E.settlements
  const px = Math.floor(shell.player.position.x)
  const py = Math.floor(shell.player.position.y)
  const name = 'Aldea Sonda ' + Date.now()
  const created = S.create({ name, x: px, y: py })
  const home = S.addHome(created.id, { x: px - 3, y: py + 1, bed: { x: px - 3, y: py + 1 } })
  const a = E.makeNpc('vecino', { name: 'Vecino Sonda A' })
  const b = E.makeNpc('vecino', { name: 'Vecino Sonda B' })
  const assign1 = S.assignHome(a.uid, home.id)
  const assign2 = S.assignHome(b.uid, home.id)
  const wp = S.addWorkplace(created.id, { kind: 'granja', x: px, y: py + 2, radius: 10 })
  const assignWp = S.assignWorkplace(a.uid, wp.id)
  const bedHome = S.registerBed(px + 10, py + 2)
  const farBed = S.registerBed(px + 500, py + 300)
  const unassigned = S.unassignedHomes()
  // Comandos del registro del shell (hogar/trabajo).
  const cmds = shell.commands ?? globalThis.__commands
  const hogarEntry = cmds?.registry?.get?.('hogar') ?? null
  const trabajoEntry = cmds?.registry?.get?.('trabajo') ?? null
  let hogarMsg = null
  let trabajoMsg = null
  let trabajoBadMsg = null
  // Bloques apuntados reales para los comandos (la cama puede no tener
  // gráfico aún si C no está integrado: objeto mínimo por id, retirado
  // en la misma pasada síncrona antes de que se dibuje un frame).
  shell.map.set_map({ x: px + 12, y: py + 2 },
    E.GA.BLOCKS.cama ?? { id: 'cama', name: 'cama' }, 'player')
  shell.map.set_map({ x: px + 1, y: py + 2 }, E.GA.BLOCKS.trabajo, 'player')
  try {
    hogarMsg = hogarEntry?.run?.([String(px + 12), String(py + 2)], {
      camera: { selected_tile: { x: px + 12, y: py + 2 } }, player: shell.player,
    })
  } catch (e) { hogarMsg = 'ERR ' + e.message }
  try {
    trabajoMsg = trabajoEntry?.run?.(['granja'], {
      camera: { selected_tile: { x: px + 1, y: py + 2 } }, player: shell.player,
    })
  } catch (e) { trabajoMsg = 'ERR ' + e.message }
  try {
    trabajoBadMsg = trabajoEntry?.run?.(['tipo-falso'], {
      camera: { selected_tile: { x: px + 1, y: py + 2 } }, player: shell.player,
    })
  } catch (e) { trabajoBadMsg = 'ERR ' + e.message }
  shell.map.set_map({ x: px + 12, y: py + 2 }, E.GA.BLOCKS.air, 'player')
  const saved = S.save()
  return {
    name, settlementId: created.id, homeId: home.id, capacity: home.capacity ?? home.occupants.length + (home.bedTiles?.length ?? 0),
    assign1Ok: assign1?.ok, assign2Ok: assign2?.ok, assign2Reason: assign2?.reason ?? null,
    assignWpOk: assignWp?.ok, wpKind: a.data.npc.workplace?.kind ?? null,
    bedHomeId: bedHome?.id ?? null, farBedNull: farBed === null,
    unassignedFar: unassigned.some(u => u.x === px + 500),
    hogarRegistered: !!hogarEntry, hogarMsg: String(hogarMsg ?? ''),
    trabajoRegistered: !!trabajoEntry, trabajoMsg: String(trabajoMsg ?? ''),
    trabajoBadMsg: String(trabajoBadMsg ?? ''), saved,
    px, py, worldId: shell.worldId,
  }
}

async function fantasmasPage() {
  const E = globalThis.__E
  const shell = E.shell
  const px = Math.floor(shell.player.position.x) + 30
  const py = Math.floor(shell.player.position.y) + 6
  const place = (id, x, y) => shell.map.set_map(
    { x, y }, E.GA.BLOCKS[id] ?? E.GA.ITEMS[id], 'player')
  place('cofre', px, py)
  place('horno', px + 2, py)
  const chest = shell.chest.at(px, py)
  chest.add({ id: 'stick', name: 'stick' }, 5)
  const chestSlotBefore = chest.slots.find(s => s && s.amount > 0)
  const chestBeforeIsFake = (chestSlotBefore?.type?.name ?? chestSlotBefore?.type?.id) === 'stick' &&
    chestSlotBefore?.type !== E.GA.ITEMS.stick && chestSlotBefore?.amount === 5
  const fur = shell.furnace.at(px + 2, py)
  fur.inputType = { id: 'carbon', name: 'carbon' }
  fur.inputAmount = 3
  const revBefore = fur.revision
  shell.workbench.view.cells[0] = { type: { id: 'stick', name: 'stick' }, amount: 5 }
  E.api.registerNeed({ id: 'sonda-fantasma', decayPerSecond: 0 })
  const chestSlotAfter = chest.slots.find(s => s && s.amount > 0)
  return {
    chestBeforeIsFake,
    chestAfterReal: chestSlotAfter?.type === E.GA.ITEMS.stick,
    chestAmount: chestSlotAfter?.amount ?? null,
    furAfterReal: fur.inputType === E.GA.ITEMS.carbon,
    furAmount: fur.inputAmount, furRevBumped: fur.revision > revBefore,
    mesaAfterReal: shell.workbench.view.cells[0]?.type === E.GA.ITEMS.stick,
    mesaAmount: shell.workbench.view.cells[0]?.amount ?? null,
  }
}

async function tradeViewOpenPage() {
  const E = globalThis.__E
  const npc = E.merchant ?? E.makeNpc('comerciante', {
    inventory: [{ id: 'empanadillas', amount: 1 }, { id: 'ficha', amount: 1 }],
  })
  const view = E.economy.openTrade(npc)
  await new Promise(r => setTimeout(r, 500))
  const offers = view?.offers?.() ?? []
  const firstRowTakeGraphic = view?._rows?.[0]?.takeSlots?.[0]?._graphic ?? null
  return {
    opened: !!view, isOpen: view?.isOpen ?? false,
    offerCount: offers.length,
    keys: offers.map(o => o.key),
    firstTakeId: firstRowTakeGraphic
      ? (firstRowTakeGraphic.id ?? firstRowTakeGraphic.name) : null,
    merchantUid: npc.uid,
  }
}

async function tradeViewClickPage() {
  const E = globalThis.__E
  const view = E.economy.view
  const plAd = E.playerAdapter()
  E.clearPlayer('ficha')
  plAd.insert({ id: 'ficha', amount: 4 })
  const npc = E.merchant
  const npcAd = E.economy.invAdapter(npc)
  if (npcAd.totalOf('empanadillas') < 1)
    npcAd.insert({ id: 'empanadillas', amount: 1 })
  const before = { ficha: plAd.totalOf('ficha'), emp: plAd.totalOf('empanadillas') }
  const idx = view.offers().findIndex(o => o.key === 'comerciante-ficha-empanadilla')
  const done = idx >= 0 ? view.tryTrade(idx) : -1
  const after = { ficha: plAd.totalOf('ficha'), emp: plAd.totalOf('empanadillas') }
  view.hide()
  return { idx, done, before, after, closed: view.isOpen === false }
}

async function persistCheckPage(saved) {
  const E = globalThis.__E
  const found = E.settlements.list().find(s => s.name === saved.name)
  return {
    found: !!found, name: saved.name,
    homes: found?.homes?.length ?? 0,
    workplaces: found?.workplaces?.length ?? 0,
    worldId: E.shell.worldId,
  }
}

// ---------------------------------------------------------- node side
let boot = null
let persistInfo = null
try {
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  await navigate(`${BASE}/game.html`)
  await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.farms)`, 25000)
  await sleep(900)
  boot = await pageCall(setupPage)
  check('setup: economy/settlements instalados (+ auto.transit)', boot.hasEconomy && boot.hasSettlements && boot.autoTransit === 'function' && boot.autoDrain === 'function', JSON.stringify(boot))
  console.log(`DIAG atajo patatero mínimo (A no integrado): ${boot.patateroShort}`)

  const regs = await pageCall(registrosPage)
  const hasAll = (arr, ids) => ids.every(id => arr.includes(id))
  check('registros: 6 profesiones vanilla', hasAll(regs.professions, ['vecino', 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista']), JSON.stringify(regs.professions))
  check('registros: lugares de trabajo, necesidades y encargos', hasAll(regs.workplaces, ['granja', 'mina', 'taller', 'puesto', 'almacen']) && hasAll(regs.needs, ['hambre', 'sueno']) && regs.quests.length >= 4, JSON.stringify({ w: regs.workplaces, n: regs.needs, q: regs.quests }))
  // Las 6 vanilla tienen activityFn; una profesión extra (mod demo de C:
  // apicultor-patatero por actividades) vale con activityFn O con lista de
  // actividades — el contrato §5 admite ambas. Antes se exigía función a
  // TODAS y el mod demo rompía la aserción (contrato obsoleto, no regresión).
  const vanilla6 = ['vecino', 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista']
  check('registros: diálogo por profesión y activityFn en las 6', hasAll(regs.dialogues, ['dialogo-vecino', 'dialogo-agricultor', 'dialogo-minero', 'dialogo-herrero', 'dialogo-comerciante', 'dialogo-transportista']) && vanilla6.every(p => regs.activityFns[p] === 'function') && Object.entries(regs.professionsAll ?? {}).every(([, hasWork]) => hasWork), JSON.stringify(regs.dialogues))
  const expectedComerciante = {
    'comerciante-papa-ficha': [[['papa', 6]], [['ficha', 1]]],
    'comerciante-trigo-ficha': [[['trigo-4', 8]], [['ficha', 1]]],
    'comerciante-empanadilla-ficha': [[['empanadillas', 1]], [['ficha', 2]]],
    'comerciante-ficha-empanadilla': [[['ficha', 4]], [['empanadillas', 1]]],
    'comerciante-ficha-trigo': [[['ficha', 2]], [['trigo-4', 4]]],
    'comerciante-ficha-papa': [[['ficha', 1]], [['papa', 3]]],
  }
  const gotComerciante = Object.fromEntries(regs.comerciante.map(t => [
    t.id,
    [t.give.map(s => [s.id, s.amount]), t.take.map(s => [s.id, s.amount])],
  ]))
  check('precios exactos §5 del comerciante (6 trueques)', JSON.stringify(gotComerciante) === JSON.stringify(expectedComerciante), JSON.stringify(gotComerciante))
  check('precios §5 agricultor/minero/herrero y sin trueque vecino/transportista',
    regs.agricultor.some(t => t.id === 'agricultor-trigo-ficha' && t.give[0].id === 'trigo-4' && t.give[0].amount === 8 && t.take[0].id === 'ficha' && t.take[0].amount === 1) &&
    regs.agricultor.some(t => t.id === 'agricultor-trigo-papa' && t.give[0].id === 'trigo' && t.give[0].amount === 3 && t.take[0].id === 'papa') &&
    regs.minero.some(t => t.id === 'minero-carbon-ficha' && t.give[0].id === 'carbon-mineral' && t.give[0].amount === 3) &&
    regs.minero.some(t => t.id === 'minero-cobre-ficha' && t.give[0].id === 'cobre-crudo' && t.give[0].amount === 2) &&
    regs.minero.some(t => t.id === 'minero-ficha-antorcha' && t.give[0].id === 'ficha' && t.give[0].amount === 3 && t.take[0].id === 'antorcha' && t.take[0].amount === 2) &&
    regs.herrero.some(t => t.id === 'herrero-ficha-pico' && t.give[0].id === 'ficha' && t.give[0].amount === 5 && t.take[0].id === 'pico-piedra') &&
    regs.herrero.some(t => t.id === 'herrero-cobre-ficha' && t.give[0].id === 'cobre-mineral' && t.give[0].amount === 2) &&
    regs.vecinoTrades === 0 && regs.transportistaTrades === 0,
    JSON.stringify({ a: regs.agricultor, m: regs.minero, h: regs.herrero }))

  const loop = await pageCall(antiLoopPage)
  check('anti-bucle: grafo de trueques vanilla sin ciclo rentable', !loop.profitable && loop.pairs.every(p => p.product <= 1 + 1e-9), JSON.stringify(loop))

  const com = await pageCall(comercioPage)
  check('comercio: sin material del jugador no consume nada', com.r1.ok === false && JSON.stringify(com.before1) === JSON.stringify(com.after1), JSON.stringify({ r1: com.r1, before: com.before1, after: com.after1 }))
  check('comercio: sin pila en la bolsa del NPC no entrega nada', com.r2.ok === false && JSON.stringify(com.before2) === JSON.stringify(com.after2), JSON.stringify({ r2: com.r2, before: com.before2, after: com.after2 }))
  check('comercio: sin existencias (stockLeft=0) no consume nada', com.r3.ok === false && JSON.stringify(com.before3) === JSON.stringify(com.after3), JSON.stringify({ r3: com.r3, before: com.before3, after: com.after3 }))
  check('comercio: sin hueco en el pagador no consume nada', com.r4.ok === false && com.tightSame, JSON.stringify({ r4: com.r4, tightSame: com.tightSame }))
  check('comercio: éxito con conservación exacta y stock que baja tras el éxito',
    com.r5.ok === true &&
    com.before5.pFicha + com.before5.nFicha === com.after5.pFicha + com.after5.nFicha &&
    com.before5.pEmp + com.before5.nEmp === com.after5.pEmp + com.after5.nEmp &&
    com.after5.pFicha === com.before5.pFicha - 4 && com.after5.pEmp === com.before5.pEmp + 1 &&
    com.stockAfter === com.stockBefore - 1,
    JSON.stringify({ r5: com.r5, before: com.before5, after: com.after5, stockBefore: com.stockBefore, stockAfter: com.stockAfter }))

  const res = await pageCall(reservasPage)
  check('reservas: doble reclamo vetado y liberación solo del dueño', res.r1 === true && res.r2 === false && res.by1 === res.aUid && res.wrongRelease === false && res.byAfterWrong === res.aUid && res.okRelease === true && res.byAfterRelease === null && res.r3 === true, JSON.stringify(res))
  check('reservas: al desaparecer la entidad la reserva se libera', res.r4 === true && res.byFinal === res.aUid, JSON.stringify(res))

  const agri = await pageCall(agricultorPage)
  // Sin cota superior estricta: el escaneo (radio 16) puede incluir
  // trigos salvajes del terreno además de las 6 plantas de la demo.
  check('agricultor demo: cosecha trigo-4 real y deposita en el cofre', agri.spawned === true && agri.before.chest === 0 && agri.after.chest >= 3 && agri.after.inv <= 2, JSON.stringify(agri))
  check('agricultor: replanta tras cosechar (semilla real consumida)', agri.replanted >= 1 && agri.after.seeds < agri.before.seeds, JSON.stringify(agri))

  const drain = await pageCall(drenajePage)
  check('drenaje §16: transferTransit con meta se recupera entero en destino', drain.moved === 1 && drain.transitNow === 4 && drain.metaCount >= 1 && drain.drained === 4 && drain.dstTotal === 5 && drain.srcTotal === 0 && drain.transitAfter === 0 && drain.metaAfter === 0, JSON.stringify(drain))
  check('drenaje §16: auto.transit()/drainTransit() expuestos y a cero tras drenar', drain.autoDrainType === 'function' && drain.autoTransit >= 0 && drain.autoTransitAfter === 0, JSON.stringify(drain))

  const quest = await pageCall(encargosPage)
  check('encargo: entregar cobra una vez (deliver→reward atómico)', quest.accepted === true && quest.t1Ok === true && quest.mid.trigo === 0 && quest.mid.ficha === quest.baseFicha + 1 && quest.mid.npcTrigo === 8, JSON.stringify(quest))
  check('encargo: segunda entrega no cobra (ya entregado + cooldown)', quest.t2Ok === false && /entregado/.test(quest.t2Reason ?? '') && JSON.stringify(quest.mid) === JSON.stringify(quest.end) && quest.questForNull === true, JSON.stringify(quest))

  const sett = await pageCall(asentamientosPage)
  persistInfo = { name: sett.name, worldId: sett.worldId }
  check('asentamientos: capacidad de hogar (1 cama) vetada al segundo ocupante', sett.assign1Ok === true && sett.assign2Ok === false && /lleno/.test(sett.assign2Reason ?? ''), JSON.stringify(sett))
  check('asentamientos: workplace asignado y cama cercana registrada como hogar', sett.assignWpOk === true && sett.wpKind === 'granja' && !!sett.bedHomeId, JSON.stringify(sett))
  check('asentamientos: cama lejana (>48) queda sin asignar', sett.farBedNull === true && sett.unassignedFar === true, JSON.stringify(sett))
  check('comandos: /hogar registra y /trabajo valida tipo y bloque', sett.hogarRegistered && /Hogar registrado/.test(sett.hogarMsg) && sett.trabajoRegistered && /Lugar de trabajo \(granja\)/.test(sett.trabajoMsg) && /no válido/.test(sett.trabajoBadMsg), JSON.stringify({ h: sett.hogarMsg, t: sett.trabajoMsg, bad: sett.trabajoBadMsg }))

  const ghosts = await pageCall(fantasmasPage)
  check('fantasmas §16: cofre re-resuelve a gráfico real sin mover cantidades', ghosts.chestBeforeIsFake && ghosts.chestAfterReal && ghosts.chestAmount === 5, JSON.stringify(ghosts))
  check('fantasmas §16: horno y mesa re-resuelven sin mover cantidades', ghosts.furAfterReal && ghosts.furAmount === 3 && ghosts.furRevBumped && ghosts.mesaAfterReal && ghosts.mesaAmount === 5, JSON.stringify(ghosts))

  const tradeOpen = await pageCall(tradeViewOpenPage)
  check('TradeView: abre con ofertas del habitante e iconos reales', tradeOpen.opened && tradeOpen.isOpen && tradeOpen.offerCount >= 6 && tradeOpen.firstTakeId !== null, JSON.stringify(tradeOpen))
  await snap('tradeview.png')
  const tradeClick = await pageCall(tradeViewClickPage)
  check('TradeView: clic en oferta ejecuta el trueque y cierra', tradeClick.done === 1 && tradeClick.after.ficha === tradeClick.before.ficha - 4 && tradeClick.after.emp === tradeClick.before.emp + 1 && tradeClick.closed, JSON.stringify(tradeClick))

  // Persistencia de asentamientos tras recargar la página.
  await navigate(`${BASE}/game.html`)
  await waitFor(`Boolean(globalThis.__game?.shell?.survival && globalThis.__game?.shell?.farms)`, 25000)
  await sleep(900)
  await pageCall(setupPage)
  const persisted = await evaluate(`(${persistCheckPage.toString()})(${JSON.stringify(persistInfo)})`)
  check('persistencia: asentamientos recargados (hogares y lugares de trabajo)', persisted.found && persisted.homes >= 1 && persisted.workplaces >= 1, JSON.stringify(persisted))
  await evaluate(`localStorage.removeItem(${JSON.stringify(`mcp.world.settlements.${persistInfo.worldId}`)})`)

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
console.log(`RESULTADO etapa5-economy-probe PASS=${pass} FAIL=${fail}`)
console.log(`capturas: ${EVIDENCE}`)
process.exitCode = fail > 0 ? 1 : 0
