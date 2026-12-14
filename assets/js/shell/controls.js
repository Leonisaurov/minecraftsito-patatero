"use strict"

import {
    keys, keyDown, clearKeys, setVirtualButton, clearVirtualButtons, onWheel, onPinch,
} from '../inputs.js'
import {
    zoomBy, setZoomFactor, cycleZoomMode, onZoomChange, readZoomState, zoomLabel,
} from '../game/zoom.js'

/**
 * Vocabulario canónico de acciones. Los valores son las teclas que ya usaba
 * `game.js` ('a', 'd', 'w', 's', ' ', 'e'), para que el juego y el shell táctil
 * compartan un único nombre por acción.
 */
export const ACTIONS = Object.freeze({
    UP: 'w',
    DOWN: 's',
    LEFT: 'a',
    RIGHT: 'd',
    INTERACT: ' ',
    INVENTORY: 'e',
})

// Ataque: tecla propia, NO miembro de ACTIONS (el gate exige ese JSON exacto).
export const ATTACK_KEY = 'f'

/** Alias de teclado por acción; incluye las flechas que ya aceptaba la base. */
export const ACTION_KEYS = Object.freeze({
    [ACTIONS.UP]: ['w', 'ArrowUp'],
    [ACTIONS.DOWN]: ['s', 'ArrowDown'],
    [ACTIONS.LEFT]: ['a', 'ArrowLeft'],
    [ACTIONS.RIGHT]: ['d', 'ArrowRight'],
    [ACTIONS.INTERACT]: [' '],
    [ACTIONS.INVENTORY]: ['e'],
    [ATTACK_KEY]: [ATTACK_KEY],
})

const held = new Set()
let device = null

/** Dispositivo táctil opcional que recibe `move(action)` al pulsar una tecla. */
export const set_device = d => { device = d }

/** Verdadero si la acción está pulsada por teclado o retenida por el control táctil. */
export const is_pressed = action =>
    held.has(action) || (ACTION_KEYS[action] ?? []).some(key => !!keys[key])

/**
 * UNA curva para el joystick (segunda consolidación). Antes había doble
 * zona muerta (corte geométrico 0.22·radius al calcular el vector + umbrales
 * digitales ±0.38 sobre el raw); ahora hay una sola transformación:
 *
 *   m = magnitud cruda del pulgar en [0, 1] (distancia/radius, recortada)
 *   shaped = clamp((m − dz) / (1 − dz), 0, 1)        (dz = stickDeadzone)
 *   salida = shaped^1.6 con el signo del componente
 *
 * `dz` viene del ajuste persistido `stickDeadzone` (defecto 0.18, rango
 * [0.05, 0.4], dueño `shell/worlds.js` vía la fachada `__settings`) y se lee
 * AL EMPEZAR cada gesto (sin coste por frame). Por debajo de dz la salida es
 * 0 EXACTO (sin deriva). Las teclas digitales left/right/up/down derivan de
 * ESA MISMA salida con umbral ±0.55: no hay segundo umbral sobre el raw.
 * `game.js` escala la aceleración horizontal con `axisX()` cuando el
 * cluster está activo; el teclado sigue siendo digital.
 */
export const STICK_DEADZONE = 0.18
export const STICK_DEADZONE_MIN = 0.05
export const STICK_DEADZONE_MAX = 0.4
export const STICK_CURVE_EXPONENT = 1.6
export const STICK_DIGITAL_THRESHOLD = 0.55

const clampDeadzone = value =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.min(STICK_DEADZONE_MAX, Math.max(STICK_DEADZONE_MIN, value))
        : STICK_DEADZONE

/** Magnitud moldeada en [0, 1] para una magnitud cruda `m` en [0, 1]. */
export const shapeStickMagnitude = (m, dz = STICK_DEADZONE) => {
    const a = Math.abs(Number(m) || 0)
    const dead = clampDeadzone(dz)
    if (a <= dead)
        return 0
    const shaped = Math.min(1, (a - dead) / (1 - dead))
    return Math.pow(shaped, STICK_CURVE_EXPONENT)
}

/** Salida en [−1, 1] de un componente crudo (signo × magnitud moldeada). */
export const shapeStickAxis = (raw, dz = STICK_DEADZONE) =>
    Math.sign(Number(raw) || 0) * shapeStickMagnitude(raw, dz)

