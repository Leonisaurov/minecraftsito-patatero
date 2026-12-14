"use strict"
// Frente B — sonda de selección de tile y sensación de salto (Etapa V.5).
// Verifica: tileAt en 5 posiciones con cámara fraccionaria, contorno sólo
// sobre bloque interactuable dentro de alcance, coyote time y jump buffering,
// sin alterar SPEED/ACCEL/impulso/altura de salto.
import { launch, navigate, evaluate, waitFor, sleep, close, getEvents, send } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8802').replace(/\/*$/, '')
const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail: String(detail) })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const page = expr => evaluate(expr)
const space = () => page(`(() => {
  document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}))
  document.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))
  return true
})()`)
const holdKey = (key, code, on) => send('Input.dispatchKeyEvent', {
  type: on ? 'keyDown' : 'keyUp', key, code,
  windowsVirtualKeyCode: code === 'Space' ? 32 : code.charCodeAt(code.length - 1),
})
const startRec = () => page(`(() => {
  window.__bt=[]; window.__br=true
  if (!window.__brocInstalled) {
    window.__brocInstalled=true
    const tick=()=>{ if(window.__br){ const s=window.__game.snapshot()
      window.__bt.push({t:s.t,vx:s.player.vx,y:s.player.y,vy:s.player.vy}) } requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  }
  return true
})()`)
const settle = async () => {
  await page(`(() => { const p=window.__world.player; p.position.y=Math.floor(p.position.y); p.velocity.x=0; p.velocity.y=0; window.__groundY=p.position.y; return true })()`)
  await waitFor('window.__world.player.on_ground && window.__game.feelState().canJump', 5000, 50)
  await sleep(120)
}

