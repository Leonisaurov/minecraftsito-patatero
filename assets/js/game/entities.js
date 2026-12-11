"use strict"

/**
 * Entidades de mod (runtime 2D): tipos registrados con registerEntity
 * (mods/api.js) e instancias del EntityHost.
 *
 * Cada instancia es un objeto plano con `position`/`size`/`velocity` Cord
 * (lo que camera.js y la sonda esperan: camera corre por world.entities,
 * traslada a entity.position y llama entity.draw(tile_size) en coordenadas
 * de tesela, igual que Player.draw) y accesores x/y/vx/vy/w/h sobre esos
 * Cord. A propósito NO implementa `update()`: World.update salta las
 * entidades sin update (solo el jugador tiene física de Entity), y este
 * host aplica su propia física (gravedad del tipo × efecto gravityOf(uid),
 * colisión por ejes con isSolidAt si collide) en EntityHost.update().
 *
 * El ctx de onSpawn/onUpdate/onDamage/onDeath es
 * {entity, host, data, dt?, map, damage(n, src), despawn(reason?)}; el mod
 * puede escribir entity.vx/vy (o velocity) y guardar estado persistible en
 * entity.data (JSON; ver serialize()).
 */
import { Cord } from '../ui/measures/cord.js'
import { BLOCKS, ITEMS } from '../graphics/game_assets.js'
import { ctx, draw_image } from '../canvas.js'
import { isSolidAt } from './blocks.js'
import { getRegistries } from '../mods/api.js'

const EPS = 1e-4
const MAX_ENTITIES = 200

const defaultTypes = () => {
    try { return getRegistries()?.entities ?? {} } catch { return {} }
}
const finiteOr = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback

// w/h de instancia acotados SIEMPRE (spawn, setters, restore): un tamaño
// hostil (2000×2000) hacía bodyBlocked cuadrático por update.
const SIZE_MIN = 0.05
const SIZE_MAX = 8
const clampSize = (value, fallback) => {
    let n
    try { n = finiteOr(value, fallback) } catch {
        try { n = finiteOr(fallback, 1) } catch { n = 1 }
    }
    return Math.min(SIZE_MAX, Math.max(SIZE_MIN, n))
}

function jsonClone(value, fallback) {
    try {
        return value === undefined ? fallback : JSON.parse(JSON.stringify(value))
    } catch {
        return fallback
    }
}

/** ¿El AABB [x,x+w]×[y,y+h] toca algún sólido? Mismo inset que Entity. */
function bodyBlocked(map, x, y, w, h) {
    for (let ty = Math.floor(y + EPS); ty <= Math.floor(y + h - EPS); ty++) {
        for (let tx = Math.floor(x + EPS); tx <= Math.floor(x + w - EPS); tx++) {
            if (isSolidAt(map, tx, ty))
                return true
        }
    }
    return false
}

function graphicFor(texture) {
    if (typeof texture !== 'string')
        return null
    return BLOCKS[texture] ?? ITEMS[texture] ?? null
}

