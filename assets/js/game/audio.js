"use strict"

/**
 * Audio sintetizado (Etapa III, A): Web Audio sin ficheros ni música.
 *
 * Firma para el cableado del orquestador en shell/game-shell.js:
 *
 *   const audio = installAudio({ settingsFacade })   // o { settings }
 *   // Publica __game.shell.audio = {play(name, opts), setSfxVolume(v),
 *   //   ctx(), dispose()}
 *
 * El contexto se crea perezosamente y solo se REANUDA tras el primer gesto
 * (pointerdown/keydown/touchstart una vez, política autoplay); play() sin
 * gesto no lanza (queda suspendido/inaudible). Volumen desde el ajuste
 * `sfxVolume` (defecto 0.7, clamp [0,1]) leído defensivamente de la fachada
 * de settings en cada play; setSfxVolume fija una anulación local.
 *
 * Triggers cableados vía hooks existentes: block:break:before (mineHit,
 * con throttle), block:break:after (breakBlock), block:place:after
 * (placeBlock), survival:damage/death (hurtPlayer) y el hook 'frame' para
 * salto/aterrizaje (flancos de can_jump/vy) y graznidos ocasionales de
 * animales cercanos. eat/craft/openChest/harvest quedan como nombres de la
 * fachada para que sus dueños los disparen (también se escuchan hooks con
 * esos nombres si algún sistema los emite).
 */
import { addHook, removeHook } from '../mods/api.js'

const DEFAULT_VOLUME = 0.7
const clamp01 = v => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_VOLUME
}