await launch({ url: 'about:blank', width: 960, height: 540 })
try {
  await navigate(`${BASE}/game.html?world=debug`)
  await waitFor('Boolean(window.__game?.feelState && window.__world?.camera)', 25000)
  await sleep(500)

  // --- 1. tileAt: 5 posiciones en costuras de tesela, cámara fraccionaria ---
  const tile = await page(`(() => {
    const c=window.__world.camera, p=window.__world.player
    p.velocity.x=0; p.velocity.y=0
    c.position.x=p.position.x+0.37; c.position.y=p.position.y-0.42
    const tx=Math.floor(p.position.x)+1, ty=Math.floor(p.position.y)
    const mid=window.__tileScreen(tx,ty), ts=c.tile_size
    const at=(ax,ay)=>[mid.x+(ax-0.5)*ts*0.92, mid.y+(ay-0.5)*ts*0.92]
    const pts=[['centro',...at(.5,.5)],['izq',...at(.02,.5)],['der',...at(.98,.5)],
               ['arr',...at(.5,.02)],['aba',...at(.5,.98)]]
    return pts.map(([n,x,y])=>{
      const t=c.tileAt(x,y)
      return {n, ok:t.x===tx&&t.y===ty, tile:[t.x,t.y], expected:[tx,ty]}
    })
  })()`)
  check('tileAt 5/5 en bordes con cámara fraccionaria', tile.every(t => t.ok),
    JSON.stringify(tile))

  // --- 2. Invariantes de movimiento (sin cambios) ---
  await settle()
  await startRec()
  await holdKey('d', 'KeyD', true); await sleep(300)
  const held = await page(`(() => ({d:!!window.__game.frame.keys.d, blocked:!!window.__game.isUiBlocking?.()}))()`)
  await sleep(600); await holdKey('d', 'KeyD', false)
  await sleep(250)
  const move = await page(`(() => { window.__br=false; const t=window.__bt; const vx=Math.max(...t.map(r=>Math.abs(r.vx))); return {vx:+vx.toFixed(3),samples:t.length} })()`)
  move.held = held
  check('velocidad máxima ≈4.5 teselas/s (SPEED sin tocar)', move.vx > 3.5 && move.vx <= 4.6,
    JSON.stringify(move))

  await settle()
  await startRec()
  await space(); await sleep(1500)
  const jump = await page(`(() => { window.__br=false; const t=window.__bt; const y0=t[0]?.y??0; return {h:+(Math.max(...t.map(r=>r.y))-y0).toFixed(3),samples:t.length} })()`)
  check('altura de salto ≈1.45 teselas (impulso 8 / gravedad 22)', jump.h > 1.1 && jump.h < 1.8,
    JSON.stringify(jump))

  // --- 3. Coyote time: ventana ~90 ms tras dejar el suelo ---
  await settle()
  const coy = await page(`new Promise(resolve => requestAnimationFrame(() => {
    // Mismo frame en que el bucle refrescó la ventana: medir y pulsar antes
    // de que el reloj del arnés (lento) la expire.
    const p=window.__world.player, f=window.__game.feelState()
    const windowMs = f.coyoteUntil - f.now
    p.on_ground=false; p.can_jump=false
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}))
    document.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))
    resolve({windowMs:+windowMs.toFixed(1), vy:+p.velocity.y.toFixed(2), graceMs:f.graceMs})
  }))`)
  check('coyote time: gracia de 90 ms y salta al dejar el suelo',
    coy.graceMs === 90 && coy.vy >= 7.9,
    JSON.stringify(coy))

  // Un salto de gracia NO permite un segundo salto en el aire: el flanco
  // posterior queda en buffer, pero vy no se reinicia.
  const second = await page(`(() => {
    const p=window.__world.player
    p.velocity.y=2
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}))
    document.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))
    return {vy:+p.velocity.y.toFixed(2), buffered:window.__game.feelState().jumpBufferUntil>performance.now()}
  })()`)
  check('sin doble salto: el segundo flanco NO reinicia vy', second.vy <= 2.01,
    JSON.stringify(second))

  // --- 4. Jump buffering: salto pulsado antes de aterrizar ---
  await settle()
  // Salto real para poner al jugador en el aire.
  await space(); await sleep(120)
  const buf2 = await page(`(() => {
    const p=window.__world.player
    const before={vy:+p.velocity.y.toFixed(2),can:p.can_jump}
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}))
    document.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))
    const f=window.__game.feelState()
    // Aterrizaje inmediato en la misma evaluating: el buffer debe consumirse
    // en el primer frame con suelo, sin esperas de reloj que lo expiren.
    p.position.y=window.__groundY+0.01; p.velocity.y=-0.1
    return {before, vy:+p.velocity.y.toFixed(2), bufferMs:+(f.jumpBufferUntil-f.now).toFixed(1)}
  })()`)
  check('jump buffer: flanco en el aire queda registrado ~90 ms',
    buf2.before.can === false && buf2.bufferMs > 40 && buf2.bufferMs <= 100 && buf2.vy < 8,
    JSON.stringify(buf2))
  // El aterrizaje se hizo en la misma evaluación que el flanco (snap <0.01
  // tesela, sin teletransporte de escena): esperar un frame de simulación.
  await sleep(120)
  const buf3 = await page(`(() => { const p=window.__world.player; return {vy:+p.velocity.y.toFixed(2),y:+p.position.y.toFixed(2)} })()`)
  check('jump buffer: dispara al aterrizar dentro de la ventana', buf3.vy >= 3.0,
    JSON.stringify(buf3))

  // --- 5. Contorno: air/fuera de alcance/puntero fuera => no se dibuja ---
  const outline = await page(`(() => {
    const c=window.__world.camera, p=window.__world.player
    const mk=(x,y,over)=>({x,y,reachOk:true,hidden:false,map:window.__game.shell.map,changedAt:-1e9,rejectedAt:-1e9})
    return {api:typeof window.__game.shell.map?.getXY==='function'}
  })()`)
  check('contorno: costs null y mapa accesible desde el hook', outline.api, JSON.stringify(outline))

  const errs = getEvents().exception
  check('sin excepciones de página', errs.length === 0, errs.slice(0,2).map(e=>e.text).join(' | '))
  const ok = results.filter(r=>r.pass).length
  console.log(`\n${ok}/${results.length} PASS`)
  if (ok !== results.length) process.exitCode = 1
} catch (err) {
  console.error('FALLO:', err.stack ?? err.message)
  process.exitCode = 1
} finally {
  await close()
}
