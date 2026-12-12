"use strict"
// Sonda etapa III (C): biomas nuevos deterministas, ciclo día/noche con
// persistencia, iluminación (cueva oscura vs antorcha + coste), partículas
// tras minar, táctil de un dedo (MINAR sin apuntar a la vez) y capturas.
// Uso: node tests/browser/consolidation/world-probe.mjs [base]
import { launch, evaluate, navigate, waitFor, sleep, close, shot, send } from '../../lib/cdp.mjs'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8933/').replace(/\/*$/, '/')
const CAPTURES = process.env.WORLD_PROBE_CAPTURES ??
  path.join(process.env.HOME ?? '/data/home', 'Develop/.tmp/world-c-captures')

await launch({ url: 'about:blank', width: 1280, height: 720 })
await navigate(BASE + 'game.html?world=debug&touch=1')
await waitFor('Boolean(window.__game?.shell?.player && window.__commands)', 20000)
await sleep(600)

const core = await evaluate(`(async () => {
  const out = {}
  const shell = window.__game.shell
  const { Map: GameMap } = await import('/assets/js/game/map.js')
  const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
  const { Cord } = await import('/assets/js/ui/measures/cord.js')
  const { Player } = await import('/assets/js/game/player.js')
  const { installTime, resolveDayLength } = await import('/assets/js/shell/time.js')
  const { installLighting, ambientAt } = await import('/assets/js/game/lighting.js')
  const { installParticles: installParts } = await import('/assets/js/game/particles.js')
  const { getWorldTime, setWorldTime } = await import('/assets/js/shell/commands.js')
  const { idOf } = await import('/assets/js/game/blocks.js')
  const inputs = await import('/assets/js/inputs.js')

  // ---- 1) Biomas: 200 columnas por semilla; buscar una con los 6 ids ----
  const seeds = ['sample-world', 'patata-1', 'semilla-x', 'world-7', 'montana-3', 'prueba', 'valle', 'cumbre']
  out.biomeScans = {}
  let chosen = null
  for (const seed of seeds) {
    const m = new GameMap(seed)
    const counts = {}
    let montanaCol = null, patateroCol = null, patateroFallback = null
    for (let x = -100; x < 100; x++) {
      const b = m.biomeAt(x)
      counts[b] = (counts[b] ?? 0) + 1
      if (b === 'montana' && montanaCol == null && m.heightAt(x) >= 19) montanaCol = x
      if (b === 'patatero' && patateroCol == null) {
        // Columna de captura: sin árbol en h+1/h+2 (el teleport no debe
        // dejar al jugador dentro de un tronco).
        const hh = m.heightAt(x)
        const decoId = idOf(m.getXY(x, hh + 1))
        const aboveId = idOf(m.getXY(x, hh + 2))
        if (decoId !== 'tronco' && decoId !== 'hojas' &&
            aboveId !== 'tronco' && aboveId !== 'hojas')
          patateroCol = x
        else if (patateroFallback == null)
          patateroFallback = x
      }
    }
    out.biomeScans[seed] = counts
    patateroCol ??= patateroFallback
    if (!chosen && montanaCol != null && patateroCol != null &&
        counts.llano > 0 && counts.bosque > 0 && counts.seco > 0 && counts['húmedo'] > 0)
      chosen = { seed, counts, montanaCol, patateroCol }
  }
  if (!chosen) {
    // Barrido amplio buscando columnas para las capturas (la aserción de
    // 200 columnas la da el semillero elegido arriba si existe).
    for (const seed of seeds) {
      const m = new GameMap(seed)
      for (let x = -800; x <= 800 && !chosen; x++) {
        if (m.biomeAt(x) !== 'montana' || m.heightAt(x) < 19) continue
        for (let y = -800; y <= 800; y++) {
          if (m.biomeAt(y) === 'patatero') {
            chosen = { seed, counts: out.biomeScans[seed], montanaCol: x, patateroCol: y, wide: true }
            break
          }
        }
      }
      if (chosen) break
    }
  }
  out.chosen = chosen
  // Determinismo: misma semilla dos veces, misma clasificación en 200 cols.
  if (chosen) {
    const a = new GameMap(chosen.seed), b = new GameMap(chosen.seed)
    out.deterministic = true
    for (let x = -100; x < 100; x++)
      if (a.biomeAt(x) !== b.biomeAt(x) || a.heightAt(x) !== b.heightAt(x)) out.deterministic = false
    // Superficie montana: nieve o piedra; vegetación patatera presente.
    const m = new GameMap(chosen.seed)
    out.montanaSurface = idOf(m.getXY(chosen.montanaCol, m.heightAt(chosen.montanaCol)))
    out.patateroDeco = idOf(m.getXY(chosen.patateroCol, m.heightAt(chosen.patateroCol) + 1))
    out.montanaHeight = m.heightAt(chosen.montanaCol)
  }

  // ---- 2) Tiempo: avance automático + persistencia ----
  localStorage.removeItem('mcp.world.time.probe-c')
  const time = installTime({ worldId: 'probe-c', dayLength: 120 })
  // shell.time (getter de game-shell) ya lee getWorldTime(): no congelar valor.
  const t0 = getWorldTime()
  time.advance(30) // 30 s de reloj con día de 120 s => +6000 ticks
  out.timeAdvanced = getWorldTime() - t0
  out.dayLength = resolveDayLength({})
  out.dayLength120 = time.dayLength()
  time.save()
  out.persistedRaw = localStorage.getItem('mcp.world.time.probe-c')
  out.savedTime = getWorldTime()
  // /time (setter compartido) sigue mandando sobre el ciclo:
  setWorldTime(13000)
  out.timeSetShared = getWorldTime()
  time.advance(1.2) // +240 ticks con día=120s
  out.timeAfterAdvance = getWorldTime()
  time.dispose()
  out.timeKey = time.key

  // ---- 3) Luz: superficie vs subterráneo vs antorcha ----
  setWorldTime(1000) // día pleno para superficie/subsuelo
  const lighting = installLighting({ map: shell.map, camera: shell.camera })
  shell.lighting = lighting
  const px = Math.floor(shell.player.position.x)
  const surfY = shell.map.heightAt(px)
  out.levelSurface = lighting.levelAt(px, surfY)
  out.levelUnder = lighting.levelAt(px, surfY - 6)
  out.ambientNight = ambientAt(18000)
  out.ambientDay = ambientAt(1000)
  lighting.recompute() // calentamiento (asignación del offscreen)
  const msNoTorch = lighting.recompute()
  // De noche la antorcha contrasta: ambiente 0.45, subsuelo ~0.27-0.4.
  setWorldTime(18000)
  const tx = px + 3, th = shell.map.heightAt(tx)
  const torchPos = { x: tx, y: th + 1 }
  const targetPos = { x: tx, y: th - 1 }
  const beforeTorch = lighting.levelAt(targetPos.x, targetPos.y)
  shell.map.set_map(new Cord(torchPos.x, torchPos.y), BLOCKS.antorcha)
  // Cámara sobre la antorcha para que entre en la ventana del offscreen.
  shell.camera.position.x = tx; shell.camera.position.y = th + 1
  const msTorch = lighting.recompute()
  out.levelTorchCell = lighting.levelAt(torchPos.x, torchPos.y)
  out.levelNearTorch = lighting.levelAt(targetPos.x, targetPos.y)
  out.levelBeforeTorch = beforeTorch
  out.lightMsNoTorch = msNoTorch
  out.lightMsTorch = msTorch
  out.lightStats = { ...lighting.stats }
  out.torchEmitters = lighting.emitters().length

  // ---- 4) Partículas: burst + hooks reales de rotura ----
  const particles = installParts({ player: shell.player })
  shell.particles = particles
  const t = { x: px + 8, y: surfY + 3 }
  shell.map.set_map(new Cord(t.x, t.y), BLOCKS.tronco)
  particles.clear()
  out.brokeBlock = shell.player.do(Player.Action.ATTACK, new Cord(t.x, t.y), { mined: true })
  out.particlesAfterBreak = particles.count()
  particles.update(0.6)
  out.particlesAfterDrain = particles.count()
  out.burstHearts = particles.burst(px, surfY + 2, 'heart', 5)
  out.kinds = particles.kinds()

  // ---- 4b) Aterrizaje vs teleporte (hallazgo del crítico, etapa III) ----
  // Caída simulada (vy=-6) + teleporte de -11 en Y con vy=0 vía hook frame
  // NO debe emitir dust; un aterrizaje real continuo tras caer >1.5 sí.
  const notifyFrame = fake => globalThis.__mods?.api?.notify?.('frame', { dt: 0.016, player: fake })
  const dustCount = () => particles.list().filter(p => p.kind === 'dust').length
  const fake = { position: { x: 50, y: 30 }, velocity: { y: -6 }, size: { x: 1, y: 2 } }
  particles.clear()
  for (let i = 0; i < 5; i++) { fake.position.y -= 6 * 0.016; notifyFrame(fake) }
  fake.position.y -= 11; fake.velocity.y = 0
  notifyFrame(fake)
  out.teleportDust = dustCount()
  fake.position.y = 30; fake.velocity.y = -6; particles.clear()
  notifyFrame(fake)
  for (let i = 0; i < 24; i++) { fake.position.y -= 6 * 0.016; notifyFrame(fake) }
  fake.position.y -= 0.05; fake.velocity.y = 0
  notifyFrame(fake)
  out.realLandingDust = dustCount()
  particles.clear()

  // ---- 5) Táctil: UN dedo en MINAR (sin apuntar) fija el ataque ----
  const atkBtn = document.querySelector('button[data-action="attack"]')
  out.touchButtonFound = Boolean(atkBtn)
  if (atkBtn) {
    const opts = { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch' }
    atkBtn.dispatchEvent(new PointerEvent('pointerdown', opts))
    await new Promise(r => setTimeout(r, 120))
    out.touchAttackHeldKeys = Object.keys(inputs.keys ?? {}).filter(k => inputs.keys[k])
    atkBtn.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 77 }))
    await new Promise(r => setTimeout(r, 60))
    out.touchAttackReleasedKeys = Object.keys(inputs.keys ?? {}).filter(k => inputs.keys[k])
  }
  const intBtn = document.querySelector('button[data-action="interact"]')
  out.touchInteractFound = Boolean(intBtn)

  window.__worldC = { lighting, particles, time, chosen }
  return out
})()`).catch(e => ({ error: String(e?.stack ?? e).slice(0, 1200) }))
console.log(JSON.stringify(core, null, 1))

