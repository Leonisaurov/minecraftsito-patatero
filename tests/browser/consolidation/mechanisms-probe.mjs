"use strict"
// Sonda Etapa IV-C: puerta (señal stub + interact + no atrapar), pistón
// (empuja 1 y 4, falla con inmóvil sin duplicar, adhesivo tira 1, entidad
// apoyada viaja), plataforma (transporta y regresa), llave (rota facing y
// cicla cable), ComponentView (repetidor/temporizador por stub, sin colocar
// bloques), inspección defensiva, arte y los 8 ?world=demo-* sin excepciones.
// Uso: node tests/browser/consolidation/mechanisms-probe.mjs [base]
//   (base por defecto http://127.0.0.1:8983/)
// circuits/auto de A/B no existen aún en esta rama: se inyecta un stub de
// facade (__game.shell.circuits) ANTES de instalar mechanisms; el cableado
// real lo cierra el orquestador (texto exacto en la entrega de C).
import { launch, evaluate, navigate, waitFor, sleep, close, getEvents, clearEvents, shot } from '../../lib/cdp.mjs'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8983/').replace(/\/*$/, '/')
const EVIDENCE = path.join(os.homedir(), 'Develop/.tmp/etapa4-evidence/c')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 400) : ''}`)
    ok ? pass++ : fail++
}

mkdirSync(EVIDENCE, { recursive: true })
const profile = mkdtempSync(path.join(EVIDENCE, 'profile-'))

const installExpr = `window.__installMech = async () => {
  if (!window.__circ) {
    window.__circ = {
      levels: new Map(), cfg: new Map(), inspectOn: false,
      powerAt(x, y) { return this.levels.get(x + ',' + y) ?? 0 },
      levelAt(x, y) { return this.powerAt(x, y) },
      // Stub simple de la facade real de A: potencia que las vecinas
      // entregan hacia (x,y) (en el stub, máx. de tesela y vecinas).
      powerInto(x, y) {
        return Math.max(this.powerAt(x, y), this.powerAt(x + 1, y), this.powerAt(x - 1, y),
          this.powerAt(x, y + 1), this.powerAt(x, y - 1))
      },
      at(x, y) { return this.cfg.get(x + ',' + y) ?? null },
      configure(x, y, patch) {
        const k = x + ',' + y
        this.cfg.set(k, { ...(this.cfg.get(k) ?? {}), ...(patch ?? {}) })
        return true
      },
      inspect() { return this.inspectOn },
      set(x, y, v) { this.levels.set(x + ',' + y, v) },
    }
  }
  try { __game.shell.circuits = window.__circ } catch {}
  const mechMod = await import('/assets/js/shell/mechanisms.js')
  const wid = __game.debug().worldId
  window.__mech = mechMod.installMechanisms({
    map: __game.frame.map, player: __game.frame.player,
    camera: __game.frame.camera, world: __game.frame.world,
    worldId: wid, overlay: __game.shell.overlay,
  })
  try { __game.shell.mechanisms = window.__mech } catch {}
  window.__assets = await import('/assets/js/graphics/game_assets.js')
  const map = __game.frame.map
  window.__put = (x, y, id) => {
    const g = __assets.BLOCKS[id] ?? __assets.ITEMS[id]
    if (g) map.set_map({ x, y }, g, 'mod')
    return id
  }
  window.__idAt = (x, y) => {
    const b = map.getXY(x, y)
    return b?.id ?? b?.name ?? null
  }
  window.__countRect = (x0, x1, y0, y1) => {
    const counts = {}
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const id = __idAt(x, y)
      if (id && id !== 'air') counts[id] = (counts[id] ?? 0) + 1
    }
    return counts
  }
  window.__teleport = (x, y) => {
    const p = __game.frame.player
    p.position.x = x; p.position.y = y
    try { p.velocity.x = 0; p.velocity.y = 0 } catch {}
  }
  return { worldId: wid, mech: Boolean(window.__mech?.at) }
}`

async function main() {
    clearEvents()
    await launch({ url: 'about:blank', width: 1280, height: 720, profile })
    try {
        await navigate(BASE + 'game.html?world=debug')
        await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
        await evaluate(installExpr)
        const boot = await evaluate(`window.__installMech()`)
        await sleep(400)
        check('boot: mechanisms instalado con stub circuits', boot.mech === true, JSON.stringify(boot))

        // --- Puerta: señal, manual, no atrapar, colisión por estado ---
        const door = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(20, 8, 'puerta'); __put(19, 8, 'air'); __put(21, 8, 'air')
          const mech = window.__mech
          const before = { id: __idAt(20, 8), solid: __game.solid(20, 8), at: mech.at(20, 8) }
          __circ.set(20, 8, 15)
          await new Promise(r => setTimeout(r, 450))
          const openBySignal = { id: __idAt(20, 8), solid: __game.solid(20, 8), at: mech.at(20, 8) }
          __circ.set(20, 8, 0)
          await new Promise(r => setTimeout(r, 450))
          const closedAgain = { id: __idAt(20, 8), solid: __game.solid(20, 8) }
          // Interact manual abre y mantiene sin señal.
          const toggled = mech.interactAt(20, 8)
          await new Promise(r => setTimeout(r, 300))
          const openManual = { id: __idAt(20, 8), manual: mech.at(20, 8)?.manualOpen }
          // Jugador dentro de la tesela: cerrar NO atrapa. Se re-teletransporta
          // durante la espera porque puerta-abierta aún es sólida en este
          // árbol (PASSABLE lo pone B al integrar) y la física lo expulsaría.
          __teleport(20.05, 8)
          const toggled2 = mech.interactAt(20, 8)
          for (let i = 0; i < 8; i++) {
            await new Promise(r => setTimeout(r, 50))
            __teleport(20.05, 8)
          }
          const blockedClose = { id: __idAt(20, 8), at: mech.at(20, 8) }
          __teleport(16, 8)
          await new Promise(r => setTimeout(r, 450))
          const closedAfterLeave = { id: __idAt(20, 8) }
          return { before, openBySignal, closedAgain, toggled, openManual, toggled2, blockedClose, closedAfterLeave }
        })()`)
        check('puerta: cerrada sólida; señal stub 15 la abre (puerta-abierta) y 0 la cierra',
            door.before.id === 'puerta' && door.before.solid === true &&
            door.openBySignal.id === 'puerta-abierta' && door.openBySignal.at?.open === true &&
            door.closedAgain.id === 'puerta' && door.closedAgain.solid === true,
            JSON.stringify(door))
        check('colisión alterna a nivel mecanismo: abierta=pasable por estado (PASSABLE de B pendiente de integrar)',
            door.openBySignal.at?.open === true && door.openBySignal.id === 'puerta-abierta',
            `solidTrasAbrir=${door.openBySignal.solid} (false cuando B añada puerta-abierta a PASSABLE)`)
        check('puerta: interact abre manual sin señal; con jugador dentro NO cierra (sin atrapar) y cierra al salir',
            door.toggled === true && door.openManual.id === 'puerta-abierta' && door.openManual.manual === true &&
            door.toggled2 === true && door.blockedClose.id === 'puerta-abierta' &&
            door.blockedClose.at?.blockedClose === true &&
            door.closedAfterLeave.id === 'puerta',
            JSON.stringify(door))

        // --- Pistón empuja 1 (con jugador apoyado viajando) ---
        const piston1 = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(24, 8, 'piston')
          window.__mech.setAt(24, 8, { facing: 0 })
          __put(25, 8, 'cobblestone'); __put(26, 8, 'air')
          __teleport(25.1, 9)
          await new Promise(r => setTimeout(r, 300))
          __circ.set(24, 8, 15)
          await new Promise(r => setTimeout(r, 500))
          const px = __game.frame.player.position.x, py = __game.frame.player.position.y
          const pushed = { at25: __idAt(25, 8), at26: __idAt(26, 8), at: window.__mech.at(24, 8), px, py }
          __circ.set(24, 8, 0)
          await new Promise(r => setTimeout(r, 400))
          return { pushed, afterRetract: __idAt(26, 8), extended: window.__mech.at(24, 8)?.extended }
        })()`)
        check('pistón empuja 1 bloque y el jugador apoyado viaja con él; al retraer (normal) el bloque queda',
            piston1.pushed.at25 === 'air' && piston1.pushed.at26 === 'cobblestone' &&
            piston1.pushed.at?.extended === true &&
            piston1.pushed.px > 25.8 && piston1.pushed.px < 26.6 && piston1.pushed.py >= 8.7 &&
            piston1.afterRetract === 'cobblestone' && piston1.extended === false,
            JSON.stringify(piston1))

        // --- Adhesivo tira 1 ---
        const sticky = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(28, 8, 'piston-adhesivo')
          window.__mech.setAt(28, 8, { facing: 0 })
          __put(29, 8, 'tronco'); __put(30, 8, 'air')
          __circ.set(28, 8, 15)
          await new Promise(r => setTimeout(r, 450))
          const ext = __idAt(30, 8)
          __circ.set(28, 8, 0)
          await new Promise(r => setTimeout(r, 450))
          return { ext, at29: __idAt(29, 8), at30: __idAt(30, 8) }
        })()`)
        check('pistón adhesivo: empuja y al retraer tira 1 bloque pegado',
            sticky.ext === 'tronco' && sticky.at29 === 'tronco' && sticky.at30 === 'air',
            JSON.stringify(sticky))

        // --- Pistón empuja 4 ---
        const piston4 = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(34, 8, 'piston')
          window.__mech.setAt(34, 8, { facing: 0 })
          __put(35, 8, 'tierra'); __put(36, 8, 'cobblestone')
          __put(37, 8, 'tronco'); __put(38, 8, 'wood'); __put(39, 8, 'air')
          __circ.set(34, 8, 15)
          await new Promise(r => setTimeout(r, 500))
          const res = { at35: __idAt(35, 8), at39: __idAt(39, 8), extended: window.__mech.at(34, 8)?.extended }
          __circ.set(34, 8, 0)
          return res
        })()`)
        check('pistón empuja 4 bloques (frente liberado y último en destino)',
            piston4.at35 === 'air' && piston4.at39 === 'wood' && piston4.extended === true,
            JSON.stringify(piston4))

        // --- Inmóvil en la línea: no mueve nada, conteo intacto ---
        const jam = await evaluate(`(async () => {
          await new Promise(r => setTimeout(r, 350))
          __teleport(16, 8)
          __put(42, 8, 'piston')
          window.__mech.setAt(42, 8, { facing: 0 })
          __put(43, 8, 'cobblestone'); __put(44, 8, 'horno'); __put(45, 8, 'air')
          const before = __countRect(42, 46, 8, 8)
          __circ.set(42, 8, 15)
          await new Promise(r => setTimeout(r, 550))
          const after = __countRect(42, 46, 8, 8)
          const at = window.__mech.at(42, 8)
          __circ.set(42, 8, 0)
          // Cable en la línea: también inmóvil (§10).
          __put(47, 8, 'piston')
          window.__mech.setAt(47, 8, { facing: 0 })
          __put(48, 8, 'cable'); __put(49, 8, 'air')
          __circ.set(47, 8, 15)
          await new Promise(r => setTimeout(r, 500))
          const cableRes = { at48: __idAt(48, 8), at49: __idAt(49, 8), jammed: window.__mech.at(47, 8)?.jammed }
          __circ.set(47, 8, 0)
          return { before, after, at, cableRes }
        })()`)
        check('pistón con inmóvil (horno) en la línea: no empuja nada, conteo de bloques intacto, jammed',
            jam.at43 !== 'air' && jam.after?.horno === 1 && jam.after?.cobblestone === 1 &&
            JSON.stringify(jam.before) === JSON.stringify(jam.after) &&
            jam.at?.jammed === true && jam.at?.extended === false,
            JSON.stringify(jam))
        check('pistón con cable (inmóvil §10) en la línea: tampoco mueve',
            jam.cableRes.at48 === 'cable' && jam.cableRes.at49 === 'air' && jam.cableRes.jammed === true,
            JSON.stringify(jam.cableRes))

        // --- Plataforma transporta sin romper la posición ---
        const plat = await evaluate(`(async () => {
          await new Promise(r => setTimeout(r, 300))
          __put(52, 8, 'plataforma')
          window.__mech.setAt(52, 8, { facing: 0, origin: { x: 52, y: 8 } })
          __teleport(52.1, 9)
          await new Promise(r => setTimeout(r, 300))
          const y0 = __game.frame.player.position.y
          for (let tx = 52; tx <= 55; tx++) __circ.set(tx, 8, 15)
          let mid = null
          for (let i = 0; i < 14; i++) {
            await new Promise(r => setTimeout(r, 250))
            const at = window.__mech.at(__idAt(54, 8) === 'plataforma' ? 54 : 53, 8) ?? window.__mech.at(52, 8)
            mid = {
              px: __game.frame.player.position.x, py: __game.frame.player.position.y,
              tile: [52, 53, 54, 55].find(tx => __idAt(tx, 8) === 'plataforma') ?? null,
              off: [52, 53, 54, 55].map(tx => window.__mech.at(tx, 8)).find(a => a?.kind === 'platform')?.off ?? null,
            }
            void at
            if ((mid.off ?? 0) >= 2) break
          }
          for (let tx = 52; tx <= 55; tx++) __circ.set(tx, 8, 0)
          const backResult = { tileMid: mid?.tile, offMid: mid?.off, pxMid: mid?.px, pyMid: mid?.py, y0 }
          for (let i = 0; i < 16; i++) {
            await new Promise(r => setTimeout(r, 250))
            if (__idAt(52, 8) === 'plataforma') break
          }
          await new Promise(r => setTimeout(r, 300))
          return {
            ...backResult,
            tileEnd: [52, 53, 54, 55].find(tx => __idAt(tx, 8) === 'plataforma') ?? null,
            pxEnd: __game.frame.player.position.x, pyEnd: __game.frame.player.position.y,
          }
        })()`)
        check('plataforma: transporta al jugador apoyado (avanza este) sin perder el suelo y regresa al origen sin potencia',
            plat.offMid >= 2 && plat.tileMid >= 54 && plat.pxMid > 53.5 &&
            Math.abs(plat.pyMid - plat.y0) < 0.6 &&
            plat.tileEnd === 52 && plat.pxEnd < plat.pxMid - 1,
            JSON.stringify(plat))

        // --- Llave: rota facing y cicla cable ---
        const wrench = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(60, 8, 'piston')
          window.__mech.setAt(60, 8, { facing: 0 })
          const r1 = window.__mech.rotateAt(60, 8)
          const f1 = window.__mech.at(60, 8)?.facing
          const r2 = window.__mech.rotateAt(60, 8)
          const f2 = window.__mech.at(60, 8)?.facing
          __put(62, 8, 'cable')
          const c1 = window.__mech.rotateAt(62, 8); const id1 = __idAt(62, 8)
          const c2 = window.__mech.rotateAt(62, 8); const id2 = __idAt(62, 8)
          const c3 = window.__mech.rotateAt(62, 8); const id3 = __idAt(62, 8)
          return { r1, f1, r2, f2, c1, id1, c2, id2, c3, id3 }
        })()`)
        check('llave (rotateAt, misma ruta que el hook con llave en mano): rota facing 0→1→2 y cicla cable→h→v→x',
            wrench.r1 && wrench.f1 === 1 && wrench.r2 && wrench.f2 === 2 &&
            wrench.c1 && wrench.id1 === 'cable-h' && wrench.id2 === 'cable-v' && wrench.id3 === 'cable-x',
            JSON.stringify(wrench))

        // --- IV-C/1: ocupante puro de la celda destino ---
        const destBlocked = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(84, 8, 'piston')
          window.__mech.setAt(84, 8, { facing: 0 })
          __put(85, 8, 'cobblestone'); __put(86, 8, 'air'); __put(87, 8, 'cobblestone')
          const before = __countRect(84, 88, 8, 8)
          __teleport(86.1, 8)
          await new Promise(r => setTimeout(r, 250))
          __circ.set(84, 8, 15)
          await new Promise(r => setTimeout(r, 600))
          const res = { before, after: __countRect(84, 88, 8, 8), at: window.__mech.at(84, 8), px: __game.frame.player.position.x }
          __circ.set(84, 8, 0)
          return res
        })()`)
        check('IV-C/1 destino ocupado bloqueado: jugador solo en destino con pared detrás ⇒ jammed, nada se mueve',
            destBlocked.at?.jammed === true && destBlocked.at?.extended === false &&
            destBlocked.after?.cobblestone === 2 &&
            JSON.stringify(destBlocked.before) === JSON.stringify(destBlocked.after) &&
            destBlocked.px > 85.7 && destBlocked.px < 86.6,
            JSON.stringify(destBlocked))
        const destFree = await evaluate(`(async () => {
          __teleport(16, 8)
          __put(90, 8, 'piston')
          window.__mech.setAt(90, 8, { facing: 0 })
          __put(91, 8, 'cobblestone'); __put(92, 8, 'air'); __put(93, 8, 'air')
          __teleport(92.1, 8)
          await new Promise(r => setTimeout(r, 250))
          __circ.set(90, 8, 15)
          await new Promise(r => setTimeout(r, 550))
          const res = { at91: __idAt(91, 8), at92: __idAt(92, 8), px: __game.frame.player.position.x, at: window.__mech.at(90, 8) }
          __circ.set(90, 8, 0)
          return res
        })()`)
        check('IV-C/1 destino ocupado desplazable: empuja y el ocupante viaja +1',
            destFree.at92 === 'cobblestone' && destFree.at?.extended === true && destFree.px > 92.8 && destFree.px < 93.6,
            JSON.stringify(destFree))
        const destEntity = await evaluate(`(async () => {
          await new Promise(r => setTimeout(r, 300))
          __teleport(94, 8)
          __put(96, 8, 'piston')
          window.__mech.setAt(96, 8, { facing: 0 })
          __put(97, 8, 'cobblestone'); __put(98, 8, 'air'); __put(99, 8, 'cobblestone')
          const e = __game.shell.entities?.spawn?.('gallina', 98.1, 8)
          if (!e) return { spawned: false }
          e.behaviorState = { mode: 'idle', timer: 99 }
          __circ.set(96, 8, 15)
          await new Promise(r => setTimeout(r, 650))
          const res = { spawned: true, at97: __idAt(97, 8), at98: __idAt(98, 8), at: window.__mech.at(96, 8), ex: __game.shell.entities.get(e.uid)?.x ?? null }
          __circ.set(96, 8, 0)
          try { __game.shell.entities.despawn(e.uid) } catch {}
          return res
        })()`)
        check('IV-C/1 destino ocupado por entidad bloqueada: jammed sin mover el bloque',
            destEntity.spawned && destEntity.at97 === 'cobblestone' && destEntity.at98 === 'air' &&
            destEntity.at?.jammed === true && destEntity.at?.extended === false,
            JSON.stringify(destEntity))

        // --- IV-C/2: destino stateful nunca se sobrescribe ---
        const statefulDest = await evaluate(`(async () => {
          await new Promise(r => setTimeout(r, 300))
          __teleport(100, 8)
          __put(102, 8, 'piston')
          window.__mech.setAt(102, 8, { facing: 0 })
          __put(103, 8, 'cobblestone'); __put(104, 8, 'puerta-abierta')
          // manualOpen para que la propia puerta no se cierre sin señal
          // durante la espera (su host la cerraría legítimamente).
          window.__mech.setAt(104, 8, { manualOpen: true })
          await new Promise(r => setTimeout(r, 250))
          const beforeDoor = __countRect(102, 105, 8, 8)
          __circ.set(102, 8, 15)
          await new Promise(r => setTimeout(r, 550))
          const doorRes = { after: __countRect(102, 105, 8, 8), at: window.__mech.at(102, 8), id104: __idAt(104, 8) }
          __circ.set(102, 8, 0)
          __teleport(105, 8)
          __put(107, 8, 'piston')
          window.__mech.setAt(107, 8, { facing: 0 })
          __put(108, 8, 'cobblestone'); __put(109, 8, 'trigo-4')
          __circ.set(107, 8, 15)
          await new Promise(r => setTimeout(r, 550))
          const cropRes = { at108: __idAt(108, 8), at109: __idAt(109, 8), at: window.__mech.at(107, 8) }
          __circ.set(107, 8, 0)
          return { beforeDoor, doorRes, cropRes }
        })()`)
        check('IV-C/2 empujar contra puerta-abierta (stateful, destino): jammed, nada sobrescrito',
            statefulDest.doorRes.id104 === 'puerta-abierta' && statefulDest.doorRes.at?.jammed === true &&
            JSON.stringify(statefulDest.beforeDoor) === JSON.stringify(statefulDest.doorRes.after),
            JSON.stringify(statefulDest))
        check('IV-C/2 empujar contra trigo-4 maduro (cultivo stateful): jammed y el cultivo sigue ahí',
            statefulDest.cropRes.at109 === 'trigo-4' && statefulDest.cropRes.at108 === 'cobblestone' &&
            statefulDest.cropRes.at?.jammed === true,
            JSON.stringify(statefulDest.cropRes))

        // --- IV-C/3: setFacing re-ancla la plataforma ---
        const reanchorA = await evaluate(`(async () => {
          await new Promise(r => setTimeout(r, 300))
          __teleport(110, 8)
          __put(112, 8, 'plataforma')
          window.__mech.setAt(112, 8, { facing: 0, origin: { x: 112, y: 8 } })
          for (let tx = 112; tx <= 115; tx++) __circ.set(tx, 8, 15)
          let tile3 = null
          for (let i = 0; i < 24; i++) {
            await new Promise(r => setTimeout(r, 250))
            tile3 = [112, 113, 114, 115].find(tx => window.__mech.at(tx, 8)?.off === 3) ?? null
            if (tile3 != null) break
          }
          return { tile3, atRotOff: window.__mech.at(115, 8)?.off ?? null }
        })()`)
        const reanchor = await evaluate(`(async () => {
          window.__mech.setAt(115, 8, { facing: 2 })
          const afterSet = window.__mech.at(115, 8)
          for (let tx = 109; tx <= 115; tx++) __circ.set(tx, 8, 15)
          let tileEnd = null
          for (let i = 0; i < 24; i++) {
            await new Promise(r => setTimeout(r, 250))
            tileEnd = [109, 110, 111, 112, 113, 114, 115].find(tx => window.__mech.at(tx, 8)?.off === 3) ?? null
            if (tileEnd != null) break
          }
          const endAt = tileEnd != null ? window.__mech.at(tileEnd, 8) : null
          for (let tx = 109; tx <= 115; tx++) __circ.set(tx, 8, 0)
          return { originAfter: afterSet?.origin ?? null, offAfter: afterSet?.off ?? null, tileEnd, endOrigin: endAt?.origin ?? null }
        })()`)
        check('IV-C/3 plataforma: off=+3 → setAt facing contrario re-ancla (origen=115, off=0) y con potencia termina a 3 del nuevo origen (112), nunca a +6 (109)',
            reanchorA.tile3 === 115 && reanchorA.atRotOff === 3 &&
            reanchor.originAfter?.x === 115 && reanchor.offAfter === 0 &&
            reanchor.tileEnd === 112 && reanchor.endOrigin?.x === 115,
            JSON.stringify({ a: reanchorA, b: reanchor }))

        // --- IV-C/4: llave rota menú sin abrirlo; sin llave abre como siempre ---
        const llaveMenu = await evaluate(`(async () => {
          const inp = await import('/assets/js/inputs.js')
          const cam = __game.frame.camera
          const player = __game.frame.player
          try { __game.shell.furnace?.close?.() } catch {}
          __put(120, 8, 'horno')
          __put(119, 8, 'air'); __put(121, 8, 'air'); __put(120, 9, 'air')
          __teleport(118.4, 8)
          await new Promise(r => setTimeout(r, 400))
          const aim = window.__tileScreen(120, 8)
          inp.mouse.x = aim.x; inp.mouse.y = aim.y; inp.mouse.inside = true
          // La cámara puede seguir asentando tras __teleport: se espera a que
          // el puntero seleccione la tesela prevista antes de pulsar.
          await new Promise(r => { const t0 = performance.now(); const tick = () => {
            if ((cam.selected_tile.x === 120 && cam.selected_tile.y === 8) || performance.now() - t0 > 2500) return r(true)
            setTimeout(tick, 80)
          }; tick() })
          const sel = { x: cam.selected_tile.x, y: cam.selected_tile.y }
          player.inventory.add_item(__assets.ITEMS.llave, 1)
          let llaveEntry = null, trigoEntry = null
          for (const row of player.inventory.data ?? []) for (const e of row ?? []) {
            const id = e?.type?.id ?? e?.type?.name
            if (id === 'llave') llaveEntry = e
            if (id === 'trigo-4') trigoEntry = e
          }
          player.hand = llaveEntry
          // La hotbar resincroniza hand←slot seleccionado en cada draw
          // (antes del hook after): se pueblan todas las entradas con llave
          // para que cualquier resincronización mantenga la llave en mano.
          for (const row of player.inventory.data ?? []) for (const e of row ?? []) {
            e.type = __assets.ITEMS.llave; e.amount = Math.max(1, e.amount ?? 1)
          }
          const f0 = window.__mech.at(120, 8)?.facing ?? null
          inp.keys.mouseRight = true
          await new Promise(r => setTimeout(r, 450))
          inp.keys.mouseRight = false
          await new Promise(r => setTimeout(r, 200))
          const withLlave = { f0, facing: window.__mech.at(120, 8)?.facing ?? null, furnaceOpen: __game.shell.furnace.isOpen }
          // Sin llave: mano real (trigo) y mismo apunte ⇒ el menú abre.
          // (Se repuebla la bolsa de trigo para la misma resincronización.)
          for (const row of player.inventory.data ?? []) for (const e of row ?? []) {
            e.type = __assets.BLOCKS['trigo-4']; e.amount = Math.max(1, e.amount ?? 1)
          }
          player.hand = trigoEntry ?? player.hand
          inp.mouse.x = aim.x; inp.mouse.y = aim.y; inp.mouse.inside = true
          inp.keys.mouseRight = true
          const heldNow = player.hand?.type?.id ?? player.hand?.type?.name ?? null
          await new Promise(r => setTimeout(r, 450))
          inp.keys.mouseRight = false
          await new Promise(r => setTimeout(r, 200))
          const without = { heldNow, furnaceOpen: __game.shell.furnace.isOpen }
          try { __game.shell.furnace.close() } catch {}
          return { sel, withLlave, without }
        })()`)
        check('IV-C/4 llave sobre horno: apunte correcto, facing rota y furnace NO queda abierto tras el tick',
            llaveMenu.sel?.x === 120 && llaveMenu.sel?.y === 8 &&
            llaveMenu.withLlave.facing === ((llaveMenu.withLlave.f0 ?? 0) + 1) % 4 &&
            llaveMenu.withLlave.furnaceOpen === false,
            JSON.stringify(llaveMenu))
        check('IV-C/4 regresión sin llave: mismo clic abre el horno como siempre',
            llaveMenu.without.furnaceOpen === true && llaveMenu.without.heldNow !== 'llave',
            JSON.stringify(llaveMenu.without))

        // --- Inspección defensiva + ComponentView ---
        const comp = await evaluate(`(async () => {
          __teleport(16, 8)
          const mech = window.__mech
          __put(64, 8, 'repetidor')
          __circ.configure(64, 8, { delay: 2 })
          const countsBefore = __countRect(63, 66, 8, 8)
          const opened = mech.openComponent(64, 8)
          const view = mech.componentView
          const state0 = view?.state?.() ?? null
          const sel = view?.selectValue?.(4)
          const delay = __circ.at(64, 8)?.delay ?? mech.getConfig(64, 8).delay
          const countsAfter = __countRect(63, 66, 8, 8)
          mech.closeComponent()
          __put(66, 8, 'temporizador')
          const opened2 = mech.openComponent(66, 8)
          const sel2 = view?.selectValue?.(9)
          const cyc = view?.cycle?.(1)
          const period = __circ.at(66, 8)?.period ?? mech.getConfig(66, 8).period
          mech.closeComponent()
          // Inspección: la facade circuits manda (stub).
          __circ.inspectOn = true
          const inspectVal = __game.shell.circuits.inspect()
          __circ.inspectOn = false
          return { opened, state0, sel, delay, countsBefore, countsAfter, opened2, sel2, cyc, period, inspectVal, glidesFn: typeof mech.glidesAt }
        })()`)
        check('ComponentView: abre para repetidor (stub delay 2→4) y temporizador (9→10) sin colocar bloques',
            comp.opened === true && comp.state0?.open === true && comp.state0?.value === 2 &&
            comp.sel === true && comp.delay === 4 &&
            JSON.stringify(comp.countsBefore) === JSON.stringify(comp.countsAfter) &&
            comp.opened2 === true && comp.period === 10,
            JSON.stringify(comp))
        check('inspección defensiva: circuits.inspect() responde y mech expone glidesAt para camera',
            comp.inspectVal === true && comp.glidesFn === 'function',
            JSON.stringify(comp))
        const powerIntoWins = await evaluate(`(() => {
          const orig = __circ.powerInto
          __circ.powerInto = (x, y) => (x === 64 && y === 8) ? 7 : 0
          const v = window.__mech.powerAt(64, 8)
          __circ.powerInto = orig
          return v
        })()`)
        check('powerInto manda sobre powerAt cuando la facade lo expone (semántica A)',
            powerIntoWins === 7, String(powerIntoWins))

        // --- Arte: todos los ids con entrada ---
        const art = await evaluate(`(() => {
          const B = window.__assets.BLOCKS, I = window.__assets.ITEMS, E = window.__assets.ENTITY_GRAPHICS
          const blockIds = ['cable','cable-h','cable-v','cable-x','palanca','boton','placa-presion',
            'fuente-senal','lampara-senal','lampara-senal-encendida','repetidor','inversor',
            'compuerta-and','compuerta-or','compuerta-xor','memoria-sr','contador','comparador',
            'temporizador','detector-flanco','sensor-jugador','sensor-criatura','sensor-luz',
            'sensor-hora','sensor-cultivo','sensor-inventario','sensor-horno','tolva','conducto',
            'clasificador','fabrica','segadora','puerta','puerta-abierta','piston',
            'piston-adhesivo','plataforma','cobre-mineral']
          const itemIds = ['cobre-crudo','lingote-cobre','llave','pure-papa']
          return {
            missingBlocks: blockIds.filter(id => !B[id]),
            missingItems: itemIds.filter(id => !I[id]),
            gallina3: E.gallina?.length, cerdo3: E.cerdo?.length,
            vaca3: E.vaca?.length, oveja3: E.oveja?.length, papaseta2: E.papaseta?.length,
          }
        })()`)
        check('arte: BLOCKS/ITEMS con entradas de todos los ids Etapa IV y 3er frame en 4 especies',
            art.missingBlocks.length === 0 && art.missingItems.length === 0 &&
            art.gallina3 === 3 && art.cerdo3 === 3 && art.vaca3 === 3 && art.oveja3 === 3 &&
            art.papaseta2 === 2,
            JSON.stringify(art))

        // --- Capturas: pistón extendido, plataforma, panel e inspección ---
        await evaluate(`(async () => {
          __put(23, 7, 'air'); __put(23, 8, 'air')
          __put(24, 8, 'piston'); window.__mech.setAt(24, 8, { facing: 0 })
          __put(25, 8, 'cobblestone'); __put(26, 8, 'air')
          __circ.set(24, 8, 15)
          await new Promise(r => setTimeout(r, 450))
          __teleport(26.1, 9)
          await new Promise(r => setTimeout(r, 300))
        })()`)
        await sleep(250)
        try { await shot(path.join(EVIDENCE, 'piston-extendido.png')) } catch {}
        await evaluate(`(async () => {
          __circ.set(24, 8, 0)
          __put(30, 8, 'plataforma')
          window.__mech.setAt(30, 8, { facing: 0, origin: { x: 30, y: 8 } })
          __teleport(30.1, 9)
          for (let tx = 30; tx <= 33; tx++) __circ.set(tx, 8, 15)
          await new Promise(r => setTimeout(r, 900))
        })()`)
        await sleep(250)
        try { await shot(path.join(EVIDENCE, 'plataforma.png')) } catch {}
        await evaluate(`(async () => {
          for (let tx = 30; tx <= 33; tx++) __circ.set(tx, 8, 0)
          __teleport(64, 9)
          window.__mech.openComponent(64, 8)
          await new Promise(r => setTimeout(r, 350))
        })()`)
        await sleep(250)
        try { await shot(path.join(EVIDENCE, 'componentview.png')) } catch {}
        await evaluate(`(async () => {
          window.__mech.closeComponent()
          __teleport(30, 8)
          __circ.set(30, 8, 0)
          __circ.inspectOn = true
          await new Promise(r => setTimeout(r, 300))
        })()`)
        await sleep(600)
        try { await shot(path.join(EVIDENCE, 'debug-inspect.png')) } catch {}
        await evaluate(`__circ.inspectOn = false`)

        // --- Los 8 demos arrancan y colocan sus mecanismos ---
        const DEMOS = [
            ['demo-puerta', c => c.puerta >= 1],
            ['demo-logica', c => c['compuerta-and'] >= 1 && c.temporizador >= 1],
            ['demo-almacen', c => c.tolva >= 1 && c.clasificador >= 1],
            ['demo-fundicion', c => c.horno >= 1 && c.tolva >= 1],
            ['demo-granja', c => c.segadora >= 1 && c['labrada-humeda'] >= 1],
            ['demo-programable', c => c['bloque-comandos'] >= 3],
            ['demo-mod', c => (c['prensa-patata'] >= 1) || (c['lampara-senal-encendida'] >= 1)],
            ['demo-contador', c => c.contador >= 1 && c['lampara-senal'] >= 1],
        ]
        for (const [demoId, expect] of DEMOS) {
            await navigate(BASE + 'game.html?world=' + demoId)
            await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 25000)
            const res = await evaluate(`(async () => {
              await (${installExpr})()
              const already = Boolean(__game.shell.demoWorlds)
              let installed = null
              if (!already) {
                const demoMod = await import('/assets/js/shell/demo-worlds.js')
                try { __game.shell.demoWorlds = demoMod.installDemoWorlds({ map: __game.frame.map, player: __game.frame.player, seed: '${demoId}', worldId: '${demoId}', mechanisms: window.__mech }) } catch (e) { return { error: String(e?.message ?? e) } }
                installed = __game.shell.demoWorlds
              }
              await new Promise(r => setTimeout(r, 500))
              return { already, installed: installed ? { id: installed.id, placed: installed.placed } : null, counts: __countRect(0, 34, 6, 13) }
            })()`)
            const counts = res?.counts ?? {}
            check(`demo ${demoId}: arranca sin error y coloca sus mecanismos (snapshot)`,
                !res?.error && expect(counts),
                JSON.stringify({ res: { already: res?.already, installed: res?.installed, counts } }).slice(0, 500))
            if (demoId === 'demo-puerta') {
                // IV-C/5: el bucle final de installDemoWorlds itera los pares
                // reales de put() y deja el estado en mechanisms.
                const st = await evaluate(`({ door: __mech.at(10, 7), piston: __mech.at(14, 7), platform: __mech.at(21, 7) })`)
                check('IV-C/5 demo-puerta: mechanisms refleja lo registrado (puerta, pistón facing este, plataforma)',
                    st.door?.kind === 'door' && st.piston?.facing === 0 && st.platform?.kind === 'platform',
                    JSON.stringify(st))
                await evaluate(`__teleport(9, 7)`)
                await sleep(600)
                try { await shot(path.join(EVIDENCE, 'demo-puerta.png')) } catch {}
            }
        }

        const doorDrop = await evaluate(`(async () => {
          const blocks = await import('/assets/js/game/blocks.js')
          const GA = await import('/assets/js/graphics/game_assets.js')
          const d = blocks.dropFor(GA.BLOCKS['puerta-abierta'])
          return d?.type?.name ?? d?.type?.id ?? null
        })()`)
        check('drop de puerta-abierta es el ítem puerta', doorDrop === 'puerta', String(doorDrop))

        const ev = getEvents()
        check('sin excepciones JS durante la sonda', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 3)))
    } finally {
        await close()
        await sleep(300)
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
    console.log(`RESULTADO mechanisms-probe: PASS=${pass} FAIL=${fail}`)
    if (fail)
        process.exitCode = 1
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