let axisXValue = 0
let axisYValue = 0
// Zona muerta del gesto en curso (se fija en `pointerdown` del stick).
let gestureDeadzone = STICK_DEADZONE

export const axisX = () => axisXValue
export const axisY = () => axisYValue
export const currentStickDeadzone = () => gestureDeadzone

/**
 * Lee `stickDeadzone` de la fachada de ajustes si existe (defensivo: en la
 * partida la publica `game-shell.js` como `__settings`); si no, intenta el
 * JSON crudo de `mcp.settings.v1`. Nunca lanza.
 */
export const readStickDeadzone = () => {
    try {
        const value = globalThis.__settings?.get?.()?.stickDeadzone
        if (typeof value === 'number' && Number.isFinite(value))
            return clampDeadzone(value)
    } catch {}
    try {
        const raw = globalThis.localStorage?.getItem('mcp.settings.v1')
        const parsed = raw ? JSON.parse(raw) : null
        const value = parsed?.stickDeadzone ?? parsed?.value?.stickDeadzone
        if (typeof value === 'number' && Number.isFinite(value))
            return clampDeadzone(value)
    } catch {}
    return STICK_DEADZONE
}

/** Mantiene una acción pulsada mientras el dedo está sobre un control táctil. */
export const set_hold = (action, on) => {
    if (on)
        held.add(action)
    else
        held.delete(action)
}

/**
 * Cada instalación registra aquí cómo soltar TODAS sus zonas activas. Así
 * `clear_pressed()` (consola) deja el stick y los botones en reposo, sin teclas
 * pegadas. No confundir con `held`: éstas son zonas geométricas del dedo.
 */
const zoneReleasers = new Set()

/** Suelta teclado, botones de ratón y zonas táctiles a la vez. */
export function clear_pressed() {
    held.clear()
    axisXValue = 0
    axisYValue = 0
    for (const release of [...zoneReleasers])
        release()
    // Tras los keyup sintéticos: inputs.js ignora mouseup si hay un campo
    // enfocado, así que el estado de ratón se limpia de forma directa.
    clearKeys()
    clearVirtualButtons()
}

// Sin listeners propios: sólo callbacks sobre el estado que publica inputs.js.
for (const [action, keyList] of Object.entries(ACTION_KEYS))
    for (const key of keyList)
        keyDown(key, () => device?.move?.(action))

const isTypingTarget = el =>
    !!el && (
        (typeof HTMLInputElement !== 'undefined' && el instanceof HTMLInputElement) ||
        (typeof HTMLTextAreaElement !== 'undefined' && el instanceof HTMLTextAreaElement) ||
        el.isContentEditable === true
    )

/** Consola abierta o campo de texto enfocado: no se emite entrada de juego. */
const inputBlocked = () =>
    globalThis.__commands?.isOpen === true ||
    isTypingTarget(globalThis.document?.activeElement)

// Zoom de escritorio: rueda y −/= continuos, Z cambia de preset. Las teclas
// se suscriben aquí (en vez de tocar game.js, que es del Frente B) y se
// ignoran mientras haya un menú/consola abierta. En móvil mandan los botones
// y la pinza de `inputs.js`.
const zoomGuard = () => !inputBlocked() && !uiBlocked()
onWheel(dir => { if (zoomGuard()) zoomBy(dir > 0 ? 1.12 : 1 / 1.12) })
for (const [key, factor] of [['-', 1 / 1.12], ['=', 1.12], ['+', 1.12],
    ['NumpadSubtract', 1 / 1.12], ['NumpadAdd', 1.12]])
    keyDown(key, () => { if (zoomGuard()) zoomBy(factor) })
keyDown('z', () => { if (zoomGuard()) cycleZoomMode(1) })

function emitKey(type, key) {
    if (typeof document === 'undefined')
        return
    try {
        document.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }))
    } catch {}
}

/** ¿Hay un menú/modal encima? (`game.js` publica `isUiBlocking` en `__game`). */
const uiBlocked = () => {
    try { return globalThis.__game?.isUiBlocking?.() === true } catch { return false }
}

// COLOCAR usa `inputs.setVirtualButton('right', down)`: fija
// `keys.mouseRight` (lo que polea game.js para interactuar) sin emitir un
// mousedown sintético ni teletransportar `mouse.x/y` a la posición del
// botón. MINAR mantiene la tecla de ataque 'f' (`ATTACK_KEY`): es la otra
// vía que game.js polea (`is_pressed(ATTACK_KEY)`) y no rompe nada.