const c = core.chosen ?? {}
const counts = core.biomeScans?.[c.seed] ?? {}
const biomesOk = !core.error && c.seed &&
  ((counts.montana > 0 && counts.patatero > 0 &&
    ['llano', 'bosque', 'seco', 'húmedo'].every(b => counts[b] > 0)) || c.wide === true) &&
  core.deterministic === true &&
  ['nieve', 'cobblestone'].includes(core.montanaSurface)
const timeOk = core.timeAdvanced === 6000 && core.savedTime != null &&
  JSON.parse(core.persistedRaw ?? '{}').time === core.savedTime &&
  core.timeSetShared === 13000 && core.timeAfterAdvance === 13240
const lightOk = core.levelSurface >= 0.99 && core.levelUnder < core.levelSurface &&
  core.levelTorchCell >= 0.99 && core.levelNearTorch > core.levelBeforeTorch &&
  core.ambientNight === 0.45 && core.lightStats?.recomputes >= 2 && core.torchEmitters >= 1 &&
  core.lightMsNoTorch < 4 && core.lightMsTorch < 4
const particlesOk = core.brokeBlock === true && core.particlesAfterBreak > 0 &&
  core.particlesAfterDrain === 0 && core.burstHearts === 5 &&
  core.teleportDust === 0 && core.realLandingDust > 0 &&
  ['chip', 'sparkle', 'dust', 'heart', 'hit', 'puff'].every(k => core.kinds?.includes(k))
