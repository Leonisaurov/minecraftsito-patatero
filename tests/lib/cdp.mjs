"use strict"
// CDP harness: Chrome DevTools Protocol over the global WebSocket in Node 22.
// Sin dependencias de terceros. Configuración por entorno:
//   CHROME_PATH     ruta al ejecutable de Chromium/Chrome
//   MCP_TEST_OUT    directorio de resultados (defecto: <repo>/tests/results)
import { spawn } from 'node:child_process'
import {
  existsSync, readdirSync, rmSync, mkdtempSync, mkdirSync,
  readFileSync, statSync, writeFileSync,
} from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const CHROMIUM_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter(Boolean)
const CHROMIUM = CHROMIUM_CANDIDATES.find(p => existsSync(p)) ?? CHROMIUM_CANDIDATES[0]
export const OUT = process.env.MCP_TEST_OUT
  ?? new URL('../results/', import.meta.url).pathname

let child = null
let currentProfile = null
let ws = null
let nextId = 1
let endpoint = null
const pending = new Map()
const events = { console: [], log: [], exception: [], network: [], all: [] }
let stderrTail = ''
// V.6: perfiles temporales creados por el arnés. Registro único para borrarlos
// en cleanupSync/close/exit, aunque la suite muera con SIGKILL (el barrido de
// la siguiente ejecución se encarga entonces, leyendo el .pid de cada perfil).
const managedProfiles = new Set()

export const getEvents = () => events
export const clearEvents = () => {
  events.console.length = 0
  events.log.length = 0
  events.exception.length = 0
  events.network.length = 0
  events.all.length = 0
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Q-V5-010 + V.6: cada perfil de Chromium pesa ~100 MB. Al matar una suite por
 * timeout, límite de pasos o SIGKILL no se llama a close(), y el perfil queda
 * huérfano. Dos defensas: (1) tempProfile() registra TODOS los perfiles que
 * crea el arnés y cleanupSync() los borra en exit/uncaught/close; (2) cada
 * perfil lleva un .pid, y sweepOrphanProfiles() (llamado por launch) barre
 * OUT y ~/Develop/.tmp/*profile* borrando los que ya no tienen dueño vivo.
 */
function removeProfile(profile) {
  if (!profile) return
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
  managedProfiles.delete(profile)
  if (currentProfile === profile) currentProfile = null
}

/** Crea un perfil gestionado, dentro de OUT; si OUT no escribible, en .tmp. */
export function tempProfile(prefix = 'mcp-profile-') {
  const base = String(prefix).replace(/-+$/, '')
  let dir = null
  try {
    mkdirSync(OUT, { recursive: true })
    dir = mkdtempSync(path.join(OUT, `${base}-`))
  } catch {
    dir = mkdtempSync(path.join(os.homedir(), 'Develop/.tmp', `${base}-`))
  }
  try { writeFileSync(path.join(dir, '.pid'), String(process.pid)) } catch {}
  managedProfiles.add(dir)
  return dir
}

export function cleanupSync() {
  try { child?.kill('SIGKILL') } catch {}
  child = null
  try { ws?.close() } catch {}
  ws = null
  for (const p of [...managedProfiles]) removeProfile(p)
  removeProfile(currentProfile)
  managedProfiles.clear()
  currentProfile = null
}

function alivePid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}

const TWO_HOURS = 2 * 60 * 60 * 1000
function orphanProfile(dir, name, now) {
  // Perfil viejo sin .pid: legado de suites no migradas. Sólo se toca si
  // tiene más de 2 h, para no borrar el perfil de una suite en marcha.
  const pidFile = path.join(dir, '.pid')
  if (existsSync(pidFile)) {
    let pid = NaN
    try { pid = Number(readFileSync(pidFile, 'utf8').trim()) } catch {}
    return !alivePid(pid) && pid !== process.pid
  }
  const legacy = /^chrome-profile-(\d+)$/.exec(name)
  if (legacy) {
    const pid = Number(legacy[1])
    return !alivePid(pid) && pid !== process.pid
  }
  if (/(^|[-_])profile/i.test(name)) {
    try { return now - statSync(dir).mtimeMs > TWO_HOURS } catch { return false }
  }
  return false
}

