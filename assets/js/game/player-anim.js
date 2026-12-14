"use strict"

/**
 * Animación del personaje (Etapa V.5, Frente C).
 *
 * `drawPlayer(player)` dibuja un frame de `assets/images/player-sheet.png`
 * (generado por `tools/generate_player.py`) según el estado del jugador:
 * reposo, caminar, correr, salto, caída, aterrizaje, minar, atacar, comer,
 * daño, interacción, arranque, frenado, giro, escalada, uso y construcción.
 * La hoja tiene 46 frames de 80x80 en rejilla de 8 columnas
 * y el mismo AABB que el steve histórico (zona opaca x=1..14 de 16), así que
 * la física no cambia.
 *
 * Cadencia independiente del framerate: los ciclos de marcha se miden en
 * DISTANCIA recorrida (|vx|·dt / 0.42 teselas por frame), no en frames: si el
 * jugador se para, el paso se congela; si corre, acelera. El resto de estados
 * usan reloj monotonic (performance.now). Los cambios de estado se cruzan
 * durante 80 ms para que no haya salto de pose.
 *
 * El objeto en mano se dibuja AQUÍ (antes en player.draw): su empuñadura sigue
 * a la mano del frame y su ángulo acompaña el barrido, con lo que pico/hacha/
 * espada acompañan al brazo en vez de flotar. `game/held.js` sigue siendo la
 * base de tamaño/agarre por categoría.
 */
import { ctx, draw_image } from '../canvas.js'
import { BLOCKS, UI_GRAPHICS } from '../graphics/game_assets.js'
import { heldViewFor, swingAngleAt, SWING_MS } from './held.js'
import { addHook } from '../mods/api.js'

export const CELL = 80
export const COLS = 8
// ORDEN IDÉNTICO al de tools/generate_player.py::STATE_FRAMES.
export const FRAME_COUNTS = Object.freeze({
    idle: 3, walk: 6, run: 4, jump: 2, fall: 2,
    land: 2, mine: 3, attack: 3, eat: 2, hurt: 2, interact: 1,
    // Etapa V.6 (C): estados propios, antes improvisados con walk/interact.
    start: 3, brake: 2, turn: 2, climb: 4, use: 3, build: 2,
})
const ORDER = [
    'idle', 'walk', 'run', 'jump', 'fall', 'land', 'mine', 'attack',
    'eat', 'hurt', 'interact', 'start', 'brake', 'turn', 'climb', 'use', 'build',
]
const BASE = {}
{
    let at = 0
    for (const state of ORDER) {
        BASE[state] = at
        at += FRAME_COUNTS[state]
    }
}
export const FRAME_TOTAL = ORDER.reduce((n, s) => n + FRAME_COUNTS[s], 0)

// Inset del sprite histórico: la zona opaca empieza en x=1 de 16.
const INSET = 1 / 16
const BLEND_MS = 80
const STRIDE = 0.42

// Posición de la mano derecha (x,y en la rejilla 16x16) en cada frame: la
// empuñadura del objeto se calcula desde aquí, no desde una constante fija.
const RIGHT_HAND = Object.freeze({
    idle: [[13, 11], [13, 11], [13, 11]],
    walk: [[13, 10], [13, 11], [13, 12], [13, 11], [13, 10], [13, 11]],
    run: [[13, 9], [13, 10], [13, 12], [13, 11]],
    jump: [[13, 9], [13, 8]],
    fall: [[13, 9], [13, 8]],
    land: [[13, 12], [13, 11]],
    mine: [[13, 8], [13, 10], [13, 12]],
    attack: [[13, 8], [13, 10], [13, 12]],
    eat: [[12, 9], [12, 9]],
    hurt: [[13, 9], [13, 10]],
    interact: [[13, 11]],
    start: [[13, 10], [13, 12], [13, 11]],
    brake: [[13, 9], [13, 11]],
    turn: [[13, 9], [13, 12]],
    climb: [[13, 8], [13, 9], [13, 8], [13, 9]],
    use: [[13, 9], [13, 11], [13, 13]],
    build: [[13, 9], [13, 11]],
})

// Ángulo base del objeto sostenido por estado/frame. El barrido de
// `swingAngleAt` se suma en ataque/minar/interacción (atenuado en minar).
const HELD_ANGLE = Object.freeze({
    idle: [0, 0, 0],
    walk: [4, 0, -6, 0, 4, 0],
    run: [-14, -6, 14, 4],
    jump: [-28, -36],
    fall: [-18, -12],
    land: [10, 0],
    mine: [-42, -18, 8],
    attack: [-38, -10, 18],
    eat: [-78, -74],
    hurt: [26, 12],
    interact: [-16],
    start: [-8, 6, 0],
    brake: [14, 0],
    turn: [-12, 10],
    climb: [-24, -18, -24, -18],
    use: [-30, -10, 8],
    build: [-20, 0],
})

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const indexed = (state, frame) => BASE[state] + (frame % FRAME_COUNTS[state])

const animators = new Set()

