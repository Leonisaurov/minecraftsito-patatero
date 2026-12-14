"use strict"

/**
 * Zoom configurable — Etapa V.6, Frente D.
 *
 * El viewport SIEMPRE llena la pantalla: la escala se elige como
 *
 *     tile_size = min(ancho, alto) / objetivo(eje corto)
 *
 * donde `objetivo` es el número de teselas que se quieren ver en el lado
 * corto. Eso sustituye al `min(alto/5, ancho/7)` de V.5, que a 390×844 daba
 * 7 columnas y un personaje de 56 px porque el divisor de ancho (7) mandaba
 * en vertical. Aquí el encuadre se expresa en TESLAS VISIBLES y el eje corto
 * manda por construcción (min), no por una fórmula única.
 *
 * Modos: close (cercano), normal, explore (exploración), build
 * (construcción) y custom (personalizado, escala continua). Cada plataforma
 * (móvil/escritorio) guarda su modo y su escala custom en `mcp.settings.v1`
 * vía la fachada `__settings` (único dueño del localStorage).
 *
 * Este módulo es puro respecto a la cámara: expone la matemática y el estado,
 * y `applyZoom()` sólo pide recalcular a la cámara viva. No toca la física ni
 * `tileAt*`: la precisión de apuntado se deriva de `tile_size`/`offset`, así
 * que sigue siendo exacta para cualquier zoom.
 */

export const ZOOM_MODES = Object.freeze([
    'close', 'normal', 'explore', 'build', 'custom',
])
export const ZOOM_LABELS = Object.freeze({
    close: 'Cercano',
    normal: 'Normal',
    explore: 'Exploración',
    build: 'Construcción',
    custom: 'Personalizado',
})

/** Factores relativos al encuadre normal (>1 = más cerca, personaje mayor). */
const MODE_FACTOR = Object.freeze({
    close: 1.3,
    normal: 1,
    explore: 0.7,
    build: 1.15,
})

/** Teselas objetivo en el lado corto, por orientación (base del modo normal). */
const BASE_TARGET = Object.freeze({ portrait: 4.8, landscape: 5 })

export const CUSTOM_SCALE_MIN = 0.6
export const CUSTOM_SCALE_MAX = 2.2
export const CUSTOM_SCALE_DEFAULT = 1

export const ZOOM_SETTINGS = Object.freeze({
    mobile: { mode: 'zoomModeMobile', scale: 'zoomScaleMobile' },
    desktop: { mode: 'zoomModeDesktop', scale: 'zoomScaleDesktop' },
})

const ALIASES = Object.freeze({
    cercano: 'close', normal: 'normal', exploracion: 'explore', exploración: 'explore',
    construccion: 'build', construcción: 'build', personalizado: 'custom', custom: 'custom',
    close: 'close', explore: 'explore', build: 'build',
})

export const normalizeMode = value => {
    if (typeof value !== 'string')
        return null
    const key = value.toLowerCase()
    return ALIASES[key] ?? (ZOOM_MODES.includes(key) ? key : null)
}
export const clampScale = value =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.min(CUSTOM_SCALE_MAX, Math.max(CUSTOM_SCALE_MIN, value))
        : CUSTOM_SCALE_DEFAULT

const step = (mode, dir) => {
    const i = Math.max(0, ZOOM_MODES.indexOf(mode))
    const n = ZOOM_MODES.length
    return ZOOM_MODES[((i + (dir > 0 ? 1 : -1)) % n + n) % n]
}

/** Caché en memoria para el arranque, antes de que `__settings` exista. */
const live = {
    mobile: { mode: 'normal', scale: CUSTOM_SCALE_DEFAULT },
    desktop: { mode: 'normal', scale: CUSTOM_SCALE_DEFAULT },
}

/**
 * Plataforma efectiva. El parámetro de URL manda (igual que en game-shell),
 * después el ajuste guardado y, en `auto`, la detección táctil del navegador.
 * `__zoomPlatform` permite forzarla desde un arnés de verificación.
 */
export function detectPlatform(settings = null) {
    const forced = globalThis.__zoomPlatform
    if (forced === 'mobile' || forced === 'desktop')
        return forced
    try {
        const q = new URLSearchParams(globalThis.location?.search ?? '')
        if (q.get('touch') === '1') return 'mobile'
        if (q.get('touch') === '0') return 'desktop'
    } catch {}
    const touch = settings?.touch ?? 'auto'
    if (touch === 'on') return 'mobile'
    if (touch === 'off') return 'desktop'
    try {
        if (globalThis.navigator?.maxTouchPoints > 0 ||
            globalThis.matchMedia?.('(pointer: coarse)').matches === true)
            return 'mobile'
    } catch {}
    return 'desktop'
}