export function sweepOrphanProfiles() {
  const now = Date.now()
  const roots = [
    OUT,
    path.join(os.homedir(), 'Develop/.tmp'),
  ]
  const seen = new Set()
  let removed = 0
  for (const root of roots) {
    let names = []
    try { names = readdirSync(root) } catch { continue }
    for (const name of names) {
      const dir = path.join(root, name)
      if (seen.has(dir)) continue
      seen.add(dir)
      let isDir = false
      try { isDir = statSync(dir).isDirectory() } catch { continue }
      if (!isDir || managedProfiles.has(dir)) continue
      if (!orphanProfile(dir, name, now)) continue
      removeProfile(dir)
      removed++
    }
  }
  return removed
}

process.on('exit', cleanupSync)
process.on('uncaughtException', err => {
  console.error('[cdp] excepción no capturada:', err?.stack ?? err)
  cleanupSync()
  process.exit(1)
})
process.on('unhandledRejection', err => {
  console.error('[cdp] rechazo no manejado:', err?.stack ?? err)
  cleanupSync()
  process.exit(1)
})

/**
 * Helper inyectado en toda página: coordenada de PANTALLA del centro de una
 * tesela del mundo, inversa exacta de `Camera.draw`. La geometría dejó de ser
 * un cuadrado centrado (Etapa V.5): el eje x usa `tile_offset_x` (depende de
 * las columnas visibles) y el eje y `tile_offset`, ambos con la traslación
 * fraccionaria de la cámara. Antes cada sonda repetía `+2` / `+3` a mano.
 */
export const AIM_SOURCE = `
window.__tileScreen = (bx, by) => {
  const cam = (window.__game && window.__game.frame && window.__game.frame.camera) || window.__world?.camera
  if (!cam || !cam.offset) return null
  const rx = Math.floor(cam.position.x)
  const ry = Math.floor(cam.position.y)
  const fx = cam.position.x - rx
  const fy = cam.position.y - ry
  const offX = cam.tile_offset_x ?? cam.tile_offset
  return {
    x: cam.offset.x + (bx - rx + offX - fx + 0.5) * cam.tile_size,
    y: cam.offset.y + (ry - by + cam.tile_offset + fy + 0.5) * cam.tile_size,
  }
}
window.__tileSelected = (bx, by, tol = 0) => {
  const cam = (window.__game && window.__game.frame && window.__game.frame.camera) || window.__world?.camera
  const t = cam && cam.selected_tile
  if (!t) return false
  return Math.abs(t.x - bx) <= tol && Math.abs(t.y - by) <= tol
}
`

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

async function waitForEndpoint(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (res.ok) {
        const targets = await res.json()
        const page = targets.find(t => t.type === 'page') ?? targets[0]
        if (page?.webSocketDebuggerUrl)
          return page.webSocketDebuggerUrl
      }
    } catch {}
    await sleep(100)
  }
  throw new Error(`CDP endpoint not ready on port ${port}. chromium stderr: ${stderrTail.slice(-1000)}`)
}