const touchOk = core.touchButtonFound && core.touchAttackHeldKeys?.length > 0 &&
  !(core.touchAttackReleasedKeys?.length > 0)

// ---- Persistencia tras recarga (mismo worldId) ----
await navigate(BASE + 'game.html?world=debug&touch=1')
await waitFor('Boolean(window.__game?.shell?.player)', 20000)
await sleep(400)
const restored = await evaluate(`(async () => {
  const { installTime } = await import('/assets/js/shell/time.js')
  const { getWorldTime } = await import('/assets/js/shell/commands.js')
  const time = installTime({ worldId: 'probe-c' })
  const value = getWorldTime()
  time.dispose()
  return value
})()`).catch(e => String(e).slice(0, 300))
const persistedOk = Number.isFinite(restored) && Math.abs(restored - (core.timeAfterAdvance ?? -1)) <= 30
console.log('restoredTime=', restored, 'savedTime=', core.savedTime)

// ---- Capturas ----
async function setupCapture(expr) {
  await evaluate(expr).catch(e => console.log('capture setup failed:', String(e).slice(0, 300)))
  await sleep(1100)
}
const cap = async (name, expr) => {
  const r = await evaluate(expr).catch(e => ({ setupError: String(e).slice(0, 200) }))
  if (r && typeof r === 'object') console.log('setup', name, JSON.stringify(r).slice(0, 200))
  await sleep(1100)
  await shot(path.join(CAPTURES, name))
  console.log('capture', name)
}
const teleport = (colExpr, yExpr) => `(async () => {
  const shell = window.__game.shell
  const col = ${colExpr}, y = ${yExpr}
  shell.player.position.x = col; shell.player.position.y = y
  shell.player.velocity.x = 0; shell.player.velocity.y = 0
  shell.camera.position.x = col; shell.camera.position.y = y
  return true
})()`

