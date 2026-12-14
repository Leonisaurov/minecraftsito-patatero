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
 * gesto no lanza (queda suspendido/inaudible). Volumen desde los ajustes del
 * Frente D (`sfxVolume`, `muteSfx`, `musicVolume`; defecto 1 si faltan, clamp
 * [0,1]), leídos defensivamente de `__settings`/`__game.shell.settings` en
 * cada play sin escribir nunca en ellos. Los efectos tienen variación de
 * tono y timbre por material. `startAmbient()` activa un pad sintetizado
 * opcional en un bus separado controlado por `musicVolume`.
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

// El Frente D define los ajustes en mcp.settings.v1; si no existen, volumen 1.
const DEFAULT_VOLUME = 1
const clamp01 = v => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_VOLUME
}

/**
 * Curva del limitador de techo: identidad hasta 0.7, saturación suave con
 * tanh después y techo 0.95. `bypass` instala la identidad (sólo sondas).
 */
function makeSoftClipCurve(node, bypass) {
    const n = 2048
    const curve = new Float32Array(n)
    const knee = 0.7
    for (let i = 0; i < n; i++) {
        const x = (2 * i) / (n - 1) - 1
        const ax = Math.abs(x)
        const y = bypass || ax <= knee
            ? x
            : Math.sign(x) * (knee + (0.95 - knee) * Math.tanh((ax - knee) / (0.95 - knee)))
        curve[i] = y
    }
    node.curve = curve
}
// Variación sutil de tono (evita el "bip" idéntico repetido) y materiales.
const jitter = () => 1 + (Math.random() - 0.5) * 0.16
const MATERIAL = {
    piedra: { pitch: 1.0, bright: 1400 },
    cobblestone: { pitch: 0.95, bright: 1500 },
    carbon: { pitch: 0.8, bright: 900 },
    metal: { pitch: 1.28, bright: 2600 },
    tierra: { pitch: 0.72, bright: 700 },
    madera: { pitch: 0.85, bright: 1100 },
    hojas: { pitch: 1.15, bright: 3200 },
    agua: { pitch: 1.35, bright: 2400 },
}
const MATERIAL_BY_ID = [
    [/cobblestone|piedra|command|bloque-comandos/, 'piedra'],
    [/carbon/, 'carbon'],
    [/hierro|cobre|lingote|pico-hierro|espada-hierro/, 'metal'],
    [/wood|tronco|ladder|hacha|pala|azada|pico$/, 'madera'],
    [/hojas|pasto|flor|trigo|arbusto/, 'hojas'],
    [/tierra|labrada|papa|zanahoria/, 'tierra'],
    [/agua/, 'agua'],
]
function materialFor(blockId) {
    const id = String(blockId ?? '')
    for (const [re, key] of MATERIAL_BY_ID)
        if (re.test(id)) return MATERIAL[key]
    return MATERIAL.piedra
}