export async function launch({
  url = null,
  port = null,
  width = 1280,
  height = 720,
  profile = null,
} = {}) {
  endpoint = port ?? await freePort()
  sweepOrphanProfiles()
  profile ??= path.join(OUT, `chrome-profile-${process.pid}`)
  currentProfile = profile
  await mkdir(profile, { recursive: true })
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--hide-scrollbars',
    `--remote-debugging-port=${endpoint}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ]
  child = spawn(CHROMIUM, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  child.stderr.on('data', chunk => {
    stderrTail = (stderrTail + chunk.toString()).slice(-8000)
  })
  const debuggerUrl = await waitForEndpoint(endpoint)
  await connect(debuggerUrl)
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Network.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: AIM_SOURCE })
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  })
  if (url)
    await navigate(url)
  return { port: endpoint, profile, pid: child.pid }
}

export async function connect(debuggerUrl) {
  if (ws)
    return ws
  ws = new WebSocket(debuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', err => reject(new Error(`WebSocket error: ${err.message}`)), { once: true })
  })
  ws.addEventListener('message', ev => {
    let msg
    try { msg = JSON.parse(ev.data) } catch { return }
    if (msg.id != null) {
      const slot = pending.get(msg.id)
      if (!slot)
        return
      pending.delete(msg.id)
      clearTimeout(slot.timer)
      if (msg.error)
        slot.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`))
      else
        slot.resolve(msg.result ?? {})
      return
    }
    if (!msg.method)
      return
    const p = msg.params ?? {}
    let record = null
    if (msg.method === 'Runtime.consoleAPICalled') {
      record = {
        source: 'console',
        type: p.type,
        text: (p.args ?? []).map(a => a.value ?? a.description ?? a.type).join(' '),
      }
      events.console.push(record)
    } else if (msg.method === 'Log.entryAdded') {
      record = { source: 'log', level: p.entry?.level, text: p.entry?.text ?? '' }
      events.log.push(record)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails ?? {}
      record = {
        source: 'exception',
        text: d.exception?.description ?? d.text ?? 'exception',
        url: d.url ?? '',
        line: d.lineNumber ?? null,
      }
      events.exception.push(record)
    } else if (msg.method === 'Network.loadingFailed') {
      record = { source: 'network', text: p.errorText ?? 'network error' }
      events.network.push(record)
    }
    if (record)
      events.all.push(record)
  })
  return ws
}

export function send(method, params = {}, timeoutMs = 15000) {
  if (!ws || ws.readyState !== WebSocket.OPEN)
    throw new Error(`CDP socket not open (${ws?.readyState})`)
  const id = nextId++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`CDP timeout: ${method}`))
    }, timeoutMs)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

export async function evaluate(expr) {
  const r = await send('Runtime.evaluate', {
    expression: expr,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  })
  if (r.exceptionDetails) {
    const d = r.exceptionDetails
    throw new Error(`evaluate exception: ${d.exception?.description ?? d.text}`)
  }
  if (r.result?.subtype === 'error')
    throw new Error(`evaluate error: ${r.result.description}`)
  return r.result?.value
}

export async function navigate(url) {
  await send('Page.navigate', { url })
  await waitFor(() => document.readyState === 'complete', 15000)
  await sleep(150)
}

export async function waitFor(expr, timeoutMs = 5000, stepMs = 100) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await evaluate(`Boolean(${expr})`)
      if (last)
        return true
    } catch (err) {
      last = err.message
    }
    await sleep(stepMs)
  }
  throw new Error(`waitFor timeout (${timeoutMs}ms): ${expr}; last=${last}`)
}

export async function shot(file) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const target = path.isAbsolute(file) ? file : path.join(OUT, file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, Buffer.from(r.data, 'base64'))
  return target
}

const VK = {
  Enter: 13, Escape: 27, Backspace: 8, Tab: 9, ' ': 32,
  ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39,
}

export async function key(keyName, code = null) {
  const codeName = code ?? keyName
  const vk = VK[keyName] ?? (keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0)
  const printable = keyName.length === 1
  const base = {
    key: keyName,
    code: codeName,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
  }
  const down = {
    type: 'keyDown', ...base,
    ...(printable ? { text: keyName, unmodifiedText: keyName } : {}),
  }
  await send('Input.dispatchKeyEvent', down)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
}

export async function typeText(str) {
  await send('Input.insertText', { text: String(str) })
}

export async function click(x, y) {
  const px = Math.round(x)
  const py = Math.round(y)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py })
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: px, y: py, button: 'left', buttons: 1, clickCount: 1,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: px, y: py, button: 'left', buttons: 0, clickCount: 1,
  })
  await sleep(80)
}

export async function close() {
  // SIGKILL (timeout del runner) no dispara 'exit'; en ese caso el barrido de
  // launch() se encarga. Aquí sí hay cierre cooperativo.
  await sleep(300)
  cleanupSync()
}
