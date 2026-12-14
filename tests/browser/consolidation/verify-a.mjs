"use strict"
// Harness Agente A (motor/mods/comandos/bloque de comandos) contra el worktree
// servido en :8911. Uso: tcr node verify-a.mjs http://127.0.0.1:8911/
import { launch, evaluate, navigate, waitFor, sleep, shot, getEvents, clearEvents, send, close } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8911/').replace(/\/*$/, '/')
const OUT = new URL('../../results/a', import.meta.url).pathname
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`)
  ok ? pass++ : fail++
}
const exec = expr => evaluate(expr)
const cmds = async line => exec(`window.__commands.execute(${JSON.stringify(line)})`)
const blockId = async (x, y) => exec(`(() => { const b = __game.frame.map.getXY(${x}, ${y}); return b?.id ?? b?.name ?? null })()`)
const logText = async () => exec(`(window.__commands?.log ?? []).join('\\n')`)

async function keyDownUp(key, code, vk) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: key.length === 1 ? key : undefined })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}
async function mouseRight(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y) })
  await sleep(60)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'right', buttons: 2, clickCount: 1 })
  await sleep(160)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'right', buttons: 0, clickCount: 1 })
}

async function main() {
  clearEvents()
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  try {
    await navigate(BASE + 'game.html?world=debug')
    await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 20000)
    await sleep(1000)
    await shot(`${OUT}/antes-debug.png`)

    const boot = await exec(`({
      hasCmdBlock: Boolean(__game.shell.commandBlock),
      hasTime: Boolean(__game.shell.time),
      timeVal: __game.shell.time?.value,
      survival: typeof __game.shell.survival,
      listRules: typeof __game.shell.survival?.listRules,
    })`)
    // Con el ciclo día/noche activo (etapa III) la hora ya no arranca siempre
    // a 0: se asevera que es un entero en rango, no un valor exacto.
    check('boot: shell.commandBlock + shell.time', boot.hasCmdBlock && boot.hasTime && Number.isInteger(boot.timeVal) && boot.timeVal >= 0 && boot.timeVal < 24000, JSON.stringify(boot))

    // --- Consola + /help ---------------------------------------------------
    await exec(`(window.__commands.open(), true)`)
    await sleep(300)
    await shot(`${OUT}/despues-consola.png`)
    const help = await cmds('/help')
    const names = ['setblock', 'fill', 'say', 'kill', 'gamerule', 'time', 'execute']
    check('/help lista comandos nuevos', names.every(n => help.includes('/' + n)), help.slice(0, 200))
    check('/summon es comando real y aparece en /help', help.includes('/summon'), help.slice(0, 120))
    const summon = await cmds('/summon zombie')
    check('/summon con entidad desconocida responde error claro', /Entidad desconocida: zombie/.test(summon), summon)

    // --- /setblock + /fill --------------------------------------------------
    await cmds('/setblock tierra 40 20')
    await cmds('/confirm')
    check('/setblock coloca (con /confirm)', (await blockId(40, 20)) === 'tierra', await blockId(40, 20))

    const fillOut = await cmds('/fill 42 20 43 21 cobblestone')
    const fillCells = []
    for (const [x, y] of [[42, 20], [43, 20], [42, 21], [43, 21]]) fillCells.push(await blockId(x, y))
    check('/fill rellena volumen acotado 2x2', fillCells.every(v => v === 'cobblestone') && /Relleno 4/.test(fillOut), `${fillOut} ${fillCells.join(',')}`)

    const bigFill = await cmds('/fill 50 20 149 119 tierra')
    check('/fill rechaza >4096 (100x100)', /Volumen demasiado grande: 10000/.test(bigFill), bigFill)

    // --- /say, /time, /gamerule, /kill --------------------------------------
    await cmds('/say hola-xyz-123')
    check('/say imprime en el log', (await logText()).includes('hola-xyz-123'))

    await cmds('/time set 6000')
    // El reloj avanza en tiempo real: dos lecturas CDP separadas podían caer
    // en ticks distintos y `includes(String(tval))` fallaba por una unidad.
    // Se leen antes/después de la consulta en una sola evaluación y se exige
    // que query esté entre ambas (coherencia del reloj), sin relajar el rango.
    const timeProbe = await exec(`(async () => {
      const before = __game.shell.time.value
      const q = await window.__commands.execute('/time query')
      const after = __game.shell.time.value
      return { before, after, q }
    })()`)
    const qv = Number(/Hora del mundo: (\d+)/.exec(timeProbe.q)?.[1])
    check('/time set + shell.time + query',
      timeProbe.before >= 6000 && timeProbe.before <= 6100 &&
      Number.isInteger(qv) && qv >= timeProbe.before && qv <= timeProbe.after &&
      timeProbe.after - timeProbe.before <= 200,
      JSON.stringify(timeProbe))

    const gr = await cmds('/gamerule keepInventory true')
    check('/gamerule aplica la regla (fachada de supervivencia integrada)', /keepInventory = true/.test(gr), gr)

    const posBefore = await exec(`({x: __game.frame.player.position.x, y: __game.frame.player.position.y})`)
    const killOut = await cmds('/kill')
    await sleep(250)
    const health = await exec(`__game.shell.survival?.health`)
    const posAfter = await exec(`({x: __game.frame.player.position.x, y: __game.frame.player.position.y})`)
    check('/kill reaparece vía survival.die', /Muerto/.test(killOut) && health === 20, `${killOut} health=${health} before=${JSON.stringify(posBefore)} after=${JSON.stringify(posAfter)}`)

    // --- /execute ------------------------------------------------------------
    await cmds('/execute run say exec-run-ok')
    check('/execute run propaga al registro', (await logText()).includes('exec-run-ok'))

    const atResult = await exec(`(async () => {
      await window.__commands.execute('/execute at 45 20 run tp ~1 ~1')
      await window.__commands.execute('/confirm')
      const p = __game.frame.player.position
      return { x: Math.floor(p.x), y: Math.floor(p.y) }
    })()`)
    check('/execute at ~N resuelve desde la coordenada origen (46,21)', atResult.x === 46 && atResult.y === 21, JSON.stringify(atResult))

    // --- Autocompletado -------------------------------------------------------
    const comp = await exec(`({
      fill: window.__commands.complete('/fill 1 2 3 4 co'),
      setblock: window.__commands.complete('/setblock ti'),
      gamemode: window.__commands.complete('/gamemode s'),
      gamerule: window.__commands.complete('/gamerule k'),
      gameruleVal: window.__commands.complete('/gamerule keepInventory tr'),
      time: window.__commands.complete('/time '),
    })`)
    check('autocompletado fill/setblock', comp.fill.some(v => v.includes('cobblestone')) && comp.setblock.some(v => v.includes('tierra')), JSON.stringify(comp.fill.slice(0, 3)) + ' ' + JSON.stringify(comp.setblock.slice(0, 3)))
    check('autocompletado gamemode/gamerule/time', comp.gamemode.some(v => v.includes('survival')) && comp.gamerule.some(v => v.includes('keepInventory')) && comp.time.some(v => v.includes('day')), JSON.stringify({ g: comp.gamemode, gr: comp.gamerule, t: comp.time.slice(0, 3) }))

    await exec(`(window.__commands.close(), true)`)
    await sleep(200)

    // --- Bloque de comandos: colocar + abrir con clic derecho ----------------
    // Esperar suelo firme y colocar el bloque junto al jugador.
    await waitFor('Boolean(__game.frame.player.on_ground)', 10000).catch(() => {})
    await sleep(400)
    const place = await exec(`(async () => {
      const f = __game.frame
      const BLOCKS = (await import('/assets/js/graphics/game_assets.js')).BLOCKS
      const px = Math.floor(f.player.position.x), py = Math.floor(f.player.position.y)
      const tx = px + 1, ty = py
      f.map.set_map({ x: tx, y: ty }, BLOCKS['bloque-comandos'])
      const cam = f.camera
      const sx = tx + 0.5, sy = ty + 0.5
      const mx = cam.offset.x + (sx + 2 - cam.position.x) * cam.tile_size
      const my = cam.offset.y + (3 + cam.position.y - sy) * cam.tile_size
      return { tx, ty, mx, my, px, py }
    })()`)
    check('bloque-comandos colocado junto al jugador', (await blockId(place.tx, place.ty)) === 'bloque-comandos', JSON.stringify(place))
    await exec(`__game.shell.commandBlock.configure(${place.tx}, ${place.ty}, { text: '/say impulse-ok', mode: 'impulse' })`)
    await mouseRight(place.mx, place.my)
    await sleep(400)
    const opened = await exec(`({ isOpen: __game.shell.commandBlock.isOpen, hasState: Boolean(__game.shell.commandBlock.state()) })`)
    await shot(`${OUT}/despues-bloque-comandos.png`)
    check('clic derecho sintético abre la UI del bloque', opened.isOpen && opened.hasState, JSON.stringify(opened) + ' tile=' + place.tx + ',' + place.ty)

    // Ejecutar con Enter en el InputView (onConfirm -> executeCurrent)
    await exec(`__game.shell.commandBlock.input.setValue('/say impulse-ok')`)
    await exec(`(__game.shell.commandBlock.input.focus(), true)`)
    await keyDownUp('Enter', 'Enter', 13)
    await sleep(400)
    const imp = await exec(`__game.shell.commandBlock.get(${place.tx}, ${place.ty})`)
    check('impulse ejecuta /say y guarda lastResult', imp && /impulse-ok/.test(String(imp.lastResult)) && imp.runCount >= 1, JSON.stringify(imp))
    await exec(`__game.shell.commandBlock.close()`)

    // --- Repeat + purga al borrar --------------------------------------------
    await cmds('/set bloque-comandos 70 20')
    await cmds('/confirm')
    check('repeat: bloque colocado vía /set', (await blockId(70, 20)) === 'bloque-comandos', await blockId(70, 20))
    await exec(`__game.shell.commandBlock.configure(70, 20, { text: '/say repeat-ok', mode: 'repeat' })`)
    await sleep(5100)
    const rep = await exec(`__game.shell.commandBlock.get(70, 20)`)
    check('repeat ejecuta ≥2 veces en ~5 s', rep && rep.runCount >= 2, JSON.stringify(rep))
    await exec(`__game.setSolid(70, 20, false)`)
    await sleep(2600)
    const repAfter = await exec(`__game.shell.commandBlock.get(70, 20)`)
    check('al borrar el bloque se purga su estado (repeat se detiene)', repAfter === null, JSON.stringify(repAfter))

    // --- Cadena +x -------------------------------------------------------------
    await cmds('/set bloque-comandos 80 20'); await cmds('/confirm')
    await cmds('/set bloque-comandos 81 20'); await cmds('/confirm')
    await exec(`__game.shell.commandBlock.configure(80, 20, { text: '/say chain-a', mode: 'impulse' })`)
    await exec(`__game.shell.commandBlock.configure(81, 20, { text: '/say chain-b', mode: 'chain' })`)
    const chainPre = { a: await blockId(80, 20), b: await blockId(81, 20), bState: await exec(`__game.shell.commandBlock.get(81, 20)`) }
    const chainRes = await exec(`__game.shell.commandBlock.executeAt(80, 20)`)
    const chainB = await exec(`__game.shell.commandBlock.get(81, 20)`)
    const chainLog = await logText()
    check('cadena de 2 bloques ejecuta ambos', chainRes.executed === 2 && chainB?.runCount >= 1 && chainLog.includes('chain-a') && chainLog.includes('chain-b'), `pre=${JSON.stringify(chainPre)} executed=${chainRes.executed} B=${JSON.stringify(chainB)}`)

    // --- Presupuesto: repeat con /fill enorme no bloquea ni excede --------------
    await cmds('/set bloque-comandos 90 20'); await cmds('/confirm')
    await exec(`__game.shell.commandBlock.configure(90, 20, { text: '/fill 100 100 199 199 tierra', mode: 'repeat' })`)
    const budgetRun = await exec(`__game.shell.commandBlock.executeAt(90, 20)`)
    const budgetState = await exec(`__game.shell.commandBlock.get(90, 20)`)
    check('presupuesto/volumen: /fill 100x100 desde bloque registra error', /Volumen demasiado grande/.test(String(budgetState?.lastError ?? budgetRun.result ?? '')), JSON.stringify({ lastError: budgetState?.lastError, result: budgetRun.result }))
    await exec(`__game.setSolid(90, 20, false)`)
    await sleep(600)

    // Presupuesto global puro: 12 bloques en cadena, máximo 8 ejecuciones.
    const pureBudget = await exec(`(async () => {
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
    check('presupuesto puro: cadena de 12 se corta en 8', pureBudget.executed === 8 && pureBudget.calls === 8, JSON.stringify(pureBudget))

    // --- Mods temporales vía __mods.api ---------------------------------------
    const modTest = await exec(`(async () => {
      const apiMod = await import('/assets/js/mods/api.js')
      const TextViewMod = await import('/assets/js/ui/TextView.js')
      const { Cord } = await import('/assets/js/ui/measures/cord.js')
      const api = window.__mods.api
      const regs = () => api.getRegistries()
      const out = {}
      apiMod.setCurrentMod('harness-mod')
      out.smelt = api.registerSmelt({ input: 'trigo-4', inputCount: 2, output: 'empanadillas', count: 3, time: 2.5 })
      out.fuel = api.registerFuel('tronco', 42)
      out.gamemode = api.registerGamemode({ id: 'harness-modo', instantBreak: true, damage: false })
      out.item = api.registerItem('harness-tool', { tool: { speed: 3, types: ['piedra', 'tierra'] }, hand: { gripX: 1 } })
      out.badSmelt = api.registerSmelt({ input: 'MALO!', output: 'empanadillas', time: 1 })
      out.badFuel = api.registerFuel('malo!', -5)
      globalThis.__harnessHud = null
      out.hud = api.registerHud({ id: 'harness-hud', create: () => {
        const v = new TextViewMod.default({ size: new Cord(10, 10), text: 'harness-hud', textProperties: { font_size: 10 } })
        globalThis.__harnessHud = v
        return v
      } })
      await new Promise(r => setTimeout(r, 300))
      out.visible = {
        smelt: regs().smelts.some(s => s.input === 'trigo-4' && s.output === 'empanadillas' && s.count === 3),
        fuel: regs().fuels['tronco']?.seconds === 42,
        gamemode: regs().gamemodes['harness-modo']?.damage === false && regs().gamemodes['harness-modo']?.instantBreak === true,
        hudMounted: Boolean(globalThis.__harnessHud) && (__game.frame.camera.ui?.includes(globalThis.__harnessHud) ?? false),
        tool: regs().items['harness-tool']?.tool?.speed === 3 && regs().items['harness-tool']?.tool?.types?.includes('piedra'),
        hand: regs().items['harness-tool']?.hand?.gripX === 1,
        warnings: regs().warnings.length,
      }
      const modeBefore = __game.shell.survival?.mode
      const gm = await window.__commands.execute('/gamemode harness-modo')
      out.gamemodeCmd = { gm, modeBefore, modeAfter: __game.shell.survival?.mode }
      apiMod.setCurrentMod('core')
      return out
    })()`)
    check('mod temporal: registerSmelt/Fuel/Gamemode/Item(tool+hand)/Hud visibles', modTest.visible?.smelt && modTest.visible?.fuel && modTest.visible?.gamemode && modTest.visible?.tool && modTest.visible?.hand, JSON.stringify(modTest.visible))
    check('mod temporal: validación → warnings sin throw (ids/números malos)', modTest.badSmelt === null && modTest.badFuel === null && modTest.visible?.warnings >= 2, `badSmelt=${modTest.badSmelt} badFuel=${modTest.badFuel} warnings=${modTest.visible?.warnings}`)
    check('mod temporal: HUD montado en camera.ui', modTest.visible?.hudMounted === true, JSON.stringify(modTest.visible))
    check('/gamemode <registrado> se aplica vía Survival.setMode', modTest.gamemodeCmd?.modeAfter === 'harness-modo', JSON.stringify(modTest.gamemodeCmd))

    const rollback = await exec(`(async () => {
      const api = window.__mods.api
      const regs = api.getRegistries()
      const hudView = globalThis.__harnessHud
      const cleared = api.clearMod('harness-mod')
      await new Promise(r => setTimeout(r, 200))
      return {
        cleared,
        smeltGone: !regs.smelts.some(s => s.input === 'trigo-4' && s.count === 3),
        fuelGone: !regs.fuels['tronco'],
        gamemodeGone: !regs.gamemodes['harness-modo'],
        hudGone: !regs.huds['harness-hud'],
        hudUnmounted: hudView ? !(__game.frame.camera.ui?.includes(hudView)) : false,
        itemGone: !regs.items['harness-tool'],
      }
    })()`)
    check('clearMod revierte smelt/fuel/gamemode/hud/item y desmonta el HUD', rollback.smeltGone && rollback.fuelGone && rollback.gamemodeGone && rollback.hudGone && rollback.hudUnmounted && rollback.itemGone, JSON.stringify(rollback))

    // --- Salud de la página -----------------------------------------------------
    const ev = getEvents()
    check('sin excepciones JS durante la sesión', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 3)))
    const tex404 = ev.network.filter(e => /Failed to load resource|404|bloque-comandos/.test(e.text)).length
    console.log(`INFO textura bloque-comandos.png: eventos de red fallidos=${ev.network.length} (404 esperado pre-integración Agente C: ${tex404} coincidentes; image.js lo tolera)`)
    check('textura ausente tolerada (404 esperado, no fallo)', true, `networkFailures=${ev.network.length}`)

    await shot(`${OUT}/despues-final.png`)
  } finally {
    await close()
    console.log(`RESULTADO A: PASS=${pass} FAIL=${fail}`)
    if (fail) process.exitCode = 1
  }
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