export function installAudio(options = {}) {
    const shell = globalThis.__game?.shell
    if (shell?.audio && typeof shell.audio === 'object' && typeof shell.audio.play === 'function')
        return shell.audio

    const settingsFacade = options.settingsFacade ?? options.settings ?? null
    let volumeOverride = null
    let musicOverride = null
    let actx = null
    let master = null
    let musicBus = null
    // V6-C: limitador suave compartido. Sin él, tres voces solapadas podían
    // sumar >1.0 antes del destino y recortar justo en minería/combate.
    let limiter = null
    let softClip = null
    let ambientNodes = []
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

    /** Lectura DEFENSIVA de un ajuste: nunca se escribe en settings. */
    const readSetting = name => {
        const facades = [settingsFacade, globalThis.__settings,
            globalThis.__game?.shell?.settings]
        for (const f of facades) {
            if (!f) continue
            try {
                const got = typeof f.get === 'function' ? f.get() : null
                if (got != null && got[name] != null)
                    return got[name]
            } catch {}
            if (f[name] != null && f[name] !== '')
                return f[name]
        }
        return undefined
    }
    const readSettingsVolume = () => {
        if (volumeOverride != null)
            return volumeOverride
        if (readSetting('muteSfx') === true)
            return 0
        const v = readSetting('sfxVolume')
        return v == null ? DEFAULT_VOLUME : clamp01(v)
    }
    const readMusicVolume = () => {
        if (musicOverride != null)
            return musicOverride
        const v = readSetting('musicVolume')
        return v == null ? DEFAULT_VOLUME : clamp01(v)
    }

    const ensureCtx = () => {
        if (actx)
            return actx
        try {
            const AC = globalThis.AudioContext || globalThis.webkitAudioContext
            if (typeof AC !== 'function')
                return null
            actx = new AC()
            // Umbral -6 dB (cerca del techo): un sonido suelto con volumen
            // 0.7 pica ~0.43 (-7.2 dB) y NO entra en compresión. Ratio alto,
            // ataque corto: la suma de varias voces se frena antes de 0 dBFS.
            limiter = actx.createDynamicsCompressor()
            limiter.threshold.value = -6
            // knee amplio: Chromium aplica ganancia de compensación inversa
            // al knee; con knee=0 un sonido suelto subía +3,4 dB. Con 30 el
            // efecto medido en un sonido es +0,18 dB (transparent).
            limiter.knee.value = 30
            limiter.ratio.value = 20
            limiter.attack.value = 0.003
            limiter.release.value = 0.12
            // Red de seguridad: el compresor de Web Audio NO garantiza un
            // techo duro (su compensación puede dejar la suma en 1.3). Un
            // waveshaper lineal hasta 0.7 y suave después acota a 0.95 sin
            // tocar un sonido suelto, así que la suma nunca recorta.
            softClip = actx.createWaveShaper()
            makeSoftClipCurve(softClip, false)
            limiter.connect(softClip)
            softClip.connect(actx.destination)
            master = actx.createGain()
            master.gain.value = readSettingsVolume()
            master.connect(limiter)
            // Bus separado: musicVolume no debe alterar los efectos ni viceversa.
            musicBus = actx.createGain()
            musicBus.gain.value = readMusicVolume()
            musicBus.connect(limiter)
        } catch {
            actx = null
            master = null
            musicBus = null
            limiter = null
            softClip = null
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
        mineHit(opts = {}) {
            const m = materialFor(opts.blockId)
            noise({ dur: 0.05, vol: 0.2, freq: m.bright * jitter() })
            tone({ type: 'square', freq: 180 * m.pitch * jitter(), dur: 0.04, vol: 0.1 })
        },
        breakBlock(opts = {}) {
            const m = materialFor(opts.blockId)
            noise({ dur: 0.16, vol: 0.4, freq: m.bright * jitter() })
            tone({ type: 'triangle', freq: 150 * m.pitch * jitter(), freqEnd: 70 * m.pitch,
                dur: 0.14, vol: 0.22 })
        },
        placeBlock() {
            tone({ type: 'square', freq: 230 * jitter(), freqEnd: 180 * jitter(), dur: 0.07, vol: 0.24 })
            noise({ dur: 0.03, vol: 0.14, freq: 2000 * jitter() })
        },
        jump() { tone({ freq: 300 * jitter(), freqEnd: 540 * jitter(), dur: 0.12, vol: 0.16 }) },
        land() {
            noise({ dur: 0.08, vol: 0.28, freq: 420 * jitter() })
            tone({ freq: 95 * jitter(), freqEnd: 60, dur: 0.08, vol: 0.2 })
        },
        hurtPlayer() { tone({ type: 'sawtooth', freq: 220 * jitter(), freqEnd: 110, dur: 0.18, vol: 0.33 }) },
        eat() {
            for (let i = 0; i < 3; i++)
                noise({ dur: 0.06, vol: 0.18, at: i * 0.09, freq: 700 * jitter(), type: 'bandpass' })
        },
        craft() {
            tone({ type: 'square', freq: 660 * jitter(), dur: 0.07, vol: 0.15 })
            tone({ type: 'square', freq: 880 * jitter(), dur: 0.09, vol: 0.15, at: 0.08 })
        },
        openChest() {
            tone({ type: 'triangle', freq: 180 * jitter(), freqEnd: 330, dur: 0.15, vol: 0.2 })
            noise({ dur: 0.05, vol: 0.12, freq: 2500 * jitter() })
        },
        harvest() {
            noise({ dur: 0.12, vol: 0.24, freq: 2600 * jitter(), type: 'highpass' })
            tone({ freq: 520 * jitter(), freqEnd: 790, dur: 0.1, vol: 0.14 })
        },
        hitEntity() {
            tone({ type: 'square', freq: 160 * jitter(), freqEnd: 110, dur: 0.06, vol: 0.32 })
            noise({ dur: 0.05, vol: 0.2, freq: 1200 * jitter() })
        },
        entityHurt() { tone({ type: 'sawtooth', freq: 300 * jitter(), freqEnd: 150, dur: 0.12, vol: 0.26 }) },
        entityDeath() { tone({ type: 'sawtooth', freq: 400 * jitter(), freqEnd: 60, dur: 0.25, vol: 0.28 }) },
        chirp() {
            const base = 1700 + Math.random() * 700
            tone({ freq: base, freqEnd: base * 1.3, dur: 0.06, vol: 0.1 })
            tone({ freq: base * 1.1, freqEnd: base * 0.9, dur: 0.06, vol: 0.09, at: 0.09 })
            tone({ freq: base * 1.25, freqEnd: base * 1.4, dur: 0.05, vol: 0.08, at: 0.18 })
        },
        swing() { noise({ dur: 0.06, vol: 0.12, freq: 1600 * jitter(), type: 'bandpass', q: 2 }) },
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
                RECIPES[name](opts)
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
        setMusicVolume(v) {
            musicOverride = clamp01(v)
            try { if (musicBus) musicBus.gain.value = musicOverride } catch {}
            return musicOverride
        },
        getMusicVolume: () => readMusicVolume(),
        /** Ambiente musical SINTETIZADO (sin ficheros): pad muy sutil. */
        startAmbient() {
            if (ambientNodes.length || !ensureCtx() || !musicBus)
                return false
            try {
                // Acorde de La menor abierto; volumen por voz ~0.02 para que
                // nunca tape los efectos. Un LFO lento da movimiento sin repetir.
                for (const [freq, vol, type] of [
                    [110, 0.022, 'sine'], [164.81, 0.016, 'triangle'],
                    [220, 0.014, 'sine'], [329.63, 0.010, 'sine'],
                ]) {
                    const osc = actx.createOscillator()
                    const gain = actx.createGain()
                    osc.type = type
                    osc.frequency.value = freq * jitter()
                    gain.gain.value = vol
                    osc.connect(gain)
                    gain.connect(musicBus)
                    osc.start()
                    ambientNodes.push({ osc, gain })
                }
                return true
            } catch { return false }
        },
        stopAmbient() {
            for (const n of ambientNodes)
                try { n.osc.stop(); n.osc.disconnect(); n.gain.disconnect() } catch {}
            ambientNodes = []
            return true
        },
        voices: () => activeVoices,
        maxVoices: MAX_VOICES,
        ctx: () => actx,
        /** Nodo limitador (para sondas de medición); null si el ctx no nació. */
        limiter: () => limiter,
        softClip: () => softClip,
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
            facade.stopAmbient()
            try { limiter?.disconnect?.() } catch {}
            try { softClip?.disconnect?.() } catch {}
            try { actx?.close?.() } catch {}
            actx = null
            master = null
            musicBus = null
            limiter = null
            softClip = null
            if (globalThis.__game?.shell?.audio === facade)
                delete globalThis.__game.shell.audio
        },
    }

    const hookHandlers = new Map()
    const listen = (name, handler) => {
        hookHandlers.set(name, handler)
        try { addHook(name, handler) } catch {}
    }
    listen('block:break:before', c => facade.play('mineHit', { blockId: c?.blockId }))
    listen('block:break:after', c => facade.play('breakBlock', { blockId: c?.blockId }))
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
