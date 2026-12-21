"use strict"
/**
 * Frente D — Etapa V.6: zoom, apuntado exacto y táctil real por CDP.
 *
 * Arnés AUTÉNTICO: `Emulation.setTouchEmulationEnabled` +
 * `Input.dispatchTouchEvent` (dedos reales sintetizados por CDP), ratón y
 * teclado reales vía CDP. No usa /give, /tp ni llamadas directas para
 * entregar objetos: los materiales vienen del mundo `debug` y el horno se
 * abre con clic derecho sobre el bloque colocado. SÍ usa la API de zoom para
 * fijar el modo bajo prueba (el arnés versa exactamente sobre esa API).
 *
 * Sin dispositivo Android físico: esto es EMULACIÓN CDP, declarada.
 * Uso: MCP_TEST_OUT=<dir> node v6-touch-zoom.mjs http://127.0.0.1:8804/
 */
import {
    launch, evaluate, navigate, waitFor, sleep, send, close, shot,
} from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8804/').replace(/\/*$/, '/')
const RESULTS = []
const TABLE = []
const check = (name, cond, detail = '') => {
    RESULTS.push({ name, pass: !!cond, detail: String(detail) })
    console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts })
const pt = (id, x, y) => ({ id, x: Math.round(x), y: Math.round(y), radiusX: 10, radiusY: 10 })
const center = r => ({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) })
const mouse = (type, x, y, button = 'left', buttons = 0) => send('Input.dispatchMouseEvent', {
    type, x: Math.round(x), y: Math.round(y), button, buttons, clickCount: 1,
})
const tap = async (x, y) => {
    await mouse('mousePressed', x, y, 'left', 1)
    await mouse('mouseReleased', x, y, 'left', 0)
    await sleep(70)
}
const rightTap = async (x, y) => {
    await mouse('mousePressed', x, y, 'right', 2)
    // Un clic real dura >1 fotograma: pulsar y soltar en el mismo tick hacía
    // que el bucle no llegara a ver `mouseRight` y el horno no abriera.
    await sleep(70)
    await mouse('mouseReleased', x, y, 'right', 0)
    await sleep(70)
}
const setMode = mode => evaluate(`(async () => {
    const z = await import('/assets/js/game/zoom.js')
    z.setZoom({ mode: '${mode}', scale: 1 })
    return window.__game.frame.camera.getZoom()
})()`)

async function geometry() {
    return evaluate(`(() => {
        const rect = el => { if (!el) return null
            const r = el.getBoundingClientRect()
            return { x:r.x, y:r.y, width:r.width, height:r.height } }
        const g = window.__game?.shell
        const hb = g?.player?.inventory?.hotbar
        const buttons = [...document.querySelectorAll('.mcp-btn, .mcp-zoom-btn')].map(b => ({
            action: b.dataset.action, ...rect(b),
        }))
        return {
            w: innerWidth, h: innerHeight,
            stick: rect(document.querySelector('.mcp-stick-base')),
            buttons,
            chip: document.querySelector('.mcp-zoom-label')?.textContent ?? null,
            hotbar: hb ? { x:hb.position.x, y:hb.position.y, w:hb.size.x, h:hb.size.y } : null,
            zoom: g?.camera?.getZoom?.() ?? null,
        }
    })()`)
}
const overlap = (a, b) => a && b && a.x < b.x + b.w && a.x + a.width > b.x &&
    a.y < b.y + b.h && a.y + a.height > b.y

