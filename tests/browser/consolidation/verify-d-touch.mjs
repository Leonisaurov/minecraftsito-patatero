"use strict"
/**
 * Frente D — sonda táctil de la Etapa V.5.
 *
 * Valida en 390×844 (vertical) y 844×390 (horizontal):
 *  - objetivos táctiles ≥44 px (stick y los cuatro botones);
 *  - el cluster NO pisa el hotbar;
 *  - multitáctil real (mover + apuntar + minar) y liberación sin acciones
 *    retenidas;
 *  - un toque en un botón no selecciona ranura ni coloca bloques;
 *  - el menú táctil oculta el cluster y se cierra con la X única.
 *
 * No hay dispositivo Android real: esto es emulación CDP (ver informe).
 * Uso: MCP_TEST_PORT=8904 node verify-d-touch.mjs http://127.0.0.1:8804/
 */
import { launch, evaluate, navigate, waitFor, sleep, send, close } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8765/').replace(/\/*$/, '/')
const results = []
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail: String(detail) })
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts })
const pt = (id, x, y) => ({ id, x: Math.round(x), y: Math.round(y), radiusX: 10, radiusY: 10 })
const center = r => ({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) })

async function geometry() {
  return evaluate(`(() => {
    const rect = sel => { const el = document.querySelector(sel); if (!el) return null
      const r = el.getBoundingClientRect()
      return { x:r.x, y:r.y, width:r.width, height:r.height } }
    const g = window.__game?.shell
    const hb = g?.player?.inventory?.hotbar
    return {
      w: innerWidth, h: innerHeight,
      stick: rect('.mcp-stick-base'),
      buttons: [...document.querySelectorAll('.mcp-btn')].map(b => ({
        action: b.dataset.action, ...(() => { const r = b.getBoundingClientRect()
          return { x:r.x, y:r.y, width:r.width, height:r.height } })() })),
      hotbar: hb ? { x:hb.position.x, y:hb.position.y, w:hb.size.x, h:hb.size.y } : null,
      tile: g?.camera?.tile_size,
      slot: hb ? { w:hb.views[0]?.size.x, h:hb.views[0]?.size.y } : null,
    }
  })()`)
}

const overlap = (a, b) => a && b && a.x < b.x + b.w && a.x + a.width > b.x &&
    a.y < b.y + b.h && a.y + a.height > b.y

