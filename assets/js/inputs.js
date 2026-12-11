"use strict"

/**
 * Estado de entrada (teclado y ratón) sin lógica de juego.
 *
 * API pública:
 *  - `keys`: mapa de tecla/botón -> booleano. Compatible con el nombre que ya
 *    usaba la base: `keys.a`, `keys[' ']`, `keys.mouseLeft`, ...
 *  - `mouse`: `{ x, y, inside, left, right }`. `x`/`y` son RELATIVAS al canvas
 *    (coordenadas internas del canvas), nunca `clientX/clientY` globales.
 *  - `keyDown(key, cb)` / `keyUp(key, cb)`: registran callbacks (se permiten
 *    varios por tecla; registrar no sustituye a los anteriores).
 *  - `clearKeys()`: suelta todo estado pulsado. Lo usa la consola al enfocar.
 *  - `setVirtualButton('left'|'right', down)` / `clearVirtualButtons()`: fijan
 *    `keys.mouseLeft/mouseRight` desde un botón táctil SIN tocar `mouse.x/y`
 *    (la mira no salta a la posición del botón).
 *  - `destroy()`: quita todos los listeners y limpia callbacks y estado.
 *
 * Reglas de guardia:
 *  - El teclado se ignora si `document.activeElement` es un `<input>`, un
 *    `<textarea>` o es editable, o si el evento ya viene con
 *    `defaultPrevented` (así escribir en la consola no mueve al jugador).
 *  - Cualquier evento con `defaultPrevented` se ignora también en ratón.
 *  - Al perder el foco de la ventana (`blur`) se libera todo el estado.
 *
 * Los botones de ratón se publican dos veces, en `keys.mouseLeft` (legado de
 * la base) y en `mouse.left`, para que ambos consumidores vean lo mismo.
 */

export const keys = {}

export const mouse = {
    x: 0,
    y: 0,
    inside: false,
    left: false,
    right: false,
}

const keyDownFns = new Map()
const keyUpFns = new Map()

export const keyDown = (key, callback) => {
    const list = keyDownFns.get(key) ?? []
    list.push(callback)
    keyDownFns.set(key, list)
}

export const keyUp = (key, callback) => {
    const list = keyUpFns.get(key) ?? []
    list.push(callback)
    keyUpFns.set(key, list)
}

const runCallbacks = (list, key) => {
    if (!list)
        return
    // Copia: un callback puede registrar otros mientras se ejecuta.
    for (const cb of [...list])
        cb(key)
}

const isTextTarget = el =>
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el?.isContentEditable === true

const isTyping = () => isTextTarget(document.activeElement)

// Normalizar por `code`: con Shift/Caps el `key` del keyup cambia ('w' → 'W')
// y dejaba la tecla pegada y los callbacks de keyUp sin dispararse.
const CODE_TO_KEY = {
    KeyA: 'a', KeyB: 'b', KeyC: 'c', KeyD: 'd', KeyE: 'e', KeyF: 'f',
    KeyG: 'g', KeyH: 'h', KeyI: 'i', KeyJ: 'j', KeyK: 'k', KeyL: 'l',
    KeyM: 'm', KeyN: 'n', KeyO: 'o', KeyP: 'p', KeyQ: 'q', KeyR: 'r',
    KeyS: 's', KeyT: 't', KeyU: 'u', KeyV: 'v', KeyW: 'w', KeyX: 'x',
    KeyY: 'y', KeyZ: 'z', Space: ' ', Enter: 'Enter', Escape: 'Escape',
    Backquote: '`', Tab: 'Tab', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
    ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
}
const keyOf = ev => CODE_TO_KEY[ev.code] ?? ev.key

const blocked = (ev, keyboard = false) =>
    ev.defaultPrevented === true || (keyboard && isTyping())

const canvas = document.querySelector('canvas')

/** Coordenadas del evento en el espacio del canvas, usando su rectángulo real. */
const toCanvas = ev => {
    if (!canvas)
        return { x: ev.clientX, y: ev.clientY, inside: true }
    const rect = canvas.getBoundingClientRect()
    const sx = rect.width ? canvas.width / rect.width : 1
    const sy = rect.height ? canvas.height / rect.height : 1
    return {
        x: (ev.clientX - rect.left) * sx,
        y: (ev.clientY - rect.top) * sy,
        inside: ev.clientX >= rect.left && ev.clientX <= rect.right &&
            ev.clientY >= rect.top && ev.clientY <= rect.bottom,
    }
}

