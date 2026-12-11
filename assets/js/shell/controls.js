"use strict"

import { keys, keyDown, clearKeys, setVirtualButton, clearVirtualButtons } from '../inputs.js'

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
 * Zona muerta del joystick y lectura analógica de su eje X (−1..1). Las
 * teclas digitales de movimiento se mantienen para compatibilidad con
 * `game.js`, pero la magnitud analógica manda vía `axisX()` (el cableado que
 * escala la aceleración lo hace el orquestador en `game.js`).
 */
export const STICK_DEADZONE = 0.22

let axisXValue = 0
let axisYValue = 0

export const axisX = () => axisXValue
export const axisY = () => axisYValue

const analogAxis = v => {
    const a = Math.abs(v)
    if (a <= STICK_DEADZONE)
        return 0
    return Math.sign(v) * Math.min(1, (a - STICK_DEADZONE) / (1 - STICK_DEADZONE))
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
        const activeRadius = dist > 0.22 * radius ? Math.min(1, radius / (dist || 1)) : 0
        const nx = activeRadius ? dx / radius * activeRadius : 0
        const ny = activeRadius ? dy / radius * activeRadius : 0
        axisXValue = analogAxis(nx)
        axisYValue = analogAxis(ny)
        setThumb(nx * radius, ny * radius)

        const want = new Set()
        if (nx > 0.38)
            want.add('right')
        else if (nx < -0.38)
            want.add('left')
        if (ny > 0.38)
            want.add('down')
        else if (ny < -0.38)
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

    root.append(stick, actions)
    document.body.appendChild(root)
    syncBlocked()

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
        for (const [type, fn] of stickEvents)
            base.removeEventListener(type, fn)
        for (const stop of buttonCleanup)
            stop()
        globalThis.removeEventListener?.('blur', onBlur)
        zoneReleasers.delete(releaseAll)
        releaseAll()
        root.remove()
    }
}

export default installTouchControls
