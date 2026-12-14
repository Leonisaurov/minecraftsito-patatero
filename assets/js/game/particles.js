"use strict"

/**
 * Partículas (etapa III, frente C): host con pool acotado.
 *
 * - Pool: máximo 300 vivas; al morir se hace swap-remove y el objeto vuelve
 *   a una lista libre reutilizable (sin basura por frame).
 * - `burst(x, y, kind, n, opts)`: kinds core `chip` (minería), `sparkle`
 *   (cosecha/crecimiento), `dust` (aterrizaje), `heart` (alimentar), `hit`
 *   (daño), `puff` (colocación). Kinds de mods llegan por
 *   `api.registerParticleKind(id, def)` de A: se consumen de forma defensiva
 *   desde `getRegistries()` (`particleKinds`/`particles`) en cada burst,
 *   con los defaults core como base. Una def de mod es parcial: hereda del
 *   kind core más parecido (`chip`) salvo `color/colors/gravity/life/size`.
 * - Escucha hooks existentes sin tocar player.js:
 *   `block:break:after` → chip(+sparkle si cosecha), `block:place:after` →
 *   puff, `survival:damage` → hit, `frame` → update + aterrizaje del
 *   jugador (vy negativa→0 tras caída >1.5 teselas ⇒ dust).
 * - Dibujo en coordenadas de tesela, tras entidades y antes de la luz
 *   (seam en camera.js → `shell.particles.draw(camera)`).
 */
import { ctx, normalize } from '../canvas.js'
import { addHook, removeHook, getRegistries } from '../mods/api.js'

export const MAX_PARTICLES = 300

// Color de escombros por material (Etapa V.5, Frente C): antes TODOS los
// bloques soltaban los mismos chirridos marrones; ahora el color del polvo
// lee el material del bloque roto.
const MATERIAL_COLORS = Object.freeze({
    piedra: ['#8f9690', '#a8afa9', '#6d756f', '#c4c9c2'],
    tierra: ['#8a5c39', '#a57446', '#c39263', '#6f4a2f'],
    madera: ['#a87c48', '#c89a5d', '#7d5731', '#d9b77e'],
    hojas: ['#4f9b5d', '#6fbd75', '#36794a', '#9bcf82'],
    metal: ['#b6c2c4', '#d9e2e3', '#88999b', '#eef3f2'],
    carbon: ['#2b2b30', '#45454c', '#5e5e66', '#1b1b20'],
    trigo: ['#e8c56a', '#f2d484', '#c69b45', '#fff1bd'],
    agua: ['#6fc3d8', '#a5e0ee', '#4d9db8', '#d2f2f7'],
    lana: ['#eee9dc', '#d4cdbc', '#fffaf0', '#bfb7a6'],
})
const COLOR_RULES = [
    [/cobblestone|piedra|command|bloque-comandos/, 'piedra'],
    [/hierro|cobre|lingote|pico-hierro/, 'metal'],
    [/carbon/, 'carbon'],
    [/trigo|semilla/, 'trigo'],
    [/wood|tronco|ladder|cofre|puerta|workbench/, 'madera'],
    [/hojas|pasto|flor|arbusto|planta/, 'hojas'],
    [/tierra|labrada|papa|zanahoria/, 'tierra'],
    [/agua|nieve/, 'agua'],
    [/lana/, 'lana'],
]
export function colorsForBlock(blockId) {
    const id = String(blockId ?? '')
    for (const [re, key] of COLOR_RULES)
        if (re.test(id)) return MATERIAL_COLORS[key]
    return null
}

const DEFAULT_KINDS = Object.freeze({
    chip:    { colors: ['#8a5c39', '#a57446', '#d0a26d', '#c6ccc6'], gravity: 14, life: 0.45, size: 0.09, speed: 2.2 },
    sparkle: { colors: ['#f2d484', '#fff1bd', '#e3b95a'], gravity: -1.5, life: 0.7, size: 0.08, speed: 1.2 },
    dust:    { colors: ['#d8c9a8', '#b8a888', '#e8dcc0'], gravity: -2, life: 0.55, size: 0.13, speed: 1.6 },
    heart:   { colors: ['#e35a7a', '#f28aa5'], gravity: -2.5, life: 0.9, size: 0.16, speed: 0.7 },
    hit:     { colors: ['#d75a4a', '#a83226', '#f2d484'], gravity: 5, life: 0.35, size: 0.1, speed: 2.6 },
    puff:    { colors: ['#e8e4da', '#c9c4b8'], gravity: -0.6, life: 0.5, size: 0.16, speed: 0.9 },
})