function makeInstance(host, def, opts) {
    const position = new Cord(finiteOr(opts.x, 0), finiteOr(opts.y, 0))
    const velocity = new Cord(finiteOr(opts.vx, 0), finiteOr(opts.vy, 0))
    const size = new Cord(
        clampSize(opts.w ?? def.width, 1),
        clampSize(opts.h ?? def.height, 1),
    )
    const inst = {
        uid: opts.uid,
        typeId: def.id,
        health: Math.max(0.01, finiteOr(opts.health, finiteOr(def.health, 10))),
        data: opts.data && typeof opts.data === 'object' && !Array.isArray(opts.data)
            ? jsonClone(opts.data, {}) : {},
        age: 0,
        on_ground: false,
        hitWall: false,
        position,
        velocity,
        size,
    }
    const access = (prop, read, write) => Object.defineProperty(inst, prop, {
        enumerable: true, configurable: true, get: read, set: write,
    })
    access('x', () => position.x, v => { position.x = finiteOr(v, position.x) })
    access('y', () => position.y, v => { position.y = finiteOr(v, position.y) })
    access('vx', () => velocity.x, v => { velocity.x = finiteOr(v, velocity.x) })
    access('vy', () => velocity.y, v => { velocity.y = finiteOr(v, velocity.y) })
    access('w', () => size.x, v => { size.x = clampSize(v, size.x) })
    access('h', () => size.y, v => { size.y = clampSize(v, size.y) })

    const graphic = graphicFor(def.texture)
    let warned = false
    inst.draw = () => {
        try {
            if (graphic && (graphic.img ?? graphic)?.width) {
                const face = velocity.x < 0 ? -1 : 1
                if (face < 0) {
                    ctx.save()
                    ctx.translate(size.x, 0)
                    ctx.scale(-1, 1)
                    draw_image(graphic, 0, 0, size.x, size.y)
                    ctx.restore()
                } else {
                    draw_image(graphic, 0, 0, size.x, size.y)
                }
                return
            }
            // Sin textura cargable: rectángulo visible (nunca rompe el frame).
            ctx.fillStyle = '#c9a227'
            ctx.fillRect(0, 0, size.x, size.y)
        } catch (error) {
            if (!warned) {
                warned = true
                console.warn('[entities] draw falló:', error?.message ?? error)
            }
        }
    }
    return inst
}

export class EntityHost {
    constructor({ map = null, world = null, effects = null, getTypes = defaultTypes, maxEntities = MAX_ENTITIES } = {}) {
        this.map = map
        this.world = world
        this.effects = effects
        this.getTypes = typeof getTypes === 'function' ? getTypes : defaultTypes
        this.maxEntities = Number.isInteger(maxEntities) && maxEntities > 0 ? maxEntities : MAX_ENTITIES
        this.byUid = new Map()
        this.counter = 0
        this.warnedTypes = new Set()
    }

    typeOf(typeId) {
        return this.getTypes()?.[typeId] ?? null
    }

    attachWorld(world) {
        this.world = world ?? this.world
        if (!this.world || !Array.isArray(this.world.entities))
            return
        for (const inst of this.byUid.values()) {
            if (!this.world.entities.includes(inst))
                this.world.entities.push(inst)
        }
    }

    ctxFor(inst, extra = {}) {
        return {
            entity: inst,
            host: this,
            data: inst.data,
            map: this.map,
            ...extra,
            damage: (n, src) => this.damage(inst.uid, n, src),
            despawn: reason => this.despawn(inst.uid, reason),
        }
    }

    callHandler(def, name, inst, extra = {}) {
        const fn = def?.[name]
        if (typeof fn !== 'function')
            return
        try {
            fn(this.ctxFor(inst, extra), extra.dt ?? inst._dt ?? 0)
        } catch (error) {
            if (!this.warnedTypes.has(`${def.id}:${name}`)) {
                this.warnedTypes.add(`${def.id}:${name}`)
                console.warn(`[entities] ${def.id} ${name}:`, error?.message ?? error)
            }
        }
    }