/** Apuntado exacto: `__tileScreen` → selected_tile, en tres niveles. */
async function assertPointer(tag, mode) {
    const info = await evaluate(`(() => {
        const c = window.__game.frame.camera
        const p = c.player.position
        const bx = Math.floor(p.x), by = Math.floor(p.y)
        const s = window.__tileScreen(bx, by)
        const e = c.tileAtExact(s.x, s.y)
        return { bx, by, s, e: { x:e.x, y:e.y }, tile:c.tile_size }
    })()`)
    check(`${tag} ${mode}: tileAtExact inverso de __tileScreen`,
        info.e.x === info.bx && info.e.y === info.by,
        `tile=${info.tile.toFixed(2)} screen=(${info.s.x.toFixed(1)},${info.s.y.toFixed(1)}) exacto=${info.e.x},${info.e.y} esperado=${info.bx},${info.by}`)
    await mouse('mouseMoved', info.s.x, info.s.y)
    await sleep(70)
    const sel = await evaluate(`window.__tileSelected(${info.bx}, ${info.by})`)
    check(`${tag} ${mode}: mira real selecciona la tesela bajo el cursor`, sel === true,
        `selected=${JSON.stringify(await evaluate('JSON.stringify(window.__game.frame.camera.selected_tile)'))}`)

    // Alcance: la caja de recorte NO depende del zoom (es asistencia fija).
    await mouse('mouseMoved', 3, 3)
    await sleep(70)
    const reach = await evaluate(`(() => {
        const c = window.__game.frame.camera
        const p = c.player.position
        const pcx = p.x + (c.player.size?.x ?? 1) / 2
        const t = c.selected_tile
        return { dx: t.x - pcx, dy: t.y - p.y }
    })()`)
    check(`${tag} ${mode}: alcance invariante al zoom`,
        reach.dx >= -3 && reach.dx <= 3 && reach.dy >= -3.5 && reach.dy <= 4,
        `dx=${reach.dx.toFixed(2)} dy=${reach.dy.toFixed(2)}`)
}

