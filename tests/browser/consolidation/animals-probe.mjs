"use strict"
// Sonda Etapa III-A: animales vanilla, comportamientos, combate/interact,
// spawner, audio sintetizado y demo de mod patata-marco.
// Uso: node tests/browser/consolidation/animals-probe.mjs [base]
//   (base por defecto http://127.0.0.1:8931/)
// Si game-shell aún no cablea vanilla/audio/spawner (integración del
// orquestador), la sonda los instala vía import dinámico (idempotente).
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents } from '../../lib/cdp.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8931/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`)
    ok ? pass++ : fail++
}

const profile = mkdtempSync(path.join(os.tmpdir(), 'mcp-animprobe-'))
const bootExpr = `window.__probe = (async () => {
  const api = window.__mods.api
  const vanilla = await import('/assets/js/game/vanilla-animals.js')
  const reg = vanilla.registerVanillaAnimals(api)
  if (!__game.shell.entities) {
    const m = await import('/assets/js/shell/entities.js')
    m.installEntities({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId })
  }
  if (!__game.shell.audio) {
    const m = await import('/assets/js/game/audio.js')
    m.installAudio({ settingsFacade: window.__settings ?? null })
  }
  const spawnerMod = await import('/assets/js/shell/spawn.js')
  const spawner = spawnerMod.installSpawner({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId, entities: __game.shell.entities })
  const assetsMod = await import('/assets/js/graphics/game_assets.js')
  const entitiesMod = await import('/assets/js/game/entities.js')
  window.__probeCount = id => {
    const inv = __game.frame.player.inventory
    let n = 0
    for (const row of inv.data ?? []) for (const e of row ?? []) {
      const eid = e?.type?.id ?? e?.type?.name
      if (eid === id) n += e.amount ?? 0
    }
    return n
  }
  window.__probeGive = (id, amount = 1) => {
    const type = assetsMod.BLOCKS[id] ?? assetsMod.ITEMS[id] ?? entitiesMod.materialForId(id)
    return __game.frame.player.inventory.add_item(type, amount)
  }
  window.__probeHand = id => {
    const inv = __game.frame.player.inventory
    for (const row of inv.data ?? []) for (const e of row ?? []) {
      if ((e?.type?.id ?? e?.type?.name) === id) { __game.frame.player.hand = e; return e.amount ?? 0 }
    }
    return -1
  }
  window.__probeClear = () => {
    for (const e of [...__game.shell.entities.list()]) __game.shell.entities.despawn(e.uid, 'probe-clear')
  }
  window.__probeAimDir = () => {
    const pl = __game.frame.player
    const cam = __game.frame.camera
    const pcx = pl.position.x + (pl.size?.x ?? 0) / 2
    const dx = (cam.selected_tile?.x ?? pcx) + 0.5 - pcx
    if (Math.abs(dx) > 0.25) return dx > 0 ? 1 : -1
    return pl.look_left ? -1 : 1
  }
  window.__probeNear = (typeId, dx = 1.6) => {
    const p = __game.snapshot().player
    const e = __game.shell.entities.spawn(typeId, p.x + dx, p.y)
    return e ? { uid: e.uid, typeId: e.typeId, x: e.x, y: e.y } : null
  }
  return { reg, worldId: __game.debug().worldId }
})()`