    spawn(typeId, x, y, opts = {}) {
        const def = this.typeOf(typeId)
        if (!def) {
            console.warn(`[entities] tipo no registrado: ${String(typeId)}`)
            return null
        }
        if (this.byUid.size >= this.maxEntities)
            return null
        if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y)))
            return null
        let uid = Number.isInteger(opts.uid) && opts.uid > 0 && !this.byUid.has(opts.uid)
            ? opts.uid : ++this.counter
        if (uid > this.counter)
            this.counter = uid
        if (this.byUid.has(uid))
            uid = ++this.counter
        const inst = makeInstance(this, def, { ...opts, uid, x: Number(x), y: Number(y) })
        this.byUid.set(uid, inst)
        if (this.world && Array.isArray(this.world.entities) && !this.world.entities.includes(inst))
            this.world.entities.push(inst)
        this.callHandler(def, 'onSpawn', inst)
        return inst
    }

    get(uid) {
        const n = Number(uid)
        return Number.isInteger(n) ? this.byUid.get(n) ?? null : null
    }

    list() {
        return [...this.byUid.values()]
    }

    despawn(uid, reason = 'despawn') {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        if (!inst || this.byUid.get(inst.uid) !== inst)
            return false
        const def = this.typeOf(inst.typeId)
        if (def)
            this.callHandler(def, 'onDeath', inst, { reason: String(reason ?? 'despawn') })
        this.byUid.delete(inst.uid)
        if (this.world && Array.isArray(this.world.entities)) {
            const at = this.world.entities.indexOf(inst)
            if (at >= 0)
                this.world.entities.splice(at, 1)
        }
        try { this.effects?.clear?.(String(inst.uid)) } catch {}
        return true
    }

    damage(uid, amount, source = null) {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        const n = Number(amount)
        if (!inst || !Number.isFinite(n) || n <= 0)
            return 0
        const def = this.typeOf(inst.typeId)
        let mul = 1
        try {
            const m = this.effects?.damageTakenOf?.(String(inst.uid))
            if (Number.isFinite(m) && m > 0)
                mul = m
        } catch {}
        const ctx = this.ctxFor(inst, { amount: n * mul, source })
        let cancelled = false
        if (def && typeof def.onDamage === 'function') {
            try {
                def.onDamage(ctx)
                cancelled = ctx.cancelled === true
            } catch (error) {
                if (!this.warnedTypes.has(`${def.id}:onDamage`)) {
                    this.warnedTypes.add(`${def.id}:onDamage`)
                    console.warn(`[entities] ${def.id} onDamage:`, error?.message ?? error)
                }
            }
        }
        if (cancelled)
            return 0
        const applied = Math.min(n * mul, inst.health)
        inst.health -= applied
        if (inst.health <= 0)
            this.despawn(inst.uid, 'death')
        return applied
    }

    update(dt) {
        const step = finiteOr(Number(dt), 0)
        if (step <= 0)
            return
        const h = Math.min(step, 0.1)
        for (const inst of [...this.byUid.values()]) {
            if (this.byUid.get(inst.uid) !== inst)
                continue
            const def = this.typeOf(inst.typeId)
            if (!def) {
                // El tipo desapareció (mod desactivado): la instancia sale
                // sin onDeath, porque ya no hay código del mod que la atienda.
                this.byUid.delete(inst.uid)
                if (this.world && Array.isArray(this.world.entities)) {
                    const at = this.world.entities.indexOf(inst)
                    if (at >= 0)
                        this.world.entities.splice(at, 1)
                }
                try { this.effects?.clear?.(String(inst.uid)) } catch {}
                continue
            }
            inst.age += h
            inst._dt = h
            inst.hitWall = false
            let gravityMul = 1
            try {
                const m = this.effects?.gravityOf?.(String(inst.uid))
                if (Number.isFinite(m) && m > 0)
                    gravityMul = m
            } catch {}
            inst.velocity.y -= finiteOr(def.gravity, 22) * gravityMul * h
            this.callHandler(def, 'onUpdate', inst, { dt: h })
            if (this.byUid.get(inst.uid) !== inst)
                continue
            // Cap absoluto: def es la entry viva del registro y un mod puede
            // mutar def.speed tras registrarse; sin techo, el tope de 240
            // sub-steps dejaba pasos >0.25 y volvía el tunneling.
            const vxCap = Math.min(150, Math.max(4, finiteOr(def.speed, 2) * 3))
            inst.velocity.x = Math.max(-vxCap, Math.min(vxCap, finiteOr(inst.velocity.x, 0)))
            inst.velocity.y = Math.max(-30, Math.min(30, finiteOr(inst.velocity.y, 0)))
            const collide = def.collide !== false && this.map
            if (collide) {
                // Sub-steps por DISTANCIA recorrida (paso ≤0.25 teselas), no
                // solo por tiempo: con vx alto un cap fijo de pasos dejaba
                // saltos de >1 tesela que cruzaban muros (tunneling). El
                // criterio temporal de 1/120 se conserva como mínimo.
                const dist = Math.max(
                    Math.abs(inst.velocity.x), Math.abs(inst.velocity.y)) * h
                const byDist = Math.ceil(dist / 0.25)
                const byTime = Math.ceil(h / (1 / 120))
                const steps = Math.min(240, Math.max(1, byDist, byTime))
                const sdt = h / steps
                for (let i = 0; i < steps; i++) {
                    // X con la Y aún no integrada (orden de Entity.update).
                    inst.position.x += inst.velocity.x * sdt
                    if (inst.velocity.x !== 0 &&
                        bodyBlocked(this.map, inst.position.x, inst.position.y, inst.size.x, inst.size.y)) {
                        const w = inst.size.x
                        inst.position.x = inst.velocity.x > 0
                            ? Math.floor(inst.position.x + w - EPS) - w
                            : Math.floor(inst.position.x + EPS) + 1
                        inst.velocity.x = 0
                        inst.hitWall = true
                    }
                    inst.position.y += inst.velocity.y * sdt
                    if (bodyBlocked(this.map, inst.position.x, inst.position.y, inst.size.x, inst.size.y)) {
                        if (inst.velocity.y <= 0) {
                            inst.position.y = Math.floor(inst.position.y + EPS) + 1
                            inst.on_ground = true
                        } else {
                            inst.position.y = Math.floor(inst.position.y + inst.size.y - EPS) - inst.size.y
                            inst.on_ground = false
                        }
                        inst.velocity.y = 0
                    } else {
                        inst.on_ground = false
                    }
                }
            } else {
                inst.position.x += inst.velocity.x * h
                inst.position.y += inst.velocity.y * h
                inst.on_ground = false
            }
            if (inst.health <= 0)
                this.despawn(inst.uid, 'death')
        }
    }

    serialize() {
        const out = []
        for (const inst of this.byUid.values()) {
            const def = this.typeOf(inst.typeId)
            if (!def || def.persistent === false)
                continue
            out.push({
                uid: inst.uid, typeId: inst.typeId,
                x: inst.position.x, y: inst.position.y,
                vx: inst.velocity.x, vy: inst.velocity.y,
                w: inst.size.x, h: inst.size.y,
                health: inst.health,
                data: jsonClone(inst.data, {}),
            })
        }
        return out
    }

    restore(records) {
        let restored = 0
        let skipped = 0
        for (const rec of Array.isArray(records) ? records : []) {
            if (!rec || typeof rec !== 'object' || !this.typeOf(rec.typeId) ||
                !Number.isFinite(Number(rec.x)) || !Number.isFinite(Number(rec.y))) {
                skipped++
                if (rec?.typeId)
                    console.warn(`[entities] instancia ignorada al cargar: tipo no registrado «${String(rec.typeId)}»`)
                continue
            }
            const inst = this.spawn(rec.typeId, Number(rec.x), Number(rec.y), {
                uid: Number.isInteger(rec.uid) ? rec.uid : undefined,
                vx: finiteOr(rec.vx, 0), vy: finiteOr(rec.vy, 0),
                w: clampSize(rec.w, this.typeOf(rec.typeId).width),
                h: clampSize(rec.h, this.typeOf(rec.typeId).height),
                health: finiteOr(rec.health, undefined),
                data: jsonClone(rec.data, {}),
            })
            if (inst)
                restored++
            else
                skipped++
        }
        return { restored, skipped }
    }
}

export function createEntityHost(options) {
    return new EntityHost(options)
}

export default EntityHost
