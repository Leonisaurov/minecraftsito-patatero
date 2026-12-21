"use strict"
// Sonda Etapa V-A: habitantes, IA, navegación y persistencia (§§1-4).
// Uso: node tests/browser/consolidation/etapa5-npcs-probe.mjs [base]
// Si game-shell aún no cablea npcs (lo hace el orquestador al integrar),
// la sonda instala entidades/npcs por import dinámico (idempotente).
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents, tempProfile } from '../../lib/cdp.mjs'
import { rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8921/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`)
    ok ? pass++ : fail++
}

const profile = tempProfile('npcprobe-profile-')

const bootExpr = id => evaluate(`(async () => {
  if (!__game.shell.entities) {
    const m = await import('/assets/js/shell/entities.js')
    m.installEntities({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId })
  }
  if (!__game.shell.npcs) {
    const m = await import('/assets/js/shell/npcs.js')
    m.installNpcs({ map: __game.frame.map, world: __game.frame.world, camera: __game.frame.camera, worldId: __game.debug().worldId, entities: __game.shell.entities, player: __game.frame.player })
  }
  return { worldId: __game.debug().worldId, id: ${JSON.stringify(id)} }
})()`)

async function poll(expr, until, timeoutMs = 30000, stepMs = 500) {
    const t0 = Date.now()
    let value = null
    while (Date.now() - t0 < timeoutMs) {
        value = await evaluate(expr)
        if (until(value))
            return value
        await sleep(stepMs)
    }
    return value
}

async function main() {
    clearEvents()
    await launch({ url: 'about:blank', width: 1280, height: 720, profile })
    try {
        await navigate(BASE + 'game.html')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await bootExpr(null)
        await sleep(600)
        const worldId = await evaluate(`__game.debug().worldId`)
        check('mundo real con id (no debug)', Boolean(worldId) && worldId !== 'debug', String(worldId))

        // --- Registros core -------------------------------------------------
        const regs = await evaluate(`(() => {
          const r = __mods.api.getRegistries()
          return {
            entity: r.entities?.['patatero'] ? { id: r.entities['patatero'].id, w: r.entities['patatero'].width, h: r.entities['patatero'].height, behavior: r.entities['patatero'].behavior } : null,
            behavior: typeof (r.behaviors?.['habitante']?.fn ?? r.behaviors?.['habitante']),
            inhabitantType: r.inhabitantTypes?.['patatero']?.entityType ?? null,
            activities: ['esperar','vagar','ira','dormir','comer','socializar'].map(id => typeof r.activities?.[id]),
            npcs: Boolean(__game.shell.npcs),
            entitiesApi: ['suspend','activate','orphanize','rehydrate','inactive'].map(k => typeof __game.shell.entities[k]),
          }
        })()`)
        check('registros: entidad patatero 0.8x1.7 behavior habitante + tipo + actividades core',
            regs.entity?.w === 0.8 && regs.entity?.h === 1.7 && regs.behavior === 'function' &&
            regs.inhabitantType === 'patatero' && regs.activities.every(t => t === 'object') && regs.npcs,
            JSON.stringify(regs))
        check('facade entities expone suspend/activate/orphanize/rehydrate/inactive',
            regs.entitiesApi.every(t => t === 'function'), JSON.stringify(regs.entitiesApi))

        // Nav puro sobre mapa stub: paso, subida, caída, escalera, puerta.
        const navPure = await evaluate(`(async () => {
          const nav = await import('/assets/js/game/nav.js')
          const solids = new Set()
          const put = (x, y) => solids.add(x + ',' + y)
          for (let x = 0; x < 30; x++) put(x, 0)
          put(10, 1) // peldaño: pies en 2 sobre x=10
          put(18, 1); put(18, 2) // bloque de 2: salto imposible desde el suelo
          const map = { getXY: (x, y) => solids.has(x + ',' + y) ? { id: 'cobblestone' } : { id: 'air' } }
          const flat = nav.findPath(map, { x: 1, y: 1 }, { x: 9, y: 1 })
          const step = nav.findPath(map, { x: 9, y: 1 }, { x: 12, y: 1 })
          const over2 = nav.findPath(map, { x: 16, y: 1 }, { x: 20, y: 1 })
          const dropMapSolids = new Set(solids)
          for (let y = 1; y <= 3; y++) dropMapSolids.add('22,' + y)
          for (let x = 23; x < 30; x++) dropMapSolids.add(x + ',0')
          const dropMap = { getXY: (x, y) => dropMapSolids.has(x + ',' + y) ? { id: 'cobblestone' } : { id: 'air' } }
          const drop = nav.findPath(dropMap, { x: 22, y: 4 }, { x: 26, y: 1 })
          // Escalera vertical en x=25 (shaft desde y=1 a y=5 sobre suelo en 0)
          const lad = { getXY: (x, y) => (x === 25 && y >= 1 && y <= 4) ? { id: 'ladder' } : (y === 0 && x < 24 ? { id: 'tierra' } : { id: 'air' }) }
          // meseta en y=5 (sólido en 4) para x>=24
          const lad2 = { getXY: (x, y) => {
            if (x === 25 && y >= 1 && y <= 4) return { id: 'ladder' }
            if (y === 0 && x < 25) return { id: 'tierra' }
            if (x >= 24 && y === 4 && x !== 25) return { id: 'cobblestone' }
            return { id: 'air' }
          } }
          const climb = nav.findPath(lad2, { x: 23, y: 1 }, { x: 27, y: 5 })
          const doorMap = open => ({ getXY: (x, y) => {
            if (y === 0) return { id: 'tierra' }
            if (x === 5 && y === 1) return { id: open ? 'puerta-abierta' : 'puerta' }
            if (x === 5 && y === 3) return { id: 'cobblestone' }
            return { id: 'air' }
          } })
          const doorOpen = nav.findPath(doorMap(true), { x: 3, y: 1 }, { x: 7, y: 1 })
          const doorClosed = nav.findPath(doorMap(false), { x: 3, y: 1 }, { x: 7, y: 1 })
          return {
            flat: flat?.length ?? null, stepHasTop: step?.some(c => c.x === 10 && c.y === 2) ?? false,
            over2: over2 === null ? 'null' : 'path', drop: drop?.length ?? null, climb: climb?.length ?? null,
            doorOpen: doorOpen?.length ?? null, doorClosed: doorClosed === null ? 'null' : 'path',
            stand: nav.standable(map, 10, 2), ground: nav.groundBelow(map, 9, 3),
          }
        })()`)
        check('nav A*: plano y subida de 1 al peldaño (pies y=2)',
            (navPure.flat ?? 99) > 0 && navPure.stepHasTop === true, JSON.stringify(navPure))
        check('nav A*: bloque de 2 sin ruta; caída de 3 con ruta; escalera vertical con ruta',
            navPure.over2 === 'null' && (navPure.drop ?? -1) > 0 && (navPure.climb ?? -1) > 0, JSON.stringify(navPure))
        check('nav A*: puerta abierta pasa, puerta cerrada bloquea',
            (navPure.doorOpen ?? -1) > 0 && navPure.doorClosed === 'null', JSON.stringify(navPure))

        // --- Spawn + suspend/activate --------------------------------------
        const spawnInfo = await evaluate(`(() => {
          const p = __game.frame.player
          const inst = __game.shell.npcs.spawnInhabitant({
            profession: 'vecino', x: p.position.x + 2, y: p.position.y,
            home: { x: Math.floor(p.position.x) + 2, y: Math.floor(p.position.y) },
            inventory: [{ id: 'empanadillas', amount: 3 }, { id: 'papa', amount: 70 }],
          })
          return inst ? {
            uid: inst.uid, typeId: inst.typeId, w: inst.w, h: inst.h,
            name: inst.data?.npc?.name, species: inst.data?.npc?.species, profession: inst.data?.npc?.profession,
            invEmp: inst.data.npc.inventory.reduce((n, s) => n + (s.id === 'empanadillas' ? s.amount : 0), 0),
            invPapa: inst.data.npc.inventory.reduce((n, s) => n + (s.id === 'papa' ? s.amount : 0), 0),
            inWorld: __game.frame.world.entities.includes(inst),
          } : null
        })()`)
        check('spawnInhabitant: patatero vivo en world.entities, nombre, inventario por pilas (papa 70 en 64+6)',
            spawnInfo?.typeId === 'patatero' && spawnInfo?.inWorld === true && spawnInfo?.invEmp === 3 &&
            spawnInfo?.invPapa === 70 && typeof spawnInfo?.name === 'string' && spawnInfo.name.length > 0,
            JSON.stringify(spawnInfo))
        const uid = spawnInfo?.uid

        const susp = await evaluate(`(() => {
          const rec = __game.shell.entities.suspend(${uid})
          return {
            recUid: rec?.uid ?? null, recInv: rec?.data?.npc?.inventory?.length ?? null,
            getNow: __game.shell.entities.get(${uid}),
            inactiveHas: __game.shell.entities.inactive().suspended.some(r => r.uid === ${uid}),
          }
        })()`)
        check('suspend(): sale de activas sin onDeath y queda en inactive.suspended con inventario',
            susp.recUid === uid && susp.getNow === null && susp.inactiveHas === true && susp.recInv === 2,
            JSON.stringify(susp))
        const act = await evaluate(`(() => {
          const inst = __game.shell.entities.activate(${uid})
          return {
            uid: inst?.uid ?? null, name: inst?.data?.npc?.name ?? null,
            inv: inst?.data?.npc?.inventory?.reduce((n, s) => n + s.amount, 0) ?? null,
            stillInactive: (__game.shell.entities.inactive().suspended.some(r => r.uid === ${uid}) || __game.shell.entities.inactive().orphans.some(r => r.uid === ${uid})),
          }
        })()`)
        check('activate(): mismo uid y data, sin duplicado en inactivas',
            act.uid === uid && act.name === spawnInfo?.name && act.inv === 73 && act.stillInactive === false,
            JSON.stringify(act))

        // framesFor por profesión (draw tolera textura ausente)
        const frames = await evaluate(`(() => {
          const r = __mods.api.getRegistries()
          const def = r.entities['patatero']
          const fake = { data: { npc: { profession: 'minero' } } }
          return { custom: typeof def.framesFor, idle: def.framesFor?.(fake)?.idle ?? null }
        })()`)
        check('def.framesFor(inst) devuelve frames de la profesión (minero)',
            frames.custom === 'function' && frames.idle?.[0] === 'patatero-minero-0', JSON.stringify(frames))

        // --- Huérfana: mod off -> orphanize -> save -> restoreInactive -> rehydrate
        const orphanFlow = await evaluate(`(async () => {
          const apiMod = await import('/assets/js/mods/api.js')
          const api = window.__mods.api
          const typesMod = await import('/assets/js/game/entities.js')
          apiMod.setCurrentMod('probe-orphan-mod')
          api.registerEntity({ id: 'probe-huerfana', texture: 'flor', width: 0.8, height: 1.2, health: 9, speed: 1, persistent: true })
          apiMod.setCurrentMod('core')
          const p = __game.frame.player
          const inst = __game.shell.entities.spawn('probe-huerfana', p.position.x + 3, p.position.y, { data: { marker: 'orphan-77', inv: [{ id: 'papa', amount: 5 }] } })
          const orphanUid = inst.uid
          __game.shell.entities.save()
          const st = await import('/assets/js/shell/storage.js')
          const savedBefore = st.readVersioned('mcp.world.entities.' + __game.debug().worldId)
          const savedUidActive = savedBefore.value?.entities?.some(r => r.uid === orphanUid) ?? false
          api.clearMod('probe-orphan-mod')
          await new Promise(r => setTimeout(r, 400))
          const afterOff = {
            getNow: __game.shell.entities.get(orphanUid),
            inOrphans: __game.shell.entities.inactive().orphans.some(r => r.uid === orphanUid),
            inActives: __game.shell.entities.list().some(r => r.uid === orphanUid),
          }
          __game.shell.entities.save()
          const savedAfter = st.readVersioned('mcp.world.entities.' + __game.debug().worldId)
          const savedOrphan = savedAfter.value?.inactive?.orphans?.find(r => r.uid === orphanUid) ?? null
          const savedActiveStill = savedAfter.value?.entities?.some(r => r.uid === orphanUid) ?? false
          // Host nuevo SIN el tipo: restoreInactive deja la huérfana a la espera.
          const host2 = new typesMod.EntityHost({ map: __game.frame.map })
          const restored = host2.restoreInactive(savedAfter.value?.inactive ?? {})
          const host2Orphans = host2.inactiveLists().orphans.length
          // Re-registrar el tipo en el host nuevo y rehidratar.
          const types2 = { 'probe-huerfana': { id: 'probe-huerfana', width: 0.8, height: 1.2, health: 9, speed: 1, persistent: true } }
          host2.getTypes = () => types2
          const rehydrated = host2.rehydrateOrphans()
          const back = host2.get(orphanUid)
          // Y en el host vivo: re-registrar dispara rehydrate por evento de registro.
          apiMod.setCurrentMod('probe-orphan-mod')
          api.registerEntity({ id: 'probe-huerfana', texture: 'flor', width: 0.8, height: 1.2, health: 9, speed: 1, persistent: true })
          apiMod.setCurrentMod('core')
          await new Promise(r => setTimeout(r, 700))
          const liveBack = __game.shell.entities.get(orphanUid)
          const dupCount = __game.shell.entities.list().filter(r => r.uid === orphanUid).length
          __game.shell.entities.despawn(orphanUid, 'probe-clean')
          api.clearMod('probe-orphan-mod')
          return {
            orphanUid, savedUidActive, afterOff, savedAfterHasInactive: Boolean(savedAfter.value?.inactive),
            savedOrphanMarker: savedOrphan?.data?.marker ?? null, savedActiveStill,
            restored, host2Orphans, rehydrated, backMarker: back?.data?.marker ?? null,
            backInv: back?.data?.inv?.[0]?.amount ?? null,
            liveBack: liveBack ? { marker: liveBack.data?.marker } : null, dupCount,
          }
        })()`)
        check('mod-disabled: la instancia NO se despawnea, queda huérfana (get null, en orphans)',
            orphanFlow.afterOff?.getNow === null && orphanFlow.afterOff?.inOrphans === true && orphanFlow.afterOff?.inActives === false,
            JSON.stringify(orphanFlow))
        check('persistencia: guardada como huérfana en inactive (no en entities), con su data',
            orphanFlow.savedAfterHasInactive === true && orphanFlow.savedOrphanMarker === 'orphan-77' && orphanFlow.savedActiveStill === false,
            JSON.stringify(orphanFlow))
        check('restoreInactive sin tipo la deja huérfana; con tipo rehydrateOrphans la reactiva (uid+data, sin dup)',
            orphanFlow.host2Orphans >= 1 && orphanFlow.rehydrated === 1 && orphanFlow.backMarker === 'orphan-77' &&
            orphanFlow.backInv === 5 && orphanFlow.liveBack?.marker === 'orphan-77' && orphanFlow.dupCount === 1,
            JSON.stringify(orphanFlow))

        // Interact por diálogo (punto de extensión de C)
        const dlg = await evaluate(`(() => {
          window.__dlgUid = null
          __game.shell.npcs.onDialogRequest = (inst, ctx) => { window.__dlgUid = inst.uid; return true }
          const used = __game.shell.entities.interact(${uid}, { via: 'dialogue' })
          __game.shell.npcs.onDialogRequest = null
          return { used, dlgUid: window.__dlgUid }
        })()`)
        check('interact dialogue: onDialogRequest recibe la instancia y consume',
            dlg.used === true && dlg.dlgUid === uid, JSON.stringify(dlg))

        // --- Navegación física sobre la demo --------------------------------
        const demo = await evaluate(`(async () => {
          const m = await import('/assets/js/shell/npcs.js')
          const built = m.installDemoNavegacion({ map: __game.frame.map, player: __game.frame.player, npcs: __game.shell.npcs })
          const p = __game.frame.player
          // Día seguro para que la rutina no duerma durante el trayecto.
          try { __game.shell.time?.setWorldTime?.(6000) } catch {}
          try { await window.__commands.execute('/time set 6000') } catch {}
          return { built, player: { x: p.position.x, y: p.position.y } }
        })()`)
        check('installDemoNavegacion: construye y devuelve uids con casa/puesto',
            Array.isArray(demo.built?.uids) && demo.built.uids.length === 1 && Boolean(demo.built?.home) && Boolean(demo.built?.workplace),
            JSON.stringify(demo))
        const demoUid = demo.built.uids[0]
        const oy = demo.built.origin.y
        await evaluate(`__game.shell.npcs.goto(${demoUid}, ${demo.built.workplace.x}, ${demo.built.workplace.y})`)
        let maxY = -Infinity
        let crossedDoor = false
        let navState = null
        const t0 = Date.now()
        while (Date.now() - t0 < 150000) {
            navState = await evaluate(`(() => {
              const e = __game.shell.entities.get(${demoUid})
              return e ? { x: e.x, y: e.y, act: __game.shell.npcs.activityOf(${demoUid}), st: e.behaviorState?.navStatus ?? null } : null
            })()`)
            if (navState) {
                maxY = Math.max(maxY, navState.y)
                if (navState.x > demo.built.origin.x + 35)
                    crossedDoor = true
                if (Math.abs(navState.x + 0.4 - demo.built.workplace.x) < 1.6 && Math.abs(navState.y - demo.built.workplace.y) < 1.2)
                    break
            }
            await sleep(700)
        }
        const arrivedNav = navState && Math.abs(navState.x + 0.4 - demo.built.workplace.x) < 1.6
        check('navegación física: llega al puesto cruzando escalón/escaleras, pozo y vano',
            arrivedNav === true && maxY > oy + 1 && crossedDoor === true,
            `nav=${JSON.stringify(navState)} maxY=${maxY} oy=${oy}`)

        // Ruta bloqueada: muro de 3 en zona plana, nunca lo cruza y no se atasca en irA para siempre.
        const blockedSetup = await evaluate(`(() => {
          const p = __game.frame.player
          const inst = __game.shell.npcs.spawnInhabitant({ x: ${demo.built.home.x} + 0.1, y: ${oy}, home: { x: ${demo.built.home.x}, y: ${oy} } })
          return inst.uid
        })()`)
        await evaluate(`(async () => {
          const { Cord } = await import('/assets/js/ui/measures/cord.js')
          const assets = await import('/assets/js/graphics/game_assets.js')
          const map = __game.frame.map
          const wx = ${demo.built.home.x} + 3
          for (let y = ${oy}; y <= ${oy} + 2; y++)
            map.set_map(new Cord(wx, y), assets.BLOCKS.cobblestone, 'mod')
          __game.shell.npcs.goto(${blockedSetup}, wx + 3, ${oy})
          return wx
        })()`)
        await sleep(9000)
        const blockedState = await evaluate(`(() => {
          const e = __game.shell.entities.get(${blockedSetup})
          return e ? { x: e.x, y: e.y, act: __game.shell.npcs.activityOf(${blockedSetup}), st: e.behaviorState?.navStatus ?? null, direct: e.behaviorState?.direct ?? null } : null
        })()`)
        check('ruta bloqueada: no atraviesa el muro y la actividad no queda en irA eterno',
            blockedState && blockedState.x < demo.built.home.x + 3 &&
            (blockedState.act !== 'ira' || blockedState.st === 'blocked' || blockedState.st === 'failed' || blockedState.direct === null),
            JSON.stringify(blockedState))

        // --- Rutina noche -> casa/dormir ------------------------------------
        // V.6: con un habitante NUEVO. El de la prueba del muro quedó atrapado
        // contra él y con la seguridad baja (huida); su actividad 'moving' no
        // dice nada de la rutina nocturna y hacía fallar la sonda en CI lento.
        const nightUid = await evaluate(`(() => {
          const inst = __game.shell.npcs.spawnInhabitant({ x: ${demo.built.home.x} + 0.1, y: ${oy}, home: { x: ${demo.built.home.x}, y: ${oy} } })
          return inst.uid
        })()`)
        await evaluate(`(async () => {
          try { __game.shell.time?.setWorldTime?.(18000) } catch {}
          try { await window.__commands.execute('/time set 18000') } catch {}
          return true
        })()`)
        // Esperar a que el reloj esté REALMENTE de noche antes de mirar la
        // actividad (si el setWorldTime no cuajó, el habitante hace lo correcto:
        // estar despierto; la sonda lo confundía con un fallo de rutina).
        const nightState = () => evaluate(`(() => { const sh = __game.shell
          const e = sh.entities.get(${nightUid})
          const t = typeof sh.getWorldTime === 'function' ? sh.getWorldTime() : null
          return { t, night: t != null && t >= 13000 && t < 24000,
            home: !!e?.data?.npc?.home || !!sh.npcs?.homeOf?.(${nightUid}) } })()`)
        let ns = null
        for (let i = 0; i < 20; i++) {
          ns = await nightState().catch(() => null)
          if (ns?.night) break
          await evaluate(`(async () => { try { __game.shell.time?.setWorldTime?.(18000) } catch {}; try { await window.__commands.execute('/time set 18000') } catch {}; return true })()`)
          await sleep(500)
        }
        const night = await poll(`(() => {
          const e = __game.shell.entities.get(${nightUid})
          return e ? { act: __game.shell.npcs.activityOf(${nightUid}), x: e.x, sleep: e.data?.npc?.needs?.sleep ?? null,
            t: (typeof __game.shell.getWorldTime === 'function' ? __game.shell.getWorldTime() : null) } : null
        })()`, v => v && (v.act === 'dormir' || v.act === 'ira'), 60000, 700)
        await evaluate(`(async () => { try { __game.shell.time?.setWorldTime?.(6000) } catch {}; try { await window.__commands.execute('/time set 6000') } catch {}; return true })()`)
        if (!(night && (night.act === 'dormir' || night.act === 'ira')))
            console.log(`DIAG noche: reloj=${JSON.stringify(ns)} noche=${JSON.stringify(night)}`)
        check('rutina de noche: el habitante va a casa / duerme (actividad dormir o ira a casa)',
            Boolean(night) && (night.act === 'dormir' || night.act === 'ira'), JSON.stringify(night))

        // --- Suspensión regional automática ---------------------------------
        const farInfo = await evaluate(`(() => {
          const p = __game.frame.player
          const inst = __game.shell.npcs.spawnInhabitant({ x: p.position.x + 120, y: p.position.y, inventory: [{ id: 'papa', amount: 4 }] })
          return { uid: inst?.uid ?? null, px: p.position.x, py: p.position.y }
        })()`)
        const suspendedFar = await poll(`(() => ({
          active: Boolean(__game.shell.entities.get(${farInfo.uid})),
          suspended: __game.shell.entities.inactive().suspended.some(r => r.uid === ${farInfo.uid}),
        }))()`, v => v.suspended === true, 25000, 700)
        check('suspensión regional: a >64 teselas del jugador se suspende solo (tick 1×/s)',
            suspendedFar?.suspended === true && suspendedFar?.active === false, JSON.stringify(suspendedFar))
        await evaluate(`(() => {
          const lots = __game.shell.entities.inactive().suspended.filter(r => r.uid === ${farInfo.uid})
          const rec = lots[0]
          const p = __game.frame.player
          p.position.x = rec.x
          p.position.y = rec.y
          return true
        })()`)
        const reactivatedFar = await poll(`(() => {
          const e = __game.shell.entities.get(${farInfo.uid})
          return e ? { uid: e.uid, inv: e.data?.npc?.inventory?.reduce((n, s) => n + s.amount, 0) ?? null } : null
        })()`, v => v !== null, 25000, 700)
        check('reactivación regional: el jugador a <48 reactiva con el mismo uid e inventario',
            reactivatedFar?.uid === farInfo.uid && reactivatedFar?.inv === 4, JSON.stringify(reactivatedFar))
        // Restaurar al jugador junto a la demo para la recarga.
        await evaluate(`(() => {
          const p = __game.frame.player
          p.position.x = ${demo.built.origin.x}
          p.position.y = ${oy}
          return true
        })()`)

        // --- Persistencia tras recargar (suspendida en el payload v1) -------
        const reloadUid = await evaluate(`(() => {
          const p = __game.frame.player
          const inst = __game.shell.npcs.spawnInhabitant({ x: p.position.x + 1, y: p.position.y, inventory: [{ id: 'empanadillas', amount: 7 }] })
          const rec = __game.shell.entities.suspend(inst.uid)
          __game.shell.entities.save()
          return inst.uid
        })()`)
        await navigate(BASE + `game.html?world=${encodeURIComponent(worldId)}`)
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await bootExpr(worldId)
        await sleep(600)
        const afterReload = await evaluate(`(() => ({
          suspendedHas: __game.shell.entities.inactive().suspended.some(r => r.uid === ${reloadUid}),
          activeHas: Boolean(__game.shell.entities.get(${reloadUid})),
        }))()`)
        check('recarga: la suspendida persiste en inactive del payload v1 (no activa fantasma)',
            afterReload.suspendedHas === true && afterReload.activeHas === false, JSON.stringify(afterReload))
        const reloadedActive = await evaluate(`(() => {
          const inst = __game.shell.entities.activate(${reloadUid})
          return inst ? { uid: inst.uid, inv: inst.data?.npc?.inventory?.reduce((n, s) => n + s.amount, 0) ?? null } : null
        })()`)
        check('recarga: activate() restaura el mismo uid con su inventario',
            reloadedActive?.uid === reloadUid && reloadedActive?.inv === 7, JSON.stringify(reloadedActive))

        const ev = getEvents()
        check('sin excepciones JS durante la sonda', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
    console.log(`RESULTADO etapa5-npcs-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