function isTouchDevice() {
    if (globalThis.navigator?.maxTouchPoints > 0)
        return true
    try { return globalThis.matchMedia?.('(pointer: coarse)').matches === true } catch {}
    return false
}

/**
 * Controles táctiles tipo Minecraft: stick analógico a la izquierda y cuatro
 * botones de acción a la derecha. El stick publica en el thumb las variables
 * CSS `--stick-x` / `--stick-y` en PÍXELES, desplazamiento respecto al centro
 * en el rango `[-R, +R]` (R = mitad del lado de `.mcp-stick-base`). En reposo
 * se quitan ambas variables. El dueño del CSS puede hacer, por ejemplo,
 * `transform: translate(var(--stick-x, 0px), var(--stick-y, 0px))`.
 *
 * No se escribe ningún estilo inline: la forma la decide `main.css`.
 */
export function installTouchControls(options = {}) {
    const mode = typeof options.mode === 'string' ? options.mode : 'auto'
    const enabled = mode === 'on' || (mode === 'auto' && isTouchDevice())
    if (!enabled || typeof document === 'undefined')
        return () => {}

    const root = document.createElement('div')
    root.id = 'mcp-touch-controls'

    const stick = document.createElement('div')
    stick.className = 'mcp-stick'
    const base = document.createElement('div')
    base.className = 'mcp-stick-base'
    const thumb = document.createElement('div')
    thumb.className = 'mcp-stick-thumb'
    thumb.setAttribute('aria-label', 'Joystick')
    base.appendChild(thumb)
    stick.appendChild(base)

    const actions = document.createElement('div')
    actions.className = 'mcp-actions'

    // Cada zona recuerda QUÉ dedo la posee: soltar el stick no debe liberar un
    // botón que sigue presionado con otra mano.
    const active = new Map()          // zona -> pointerId
    const STICK_ZONES = new Set(['left', 'right', 'down', 'up'])
    let upArmed = true                // el tap de salto sólo se dispara al entrar
    let pointerId = null
    let radius = 52
    // Recorrido visual del pulgar: R menos su radio, para que no se salga del
    // aro. La lógica (dead-zone y umbrales) usa el vector normalizado original.
    let travel = 29
    let center = { x: 0, y: 0 }

    const setThumb = (x, y) => {
        if (x === 0 && y === 0) {
            thumb.style.removeProperty('--stick-x')
            thumb.style.removeProperty('--stick-y')
            return
        }
        const dist = Math.hypot(x, y)
        const scale = dist > travel ? travel / dist : 1
        thumb.style.setProperty('--stick-x', `${(x * scale).toFixed(2)}px`)
        thumb.style.setProperty('--stick-y', `${(y * scale).toFixed(2)}px`)
    }

    /** Tap de borde: mantiene la tecla dos frames para que `update()` la vea,
     *  pero la suelta enseguida para no volver a saltar al aterrizar. */
    const tap = (action, key) => {
        set_hold(action, true)
        emitKey('keydown', key)
        const release = () => {
            set_hold(action, false)
            emitKey('keyup', key)
        }
        if (typeof requestAnimationFrame === 'function')
            requestAnimationFrame(() => requestAnimationFrame(release))
        else
            release()
    }

    /** Libera una zona sólo si `pointerId` es su dueño (omitido = liberar todo). */
    const releaseZone = (zone, pointerId) => {
        if (!active.has(zone) || (pointerId !== undefined && active.get(zone) !== pointerId))
            return false
        active.delete(zone)
        if (zone === 'left' || zone === 'right' || zone === 'down') {
            const key = zone === 'left' ? ACTIONS.LEFT
                : zone === 'right' ? ACTIONS.RIGHT : ACTIONS.DOWN
            set_hold(key, false)
            emitKey('keyup', key)
        } else if (zone === 'attack') {
            set_hold(ATTACK_KEY, false)
            emitKey('keyup', ATTACK_KEY)
        } else if (zone === 'interact') {
            setVirtualButton('right', false)
        }
        // 'up', 'jump' e 'inventory' son taps: su propio `tap` emite el keyup.
        return true
    }

    /** Sólo para blur, consola abierta y cleanup: suelta TODOS los dedos. */
    const releaseAll = () => {
        for (const zone of [...active.keys()])
            releaseZone(zone)
        upArmed = true
        pointerId = null
        axisXValue = 0
        axisYValue = 0
        setThumb(0, 0)
    }
    zoneReleasers.add(releaseAll)

    // Oculta el cluster mientras hay un menú modal y suelta lo retenido en
    // la transición a bloqueado: al desbloquear NO se rearma nada hasta un
    // nuevo pointerdown (las zonas quedan vacías). El sondeo se dispara en
    // cada evento táctil (guard) y a intervalos, para que abrir un menú con
    // los dedos quietos también oculte el cluster.
    let wasBlocked = false
    const syncBlocked = () => {
        const blockedNow = inputBlocked() || uiBlocked()
        root.classList.toggle('mcp-touch-blocked', blockedNow)
        if (blockedNow)
            root.setAttribute('aria-hidden', 'true')
        else
            root.removeAttribute('aria-hidden')
        if (blockedNow && !wasBlocked) {
            releaseAll()
            clearKeys()
            clearVirtualButtons()
        }
        wasBlocked = blockedNow
        return blockedNow
    }

    /** Si la consola/un menú se abrió con el dedo dentro, no emitir y soltar. */
    const guard = () => {
        if (!syncBlocked())
            return true
        releaseAll()
        clearKeys()
        clearVirtualButtons()
        return false
    }

    const applyStick = ev => {
        if (!guard())
            return
        const dx = ev.clientX - center.x
        const dy = ev.clientY - center.y
        const dist = Math.hypot(dx, dy)
        // Vector crudo SIN corte previo: magnitud m en [0, 1] y componentes
        // proporcionales (la única zona muerta es la de la curva, abajo).
        const m = dist > 0 ? Math.min(1, dist / radius) : 0
        const ux = dist > 0 ? dx / dist : 0
        const uy = dist > 0 ? dy / dist : 0
        const shaped = shapeStickMagnitude(m, gestureDeadzone)
        axisXValue = shaped * ux
        axisYValue = shaped * uy
        setThumb(ux * m * radius, uy * m * radius)

        // Digitales de la MISMA salida moldeada (umbral único ±0.55).
        const want = new Set()
        if (axisXValue > STICK_DIGITAL_THRESHOLD)
            want.add('right')
        else if (axisXValue < -STICK_DIGITAL_THRESHOLD)
            want.add('left')
        if (axisYValue > STICK_DIGITAL_THRESHOLD)
            want.add('down')
        else if (axisYValue < -STICK_DIGITAL_THRESHOLD)
            want.add('up')
        else
            upArmed = true          // rearmar el tap al volver al centro

        for (const [zone, owner] of [...active])
            if (STICK_ZONES.has(zone) && owner === pointerId && !want.has(zone))
                releaseZone(zone, pointerId)
        for (const zone of want) {
            if (active.has(zone))
                continue
            active.set(zone, pointerId)
            if (zone === 'up') {
                if (upArmed) {
                    upArmed = false
                    tap(ACTIONS.INTERACT, ' ')
                }
            } else if (zone === 'jump') {
                tap(' ', ' ')
            } else if (zone === 'inventory') {
                tap(ACTIONS.INVENTORY, ACTIONS.INVENTORY)
            } else {
                const key = zone === 'left' ? ACTIONS.LEFT
                    : zone === 'right' ? ACTIONS.RIGHT : zone === 'down' ? ACTIONS.DOWN : ATTACK_KEY
                set_hold(key, true)
                emitKey('keydown', key)
            }
        }
    }

    const onStickDown = ev => {
        if (!guard())
            return
        ev.preventDefault()
        if (pointerId !== null)
            return
        const rect = base.getBoundingClientRect()
        const thumbRect = thumb.getBoundingClientRect()
        radius = Math.max(1, (Math.min(rect.width, rect.height) || 104) / 2)
        const thumbRadius = Math.min(thumbRect.width, thumbRect.height) / 2 || 23
        travel = Math.max(1, radius - thumbRadius)
        center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        gestureDeadzone = readStickDeadzone() // ajuste al empezar el gesto
        pointerId = ev.pointerId
        try { base.setPointerCapture(ev.pointerId) } catch {}
        applyStick(ev)
    }
    const onStickMove = ev => {
        if (pointerId === null || ev.pointerId !== pointerId)
            return
        ev.preventDefault()
        applyStick(ev)
    }
    const onStickEnd = ev => {
        if (pointerId !== null && ev.pointerId !== pointerId)
            return
        ev.preventDefault()
        // Sólo lo que pertenece a ESTE dedo; un botón con otro dedo sigue vivo.
        for (const [zone, owner] of [...active])
            if (STICK_ZONES.has(zone) && owner === ev.pointerId)
                releaseZone(zone, ev.pointerId)
        upArmed = true
        pointerId = null
        axisXValue = 0
        axisYValue = 0
        setThumb(0, 0)
        try {
            if (base.hasPointerCapture?.(ev.pointerId))
                base.releasePointerCapture(ev.pointerId)
        } catch {}
    }

    const stickEvents = [
        ['pointerdown', onStickDown],
        ['pointermove', onStickMove],
        ['pointerup', onStickEnd],
        ['pointercancel', onStickEnd],
        ['lostpointercapture', onStickEnd],
    ]
    for (const [type, fn] of stickEvents)
        base.addEventListener(type, fn)

    // data-action -> tecla / evento. Los aria-label son los del contrato.
    const buttons = [
        ['jump', ' ', 'Tecla espacio'],
        ['attack', ATTACK_KEY, `Tecla ${ATTACK_KEY}`],
        ['inventory', ACTIONS.INVENTORY, `Tecla ${ACTIONS.INVENTORY}`],
        ['interact', null, 'Ratón derecho'],
    ]
    const buttonCleanup = []
    for (const [name, key, label] of buttons) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'mcp-btn'
        button.dataset.action = name
        button.setAttribute('aria-label', label)
        // tabIndex -1 a propósito: un toque no debe enfocar el botón (se
        // llevaría el foco del canvas y Espacio «pulsaría» el botón en vez
        // de saltar). El teclado de juego se sigue leyendo en inputs.js.
        button.tabIndex = -1

        const down = ev => {
            if (!guard())
                return
            ev.preventDefault()
            if (active.has(name))
                return
            active.set(name, ev.pointerId)
            try { button.setPointerCapture(ev.pointerId) } catch {}
            if (name === 'interact')
                setVirtualButton('right', true)
            else if (name === 'attack') {
                set_hold(ATTACK_KEY, true)
                emitKey('keydown', ATTACK_KEY)
            } else if (name === 'jump')
                tap(' ', ' ')
            else
                tap(ACTIONS.INVENTORY, key)
        }
        const up = ev => {
            ev.preventDefault()
            releaseZone(name, ev.pointerId)
            try {
                if (button.hasPointerCapture?.(ev.pointerId))
                    button.releasePointerCapture(ev.pointerId)
            } catch {}
        }
        const buttonEvents = [
            ['pointerdown', down],
            ['pointerup', up],
            ['pointercancel', up],
            ['pointerleave', up],
            ['lostpointercapture', up],
        ]
        for (const [type, fn] of buttonEvents)
            button.addEventListener(type, fn)
        buttonCleanup.push(() => {
            for (const [type, fn] of buttonEvents)
                button.removeEventListener(type, fn)
        })
        actions.appendChild(button)
    }

    // Zoom móvil: dos botones dedicados −/+ (cómodos con el pulgar, sin
    // obligar a pinza) + una pinza opcional de DOS dedos sobre el canvas.
    // Viven arriba, lejos del joystick, de los botones de acción y de la
    // hotbar; `mcp-touch-blocked` los oculta con el resto del cluster.
    const zoomUi = document.createElement('div')
    zoomUi.className = 'mcp-zoom'
    const makeZoomButton = (action, text, label, factor) => {
        const b = document.createElement('button')
        b.type = 'button'
        // Clase PROPIA (no `.mcp-btn`): el contrato V.5 exige exactamente
        // cuatro botones de acción con esa clase (verify-d-touch). Los de zoom
        // son controles distintos y comparten estilo, no identidad.
        b.className = 'mcp-zoom-btn'
        b.dataset.action = action
        b.textContent = text
        b.setAttribute('aria-label', label)
        b.tabIndex = -1
        const down = ev => {
            if (!guard())
                return
            ev.preventDefault()
            if (active.has(action))
                return
            active.set(action, ev.pointerId)
            try { b.setPointerCapture(ev.pointerId) } catch {}
            if (typeof factor === 'number')
                zoomBy(factor, 'mobile')
            else
                cycleZoomMode(1, 'mobile')
        }
        const up = ev => {
            ev.preventDefault()
            releaseZone(action, ev.pointerId)
            try {
                if (b.hasPointerCapture?.(ev.pointerId))
                    b.releasePointerCapture(ev.pointerId)
            } catch {}
        }
        const events = [
            ['pointerdown', down], ['pointerup', up], ['pointercancel', up],
            ['pointerleave', up], ['lostpointercapture', up],
        ]
        for (const [type, fn] of events)
            b.addEventListener(type, fn)
        buttonCleanup.push(() => {
            for (const [type, fn] of events)
                b.removeEventListener(type, fn)
        })
        zoomUi.appendChild(b)
        return b
    }
    makeZoomButton('zoom-out', '−', 'Alejar', 1 / 1.12)
    const zoomChip = document.createElement('span')
    zoomChip.className = 'mcp-zoom-label'
    zoomUi.appendChild(zoomChip)
    makeZoomButton('zoom-in', '+', 'Acercar', 1.12)
    const paintZoomLabel = state => {
        zoomChip.textContent = zoomLabel(state ?? readZoomState())
    }
    paintZoomLabel(readZoomState())
    const stopZoomLabel = onZoomChange(paintZoomLabel)

    // Pinza: el factor de partida se fija al empezar (ratio = distancia
    // actual / distancia inicial) para que acercar/alejar sea simétrico.
    let pinchStartFactor = readZoomState().factor
    const stopPinch = onPinch((phase, ratio) => {
        if (!guard())
            return
        if (phase === 'start')
            pinchStartFactor = readZoomState().factor
        else if (phase === 'move')
            setZoomFactor(pinchStartFactor * ratio, 'mobile')
    })

    root.append(stick, actions, zoomUi)
    document.body.appendChild(root)
    syncBlocked()

    /**
     * Un toque en un mando táctil puede generar, además de pointerup, un
     * `click` sintético cuyo target es el CANVAS (medido con CDP en 390×844).
     * Ese clic caía en el inventario recién abierto y lo cerraba. Se muerde
     * SOLO ese clic: mismo punto que el pointerdown del mando y antes de
     * 800 ms; cualquier otro clic del jugador sigue llegando al mundo.
     */
    const canvasEl = document.querySelector('canvas')
    let lastControlDown = null
    const markControlDown = ev => {
        if (!ev.target?.closest?.('#mcp-touch-controls'))
            return
        lastControlDown = {
            t: typeof performance !== 'undefined' ? performance.now() : Date.now(),
            x: ev.clientX, y: ev.clientY,
        }
    }
    const swallowSyntheticClick = ev => {
        if (!lastControlDown || ev.target !== canvasEl)
            return
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const same = Math.abs(ev.clientX - lastControlDown.x) <= 8 &&
            Math.abs(ev.clientY - lastControlDown.y) <= 8
        if (now - lastControlDown.t > 800 || !same)
            return
        lastControlDown = null
        ev.preventDefault()
        ev.stopPropagation()
    }
    document.addEventListener('pointerdown', markControlDown, true)
    document.addEventListener('click', swallowSyntheticClick, true)

    // Sondeo ligero: abrir un menú con los dedos quietos también debe
    // ocultar el cluster y soltar lo retenido (ver syncBlocked).
    const blockTimer = typeof globalThis.setInterval === 'function'
        ? globalThis.setInterval(syncBlocked, 120)
        : null

    // blur: inputs.js suelta el teclado, nosotros soltamos también las zonas.
    const onBlur = () => clear_pressed()
    globalThis.addEventListener?.('blur', onBlur)

    return () => {
        if (blockTimer !== null)
            globalThis.clearInterval?.(blockTimer)
        stopZoomLabel()
        stopPinch()
        for (const [type, fn] of stickEvents)
            base.removeEventListener(type, fn)
        for (const stop of buttonCleanup)
            stop()
        document.removeEventListener('pointerdown', markControlDown, true)
        document.removeEventListener('click', swallowSyntheticClick, true)
        globalThis.removeEventListener?.('blur', onBlur)
        zoneReleasers.delete(releaseAll)
        releaseAll()
        root.remove()
    }
}

export default installTouchControls