// Instrumentación de evidencia (sólo con ?animDebug=1): permite fijar estado
// y frame para capturar tiras reales del pipeline de dibujo del juego. Sin ese
// parámetro no se publica nada y el comportamiento es idéntico.
if (typeof location !== 'undefined' && /(?:^|[?&])animDebug=1(?:&|$)/.test(location.search)) {
    globalThis.__playerAnimDebug = {
        set(state, frame) {
            for (const a of animators) {
                if (!FRAME_COUNTS[state])
                    continue
                a.debugState = state
                a.debugFrame = Number.isFinite(frame)
                    ? clamp(Math.floor(frame), 0, FRAME_COUNTS[state] - 1) : null
                a.blendUntil = 0
            }
        },
        clear() { for (const a of animators) a.debugState = null },
        states: () => ({ ...FRAME_COUNTS }),
    }
}

/** Aviso de eventos a todos los animadores vivos (defensivo: hook de mod). */
function notify(kind, ev = {}) {
    for (const a of animators) {
        if (ev.player && ev.player !== a.player)
            continue
        const now = performance.now()
        if (kind === 'hurt') a.hurtUntil = now + 340
        else if (kind === 'eat') a.eatUntil = now + 620
        else if (kind === 'mine') a.mineUntil = now + 420
        else if (kind === 'interact') a.interactUntil = now + 300
    }
}

// Se registran UNA vez al importar el módulo: audio.js/particles.js escuchan
// los mismos hooks, así que no se consumen ni se modifican.
try {
    addHook('survival:damage', ev => notify('hurt', ev))
    addHook('player:eat', ev => notify('eat', ev))
    addHook('block:break:before', ev => notify('mine', ev))
    addHook('block:place:after', ev => notify('interact', ev))
} catch {}

function createAnimator(player) {
    const a = {
        player,
        lastNow: performance.now(),
        idlePhase: 0,
        walkPhase: 0,
        runPhase: 0,
        otherSince: performance.now(),
        state: 'idle',
        index: indexed('idle', 0),
        prevIndex: indexed('idle', 0),
        blendUntil: 0,
        hurtUntil: 0, eatUntil: 0, mineUntil: 0, interactUntil: 0,
        landUntil: 0,
        startUntil: 0, brakeUntil: 0, turnUntil: 0,
        debugState: null, debugFrame: null,
        wasGround: null,
        prevVy: 0,
        prevSpeed: 0, prevVxSign: 0,
    }
    animators.add(a)
    return a
}

function animatorOf(player) {
    let a = player.__anim
    if (!a || a.player !== player) {
        a = createAnimator(player)
        player.__anim = a
    }
    return a
}

/** Velocidad horizontal y estado de apoyo, con nombres alternativos de mods. */
function motionOf(player) {
    const v = player.velocity ?? {}
    const speed = Math.abs(Number(v.x) || 0)
    const ground = player.can_jump ?? player.on_ground ?? player.grounded ?? false
    const vy = Number(v.y) || 0
    return { speed, ground: ground === true, vy }
}

/** id del objeto en mano, desenvolviendo entradas de bolsa {type, amount}. */
function heldId(player) {
    const raw = player?.hand
    const t = raw && typeof raw === 'object' && raw.type && typeof raw.type === 'object'
        ? raw.type : raw
    return t?.id ?? t?.name ?? null
}

const USE_IDS = new Set(['azada', 'hoe', 'llave', 'wrench', 'cubo', 'bucket'])

