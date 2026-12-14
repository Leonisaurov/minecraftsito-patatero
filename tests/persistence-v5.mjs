"use strict"
// Q-V5-007/008: sondas de persistencia adversarial y export/import de mundos.
// Uso: node tests/persistence-v5.mjs [http://127.0.0.1:8765/]
import { launch, navigate, waitFor, evaluate, close } from './lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 260) : ''}`)
  ok ? pass++ : fail++
}

await launch({ url: BASE + 'index.html', width: 900, height: 600 })
try {
  const boot = await evaluate(`(async () => {
    const store = await import('/assets/js/shell/world-store.js')
    const storage = await import('/assets/js/shell/storage.js')
    window.__v5Store = store
    window.__v5Storage = storage
    window.__v5Worlds = (await import('/assets/js/shell/worlds.js')).worlds
    const id = window.__v5Worlds.create('v5-persist-probe')
    const state = window.__v5Worlds.load()
    const world = state.worlds.find(w => w.id === id)
    // Contenido real de varios subsistemas, con el id del mundo en la clave.
    storage.writeRaw('mcp.world.edits.' + id, JSON.stringify({ v: 1, cords: { '3,4': 'tierra' } }))
    storage.writeRaw('mcp.world.furnaces.' + id, JSON.stringify({ v: 1, furnaces: { '5,6': { fuel: 9 } } }))
    storage.writeRaw('mcp.world.workbench.' + id, JSON.stringify({ v: 1, stash: [{ id: 'papa', amount: 3 }] }))
    const text = store.exportWorld(id)
    window.__v5Export = text
    return { id, seed: world?.seed, text }
  })()`)
  const exported = await evaluate(`(() => { const p = JSON.parse(window.__v5Export)
    return { format: p.format, version: p.version, keys: Object.keys(p.data ?? {}) } })()`)
  check('exportWorld produce JSON con todos los subsistemas',
    exported.format === 'mcp-world' && exported.version === 1 &&
    ['edits', 'furnaces', 'workbench'].every(k => exported.keys.includes(k)),
    JSON.stringify(exported))

  const round = await evaluate(`(() => {
    const p = JSON.parse(window.__v5Store.exportWorld(${JSON.stringify(boot.id)}))
    const r = window.__v5Store.importWorld(p)
    const data = window.__v5Storage.listRawKeys().filter(k => k.endsWith('.' + r.id))
    const found = window.__v5Worlds.load().worlds.find(w => w.id === r.id)
    return { r, keys: data, found: Boolean(found), seed: found?.seed, old: p.world.seed }
  })()`)
  check('importWorld conserva semilla y claves sin duplicar el mundo',
    round.r.ok && round.r.id !== boot.id && round.found && round.seed === round.old &&
    round.keys.some(k => k.includes('edits')) && round.keys.some(k => k.includes('furnaces')),
    JSON.stringify(round))

  const corrupt = await evaluate(`(() => {
    const s = window.__v5Storage
    s.writeRaw('mcp.worlds.v1', '{json roto')
    const r = window.__v5Store.readWorlds()
    const raw = s.readRaw('mcp.worlds.v1')
    const imp = window.__v5Store.importWorld('{"format":"mcp-world","version":1}')
    s.removeRaw('mcp.worlds.v1')
    return { r, raw, imp }
  })()`)
  check('JSON corrupto NO se borra y el import lo rechaza',
    corrupt.r === null && corrupt.raw === '{json roto' && corrupt.imp.ok === false,
    JSON.stringify(corrupt))

  const future = await evaluate(`(() => {
    const s = window.__v5Storage
    const value = JSON.stringify({ v: 99, worlds: [{ id: 'futuro', name: 'Futuro' }] })
    s.writeRaw('mcp.worlds.v1', value)
    const read = window.__v5Store.readWorlds()
    const wrote = window.__v5Store.writeWorlds({ worlds: [] })
    const after = s.readRaw('mcp.worlds.v1')
    s.removeRaw('mcp.worlds.v1')
    return { read, wrote, after, same: after === value }
  })()`)
  check('versión futura nunca se sobrescribe',
    future.read?.v === 99 && future.wrote === false && future.same, JSON.stringify(future))

  const quota = await evaluate(`(() => {
    const s = window.__v5Storage
    const p = JSON.parse(window.__v5Export)
    const original = Storage.prototype.setItem
    // Las sondas de corrupción/versión futura dejaron la clave sin valor válido.
    s.writeRaw('mcp.worlds.v1', JSON.stringify({ v: 1, worlds: [p.world] }))
    const before = s.listRawKeys().length
    let calls = 0
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('mcp.world.') && ++calls >= 2) {
        const e = new DOMException('llena', 'QuotaExceededError'); throw e
      }
      return original.call(this, k, v)
    }
    let r
    try { r = window.__v5Store.importWorld(p) } finally { Storage.prototype.setItem = original }
    const after = s.listRawKeys().length
    return { r, before, after }
  })()`)
  check('cuota llena hace rollback y no deja claves huérfanas',
    quota.r.ok === false && /lleno|registro|localStorage/.test(quota.r.error) &&
    quota.after <= quota.before, JSON.stringify(quota))

  const saved = await evaluate(`(async () => {
    const id = ${JSON.stringify(boot.id)}
    window.__v5Storage.writeRaw('mcp.world.edits.' + id, JSON.stringify({ v: 1, pending: true }))
    window.dispatchEvent(new Event('pagehide'))
    await new Promise(r => setTimeout(r, 300))
    const after = window.__v5Storage.readRaw('mcp.world.edits.' + id)
    return { pending: JSON.parse(after)?.pending ?? null, after }
  })()`)
  check('pagehide con guardado pendiente conserva el delta',
    saved.pending === true, JSON.stringify(saved))

  await navigate(BASE + 'game.html?world=debug')
  await waitFor('Boolean(window.__game?.shell?.auto)', 30000)
  const facade = await evaluate(`(async () => {
    const store = await import('/assets/js/shell/world-store.js')
    store.installWorldTransfer(window.__game.shell)
    return { export: typeof window.__game.shell.exportWorld,
      import: typeof window.__game.shell.importWorld }
  })()`)
  check('exportWorld/importWorld publicables en __game.shell',
    facade.export === 'function' && facade.import === 'function', JSON.stringify(facade))

  const transit = await evaluate(`(async () => {
    const auto = window.__game?.shell?.auto
    return { hasFacade: Boolean(auto), orphans: auto?.transitOrphans?.() ?? null,
      transit: auto?.transit?.() ?? null }
  })()`)
  check('transferTransit huérfano es observable, nunca silencioso',
    transit.hasFacade && Array.isArray(transit.orphans) && Number.isFinite(transit.transit),
    JSON.stringify(transit).slice(0, 220))
} catch (err) {
  check('excepción en la sonda', false, err?.stack ?? err)
} finally {
  await close()
}
console.log(`RESULTADO PERSISTENCIA V5: PASS=${pass} FAIL=${fail}`)
process.exitCode = fail ? 1 : 0