const BUTTON_KEYS = { 0: 'mouseLeft', 1: 'mouseMiddle', 2: 'mouseRight' }

const setButton = (button, down) => {
    const name = BUTTON_KEYS[button]
    if (!name)
        return
    keys[name] = down
    if (button === 0)
        mouse.left = down
    else if (button === 2)
        mouse.right = down
}

const clearButtons = () => {
    keys.mouseLeft = false
    keys.mouseMiddle = false
    keys.mouseRight = false
    mouse.left = false
    mouse.right = false
}

/** Suelta todo el estado pulsado; no toca callbacks ni la última posición. */
export function clearKeys() {
    for (const key of Object.keys(keys))
        keys[key] = false
    clearButtons()
    aimPointerId = null
    aimAnchor = null
}

/**
 * Botón virtual desde el cluster táctil: solo fija el estado del botón
 * (`keys.mouseLeft/mouseRight` y `mouse.left/right`), nunca `mouse.x/y`.
 */
export function setVirtualButton(button, down) {
    setButton(button === 'right' ? 2 : button === 'left' ? 0 : button, !!down)
}

/** Suelta ambos botones virtuales sin tocar teclado ni posición. */
export function clearVirtualButtons() {
    clearButtons()
}

// Dueño del apuntado táctil: el primer dedo que toca el canvas fija la mira;
// los `pointermove` de OTRO dedo se ignoran hasta que el dueño suelte
// (pointerup/cancel/lostpointercapture), y la mira queda donde estaba.
let aimPointerId = null

/**
 * Sensibilidad del apuntado RELATIVO (ajuste `touchAimMode: 'relative'`): el
 * dedo dueño mueve la mira desde el anclaje inicial multiplicando su
 * desplazamiento por esta constante, en coordenadas internas del canvas.
 */
export const AIM_RELATIVE_SENSITIVITY = 1.6

// Anclaje del gesto relativo en curso: posición del puntero y de la mira al
// bajar; null fuera de gesto o en modo absoluto.
let aimAnchor = null

/** Lee `touchAimMode` al empezar cada gesto (sin coste por frame). */
const readAimMode = () => {
    try {
        const mode = globalThis.__settings?.get?.()?.touchAimMode
        if (mode === 'relative' || mode === 'absolute')
            return mode
    } catch {}
    try {
        const raw = globalThis.localStorage?.getItem('mcp.settings.v1')
        const parsed = raw ? JSON.parse(raw) : null
        const mode = parsed?.touchAimMode ?? parsed?.value?.touchAimMode
        if (mode === 'relative' || mode === 'absolute')
            return mode
    } catch {}
    return 'absolute'
}

/** Un único listener por tipo de evento; `destroy()` los retira todos. */
const listeners = []
const on = (target, type, fn, options) => {
    target.addEventListener(type, fn, options)
    listeners.push([target, type, fn, options])
}

on(document, 'keydown', ev => {
    if (blocked(ev, true))
        return
    const key = keyOf(ev)
    keys[key] = true
    if (!ev.repeat)
        runCallbacks(keyDownFns.get(key), key)
})

on(document, 'keyup', ev => {
    // El keyup SIEMPRE limpia el estado: si se suelta dentro de un campo de
    // texto, ignorarlo dejaría la tecla pegada al cerrar la consola.
    const key = keyOf(ev)
    keys[key] = false
    if (!ev.repeat && !isTyping() && !ev.defaultPrevented)
        runCallbacks(keyUpFns.get(key), key)
})

on(document, 'contextmenu', ev => {
    // Con un campo de texto enfocado o fuera de la partida se conserva el menú nativo.
    if (isTyping() || !document.body?.classList.contains('game'))
        return
    ev.preventDefault()
})

on(document, 'mousedown', ev => {
    if (blocked(ev) || isTyping() || globalThis.__commands?.isOpen === true)
        return
    setButton(ev.button, true)
    const { x, y, inside } = toCanvas(ev)
    mouse.x = x
    mouse.y = y
    mouse.inside = inside
})

