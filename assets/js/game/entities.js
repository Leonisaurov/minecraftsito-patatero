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
 * entity.data (JSON; ver serialize()). Etapa III: frames por distancia,
 * IA a 4 Hz vía ctx.ia, y muerte bloqueada a 1 HP si los drops no caben
 * en la bolsa (ver kill()).
 */
import { Cord } from '../ui/measures/cord.js'
import { BLOCKS, ITEMS, ENTITY_GRAPHICS } from '../graphics/game_assets.js'
import { ctx, draw_image } from '../canvas.js'
import { isSolidAt, idOf } from './blocks.js'
import { getRegistries } from '../mods/api.js'

const EPS = 1e-4
const MAX_ENTITIES = 400
const IA_INTERVAL = 0.25
const FACE_HYSTERESIS = 0.15
const WALK_STRIDE = 0.55

const defaultTypes = () => {
    try { return getRegistries()?.entities ?? {} } catch { return {} }
}
const defaultBehaviors = () => {
    try { return getRegistries()?.behaviors ?? {} } catch { return {} }
}
// Texturas aún no generadas (C): stub con el mismo nombre para que el
// inventario resuelva el id; al integrarse la textura real manda BLOCKS/ITEMS.
const stubGraphics = new Map()
export function materialForId(id) {
    const real = BLOCKS[id] ?? ITEMS[id]
    if (real)
        return real
    // Frames de entidades vanilla: 'gallina-1' → ENTITY_GRAPHICS.gallina[1]
    // (el mapa va por especie; el sufijo -N es el índice de frame).
    if (ENTITY_GRAPHICS && typeof id === 'string') {
        const m = /^(.*)-(\d+)$/.exec(id)
        const frames = ENTITY_GRAPHICS[m ? m[1] : id]
        const frame = Array.isArray(frames) ? frames[m ? Number(m[2]) : 0] : frames
        if (frame)
            return frame
    }
    let stub = stubGraphics.get(id)
    if (!stub) {
        stub = { name: id, img: null }
        stubGraphics.set(id, stub)
    }
    return stub
}
function worldTimeValue(host) {
    try {
        const v = host?.getTime?.() ?? globalThis.__game?.shell?.time?.value ??
            globalThis.__game?.shell?.time?.get?.() ?? globalThis.__game?.shell?.getWorldTime?.()
        return Number.isFinite(Number(v)) ? Number(v) : 6000
    } catch { return 6000 }
}
const isNightValue = v => Number.isFinite(v) && v >= 13000 && v < 24000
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

/** Las escaleras son sólidas para el jugador, pero un habitante que las
 *  usa debe poder atravesarlas: el bloque es el "raíl" que escala. */
const isLadderAt = (map, x, y) => {
    try {
        const b = typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })
        return idOf(b) === 'ladder'
    } catch { return false }
}

/** ¿El AABB [x,x+w]×[y,y+h] toca algún sólido? Mismo inset que Entity.
 *  `allowLadder` ignora las escaleras: sólo lo activa el host cuando el
 *  cuerpo está dentro/de un lado de una columna de escalera. */
function bodyBlocked(map, x, y, w, h, allowLadder = false) {
    for (let ty = Math.floor(y + EPS); ty <= Math.floor(y + h - EPS); ty++) {
        for (let tx = Math.floor(x + EPS); tx <= Math.floor(x + w - EPS); tx++) {
            // La escalera es sólida para el tránsito normal (el demo la usa
            // como suelo del pozo): sólo se atraviesa cuando el habitante
            // está trepando de verdad, con intención vertical activa.
            if (allowLadder && isLadderAt(map, tx, ty))
                continue
            if (isSolidAt(map, tx, ty))
                return true
        }
    }
    return false
}

const CLIMB_SPEED = 4
/** ¿Hay escalera en alguna columna que el cuerpo toca (o justo debajo)? */
function ladderNear(map, inst) {
    if (!map)
        return false
    const x0 = Math.floor(inst.position.x + EPS)
    const x1 = Math.floor(inst.position.x + inst.size.x - EPS)
    const y0 = Math.floor(inst.position.y + EPS) - 1
    const y1 = Math.floor(inst.position.y + inst.size.y - EPS)
    for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++)
            if (isLadderAt(map, x, y))
                return true
    return false
}

