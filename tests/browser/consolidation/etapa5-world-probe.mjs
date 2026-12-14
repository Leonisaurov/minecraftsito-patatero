"use strict"
// Sonda Etapa V-C (mundo/exploración/diálogo/§16): determinismo de
// colocación (misma semilla+región en dos sesiones con storage limpio),
// veto permanente ante edición de jugador, botín estable al recargar,
// marcadores persistentes, mapa/diálogo por toque CDP sin fuga al mundo,
// plataforma autónoma que oscila y persiste su config, pistón con facing
// consultable.
//
// Autónomo: levanta su propio servidor estático en el puerto 8993 (o usa
// la base pasada por argumento, como el resto de probes).
// Uso: node tests/browser/consolidation/etapa5-world-probe.mjs [base]
import { launch, evaluate, navigate, waitFor, sleep, close, send, getEvents, clearEvents } from '../../lib/cdp.mjs'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const PORT = 8993
const BASE = (process.argv[2] ?? `http://127.0.0.1:${PORT}/`).replace(/\/*$/, '/')
const OWN_SERVER = !process.argv[2]
const WORLD = 'etapa5-wp'
const EVIDENCE = path.join(os.homedir(), 'Develop/.tmp/etapa5-world-evidence')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`)
    ok ? pass++ : fail++
}

mkdirSync(EVIDENCE, { recursive: true })
const profile = mkdtempSync(path.join(EVIDENCE, 'profile-'))

const installExpr = `window.__boot5 = async () => {
  const S = await import('/assets/js/shell/structures.js')
  const E = await import('/assets/js/shell/exploration.js')
  const D = await import('/assets/js/ui/DialogView.js')
  const GA = await import('/assets/js/graphics/game_assets.js')
  const api = await import('/assets/js/mods/api.js')
  const CU = await import('/assets/js/ui/measures/cord.js')
  const frame = __game.frame ?? {}
  const map = frame.map ?? __game.shell?.map ?? __game.shell?.world?.map
  const player = frame.player ?? __game.shell?.player
  const camera = frame.camera ?? __game.shell?.camera
  const wid = __game.debug().worldId
  window.__st = S.installStructures({ map, player, world: frame.world, worldId: wid })
  try { __game.shell.structures = window.__st } catch {}
  window.__ex = E.installExploration({ map, player, worldId: wid, overlay: __game.shell.overlay })
  try { __game.shell.exploration = window.__ex } catch {}
  window.__dlg = D; window.__GA = GA; window.__api = api; window.__Cord = CU.Cord
  window.__map = map; window.__player = player; window.__camera = camera
  window.__idAt = (x, y) => { const b = map.getXY(x, y); return b?.id ?? b?.name ?? null }
  window.__hashBox = (x0, x1, y0, y1) => {
    let h = ''
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) h += __idAt(x, y) + ';'
    return h
  }
  window.__chestAt = p => {
    const f = p?.bbox; if (!f) return null
    for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++)
      if (__idAt(x, y) === 'cofre') return { x, y }
    return null
  }
  window.__chestContents = (x, y) => {
    const c = __game.shell.chest?.at?.(x, y)
    return (c?.slots ?? []).filter(s => s && s.amount > 0)
      .map(s => (s.type?.id ?? s.type?.name) + 'x' + s.amount)
  }
  window.__cssPoint = el => {
    const c = document.querySelector('canvas')
    const r = c.getBoundingClientRect()
    return {
      x: r.left + (el.position.x + el.size.x / 2) / c.width * r.width,
      y: r.top + (el.position.y + el.size.y / 2) / c.height * r.height,
    }
  }
  return { wid, seed: map.seed, structs: Boolean(window.__st?.buildAt),
    mech: Boolean(__game.shell.mechanisms), player: Boolean(player), map: Boolean(map) }
}`

async function tap(x, y) {
    await send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: Math.round(x), y: Math.round(y), id: 7 }],
    })
    await sleep(70)
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(350)
}

async function bootSession() {
    await navigate(BASE + `game.html?world=${WORLD}`)
    await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
    await evaluate(installExpr)
    return evaluate(`window.__boot5()`)
}

async function waitServer(url, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
        try { const r = await fetch(url); if (r.ok) return true } catch {}
        await sleep(200)
    }
    return false
}

let server = null
async function main() {
    if (OWN_SERVER) {
        server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'],
            { cwd: ROOT, stdio: 'ignore' })
        if (!await waitServer(BASE + 'index.html'))
            throw new Error(`servidor propio no respondió en ${BASE}`)
        console.log(`servidor propio en ${BASE} (raíz: ${ROOT})`)
    }
    clearEvents()
    await launch({ url: 'about:blank', width: 1280, height: 720, profile })
    try {
        // Mundo estable: `?world=<id nuevo>` genera un id uuid por sesión
        // (ensureWorld), así que se siembra la entrada del mundo probe en
        // mcp.worlds.v1 (formato writeVersioned {..., v:1}) antes de jugar.
        await navigate(BASE + 'index.html')
        await evaluate(`localStorage.setItem('mcp.worlds.v1', JSON.stringify({
          v: 1,
          worlds: [{ id: '${WORLD}', name: 'Probe Etapa5', seed: 'etapa5-wp-seed',
            createdAt: 1, lastPlayed: 1, mods: [], generator: 'default', genVersion: 1 }],
          lastWorldId: '${WORLD}',
        }))`)
        // ---------- Sesión 1: registros, aldeas, botín, plataforma ----------
        const boot1 = await bootSession()
        await sleep(500)
        check('boot: structures+exploration instalados en mundo real estable', boot1.structs && boot1.map && boot1.player && boot1.wid === WORLD, JSON.stringify(boot1))

        const regs = await evaluate(`(() => {
          const R = window.__api.getRegistries()
          return {
            structures: Object.keys(R.structures ?? {}),
            loot: Object.keys(R.lootTables ?? {}),
            professions: R.professions?.['apicultor-patatero']?.id ?? null,
            item: R.items?.['miel-patatero']?.id ?? null,
            trade: R.trades?.['miel-por-ficha']?.id ?? null,
            dialogue: R.dialogues?.['dialogo-apicultor']?.id ?? null,
            dialogueAgri: R.dialogues?.['dialogo-agricultor']?.id ?? null,
            kinds: Object.keys(R.markerKinds ?? {}),
            frames: ['vecino','agricultor','minero','herrero','comerciante','transportista']
              .map(p => window.__GA.ENTITY_GRAPHICS['patatero-' + p]?.length ?? 0),
            cama: Boolean(window.__GA.BLOCKS.cama), ficha: Boolean(window.__GA.ITEMS.ficha),
          }
        })()`)
        check('registros core: 6 estructuras vanilla + colmenar, loot, profesión/trade/diálogo del mod, kinds, frames patatero×6×3, cama/ficha',
            ['aldea-llanura','aldea-bosque','ruina','cabana','mina-vieja','santuario-patatero','colmenar']
                .every(id => regs.structures.includes(id)) &&
            regs.loot.includes('aldea-almacen') && regs.loot.includes('colmenar-miel') &&
            regs.professions === 'apicultor-patatero' && regs.item === 'miel-patatero' &&
            regs.trade === 'miel-por-ficha' && regs.dialogue === 'dialogo-apicultor' &&
            regs.dialogueAgri === 'dialogo-agricultor' &&
            ['aldea','estructura','hogar'].every(k => regs.kinds.includes(k)) &&
            regs.frames.every(n => n === 3) && regs.cama && regs.ficha,
            JSON.stringify(regs))

        // Candidatos deterministas por región (para comparar entre sesiones).
        const cand1 = await evaluate(`(() => {
          const out = {}
          for (const id of ['ruina','aldea-llanura','cabana','santuario-patatero']) {
            for (let rx = 6; rx <= 40 && !out[id]; rx++) {
              const c = window.__st.candidateFor(id, rx, 0)
              if (c) out[id] = c
            }
          }
          return out
        })()`)
        check('candidateFor: hay candidato determinista lejos del spawn (veto/determinismo)',
            Boolean(cand1.ruina), JSON.stringify(cand1))

        const build1 = await evaluate(`(() => {
          const p = window.__st.buildAt('aldea-llanura', 140, 10, 'probe-seed-A')
          const chest = window.__chestAt(p)
          const counts = {}
          const f = p.bbox
          for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) {
            const id = __idAt(x, y)
            if (id && id !== 'air') counts[id] = (counts[id] ?? 0) + 1
          }
          return {
            id: p.id, built: p.built === true, bbox: f, counts,
            seedStr: p.seedStr, settlementId: p.settlementId ?? null,
            spawned: (p.spawned ?? []).map(s => s.profession),
            homes: (p.homes ?? []).length, workplaces: (p.workplaces ?? []).length,
            chest, contents: chest ? __chestContents(chest.x, chest.y) : [],
            hash: __hashBox(f.x0, f.x1, f.y0, f.y1),
            camaSolid: (() => { const b = window.__map.getXY(chest?.x ?? 0, 0); return null })(),
          }
        })()`)
        check('aldea: construida con cama/cofre/trigo-4, hogares/puestos y habitantes enlazados',
            build1.built && build1.counts.cama >= 2 && build1.counts.cofre >= 1 &&
            build1.counts['trigo-4'] >= 3 && build1.homes >= 2 && build1.workplaces >= 2 &&
            build1.spawned.includes('agricultor') && build1.spawned.includes('comerciante') &&
            build1.chest && build1.contents.length >= 1,
            JSON.stringify({ ...build1, hash: build1.hash.length }))

        const markers1 = await evaluate(`(() => {
          const m = window.__ex.add({ kind: 'hogar', name: 'Casa probe', x: 50, y: 20 })
          window.__player.position.x = ${build1.bbox.x0 + 2}
          window.__player.position.y = ${build1.bbox.y0 + 6}
          const found = window.__ex.discoverNow()
          return { added: m?.id ?? null, list: window.__ex.list().map(x => x.id),
            auto: found.map(x => x.kind + ':' + x.sourceId) }
        })()`)
        check('exploración: marcador manual + auto-descubrimiento de la aldea a <20 teselas',
            markers1.added === 'hogar@50,20' && markers1.list.includes('hogar@50,20') &&
            markers1.auto.some(a => a.startsWith('aldea:')),
            JSON.stringify(markers1))

        // Pistón: facing consultable (contrato físico intacto).
        const piston = await evaluate(`(async () => {
          const mech = __game.shell.mechanisms
          const map = window.__map, GA = window.__GA, player = window.__player
          const x = Math.floor(player.position.x) + 8
          const y = window.__st.surfaceY(x) + 1
          map.set_map(new window.__Cord(x, y), GA.BLOCKS.piston, 'mod')
          map.set_map(new window.__Cord(x + 1, y), GA.BLOCKS.air, 'mod')
          mech.setAt(x, y, { facing: 2 })
          const f2 = mech.at(x, y)?.facing
          const rotated = mech.rotateAt(x, y)
          const f3 = mech.at(x, y)?.facing
          return { x, y, f2, rotated, f3 }
        })()`)
        check('§16 pistón: facing=2 consultable vía mechanisms.at y rotateAt cicla a 3',
            piston.f2 === 2 && piston.rotated === true && piston.f3 === 3, JSON.stringify(piston))

        // Plataforma autónoma: oscila sola y luego persiste config.
        const plat = await evaluate(`(async () => {
          const mech = __game.shell.mechanisms
          const map = window.__map, GA = window.__GA, player = window.__player
          const px = Math.floor(player.position.x)
          const x = px + 4
          const y = window.__st.surfaceY(x) + 1
          for (let tx = x - 1; tx <= x + 5; tx++) {
            map.set_map(new window.__Cord(tx, y), GA.BLOCKS.air, 'mod')
            map.set_map(new window.__Cord(tx, y + 1), GA.BLOCKS.air, 'mod')
          }
          map.set_map(new window.__Cord(x, y), GA.BLOCKS.plataforma, 'mod')
          mech.setAt(x, y, { facing: 0, origin: { x, y } })
          const cfg = mech.setPlatformConfig(x, y, { mode: 'auto', minOff: 0, maxOff: 3, speed: 0.2, pauseS: 0.3 })
          player.position.x = x - 2
          player.position.y = y + 1
          try { player.velocity.x = 0; player.velocity.y = 0 } catch {}
          window.__plat = { x, y }
          return { x, y, cfg }
        })()`)
        const seen = []
        let sawBackAtMin = false
        for (let i = 0; i < 40; i++) {
            await sleep(300)
            const off = await evaluate(`(() => {
              const { x, y } = window.__plat
              for (let tx = x; tx <= x + 4; tx++) {
                const a = __game.shell.mechanisms.at(tx, y)
                if (a?.kind === 'platform') return a.off
              }
              return null
            })()`)
            if (off != null && (seen.length === 0 || seen[seen.length - 1] !== off))
                seen.push(off)
            if (seen.includes(3)) {
                const idx3 = seen.indexOf(3)
                if (seen.slice(idx3 + 1).includes(0)) { sawBackAtMin = true; break }
            }
        }
        check('§16 plataforma auto: oscila sin potencia (llega a +3 y regresa a 0)',
            plat.cfg.mode === 'auto' && seen.includes(3) && sawBackAtMin,
            `cfg=${JSON.stringify(plat.cfg)} vistos=${seen.join(',')}`)

        const rawBefore = await evaluate(`(() => {
          __game.shell.mechanisms.save?.()
          window.__st.save?.(); window.__ex.save?.(); __game.shell.chest?.save?.()
          return {
            chestRaw: (localStorage.getItem('mcp.world.chests.${WORLD}') ?? '').slice(0, 400),
            placements: window.__st.list().map(q => q.id),
          }
        })()`)
        void rawBefore
        await sleep(900)

        // ---------- Sesión 2 (mismo storage): persistencia ----------
        const boot2 = await bootSession()
        await sleep(600)
        const persist = await evaluate(`(async () => {
          const pBefore = window.__st.list().length
          const p = window.__st.buildAt('aldea-llanura', 140, 10, 'probe-seed-A')
          const chest = window.__chestAt(p)
          const mech = __game.shell.mechanisms
          const cfg = mech.getPlatformConfig(${plat.x}, ${plat.y})
          return {
            boot: Boolean(p), pBefore, pAfter: window.__st.list().length,
            id: p?.id, built: p?.built === true, skipped: p?.skipped ?? null,
            contents: chest ? __chestContents(chest.x, chest.y) : [],
            placements: window.__st.list().map(q => q.id + ':' + (q.bbox ? q.bbox.x0 + '..' + q.bbox.x1 : '?')),
            chestAt: chest,
            chestRaw: (localStorage.getItem('mcp.world.chests.${WORLD}') ?? '').slice(0, 400),
            markers: window.__ex.list().map(m => m.id),
            platCfg: cfg,
          }
        })()`)
        check('persistencia: colocación y botín idénticos al recargar (sin re-tirar) y sin duplicar',
            persist.boot && persist.pBefore === persist.pAfter && persist.built &&
            JSON.stringify(persist.contents) === JSON.stringify(build1.contents) &&
            persist.contents.length >= 1,
            JSON.stringify(persist))
        check('persistencia: marcadores y config de plataforma auto sobreviven',
            persist.markers.includes('hogar@50,20') &&
            persist.markers.some(id => String(id).startsWith('place:')) &&
            persist.platCfg?.mode === 'auto' && persist.platCfg?.maxOff === 3 &&
            Math.abs(persist.platCfg?.speed - 0.2) < 1e-9,
            JSON.stringify({ markers: persist.markers, platCfg: persist.platCfg }))
        check('boot2: sesión recargada con facade operativa', boot2.structs === true, JSON.stringify(boot2))

        // ---------- Mapa por toque CDP (sin fuga al mundo) ----------
        const mapOpen = await evaluate(`(async () => {
          const r = await __game.shell.exploration.openMap()
          const view = window.__ex.mapView
          const player = window.__player
          // Jugador asentado en suelo para detectar fuga con exactitud.
          const sx = Math.floor(player.position.x)
          player.position.y = window.__st.surfaceY(sx) + 1
          try { player.velocity.x = 0; player.velocity.y = 0 } catch {}
          await new Promise(res => setTimeout(res, 500))
          const before = { x: player.position.x, y: player.position.y }
          const center = view.mapCanvas
          const p = window.__cssPoint(center)
          return { opened: view.isOpen, state: view.state(), blocking: __game.isUiBlocking(),
            before, tap: p, close: window.__cssPoint(view.closeButton) }
        })()`)
        check('mapa: /mapa abre (vista visible, muestras 65×65, bloquea el mundo)',
            mapOpen.opened && mapOpen.state.samples === 65 * 65 && mapOpen.blocking === true,
            JSON.stringify(mapOpen))
        await tap(mapOpen.tap.x, mapOpen.tap.y)
        const afterCenterTap = await evaluate(`(() => ({
          x: window.__player.position.x, y: window.__player.position.y,
          open: window.__ex.mapView.isOpen,
        }))()`)
        check('mapa: toque en el panel NO fuga al mundo (jugador inmóvil)',
            Math.abs(afterCenterTap.x - mapOpen.before.x) < 0.001 &&
            Math.abs(afterCenterTap.y - mapOpen.before.y) < 0.001,
            JSON.stringify({ before: mapOpen.before, after: afterCenterTap }))
        await tap(mapOpen.close.x, mapOpen.close.y)
        const mapClosed = await evaluate(`window.__ex.mapView.isOpen`)
        check('mapa: cierre por toque CDP en la X', mapClosed === false)

        // El comando /mapa de la consola abre el mismo panel.
        const cmd = await evaluate(`(async () => {
          try { await __commands.execute('mapa') } catch (e) { return { err: String(e?.message ?? e) } }
          return { open: window.__ex.mapView?.isOpen ?? null }
        })()`)
        check('comando /mapa: abre el mapa desde la consola', cmd.open === true, JSON.stringify(cmd))
        await evaluate(`window.__ex.closeMap()`)
        await sleep(200)

        // ---------- Diálogo por toque CDP ----------
        const dlg = await evaluate(`(async () => {
          window.__tradeOpened = null; window.__questAccepted = false
          const eco = {
            offersFor: () => [{ key: 'k1' }],
            openTrade: inst => { window.__tradeOpened = inst.uid },
            questFor: () => ({ state: 'offered' }),
            acceptQuest: () => { window.__questAccepted = true },
            turnInQuest: () => ({ ok: true }),
          }
          const inst = {
            uid: 'probe-npc-1',
            data: { npc: { species: 'patatero', profession: 'agricultor', name: 'Berta', variant: 1, home: { x: 10, y: 10 } } },
            behaviorState: { activity: 'cosechar' },
          }
          const view = window.__dlg.openDialogFor(inst, { economy: eco })
          return {
            open: view?.isOpen ?? false, state: view?.state() ?? null,
            blocking: __game.isUiBlocking(),
            questPt: window.__cssPoint(view.questButton),
            tradePt: window.__cssPoint(view.tradeButton),
            closePt: window.__cssPoint(view.closeButton),
          }
        })()`)
        check('diálogo: abre con nombre/profesión/actividad real y línea registrada; bloquea el mundo',
            dlg.open && dlg.state?.name === 'Berta' && dlg.state?.profession === 'agricultor' &&
            dlg.state?.activity === 'cosechar' && String(dlg.state?.line ?? '').length > 10 &&
            dlg.state?.hasTrades === true && dlg.state?.quest === 'offered' && dlg.blocking === true,
            JSON.stringify(dlg.state))
        await tap(dlg.questPt.x, dlg.questPt.y)
        const questRes = await evaluate(`({ accepted: window.__questAccepted === true, open: window.__dlg.dialogView()?.isOpen })`)
        check('diálogo: botón Encargo acepta vía economy perezosa', questRes.accepted === true && questRes.open === true, JSON.stringify(questRes))
        await tap(dlg.tradePt.x, dlg.tradePt.y)
        const tradeRes = await evaluate(`({ opened: window.__tradeOpened, open: window.__dlg.dialogView()?.isOpen })`)
        check('diálogo: Comerciar llama economy.openTrade(inst) y cierra el diálogo',
            tradeRes.opened === 'probe-npc-1' && tradeRes.open === false, JSON.stringify(tradeRes))

        // ---------- Sesión 3 (storage limpio): determinismo + veto ----------
        // OJO: limpiar con la página de juego viva NO basta — su flush de
        // pagehide RESUCITA las claves al navegar (y la aldea se
        // reconstruiría sobre su propio tejado: hash y bbox distintos de
        // forma dependiente de tiempos). Se descarga primero al índice
        // (sin savers de partida), se limpia ahí y luego se arranca.
        await navigate(BASE + 'index.html')
        await sleep(400)
        await evaluate(`(() => {
          for (const k of Object.keys(localStorage))
            if (k.includes('${WORLD}')) localStorage.removeItem(k)
          return true
        })()`)
        const boot3 = await bootSession()
        await sleep(500)
        const det = await evaluate(`(() => {
          const c = window.__st.candidateFor('ruina', ${cand1.ruina.rx}, ${cand1.ruina.ry})
          const p = window.__st.buildAt('aldea-llanura', 140, 10, 'probe-seed-A')
          const f = p.bbox
          const chest = window.__chestAt(p)
          const counts = {}
          for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) {
            const id = __idAt(x, y)
            if (id && id !== 'air') counts[id] = (counts[id] ?? 0) + 1
          }
          return {
            cand: c, hash: __hashBox(f.x0, f.x1, f.y0, f.y1), bbox: f, counts,
            placements: (window.__st.list?.() ?? []).map(q => q.id + ':' + (q.built ? 'built' : q.reason ?? 'skip')),
            playerAt: { x: Math.floor(window.__player.position.x), y: Math.floor(window.__player.position.y) },
            contents: chest ? __chestContents(chest.x, chest.y) : [],
            markers: window.__ex.list().length, boot: Boolean(p),
          }
        })()`)
        check('determinismo: misma semilla+región ⇒ mismo candidato, misma aldea y mismo botín con storage limpio',
            boot3.structs && JSON.stringify(det.cand) === JSON.stringify(cand1.ruina) &&
            det.hash === build1.hash &&
            JSON.stringify(det.contents) === JSON.stringify(build1.contents) &&
            det.markers === 0,
            JSON.stringify({ cand: det.cand, era: cand1.ruina, sameHash: det.hash === build1.hash, markers: det.markers,
              hashLen: [build1.hash.length, det.hash.length],
              firstDiff: (() => { const A = build1.hash.split(';'), B = det.hash.split(';'); for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) return i + ':' + A[i] + '!=' + B[i]; return -1 })(),
              contentsEq: JSON.stringify(det.contents) === JSON.stringify(build1.contents),
              c1: build1.contents, c3: det.contents, bbox1: build1.bbox, bbox3: det.bbox,
              counts1: build1.counts, counts3: det.counts, placements3: det.placements, player3: det.playerAt }))

        const veto = await evaluate(`(async () => {
          const cand = ${JSON.stringify(cand1.ruina)}
          const map = window.__map
          const sy = window.__st.surfaceY(cand.x)
          // Edición de jugador (origen por defecto) dentro del bbox expandido.
          map.set_map(new window.__Cord(cand.x + 1, sy + 2), window.__GA.BLOCKS.cobblestone)
          let placement = null
          for (let i = 0; i < 16 && !placement; i++) {
            window.__st.scanNow(cand.x, sy)
            placement = window.__st.getPlacement(cand.structId + '@' + cand.rx + ',' + cand.ry) ?? null
            if (!placement) await new Promise(r => setTimeout(r, 150))
          }
          return { cand, sy, placement }
        })()`)
        check('veto: NO aparece estructura sobre edición de jugador (omisión permanente registrada)',
            veto.placement?.skipped === true && veto.placement?.reason === 'edicion-jugador' &&
            veto.placement?.built !== true,
            JSON.stringify(veto.placement))

        // ---------- Fixes crítico C: solape manual, huella aldea, plataforma min==max ----------
        const fixC = await evaluate(`(async () => {
          const st = window.__st, map = window.__map, GA = window.__GA, player = window.__player
          const out = {}
          // (3) buildAt manual respeta lo construido: cabana a +2 de una ruina → skipped
          const bx = 300, by = st.surfaceY(bx)
          const r1 = st.buildAt('ruina', bx, by, 'critico-ruina')
          const r2 = st.buildAt('cabana', bx + 2, by, 'critico-cabana')
          out.solape = { r1built: r1?.built === true, r2skipped: r2?.skipped === true, r2reason: r2?.reason ?? null }
          // (1) huella: edición de jugador en cand.x+45 veta la aldea (alcance real x+46)
          let hc = null
          outer: for (let ry = -2; ry <= 2; ry++) for (let rx = -30; rx <= 60; rx++) {
            const c = st.candidateFor('aldea-llanura', rx, ry)
            if (c && c.x > bx + 60) { hc = c; break outer }
          }
          out.aldeaCand = hc
          if (hc) {
            const baseY = st.surfaceY(hc.x)
            map.set_map(new window.__Cord(hc.x + 45, baseY + 2), GA.BLOCKS.cobblestone, 'player')
            let pl = null
            for (let i = 0; i < 24 && !pl; i++) {
              st.scanNow(hc.x, baseY)
              pl = st.getPlacement('aldea-llanura@' + hc.rx + ',' + hc.ry) ?? null
              if (!pl) await new Promise(res => setTimeout(res, 120))
            }
            out.huellaVeto = { skipped: pl?.skipped === true, reason: pl?.reason ?? null, built: pl?.built ?? null }
          }
          // (7) plataforma min==max=0 con off=3: camina de vuelta a 0
          const mech = __game.shell.mechanisms
          const px2 = Math.floor(player.position.x) + 30
          const py2 = st.surfaceY(px2) + 1
          for (let tx = px2 - 3; tx <= px2 + 1; tx++) {
            map.set_map(new window.__Cord(tx, py2), GA.BLOCKS.air, 'mod')
            map.set_map(new window.__Cord(tx, py2 + 1), GA.BLOCKS.air, 'mod')
          }
          map.set_map(new window.__Cord(px2, py2), GA.BLOCKS.plataforma, 'mod')
          mech.setAt(px2, py2, { facing: 0, origin: { x: px2 - 3, y: py2 }, off: 3 })
          mech.setPlatformConfig(px2, py2, { mode: 'auto', minOff: 0, maxOff: 0, speed: 0.05, pauseS: 0 })
          let offEnd = null
          for (let i = 0; i < 40; i++) {
            await new Promise(res => setTimeout(res, 120))
            offEnd = mech.at(px2, py2)?.off ?? null
            if (offEnd === 0) break
            // la plataforma se MUEVE de tesela: buscarla en el rango
            if (offEnd == null) {
              for (let tx = px2 - 3; tx <= px2 + 3; tx++) {
                const a = mech.at(tx, py2)
                if (a?.kind === 'platform') { offEnd = a.off; break }
              }
              if (offEnd === 0) break
            }
          }
          out.platMinMax = { offEnd }
          return out
        })()`)
        check('crítico C: buildAt manual no solapa lo construido (skipped solape-estructura)',
            fixC.solape?.r1built === true && fixC.solape?.r2skipped === true &&
            fixC.solape?.r2reason === 'solape-estructura', JSON.stringify(fixC.solape))
        check('crítico C: huella de aldea cubre x+45 (veto por edición lejana)',
            Boolean(fixC.aldeaCand) && fixC.huellaVeto?.skipped === true &&
            fixC.huellaVeto?.reason === 'edicion-jugador',
            JSON.stringify({ cand: fixC.aldeaCand, veto: fixC.huellaVeto }))
        check('crítico C: plataforma min==max camina hasta el off degenerado',
            fixC.platMinMax?.offEnd === 0, JSON.stringify(fixC.platMinMax))

        // ---------- (2) zombi: colocación a medias se reanuda al instalar ----------
        await navigate(BASE + 'index.html')
        await sleep(400)
        await evaluate(`(() => {
          const k = 'mcp.world.structures.${WORLD}'
          const raw = JSON.parse(localStorage.getItem(k) ?? '{"v":1,"placements":[]}')
          raw.placements = (raw.placements ?? []).filter(p => p.id !== 'ruina@60,0')
          raw.placements.push({ id: 'ruina@60,0', structId: 'ruina', rx: 60, ry: 0,
            x: 2890, y: 12, seedStr: 'zombi-seed', chests: [], spawned: [], built: false })
          localStorage.setItem(k, JSON.stringify(raw))
          return true
        })()`)
        await bootSession()
        await sleep(600)
        const zombi = await evaluate(`(() => {
          const p = window.__st.getPlacement('ruina@60,0')
          return { built: p?.built ?? null, skipped: p?.skipped ?? null, error: p?.error ?? null }
        })()`)
        check('crítico C: colocación zombi (built:false persistido) se reanuda al instalar',
            zombi.built === true, JSON.stringify(zombi))

        // ---------- (4) lootPending: drena con facade presente, sin duplicar ----------
        const pendAt = await evaluate(`(() => {
          const x = 2950, y = window.__st.surfaceY(x) + 1
          window.__map.set_map(new window.__Cord(x, y), window.__GA.BLOCKS.cofre, 'player')
          try { window.__edits?.save?.() } catch {}
          try { __game.shell.chest?.save?.() } catch {}
          window.__pendAt = x + ',' + y
          return window.__pendAt
        })()`)
        await navigate(BASE + 'index.html')
        await sleep(400)
        await evaluate(`(() => {
          const k = 'mcp.world.structures.${WORLD}'
          const raw = JSON.parse(localStorage.getItem(k))
          raw.placements = (raw.placements ?? []).filter(p => p.id !== 'ruina@61,0')
          raw.placements.push({ id: 'ruina@61,0', structId: 'ruina', rx: 61, ry: 0,
            x: 2950, y: 12, seedStr: 'pendiente-seed', built: true, chests: [],
            spawned: [], lootPending: [{ at: '${pendAt}', table: 'ruina',
              rolled: [{ id: 'papa', amount: 2 }, { id: 'carbon', amount: 1 }] }] })
          localStorage.setItem(k, JSON.stringify(raw))
          return true
        })()`)
        await bootSession()
        await sleep(800)
        const drained = await evaluate(`(() => {
          const p = window.__st.getPlacement('ruina@61,0')
          const [x, y] = '${pendAt}'.split(',').map(Number)
          return {
            contents: window.__chestContents(x, y),
            pendingLeft: p?.lootPending?.length ?? null,
            chestsHas: (p?.chests ?? []).includes('${pendAt}'),
          }
        })()`)
        check('crítico C r2: lootPending drena al instalar con chest (tirada exacta, sin duplicar)',
            drained.pendingLeft === 0 && drained.chestsHas &&
            drained.contents.includes('papax2') && drained.contents.includes('carbonx1'),
            JSON.stringify(drained))

        const ev = getEvents()
        check('sin excepciones JS durante la sonda', ev.exception.length === 0,
            JSON.stringify(ev.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
        if (server) server.kill('SIGTERM')
    }
    console.log(`RESULTADO etapa5-world-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