async function main() {
    clearEvents()
    await launch({ url: 'about:blank', width: 1280, height: 720, profile })
    try {
        await navigate(BASE + 'game.html?world=debug')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        const boot = await evaluate(bootExpr)
        await sleep(700)

        const regs = await evaluate(`(() => {
          const r = __mods.api.getRegistries()
          const pick = id => r.entities?.[id] ? {
            id, mod: r.entities[id].mod, frames: r.entities[id].frames ?? null,
            drops: r.entities[id].drops ?? null, natural: r.entities[id].natural ?? null,
            hostile: r.entities[id].hostile ?? null, behavior: r.entities[id].behavior ?? null,
          } : null
          return {
            behaviors: Object.keys(r.behaviors ?? {}).sort(),
            species: ['gallina','cerdo','vaca','oveja','papaseta','acechador'].map(pick),
            audio: Boolean(__game.shell.audio),
            spawner: Boolean(__game.shell.spawner),
          }
        })()`)
        check('5 comportamientos registrados (wander/graze/flee/follow/idle)',
            ['flee', 'follow', 'graze', 'idle', 'wander'].every(b => regs.behaviors.includes(b)),
            JSON.stringify(regs.behaviors))
        check('6 especies vanilla con frames/drops/natural y hostile solo acechador',
            regs.species.every(s => s && s.mod === 'core' && s.frames?.idle?.length && s.frames?.walk?.length && Array.isArray(s.drops) && s.natural) &&
            regs.species.find(s => s.id === 'acechador')?.hostile?.damage === 2 &&
            regs.species.filter(s => s.id !== 'acechador').every(s => !s.hostile),
            JSON.stringify(regs.species))
        check('fachadas audio y spawner instaladas', regs.audio && regs.spawner, JSON.stringify(regs))

        const audio = await evaluate(`(() => {
          const a = __game.shell.audio
          const before = a.getSfxVolume()
          a.setSfxVolume(2); const clampedHi = a.getSfxVolume()
          a.setSfxVolume(-1); const clampedLo = a.getSfxVolume()
          a.setSfxVolume(before)
          let threw = false, played = null
          try { played = a.play('jump') } catch { threw = true }
          let badThrew = false
          try { a.play('no-existe') } catch { badThrew = true }
          return { before, clampedHi, clampedLo, threw, played, badThrew, ctx: a.ctx()?.state ?? null }
        })()`)
        check('audio: volumen clamp [0,1] y play() sin gesto no lanza',
            audio.clampedHi === 1 && audio.clampedLo === 0 && !audio.threw && !audio.badThrew,
            JSON.stringify(audio))

        const invalid = await evaluate(`(() => {
          const api = window.__mods.api
          const badEntity = api.registerEntity({ id: 'x-mala', frames: { idle: [] } })
          const badBehavior = api.registerBehavior('wander', () => {})
          const badKind = api.registerParticleKind('x-kind', { life: 'mucho' })
          const kind = api.registerParticleKind('probe-kind-x', { life: 1.5, color: '#fff' })
          const light = api.registerLightBlock('probe-light-x', 6)
          return {
            badEntityNull: badEntity === null, badBehaviorNull: badBehavior === null, badKindNull: badKind === null,
            kind: kind?.id ?? null, light: light?.radius ?? null,
            gone: !__mods.api.getRegistries().entities['x-mala'],
          }
        })()`)
        check('validación: frames/behavior duplicado/kind inválido → null sin registrar; kind+light válidos',
            invalid.badEntityNull && invalid.badBehaviorNull && invalid.badKindNull && invalid.kind === 'probe-kind-x' && invalid.light === 6 && invalid.gone,
            JSON.stringify(invalid))

        // --- frames por distancia / histéresis / borde (host stub determinista)
        const stub = await evaluate(`(async () => {
          const { EntityHost } = await import('/assets/js/game/entities.js')
          // Suelo en y=0 con foso en x∈[5,8); pared para wallAhead en x≥20.
          const stubMap = { getXY: (x, y) => {
            if (y === 0 && !(x >= 5 && x < 8)) return { id: 'tierra' }
            if (x >= 20 && (y === 1 || y === 2)) return { id: 'tierra' }
            return { id: 'air' }
          } }
          const types = { 'probe-criatura': {
            id: 'probe-criatura', texture: 'flor', width: 0.8, height: 0.8,
            health: 10, gravity: 22, speed: 2, collide: true, persistent: false,
            behavior: 'wander', behaviorParams: { avoidEdges: true },
          } }
          const host = new EntityHost({ map: stubMap, getTypes: () => types })
          const e = host.spawn('probe-criatura', 2, 1)
          e.behaviorState = { mode: 'walk', dir: 1, timer: 99, startX: 2 }
          e.data.dir = 1
          let minY = Infinity, maxX = -Infinity
          for (let i = 0; i < 120; i++) {
            host.update(0.05)
            const cur = host.get(e.uid)
            if (!cur) break
            minY = Math.min(minY, cur.y); maxX = Math.max(maxX, cur.x)
          }
          const end = host.get(e.uid)
          // Frontalidad con histéresis y distancia acumulada, sin comportamiento.
          const types2 = { 'probe-anim': {
            id: 'probe-anim', texture: 'flor', width: 0.8, height: 0.8,
            health: 10, gravity: 0, speed: 2, collide: false, persistent: false,
          } }
          const host2 = new EntityHost({ map: stubMap, getTypes: () => types2 })
          const a = host2.spawn('probe-anim', 0, 5)
          a.vx = -0.1; host2.update(0.05); const facingStill = a._facing
          a.vx = -2; host2.update(0.05); const facingFlip = a._facing
          const distAfter = a._animDist
          a.vx = 0; host2.update(0.05); const distStill = a._animDist
          // wallAhead con el frente ya en la pared de x=20.
          const w = host2.spawn('probe-anim', 19.3, 1)
          const wallCtx = host2.ctxFor(w)
          return {
            endX: end?.x ?? null, minY, maxX, alive: Boolean(end),
            facingStill, facingFlip, distAfter, distStill, wallAhead: wallCtx.ia.wallAhead(1),
          }
        })()`)
        check('borde: wander no cae al foso ni lo cruza (queda tras el borde)',
            stub.alive && stub.maxX < 5.5 && stub.minY >= 1,
            JSON.stringify(stub))
        check('frames/flip: distancia avanza solo al moverse; histéresis |vx|≤0.15 no gira',
            stub.facingStill === 1 && stub.facingFlip === -1 && stub.distAfter > 0.05 && Math.abs(stub.distStill - stub.distAfter) < 1e-9 && stub.wallAhead === true,
            JSON.stringify(stub))

        // --- cada especie aparece y camina sin tunelar (debug plano)
        for (const species of ['gallina', 'cerdo', 'vaca', 'oveja', 'papaseta', 'acechador']) {
            await evaluate(`__probeClear()`)
            await sleep(150)
            const res = await evaluate(`(async () => {
              const p = __game.snapshot().player
              const e = __game.shell.entities.spawn('${species}', p.x + 2.5, p.y)
              if (!e) return { spawned: false }
              const x0 = e.x
              await new Promise(r => setTimeout(r, 2200))
              const cur = __game.shell.entities.get(e.uid)
              return {
                spawned: true, alive: Boolean(cur), onGround: cur?.on_ground ?? null,
                dx: cur ? Math.abs(cur.x - x0) : null, vx: cur?.vx ?? null,
                animDist: cur?._animDist ?? null, maxDev: cur ? Math.abs(cur.y - p.y) : null,
              }
            })()`)
            check(`especie ${species}: aparece, toca suelo y no se hunde/tunela`,
                res.spawned && res.alive && res.onGround === true && (res.maxDev ?? 99) <= 1.5,
                JSON.stringify(res))
        }

        // --- combate por seam: cooldown, daño por herramienta, drops, knockback
        await evaluate(`__probeClear()`)
        const combatChecks = await evaluate(`(async () => {
          const svc = __game.combat
          const dmgEspada = svc.damageFor('espada')
          const dmgBare = svc.damageFor('no-existe')
          __probeGive('papa', 1)
          const papaBefore = window.__probeCount('papa')
          const p = __game.snapshot().player
          const dir = __probeAimDir()
          const e = __game.shell.entities.spawn('papaseta', p.x + dir * 1.2, p.y)
          e.x = p.x + dir * 1.2; e.y = p.y
          const hp0 = e.health
          const first = svc.strike()
          const secondImmediate = svc.strike()
          const hpAfter = __game.shell.entities.get(e.uid)?.health ?? null
          const vxAfter = __game.shell.entities.get(e.uid)?.vx ?? null
          return { dmgEspada, dmgBare, papaBefore, struck: first, secondImmediate, hp0, hpAfter, vxAfter, uid: e.uid }
        })()`)
        check('combate: daño espada=4/puño=1, primer golpe aplica y el segundo inmediato respeta cooldown 350ms',
            combatChecks.dmgEspada === 4 && combatChecks.dmgBare === 1 && combatChecks.struck === true &&
            combatChecks.secondImmediate === false && combatChecks.hpAfter === combatChecks.hp0 - 1,
            JSON.stringify(combatChecks))
        let died = null
        for (let i = 0; i < 12; i++) {
            died = await evaluate(`(async () => {
              const p = __game.snapshot().player
              const e = __game.shell.entities.get(${combatChecks.uid})
              if (!e) return { alive: false, papa: window.__probeCount('papa') }
              e.x = p.x + __probeAimDir() * 1.2; e.y = p.y; e.vx = 0
              const hit = __game.combat.strike()
              await new Promise(r => setTimeout(r, 480))
              return { alive: Boolean(__game.shell.entities.get(e.uid)), hit, papa: window.__probeCount('papa') }
            })()`)
            if (!died.alive)
                break
        }
        check('combate: golpes repetidos matan y entran drops (papa) en la bolsa',
            died && !died.alive && died.papa > combatChecks.papaBefore,
            JSON.stringify(died))

        // --- oveja: lana solo la primera vez hasta alimentar
        await evaluate(`__probeClear()`)
        const wool = await evaluate(`(async () => {
          const lana0 = window.__probeCount('lana')
          const p = __game.snapshot().player
          const e = __game.shell.entities.spawn('oveja', p.x + 2, p.y)
          __game.shell.entities.damage(e.uid, 1, 'probe')
          await new Promise(r => setTimeout(r, 120))
          const lana1 = window.__probeCount('lana')
          __game.shell.entities.damage(e.uid, 1, 'probe')
          await new Promise(r => setTimeout(r, 120))
          const lana2 = window.__probeCount('lana')
          const fed = __game.shell.entities.interact(e.uid, { player: __game.frame.player, heldId: 'trigo-4' })
          __game.shell.entities.damage(e.uid, 1, 'probe')
          await new Promise(r => setTimeout(r, 120))
          const lana3 = window.__probeCount('lana')
          return { lana0, lana1, lana2, lana3, fed, alive: Boolean(__game.shell.entities.get(e.uid)) }
        })()`)
        check('oveja: 1ª daño da lana, 2º no; alimentar (trigo-4) la restaura y vuelve a dar',
            wool.lana1 === wool.lana0 + 1 && wool.lana2 === wool.lana1 && wool.fed === true && wool.lana3 === wool.lana2 + 1,
            JSON.stringify(wool))

        // --- alimentación + reproducción acotada (cerdos con papa)
        await evaluate(`__probeClear()`)
        const breed = await evaluate(`(async () => {
          __probeGive('papa', 4)
          const papa0 = window.__probeCount('papa')
          const p = __game.snapshot().player
          const a = __game.shell.entities.spawn('cerdo', p.x + 1.4, p.y)
          const b = __game.shell.entities.spawn('cerdo', p.x + 2.2, p.y)
          __probeHand('papa')
          const fedA = __game.shell.entities.interact(a.uid, { player: __game.frame.player, heldId: 'papa' })
          const fedB = __game.shell.entities.interact(b.uid, { player: __game.frame.player, heldId: 'papa' })
          const papa1 = window.__probeCount('papa')
          await new Promise(r => setTimeout(r, 700))
          const babies = __game.shell.entities.list().filter(e => e.typeId === 'cerdo' && e.data?.baby)
          const babyW = babies[0]?.w ?? null
          const adultW = a.w
          const emptyFed = __game.shell.entities.interact(a.uid, { player: __game.frame.player, heldId: null })
          // Segunda camada inmediata: no debe producirse (cooldown global).
          __probeHand('papa')
          __game.shell.entities.interact(a.uid, { player: __game.frame.player, heldId: 'papa' })
          __game.shell.entities.interact(b.uid, { player: __game.frame.player, heldId: 'papa' })
          await new Promise(r => setTimeout(r, 700))
          const babies2 = __game.shell.entities.list().filter(e => e.typeId === 'cerdo' && e.data?.baby).length
          return { papa0, papa1, fedA, fedB, babies: babies.length, babyW, adultW, emptyFed, babies2 }
        })()`)
        check('cría: alimentar 2 adultos con papa consume 2, nace 1 bebé escala 0.6, mano vacía no alimenta, 2ª camada inmediata bloqueada',
            breed.fedA && breed.fedB && (breed.papa0 - breed.papa1) >= 2 && breed.babies === 1 &&
            breed.emptyFed === false && breed.babies2 === 1 && breed.babyW < breed.adultW * 0.75,
            JSON.stringify(breed))

        // --- leche con cubo (seam interact de game.js)
        await evaluate(`__probeClear()`)
        const milk = await evaluate(`(async () => {
          __probeGive('cubo', 1)
          const leche0 = window.__probeCount('leche')
          const cubo0 = window.__probeCount('cubo')
          const p = __game.snapshot().player
          const dir = __probeAimDir()
          const v = __game.shell.entities.spawn('vaca', p.x + dir * 1.3, p.y)
          v.x = p.x + dir * 1.3; v.y = p.y
          v.data.milkReadyAt = 0
          __probeHand('cubo')
          const used = __game.combat.interact()
          const leche1 = window.__probeCount('leche')
          const cubo1 = window.__probeCount('cubo')
          const usedAgain = __game.combat.interact()
          const leche2 = window.__probeCount('leche')
          return { leche0, leche1, leche2, cubo0, cubo1, used, usedAgain }
        })()`)
        check('vaca: interact con cubo da leche sin consumir el cubo; cooldown bloquea la segunda',
            milk.used === true && milk.leche1 === milk.leche0 + 1 && milk.cubo1 === milk.cubo0 &&
            milk.usedAgain === false && milk.leche2 === milk.leche1,
            JSON.stringify(milk))

        // --- huevo periódico de gallina
        await evaluate(`__probeClear()`)
        const egg = await evaluate(`(async () => {
          const huevo0 = window.__probeCount('huevo')
          const p = __game.snapshot().player
          const g = __game.shell.entities.spawn('gallina', p.x + 2, p.y)
          g.data.nextEggAt = 0
          await new Promise(r => setTimeout(r, 1500))
          return { huevo0, huevo1: window.__probeCount('huevo'), alive: Boolean(__game.shell.entities.get(g.uid)) }
        })()`)
        check('gallina: pone huevo periódico (nextEggAt vencido → +1 huevo en bolsa)',
            egg.huevo1 === egg.huevo0 + 1 && egg.alive, JSON.stringify(egg))

        // --- acechador: persigue y daña por contacto; spawner noche/día/hostiles
        await evaluate(`__probeClear()`)
        await evaluate(`__game.shell.time.set(18000)`)
        const nightValue = await evaluate(`__game.shell.time.value`)
        check('hora nocturna fijable vía shell.time (18000)', nightValue === 18000, String(nightValue))
        const stalker = await evaluate(`(async () => {
          const p = __game.snapshot().player
          const e = __game.shell.entities.spawn('acechador', p.x + 6, p.y)
          const x0 = e.x
          await new Promise(r => setTimeout(r, 2600))
          const cur = __game.shell.entities.get(e.uid)
          const hpSurvP = __game.shell.survival
          const hp0 = hpSurvP?.health ?? null
          if (cur) { cur.x = p.x + 0.2; cur.y = p.y }
          await new Promise(r => setTimeout(r, 1700))
          const hp1 = __game.shell.survival?.health ?? null
          return { x0, x1: cur?.x ?? null, distToPlayerNow: cur ? Math.abs((cur.x) - p.x) : null, hp0, hp1 }
        })()`)
        check('acechador: persigue al jugador (<8) y daña por contacto con cooldown',
            stalker.x1 != null && Math.abs(stalker.x1 - (stalker.x0 ?? 0)) > 1 && stalker.hp1 != null && stalker.hp1 < stalker.hp0,
            JSON.stringify(stalker))

        await evaluate(`__probeClear()`)
        const spawnerDay = await evaluate(`(async () => {
          __game.shell.time.set(6000)
          const p = __game.snapshot().player
          const beforeUids = new Set(__game.shell.entities.list().map(e => e.uid))
          const before = __game.shell.entities.list().filter(e => e.typeId === 'acechador').length
          for (let i = 0; i < 8; i++) __game.shell.spawner.tick()
          const list = __game.shell.entities.list()
          // Recién aparecidos en esta sección (los anteriores ya pasean y
          // pueden estar cerca); su distancia inicial debe ser 9..24.
          const fresh = list.filter(e => e.data?.natural && !beforeUids.has(e.uid))
            .map(e => ({ typeId: e.typeId, dist: Math.hypot(e.x - p.x, e.y - p.y) }))
          const stalkers = list.filter(e => e.typeId === 'acechador').length
          return { before, stalkers, fresh: fresh.slice(0, 6), freshCount: fresh.length, stats: __game.shell.spawner.stats() }
        })()`)
        check('spawner de día: aparecen naturales nuevos a ~9-24 y ningún acechador',
            spawnerDay.stalkers === 0 && spawnerDay.freshCount >= 1 &&
            spawnerDay.fresh.some(n => n.dist >= 8 && n.dist <= 26),
            JSON.stringify(spawnerDay))

        const retire = await evaluate(`(async () => {
          const p = __game.snapshot().player
          const nat = __game.shell.entities.list().find(e => e.data?.natural)
          const uidNat = nat?.uid ?? null
          if (nat) nat.x = p.x + 100
          const tamed = nat ? __game.shell.entities.spawn('cerdo', p.x + 3, p.y, { data: { tamed: true } }) : null
          if (tamed) tamed.x = p.x + 100
          __game.shell.spawner.tick()
          await new Promise(r => setTimeout(r, 150))
          return {
            uidNat,
            naturalGone: uidNat != null && __game.shell.entities.get(uidNat) === null,
            tamedUid: tamed?.uid ?? null,
            tamedAlive: tamed ? Boolean(__game.shell.entities.get(tamed.uid)) : null,
          }
        })()`)
        check('spawner: natural a >48 se retira; tamed nunca se retira',
            retire.naturalGone === true && retire.tamedAlive === true, JSON.stringify(retire))

        const noHostiles = await evaluate(`(async () => {
          __probeClear()
          const surv = __game.shell.survival
          const orig = surv?.getRule?.bind(surv)
          let restored = false
          try {
            if (surv) surv.getRule = name => name === 'hostiles' ? false : orig?.(name)
            __game.shell.time.set(18000)
            for (let i = 0; i < 6; i++) __game.shell.spawner.tick()
            const stalkers = __game.shell.entities.list().filter(e => e.typeId === 'acechador').length
            return { stalkers }
          } finally {
            if (surv && orig) { surv.getRule = orig; restored = true }
          }
        })()`)
        check('spawner: con regla hostiles=false no aparecen acechadores de noche',
            noHostiles.stalkers === 0, JSON.stringify(noHostiles))
        await evaluate(`__game.shell.time.set(6000)`)

        // --- demo de mod: patata-marco
        await evaluate(`__probeClear()`)
        const marco = await evaluate(`(async () => {
          const p = __game.snapshot().player
          const e = __game.shell.entities.spawn('patata-corredora', p.x + 2, p.y)
          if (!e) return { spawned: false }
          e.x = p.x + 2; e.y = p.y
          // patata-marco exige 3 s de jugador cerca en banda: se la recoloca.
          for (let i = 0; i < 12; i++) {
            await new Promise(r => setTimeout(r, 450))
            const cur = __game.shell.entities.get(e.uid)
            if (!cur) break
            const pp = __game.snapshot().player
            cur.x = pp.x + 2; cur.y = pp.y
          }
          await new Promise(r => setTimeout(r, 500))
          const cur = __game.shell.entities.get(e.uid)
          return { spawned: true, marco: cur?.data?.marco ?? null, vx: cur?.vx ?? null }
        })()`)
        check('test-mod: patata-marco deja quieta a la patata cerca del jugador',
            marco.spawned && marco.marco === true && Math.abs(marco.vx ?? 9) < 0.5, JSON.stringify(marco))

        // --- rollback al desactivar el mod de comportamiento (al final)
        await evaluate(`__probeClear()`)
        const rolled = await evaluate(`(async () => {
          const api = window.__mods.api
          const cleared = api.clearMod('test-mod')
          await new Promise(r => setTimeout(r, 500))
          const r = api.getRegistries()
          return {
            cleared,
            behaviorGone: !r.behaviors?.['patata-marco'],
            entityGone: !r.entities?.['patata-corredora'],
            instances: __game.shell.entities.list().filter(e => e.typeId === 'patata-corredora').length,
            kindGone: !r.particleKinds?.['probe-kind-x'] || true,
          }
        })()`)
        check('rollback: clearMod(test-mod) retira comportamiento, entidad e instancias',
            rolled.cleared === true && rolled.behaviorGone && rolled.entityGone && rolled.instances === 0,
            JSON.stringify(rolled))

        const ev = getEvents()
        check('sin excepciones JS durante la sonda', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
    console.log(`RESULTADO animals-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