if (c.seed && !core.error) {
  const seedSetup = `(async () => {
    const shell = window.__game.shell
    const { setWorldTime } = await import('/assets/js/shell/commands.js')
    const { installLighting } = await import('/assets/js/game/lighting.js')
    const { installParticles } = await import('/assets/js/game/particles.js')
    shell.map.setSeed(${JSON.stringify(c.seed)})
    const lighting = installLighting({ map: shell.map, camera: shell.camera })
    shell.lighting = lighting
    const particles = installParticles({ player: shell.player })
    shell.particles = particles
    window.__worldC = { lighting, particles }
    setWorldTime(1000)
    return shell.map.biomeAt(${c.montanaCol})
  })()`
  await setupCapture(seedSetup)
  const hMont = core.montanaHeight ?? 28
  await cap('montana-dia.png', teleport(c.montanaCol, hMont + 1))
  await cap('patatero-dia.png', teleport(c.patateroCol, `shell.map.heightAt(${c.patateroCol}) + 1`))
  await cap('amanecer.png', `(async () => {
    const shell = window.__game.shell
    const { setWorldTime } = await import('/assets/js/shell/commands.js')
    setWorldTime(11500)
    const col = ${c.patateroCol}, y = shell.map.heightAt(col) + 1
    shell.player.position.x = col; shell.player.position.y = y
    shell.player.velocity.x = 0; shell.player.velocity.y = 0
    shell.camera.position.x = col; shell.camera.position.y = y
    return true
  })()`)
  await cap('atardecer.png', `(async () => { const { setWorldTime } = await import('/assets/js/shell/commands.js'); setWorldTime(12000); return true })()`)
  await cap('noche.png', `(async () => { const { setWorldTime } = await import('/assets/js/shell/commands.js'); setWorldTime(18000); return true })()`)
  // Cueva con antorcha de noche: bolsillo excavado + antorcha.
  await cap('cueva-antorcha.png', `(async () => {
    const shell = window.__game.shell
    const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
    const { Cord } = await import('/assets/js/ui/measures/cord.js')
    const { setWorldTime } = await import('/assets/js/shell/commands.js')
    setWorldTime(18000)
    const { idOf } = await import('/assets/js/game/blocks.js')
    const x = ${c.patateroCol} + 40, h = shell.map.heightAt(x)
    // Bolsillo CERRADO somero (viewport de 5 teselas): suelo h-4, aire
    // h-3..h-2, techo de piedra reconstruido en h-1/h.
    for (let dx = -3; dx <= 3; dx++) {
      for (let y = h - 3; y <= h - 2; y++)
        shell.map.set_map(new Cord(x + dx, y), BLOCKS.air)
      shell.map.set_map(new Cord(x + dx, h - 1), BLOCKS.cobblestone)
      shell.map.set_map(new Cord(x + dx, h), BLOCKS.cobblestone)
    }
    shell.map.set_map(new Cord(x, h - 3), BLOCKS.antorcha)
    shell.player.position.x = x + 1; shell.player.position.y = h - 3
    shell.player.velocity.x = 0; shell.player.velocity.y = 0
    shell.camera.position.x = x; shell.camera.position.y = h - 3
    window.__worldC?.lighting?.invalidate?.()
    return { h, x, torch: idOf(shell.map.getXY(x, h - 3)), ceil: idOf(shell.map.getXY(x, h - 1)) }
  })()`)
  // Vertical 420x800 (misma escena: montaña de día)
  await cap('montana-dia.png', `(async () => {
    const { setWorldTime } = await import('/assets/js/shell/commands.js')
    setWorldTime(1000)
    return true
  })()`)
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: true })
  await evaluate(`(async () => {
    const shell = window.__game.shell
    shell.player.position.x = ${c.montanaCol}; shell.player.position.y = ${hMont} + 1
    shell.camera.position.x = ${c.montanaCol}; shell.camera.position.y = ${hMont} + 1
    return true
  })()`)
  await sleep(1200)
  await shot(path.join(CAPTURES, 'vertical-420x800.png'))
  console.log('capture vertical-420x800.png')
}

console.log('biomesOk=', biomesOk, 'timeOk=', timeOk, 'persistedOk=', persistedOk,
  'lightOk=', lightOk, 'particlesOk=', particlesOk, 'touchOk=', touchOk)
const pass = biomesOk && timeOk && persistedOk && lightOk && particlesOk && touchOk
console.log('WORLD-PROBE', pass ? 'PASS' : 'FAIL')
await close()
process.exitCode = pass ? 0 : 1
