"use strict"
// Frente B — sonda de subida de escaleras por entidades (Etapa V.5).
// Mide altura ganada por frame y exige continuidad (sin teletransportes).
import { launch, navigate, evaluate, waitFor, sleep, close, getEvents, shot, send } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8802').replace(/\/*$/, '')
const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail: String(detail) })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
// Bajo carga de otros frentes el timeout por defecto de cdp (15 s) es corto.
let __stage = 0
const page = async expr => {
  console.log('EVAL', ++__stage, expr.slice(0, 60).replace(/\n/g, ' '))
  const r = await send('Runtime.evaluate', {
    expression: expr, returnByValue: true, awaitPromise: true, userGesture: true,
  }, 60000)
  if (r.exceptionDetails)
    throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result?.value
}

await launch({ url: 'about:blank', width: 960, height: 540 })
try {
  await navigate(`${BASE}/game.html?world=demo-navegacion`)
  await waitFor('Boolean(window.__game?.shell?.npcs && window.__world?.map)', 25000)
  await sleep(600)

  const setup = await page(`(() => {
    const map = window.__game.shell.map
    const p = window.__world.player
    const ox = Math.floor(p.position.x), oy = Math.floor(p.position.y)
    const x = ox + 2
    // Reutiliza el bloque de escalera que el propio demo ya colocó: evita
    // un import dinámico (lento bajo carga) y garantiza el def correcto.
    let ladder = null
    for (let dx=-40; dx<55 && !ladder; dx++)
      for (let dy=-12; dy<8; dy++) {
        const b=map.getXY(ox+dx, oy+dy)
        if (b?.id === 'ladder') { ladder=b; break }
      }
    // Torre de escalera: peldaños en y..y+3, suelo en y+4 para coronar.
    for (let y = oy; y <= oy + 4; y++) window.__game.setSolid(x, y, false)
    for (let y = oy; y <= oy + 3; y++) map.set_map({x, y}, ladder, 'mod')
    window.__game.setSolid(x, oy + 4, true)
    const list = window.__game.shell.entities.list()
    const uid = list.find(e => e.typeId?.includes('patater') || e.data?.npc)?.uid
    window.__stUid = uid
    window.__stTarget = {x, y: oy + 3}
    return {ox, oy, x, uid, total:list.length, ladder:[0,1,2,3].map(d=>map.getXY(x,oy+d)?.id)}
  })()`)
  check('demo-navegacion: habitante y escalera de mano instalados',
    setup.uid != null && setup.ladder.every(id => id === 'ladder'), JSON.stringify(setup))

  // Un único viaje CDP: la página muestrea y devuelve la traza ella misma.
  const started = await page(`new Promise(resolve => {
    const ok = window.__game.shell.npcs.goto(window.__stUid, window.__stTarget.x, window.__stTarget.y)
    const inst = window.__game.shell.entities.get(window.__stUid)
    const trace = []
    const t0 = performance.now()
    const tick = () => {
      const e = window.__game.shell.entities.get(window.__stUid)
      if (e) trace.push({t:performance.now(), y:e.y, x:e.x, vy:e.vy,
        climbing:!!e.climbing, dir:e._climbDir??0, ground:e.on_ground,
        status:e.behaviorState?.nav?.status ?? null})
      if (performance.now() - t0 < 4500) setTimeout(tick, 60)
      else resolve({ok, y:inst?.y, target:window.__stTarget, trace})
    }
    setTimeout(tick, 60)
  })`)
  const { trace } = started
  const ys = trace.map(r => r.y)
  const climbs = trace.filter(r => r.climbing)
  const deltas = trace.slice(1).map((r,i) => Math.abs(r.y - trace[i].y))
  const gained = ys.length ? Math.max(...ys) - ys[0] : 0
  const maxStep = deltas.length ? Math.max(...deltas) : 0
  console.log('TRAZA', JSON.stringify({first:trace.slice(0,3), last:trace.slice(-4), activity: await page(`(() => window.__game.shell.npcs.activityOf(window.__stUid))()`)}))
  check('entidad sube la escalera (altura ganada > 1 tesela)', gained > 1,
    `gained=${gained.toFixed(2)} y0=${ys[0]?.toFixed(2)} maxY=${Math.max(...ys).toFixed(2)}`)
  check('sin teletransporte: ningún salto vertical > 0.5 tesela/frame', maxStep <= 0.5,
    `maxStep=${maxStep.toFixed(3)} muestras=${trace.length}`)
  check('la física suspende gravedad en la escalera (climbing + vy≈4)',
    climbs.length > 0 && climbs.some(r => r.vy > 3 && r.vy <= 4.01),
    `frames_climbing=${climbs.length} vy=${climbs.slice(0,5).map(r=>r.vy.toFixed(1)).join(',')}`)

  const errs = getEvents().exception
  check('sin excepciones de página', errs.length === 0, errs.slice(0,2).map(e=>e.text).join(' | '))
  const ok = results.filter(r => r.pass).length
  console.log(`\n${ok}/${results.length} PASS`)
  if (ok !== results.length) process.exitCode = 1
} catch (err) {
  console.error('FALLO:', err.stack ?? err.message)
  process.exitCode = 1
} finally {
  await close()
}