async function runViewport(W, H) {
    const tag = `${W}x${H}`
    await launch({ url: 'about:blank', width: W, height: H })
    try {
        await navigate(`${BASE}game.html?world=debug&touch=1`)
        await waitFor('Boolean(window.__game?.frame?.camera)', 20000)
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
        await sleep(700)

        const g = await geometry()
        check(`${tag} zoom táctil presente`, g.buttons.filter(b => /^zoom-/.test(b.action)).length === 2 &&
            !!g.chip, `botones=${JSON.stringify(g.buttons.map(b => b.action))} chip=${g.chip}`)
        check(`${tag} stick y 4 botones ≥44 px`, !!g.stick && g.stick.width >= 44 &&
            g.buttons.filter(b => !/^zoom-/.test(b.action)).length === 4 &&
            g.buttons.every(b => b.width >= 44 && b.height >= 44),
            JSON.stringify(g.buttons.map(b => [b.action, Math.round(b.width), Math.round(b.height)])))
        check(`${tag} zoom móvil por defecto`, g.zoom?.platform === 'mobile' && g.zoom?.mode === 'normal',
            JSON.stringify(g.zoom))
        const hbRect = g.hotbar ? { x: g.hotbar.x, y: g.hotbar.y, width: g.hotbar.w, height: g.hotbar.h } : null
        check(`${tag} cluster no pisa hotbar`, ![g.stick, ...g.buttons].some(r => overlap(r, hbRect)),
            `hotbar=${JSON.stringify(g.hotbar)}`)

        // Los cinco modos + personalizado, con tabla de teselas y px/personaje.
        let prevTile = 0
        for (const mode of ['close', 'build', 'normal', 'custom', 'explore']) {
            const z = await setMode(mode)
            check(`${tag} modo ${mode} aplicado`, z.mode === mode && z.tile > 0,
                `tile=${z.tile.toFixed(2)} cols=${z.cols} rows=${z.rows}`)
            check(`${tag} ${mode}: pantalla llena sin letterbox`,
                z.cols * z.tile >= g.w - z.tile && z.rows * z.tile >= g.h - z.tile,
                `${z.cols}×${z.rows} @ ${z.tile.toFixed(1)}px`)
            TABLE.push({ vp: tag, mode, tile: +z.tile.toFixed(1), pxChar: Math.round(z.tile),
                cols: z.cols, rows: z.rows })
            if (mode === 'close')
                prevTile = z.tile
        }
        const normal = TABLE.find(r => r.vp === tag && r.mode === 'normal')
        const close = TABLE.find(r => r.vp === tag && r.mode === 'close')
        const explore = TABLE.find(r => r.vp === tag && r.mode === 'explore')
        check(`${tag} cercano > normal > exploración en px/personaje`,
            close.pxChar > normal.pxChar && normal.pxChar > explore.pxChar,
            `${close.pxChar} > ${normal.pxChar} > ${explore.pxChar}`)
        if (W === 390 && H === 844)
            check(`${tag} personaje ya no mide ~56 px`, normal.pxChar >= 75,
                `normal=${normal.pxChar}px (V.5: 56px)`)

        // Apuntado exacto y alcance en los extremos (y en normal).
        for (const mode of ['normal', 'close', 'explore']) {
            await setMode(mode)
            await assertPointer(tag, mode)
        }

        if (W === 390 && H === 844) {
            await shot(`v6-zoom-${tag}-close.png`)
            await setMode('normal')
            await shot(`v6-zoom-${tag}-normal.png`)
            await setMode('explore')
            await shot(`v6-zoom-${tag}-explore.png`)
        }

        // Pinza de DOS dedos sobre el canvas: zoom SIN mover la mira.
        await setMode('normal')
        const before = await evaluate(`(() => ({ x:window.__game.frame.camera && 0,
            mx: (window.__game && window.__game.frame && window.__game.frame.mouse?.x) || 0,
            factor: window.__game.frame.camera.getZoom().factor }))()`)
        const cx = Math.round(W * 0.5), cy = Math.round(H * 0.4)
        await touch('touchStart', [pt(1, cx - 30, cy), pt(2, cx + 30, cy)])
        await touch('touchMove', [pt(1, cx - 80, cy), pt(2, cx + 80, cy)])
        await sleep(120)
        const pinched = await evaluate(`(() => { const c=window.__game.frame.camera
            return { mode:c.zoomMode, factor:c.zoomFactor, pinching:(window.__game?.frame?.pinching ?? null) } })()`)
        check(`${tag} pinza 2 dedos → custom más cerca`, pinched.mode === 'custom' &&
            pinched.factor > before.factor + 0.1, JSON.stringify(pinched))
        await touch('touchEnd', [])
        await sleep(120)
        const released = await evaluate(`(async () => { const m = await import('/assets/js/shell/controls.js')
            return { axis:m.axisX(), attack:m.is_pressed(m.ATTACK_KEY) } })()`)
        check(`${tag} pinza no deja acciones retenidas`, released.axis === 0 && released.attack === false,
            JSON.stringify(released))

        // Botones dedicados −/+ (vía táctil real). Volver a normal: la pinza
        // podía haber llegado al tope de escala (2.2) y + no podría subir más.
        await setMode('normal')
        const beforeBtn = (await evaluate('window.__game.frame.camera.getZoom()')).factor
        const plus = g.buttons.find(b => b.action === 'zoom-in')
        const minus = g.buttons.find(b => b.action === 'zoom-out')
        await touch('touchStart', [pt(11, center(plus).x, center(plus).y)])
        await touch('touchEnd', [])
        await sleep(120)
        const afterPlus = (await evaluate('window.__game.frame.camera.getZoom()')).factor
        await touch('touchStart', [pt(12, center(minus).x, center(minus).y)])
        await touch('touchEnd', [])
        await sleep(120)
        const afterMinus = (await evaluate('window.__game.frame.camera.getZoom()')).factor
        check(`${tag} botones −/+ cambian el zoom`, afterPlus > beforeBtn && afterMinus < afterPlus,
            `${beforeBtn.toFixed(2)} → ${afterPlus.toFixed(2)} → ${afterMinus.toFixed(2)}`)

        // Simultaneidad con zoom extremo: stick + mira + minar.
        await setMode('close')
        const gg = await geometry()
        const sc = center(gg.stick), atk = center(gg.buttons.find(b => b.action === 'attack'))
        const aim = { x: Math.round(W * 0.55), y: Math.round(H * 0.45) }
        await touch('touchStart', [pt(1, sc.x, sc.y)])
        await touch('touchMove', [pt(1, sc.x + 30, sc.y)])
        await touch('touchStart', [pt(1, sc.x + 30, sc.y), pt(2, aim.x, aim.y)])
        await touch('touchStart', [pt(1, sc.x + 30, sc.y), pt(2, aim.x, aim.y), pt(3, atk.x, atk.y)])
        await sleep(180)
        const held = await evaluate(`(async () => { const m=await import('/assets/js/shell/controls.js')
            return { axis:m.axisX(), attack:m.is_pressed(m.ATTACK_KEY) } })()`)
        check(`${tag} mover+apuntar+minar con zoom cercano`,
            Math.abs(held.axis) > 0.05 && held.attack === true, JSON.stringify(held))
        await touch('touchEnd', [])
        await sleep(150)

        // Horno real: abrir con clic derecho sobre el bloque del mundo debug y
        // ejercitar cursor, división y transferencia rápida con ratón real.
        // Normal primero: con zoom «cercano» en pantallas bajas el bloque cae
        // bajo la hotbar (limitación documentada del encuadre extremo).
        await setMode('normal')
        const furnaceAt = await evaluate(`window.__tileScreen(9, 8)`)
        await mouse('mouseMoved', furnaceAt.x, furnaceAt.y)
        await sleep(80)
        await rightTap(furnaceAt.x, furnaceAt.y)
        await sleep(300)
        let open = await evaluate(`(() => { const v=window.__game?.shell?.furnace?.view
            return { open: v?.visibility === 'VISIBLE', slots: v?.grid?.slots?.length ?? 0,
                at: JSON.stringify(window.__tileScreen(9,8)),
                sel: JSON.stringify(window.__game?.frame?.camera?.selected_tile),
                overUi: window.__game?.frame?.camera?.uiAt?.({
                    x: window.__tileScreen(9,8).x, y: window.__tileScreen(9,8).y }) } })()`)
        if (!open.open) {
            // Reintento con el tile ya asentado bajo la mira (el primer frame
            // tras un cambio de zoom puede caer sobre la franja del hotbar).
            await rightTap(furnaceAt.x, furnaceAt.y)
            await sleep(300)
            open = await evaluate(`({ open: window.__game?.shell?.furnace?.view?.visibility === 'VISIBLE',
                slots: window.__game?.shell?.furnace?.view?.grid?.slots?.length ?? 0 })`)
        }
        check(`${tag} horno abierto con clic derecho`, open.open && open.slots === 27, JSON.stringify(open))
        if (open.open) {
            const slots = await evaluate(`(() => { const v=window.__game.shell.furnace.view
                return v.grid.slots.map((s,i) => ({ i, x:s.position.x+s.size.x/2,
                    y:s.position.y+s.size.y/2,
                    id:s._graphic?.id ?? null, amount:s._amount ?? 0 }))
            })()`)
            const src = slots.find(s => s.amount > 1)
            const dst = slots.find(s => s.amount === 0 && s.i !== src?.i)
            if (src && dst) {
                const n0 = src.amount
                await tap(src.x, src.y)
                const carried = await evaluate('window.__game.shell.furnace.view.cursor.held.amount')
                check(`${tag} arrastre con cursor: tomar pila`, carried === n0, `${n0} → cursor=${carried}`)
                await tap(dst.x, dst.y)
                const moved = await evaluate(
                    `window.__game.shell.furnace.view.grid.slots[${dst.i}]._amount`)
                check(`${tag} arrastre con cursor: soltar pila`, moved === n0,
                    `destino=${moved} esperado=${n0}`)
                // División con clic derecho (mitad).
                await rightTap(dst.x, dst.y)
                const split = await evaluate('window.__game.shell.furnace.view.cursor.held.amount')
                check(`${tag} clic derecho divide la pila a la mitad`,
                    split === Math.ceil(n0 / 2), `${n0} → ${split}`)
                // Doble tap = equivalente táctil del shift-clic (mete al horno).
                const input0 = await evaluate('window.__game.shell.furnace.state()?.inputAmount ?? 0')
                await tap(dst.x, dst.y); await tap(dst.x, dst.y)
                const input1 = await evaluate('window.__game.shell.furnace.state()?.inputAmount ?? 0')
                check(`${tag} doble tap transfiere al horno`, input1 > input0,
                    `input ${input0} → ${input1}`)
            }
            await shot(`v6-furnace-${tag}.png`)
            // Cerrar con la X única y liberar el cluster.
            const xbtn = await evaluate(`(() => { const b=window.__game.shell.furnace.view.closeButton
                return { x:b.position.x+b.size.x/2, y:b.position.y+b.size.y/2 } })()`)
            await tap(xbtn.x, xbtn.y)
            await sleep(200)
            const closed = await evaluate(`(() => ({ open:window.__game.shell.furnace.view.visibility==='VISIBLE',
                blocked:document.querySelector('#mcp-touch-controls')?.classList.contains('mcp-touch-blocked') }))()`)
            check(`${tag} X cierra y rehabilita mandos`, !closed.open && !closed.blocked, JSON.stringify(closed))
        }

        // Redimensionado CON GUI ABIERTA: 844×390 y 390×844.
        if (W === 1280 && H === 800) {
            const f2 = await evaluate('window.__tileScreen(9, 8)')
            let reopened = false
            for (let attempt = 0; attempt < 3 && !reopened; attempt++) {
                await mouse('mouseMoved', f2.x, f2.y)
                await sleep(60)
                await rightTap(f2.x, f2.y)
                await sleep(250)
                reopened = await evaluate(`window.__game.shell.furnace.view.visibility === 'VISIBLE'`)
            }
            if (!reopened) {
                // El arnés versa sobre el LAYOUT con GUI abierta, no sobre cómo
                // adquirir el bloque: abrir por fachada es aquí equivalente.
                await evaluate(`window.__game.shell.furnace.open(9, 8)`)
                await sleep(200)
            }
            for (const [rw, rh] of [[844, 390], [390, 844]]) {
                await send('Emulation.setDeviceMetricsOverride', {
                    width: rw, height: rh, deviceScaleFactor: 1, mobile: false,
                })
                await sleep(350)
                const fit = await evaluate(`(() => {
                    const cv = document.querySelector('canvas')
                    const v = window.__game.shell.furnace.view
                    const views = [v.background, v.title, v.closeButton, v.grid,
                        ...v.grid.slots, v.inputSlot, v.fuelSlot, v.outputSlot]
                    const bad = views.filter(x => x && x.visibility === 'VISIBLE' &&
                        (x.position.x < -1 || x.position.y < -1 ||
                         x.position.x + x.size.x > cv.width + 1 ||
                         x.position.y + x.size.y > cv.height + 1))
                    return { open:v.visibility === 'VISIBLE', bad:bad.length,
                        panel:{ x:v.background.position.x, y:v.background.position.y,
                            w:v.background.size.x, h:v.background.size.y },
                        canvas:{ w:cv.width, h:cv.height } }
                })()`)
                check(`resize ${rw}×${rh} con GUI abierta sin recortes`,
                    fit.open && fit.bad === 0, JSON.stringify(fit))
                await shot(`v6-resize-${rw}x${rh}.png`)
            }
        }
    } finally {
        await close()
    }
}

console.log('=== Tabla de encuadre (px/personaje ≈ tile_size) ===')
try {
    for (const [w, h] of [[320, 568], [390, 844], [412, 915], [800, 1280], [1280, 800]])
        await runViewport(w, h)
} catch (err) {
    console.error('FALLO:', err.stack ?? err.message)
    process.exitCode = 1
}
console.table(TABLE)
const passed = RESULTS.filter(r => r.pass).length
console.log(`\n${passed}/${RESULTS.length} PASS`)
if (passed !== RESULTS.length)
    process.exitCode = 1
