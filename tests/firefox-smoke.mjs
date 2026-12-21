"use strict"
// Frente A (Etapa V.6): humo real de Firefox por WebDriver puro sobre HTTP.
// Sin dependencias npm: fetch a http://127.0.0.1:<puerto>/session (geckodriver).
//   node tests/firefox-smoke.mjs http://127.0.0.1:8801/ [puerto-wd]
// Si geckodriver no está disponible, sale con código 0 y SKIP explícito
// (nunca finge PASS). Comprueba arranque, canvas pintado, localStorage,
// teclado, apertura/cierre de GUI y window.onerror.
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8801').replace(/\/*$/, '')
const WD_PORT = Number(process.argv[3]) || Number(process.env.WD_PORT) || 4444
const WD = `http://127.0.0.1:${WD_PORT}`
const URL = `${BASE}/game.html?world=debug`

const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function wdFetch(path, method = 'GET', body = null) {
  const res = await fetch(`${WD}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  })
  const json = await res.json().catch(() => ({}))
  return { ok: res.ok, json }
}
const js = (session, script, args = []) =>
  wdFetch(`/session/${session}/execute/sync`, 'POST', { script, args })
    .then(r => {
      if (r.json?.value?.error)
        throw new Error(`WebDriver execute: ${r.json.value.message ?? JSON.stringify(r.json.value)}`)
      return r.json?.value
    })

// --- disponibilidad: SKIP honesto, sin inventar PASS ---
// En CI geckodriver se arranca en segundo plano justo antes: se espera hasta
// ~10 s a que escuche (antes se consultaba una vez y salía SKIP por carrera).
let status = null
let lastErr = null
for (let i = 0; i < 20; i++) {
  try {
    status = await wdFetch('/status')
    if (status?.ok) break
  } catch (e) { lastErr = e }
  await sleep(500)
}
if (!status) {
  console.log(`SKIP geckodriver no disponible en ${WD}: ${lastErr?.message ?? 'sin respuesta'}`)
  process.exit(0)
}
if (!status.ok || status.json?.value?.ready == null) {
  console.log(`SKIP geckodriver no responde en ${WD}: ${JSON.stringify(status.json).slice(0, 200)}`)
  process.exit(0)
}

let session = null
try {
  const created = await wdFetch('/session', 'POST', {
    capabilities: { alwaysMatch: {
      browserName: 'firefox',
      'moz:firefoxOptions': { args: ['-headless'] },
    } },
  })
  if (!created.ok || !created.json?.value?.sessionId) {
    console.log(`SKIP no se pudo crear sesión Firefox (${JSON.stringify(created.json).slice(0, 200)})`)
    process.exit(0)
  }
  session = created.json.value.sessionId
  const nav = await wdFetch(`/session/${session}/url`, 'POST', { url: URL })
  check('navegación a game.html?world=debug', nav.ok, JSON.stringify(nav.json?.value ?? {}))

  // Espera de ESTADO (no sleep a ojo): bucle real con splash retirado.
  let boot = null
  for (let i = 0; i < 120; i++) {
    boot = await js(session, `return {
      game: !!window.__game,
      boot: document.documentElement.dataset.boot ?? null,
      modsBoot: document.documentElement.dataset.modsBoot ?? null,
      snapshot: !!(window.__game && typeof window.__game.snapshot === 'function'),
    }`).catch(() => null)
    if (boot?.game && boot?.boot === 'ready') break
    await sleep(250)
  }
  check('arranque real: __game + snapshot + splash retirado',
    !!boot?.game && boot?.boot === 'ready' && !!boot?.snapshot && boot?.modsBoot !== 'error',
    JSON.stringify(boot))
  await js(session, `window.__wdErrors = []; window.onerror = (...a) => { window.__wdErrors.push(String(a[0])); return false }; return true`)

  const canvas = await js(session, `return (() => {
    const c = document.querySelector('canvas')
    if (!c || !c.width || !c.height) return { w: 0, h: 0, painted: 0 }
    const d = c.getContext('2d').getImageData(0, 0, Math.min(c.width, 96), Math.min(c.height, 96)).data
    let painted = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] || d[i + 1] || d[i + 2]) painted++
    return { w: c.width, h: c.height, painted }
  })()`)
  check('canvas pintado (píxeles no negros)', canvas?.painted > 0, JSON.stringify(canvas))

  const store = await js(session, `return (() => {
    try {
      const k = '__wd_probe'
      localStorage.setItem(k, '1')
      const v = localStorage.getItem(k)
      localStorage.removeItem(k)
      return { ok: v === '1', worlds: localStorage.getItem('mcp.worlds.v1') !== undefined }
    } catch (e) { return { ok: false, error: String(e) } }
  })()`)
  check('localStorage accesible (lectura/escritura)', store?.ok, JSON.stringify(store))

  const before = await js(session, `return (() => { const p = window.__game.snapshot().player
    return p && Number.isFinite(p.x) ? { x: p.x, y: p.y } : null })()`)
  const actions = (key, ms) => ({
    actions: [{ type: 'key', id: 'wd', sourceKey: key, actions: [
      { type: 'keyDown', value: key }, { type: 'pause', duration: ms }, { type: 'keyUp', value: key },
    ] }],
  })
  const pressed = await wdFetch(`/session/${session}/actions`, 'POST', actions('d', 700))
  await sleep(250)
  const after = await js(session, `return (() => { const p = window.__game.snapshot().player
    return p && Number.isFinite(p.x) ? { x: p.x, y: p.y } : null })()`)
  check('teclado real CDP/WebDriver: moverse con d',
    pressed.ok && !!before && !!after && after.x > before.x + 0.1,
    JSON.stringify({ before, after, ok: pressed.ok }))

  // GUI: E abre el inventario (modal) y E lo cierra; isUiBlocking es la única regla.
  await wdFetch(`/session/${session}/actions`, 'POST', actions('e', 80))
  await sleep(300)
  const opened = await js(session, `return !!(window.__game.isUiBlocking && window.__game.isUiBlocking())`)
  await wdFetch(`/session/${session}/actions`, 'POST', actions('e', 80))
  await sleep(300)
  const closed = await js(session, `return !!(window.__game.isUiBlocking && window.__game.isUiBlocking())`)
  check('GUI: E abre y cierra el inventario', opened === true && closed === false,
    JSON.stringify({ opened, closed }))

  await wdFetch(`/session/${session}/actions`, 'POST', actions('f', 120))
  await sleep(200)
  const errors = await js(session, `return window.__wdErrors ?? []`)
  check('sin errores JS (window.onerror)', Array.isArray(errors) && errors.length === 0,
    JSON.stringify(errors))
} catch (e) {
  check('ejecución WebDriver', false, e?.stack ?? String(e))
} finally {
  if (session) await wdFetch(`/session/${session}`, 'DELETE').catch(() => {})
}

const pass = results.filter(r => r.pass).length
console.log(`\nTOTAL: ${pass}/${results.length} PASS · FAIL=${results.length - pass}`)
process.exit(pass === results.length ? 0 : 1)