export function installAudio(options = {}) {
    const shell = globalThis.__game?.shell
    if (shell?.audio && typeof shell.audio === 'object' && typeof shell.audio.play === 'function')
        return shell.audio

    const settingsFacade = options.settingsFacade ?? options.settings ?? null
    let volumeOverride = null
    let actx = null
    let master = null
    let noiseBuffer = null
    let disposed = false
    const lastPlayedAt = new Map()
    // Condición 5 del crítico: throttle global mínimo por nombre (30 ms,
    // además de los específicos de chirp/mineHit) y tope de voces vivas
    // contadas vía onended de cada nodo (tone/noise).
    const MIN_THROTTLE_MS = 30
    const MAX_VOICES = 24
    let activeVoices = 0
    const voiceStart = node => {
        if (activeVoices >= MAX_VOICES)
            return false
        activeVoices++
        node.onended = () => { activeVoices = Math.max(0, activeVoices - 1) }
        return true
    }

    const readSettingsVolume = () => {
        if (volumeOverride != null)
            return volumeOverride
        try {
            const facades = [
                settingsFacade,
                globalThis.__settings,
                globalThis.__game?.shell?.settings,
            ]
            for (const f of facades) {
                if (!f)
                    continue
                const candidates = []
                try { candidates.push(typeof f.get === 'function' ? f.get()?.sfxVolume : undefined) } catch {}
                candidates.push(f.sfxVolume)
                for (const c of candidates) {
                    if (Number.isFinite(Number(c)) && c != null && c !== '')
                        return clamp01(c)
                }
            }
        } catch {}
        return DEFAULT_VOLUME
    }

    const ensureCtx = () => {
        if (actx)
            return actx
        try {
            const AC = globalThis.AudioContext || globalThis.webkitAudioContext
            if (typeof AC !== 'function')
                return null
            actx = new AC()
            master = actx.createGain()
            master.gain.value = readSettingsVolume()
            master.connect(actx.destination)
        } catch {
            actx = null
            master = null
        }
        return actx
    }

    const onGesture = () => {
        const c = ensureCtx()
        try { if (c && c.state === 'suspended') c.resume() } catch {}
    }
    const gestureOpts = { once: true }
    try {
        globalThis.addEventListener?.('pointerdown', onGesture, gestureOpts)
        globalThis.addEventListener?.('keydown', onGesture, gestureOpts)
        globalThis.addEventListener?.('touchstart', onGesture, gestureOpts)
    } catch {}

    const tone = ({ type = 'sine', freq = 440, freqEnd = null, dur = 0.1, vol = 0.3, at = 0 }) => {
        if (!actx || !master)
            return
        const t0 = actx.currentTime + Math.max(0, at)
        const osc = actx.createOscillator()
        const gain = actx.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(Math.max(20, freq), t0)
        if (freqEnd != null)
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur)
        gain.gain.setValueAtTime(Math.max(0.001, vol), t0)
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
        osc.connect(gain)
        gain.connect(master)
        if (!voiceStart(osc))
            return
        osc.start(t0)
        osc.stop(t0 + dur + 0.02)
    }

    const noise = ({ dur = 0.1, vol = 0.3, at = 0, freq = 1200, q = 0.8, type = 'lowpass' }) => {
        if (!actx || !master)
            return
        if (!noiseBuffer) {
            const len = Math.max(1, Math.floor(actx.sampleRate * 0.5))
            noiseBuffer = actx.createBuffer(1, len, actx.sampleRate)
            const data = noiseBuffer.getChannelData(0)
            for (let i = 0; i < len; i++)
                data[i] = Math.random() * 2 - 1
        }
        const t0 = actx.currentTime + Math.max(0, at)
        const src = actx.createBufferSource()
        src.buffer = noiseBuffer
        src.loop = true
        const filter = actx.createBiquadFilter()
        filter.type = type
        filter.frequency.value = freq
        filter.Q.value = q
        const gain = actx.createGain()
        gain.gain.setValueAtTime(Math.max(0.001, vol), t0)
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
        src.connect(filter)
        filter.connect(gain)
        gain.connect(master)
        if (!voiceStart(src))
            return
        src.start(t0)
        src.stop(t0 + dur + 0.02)
    }

    const RECIPES = {
        mineHit() { noise({ dur: 0.05, vol: 0.22, freq: 900 }); tone({ type: 'square', freq: 180, dur: 0.04, vol: 0.12 }) },
        breakBlock() { noise({ dur: 0.18, vol: 0.45, freq: 1800 }); tone({ type: 'triangle', freq: 150, freqEnd: 70, dur: 0.14, vol: 0.25 }) },
        placeBlock() { tone({ type: 'square', freq: 230, freqEnd: 180, dur: 0.07, vol: 0.25 }); noise({ dur: 0.03, vol: 0.15, freq: 2000 }) },
        jump() { tone({ freq: 300, freqEnd: 540, dur: 0.12, vol: 0.16 }) },
        land() { noise({ dur: 0.08, vol: 0.3, freq: 420 }); tone({ freq: 95, freqEnd: 60, dur: 0.08, vol: 0.2 }) },
        hurtPlayer() { tone({ type: 'sawtooth', freq: 220, freqEnd: 110, dur: 0.18, vol: 0.35 }) },
        eat() { for (let i = 0; i < 3; i++) noise({ dur: 0.06, vol: 0.2, at: i * 0.09, freq: 700, type: 'bandpass' }) },
        craft() { tone({ type: 'square', freq: 660, dur: 0.07, vol: 0.16 }); tone({ type: 'square', freq: 880, dur: 0.09, vol: 0.16, at: 0.08 }) },
        openChest() { tone({ type: 'triangle', freq: 180, freqEnd: 330, dur: 0.15, vol: 0.22 }); noise({ dur: 0.05, vol: 0.12, freq: 2500 }) },
        harvest() { noise({ dur: 0.12, vol: 0.25, freq: 2600, type: 'highpass' }); tone({ freq: 520, freqEnd: 790, dur: 0.1, vol: 0.14 }) },
        hitEntity() { tone({ type: 'square', freq: 160, freqEnd: 110, dur: 0.06, vol: 0.35 }); noise({ dur: 0.05, vol: 0.2, freq: 1200 }) },
        entityHurt() { tone({ type: 'sawtooth', freq: 300, freqEnd: 150, dur: 0.12, vol: 0.28 }) },
        entityDeath() { tone({ type: 'sawtooth', freq: 400, freqEnd: 60, dur: 0.25, vol: 0.3 }) },
        chirp() {
            const base = 1700 + Math.random() * 700
            tone({ freq: base, freqEnd: base * 1.3, dur: 0.06, vol: 0.1 })
            tone({ freq: base * 1.1, freqEnd: base * 0.9, dur: 0.06, vol: 0.09, at: 0.09 })
            tone({ freq: base * 1.25, freqEnd: base * 1.4, dur: 0.05, vol: 0.08, at: 0.18 })
        },
        swing() { noise({ dur: 0.06, vol: 0.12, freq: 1600, type: 'bandpass', q: 2 }) },
    }

    const facade = {
        play(name, opts = {}) {
            if (disposed || typeof name !== 'string' || !RECIPES[name])
                return false
            const now = performance.now()
            const specificMs = name === 'chirp' ? 3000 : name === 'mineHit' ? 120 : 0
            const throttleMs = Math.max(MIN_THROTTLE_MS, Number(opts.throttleMs) || 0, specificMs)
            if (now - (lastPlayedAt.get(name) ?? -Infinity) < throttleMs)
                return false
            if (!ensureCtx())
                return false
            lastPlayedAt.set(name, now)
            try {
                if (master)
                    master.gain.value = readSettingsVolume() * clamp01(opts.volume ?? 1)
                RECIPES[name]()
                return true
            } catch {
                return false
            }
        },
        setSfxVolume(v) {
            volumeOverride = clamp01(v)
            try { if (master) master.gain.value = volumeOverride } catch {}
            return volumeOverride
        },
        getSfxVolume: () => readSettingsVolume(),
        voices: () => activeVoices,
        maxVoices: MAX_VOICES,
        ctx: () => actx,
        dispose() {
            if (disposed)
                return
            disposed = true
            for (const [hookName, handler] of hookHandlers)
                try { removeHook(hookName, handler) } catch {}
            hookHandlers.clear()
            try {
                globalThis.removeEventListener?.('pointerdown', onGesture)
                globalThis.removeEventListener?.('keydown', onGesture)
                globalThis.removeEventListener?.('touchstart', onGesture)
            } catch {}
            try { actx?.close?.() } catch {}
            actx = null
            master = null
            if (globalThis.__game?.shell?.audio === facade)
                delete globalThis.__game.shell.audio
        },
    }

    const hookHandlers = new Map()
    const listen = (name, handler) => {
        hookHandlers.set(name, handler)
        try { addHook(name, handler) } catch {}
    }
    listen('block:break:before', () => facade.play('mineHit'))
    listen('block:break:after', () => facade.play('breakBlock'))
    listen('block:place:after', () => facade.play('placeBlock'))
    listen('survival:damage', () => facade.play('hurtPlayer'))
    listen('survival:death', () => facade.play('hurtPlayer'))
    listen('player:eat', () => facade.play('eat'))
    listen('craft', () => facade.play('craft'))
    listen('chest:open', () => facade.play('openChest'))
    listen('crop:harvest', () => facade.play('harvest'))

    let prevGround = null
    let prevVy = 0
    let chirpClock = 0
    listen('frame', frameCtx => {
        if (disposed || frameCtx?.phase !== 'before')
            return
        const player = frameCtx.player ?? globalThis.__game?.frame?.player
        if (!player)
            return
        const ground = player.can_jump === true
        const vy = Number(player.velocity?.y) || 0
        if (prevGround === true && !ground && vy > 3)
            facade.play('jump', { throttleMs: 200 })
        else if (prevGround === false && ground && prevVy < -2)
            facade.play('land', { throttleMs: 200 })
        prevGround = ground
        prevVy = vy

        chirpClock -= Number(frameCtx.dt) || 0
        if (chirpClock <= 0) {
            chirpClock = 2
            try {
                const list = globalThis.__game?.shell?.entities?.list?.() ?? []
                const pp = player.position
                const near = list.some(e =>
                    Math.hypot((e.x + (e.w ?? 1) / 2) - (pp.x + (player.size?.x ?? 0) / 2),
                        (e.y + (e.h ?? 1) / 2) - (pp.y + (player.size?.y ?? 0) / 2)) < 12)
                if (near && Math.random() < 0.6)
                    facade.play('chirp')
            } catch {}
        }
    })

    if (shell && typeof shell === 'object')
        shell.audio = facade
    return facade
}

export default installAudio