const rand = (rng, min, max) => min + rng() * (max - min)

// RNG por defecto: Math.random (las partículas no afectan al determinismo
// del mundo; son puro efecto visual).
const defaultRng = () => Math.random()

function registryKinds() {
    const out = {}
    try {
        const reg = getRegistries() ?? {}
        for (const key of ['particleKinds', 'particles']) {
            const table = reg[key]
            if (!table) continue
            const entries = typeof table.entries === 'function'
                ? [...table.entries()] : Object.entries(table)
            for (const [id, def] of entries)
                if (id && def && typeof def === 'object') out[id] = def
        }
    } catch {}
    return out
}

export function createParticles(options = {}) {
    const rng = typeof options.rng === 'function' ? options.rng : defaultRng
    const max = Number.isFinite(Number(options.max)) && Number(options.max) > 0
        ? Math.min(MAX_PARTICLES, Math.floor(Number(options.max))) : MAX_PARTICLES
    /** @type {Array<any>} vivas */
    const live = []
    /** Objetos reciclados (pool). */
    const free = []

    const kindDef = kind => {
        const base = DEFAULT_KINDS[kind] ?? DEFAULT_KINDS.chip
        const mod = registryKinds()[kind]
        if (!mod) return base
        return {
            colors: Array.isArray(mod.colors) && mod.colors.length ? mod.colors
                : (mod.color ? [mod.color] : base.colors),
            gravity: Number.isFinite(Number(mod.gravity)) ? Number(mod.gravity) : base.gravity,
            life: Number.isFinite(Number(mod.life)) ? Number(mod.life) : base.life,
            size: Number.isFinite(Number(mod.size)) ? Number(mod.size) : base.size,
            speed: Number.isFinite(Number(mod.speed)) ? Number(mod.speed) : base.speed,
        }
    }

    function burst(x, y, kind = 'chip', n = 8, opts = {}) {
        const def = kindDef(kind)
        const colors = Array.isArray(opts.colors) && opts.colors.length ? opts.colors : def.colors
        const count = Math.max(0, Math.min(Math.floor(Number(n) || 0), max))
        const spread = Number.isFinite(Number(opts.spread)) ? Number(opts.spread) : 0.7
        const up = Number.isFinite(Number(opts.up)) ? Number(opts.up) : 1.6
        let spawned = 0
        for (let i = 0; i < count; i++) {
            if (live.length >= max) break
            const p = free.pop() ?? {}
            p.x = x + rand(rng, -spread / 2, spread / 2) + (opts.centerX ? 0.5 : 0)
            p.y = y + rand(rng, -spread / 2, spread / 2) + (opts.centerY ? 0.5 : 0)
            const ang = rng() * Math.PI * 2
            const spd = def.speed * rand(rng, 0.3, 1)
            p.vx = Math.cos(ang) * spd * (opts.vxScale ?? 1)
            p.vy = Math.sin(ang) * spd * 0.6 + up * rand(rng, 0.2, 1)
            p.life = def.life * rand(rng, 0.6, 1.15)
            p.maxLife = p.life
            p.kind = kind
            p.size = def.size * rand(rng, 0.7, 1.3)
            p.color = colors[Math.floor(rng() * colors.length)] ?? colors[0]
            p.gravity = def.gravity
            p.rot = rng() * Math.PI * 2
            live.push(p)
            spawned++
        }
        return spawned
    }

    function update(dt) {
        const step = Number.isFinite(Number(dt)) && Number(dt) > 0 ? Number(dt) : 0
        if (!step) return live.length
        for (let i = live.length - 1; i >= 0; i--) {
            const p = live[i]
            p.life -= step
            if (p.life <= 0) {
                // swap-remove: la última viva ocupa el hueco.
                const last = live.pop()
                if (i < live.length) live[i] = last
                free.push(p)
                continue
            }
            p.vy -= p.gravity * step // y crece hacia arriba en este mundo
            p.vx *= Math.exp(-2.2 * step)
            p.vy *= Math.exp(-0.6 * step)
            p.x += p.vx * step
            p.y += p.vy * step
            p.rot += step * 3
        }
        return live.length
    }

    const drawOne = (p, gx = p.x, gy = p.y) => {
        const alpha = Math.max(0, Math.min(1, p.life / Math.max(0.01, p.maxLife)))
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.color
        if (p.kind === 'heart') {
            // Corazón pixel: dos lóbulos + triángulo invertido.
            const s = p.size
            ctx.fillRect(gx - s * 0.45, gy - s * 0.1, s * 0.4, s * 0.4)
            ctx.fillRect(gx + s * 0.05, gy - s * 0.1, s * 0.4, s * 0.4)
            ctx.fillRect(gx - s * 0.3, gy + s * 0.25, s * 0.6, s * 0.3)
            ctx.fillRect(gx - s * 0.15, gy + s * 0.5, s * 0.3, s * 0.25)
        } else if (p.kind === 'sparkle') {
            // Destello: cruz de 4 puntas.
            const s = p.size * (0.6 + alpha * 0.8)
            ctx.fillRect(gx - s, gy - s * 0.18, s * 2, s * 0.36)
            ctx.fillRect(gx - s * 0.18, gy - s, s * 0.36, s * 2)
        } else {
            const s = p.size * (p.kind === 'puff' ? (1.6 - alpha * 0.6) : 1)
            ctx.fillRect(gx - s / 2, gy - s / 2, s, s)
        }
        ctx.globalAlpha = 1
    }

    // Dibujo en espacio de tesela alineado con el terreno (misma
    // traslación fraccionaria que camera.js). Las partículas viven en
    // coordenadas de MUNDO: aquí se convierten a la rejilla de pantalla
    // (gx = x - rx + tile_offset_x, gy = ry - y + tile_offset). Sin esta
    // conversión se dibujaban a tantas teselas de distancia como valía la
    // posición de la cámara y salían fuera de pantalla.
    function draw(camera) {
        if (!camera || !live.length) return
        const rx = Math.floor(camera.position.x)
        const ry = Math.floor(camera.position.y)
        const offX = camera.tile_offset_x ?? camera.tile_offset ?? 0
        const offY = camera.tile_offset ?? 0
        ctx.save()
        normalize(camera.offset.x, camera.offset.y, camera.tile_size, camera.tile_size)
        ctx.save()
        applyTranslate(camera)
        for (const p of live)
            drawOne(p, p.x - rx + offX, ry - p.y + offY)
        ctx.restore()
        ctx.restore()
    }

    function applyTranslate(camera) {
        const px = camera.position.x
        if (px < 0) {
            const p = -px % 1
            if (p == 0) ctx.translate(0, camera.position.y % 1)
            else ctx.translate(p - 1, camera.position.y % 1)
        } else
            ctx.translate(-px % 1, camera.position.y % 1)
    }

    return {
        burst,
        update,
        draw,
        count: () => live.length,
        list: () => live.map(p => ({ ...p })),
        kinds: () => Object.keys({ ...DEFAULT_KINDS, ...registryKinds() }),
        clear() { while (live.length) free.push(live.pop()) },
        max,
    }
}

