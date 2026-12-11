"use strict"
// Sonda cons2/A: entidades + efectos reales desde el test-mod cargado.
// Uso: node tests/browser/consolidation/entities-probe.mjs [base]  (base por
// defecto http://127.0.0.1:8921/). Perfil fresco: el test-mod entra por el
// catálogo habilitado. Si game-shell aún no cablea installEntities/
// installEffects (integración del orquestador), la sonda los instala vía
// import dinámico — install es idempotente, así que tras el cableado
// oficial la sonda reutiliza la fachada publicada.
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents } from '../../lib/cdp.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8921/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 400) : ''}`)
    ok ? pass++ : fail++
}

const profile = mkdtempSync(path.join(os.tmpdir(), 'mcp-entprobe-'))
const bootExpr = id => evaluate(`(async () => {
  if (!__game.shell.entities) {
    const m = await import('/assets/js/shell/entities.js')
    m.installEntities({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId })
  }
  if (!__game.shell.effects) {
    const m = await import('/assets/js/game/effects.js')
    m.installEffects()
  }
  return { worldId: __game.debug().worldId, id: ${JSON.stringify(id)} }
})()`)

async function main() {
    clearEvents()
    await launch({ url: 'about:blank', width: 1280, height: 720, profile })
    try {
        await navigate(BASE + 'game.html')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await bootExpr(null)
        await sleep(600)

        const regs = await evaluate(`(() => {
          const r = __mods.api.getRegistries()
          return {
            entity: r.entities?.['patata-corredora'] ? { id: r.entities['patata-corredora'].id, health: r.entities['patata-corredora'].health, texture: r.entities['patata-corredora'].texture } : null,
            effect: r.effects?.['viento'] ? { id: r.effects['viento'].id, speed: r.effects['viento'].modifiers?.speed } : null,
            shellEntities: Boolean(__game.shell.entities),
            shellEffects: Boolean(__game.shell.effects),
            worldEntitiesHasPlayer: __game.frame.world.entities.includes(__game.frame.player),
          }
        })()`)
        check('test-mod cargado registra entidad patata-corredora y efecto viento',
            regs.entity?.health === 6 && regs.entity?.texture === 'flor' && regs.effect?.speed === 1.5,
            JSON.stringify(regs))

        const worldId = await evaluate(`__game.debug().worldId`)
        check('mundo real con id (no debug)', Boolean(worldId) && worldId !== 'debug', String(worldId))

        // /summon real + camina
        const before = await evaluate(`({ x: __game.frame.player.position.x, y: __game.frame.player.position.y })`)
        const summonOut = await evaluate(`window.__commands.execute('/summon patata-corredora')`)
        const m = /patata-corredora#(\d+)/.exec(String(summonOut))
        check('/summon patata-corredora imprime id#uid', Boolean(m), String(summonOut))
        const uid = m ? Number(m[1]) : null

        const spawned = await evaluate(`(() => {
          const e = __game.shell.entities.get(${uid})
          return e ? { uid: e.uid, typeId: e.typeId, x: e.x, y: e.y, health: e.health, inWorld: __game.frame.world.entities.includes(e) } : null
        })()`)
        check('instancia viva en world.entities (dibujable por camera)', spawned?.inWorld === true && spawned?.typeId === 'patata-corredora' && spawned?.health === 6, JSON.stringify(spawned))
        check('/summon cae al suelo del jugador (y≈player.y)', Math.abs((spawned?.y ?? 999) - before.y) <= 2, `spawn=${JSON.stringify(spawned)} player=${JSON.stringify(before)}`)

        await sleep(2600)
        const walked = await evaluate(`(() => {
          const e = __game.shell.entities.get(${uid})
          return e ? { x: e.x, vx: e.vx, dir: e.data?.dir ?? null, onGround: e.on_ground } : null
        })()`)
        check('la entidad camina (x cambia, vx≠0, dir persistido en data)', walked && Math.abs(walked.vx) > 0 && walked.dir !== null && Math.abs(walked.x - (spawned?.x ?? walked.x)) > 0.3, JSON.stringify(walked))

        // Daño + despawn
        const dmg = await evaluate(`(() => {
          const applied = __game.shell.entities.damage(${uid}, 2, 'probe')
          const e = __game.shell.entities.get(${uid})
          return { applied, health: e?.health ?? null, hits: e?.data?.hits ?? null }
        })()`)
        check('damage() aplica y onDamage cuenta hits en data (6→4)', dmg.applied === 2 && dmg.health === 4 && dmg.hits === 1, JSON.stringify(dmg))

        // Efecto sobre la entidad (antes de despawnear la primera)
        const effEnt = await evaluate(`(async () => {
          const out = await window.__commands.execute('/effect viento #${uid} 60 1')
          const fx = __game.shell.effects
          return { out, list: fx.list('${uid}'), mult: fx.speedOf('${uid}') }
        })()`)
        check('/effect viento #uid aplica a la entidad (×1.5)', /viento/.test(String(effEnt.out)) && effEnt.list?.length === 1 && Math.abs(effEnt.mult - 1.5) < 1e-9, JSON.stringify(effEnt))

        // Segunda instancia para persistencia (la primera se despawnea)
        const despawned = await evaluate(`__game.shell.entities.despawn(${uid}, 'probe')`)
        const gone = await evaluate(`__game.shell.entities.get(${uid}) === null`)
        check('despawn() retira la instancia', despawned === true && gone === true, `despawn=${despawned} gone=${gone}`)

        const summon2 = await evaluate(`window.__commands.execute('/summon patata-corredora')`)
        const m2 = /patata-corredora#(\d+)/.exec(String(summon2))
        const uid2 = m2 ? Number(m2[1]) : null
        check('segundo /summon para persistencia', Boolean(uid2), String(summon2))
        await evaluate(`(async () => {
          const e = __game.shell.entities.get(${uid2})
          if (e) { e.data.marker = 'persist-42'; e.data.dir = -1; e.health = 5 }
          __game.shell.entities.save()
          return true
        })()`)
        await sleep(900)

        // Recarga en el mismo mundo real: la instancia debe restaurarse
        await navigate(BASE + `game.html?world=${encodeURIComponent(worldId)}`)
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await bootExpr(worldId)
        await sleep(600)
        const restored = await evaluate(`(() => {
          const e = __game.shell.entities.get(${uid2})
          return e ? { uid: e.uid, typeId: e.typeId, health: e.health, marker: e.data?.marker ?? null, inWorld: __game.frame.world.entities.includes(e) } : null
        })()`)
        check('persistencia tras recargar: misma instancia, health y data.marker', restored?.uid === uid2 && restored?.health === 5 && restored?.marker === 'persist-42' && restored?.inWorld === true, JSON.stringify(restored))

        // /effect sobre el jugador + expiración real
        const effPlayer = await evaluate(`(async () => {
          const out = await window.__commands.execute('/effect viento jugador 2 1')
          const fx = __game.shell.effects
          return { out, speed: fx.speedOf('player'), list: fx.list('player') }
        })()`)
        check('/effect viento jugador aplica ×1.5 al jugador', effPlayer.list?.length === 1 && Math.abs(effPlayer.speed - 1.5) < 1e-9, JSON.stringify(effPlayer))
        // El dt del juego puede avanzar más lento que el reloj real en
        // headless (dt clamp 0.05): se espera a la expiración con polling.
        let expired = null
        for (let i = 0; i < 24; i++) {
            await sleep(500)
            expired = await evaluate(`(() => { const l = __game.shell.effects.list('player'); return { speed: __game.shell.effects.speedOf('player'), n: l.length, remaining: l[0]?.remaining ?? null } })()`)
            if (expired.n === 0)
                break
        }
        check('el efecto expira solo (tick por frame) y speedOf vuelve a 1', expired.speed === 1 && expired.n === 0, JSON.stringify(expired))

        // Errores claros
        const unknown = await evaluate(`window.__commands.execute('/summon no-existe')`)
        check('/summon desconocido: error claro, sin fingir', /Entidad desconocida/.test(String(unknown)), String(unknown))
        const noTarget = await evaluate(`window.__commands.execute('/effect viento #99999 5 1')`)
        check('/effect #uid inexistente: error claro', /no encontrada/i.test(String(noTarget)), String(noTarget))

        // Autocompletado por metadatos
        const comp = await evaluate(`({
          summon: window.__commands.complete('/summon pat'),
          effect: window.__commands.complete('/effect vi'),
          sel: window.__commands.complete('/effect viento #'),
          saludaHelp: true,
        })`)
        check('autocompletado: /summon→entidades, /effect→efectos y selectores #uid',
            comp.summon.some(v => v.includes('patata-corredora')) &&
            comp.effect.some(v => v.includes('viento')) &&
            comp.sel.some(v => v.includes('#')),
            JSON.stringify(comp))
        const help = await evaluate(`window.__commands.execute('/help')`)
        check('/help muestra usage+description de comandos de mod (/saluda)', /\/saluda/.test(String(help)) && /Saluda desde el mod/.test(String(help)), String(help).slice(0, 300))

        // --- Dirigidas cons2-A fix (crítico modo B) -------------------------
        // Tunneling: vx capada a 150 (speed 50), muro en x=10, update(0.1) y
        // update(0.05): el sub-step por distancia debe impedir cruzar.
        // w/h hostil: spawn/setter/restore con 2000 deben acotar a ≤8 y un
        // update no debe dispararse (antes: cuadrático, ~283 ms).
        const tunnel = await evaluate(`(async () => {
          const { EntityHost } = await import('/assets/js/game/entities.js')
          const wallX = 10
          const stubMap = { getXY: (x, y) => x >= wallX ? { id: 'cobblestone' } : { id: 'air' } }
          const types = { 'probe-veloz': {
            id: 'probe-veloz', texture: 'flor', width: 1, height: 1, health: 10,
            gravity: 0, speed: 50, collide: true, persistent: false,
            onUpdate(ctx) { ctx.entity.vx = 150 },
          } }
          const host = new EntityHost({ map: stubMap, getTypes: () => types })
          const e1 = host.spawn('probe-veloz', 8.9, 0.5)
          host.update(0.1)
          const x01 = e1.x
          host.despawn(e1.uid)
          const e2 = host.spawn('probe-veloz', 8.9, 0.5)
          host.update(0.05)
          const x005 = e2.x
          const big = host.spawn('probe-veloz', 0, 0.5, { w: 2000, h: 2000 })
          const bigSize = { w: big.w, h: big.h }
          big.w = 2000; big.h = 2000
          const setterSize = { w: big.w, h: big.h }
          const t0 = performance.now()
          host.update(1 / 60)
          const bigUpdateMs = performance.now() - t0
          host.restore([{ typeId: 'probe-veloz', x: 0, y: 0.5, w: 2000, h: 2000 }])
          const restoredBig = host.list().at(-1)
          return {
            x01, x005, wallX, bigSize, setterSize, bigUpdateMs,
            restoredSize: { w: restoredBig?.w ?? null, h: restoredBig?.h ?? null },
          }
        })()`)
        check('tunneling contenido: vx=150 no cruza el muro a dt=0.1 ni dt=0.05',
            tunnel.x01 <= tunnel.wallX && tunnel.x005 <= tunnel.wallX, JSON.stringify(tunnel))
        check('w/h hostil (2000) clampado a ≤8 en spawn, setter y restore; update <16 ms',
            tunnel.bigSize.w <= 8 && tunnel.bigSize.h <= 8 &&
            tunnel.setterSize.w <= 8 && tunnel.setterSize.h <= 8 &&
            tunnel.restoredSize.w <= 8 && tunnel.restoredSize.h <= 8 &&
            tunnel.bigUpdateMs < 16, JSON.stringify(tunnel))

        // Multiplicador compuesto hostil: speed 10^10 debe clampar a ≤100 y
        // gravity 0.01^10 a ≥0.01.
        const hostile = await evaluate(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const api = window.__mods.api
          apiMod.setCurrentMod('probe-hostil')
          const reg = api.registerEffect({ id: 'hostil-x', duration: 60, maxLevel: 10, modifiers: { speed: 10, gravity: 0.01 } })
          apiMod.setCurrentMod('core')
          const fx = __game.shell.effects
          fx.clear('player')
          fx.apply('hostil-x', 'player', { level: 10, duration: 60 })
          const out = { reg: Boolean(reg), speed: fx.speedOf('player'), gravity: fx.gravityOf('player') }
          fx.clear('player')
          const cleared = api.clearMod('probe-hostil')
          return { ...out, cleared, speedAfterClear: fx.speedOf('player') }
        })()`)
        check('multiplicador compuesto clampado [0.01,100]: speed≤100, gravity≥0.01',
            hostile.reg && hostile.speed <= 100.0001 && hostile.speed >= 99.999 &&
            hostile.gravity >= 0.01 && hostile.gravity <= 0.010001 &&
            hostile.cleared && hostile.speedAfterClear === 1, JSON.stringify(hostile))

        // Alias fantasma: al desactivar el mod, sus aliases salen del mapa y
        // de /help junto con el comando.
        const aliasTest = await evaluate(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const api = window.__mods.api
          apiMod.setCurrentMod('probe-alias-mod')
          const ok = api.registerCommand('hola-alias', {
            run: () => 'hola', aliases: ['saluda-alias'],
            usage: '/hola-alias', description: 'Alias de sonda',
          })
          apiMod.setCurrentMod('core')
          await new Promise(r => setTimeout(r, 300))
          const cmds = window.__game.shell.commands
          const before = {
            reg: Boolean(cmds.registry.get('hola-alias')),
            alias: cmds.aliases.get('saluda-alias') ?? null,
          }
          const cleared = api.clearMod('probe-alias-mod')
          await new Promise(r => setTimeout(r, 300))
          const after = {
            reg: Boolean(cmds.registry.get('hola-alias')),
            alias: cmds.aliases.get('saluda-alias') ?? null,
          }
          const help = await window.__commands.execute('/help')
          return { ok, before, after, cleared, helpHasAlias: String(help).includes('/saluda-alias') }
        })()`)
        check('alias de mod desactivado desaparece de aliases, registry y /help',
            aliasTest.ok && aliasTest.before.reg && aliasTest.before.alias === 'hola-alias' &&
            aliasTest.cleared && !aliasTest.after.reg && aliasTest.after.alias === null && !aliasTest.helpHasAlias,
            JSON.stringify(aliasTest))

        // Rollback al desactivar el mod
        await evaluate(`(async () => {
          const p = window.__commands.execute('/mod disable test-mod')
          await window.__commands.execute('/confirm')
          await new Promise(r => setTimeout(r, 600))
          return p
        })()`)
        await sleep(500)
        const rolled = await evaluate(`(() => {
          const r = __mods.api.getRegistries()
          return {
            entityGone: !r.entities?.['patata-corredora'],
            effectGone: !r.effects?.['viento'],
            instances: __game.shell.entities.list().filter(e => e.typeId === 'patata-corredora').length,
          }
        })()`)
        check('rollback: al desactivar test-mod desaparecen tipo y sus instancias vivas',
            rolled.entityGone && rolled.effectGone && rolled.instances === 0, JSON.stringify(rolled))
        const effAfter = await evaluate(`window.__commands.execute('/effect viento jugador 5 1')`)
        check('rollback: /effect ya no puede aplicar el efecto del mod off', /Efecto desconocido/.test(String(effAfter)), String(effAfter))

        // Presupuesto del bloque de comandos intacto (lógica pura)
        const budget = await evaluate(`(async () => {
          const mod = await import('/assets/js/game/commandblock.js')
          const states = new Map()
          let calls = 0
          const services = {
            runCommand: async () => { calls++; return 'ok' },
            getBlockId: () => 'bloque-comandos',
            getStateAt: (x, y) => states.get(x + ',' + y) ?? null,
          }
          for (let i = 0; i < 12; i++) {
            const s = mod.createCommandBlockState({ x: i, y: 0 })
            s.text = '/say n' + i
            s.mode = i === 0 ? 'impulse' : 'chain'
            states.set(i + ',0', s)
          }
          const res = await mod.executeBlock(states.get('0,0'), { x: 0, y: 0 }, services, mod.createBudget())
          return { executed: res.executed, calls, max: mod.MAX_COMMANDS_PER_TICK }
        })()`)
        check('presupuesto de bloque de comandos sin cambios (cadena 12 → 8)', budget.executed === 8 && budget.calls === 8 && budget.max === 8, JSON.stringify(budget))

        const ev = getEvents()
        check('sin excepciones JS durante la sonda', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
    console.log(`RESULTADO entities-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
