"use strict"

/**
 * Efectos de estado por objetivo ('player' o uid de entidad).
 *
 * Las definiciones viven en el registro de mods (`registerEffect` en
 * mods/api.js) y se consultan vivas en cada uso: al desactivar un mod su
 * efecto deja de poder aplicarse y los multiplicadores de las instancias
 * vivas vuelven a 1 (la definición ya no existe).
 *
 * Multiplicador efectivo de una clave = ∏ mult^level sobre los efectos
 * activos del objetivo. Sin efectos (o sin host instalado) cada helper
 * devuelve 1 con una sola lectura de mapa: ese es el camino caliente de
 * game.js/world.js/mining.js/survival.js.
 */
import { getRegistries, addHook, removeHook } from '../mods/api.js'

export const EFFECT_KEYS = ['speed', 'mining', 'gravity', 'damageTaken']

const defaultDefs = () => {
    try { return getRegistries()?.effects ?? {} } catch { return {} }
}

const finiteOr = (value, fallback) => Number.isFinite(value) ? value : fallback

export class EffectHost {
    constructor(getDefs = defaultDefs) {
        this.getDefs = typeof getDefs === 'function' ? getDefs : defaultDefs
        /** objetivo (string) -> Map(id -> {id, target, level, remaining, duration}) */
        this.byTarget = new Map()
    }

    defOf(id) {
        const defs = this.getDefs()
        return defs?.[id] ?? null
    }

    /**
     * Aplica (o refresca) un efecto. opts: {duration, level}. Devuelve una
     * copia del estado aplicado o null si el efecto no está registrado.
     */
    apply(id, target = 'player', opts = {}) {
        const def = this.defOf(id)
        if (!def)
            return null
        const key = String(target ?? 'player')
        const maxLevel = Number.isInteger(def.maxLevel) && def.maxLevel > 0 ? def.maxLevel : 4
        let level = Math.floor(finiteOr(Number(opts.level), 1))
        if (!Number.isFinite(level) || level < 1)
            level = 1
        level = Math.min(level, maxLevel)
        const wanted = finiteOr(Number(opts.duration), finiteOr(Number(def.duration), 30))
        const duration = wanted > 0 && Number.isFinite(wanted) ? wanted : 30
        let bucket = this.byTarget.get(key)
        if (!bucket)
            this.byTarget.set(key, bucket = new Map())
        const entry = { id: String(id), target: key, level, remaining: duration, duration }
        bucket.set(entry.id, entry)
        return { ...entry }
    }

    /** clear(target) quita todo; clear(target, id) solo ese efecto. */
    clear(target = 'player', id = null) {
        const key = String(target ?? 'player')
        const bucket = this.byTarget.get(key)
        if (!bucket)
            return false
        if (id != null) {
            const had = bucket.delete(String(id))
            if (!bucket.size)
                this.byTarget.delete(key)
            return had
        }
        this.byTarget.delete(key)
        return bucket.size > 0
    }

    list(target = 'player') {
        const bucket = this.byTarget.get(String(target ?? 'player'))
        if (!bucket)
            return []
        return [...bucket.values()]
            .sort((a, b) => a.id.localeCompare(b.id))
            .map(entry => ({ ...entry }))
    }

    has(target = 'player') {
        const bucket = this.byTarget.get(String(target ?? 'player'))
        return !!bucket?.size
    }

    /** Avanza los relojes; devuelve los ids expirados (para diagnóstico). */
    tick(dt) {
        const step = finiteOr(Number(dt), 0)
        if (step <= 0)
            return []
        const expired = []
        for (const [key, bucket] of [...this.byTarget]) {
            for (const [id, entry] of [...bucket]) {
                entry.remaining -= step
                if (entry.remaining <= 0) {
                    bucket.delete(id)
                    expired.push({ target: key, id })
                }
            }
            if (!bucket.size)
                this.byTarget.delete(key)
        }
        return expired
    }

    multiplier(target, keyName) {
        const bucket = this.byTarget.get(String(target ?? 'player'))
        if (!bucket?.size)
            return 1
        // Suma en espacio logarítmico (sin desbordar con definiciones
        // hostiles: mult 10 × nivel 10 × varios efectos) y clamp final
        // [0.01, 100] del producto compuesto.
        let logOut = 0
        for (const entry of bucket.values()) {
            const def = this.defOf(entry.id)
            if (!def)
                continue
            const mult = def.modifiers?.[keyName]
            if (Number.isFinite(mult) && mult > 0 && mult !== 1)
                logOut += entry.level * Math.log(mult)
        }
        const clamped = Math.min(Math.log(100), Math.max(Math.log(0.01), logOut))
        const out = Math.exp(clamped)
        return Number.isFinite(out) && out > 0 ? out : 1
    }

    speedOf(target = 'player') { return this.multiplier(target, 'speed') }
    miningOf(target = 'player') { return this.multiplier(target, 'mining') }
    gravityOf(target = 'player') { return this.multiplier(target, 'gravity') }
    damageTakenOf(target = 'player') { return this.multiplier(target, 'damageTaken') }

    clearAll() { this.byTarget.clear() }
}

export function createEffectHost(getDefs) {
    return new EffectHost(getDefs)
}

/**
 * Instalación de juego (firma para el cableado del orquestador en
 * shell/game-shell.js):
 *
 *   const effects = installEffects()                       // o {host, api}
 *   // publica __game.shell.effects = {host, apply, clear, list, tick,
 *   //   speedOf, miningOf, gravityOf, damageTakenOf, dispose}
 *
 * - Escucha 'survival:death' (survival.js lo emite en die()) y limpia los
 *   efectos del jugador.
 * - Avanza los relojes en el hook 'frame' tras la fase 'after' (una vez por
 *   frame, con ctx.dt de game.js).
 * - Idempotente: si __game.shell.effects ya existe devuelve esa fachada.
 */
export function installEffects(options = {}) {
    const shell = globalThis.__game?.shell
    if (shell?.effects && typeof shell.effects === 'object')
        return shell.effects
    const host = options.host instanceof EffectHost
        ? options.host : new EffectHost(options.getEffects)
    const onFrame = ctx => {
        if (ctx?.phase !== 'after')
            return
        host.tick(ctx.dt ?? 0)
    }
    const onDeath = () => { host.clear('player') }
    addHook('frame', onFrame)
    addHook('survival:death', onDeath)
    const facade = {
        host,
        apply: (id, target, opts) => host.apply(id, target, opts),
        clear: (target, id) => host.clear(target, id),
        list: target => host.list(target),
        tick: dt => host.tick(dt),
        speedOf: target => host.speedOf(target),
        miningOf: target => host.miningOf(target),
        gravityOf: target => host.gravityOf(target),
        damageTakenOf: target => host.damageTakenOf(target),
        dispose() {
            removeHook('frame', onFrame)
            removeHook('survival:death', onDeath)
            host.clearAll()
            if (globalThis.__game?.shell?.effects === facade)
                delete globalThis.__game.shell.effects
        },
    }
    if (shell && typeof shell === 'object')
        shell.effects = facade
    return facade
}

export default installEffects