export function installParticles(options = {}) {
    const host = createParticles(options)
    const playerOf = ctxObj => ctxObj?.player ?? options.player ??
        (() => { try { return globalThis.__game?.shell?.player ?? null } catch { return null } })()

    // Aterrizaje: seguir la Y del jugador mientras cae (vy<0 en este mundo
    // es caída; el salto es vy>0). Al pasar a vy≈0 tras caer >1.5 teselas:
    // dust en los pies.
    //
    // Teleporte/respawn (CONFIRMADO por crítico, etapa III): un salto de
    // posición entre frames mayor que lo físicamente plausible para la
    // velocidad registrada (|Δy| > max(|vy|,|vyPrev|)·dt + 1 tesela de
    // margen, o |Δx| > 12·dt + 1) NO es un aterrizaje: se resetea la
    // detección y se reinicia desde la nueva posición, sin dust. Un
    // aterrizaje real es continuo (Δy ≈ vy·dt en el frame del contacto).
    let fallPeakY = null
    let wasFalling = false
    let prevPos = null
    let prevVy = 0
    const onFrame = frameCtx => {
        const dt = frameCtx?.dt ?? 0
        host.update(dt)
        const player = playerOf(frameCtx)
        if (!player?.position) { prevPos = null; return }
        const vy = player.velocity?.y ?? 0
        const x = player.position.x
        const y = player.position.y
        if (prevPos) {
            const maxDy = Math.max(Math.abs(prevVy), Math.abs(vy)) * dt + 1
            const maxDx = 12 * dt + 1
            if (Math.abs(y - prevPos.y) > maxDy || Math.abs(x - prevPos.x) > maxDx) {
                wasFalling = false
                fallPeakY = null
            }
        }
        if (vy < -0.5) {
            wasFalling = true
            if (fallPeakY == null || y > fallPeakY) fallPeakY = y
        } else if (wasFalling && Math.abs(vy) < 0.5) {
            const drop = (fallPeakY ?? y) - y
            if (drop > 1.5)
                host.burst(player.position.x + (player.size?.x ?? 1) / 2, y, 'dust',
                    Math.min(14, 4 + Math.floor(drop * 2)), { spread: 1.1, up: 0.8 })
            wasFalling = false
            fallPeakY = null
        }
        if (Math.abs(vy) < 0.5 && !wasFalling) fallPeakY = null
        prevPos = { x, y }
        prevVy = vy
    }

    const onBreak = ctxObj => {
        if (ctxObj?.x == null || ctxObj?.y == null) return
        const colors = colorsForBlock(ctxObj.blockId)
        host.burst(ctxObj.x, ctxObj.y, 'chip', 10, { centerX: true, centerY: true, colors })
        // Cosecha/cultivos (trigo maduro y familia papa/zanahoria de B):
        if (String(ctxObj.blockId ?? '').includes('trigo-4') ||
            String(ctxObj.blockId ?? '').startsWith('papa-') ||
            String(ctxObj.blockId ?? '').startsWith('zanahoria-'))
            host.burst(ctxObj.x, ctxObj.y, 'sparkle', 6, { centerX: true, centerY: true, up: 1 })
    }
    const onPlace = ctxObj => {
        if (ctxObj?.x == null || ctxObj?.y == null) return
        host.burst(ctxObj.x, ctxObj.y, 'puff', 5, { centerX: true, centerY: true, up: 0.5 })
    }
    const onDamage = ctxObj => {
        const player = playerOf(ctxObj)
        const x = ctxObj?.x ?? (player ? player.position.x + 0.5 : null)
        const y = ctxObj?.y ?? (player ? player.position.y + 0.8 : null)
        if (x == null || y == null) return
        host.burst(x, y, 'hit', 7, { up: 1.2 })
    }
    const onEntityDamage = ctxObj => {
        const ent = ctxObj?.entity
        // Sin coordenada explícita, el centro del AABB de la entidad, no su
        // esquina inferior-izquierda (antes el golpe nacía bajo el pie).
        const x = ctxObj?.x ?? (ent ? ent.position.x + (ent.w ?? ent.size?.x ?? 1) / 2 : null)
        const y = ctxObj?.y ?? (ent ? ent.position.y + (ent.h ?? ent.size?.y ?? 1) / 2 : null)
        if (x == null || y == null) return
        host.burst(x, y, 'hit', 7, { up: 1.2 })
    }
    const onEat = ctxObj => {
        const player = playerOf(ctxObj)
        if (!player?.position)
            return
        // Comer: migas junto a la boca (0.62 de la altura del cuerpo).
        host.burst(player.position.x + (player.size?.x ?? 1) * 0.72,
            player.position.y + (player.size?.y ?? 1) * 0.66,
            'puff', 4, { spread: 0.18, up: 0.5 })
    }
    const onEntityDeath = ctxObj => {
        const ent = ctxObj?.entity
        const x = ctxObj?.x ?? (ent ? ent.position.x + (ent.w ?? ent.size?.x ?? 1) / 2 : null)
        const y = ctxObj?.y ?? (ent ? ent.position.y + (ent.h ?? ent.size?.y ?? 1) / 2 : null)
        if (x == null || y == null) return
        host.burst(x, y, 'puff', 9, { spread: 0.7, up: 1.1 })
    }
    const onHarvest = ctxObj => {
        if (ctxObj?.x == null || ctxObj?.y == null) return
        host.burst(ctxObj.x, ctxObj.y, 'sparkle', 6,
            { centerX: true, centerY: true, up: 1.2 })
    }

    const hooks = [
        ['frame', onFrame],
        ['block:break:after', onBreak],
        ['block:place:after', onPlace],
        ['survival:damage', onDamage],
        ['entity:damage', onEntityDamage],
        ['entity:hurt', onEntityDamage],
        ['entity:death', onEntityDeath],
        ['player:eat', onEat],
        ['crop:harvest', onHarvest],
    ]
    let hooked = false
    try {
        for (const [name, fn] of hooks) addHook(name, fn)
        hooked = true
    } catch {}

    return {
        ...host,
        host,
        draw: camera => host.draw(camera),
        dispose() {
            if (hooked) {
                try { for (const [name, fn] of hooks) removeHook(name, fn) } catch {}
            }
            host.clear()
        },
    }
}

export default installParticles
