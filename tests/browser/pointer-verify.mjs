// Verificación del puerto de entradas y del asset del crosshair sin dependencias.
// Uso: node pointer-verify.mjs http://127.0.0.1:8765/
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const BASE = process.argv[2] ?? "http://127.0.0.1:8767/"
const TMP = process.env.MCP_TEST_OUT ?? new URL("../results/", import.meta.url).pathname
mkdirSync(TMP, { recursive: true })
const profile = join(TMP, `chrome-profile-${process.pid}`)
mkdirSync(profile, { recursive: true })

const chrome = spawn(process.env.CHROME_PATH ?? "chromium", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank",
], { stdio: "ignore" })

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function devtoolsPort() {
    const file = join(profile, "DevToolsActivePort")
    for (let i = 0; i < 100; i++) {
        try {
            return Number(readFileSync(file, "utf8").split("\n")[0])
        } catch {
            await sleep(100)
        }
    }
    throw new Error("chromium no publicó DevToolsActivePort")
}

let ws = null
try {
    const port = await devtoolsPort()
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const page = targets.find(t => t.type === "page")
    if (!page)
        throw new Error("no hay target de página en chromium")
    ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
        ws.onopen = resolve
        ws.onerror = reject
    })

    let nextId = 0
    const pending = new Map()
    const exceptions = []
    ws.onmessage = event => {
        const msg = JSON.parse(event.data)
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id)
            pending.delete(msg.id)
            if (msg.error)
                reject(new Error(JSON.stringify(msg.error)))
            else
                resolve(msg.result)
            return
        }
        if (msg.method === "Runtime.exceptionThrown")
            exceptions.push(`Runtime.exceptionThrown: ${msg.params.exceptionDetails.text}`)
        if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error")
            exceptions.push(`Log.error: ${msg.params.entry.text}`)
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++nextId
        pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async expression => {
        const res = await send("Runtime.evaluate", {
            expression, awaitPromise: true, returnByValue: true,
        })
        if (res.exceptionDetails)
            throw new Error(`evaluación fallida: ${res.exceptionDetails.text}`)
        return res.result.value
    }
    const waitReady = async () => {
        for (let i = 0; i < 100; i++) {
            const ready = await evaluate(
                "document.readyState === 'complete' && !!document.querySelector('canvas')",
            )
            if (ready)
                return
            await sleep(100)
        }
        throw new Error("la página no terminó de cargar")
    }

    await send("Runtime.enable")
    await send("Log.enable")
    await send("Page.enable")
    await send("Page.navigate", { url: BASE })
    await waitReady()

    const result = await evaluate(`(async () => {
        const out = {}
        const pageErrors = []
        window.addEventListener('error', e => pageErrors.push(String(e.message)))
        window.addEventListener('unhandledrejection', e => pageErrors.push('unhandled: ' + String(e.reason)))

        const mod = await import('/assets/js/inputs.js')
        const { keys, mouse, clearKeys } = mod
        out.exports = ['keys', 'mouse', 'keyDown', 'keyUp', 'clearKeys', 'destroy']
            .every(k => k in mod)
        out.mouseShape = ['x', 'y', 'inside', 'left', 'right'].every(k => k in mouse)

        const fireKey = (type, key, target) => (target || document).dispatchEvent(
            new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
        )

        // 1) Teclado ignorado mientras hay un campo de texto enfocado.
        const input = document.createElement('input')
        document.body.appendChild(input)
        input.focus()
        fireKey('keydown', 'a', input)
        out.typingBlocked = keys.a !== true
        input.blur()

        // 2) Teclado normal y callbacks.
        fireKey('keydown', 'a')
        out.keyDownWorks = keys.a === true
        let cbHit = false
        mod.keyDown('q', () => { cbHit = true })
        fireKey('keydown', 'q')
        out.callbackWorks = cbHit

        // 3) defaultPrevented en fase capture bloquea al listener de inputs.js.
        const preventer = ev => { if (ev.key === 'x') ev.preventDefault() }
        document.addEventListener('keydown', preventer, true)
        fireKey('keydown', 'x')
        document.removeEventListener('keydown', preventer, true)
        out.preventedBlocked = keys.x !== true

        // 4) clearKeys suelta estado de teclado y ratón.
        clearKeys()
        out.clearKeysWorks = keys.a === false
            && keys.mouseLeft === false && mouse.left === false

        // 5) Coordenadas relativas al canvas (lo desplazamos para notar la diferencia).
        const canvas = document.querySelector('canvas')
        const prevMargin = canvas.style.margin
        canvas.style.margin = '37px 0 0 41px'
        document.dispatchEvent(new MouseEvent('mousemove', {
            clientX: 200, clientY: 150, bubbles: true, cancelable: true,
        }))
        const rect = canvas.getBoundingClientRect()
        out.canvasOffset = { left: rect.left, top: rect.top }
        out.relativeCoords = Math.abs(mouse.x - (200 - rect.left)) < 0.01
            && Math.abs(mouse.y - (150 - rect.top)) < 0.01
        out.notGlobalCoords = mouse.x !== 200 && mouse.y !== 150
        out.insideTrue = mouse.inside === true
        document.dispatchEvent(new MouseEvent('mouseout', {
            bubbles: true, relatedTarget: null,
        }))
        out.insideFalse = mouse.inside === false

        document.dispatchEvent(new MouseEvent('mousedown', {
            button: 0, buttons: 1, bubbles: true, cancelable: true,
        }))
        out.mouseLeft = keys.mouseLeft === true && mouse.left === true
        document.dispatchEvent(new MouseEvent('mouseup', {
            button: 0, buttons: 0, bubbles: true, cancelable: true,
        }))
        out.mouseLeftUp = keys.mouseLeft === false && mouse.left === false
        clearKeys()
        canvas.style.margin = prevMargin
        input.remove()

        // 6) Asset del crosshair disponible y módulo listo para la cámara.
        const res = await fetch('/assets/images/crosshair.png')
        const buf = new Uint8Array(await res.arrayBuffer())
        const png = [137, 80, 78, 71, 13, 10, 26, 10]
        out.crosshairAsset = res.ok && png.every((b, i) => buf[i] === b)
        const ca = await import('/assets/js/graphics/game_assets.js')
        const img = ca.UI_GRAPHICS?.crosshair?.img
        if (img && !img.complete) {
            await new Promise(resolve => {
                const t = setTimeout(resolve, 3000)
                img.addEventListener('load', () => { clearTimeout(t); resolve() }, { once: true })
            })
        }
        out.crosshairModule = !!(ca.UI_GRAPHICS?.crosshair && img
            && img.src.includes('/assets/images/crosshair.png')
            && img.naturalWidth > 0)

        out.pageErrors = pageErrors
        return out
    })()`)

    // Screenshot de game.html tal como la ve el jugador.
    await send("Page.navigate", { url: new URL("game.html", BASE).href })
    await waitReady()
    await sleep(1200)
    // Colocamos el cursor en el centro para que el crosshair dibujado por la
    // cámara base quede visible en la captura.
    await evaluate(`document.dispatchEvent(new MouseEvent('mousemove', {
        clientX: 380, clientY: 220, bubbles: true, cancelable: true,
    }))`)
    await sleep(200)
    const drawInfo = await evaluate(`(async () => {
        const m = await import('/assets/js/inputs.js')
        const ctx2 = document.querySelector('canvas').getContext('2d')
        const px = ctx2.getImageData(Math.round(m.mouse.x), Math.round(m.mouse.y), 1, 1).data
        return { mouseX: m.mouse.x, mouseY: m.mouse.y, pixel: Array.from(px) }
    })()`)
    const shot = await send("Page.captureScreenshot", { format: "png" })
    const shotPath = join(TMP, "game.png")
    writeFileSync(shotPath, Buffer.from(shot.data, "base64"))

    const pageErrors = [...(result.pageErrors ?? [])]
    const checks = { ...result }
    delete checks.pageErrors
    delete checks.canvasOffset
    const failed = Object.entries(checks)
        .filter(([, value]) => value !== true)
        .map(([name]) => name)

    console.log(JSON.stringify({
        base: BASE,
        canvasOffset: result.canvasOffset,
        drawInfo,
        checks,
        failed,
        exceptions: exceptions.length,
        exceptionDetails: exceptions,
        pageErrors,
        screenshot: shotPath,
    }, null, 2))

    if (failed.length || exceptions.length || pageErrors.length)
        process.exitCode = 1
} catch (err) {
    console.error(String(err?.stack ?? err))
    process.exitCode = 1
} finally {
    if (ws)
        ws.close()
    chrome.kill("SIGTERM")
}