function resolveState(a, player, now) {
    const dt = clamp((now - a.lastNow) / 1000, 0, 0.05)
    a.lastNow = now
    const { speed, ground, vy } = motionOf(player)
    const vx = Number(player?.velocity?.x) || 0
    const id = heldId(player)

    // Fase de marcha: distancia real → sin patinaje ni dependencia del FPS.
    a.idlePhase = (a.idlePhase + dt / (FRAME_COUNTS.idle * 0.45)) % 1
    a.walkPhase = (a.walkPhase + speed * dt / (FRAME_COUNTS.walk * STRIDE)) % 1
    a.runPhase = (a.runPhase + speed * dt / (FRAME_COUNTS.run * STRIDE)) % 1

    // Aterrizaje: flanco aire→suelo tras una caída apreciable.
    if (a.wasGround === false && ground && a.prevVy < -2)
        a.landUntil = now + 260
    a.wasGround = ground
    a.prevVy = vy

    // V6-C: transiciones de locomoción con estados propios. Se disparan por
    // flancos reales de velocidad, nunca por reloj: el paso se congela al
    // parar y el freno sólo aparece si venía de una marcha apreciable.
    if (a.prevSpeed <= 0.28 && speed > 0.28 && speed < 1.6)
        a.startUntil = now + 260
    if (a.prevSpeed > 0.8 && speed <= 0.28)
        a.brakeUntil = now + 220
    const sign = Math.sign(vx)
    if (a.prevVxSign !== 0 && sign !== 0 && sign !== a.prevVxSign && Math.abs(vx) > 0.3)
        a.turnUntil = now + 200
    if (sign !== 0) a.prevVxSign = sign
    a.prevSpeed = speed

    const climbing = player?.stepTargetY !== null && player?.stepTargetY !== undefined
    const kind = player?.hand ? heldViewFor(player.hand).kind : null

    let state = 'idle'
    if (now < a.hurtUntil) state = 'hurt'
    else if (now < a.eatUntil) state = 'eat'
    else if (now < a.mineUntil) state = (id && USE_IDS.has(id)) ? 'use' : 'mine'
    else if (Number.isFinite(player.lastSwingAt) && now - player.lastSwingAt < SWING_MS)
        state = 'attack'
    else if (now < a.interactUntil) state = kind === 'block' ? 'build' : 'interact'
    else if (now < a.landUntil) state = 'land'
    else if (climbing) state = 'climb'
    else if (!ground && vy > 1.5) state = 'jump'
    else if (!ground && vy < -2.5) state = 'fall'
    else if (now < a.startUntil) state = 'start'
    else if (now < a.brakeUntil) state = 'brake'
    else if (now < a.turnUntil) state = 'turn'
    else if (speed > 3.2) state = 'run'
    else if (speed > 0.28) state = 'walk'

    let frame
    if (state === 'idle') frame = Math.floor(a.idlePhase * FRAME_COUNTS.idle)
    else if (state === 'walk') frame = Math.floor(a.walkPhase * FRAME_COUNTS.walk)
    else if (state === 'run') frame = Math.floor(a.runPhase * FRAME_COUNTS.run)
    else {
        // Acciones: avance en escalera y permanencia en el frame final.
        const t = (now - a.otherSince) / 1000
        frame = Math.min(FRAME_COUNTS[state] - 1, Math.floor(t / 0.09))
    }
    frame = clamp(frame, 0, FRAME_COUNTS[state] - 1)

    if (a.debugState && FRAME_COUNTS[a.debugState]) {
        state = a.debugState
        frame = a.debugFrame ?? frame
    }
    if (state !== a.state && !a.debugState) {
        a.prevIndex = a.index
        a.state = state
        a.otherSince = now
        a.blendUntil = now + BLEND_MS
    }
    if (a.debugState)
        a.state = state
    a.index = indexed(state, frame)
    return { state, frame }
}

function sheetImage() {
    const img = UI_GRAPHICS.playerSheet
    const source = img?.img ?? img
    return source?.width ? source : null
}

function drawIndex(index, alpha) {
    const src = sheetImage()
    ctx.save()
    ctx.globalAlpha = clamp(alpha, 0, 1)
    if (src) {
        const sx = (index % COLS) * CELL
        const sy = Math.floor(index / COLS) * CELL
        // Mismo AABB que steve.png: x opaco 1..14 de 16, y 0..16.
        ctx.drawImage(src, sx, sy, CELL, CELL, -INSET, 0, 1, 1)
    } else {
        // Preload / asset roto: el personaje histórico sigue visible.
        draw_image(UI_GRAPHICS.steve, -INSET, 0, 1, 1)
    }
    ctx.restore()
}

function drawHeld(player, state, frame, now) {
    const type = player.hand?.type
    if (!type || type === BLOCKS.air || type.name === 'air')
        return
    const view = heldViewFor(type)
    const hand = RIGHT_HAND[state]?.[frame] ?? [13, 11]
    const gripX = clamp((hand[0] - 0.5) / 16, -0.5, 1.5)
    const gripY = clamp((hand[1] + 0.5) / 16, -0.5, 1.5)
    const swing = swingAngleAt(player.lastSwingAt ?? -Infinity, now)
    const swingPart = state === 'mine' ? swing * 0.55
        : state === 'attack' ? swing
            : state === 'interact' ? swing * 0.5 : 0
    const angle = (view.angleDeg ?? 0) + (HELD_ANGLE[state]?.[frame] ?? 0) + swingPart
    ctx.save()
    ctx.translate(gripX, gripY)
    ctx.rotate(angle * Math.PI / 180)
    draw_image(type, view.liftX - view.length / 2, view.liftY - view.width / 2,
        view.length, view.width)
    ctx.restore()
}

/**
 * Dibuja al personaje; `player.draw()` sólo espeja según `look_left` y delega.
 */
export function drawPlayer(player, now = performance.now()) {
    if (!player)
        return null
    const a = animatorOf(player)
    const { state, frame } = resolveState(a, player, now)
    if (now < a.blendUntil && !a.debugState) {
        const t = clamp((BLEND_MS - (a.blendUntil - now)) / BLEND_MS, 0, 1)
        drawIndex(a.prevIndex, 1 - t)
        drawIndex(a.index, t)
    } else
        drawIndex(a.index, 1)
    drawHeld(player, state, frame, now)
    return { state, frame, index: a.index }
}

export function stateOf(player) {
    const a = player?.__anim
    return a ? { state: a.state, index: a.index } : null
}

export default drawPlayer