/** ¿Hay escalera en la columna que ocupa el cuerpo (o justo debajo)? */
function ladderUnder(map, inst) {
    if (!map)
        return false
    const cx = Math.floor(inst.position.x + inst.size.x / 2)
    const fy = Math.floor(inst.position.y + EPS)
    const hy = Math.floor(inst.position.y + inst.size.y - EPS)
    for (let y = fy - 1; y <= hy; y++)
        if (isLadderAt(map, cx, y))
            return true
    return false
}

function graphicFor(texture) {
    if (typeof texture !== 'string')
        return null
    // Misma resolución que materialForId (incl. ENTITY_GRAPHICS por especie
    // e índice); el stub sin imagen cuenta como ausente (rectángulo).
    const resolved = materialForId(texture)
    return (resolved?.img ?? resolved)?.width ? resolved : null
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
        hurtTimer: 0,
        behaviorState: {},
        _animDist: 0,
        _facing: 1,
        _iaAcc: ((Math.max(1, Math.floor(opts.uid) || 1) * 37) % 250) / 1000,
        _hostileReadyAt: 0,
        _dropsGiven: false,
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

    let warned = false
    const frameTexture = () => {
        // Etapa V §1: frames por instancia (profesión/variante). framesFor
        // puede devolver {idle,walk,hurt}, lista de texturas o una textura.
        let frames = def.frames
        if (typeof def.framesFor === 'function') {
            try {
                const custom = def.framesFor(inst)
                if (typeof custom === 'string' && custom)
                    frames = { idle: [custom], walk: [custom] }
                else if (Array.isArray(custom) && custom.length)
                    frames = { idle: [custom[0]], walk: custom }
                else if (custom && typeof custom === 'object')
                    frames = custom
            } catch {}
        }
        if (inst.hurtTimer > 0 && frames?.hurt?.length)
            return frames.hurt[0]
        if (!frames)
            return def.texture
        const moving = Math.abs(velocity.x) > 0.2 || inst._moving === true
        const list = moving && frames.walk?.length ? frames.walk : frames.idle
        if (!list?.length)
            return def.texture
        // Sin deslizamiento: el índice avanza con la distancia recorrida.
        const stride = WALK_STRIDE * Math.max(0.2, size.x || 1)
        return list[Math.floor(inst._animDist / stride) % list.length]
    }
    inst.draw = () => {
        try {
            const graphic = graphicFor(frameTexture())
            const hurt = inst.hurtTimer > 0
            if (graphic && (graphic.img ?? graphic)?.width) {
                if (inst._facing < 0) {
                    ctx.save()
                    ctx.translate(size.x, 0)
                    ctx.scale(-1, 1)
                    draw_image(graphic, 0, 0, size.x, size.y)
                    if (hurt) {
                        ctx.fillStyle = 'rgba(255,64,48,0.45)'
                        ctx.fillRect(0, 0, size.x, size.y)
                    }
                    ctx.restore()
                } else {
                    draw_image(graphic, 0, 0, size.x, size.y)
                    if (hurt) {
                        ctx.save()
                        ctx.fillStyle = 'rgba(255,64,48,0.45)'
                        ctx.fillRect(0, 0, size.x, size.y)
                        ctx.restore()
                    }
                }
                return
            }
            // Sin textura cargable (404 de C aún no integrado): rectángulo
            // visible (rojo si acaba de recibir daño). Nunca rompe el frame.
            ctx.fillStyle = hurt ? '#d64541' : '#c9a227'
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
    constructor({ map = null, world = null, effects = null, getTypes = defaultTypes, getBehaviors = defaultBehaviors, player = null, getPlayer = null, getTime = null, maxEntities = MAX_ENTITIES } = {}) {
        this.map = map
        this.world = world
        this.effects = effects
        this.player = player
        this.getPlayer = typeof getPlayer === 'function' ? getPlayer : null
        this.getTime = typeof getTime === 'function' ? getTime : null
        this.getBehaviors = typeof getBehaviors === 'function' ? getBehaviors : defaultBehaviors
        this.getTypes = typeof getTypes === 'function' ? getTypes : defaultTypes
        this.maxEntities = Number.isInteger(maxEntities) && maxEntities > 0 ? maxEntities : MAX_ENTITIES
        this.byUid = new Map()
        this.counter = 0
        this.warnedTypes = new Set()
        // Meta persistible del host (shell/entities la guarda junto a las
        // instancias): cooldown de cría por especie como readyAt (epoch s).
        // Sobrevive a la recarga para cualquier pareja de la especie, no
        // solo para los padres que criaron (condición 2b del crítico).
        this._speciesBredAt = {}
        this._metaDirty = false
        // Etapa V §1: inactivas serializables sin cuerpo en world.entities.
        this._suspended = new Map()
        this._orphans = new Map()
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

    playerOf() {
        try {
            return this.getPlayer?.() ?? this.player ?? this.world?.player ??
                globalThis.__game?.frame?.player ?? globalThis.__game?.shell?.player ?? null
        } catch { return this.player ?? null }
    }

    /**
     * Helpers de IA baratos (sin pathfinding ni escaneos lejanos): lecturas
     * de 1-3 teselas con isSolidAt. dir por defecto = facing suavizado de la
     * instancia y puede pasarse como segundo argumento (±1).
     * - groundAhead(tiles=1, dir?): ¿hay suelo bajo la tesela a `tiles`
     *   delante del borde frontal (fila bajo los pies)?
     * - wallAhead(dir?): ¿hay sólido a la altura del cuerpo justo delante?
     * - dropAhead(tiles=2, dir?): ¿hay un vacío (sin suelo ni escalón de
     * 1) en las próximas `tiles` columnas? true = borde/caída cercana.
     * - playerPos(): {x,y} del centro del jugador o null.
     * - isNight(): hora del mundo en [13000,24000).
     * - random: función () => [0,1).
     */
    iaFor(inst) {
        const host = this
        const dirOf = dir => dir === -1 || dir === 1 ? dir
            : (inst._facing < 0 ? -1 : 1)
        const feetRow = () => Math.floor(inst.position.y + EPS)
        const belowRow = () => feetRow() - 1
        const frontCol = dir => dir > 0
            ? Math.floor(inst.position.x + inst.size.x + EPS)
            : Math.floor(inst.position.x - EPS)
        const groundAtCol = col => !!host.map &&
            (isSolidAt(host.map, col, belowRow()) || isSolidAt(host.map, col, belowRow() - 1))
        return {
            groundAhead(tiles = 1, dir) {
                if (!host.map)
                    return false
                const d = dirOf(dir)
                const n = Math.max(0, Math.floor(Number(tiles) || 0))
                const base = frontCol(d)
                const col = d > 0 ? base + n : base - n
                return groundAtCol(col)
            },
            wallAhead(dir) {
                if (!host.map)
                    return false
                const col = frontCol(dirOf(dir))
                return isSolidAt(host.map, col, feetRow()) ||
                    isSolidAt(host.map, col, Math.floor(inst.position.y + inst.size.y - EPS))
            },
            dropAhead(tiles = 2, dir) {
                if (!host.map)
                    return false
                const d = dirOf(dir)
                const n = Math.max(1, Math.floor(Number(tiles) || 1))
                const base = frontCol(d)
                for (let i = 0; i <= n; i++) {
                    const col = d > 0 ? base + i : base - i
                    if (!groundAtCol(col))
                        return true
                }
                return false
            },
            playerPos() {
                let p = null
                try { p = host.playerOf() } catch {}
                if (!p?.position)
                    return null
                return {
                    x: p.position.x + (p.size?.x ?? 0) / 2,
                    y: p.position.y + (p.size?.y ?? 0) / 2,
                }
            },
            distToPlayer() {
                const pp = this.playerPos()
                if (!pp)
                    return Infinity
                const dx = pp.x - (inst.position.x + inst.size.x / 2)
                const dy = pp.y - (inst.position.y + inst.size.y / 2)
                return Math.hypot(dx, dy)
            },
            isNight: () => isNightValue(worldTimeValue(host)),
            time: () => worldTimeValue(host),
            random: () => Math.random(),
        }
    }

    behaviorFnOf(def) {
        if (!def)
            return null
        if (typeof def.behavior === 'function')
            return def.behavior
        if (typeof def.behavior === 'string') {
            try {
                const entry = this.getBehaviors()?.[def.behavior]
                return typeof entry === 'function' ? entry : entry?.fn ?? null
            } catch { return null }
        }
        return null
    }

    ctxFor(inst, extra = {}) {
        const def = this.typeOf(inst.typeId)
        inst.behaviorState ??= {}
        return {
            entity: inst,
            host: this,
            data: inst.data,
            state: inst.behaviorState,
            def,
            behaviorParams: def?.behaviorParams ?? {},
            params: def?.behaviorParams ?? {},
            map: this.map,
            player: this.playerOf(),
            ia: this.iaFor(inst),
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
        const explicitUid = Number.isInteger(opts.uid) && opts.uid > 0
        let uid = explicitUid && !this.byUid.has(opts.uid)
            ? opts.uid : ++this.counter
        if (uid > this.counter)
            this.counter = uid
        // Un uid explícito que viva en inactivas se toma (sin duplicados);
        // uno autogenerado nunca pisa una inactiva viva.
        const takesInactive = explicitUid && uid === opts.uid
        while (this.byUid.has(uid) || (!takesInactive && (this._suspended.has(uid) || this._orphans.has(uid))))
            uid = ++this.counter
        // Crítico A: un spawn con uid explícito sobre una inactiva SIN
        // data propia hereda la suya (antes la huérfana se destruía en
        // silencio perdiendo inventario/relaciones).
        const inactiveRec = takesInactive
            ? (this._suspended.get(uid) ?? this._orphans.get(uid) ?? null) : null
        const mergedOpts = { ...opts, uid, x: Number(x), y: Number(y) }
        if (inactiveRec && opts.data == null)
            mergedOpts.data = jsonClone(inactiveRec.data, {})
        if (inactiveRec && opts.health == null && inactiveRec.health != null)
            mergedOpts.health = inactiveRec.health
        const inst = makeInstance(this, def, mergedOpts)
        this.byUid.set(uid, inst)
        if (this._suspended.delete(uid) || this._orphans.delete(uid))
            this._metaDirty = true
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

    // --- Etapa V §1: suspendidas / huérfanas (serializables, recuperables) ---

    recordOf(instOrUid) {
        const inst = instOrUid && typeof instOrUid === 'object' ? instOrUid : this.get(instOrUid)
        if (inst && this.byUid.get(inst.uid) === inst) {
            return {
                uid: inst.uid, typeId: inst.typeId,
                x: inst.position.x, y: inst.position.y,
                vx: inst.velocity.x, vy: inst.velocity.y,
                w: inst.size.x, h: inst.size.y,
                health: inst.health,
                data: jsonClone(inst.data, {}),
            }
        }
        const n = Number(instOrUid?.uid ?? instOrUid)
        const rec = (Number.isInteger(n) && (this._suspended.get(n) ?? this._orphans.get(n))) || null
        return rec ? jsonClone(rec, null) : null
    }

    _detach(inst) {
        this.byUid.delete(inst.uid)
        if (this.world && Array.isArray(this.world.entities)) {
            const at = this.world.entities.indexOf(inst)
            if (at >= 0)
                this.world.entities.splice(at, 1)
        }
        try { this.effects?.clear?.(String(inst.uid)) } catch {}
    }

    suspend(uid) {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        if (!inst || this.byUid.get(inst.uid) !== inst)
            return null
        const def = this.typeOf(inst.typeId)
        if (def?.persistent === false)
            return null
        const rec = this.recordOf(inst)
        this._orphans.delete(rec.uid)
        this._suspended.set(rec.uid, rec)
        this._detach(inst)
        this._metaDirty = true
        return jsonClone(rec, null)
    }

    orphanize(uid) {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        if (!inst || this.byUid.get(inst.uid) !== inst) {
            const n = Number(uid?.uid ?? uid)
            if (Number.isInteger(n) && this._suspended.has(n)) {
                const rec = this._suspended.get(n)
                this._suspended.delete(n)
                this._orphans.set(n, rec)
                this._metaDirty = true
                return jsonClone(rec, null)
            }
            return null
        }
        const def = this.typeOf(inst.typeId)
        const rec = this.recordOf(inst)
        this._detach(inst)
        this._metaDirty = true
        if (def?.persistent === false)
            return null
        this._suspended.delete(rec.uid)
        this._orphans.set(rec.uid, rec)
        return jsonClone(rec, null)
    }

    activate(uid) {
        const n = Number(uid?.uid ?? uid)
        if (!Number.isInteger(n))
            return null
        const active = this.byUid.get(n)
        if (active) {
            this._suspended.delete(n)
            this._orphans.delete(n)
            return active
        }
        const rec = this._suspended.get(n) ?? this._orphans.get(n)
        if (!rec)
            return null
        if (!this.typeOf(rec.typeId))
            return null
        if (this.byUid.size >= this.maxEntities)
            return null
        const inst = this.spawn(rec.typeId, rec.x, rec.y, {
            uid: rec.uid, vx: rec.vx, vy: rec.vy, w: rec.w, h: rec.h,
            health: rec.health, data: jsonClone(rec.data, {}),
        })
        return inst
    }

    rehydrateOrphans() {
        let restored = 0
        for (const rec of [...this._suspended.values()]) {
            if (!this.typeOf(rec.typeId)) {
                this._suspended.delete(rec.uid)
                this._orphans.set(rec.uid, rec)
            }
        }
        for (const rec of [...this._orphans.values()]) {
            if (this.byUid.has(rec.uid)) {
                this._orphans.delete(rec.uid)
                continue
            }
            if (!this.typeOf(rec.typeId))
                continue
            if (this.activate(rec.uid))
                restored++
        }
        if (restored)
            this._metaDirty = true
        return restored
    }

    inactiveLists() {
        return {
            suspended: [...this._suspended.values()].map(r => jsonClone(r, null)),
            orphans: [...this._orphans.values()].map(r => jsonClone(r, null)),
        }
    }

    restoreInactive(lists = {}) {
        const clean = rec => {
            if (!rec || typeof rec !== 'object' || !Number.isInteger(rec.uid) || rec.uid <= 0 ||
                typeof rec.typeId !== 'string' || !rec.typeId ||
                !Number.isFinite(Number(rec.x)) || !Number.isFinite(Number(rec.y)))
                return null
            return {
                uid: rec.uid, typeId: rec.typeId,
                x: Number(rec.x), y: Number(rec.y),
                vx: finiteOr(rec.vx, 0), vy: finiteOr(rec.vy, 0),
                w: clampSize(rec.w, 1), h: clampSize(rec.h, 1),
                health: finiteOr(rec.health, 10),
                data: jsonClone(rec.data && typeof rec.data === 'object' ? rec.data : {}, {}),
            }
        }
        let suspended = 0, orphans = 0, restored = 0, skipped = 0
        for (const raw of Array.isArray(lists?.suspended) ? lists.suspended : []) {
            const rec = clean(raw)
            if (!rec || this.byUid.has(rec.uid)) { skipped++; continue }
            this._orphans.delete(rec.uid)
            this._suspended.set(rec.uid, rec)
            suspended++
        }
        for (const raw of Array.isArray(lists?.orphans) ? lists.orphans : []) {
            const rec = clean(raw)
            if (!rec || this.byUid.has(rec.uid)) { skipped++; continue }
            if (this.typeOf(rec.typeId) && this.byUid.size < this.maxEntities) {
                this._suspended.delete(rec.uid)
                this._orphans.set(rec.uid, rec)
                if (this.activate(rec.uid))
                    restored++
                else
                    orphans++
            } else {
                this._suspended.delete(rec.uid)
                this._orphans.set(rec.uid, rec)
                orphans++
            }
        }
        if (suspended || orphans || restored)
            this._metaDirty = true
        return { suspended, orphans, restored, skipped }
    }

    despawn(uid, reason = 'despawn') {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        if (!inst || this.byUid.get(inst.uid) !== inst) {
            const n = Number(uid?.uid ?? uid)
            if (Number.isInteger(n) && (this._suspended.delete(n) || this._orphans.delete(n))) {
                this._metaDirty = true
                return true
            }
            return false
        }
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
        if (applied > 0)
            inst.hurtTimer = 0.35
        if (inst.health <= 0)
            this.kill(inst, source)
        return applied
    }

    /**
     * Drops de muerte (condición 4 del crítico, patrón cofre/minería):
     * la tirada de chance se hace UNA vez (cacheada en la instancia) y la
     * muerte solo ocurre si TODOS los drops caben enteros en la bolsa del
     * jugador. Si no caben, la entidad NO muere: queda con 1 HP (el daño
     * letal se aplicó hasta dejarla ahí), se emite `entity:drop-blocked`
     * (una vez) y el siguiente golpe letal, ya con sitio, mata y entrega
     * exactamente lo tirado. Sin jugador/inventario (hosts stub) se
     * considera que cabe, como antes.
     */
    rolledDrops(inst, def) {
        if (inst._rolledDrops)
            return inst._rolledDrops
        const out = []
        for (const drop of Array.isArray(def?.drops) ? def.drops : []) {
            const item = drop.item ?? drop.id
            if (typeof item !== 'string' || !item)
                continue
            const amount = Math.max(1, Math.floor(Number(drop.amount) || 1))
            const chance = Number.isFinite(Number(drop.chance)) ? Number(drop.chance) : 1
            if (Math.random() > chance)
                continue
            out.push({ item, amount })
        }
        inst._rolledDrops = out
        return out
    }

    dropsFit(inst, def) {
        const rolled = this.rolledDrops(inst, def)
        if (!rolled.length)
            return true
        let player = null
        try { player = this.playerOf() } catch {}
        const inv = player?.inventory
        if (!inv || typeof inv.add_item !== 'function' || typeof inv.canFit !== 'function')
            return true
        if (!Array.isArray(inv.data)) {
            // Inventario sin ranuras legibles (stubs): agregado por ítem.
            const sums = new Map()
            for (const drop of rolled)
                sums.set(drop.item, (sums.get(drop.item) ?? 0) + drop.amount)
            for (const [item, amount] of sums) {
                let fits = true
                try { fits = inv.canFit(materialForId(item), amount) } catch {}
                if (!fits)
                    return false
            }
            return true
        }
        // Simulación SECUENCIAL espejo de capacityFor/add_item (MAX_STACK=64
        // en game/inventory.js): cada drop consume primero el hueco libre de
        // stacks parciales de su ítem y luego huecos vacíos COMPARTIDOS,
        // acreditando el resto del último hueco como stack parcial. Así,
        // papa×40+papa×40 con 1 hueco no cabe (80>64) y papa×64+huevo×1
        // tampoco (dos ítems distintos no comparten el mismo hueco vacío).
        const MAX_STACK = 64
        const simStacks = new Map()
        let emptySlots = 0
        for (const row of inv.data) {
            for (const entry of row ?? []) {
                const eid = entry ? idOf(entry.type) : null
                if (!eid || eid === 'air') {
                    emptySlots++
                } else {
                    const rem = Math.max(0, MAX_STACK - (Number(entry.amount) || 0))
                    if (rem > 0)
                        simStacks.set(eid, (simStacks.get(eid) ?? 0) + rem)
                }
            }
        }
        for (const drop of rolled) {
            let need = drop.amount
            const inStacks = simStacks.get(drop.item) ?? 0
            const used = Math.min(inStacks, need)
            simStacks.set(drop.item, inStacks - used)
            need -= used
            if (need > 0) {
                const slotsNeeded = Math.ceil(need / MAX_STACK)
                if (slotsNeeded > emptySlots)
                    return false
                emptySlots -= slotsNeeded
                simStacks.set(drop.item, (simStacks.get(drop.item) ?? 0) + slotsNeeded * MAX_STACK - need)
            }
        }
        return true
    }
    /**
     * Interact sobre la instancia: def.interact(ctx) manda; si falta, se
     * prueba fn.interact del comportamiento registrado. Devuelve el valor
     * del handler (truthy = consumido) o false.
     */
    interact(uid, extra = {}) {
        const inst = uid && typeof uid === 'object' ? uid : this.get(uid)
        if (!inst)
            return false
        const def = this.typeOf(inst.typeId)
        if (!def)
            return false
        const bf = this.behaviorFnOf(def)
        const handler = typeof def.interact === 'function' ? def.interact
            : (typeof bf?.interact === 'function' ? bf.interact : null)
        if (!handler)
            return false
        try {
            return handler(this.ctxFor(inst, extra))
        } catch (error) {
            if (!this.warnedTypes.has(`${def.id}:interact`)) {
                this.warnedTypes.add(`${def.id}:interact`)
                console.warn(`[entities] ${def.id} interact:`, error?.message ?? error)
            }
            return false
        }
    }

    kill(inst, _source = null) {
        if (!inst || inst._dropsGiven)
            return false
        const def = this.typeOf(inst.typeId)
        if (!this.dropsFit(inst, def)) {
            // Bolsa llena: no se pierde el drop en silencio ni muere la
            // entidad; queda viva con 1 HP hasta que el jugador haga sitio.
            if (!(inst.health > 0))
                inst.health = 1
            if (!inst._dropBlockedWarned) {
                inst._dropBlockedWarned = true
                console.warn(`[entities] muerte de ${inst.typeId}#${inst.uid} bloqueada: sus drops no caben en la bolsa (queda a 1 HP)`)
                try {
                    globalThis.__mods?.api?.notify?.('entity:drop-blocked', {
                        uid: inst.uid, typeId: inst.typeId, reason: 'bag-full',
                    })
                } catch {}
            }
            return false
        }
        inst._dropsGiven = true
        const rolled = this.rolledDrops(inst, def)
        if (rolled.length) {
            let player = null
            try { player = this.playerOf() } catch {}
            const inv = player?.inventory
            if (inv && typeof inv.add_item === 'function') {
                for (const drop of rolled) {
                    try { inv.add_item(materialForId(drop.item), drop.amount) } catch {}
                }
            }
        }
        return this.despawn(inst.uid, 'death')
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
                // El tipo desapareció (mod desactivado): la instancia se
                // vuelve huérfana recuperable, SIN onDeath (Etapa V §1).
                this.orphanize(inst.uid)
                continue
            }
            inst.age += h
            inst._dt = h
            inst.hitWall = false
            const prevX = inst.position.x
            if (inst.hurtTimer > 0)
                inst.hurtTimer = Math.max(0, inst.hurtTimer - h)
            let gravityMul = 1
            try {
                const m = this.effects?.gravityOf?.(String(inst.uid))
                if (Number.isFinite(m) && m > 0)
                    gravityMul = m
            } catch {}
            // En escalera la gravedad se suspende: la IA fija vy=±CLIMB_SPEED
            // y el host lo mantiene hasta llegar al waypoint. Sin esto, un
            // impulso de 4 moría en ~0.18 s y la entidad volvía a caer.
            const onLadder = !!inst.climbing && ladderUnder(this.map, inst)
            const allowLadder = onLadder || (!!inst.climbing && ladderNear(this.map, inst))
            if (!onLadder)
                inst.velocity.y -= finiteOr(def.gravity, 22) * gravityMul * h
            // Comportamiento registrado: IA a 4 Hz escalonada por uid (la
            // física sigue cada frame; entre ticks manda el vx escrito).
            inst._iaAcc = (inst._iaAcc ?? 0) + h
            const behaviorFn = this.behaviorFnOf(def)
            if (behaviorFn && inst._iaAcc >= IA_INTERVAL) {
                const iaDt = Math.min(0.5, inst._iaAcc)
                inst._iaAcc = 0
                try {
                    const bctx = this.ctxFor(inst, { dt: iaDt })
                    behaviorFn(bctx, iaDt)
                } catch (error) {
                    if (!this.warnedTypes.has(`${def.id}:behavior`)) {
                        this.warnedTypes.add(`${def.id}:behavior`)
                        console.warn(`[entities] ${def.id} behavior:`, error?.message ?? error)
                    }
                }
                if (this.byUid.get(inst.uid) !== inst)
                    continue
            }
            // Sin comportamiento registrado nadie escribe vx: se anula antes
            // de integrar (condición 3 del crítico; con collide:false la
            // entidad deslizaba para siempre con el último vx). Un onUpdate
            // de mod puede seguir conduciendo justo debajo (se ejecuta tras
            // este corte), pero un behavior retirado no deja inercia zombie.
            if (!behaviorFn)
                inst.velocity.x = 0
            this.callHandler(def, 'onUpdate', inst, { dt: h })
            if (this.byUid.get(inst.uid) !== inst)
                continue
            if (onLadder) {
                inst.velocity.y = (inst._climbDir ?? 1) * CLIMB_SPEED
                inst.on_ground = false
            }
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
                        bodyBlocked(this.map, inst.position.x, inst.position.y, inst.size.x, inst.size.y, allowLadder)) {
                        const w = inst.size.x
                        inst.position.x = inst.velocity.x > 0
                            ? Math.floor(inst.position.x + w - EPS) - w
                            : Math.floor(inst.position.x + EPS) + 1
                        inst.velocity.x = 0
                        inst.hitWall = true
                    }
                    inst.position.y += inst.velocity.y * sdt
                    if (bodyBlocked(this.map, inst.position.x, inst.position.y, inst.size.x, inst.size.y, allowLadder)) {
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
                // En reposo exacto sobre el suelo el AABB no penetra y el
                // bucle anterior alternaba on_ground a cada sub-step: el
                // estado asentado es "sólido justo bajo los pies".
                inst.on_ground = !onLadder && bodyBlocked(this.map, inst.position.x, inst.position.y - 0.02, inst.size.x, inst.size.y)
            } else {
                inst.position.x += inst.velocity.x * h
                inst.position.y += inst.velocity.y * h
                inst.on_ground = false
            }
            const movedX = inst.position.x - prevX
            inst._animDist += Math.abs(movedX)
            inst._moving = Math.abs(inst.velocity.x) > 0.2
            if (inst.velocity.x > FACE_HYSTERESIS)
                inst._facing = 1
            else if (inst.velocity.x < -FACE_HYSTERESIS)
                inst._facing = -1
            // Daño por contacto de hostiles (def.hostile): cooldown propio
            // por instancia; survival.damage ya es inerte en creativo.
            const hostile = def.hostile
            if (hostile && inst.age >= (inst._hostileReadyAt ?? 0)) {
                let player = null
                try { player = this.playerOf() } catch {}
                const pp = player?.position
                if (pp && player) {
                    const cx = inst.position.x + inst.size.x / 2
                    const cy = inst.position.y + inst.size.y / 2
                    const px = pp.x + (player.size?.x ?? 0) / 2
                    const py = pp.y + (player.size?.y ?? 0) / 2
                    const contact = Math.abs(px - cx) <= (inst.size.x + (player.size?.x ?? 0)) / 2 + 0.35 &&
                        Math.abs(py - cy) <= (inst.size.y + (player.size?.y ?? 0)) / 2 + 0.35
                    if (contact) {
                        let survival = null
                        try { survival = globalThis.__game?.shell?.survival ?? null } catch {}
                        if (typeof survival?.damage === 'function') {
                            const dealt = survival.damage(Math.max(0, Number(hostile.damage) || 0), 'entity')
                            if (dealt > 0) {
                                inst._hostileReadyAt = inst.age +
                                    Math.max(0, Number(hostile.cooldownMs) || 1000) / 1000
                            }
                        }
                    }
                }
            }
            if (inst.health <= 0)
                this.kill(inst)
        }
    }

    /** readyAt (epoch s) del último parto de la especie; 0 si nunca. */
    speciesBredAt(typeId) {
        const v = Number(this._speciesBredAt?.[typeId])
        return Number.isFinite(v) && v > 0 ? v : 0
    }

    setSpeciesBredAt(typeId, readyAt) {
        const v = Number(readyAt)
        if (typeof typeId !== 'string' || !typeId || !Number.isFinite(v) || v <= 0)
            return false
        this._speciesBredAt[typeId] = v
        this._metaDirty = true
        return true
    }

    serializeMeta() {
        return { speciesBredAt: { ...this._speciesBredAt } }
    }

    /** Claves viejas sin meta ⇒ no-op (compatibilidad de formato). */
    restoreMeta(meta) {
        const src = meta?.speciesBredAt
        if (!src || typeof src !== 'object' || Array.isArray(src))
            return 0
        let restored = 0
        for (const [typeId, value] of Object.entries(src)) {
            const v = Number(value)
            if (Number.isFinite(v) && v > 0) {
                this._speciesBredAt[typeId] = Math.max(this.speciesBredAt(typeId), v)
                restored++
            }
        }
        return restored
    }

    consumeMetaDirty() {
        const dirty = this._metaDirty === true
        this._metaDirty = false
        return dirty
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
