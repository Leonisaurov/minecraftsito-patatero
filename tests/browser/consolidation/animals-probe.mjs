"use strict"
// Sonda Etapa III-A: animales vanilla, comportamientos, combate/interact,
// spawner, audio sintetizado y demo de mod patata-marco.
// Uso: node tests/browser/consolidation/animals-probe.mjs [base]
//   (base por defecto http://127.0.0.1:8931/)
// Si game-shell aún no cablea vanilla/audio/spawner (integración del
// orquestador), la sonda los instala vía import dinámico (idempotente).
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents, tempProfile } from '../../lib/cdp.mjs'
import { rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8931/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`)
    ok ? pass++ : fail++
}

const profile = tempProfile('animprobe-profile-')
const bootExpr = `window.__probe = (async () => {
  const api = window.__mods.api
  const vanilla = await import('/assets/js/game/vanilla-animals.js')
  const reg = vanilla.registerVanillaAnimals(api)
  if (!__game.shell.entities) {
    const m = await import('/assets/js/shell/entities.js')
    m.installEntities({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId })
  }
  // game-shell restaura persistidos ANTES de que esta sonda registre los
  // vanilla (en el árbol integrado el orquestador registra antes: ver
  // game-shell). Aquí se restauran los que faltan tras registrar tipos.
  try {
    const widNow = __game.debug().worldId
    if (widNow && widNow !== 'debug' && __game.shell.entities?.host) {
      const st = await import('/assets/js/shell/storage.js')
      const saved = st.readVersioned('mcp.world.entities.' + widNow)
      if ((saved.status === 'ok' || saved.status === 'migrated') && Array.isArray(saved.value?.entities)) {
        const have = new Set(__game.shell.entities.list().map(e => e.uid))
        const missing = saved.value.entities.filter(r => !have.has(r.uid))
        if (missing.length) __game.shell.entities.host.restore(missing)
      }
    }
  } catch {}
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

        const audio = await evaluate(`(async () => {
          const a = __game.shell.audio
          const before = a.getSfxVolume()
          a.setSfxVolume(2); const clampedHi = a.getSfxVolume()
          a.setSfxVolume(-1); const clampedLo = a.getSfxVolume()
          a.setSfxVolume(before)
          let threw = false, played = null
          try { played = a.play('jump') } catch { threw = true }
          let badThrew = false
          try { a.play('no-existe') } catch { badThrew = true }
          const burst = [a.play('mineHit'), a.play('mineHit'), a.play('breakBlock'), a.play('breakBlock')]
          const voicesAfterBurst = a.voices()
          // Gesto simulado: el contexto debe reanudarse (running) tras él.
          window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
          await new Promise(r => setTimeout(r, 200))
          // Con el contexto ya creado, el par inmediato sí mide el throttle
          // de 30 ms (la primera creación puede superar los 30 ms).
          const jumpPair = [a.play('jump'), a.play('jump')]
          return {
            before, clampedHi, clampedLo, threw, played, jumpPair, badThrew, burst,
            voicesAfterBurst, maxVoices: a.maxVoices,
            ctx: a.ctx()?.state ?? null,
          }
        })()`)
        check('audio: clamp [0,1], play sin gesto no lanza, throttle global 30ms por nombre, voces≤tope y ctx running tras gesto',
            audio.clampedHi === 1 && audio.clampedLo === 0 && !audio.threw && !audio.badThrew &&
            audio.jumpPair?.[0] === true && audio.jumpPair?.[1] === false && audio.burst[0] === true && audio.burst[1] === false &&
            audio.burst[2] === true && audio.burst[3] === false &&
            audio.voicesAfterBurst <= audio.maxVoices && audio.ctx === 'running',
            JSON.stringify(audio))

        const invalid = await evaluate(`(async () => {
          const api = window.__mods.api
          const apiMod = await import('/assets/js/mods/api.js')
          const badEntity = api.registerEntity({ id: 'x-mala', frames: { idle: [] } })
          const badBehavior = api.registerBehavior('wander', () => {})
          const badKind = api.registerParticleKind('x-kind', { life: 'mucho' })
          apiMod.setCurrentMod('probe-kind-mod')
          const kind = api.registerParticleKind('probe-kind-x', { life: 1.5, color: '#fff' })
          const light = api.registerLightBlock('probe-light-x', 6)
          apiMod.setCurrentMod('core')
          return {
            badEntityNull: badEntity === null, badBehaviorNull: badBehavior === null, badKindNull: badKind === null,
            kind: kind?.id ?? null, kindMod: kind?.mod ?? null, light: light?.radius ?? null, lightMod: light?.mod ?? null,
            gone: !__mods.api.getRegistries().entities['x-mala'],
          }
        })()`)
        check('validación: frames/behavior duplicado/kind inválido → null sin registrar; kind+light válidos con dueño probe',
            invalid.badEntityNull && invalid.badBehaviorNull && invalid.badKindNull && invalid.kind === 'probe-kind-x' &&
            invalid.kindMod === 'probe-kind-mod' && invalid.light === 6 && invalid.lightMod === 'probe-kind-mod' && invalid.gone,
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
            onUpdate(ctx) { ctx.entity.vx = ctx.data.vxTarget ?? 0 },
          } }
          const host2 = new EntityHost({ map: stubMap, getTypes: () => types2 })
          const a = host2.spawn('probe-anim', 0, 5)
          a.data.vxTarget = -0.1; host2.update(0.05); const facingStill = a._facing
          a.data.vxTarget = -2; host2.update(0.05); const facingFlip = a._facing
          const distAfter = a._animDist
          a.data.vxTarget = 0; host2.update(0.05); const distStill = a._animDist
          // wallAhead con el frente ya en la pared de x=20.
          const w = host2.spawn('probe-anim', 19.3, 1)
          const wallCtx = host2.ctxFor(w)
          // Condición 3: con el behavior retirado (registro vacío) y sin
          // onUpdate que conduzca, un vx≠0 previo se anula en un update.
          const types3 = { 'probe-sinbehavior': {
            id: 'probe-sinbehavior', texture: 'flor', width: 0.8, height: 0.8,
            health: 10, gravity: 0, speed: 2, collide: false, persistent: false,
            behavior: 'wander',
          } }
          const host3 = new EntityHost({ map: stubMap, getTypes: () => types3, getBehaviors: () => ({}) })
          const c = host3.spawn('probe-sinbehavior', 0, 5)
          c.vx = 3
          host3.update(0.05)
          const cond3VxAfter = c.vx
          const cond3X = c.x
          return {
            endX: end?.x ?? null, minY, maxX, alive: Boolean(end),
            facingStill, facingFlip, distAfter, distStill, wallAhead: wallCtx.ia.wallAhead(1),
            cond3VxAfter, cond3X,
          }
        })()`)
        check('borde: wander no cae al foso ni lo cruza (queda tras el borde)',
            stub.alive && stub.maxX < 5.5 && stub.minY >= 1,
            JSON.stringify(stub))
        check('frames/flip: distancia avanza solo al moverse; histéresis |vx|≤0.15 no gira',
            stub.facingStill === 1 && stub.facingFlip === -1 && stub.distAfter > 0.05 && Math.abs(stub.distStill - stub.distAfter) < 1e-9 && stub.wallAhead === true,
            JSON.stringify(stub))
        check('cond3: behavior retirado (sin onUpdate) ⇒ vx=0 y sin desplazamiento en 1 update',
            stub.cond3VxAfter === 0 && stub.cond3X === 0,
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
              // Ventana de locomoción: se fuerza el modo walk del estado IA
              // (la decisión aleatoria idle/graze no es lo que se asevera)
              // y se exige desplazamiento real con |vx|>0 muestreado.
              e.behaviorState = { mode: 'walk', dir: 1, timer: 99, startX: e.x }
              let sawVx = false
              let cur = null
              for (let i = 0; i < 25; i++) {
                await new Promise(r => setTimeout(r, 200))
                cur = __game.shell.entities.get(e.uid)
                if (!cur) break
                if (Math.abs(cur.vx ?? 0) > 0.2) sawVx = true
                if ((cur._animDist ?? 0) > 0.5 && sawVx) break
              }
              return {
                spawned: true, alive: Boolean(cur), onGround: cur?.on_ground ?? null,
                dx: cur ? Math.abs(cur.x - x0) : null, sawVx,
                animDist: cur?._animDist ?? null, maxDev: cur ? Math.abs(cur.y - p.y) : null,
              }
            })()`)
            check(`especie ${species}: aparece, toca suelo, se desplaza con vx>0 en ventana y no se hunde/tunela`,
                res.spawned && res.alive && res.onGround === true && res.sawVx === true &&
                (res.animDist ?? 0) > 0.5 && (res.maxDev ?? 99) <= 1.5,
                JSON.stringify(res))
        }

        // --- combate por seam: cooldown, daño por herramienta, drops, knockback
        await evaluate(`__probeClear()`)
        const combatChecks = await evaluate(`(async () => {
          const svc = __game.combat
          const blocksMod = await import('/assets/js/game/blocks.js')
          const bTableHierro = typeof blocksMod.toolDamageFor === 'function'
            ? blocksMod.toolDamageFor('espada-hierro') : null
          const bTableEspada = typeof blocksMod.toolDamageFor === 'function'
            ? blocksMod.toolDamageFor('espada') : null
          const dmgEspada = svc.damageFor('espada')
          const dmgEspadaHierro = svc.damageFor('espada-hierro')
          const dmgBare = svc.damageFor('no-existe')
          __probeGive('papa', 1)
          const papaBefore = window.__probeCount('papa')
          // Spot despejado del debug (lejos de los fixtures de spawn: la LOS
          // no debe tropezar con el horno de debug) y cámara asentada.
          __game.frame.player.position.x = 30
          __game.frame.player.position.y = 8
          await new Promise(r => setTimeout(r, 600))
          const p = __game.snapshot().player
          const dir = __probeAimDir()
          const e = __game.shell.entities.spawn('papaseta', p.x + dir * 1.2, p.y)
          e.x = p.x + dir * 1.2; e.y = p.y
          const hp0 = e.health
          const first = svc.strike()
          const secondImmediate = svc.strike()
          const hpAfter = __game.shell.entities.get(e.uid)?.health ?? null
          const vxAfter = __game.shell.entities.get(e.uid)?.vx ?? null
          return { dmgEspada, dmgEspadaHierro, bTableHierro, bTableEspada, dmgBare, papaBefore, struck: first, secondImmediate, hp0, hpAfter, vxAfter, uid: e.uid }
        })()`)
        check('combate: daño espada (tabla de B si existe, si no fallback=4)/puño=1, primer golpe aplica y el segundo inmediato respeta cooldown 350ms',
            combatChecks.dmgEspada === (combatChecks.bTableEspada ?? 4) && combatChecks.dmgBare === 1 && combatChecks.struck === true &&
            combatChecks.secondImmediate === false && combatChecks.hpAfter === combatChecks.hp0 - 1,
            JSON.stringify(combatChecks))
        check('combate: espada-hierro = tabla de B si existe (toolDamageFor), si no fallback documentado =5',
            combatChecks.bTableHierro != null
                ? combatChecks.dmgEspadaHierro === combatChecks.bTableHierro
                : combatChecks.dmgEspadaHierro === 5,
            JSON.stringify(combatChecks))

        // --- Condición 1: muro entre jugador y entidad ⇒ sin ataque ni reset de minería
        const losTest = await evaluate(`(async () => {
          const svc = __game.combat
          const ent = __game.shell.entities.get(${combatChecks.uid})
          if (!ent) return { ok: false, stage: 'no-ent' }
          const assetsMod = await import('/assets/js/graphics/game_assets.js')
          const map = __game.frame.map
          const player = __game.frame.player
          const dir = __probeAimDir()
          const pcx = player.position.x + (player.size?.x ?? 0) / 2
          const pcy = player.position.y + (player.size?.y ?? 0) / 2
          ent.x = player.position.x + dir * 1.9; ent.y = player.position.y; ent.vx = 0
          ent.behaviorState = { mode: 'idle', timer: 99 }
          await new Promise(r => setTimeout(r, 450))
          const hp0 = ent.health
          const targetClear = svc.target()?.inst?.uid ?? null
          const wallX = Math.floor(pcx + dir * 1.05)
          const wallY = Math.floor(pcy)
          const ms = svc.miningState()
          const setMining = () => { ms.key = 'probe'; ms.progress = 0.42; ms.blockId = 'tierra' }
          map.set_map({ x: wallX, y: wallY }, assetsMod.BLOCKS.cobblestone)
          setMining()
          const targetWalled = svc.target()?.inst?.uid ?? null
          const struckWalled = svc.strike()
          const miningWalled = { key: ms.key, progress: ms.progress }
          const hpWalled = __game.shell.entities.get(${combatChecks.uid})?.health ?? null
          map.set_map({ x: wallX, y: wallY }, assetsMod.BLOCKS.air)
          const ent2 = __game.shell.entities.get(${combatChecks.uid})
          if (ent2) { ent2.x = player.position.x + dir * 1.9; ent2.y = player.position.y; ent2.vx = 0; ent2.behaviorState = { mode: 'idle', timer: 99 } }
          await new Promise(r => setTimeout(r, 450))
          setMining()
          const struckClear = svc.strike()
          const miningClear = { key: ms.key, progress: ms.progress }
          map.set_map({ x: wallX, y: wallY }, assetsMod.BLOCKS.air)
          return {
            ok: true, targetClear, targetWalled, struckWalled, miningWalled, hpWalled, hp0,
            struckClear, miningClear, uid: ${combatChecks.uid},
          }
        })()`)
        check('cond1 LOS: tras el muro no hay target/golpe ni reset de minería; sin muro golpea y resetea',
            losTest.ok && losTest.targetClear === losTest.uid && losTest.targetWalled === null &&
            losTest.struckWalled === false && losTest.miningWalled?.key === 'probe' &&
            Math.abs((losTest.miningWalled?.progress ?? -1) - 0.42) < 1e-9 && losTest.hpWalled === losTest.hp0 &&
            losTest.struckClear === true && losTest.miningClear?.progress === 0,
            JSON.stringify(losTest))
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
          // Condición 2 (parte en página): las marcas de cooldown viajan en
          // data serializada del padre; la recarga real (navegación) va a
          // continuación en su propia sección.
          const host = __game.shell.entities.host
          const recA = host.serialize().find(r => r.uid === a.uid)
          const marksSerialized = {
            breedReadyAt: recA?.data?.breedReadyAt ?? null,
            lastBredAt: recA?.data?.lastBredAt ?? null,
          }
          return { papa0, papa1, fedA, fedB, babies: babies.length, babyW, adultW, emptyFed, babies2, marksSerialized, uidA: a.uid, uidB: b.uid }
        })()`)
        check('cría: alimentar 2 adultos con papa consume 2, nace 1 bebé escala 0.6, mano vacía no alimenta, 2ª camada inmediata bloqueada',
            breed.fedA && breed.fedB && (breed.papa0 - breed.papa1) >= 2 && breed.babies === 1 &&
            breed.emptyFed === false && breed.babies2 === 1 && breed.babyW < breed.adultW * 0.75 &&
            breed.marksSerialized.breedReadyAt > 0 && breed.marksSerialized.lastBredAt > 0,
            JSON.stringify(breed))

        // --- Condición 4: con la bolsa llena la muerte se bloquea a 1 HP
        await evaluate(`__probeClear()`)
        const bagFull = await evaluate(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const assetsMod = await import('/assets/js/graphics/game_assets.js')
          let dropBlockedEvents = 0
          window.__mods.api.addHook('entity:drop-blocked', () => { dropBlockedEvents++ })
          apiMod.setCurrentMod('probe-bag-mod')
          const reg = window.__mods.api.registerEntity({
            id: 'probe-bolsa', texture: 'flor', width: 0.8, height: 0.8,
            health: 5, speed: 1, drops: [{ item: 'papa', amount: 1, chance: 1 }], persistent: false,
          })
          apiMod.setCurrentMod('core')
          const inv = __game.frame.player.inventory
          const savedEntries = []
          for (const row of inv.data) for (const entry of row) {
            savedEntries.push({ entry, type: entry.type, amount: entry.amount })
            entry.type = assetsMod.BLOCKS.cobblestone
            entry.amount = 64
          }
          const papaFull = window.__probeCount('papa')
          const p = __game.snapshot().player
          const e = __game.shell.entities.spawn('probe-bolsa', p.x + 2, p.y)
          const appliedLethal = __game.shell.entities.damage(e.uid, 999, 'probe')
          const aliveBlocked = __game.shell.entities.get(e.uid)
          const hpBlocked = aliveBlocked?.health ?? null
          // Liberar exactamente un hueco y volver a golpear: muerte + drop exacto.
          const firstEntry = savedEntries[0].entry
          firstEntry.type = assetsMod.BLOCKS.air
          firstEntry.amount = 0
          const appliedSecond = __game.shell.entities.damage(e.uid, 999, 'probe')
          const goneAfter = __game.shell.entities.get(e.uid) === null
          const papaAfter = window.__probeCount('papa')
          for (const s of savedEntries) { s.entry.type = s.type; s.entry.amount = s.amount }
          try { inv.bump?.() } catch {}
          const cleared = window.__mods.api.clearMod('probe-bag-mod')
          return {
            registered: Boolean(reg), papaFull, appliedLethal, hpBlocked,
            aliveBlocked: Boolean(aliveBlocked), appliedSecond, goneAfter, papaAfter,
            dropBlockedEvents, cleared,
          }
        })()`)
        check('cond4: bolsa llena ⇒ daño letal deja la entidad viva a 1 HP (evento drop-blocked); al liberar hueco muere y entra 1 papa exacta',
            bagFull.registered && bagFull.papaFull === 0 && bagFull.aliveBlocked === true &&
            bagFull.hpBlocked === 1 && bagFull.dropBlockedEvents >= 1 &&
            bagFull.goneAfter === true && bagFull.papaAfter === 1 && bagFull.cleared === true,
            JSON.stringify(bagFull))

        // --- Condición 4 acumulativa (crítico): 2×40 con 1 hueco no cabe;
        // dos ítems distintos tampoco comparten el único hueco vacío.
        const bagCum = await evaluate(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const assetsMod = await import('/assets/js/graphics/game_assets.js')
          let blockedEvents = 0
          window.__mods.api.addHook('entity:drop-blocked', () => { blockedEvents++ })
          apiMod.setCurrentMod('probe-bag2-mod')
          const reg2 = window.__mods.api.registerEntity({
            id: 'probe-bolsa2', texture: 'flor', width: 0.8, height: 0.8, health: 5, speed: 1,
            drops: [{ item: 'papa', amount: 40, chance: 1 }, { item: 'papa', amount: 40, chance: 1 }],
            persistent: false,
          })
          const reg3 = window.__mods.api.registerEntity({
            id: 'probe-bolsa3', texture: 'flor', width: 0.8, height: 0.8, health: 5, speed: 1,
            drops: [{ item: 'papa', amount: 64, chance: 1 }, { item: 'huevo', amount: 1, chance: 1 }],
            persistent: false,
          })
          apiMod.setCurrentMod('core')
          const inv = __game.frame.player.inventory
          const flat = []
          const savedEntries = []
          for (const row of inv.data) for (const entry of row) {
            flat.push(entry)
            savedEntries.push({ entry, type: entry.type, amount: entry.amount })
          }
          const fillOneEmpty = () => {
            for (const entry of flat) { entry.type = assetsMod.BLOCKS.cobblestone; entry.amount = 64 }
            flat[0].type = assetsMod.BLOCKS.air; flat[0].amount = 0
          }
          const freeSecond = () => { flat[1].type = assetsMod.BLOCKS.air; flat[1].amount = 0 }
          const p = __game.snapshot().player
          // Caso exacto del crítico: papa×40 + papa×40, 1 solo hueco de 64.
          fillOneEmpty()
          const e2 = __game.shell.entities.spawn('probe-bolsa2', p.x + 2, p.y)
          __game.shell.entities.damage(e2.uid, 999, 'probe')
          const blocked2 = __game.shell.entities.get(e2.uid)
          const hp2 = blocked2?.health ?? null
          const papaBlocked = window.__probeCount('papa')
          const eventsAfterBlock = blockedEvents
          freeSecond()
          __game.shell.entities.damage(e2.uid, 999, 'probe')
          const gone2 = __game.shell.entities.get(e2.uid) === null
          const papaDelivered = window.__probeCount('papa')
          // Ítems distintos compitiendo por el mismo hueco: papa×64 + huevo×1.
          fillOneEmpty()
          const e3 = __game.shell.entities.spawn('probe-bolsa3', p.x + 2, p.y)
          __game.shell.entities.damage(e3.uid, 999, 'probe')
          const blocked3 = __game.shell.entities.get(e3.uid)
          const hp3 = blocked3?.health ?? null
          const papaBlocked3 = window.__probeCount('papa')
          const huevoBlocked3 = window.__probeCount('huevo')
          freeSecond()
          __game.shell.entities.damage(e3.uid, 999, 'probe')
          const gone3 = __game.shell.entities.get(e3.uid) === null
          const papa3 = window.__probeCount('papa')
          const huevo3 = window.__probeCount('huevo')
          for (const s of savedEntries) { s.entry.type = s.type; s.entry.amount = s.amount }
          try { inv.bump?.() } catch {}
          const cleared = window.__mods.api.clearMod('probe-bag2-mod')
          return {
            registered: Boolean(reg2) && Boolean(reg3), hp2, papaBlocked, eventsAfterBlock,
            gone2, papaDelivered, hp3, papaBlocked3, huevoBlocked3, gone3, papa3, huevo3, cleared,
          }
        })()`)
        check('cond4 acumulativa: 2×40 con 1 hueco queda a 1 HP sin entregar nada; al liberar muere con 80 exactos (tirada cacheada); papa×64+huevo×1 tampoco comparten hueco',
            bagCum.registered && bagCum.hp2 === 1 && bagCum.papaBlocked === 0 && bagCum.eventsAfterBlock >= 1 &&
            bagCum.gone2 === true && bagCum.papaDelivered === 80 &&
            bagCum.hp3 === 1 && bagCum.papaBlocked3 === 0 && bagCum.huevoBlocked3 === 0 &&
            bagCum.gone3 === true && bagCum.papa3 === 64 && bagCum.huevo3 === 1 && bagCum.cleared === true,
            JSON.stringify(bagCum))

        // --- Condición 2 (recarga real): mundo persistente + navegación
        await navigate(BASE + 'game.html')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await evaluate(bootExpr)
        await sleep(600)
        const breedReal1 = await evaluate(`(async () => {
          const wid = __game.debug().worldId
          __probeGive('papa', 4)
          const p = __game.snapshot().player
          const a = __game.shell.entities.spawn('cerdo', p.x + 1.4, p.y)
          const b = __game.shell.entities.spawn('cerdo', p.x + 2.2, p.y)
          // Pareja distinta C+D de la misma especie: NO cría antes de guardar.
          const c = __game.shell.entities.spawn('cerdo', p.x + 3.4, p.y)
          const d = __game.shell.entities.spawn('cerdo', p.x + 4.2, p.y)
          const fedA = __game.shell.entities.interact(a.uid, { player: __game.frame.player, heldId: 'papa' })
          const fedB = __game.shell.entities.interact(b.uid, { player: __game.frame.player, heldId: 'papa' })
          await new Promise(r => setTimeout(r, 700))
          const babies = __game.shell.entities.list().filter(e => e.typeId === 'cerdo' && e.data?.baby).length
          __game.shell.entities.save()
          return { wid, fedA, fedB, babies, uidA: a.uid, uidB: b.uid, uidC: c.uid, uidD: d.uid }
        })()`)
        check('cond2 recarga (pre): en mundo real la pareja cría 1 bebé y se guarda',
            Boolean(breedReal1.wid) && breedReal1.wid !== 'debug' && breedReal1.fedA && breedReal1.fedB && breedReal1.babies === 1,
            JSON.stringify(breedReal1))
        await sleep(900)
        await navigate(BASE + `game.html?world=${encodeURIComponent(breedReal1.wid)}`)
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await evaluate(bootExpr)
        await sleep(700)
        const breedReal2 = await evaluate(`(async () => {
          const host = __game.shell.entities.host
          const a = host.get(${breedReal1.uidA})
          const b = host.get(${breedReal1.uidB})
          const c = host.get(${breedReal1.uidC})
          const d = host.get(${breedReal1.uidD})
          if (!a || !b || !c || !d) return { ok: false, stage: 'padres-no-restaurados' }
          const p = __game.snapshot().player
          const babiesNow = () => __game.shell.entities.list().filter(e => e.typeId === 'cerdo' && e.data?.baby).length
          // Reloj de la sonda: tiempo real (Date.now) transcurrido entre la
          // cría y este post (~3-5 s), muy dentro de la ventana de 60 s; no
          // se esperan los 60 s. La meta de especie debe seguir bloqueando.
          c.x = p.x + 1.4; c.y = p.y
          d.x = p.x + 2.2; d.y = p.y
          __probeGive('papa', 4)
          const fedC = __game.shell.entities.interact(c.uid, { player: __game.frame.player, heldId: 'papa' })
          const fedD = __game.shell.entities.interact(d.uid, { player: __game.frame.player, heldId: 'papa' })
          await new Promise(r => setTimeout(r, 800))
          const babiesDistinct = babiesNow()
          a.x = p.x + 1.4; a.y = p.y
          b.x = p.x + 2.2; b.y = p.y
          const fedA2 = __game.shell.entities.interact(a.uid, { player: __game.frame.player, heldId: 'papa' })
          const fedB2 = __game.shell.entities.interact(b.uid, { player: __game.frame.player, heldId: 'papa' })
          await new Promise(r => setTimeout(r, 800))
          const babies = babiesNow()
          return {
            ok: true, fedC, fedD, babiesDistinct, fedA2, fedB2, babies,
            readyA: a.data?.breedReadyAt ?? null, lastA: a.data?.lastBredAt ?? null,
            speciesMark: host.speciesBredAt('cerdo'),
          }
        })()`)
        check('cond2b recarga: pareja DISTINTA tampoco cría tras recargar (meta de especie del host) ni los padres originales (<60 s de reloj real)',
            breedReal2.ok && breedReal2.babiesDistinct === 1 && breedReal2.babies === 1 &&
            breedReal2.readyA > 0 && breedReal2.lastA > 0 && breedReal2.speciesMark > 0,
            JSON.stringify(breedReal2))
        // Volver al mundo debug para el resto de secciones (suelo plano).
        await navigate(BASE + 'game.html?world=debug')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await evaluate(bootExpr)
        await sleep(600)

        // --- leche con cubo (seam interact de game.js)
        await evaluate(`__probeClear()`)
        const milk = await evaluate(`(async () => {
          __probeGive('cubo', 1)
          const leche0 = window.__probeCount('leche')
          const cubo0 = window.__probeCount('cubo')
          __game.frame.player.position.x = 30
          __game.frame.player.position.y = 8
          await new Promise(r => setTimeout(r, 600))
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
        // El reloj avanza en tiempo real: la lectura CDP separada podía caer
        // en un tick posterior (18012). Se exige el valor fijado y una ventana
        // acotada de avance, no una igualdad contra un reloj que no se detiene.
        const night = await evaluate(`(() => {
          const set = __game.shell.time.set(18000)
          return { set, value: __game.shell.time.value }
        })()`)
        check('hora nocturna fijable vía shell.time (18000)',
          night.set === 18000 && night.value >= 18000 && night.value <= 18100,
          JSON.stringify(night))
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
          const player = __game.frame.player
          const pcx = player.position.x + (player.size?.x ?? 0) / 2
          const pcy = player.position.y + (player.size?.y ?? 0) / 2
          const beforeUids = new Set(__game.shell.entities.list().map(e => e.uid))
          // Medida SINCRONA tras cada tick: distancia HORIZONTAL centro-centro
          // en el instante de aparición (contrato 9..24; el redondeo a tile
          // de tx y el semiancho de la entidad dan la tolerancia ±0.5).
          const fresh = []
          for (let i = 0; i < 6; i++) {
            __game.shell.spawner.tick()
            for (const e of __game.shell.entities.list()) {
              if (e.data?.natural && !beforeUids.has(e.uid)) {
                beforeUids.add(e.uid)
                fresh.push({
                  typeId: e.typeId,
                  dist: Math.abs((e.x + (e.w ?? 1) / 2) - pcx),
                })
              }
            }
          }
          void pcy
          // V.6: sólo cuentan los acechadores APARECIDOS en este tick de día.
          // Los que quedaron vivos de la noche anterior no son responsabilidad
          // del spawner diurno y hacían fallar la sonda por tiempo de reloj.
          const stalkers = fresh.filter(f => f.typeId === 'acechador').length
          const nightLeft = __game.shell.entities.list().filter(e => e.typeId === 'acechador').length
          return { stalkers, nightLeft, fresh, freshCount: fresh.length, stats: __game.shell.spawner.stats() }
        })()`)
        check('spawner de día: naturales nuevos a 9-24 horizontal centro-centro (±0.5 por redondeo) y ningún acechador NUEVO',
            spawnerDay.stalkers === 0 && spawnerDay.freshCount >= 1 &&
            spawnerDay.fresh.every(n => n.dist >= 8.5 && n.dist <= 24.5),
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
          const apiMod = await import('/assets/js/mods/api.js')
          // kind/light se registraron en la primera página; tras las
          // navegaciones de recarga se re-registran aquí para que el
          // rollback de esta página sea el que se asevera.
          apiMod.setCurrentMod('probe-kind-mod')
          api.registerParticleKind('probe-kind-x', { life: 1.5, color: '#fff' })
          api.registerLightBlock('probe-light-x', 6)
          apiMod.setCurrentMod('core')
          const presentBefore = Boolean(api.getRegistries().particleKinds?.['probe-kind-x']) &&
            Boolean(api.getRegistries().lightBlocks?.['probe-light-x'])
          const cleared = api.clearMod('test-mod')
          const clearedKinds = api.clearMod('probe-kind-mod')
          await new Promise(r => setTimeout(r, 500))
          const r = api.getRegistries()
          return {
            cleared, clearedKinds, presentBefore,
            behaviorGone: !r.behaviors?.['patata-marco'],
            entityGone: !r.entities?.['patata-corredora'],
            instances: __game.shell.entities.list().filter(e => e.typeId === 'patata-corredora').length,
            kindGone: !r.particleKinds?.['probe-kind-x'],
            lightGone: !r.lightBlocks?.['probe-light-x'],
          }
        })()`)
        check('rollback: clearMod(test-mod) retira comportamiento/entidad/instancias y clearMod(probe-kind-mod) retira kind+light',
            rolled.cleared === true && rolled.behaviorGone && rolled.entityGone && rolled.instances === 0 &&
            rolled.presentBefore === true && rolled.clearedKinds === true && rolled.kindGone && rolled.lightGone,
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
