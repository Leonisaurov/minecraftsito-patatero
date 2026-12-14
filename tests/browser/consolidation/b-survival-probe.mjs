"use strict"
// Frente B — partida de referencia de equilibrio (Etapa V.5): drenaje de
// hambre, valores de alimento, daño por hambre y duración de la barra.
// Sin comandos de consola: la simulación corre con sus reglas normales.
import { launch, navigate, evaluate, waitFor, sleep, close, getEvents } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8802').replace(/\/*$/, '')
const SECONDS = Number(process.env.B_SECONDS ?? 45)
const results = []
const check = (n,p,d='') => { results.push({n,p:!!p}); console.log(`${p?'PASS':'FAIL'} ${n}${d?' — '+d:''}`) }
const page = e => evaluate(e)
await launch({ url:'about:blank', width:960, height:540 })
try {
  await navigate(`${BASE}/game.html?world=debug`)
  await waitFor('Boolean(window.__game?.shell?.survival)', 25000)
  await sleep(400)
  const cfg = await page(`(() => {
    const s=window.__game.shell.survival
    return {mode:s.mode, health:s.health, hunger:s.hunger,
      foods:[...s.foods.entries()].map(([k,v])=>[k,v]), rules:s.rules}
  })()`)
  const t0 = await page(`(() => ({t:performance.now(),h:__game.shell.survival.hunger,
    hp:__game.shell.survival.health, dur:JSON.parse(localStorage.getItem('mcp.world.inventory.debug')||'{}')?.durability??null}))()`)
  // 45 s de partida real, moviéndose en corredor despejado.
  await page(`document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',key:'d',bubbles:true}))`)
  await sleep(SECONDS*1000)
  await page(`document.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyD',key:'d',bubbles:true}))`)
  const t1 = await page(`(() => ({t:performance.now(),h:__game.shell.survival.hunger,
    hp:__game.shell.survival.health, pos:__game.snapshot().player}))()`)
  const dt=(t1.t-t0.t)/1000, drain=(t0.h-t1.h)/dt
  console.log('MEDICIÓN', JSON.stringify({dt:+dt.toFixed(1), hunger0:t0.h, hunger1:t1.h,
    drainPerSec:+drain.toFixed(4), health0:t0.hp, health1:t1.hp, foods:cfg.foods}))
  check('hambre drena ~0.02/s: 20 puntos duran ~16 min de juego',
    drain > 0.008 && drain < 0.035, `drain=${drain.toFixed(4)}/sbarra=${(20/drain/60).toFixed(1)}min`)
  check('sin daño por hambre en la ventana medida', t1.hp >= t0.hp,
    `${t0.hp} -> ${t1.hp}`)
  check('modo supervivencia por defecto', cfg.mode==='survival', cfg.mode)
  const errs = getEvents().exception
  check('sin excepciones de página', errs.length===0, errs.slice(0,2).map(e=>e.text).join(' | '))
  const ok=results.filter(r=>r.p).length
  console.log(`\n${ok}/${results.length} PASS`)
  if(ok!==results.length) process.exitCode=1
} catch(err) { console.error('FALLO:',err.stack??err.message); process.exitCode=1 }
finally { await close() }