on(document, 'mouseup', ev => {
    // Soltar SIEMPRE, aunque la consola se haya abierto mientras el botón
    // estaba pulsado: si no, el botón quedaba pegado al cerrarla.
    setButton(ev.button, false)
    if (ev.buttons === 0)
        clearButtons()
    if (blocked(ev) || isTyping() || globalThis.__commands?.isOpen === true)
        return
})

on(document, 'mousemove', ev => {
    // Con un dedo apuntando, el ratón de escritorio no pisa su mira.
    if (blocked(ev) || aimPointerId !== null)
        return
    const { x, y, inside } = toCanvas(ev)
    mouse.x = x
    mouse.y = y
    mouse.inside = inside
})

// Apuntado táctil: el dedo mueve la crosshair y el tile seleccionado igual
// que el ratón, pero SOLO el dueño (`aimPointerId`): un segundo dedo no mueve
// la mira hasta que el primero se levanta. Apuntar nunca mina: estos eventos
// solo fijan `mouse.x/y`. Los botones de acción siguen en controls.js.
if (canvas) {
    const aimFromPointer = ev => {
        if (ev.pointerType === 'mouse' || blocked(ev))
            return
        const p = toCanvas(ev)
        if (aimPointerId === null) {
            aimPointerId = ev.pointerId
            // Sin captura, un pointerup fuera del canvas dejaba el dueño
            // pegado y la mira congelada hasta el blur.
            try { canvas.setPointerCapture(ev.pointerId) } catch {}
            // El modo se lee AL EMPEZAR el gesto; en relativo se ancla la
            // posición actual de la mira antes de mover nada.
            aimAnchor = readAimMode() === 'relative'
                ? { pointer: { x: p.x, y: p.y }, mouse: { x: mouse.x, y: mouse.y } }
                : null
            if (aimAnchor)
                return // relativo: bajar el dedo NO salta la mira
        }
        else if (ev.pointerId !== aimPointerId)
            return
        if (aimAnchor) {
            // Relativo: mira = anclaMouse + (puntero − anclaPuntero) × 1.6,
            // con clamp a los límites internos del canvas.
            const clampX = v => canvas.width ? Math.min(canvas.width, Math.max(0, v)) : v
            const clampY = v => canvas.height ? Math.min(canvas.height, Math.max(0, v)) : v
            mouse.x = clampX(aimAnchor.mouse.x + (p.x - aimAnchor.pointer.x) * AIM_RELATIVE_SENSITIVITY)
            mouse.y = clampY(aimAnchor.mouse.y + (p.y - aimAnchor.pointer.y) * AIM_RELATIVE_SENSITIVITY)
            mouse.inside = mouse.x >= 0 && mouse.y >= 0 &&
                (!canvas.width || mouse.x <= canvas.width) &&
                (!canvas.height || mouse.y <= canvas.height)
            return
        }
        mouse.x = p.x
        mouse.y = p.y
        mouse.inside = p.inside
    }
    const releaseAim = ev => {
        if (ev.pointerType === 'mouse')
            return
        if (aimPointerId !== null && ev.pointerId === aimPointerId) {
            aimPointerId = null // la mira se queda en la última posición
            aimAnchor = null
        }
    }
    on(canvas, 'pointerdown', aimFromPointer)
    on(canvas, 'pointermove', aimFromPointer)
    on(canvas, 'pointerup', releaseAim)
    on(canvas, 'pointercancel', releaseAim)
    on(canvas, 'lostpointercapture', releaseAim)
}

on(document, 'mouseover', ev => {
    if (blocked(ev))
        return
    const { inside } = toCanvas(ev)
    mouse.inside = inside
})

on(document, 'mouseout', ev => {
    if (blocked(ev))
        return
    if (!ev.relatedTarget || !canvas?.contains(ev.relatedTarget))
        mouse.inside = false
})

on(window, 'blur', clearKeys)

export function destroy() {
    for (const [target, type, fn, options] of listeners)
        target.removeEventListener(type, fn, options)
    listeners.length = 0
    keyDownFns.clear()
    keyUpFns.clear()
    clearKeys()
}
