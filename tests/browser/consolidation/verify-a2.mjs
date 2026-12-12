"use strict"
// Harness adversativo A2 (ronda crítico modo B): rollback con sobrescritura,
// presupuesto por tick, dispose en vuelo, validación estricta, HUD mínimo,
// cadena sin getBlockId y summon/effect reservados.
import { launch, evaluate, navigate, waitFor, sleep, getEvents, clearEvents, close } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8911/').replace(/\/*$/, '/')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`)
  ok ? pass++ : fail++
}

async function main() {
  clearEvents()
  await launch({ url: 'about:blank', width: 1280, height: 720 })
  try {
    await navigate(BASE + 'game.html?world=debug')
    await waitFor('Boolean(window.__game && window.__game.snapshot && window.__game.shell)', 20000)
    await sleep(900)

    // (6) Cadena fantasma: sin getBlockId no hay cadena; con getBlockId a
    // otro bloque tampoco; solo con bloque-comandos en +x sigue.
    const chainPure = await evaluate(`(async () => {
      const mod = await import('/assets/js/game/commandblock.js')
      const build = () => {
        const states = new Map()
        for (let i = 0; i < 3; i++) {
          const s = mod.createCommandBlockState({ x: i, y: 0 })
          s.text = '/say n' + i
          s.mode = i === 0 ? 'impulse' : 'chain'
          states.set(i + ',0', s)
        }
        return states
      }
      const out = {}
      { // sin getBlockId
        const states = build(); let calls = 0
        const r = await mod.executeBlock(states.get('0,0'), { x: 0, y: 0 },
          { runCommand: async () => { calls++; return 'ok' }, getStateAt: (x, y) => states.get(x + ',' + y) ?? null },
          mod.createBudget())
        out.noGetBlockId = { executed: r.executed, calls }
      }
      { // getBlockId devuelve otro id
        const states = build(); let calls = 0
        const r = await mod.executeBlock(states.get('0,0'), { x: 0, y: 0 },
          { runCommand: async () => { calls++; return 'ok' }, getBlockId: () => 'tierra', getStateAt: (x, y) => states.get(x + ',' + y) ?? null },
          mod.createBudget())
        out.otherBlock = { executed: r.executed, calls }
      }
      { // getBlockId devuelve bloque-comandos
        const states = build(); let calls = 0
        const r = await mod.executeBlock(states.get('0,0'), { x: 0, y: 0 },
          { runCommand: async () => { calls++; return 'ok' }, getBlockId: () => 'bloque-comandos', getStateAt: (x, y) => states.get(x + ',' + y) ?? null },
          mod.createBudget())
        out.realChain = { executed: r.executed, calls }
      }
      return out
    })()`)
    check('[6] executeBlock sin getBlockId ejecuta solo el origen (1)', chainPure.noGetBlockId?.executed === 1 && chainPure.noGetBlockId?.calls === 1, JSON.stringify(chainPure))
    check('[6] vecino que no es bloque-comandos no encadena', chainPure.otherBlock?.executed === 1, JSON.stringify(chainPure.otherBlock))
    check('[6] con bloque-comandos en +x sí encadena (3)', chainPure.realChain?.executed === 3, JSON.stringify(chainPure.realChain))

    // (1) Rollback con sobrescritura (pila smelts/fuels + no resurrección)
    const rollback = await evaluate(`(async () => {
      const apiMod = await import('/assets/js/mods/api.js')
      const api = window.__mods.api
      const regs = () => api.getRegistries()
      const smeltOf = () => regs().smelts.find(s => s.input === 'trigo-4' && s.output === 'empanadillas')
      const out = {}
      apiMod.setCurrentMod('mod-a2-a')
      api.registerSmelt({ input: 'trigo-4', inputCount: 2, output: 'empanadillas', count: 2, time: 1.5 })
      api.registerFuel('tronco', 15)
      out.afterA = { count: smeltOf()?.count, secs: regs().fuels['tronco']?.seconds }
      apiMod.setCurrentMod('mod-a2-b')
      api.registerSmelt({ input: 'trigo-4', inputCount: 2, output: 'empanadillas', count: 5, time: 3 })
      api.registerFuel('tronco', 99)
      out.afterB = { count: smeltOf()?.count, secs: regs().fuels['tronco']?.seconds }
      api.clearMod('mod-a2-b')
      out.afterClearB = { count: smeltOf()?.count, secs: regs().fuels['tronco']?.seconds, smeltMod: smeltOf()?.mod }
      // No resucita: c registra, d sobrescribe, se desactiva c primero, luego d.
      apiMod.setCurrentMod('mod-a2-c')
      api.registerSmelt({ input: 'trigo-4', inputCount: 1, output: 'empanadillas', count: 7, time: 1 })
      apiMod.setCurrentMod('mod-a2-d')
      api.registerSmelt({ input: 'trigo-4', inputCount: 1, output: 'empanadillas', count: 8, time: 1 })
      api.clearMod('mod-a2-c')
      out.afterClearC = { count: smeltOf()?.count }
      api.clearMod('mod-a2-d')
      out.afterClearD = { count: smeltOf()?.count ?? null, secs: regs().fuels['tronco']?.seconds }
      api.clearMod('mod-a2-a')
      out.afterClearA = { count: smeltOf()?.count ?? null, secs: regs().fuels['tronco']?.seconds ?? null }
      apiMod.setCurrentMod('core')
      return out
    })()`)
    check('[1] A registra smelt/fuel y B sobrescribe', rollback.afterA?.count === 2 && rollback.afterA?.secs === 15 && rollback.afterB?.count === 5 && rollback.afterB?.secs === 99, JSON.stringify(rollback.afterB))
    check('[1] clearMod(B) restaura lo de A (smelt y fuel)', rollback.afterClearB?.count === 2 && rollback.afterClearB?.secs === 15 && rollback.afterClearB?.smeltMod === 'mod-a2-a', JSON.stringify(rollback.afterClearB))
    check('[1] desactivado C antes que D: no resucita C, queda A', rollback.afterClearC?.count === 8, JSON.stringify(rollback.afterClearC))
    check('[1] tras dar de baja D vuelve A; tras A no queda nada', rollback.afterClearD?.count === 2 && rollback.afterClearA?.count === null && rollback.afterClearA?.secs === null, JSON.stringify({ d: rollback.afterClearD, a: rollback.afterClearA }))

    // (4) Validación estricta smelt/fuel
    const hostile = await evaluate(`(async () => {
      const apiMod = await import('/assets/js/mods/api.js')
      const api = window.__mods.api
      const regs = () => api.getRegistries()
      const out = { results: {}, warningsBefore: regs().warnings.length }
      apiMod.setCurrentMod('harness-mod2')
      const trySmelt = (label, def) => { out.results[label] = api.registerSmelt(def) }
      trySmelt('inputInexistente', { input: 'no-existe-xyz', output: 'empanadillas', time: 1 })
      trySmelt('outputInexistente', { input: 'trigo-4', output: 'no-existe-xyz', time: 1 })
      trySmelt('inputCountTrue', { input: 'trigo-4', inputCount: true, output: 'empanadillas', time: 1 })
      trySmelt('count1e9', { input: 'trigo-4', output: 'empanadillas', count: 1e9, time: 1 })
      trySmelt('countString', { input: 'trigo-4', output: 'empanadillas', count: '3', time: 1 })
      trySmelt('time4000', { input: 'trigo-4', output: 'empanadillas', time: 4000 })
      out.results.fuelTrue = api.registerFuel('tronco', true)
      out.results.fuel1e9 = api.registerFuel('tronco', 1e9)
      out.results.fuelInexistente = api.registerFuel('no-existe-xyz', 10)
      out.fuelTroncoAfterHostile = regs().fuels['tronco']?.seconds ?? null
      out.validFuel = api.registerFuel('tronco', 20)?.seconds ?? null
      out.warningsAfter = regs().warnings.length
      out.anyHostileSmelt = regs().smelts.some(s => s.mod === 'harness-mod2')
      api.clearMod('harness-mod2')
      apiMod.setCurrentMod('core')
      out.fuelAfterClear = regs().fuels['tronco']?.seconds ?? null
      const ok = ['inputInexistente','outputInexistente','inputCountTrue','count1e9','countString','time4000','fuelTrue','fuel1e9','fuelInexistente']
      out.allRejected = ok.every(k => out.results[k] === null)
      return out
    })()`)
    check('[4] smelt/fuel hostiles rechazados (inexistente, true, 1e9, string, fuera de cota)', hostile.allRejected === true && hostile.validFuel === 20 && hostile.fuelTroncoAfterHostile === null && hostile.anyHostileSmelt === false, JSON.stringify(hostile).slice(0, 300))
    check('[4] cada rechazo dejó warning y clearMod limpia el válido', hostile.warningsAfter - hostile.warningsBefore >= 9 && hostile.fuelAfterClear === null, `warningsDelta=${hostile.warningsAfter - hostile.warningsBefore} fuelAfterClear=${hostile.fuelAfterClear}`)

    // (7) summon/effect reservados
    const reserved = await evaluate(`(async () => {
      const apiMod = await import('/assets/js/mods/api.js')
      const api = window.__mods.api
      apiMod.setCurrentMod('harness-mod2')
      const rSummon = api.registerCommand('summon', () => 'pwned')
      const rEffect = api.registerCommand('effect', () => 'pwned')
      apiMod.setCurrentMod('core')
      const execSummon = await window.__commands.execute('/summon zombie')
      const execEffect = await window.__commands.execute('/effect speed')
      const viaFacade = window.__commands.registerCommand('summon', () => 'pwned')
      return { rSummon, rEffect, execSummon, execEffect, viaFacadeName: viaFacade?.name ?? null }
    })()`)
    check('[7] api.registerCommand summon/effect rechazado (reservado)', reserved.rSummon === false && reserved.rEffect === false, JSON.stringify(reserved).slice(0, 200))
    check('[7] /summon y /effect son reales: ids desconocidos dan error claro (sin pwned)', /Entidad desconocida: zombie/.test(reserved.execSummon) && /Efecto desconocido: speed/.test(reserved.execEffect) && reserved.viaFacadeName === 'summon', JSON.stringify({ s: reserved.execSummon, e: reserved.execEffect, via: reserved.viaFacadeName }))

    // (5) HUD mínimo: solo draw monta; sin draw no monta y avisa
    clearEvents()
    const hud = await evaluate(`(async () => {
      const apiMod = await import('/assets/js/mods/api.js')
      const api = window.__mods.api
      apiMod.setCurrentMod('harness-hud2')
      globalThis.__hudDrawOnly = null
      api.registerHud({ id: 'hud-draw-only', create: () => {
        const v = { tag: 'draw-only', draw() { globalThis.__hudDrawCalls = (globalThis.__hudDrawCalls ?? 0) + 1 } }
        globalThis.__hudDrawOnly = v
        return v
      } })
      api.registerHud({ id: 'hud-sin-draw', create: () => ({ resize() {}, click() { return false } }) })
      await new Promise(r => setTimeout(r, 400))
      const ui = __game.frame.camera.ui ?? []
      const out = {
        drawOnlyMounted: ui.includes(globalThis.__hudDrawOnly),
        drawCalls: globalThis.__hudDrawCalls ?? 0,
        resizeDefault: typeof globalThis.__hudDrawOnly?.resize === 'function',
        clickDefault: globalThis.__hudDrawOnly?.click?.({ x: 0, y: 0 }),
      }
      api.clearMod('harness-hud2')
      await new Promise(r => setTimeout(r, 150))
      out.unmountedAfterClear = !(__game.frame.camera.ui ?? []).includes(globalThis.__hudDrawOnly)
      apiMod.setCurrentMod('core')
      return out
    })()`)
    await sleep(200)
    const hudWarn = getEvents().console.some(e => /hud-sin-draw/.test(e.text) && /sin draw/.test(e.text))
    check('[5] HUD con solo draw() monta (y se dibuja: draw llamado)', hud.drawOnlyMounted === true && hud.drawCalls > 0 && hud.resizeDefault === true && hud.clickDefault === false, JSON.stringify(hud))
    check('[5] HUD sin draw no monta y avisa por consola', hudWarn === true, `warn=${hudWarn} unmounted=${hud.unmountedAfterClear}`)
    check('[5] clearMod desmonta el HUD de solo draw', hud.unmountedAfterClear === true)

    // (2) Presupuesto único por tick: 9 ejecuciones facade en el mismo tick ≤ 8
    const budgetTick = await evaluate(`(async () => {
      await window.__commands.execute('/set bloque-comandos 120 20')
      await window.__commands.execute('/confirm')
      const cb = __game.shell.commandBlock
      cb.configure(120, 20, { text: '/say budget-tick', mode: 'impulse' })
      const before = cb.get(120, 20)?.runCount ?? 0
      // Mismo tick = misma ventana de 50 ms: se congela Date.now durante el
      // bucle para que la duración real (awaits) no cruce la ventana.
      const realNow = Date.now
      const frozen = realNow()
      Date.now = () => frozen
      let total = 0
      const perCall = []
      try {
        for (let i = 0; i < 9; i++) {
          const r = await cb.executeAt(120, 20)
          perCall.push(r.executed)
          total += r.executed
        }
      } finally {
        Date.now = realNow
      }
      const after = cb.get(120, 20)?.runCount ?? 0
      return { total, perCall, delta: after - before, lastError: cb.get(120, 20)?.lastError }
    })()`)
    check('[2] 9 ejecuciones facade en el mismo tick ejecutan ≤8', budgetTick.total <= 8 && budgetTick.delta <= 8 && budgetTick.total >= 1, JSON.stringify(budgetTick))
    check('[2] la 9ª recibe error de presupuesto agotado', /Presupuesto/.test(String(budgetTick.lastError ?? '')), JSON.stringify(budgetTick.perCall))

    // (3) Dispose durante repeat en vuelo (ÚLTIMO: destruye la shell)
    await evaluate(`(async () => {
      window.__commands.registerCommand('harness-slow', {
        usage: '/harness-slow', description: 'lento para dispose',
        run: async () => {
          globalThis.__slowN = (globalThis.__slowN ?? 0) + 1
          await new Promise(r => setTimeout(r, 300))
          return 'slow-ok'
        },
      })
      globalThis.__slowN = 0
      for (const x of [130, 131, 132]) {
        await window.__commands.execute('/set bloque-comandos ' + x + ' 20')
        await window.__commands.execute('/confirm')
        __game.shell.commandBlock.configure(x, 20, { text: '/harness-slow', mode: 'repeat' })
      }
      return true
    })()`)
    const disposeRes = await evaluate(`(async () => {
      const deadline = Date.now() + 5000
      while (!(globalThis.__slowN >= 1) && Date.now() < deadline)
        await new Promise(r => setTimeout(r, 10))
      const atDispose = globalThis.__slowN
      __game.shell.commandBlock.dispose()
      await new Promise(r => setTimeout(r, 1500))
      return { atDispose, final: globalThis.__slowN }
    })()`)
    check('[3] dispose en vuelo: no hay ejecuciones posteriores en el tick', disposeRes.atDispose === 1 && disposeRes.final === 1, JSON.stringify(disposeRes))

    const ev = getEvents()
    check('sin excepciones JS en a2', ev.exception.length === 0, JSON.stringify(ev.exception.slice(0, 2)))
  } finally {
    await close()
    console.log(`RESULTADO A2: PASS=${pass} FAIL=${fail}`)
    if (fail) process.exitCode = 1
  }
}
main().catch(e => { console.error(String(e?.stack ?? e)); process.exitCode = 1 })