/** Estado resuelto para la plataforma actual: modo, escala y factor de zoom. */
export function readZoomState() {
    let settings = null
    try { settings = globalThis.__settings?.get?.() ?? null } catch {}
    const platform = detectPlatform(settings)
    const keys = ZOOM_SETTINGS[platform]
    const mode = normalizeMode(settings?.[keys.mode]) ?? live[platform].mode
    const scale = clampScale(settings?.[keys.scale] ?? live[platform].scale)
    return { platform, mode, scale, factor: mode === 'custom' ? scale : MODE_FACTOR[mode] }
}

export const zoomState = readZoomState

/** Objetivo de teselas en el eje corto para un estado dado. */
export function zoomTarget(state = readZoomState(), orientation = null) {
    const o = orientation ?? 'portrait'
    const factor = state.factor > 0 ? state.factor : 1
    return (BASE_TARGET[o] ?? BASE_TARGET.landscape) / factor
}

/** píxeles por tesela: llena la pantalla y respeta el objetivo del eje corto. */
export function tileSizeFor(w, h, state = readZoomState()) {
    const short = Math.max(1, Math.min(Number(w) || 1, Number(h) || 1))
    const orientation = (Number(h) || 0) >= (Number(w) || 0) ? 'portrait' : 'landscape'
    const tile = short / zoomTarget(state, orientation)
    return Number.isFinite(tile) && tile > 0 ? tile : short / BASE_TARGET.landscape
}

/** Cámara viva, resuelta de forma defensiva (la facade puede aún no existir). */
export function currentCamera() {
    try {
        return globalThis.__game?.frame?.camera ??
            globalThis.__game?.shell?.camera ??
            globalThis.__world?.camera ?? null
    } catch { return null }
}

/** Recalcula la cámara con el estado vigente (resize ya lee `__settings`). */
export function applyZoom() {
    const cam = currentCamera()
    if (!cam)
        return false
    if (typeof cam.applyZoom === 'function')
        cam.applyZoom()
    else {
        const el = globalThis.document?.querySelector?.('canvas')
        if (el && typeof cam.resize === 'function')
            cam.resize(el)
    }
    return true
}

const listeners = new Set()
/** Suscripción ligera para que el HUD táctil refleje el modo vigente. */
export function onZoomChange(cb) {
    if (typeof cb !== 'function')
        return () => {}
    listeners.add(cb)
    return () => listeners.delete(cb)
}
const notify = state => {
    for (const cb of [...listeners]) {
        try { cb(state) } catch {}
    }
}

/**
 * Escribe modo/escala vía `__settings.set` (storage.js es el único dueño de
 * localStorage) y aplica el cambio en caliente. Devuelve el estado resultante.
 */
export function setZoom(patch = {}) {
    const before = readZoomState()
    const platform = patch.platform === 'mobile' || patch.platform === 'desktop'
        ? patch.platform : before.platform
    const keys = ZOOM_SETTINGS[platform]
    let mode = before.mode
    let scale = before.scale
    if (patch.mode !== undefined)
        mode = normalizeMode(patch.mode) ?? mode
    else if (typeof patch.direction === 'number' && patch.direction !== 0)
        mode = step(mode, patch.direction)
    if (patch.scale !== undefined)
        scale = clampScale(patch.scale)
    else if (typeof patch.scaleDelta === 'number' && patch.scaleDelta !== 0)
        scale = clampScale(scale + patch.scaleDelta)
    // Elegir un preset distinto de custom descarta la escala custom previa:
    // el factor del preset manda; al volver a custom se recupera `scale`.
    live[platform] = { mode, scale }
    try { globalThis.__settings?.set?.({ [keys.mode]: mode, [keys.scale]: scale }) } catch {}
    applyZoom()
    const state = readZoomState()
    notify(state)
    return state
}

/** Cambia de preset (no escala continua): usado por la tecla Z y el chip. */
export const cycleZoomMode = (dir = 1, platform = null) =>
    setZoom({ direction: dir, ...(platform ? { platform } : {}) })

/** Zoom continuo relativo: entra en `custom` desde el factor efectivo actual. */
export const zoomBy = (factor, platform = null) => {
    const st = readZoomState()
    return setZoom({
        mode: 'custom',
        scale: clampScale((st.factor || 1) * (Number(factor) || 1)),
        ...(platform ? { platform } : {}),
    })
}

/** Escala absoluta de la pinza: entra en `custom` con ese factor. */
export const setZoomFactor = (factor, platform = null) =>
    setZoom({
        mode: 'custom', scale: clampScale(factor),
        ...(platform ? { platform } : {}),
    })

/** Texto corto para el HUD: "Normal" o "Personalizado 118 %". */
export function zoomLabel(state = readZoomState()) {
    return state.mode === 'custom'
        ? `${ZOOM_LABELS.custom} ${Math.round(state.scale * 100)} %`
        : ZOOM_LABELS[state.mode] ?? 'Normal'
}

export default {
    ZOOM_MODES, ZOOM_LABELS, readZoomState, tileSizeFor, setZoom,
    cycleZoomMode, zoomBy, setZoomFactor, applyZoom, onZoomChange, zoomLabel,
}
