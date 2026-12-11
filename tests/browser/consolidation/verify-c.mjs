"use strict"
// Verificación Agente C: held, X de menús, fugas de input, multitáctil, arte.
// Uso: node verify.mjs  (servidor del worktree en :8913 levantado aparte)
import { launch, evaluate, navigate, waitFor, sleep, send, shot, click, close, getEvents } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const OUT = new URL('../../results/c', import.meta.url).pathname
const results = []
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail: String(detail) })
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const keyTap = async (key, code, vk, modifiers = 0) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers, ...(key.length === 1 ? { text: key } : {}) })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers })
}
const touch = async (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts })
const pt = (id, x, y) => ({ id, x: Math.round(x), y: Math.round(y), radiusX: 10, radiusY: 10 })

async function main() {
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  try {
    await navigate(BASE + 'game.html?world=debug&touch=1')
    await waitFor('Boolean(window.__game && window.__game.snapshot)', 20000)
    await sleep(1200)

    // ---------- held.js ----------
    const held = await evaluate(`(async () => {
      const m = await import('/assets/js/game/held.js')
      const t = id => m.heldViewFor({ id })
      const ov = m.heldViewFor({ id: 'tronco', hand: { angleDeg: -90, length: 0.9 } })
      const swingMid = m.swingAngleAt(1000, 1130), swingOut = m.swingAngleAt(1000, 2000)
      return { stick: t('stick'), tronco: t('tronco'), pico: t('pico'), picoPiedra: t('pico-piedra'),
        pala: t('pala'), hacha: t('hacha'), espada: t('espada'), carbon: t('carbon'),
        emp: t('empanadillas'), trigo: t('trigo-4'), ov, swingMid, swingOut,
        entry: m.heldViewFor({ type: { id: 'pico' }, amount: 2 }).kind }
    })()`)
    check('held stick=long', held.stick.kind === 'long' && held.stick.length === 0.52 && held.stick.width === 0.52 && held.stick.angleDeg === 0 && held.stick.gripX === 0.78, JSON.stringify(held.stick))
    check('held tronco=block', held.tronco.kind === 'block' && held.tronco.length === 0.34, JSON.stringify(held.tronco))
    check('held pico/pico-piedra/pala/hacha/espada=long', [held.pico, held.picoPiedra, held.pala, held.hacha, held.espada].every(v => v.kind === 'long'))
    check('held empanadillas/carbon/trigo=small', [held.emp, held.carbon, held.trigo].every(v => v.kind === 'small' && v.length === 0.24))
    check('held override .hand manda', held.ov.angleDeg === -90 && held.ov.length === 0.9 && held.ov.kind === 'block', JSON.stringify(held.ov))
    check('held swing senoidal', held.swingMid < -70 && held.swingMid > -75.01 && held.swingOut === 0, `mid=${held.swingMid} out=${held.swingOut}`)
    check('held desenvuelve entrada de bolsa', held.entry === 'long')

    // ---------- botón virtual no mueve la mira ----------
    const virt = await evaluate(`(async () => {
      const inp = await import('/assets/js/inputs.js')
      inp.mouse.x = 333; inp.mouse.y = 222
      inp.setVirtualButton('right', true)
      const during = { right: inp.keys.mouseRight, x: inp.mouse.x, y: inp.mouse.y }
      inp.setVirtualButton('right', false)
      const after = { right: inp.keys.mouseRight, x: inp.mouse.x, y: inp.mouse.y }
      inp.setVirtualButton('left', true)
      const left = { left: inp.keys.mouseLeft, x: inp.mouse.x }
      inp.clearVirtualButtons()
      return { during, after, left, cleared: inp.keys.mouseLeft }
    })()`)
    check('setVirtualButton right sin tocar mouse.x/y', virt.during.right === true && virt.during.x === 333 && virt.during.y === 222 && virt.after.right === false)
    check('setVirtualButton left + clearVirtualButtons', virt.left.left === true && virt.left.x === 333 && virt.cleared === false, JSON.stringify(virt))

    // ---------- inventario: slot no cierra, X cierra, fuera cierra ----------
    const invInfo = () => evaluate(`(() => {
      const main = window.__world.player.inventory.main
      const c = main.closeButton
      const s0 = main.slots[0].slot
      return { open: window.__world.player.is_inventory_open,
        close: { x: c.position.x + c.size.x / 2, y: c.position.y + c.size.y / 2, w: c.size.x, h: c.size.y, ctor: c.constructor.name },
        slot: { x: s0.position.x + s0.size.x / 2, y: s0.position.y + s0.size.y / 2 } }
    })()`)
    await keyTap('e', 'KeyE', 69); await sleep(400)
    let ii = await invInfo()
    check('inventario abre con E y X es CloseButton ≥30', ii.open === true && ii.close.ctor === 'CloseButton' && ii.close.w >= 30, JSON.stringify(ii.close))
    await shot(`${OUT}/despues-inventario-x.png`)
    await click(ii.slot.x, ii.slot.y); await sleep(300)
    ii = await invInfo()
    check('clic en slot NO cierra el inventario', ii.open === true, `open=${ii.open}`)
    await click(ii.close.x, ii.close.y); await sleep(300)
    ii = await invInfo()
    check('clic en X cierra el inventario', ii.open === false, `open=${ii.open}`)
    await keyTap('e', 'KeyE', 69); await sleep(400)
    await click(12, 12); await sleep(300)
    ii = await invInfo()
    check('clic fuera del panel cierra el inventario', ii.open === false, `open=${ii.open}`)

    // ---------- creativo: X nueva ----------
    await keyTap('e', 'KeyE', 69, 2); await sleep(600) // Ctrl+E
    const cre = await evaluate(`(() => {
      const panel = window.__game.shell.creative.panel
      const close = panel.views.find(v => v.constructor.name === 'CloseButton')
      return { open: window.__game.shell.creative.isOpen,
        close: close ? { x: close.position.x + close.size.x / 2, y: close.position.y + close.size.y / 2, w: close.size.x, h: close.size.y } : null }
    })()`)
    check('creativo abre con Ctrl+E y X cuadrada ≥30', cre.open === true && cre.close && cre.close.w >= 30 && Math.abs(cre.close.w - cre.close.h) < 0.01, JSON.stringify(cre))
    await shot(`${OUT}/despues-creativo-x.png`)
    if (cre.close) { await click(cre.close.x, cre.close.y); await sleep(400) }
    const cre2 = await evaluate(`window.__game.shell.creative.isOpen`)
    check('X del creativo cierra', cre2 === false, `isOpen=${cre2}`)

    // ---------- horno: X nueva + cluster oculto ----------
    const hornoCoord = await evaluate(`(() => {
      const map = window.__game.shell.map
      for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) {
        const b = map.getXY ? map.getXY(x, y) : map.get({ x, y })
        const id = b?.id ?? b?.name
        if (id === 'horno') return { x, y }
      }
      return null
    })()`)
    check('horno localizado en debug', !!hornoCoord, JSON.stringify(hornoCoord))
    await evaluate(`window.__game.shell.furnace.open(${hornoCoord.x}, ${hornoCoord.y})`)
    await sleep(600)
    const furn = await evaluate(`(() => {
      const v = window.__game.shell.furnace.view
      const root = document.querySelector('#mcp-touch-controls')
      return { open: v.isOpen, ctor: v.closeButton.constructor.name,
        close: { x: v.closeButton.position.x + v.closeButton.size.x / 2, y: v.closeButton.position.y + v.closeButton.size.y / 2, w: v.closeButton.size.x, h: v.closeButton.size.y },
        blockedClass: root?.classList.contains('mcp-touch-blocked'),
        vis: root ? getComputedStyle(root).visibility : null }
    })()`)
    check('horno abre con CloseButton ≥30', furn.open === true && furn.ctor === 'CloseButton' && furn.close.w >= 30, JSON.stringify(furn))
    check('cluster táctil oculto con horno abierto', furn.blockedClass === true && furn.vis === 'hidden', JSON.stringify(furn))
    await shot(`${OUT}/despues-horno-x.png`)
    await click(furn.close.x, furn.close.y); await sleep(400)
    const furn2 = await evaluate(`window.__game.shell.furnace.isOpen`)
    check('X del horno cierra', furn2 === false, `isOpen=${furn2}`)
    await sleep(300)

    // ---------- apuntado con dueño (2 dedos) ----------
    const mouseNow = () => evaluate(`(async () => { const i = await import('/assets/js/inputs.js'); return { x: i.mouse.x, y: i.mouse.y } })()`)
    await touch('touchStart', [pt(1, 400, 300)]); await sleep(250)
    const m1 = await mouseNow()
    await touch('touchStart', [pt(1, 400, 300), pt(2, 900, 200)]); await sleep(150)
    await touch('touchMove', [pt(1, 400, 300), pt(2, 200, 520)]); await sleep(250)
    const m2 = await mouseNow()
    check('dueño de apuntado: 2º dedo no mueve la mira', Math.abs(m1.x - 400) < 30 && Math.abs(m2.x - m1.x) < 30 && Math.abs(m2.y - m1.y) < 30, `m1=${JSON.stringify(m1)} m2=${JSON.stringify(m2)}`)
    await touch('touchEnd', [pt(1, 400, 300)]); await sleep(200)
    await touch('touchMove', [pt(2, 250, 520)]); await sleep(250)
    const m3 = await mouseNow()
    check('al soltar el dueño, el 2º dedo apunta', Math.abs(m3.x - 250) < 40 && Math.abs(m3.y - 520) < 40, JSON.stringify(m3))
    await touch('touchEnd', [pt(2, 250, 520)]); await sleep(200)

    // ---------- COLOCAR virtual (sin teletransportar la mira) ----------
    const colBtn = await evaluate(`(() => { const b = document.querySelector('[data-action="interact"]'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await mouseNow()
    const beforeCol = await evaluate(`(async () => { const i = await import('/assets/js/inputs.js'); i.mouse.x = 4321 % 1280; i.mouse.y = 123; return { x: i.mouse.x, y: i.mouse.y } })()`)
    await touch('touchStart', [pt(3, colBtn.x, colBtn.y)]); await sleep(300)
    const duringCol = await evaluate(`(async () => { const i = await import('/assets/js/inputs.js'); return { right: i.keys.mouseRight, x: i.mouse.x, y: i.mouse.y } })()`)
    await touch('touchEnd', [pt(3, colBtn.x, colBtn.y)]); await sleep(250)
    const afterCol = await evaluate(`(async () => { const i = await import('/assets/js/inputs.js'); return { right: i.keys.mouseRight } })()`)
    check('COLOCAR fija mouseRight sin mover la mira', duringCol.right === true && Math.abs(duringCol.x - beforeCol.x) < 1 && afterCol.right === false, `before=${JSON.stringify(beforeCol)} during=${JSON.stringify(duringCol)} after=${JSON.stringify(afterCol)}`)

    // ---------- multitáctil 3 punteros: stick 50% + apuntado + MINAR ----------
    const geo = await evaluate(`(() => {
      const base = document.querySelector('.mcp-stick-base').getBoundingClientRect()
      const atk = document.querySelector('[data-action="attack"]').getBoundingClientRect()
      return { stickCx: base.x + base.width / 2, stickCy: base.y + base.height / 2, radius: base.width / 2,
        atkX: atk.x + atk.width / 2, atkY: atk.y + atk.height / 2 }
    })()`)
    // El horno del mundo debug ocupa el tile de spawn: se desplaza al jugador
    // a suelo plano para que el avance con el stick no choque con él.
    await evaluate(`(() => { const p = window.__world.player; p.position.x += 6; p.velocity.x = 0; return p.position.x })()`)
    await sleep(400)
    const snap0 = await evaluate(`window.__game.snapshot()`)
    // Dedos secuenciales, como en uno real: stick, luego apuntado, luego MINAR.
    await touch('touchStart', [pt(11, geo.stickCx, geo.stickCy)])
    await sleep(200)
    await touch('touchMove', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy)])
    await sleep(200)
    await touch('touchStart', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy), pt(12, 500, 320)])
    await sleep(200)
    await touch('touchMove', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy), pt(12, 660, 320)])
    await sleep(200)
    await touch('touchStart', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy), pt(12, 660, 320), pt(13, geo.atkX, geo.atkY)])
    await sleep(700)
    const axis = await evaluate(`(async () => { const c = await import('/assets/js/shell/controls.js'); return { dead: c.STICK_DEADZONE, x: c.axisX() } })()`)
    const snap1 = await evaluate(`window.__game.snapshot()`)
    await shot(`${OUT}/despues-multitactil.png`)
    await touch('touchMove', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy), pt(12, 760, 320), pt(13, geo.atkX, geo.atkY)])
    await sleep(400)
    const snap2 = await evaluate(`window.__game.snapshot()`)
    await touch('touchEnd', [pt(11, geo.stickCx + geo.radius * 0.5, geo.stickCy), pt(12, 760, 320), pt(13, geo.atkX, geo.atkY)])
    await sleep(300)
    // Cons2: una sola curva (dz 0.18, ^1.6): al 50% del recorrido la salida
    // es 0.2219 por diseño, no ~0.5. El rango sigue siendo analógico.
    check('axisX al 50% del stick es analógico (curva unica, 0.15..0.3)', Math.abs(axis.x) >= 0.15 && Math.abs(axis.x) <= 0.3, `axisX=${axis.x} deadzone=${axis.dead}`)
    check('3 punteros: el jugador se mueve con el stick', snap1.player.x > snap0.player.x + 0.05, `x ${snap0.player.x} -> ${snap1.player.x}`)
    check('3 punteros: selected_tile sigue al dedo de apuntado', (snap2.selected.x !== snap1.selected.x || snap2.selected.y !== snap1.selected.y), `sel ${JSON.stringify(snap1.selected)} -> ${JSON.stringify(snap2.selected)}`)

    // ---------- fuga 1 (escritorio): rearmado = integración (orquestador) ----------
    // Control primero (sin menú el tile SÍ se rompe: el test es sensible);
    // después la secuencia de la fuga. En este worktree game.js aún no tiene
    // el rearmado, así que el FAIL de abajo es el conocido de integración.
    const blockAt = (x, y) => evaluate(`(() => { const m = window.__game.shell.map; const b = m.getXY(${x},${y}); return b?.id ?? b?.name ?? null })()`)
    const spot = await evaluate(`(() => {
      const cam = window.__game.shell.camera, map = window.__game.shell.map, p = window.__game.snapshot().player
      for (let my = 80; my < 700; my += 6) for (let mx = 80; mx < 1200; mx += 6) {
        const t = cam.tileAt(mx, my)
        if (Math.abs(t.x - p.x) > 2 || Math.abs(t.y - p.y) > 2) continue
        const b = map.getXY(t.x, t.y); const id = b?.id ?? b?.name
        if (id === 'pasto') return { x: t.x, y: t.y, mx, my }
      } return null })()`)
    let controlResult = 'sin-spot', fugaResult = 'sin-spot'
    if (spot) {
      await evaluate(`window.__game.setSolid(${spot.x}, ${spot.y}, true)`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.mx, y: spot.my, button: 'none' })
      await sleep(200)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: spot.mx, y: spot.my, button: 'left', buttons: 1, clickCount: 1 })
      // Polling en vez de sleep fijo: con dt clampado y CPU cargada el tiempo
      // de juego avanza más lento que el reloj real.
      for (let i = 0; i < 40; i++) {
        await sleep(150)
        controlResult = await blockAt(spot.x, spot.y)
        if (controlResult === 'air') break
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: spot.mx, y: spot.my, button: 'left', buttons: 0 })
      await sleep(200)
      // Fuga: recolocar, mantener en aire, abrir, mover al tile, cerrar sin soltar.
      await evaluate(`window.__game.setSolid(${spot.x}, ${spot.y}, true)`)
      const airSpot = await evaluate(`(() => {
        const cam = window.__game.shell.camera, map = window.__game.shell.map, p = window.__game.snapshot().player
        for (let my = 80; my < 700; my += 6) for (let mx = 80; mx < 1200; mx += 6) {
          const t = cam.tileAt(mx, my)
          if (Math.abs(t.x - p.x) > 2 || Math.abs(t.y - p.y) > 2) continue
          if (t.x === ${spot.x} && t.y === ${spot.y}) continue
          const b = map.getXY(t.x, t.y); const id = b?.id ?? b?.name
          if (id === 'air' || id == null) return { mx, my }
        } return null })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: airSpot.mx, y: airSpot.my, button: 'none' })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: airSpot.mx, y: airSpot.my, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(250)
      await keyTap('e', 'KeyE', 69); await sleep(350)
      // Recalcular las coordenadas del tile con la cámara YA en su sitio
      // (la posición siguió al jugador entre la búsqueda y este momento).
      const spotNow = await evaluate(`(() => {
        const cam = window.__game.shell.camera
        for (let my = 40; my < 700; my += 4) for (let mx = 40; mx < 1240; mx += 4) {
          const t = cam.tileAt(mx, my)
          if (t.x === ${spot.x} && t.y === ${spot.y}) return { mx, my }
        } return null })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spotNow.mx, y: spotNow.my, button: 'left', buttons: 1 })
      await sleep(250)
      spot.selectedWhileOpen = await evaluate(`window.__game.snapshot().selected`)
      await keyTap('e', 'KeyE', 69); await sleep(700)
      fugaResult = await blockAt(spot.x, spot.y)
      spot.afterClose = await evaluate(`(async () => { const i = await import('/assets/js/inputs.js'); const cam = window.__game.shell.camera; return { mouseLeft: i.keys.mouseLeft, mouse: { x: i.mouse.x, y: i.mouse.y }, selected: window.__game.snapshot().selected, overUi: cam.uiAt({ x: i.mouse.x, y: i.mouse.y }), spotNow: ${JSON.stringify(spotNow)} } })()`)
      await shot(`${OUT}/fuga1-despues-cerrar.png`)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: spot.mx, y: spot.my, button: 'left', buttons: 0 })
      await sleep(200)
    }
    check('control fuga1: sin menú el tile sí se rompe', controlResult === 'air', `control=${controlResult} spot=${JSON.stringify(spot)}`)
    check('FUGA1 escritorio: no reanudar al cerrar sin soltar (integración orquestador)', fugaResult === 'tierra', `fuga=${fugaResult} spot=${JSON.stringify(spot)}`)
    results[results.length - 1].known = true

    // ---------- fuga táctil: MINAR retenido + menú abierto -> guard suelta ----------
    const atkBtn = await evaluate(`(() => { const b = document.querySelector('[data-action="attack"]'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await touch('touchStart', [pt(21, atkBtn.x, atkBtn.y)]); await sleep(350)
    const heldAtk = await evaluate(`(async () => { const c = await import('/assets/js/shell/controls.js'); const i = await import('/assets/js/inputs.js'); return { held: c.is_pressed('f'), key: !!i.keys.f } })()`)
    await keyTap('e', 'KeyE', 69); await sleep(500) // inventario abierto con MINAR retenido
    const relAtk = await evaluate(`(async () => { const c = await import('/assets/js/shell/controls.js'); const i = await import('/assets/js/inputs.js'); return { held: c.is_pressed('f'), key: !!i.keys.f, open: window.__world.player.is_inventory_open } })()`)
    await touch('touchEnd', [pt(21, atkBtn.x, atkBtn.y)]); await sleep(200)
    await keyTap('e', 'KeyE', 69); await sleep(300)
    check('FUGA táctil: abrir menú suelta MINAR retenido', heldAtk.held === true && relAtk.open === true && relAtk.held === false && relAtk.key === false, `held=${JSON.stringify(heldAtk)} rel=${JSON.stringify(relAtk)}`)

    // ---------- hoja de contacto de texturas nuevas ----------
    await evaluate(`(() => {
      const names = ['cofre', 'bloque-comandos', 'pico', 'pico-piedra', 'pala', 'hacha', 'carbon', 'espada', 'crosshair']
      const div = document.createElement('div')
      div.id = 'contact-sheet'
      div.style.cssText = 'position:fixed;inset:0;background:#202020;color:#fff;font:16px sans-serif;z-index:999;overflow:auto;padding:16px'
      div.innerHTML = '<h1>Texturas nuevas (x8)</h1>' + names.map(n =>
        '<figure style="display:inline-block;margin:8px;text-align:center"><img src="/assets/images/' + n + '.png" style="width:160px;height:160px;image-rendering:pixelated;background:#888"><figcaption>' + n + '</figcaption></figure>').join('')
      document.body.appendChild(div)
      return true
    })()`)
    await sleep(1200)
    await shot(`${OUT}/despues-contacto-texturas.png`)
    const ev = getEvents()
    check('sin excepciones JS durante la verificación', ev.exception.length === 0, `excepciones=${ev.exception.length} ${ev.exception[0]?.text ?? ''}`)
  } finally { await close() }

  // ---------- fase móvil 800x400: cluster oculto con horno ----------
  await launch({ url: 'about:blank', width: 800, height: 400 })
  try {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }).catch(() => {})
    await navigate(BASE + 'game.html?world=debug&touch=1')
    await waitFor('Boolean(window.__game && window.__game.snapshot)', 20000)
    await sleep(1200)
    const coord = await evaluate(`(() => {
      const map = window.__game.shell.map
      for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) {
        const b = map.getXY ? map.getXY(x, y) : map.get({ x, y })
        if ((b?.id ?? b?.name) === 'horno') return { x, y }
      } return null })()`)
    await evaluate(`window.__game.shell.furnace.open(${coord.x}, ${coord.y})`)
    await sleep(700)
    const st = await evaluate(`(() => { const r = document.querySelector('#mcp-touch-controls'); return { blocked: r?.classList.contains('mcp-touch-blocked'), vis: r ? getComputedStyle(r).visibility : null, op: r ? getComputedStyle(r).opacity : null } })()`)
    check('móvil 800x400: cluster oculto con horno abierto', st.blocked === true && st.vis === 'hidden', JSON.stringify(st))
    await shot(`${OUT}/cluster-oculto-horno-800x400.png`)
  } finally { await close() }

  const pass = results.filter(r => r.pass).length
  const known = results.filter(r => r.known && !r.pass).length
  console.log(`\nRESUMEN ${pass}/${results.length} PASS (${known} fallo conocido de integración)`)
  console.log(JSON.stringify(results, null, 2))
  process.exitCode = results.some(r => !r.pass && !r.known) ? 1 : 0
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