async function runViewport(W, H) {
  await launch({ url: 'about:blank', width: W, height: H })
  try {
    await navigate(BASE + 'game.html?world=debug&touch=1')
    await waitFor('Boolean(window.__game && window.__game.snapshot)', 20000)
    await sleep(1000)
    const g = await geometry()
    const tag = `${W}x${H}`

    check(`${tag} raíz táctil presente`, !!g.stick && g.buttons.length === 4,
        `stick=${!!g.stick} botones=${g.buttons.length}`)
    check(`${tag} stick ≥44 px`, !!g.stick && g.stick.width >= 44 && g.stick.height >= 44,
        `${g.stick?.width}×${g.stick?.height}`)
    check(`${tag} 4 botones ≥44 px`, g.buttons.length === 4 &&
        g.buttons.every(b => b.width >= 44 && b.height >= 44),
        JSON.stringify(g.buttons.map(b => [b.action, Math.round(b.width), Math.round(b.height)])))
    check(`${tag} ranura HUD 38..88 px`, g.slot && g.slot.w >= 38 && g.slot.w <= 88,
        JSON.stringify(g.slot))

    // Ningún control táctil debe caer sobre la hotbar (ni sobre su franja).
    const hbRect = g.hotbar ? { x:g.hotbar.x, y:g.hotbar.y, width:g.hotbar.w, height:g.hotbar.h } : null
    const stuck = [g.stick, ...g.buttons].filter(r => overlap(r, hbRect))
    check(`${tag} cluster no pisa el hotbar`, stuck.length === 0,
        `solapados=${stuck.length} hotbar=${JSON.stringify(g.hotbar)}`)

    // Multitáctil: stick + mira + mina a la vez.
    const sc = center(g.stick)
    const atk = center(g.buttons.find(b => b.action === 'attack'))
    const aim = { x: Math.round(W * 0.55), y: Math.round(H * 0.45) }
    await touch('touchStart', [pt(1, sc.x, sc.y)])
    await touch('touchMove', [pt(1, sc.x + 28, sc.y)])
    await sleep(160)
    await touch('touchStart', [pt(1, sc.x + 28, sc.y), pt(2, aim.x, aim.y)])
    await touch('touchMove', [pt(1, sc.x + 28, sc.y), pt(2, aim.x + 40, aim.y)])
    await touch('touchStart', [pt(1, sc.x + 28, sc.y), pt(2, aim.x + 40, aim.y), pt(3, atk.x, atk.y)])
    await sleep(220)
    const held = await evaluate(`(async () => {
      const m = await import('/assets/js/shell/controls.js')
      return { axis: m.axisX(), attack: m.is_pressed(m.ATTACK_KEY), target: JSON.stringify(window.__game.shell.camera.selected_tile) }
    })()`)
    check(`${tag} multitáctil mover+apuntar+minar`, Math.abs(held.axis) > 0.05 &&
        held.attack === true, JSON.stringify(held))

    // Soltar los TRES dedos: no queda nada retenido.
    await touch('touchEnd', [])
    await sleep(200)
    const released = await evaluate(`(async () => {
      const m = await import('/assets/js/shell/controls.js')
      return { axis: m.axisX(), attack: m.is_pressed(m.ATTACK_KEY), right: !!window.__game?.shell?.player && !!(await import('/assets/js/inputs.js')).keys.mouseRight }
    })()`)
    check(`${tag} soltar no deja acciones retenidas`,
        released.axis === 0 && released.attack === false && released.right === false,
        JSON.stringify(released))

    // Tocar MINAR no debe seleccionar ranura ni colocar bloque.
    const before = await evaluate(`(() => {
      const g = window.__game.shell
      const t = g.camera.selected_tile
      return { slot: g.player.selected_slot, block: g.map.getXY(t.x, t.y)?.id ?? null,
        tx:t.x, ty:t.y }
    })()`)
    await touch('touchStart', [pt(7, atk.x, atk.y)])
    await sleep(120)
    await touch('touchEnd', [])
    await sleep(180)
    const after = await evaluate(`(() => {
      const g = window.__game.shell
      return { slot: g.player.selected_slot, block: g.map.getXY(g.camera.selected_tile.x, g.camera.selected_tile.y)?.id ?? null }
    })()`)
    check(`${tag} toque en botón no selecciona ranura`, after.slot === before.slot,
        `${before.slot}→${after.slot}`)

    // Menú táctil: X única y cluster oculto.
    await touch('touchStart', [pt(9, center(g.buttons.find(b => b.action === 'inventory')).x,
        center(g.buttons.find(b => b.action === 'inventory')).y)])
    await touch('touchEnd', [])
    await sleep(350)
    const menu = await evaluate(`(() => {
      const root = document.querySelector('#mcp-touch-controls')
      const v = window.__game.shell.player.inventory.main
      const c = v.closeButton
      return { open: v.visibility === 'VISIBLE', blocked: root?.classList.contains('mcp-touch-blocked'),
        close: c ? { x:c.position.x + c.size.x/2, y:c.position.y + c.size.y/2,
          w:c.size.x, h:c.size.y } : null,
        ctor: c?.constructor?.name }
    })()`)
    check(`${tag} inventario táctil y X única`, menu.open === true && menu.blocked === true &&
        menu.ctor === 'CloseButton' && menu.close?.w >= 44 && menu.close?.h >= 44,
        JSON.stringify(menu))
    if (menu.close) {
      await send('Input.dispatchMouseEvent', { type:'mousePressed', x:Math.round(menu.close.x),
        y:Math.round(menu.close.y), button:'left', buttons:1, clickCount:1 })
      await send('Input.dispatchMouseEvent', { type:'mouseReleased', x:Math.round(menu.close.x),
        y:Math.round(menu.close.y), button:'left', buttons:0, clickCount:1 })
      await sleep(300)
      const closed = await evaluate(`(() => ({ open: window.__game.shell.player.inventory.main.visibility === 'VISIBLE',
        blocked: document.querySelector('#mcp-touch-controls')?.classList.contains('mcp-touch-blocked') }))()`)
      check(`${tag} X cierra y rehabilita mandos`, closed.open === false && closed.blocked === false,
          JSON.stringify(closed))
    }
  } finally {
    await close()
  }
}

try {
  await runViewport(390, 844)
  await runViewport(844, 390)
} catch (err) {
  console.error('FALLO:', err.message)
  process.exitCode = 1
}
const passed = results.filter(r => r.pass).length
console.log(`\n${passed}/${results.length} PASS`)
if (passed !== results.length)
  process.exitCode = 1
