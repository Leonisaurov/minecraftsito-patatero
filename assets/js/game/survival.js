"use strict"

/**
 * Modo supervivencia: salud, hambre, daño por caída, muerte/respawn y HUD.
 * El estado es propiedad del mundo (clave propia por worldId) y se versiona
 * con shell/storage.js. En creativo todo el daño y el drenaje quedan inertes.
 */
import { canvas } from '../canvas.js'
import { idOf } from './blocks.js'
import { readVersioned, writeVersioned, registerSchema } from '../shell/storage.js'

const notifyHooks = (name, payload = {}) => {
    try { globalThis.__mods?.api?.notify?.(name, payload) } catch {}
}
import { SurvivalHud } from '../ui/SurvivalHud.js'
import { Cord } from '../ui/measures/cord.js'

const WATER_IDS = new Set(['agua', 'water'])

const MAX_HEALTH = 20
const MAX_HUNGER = 20
const INVULN_MS = 500
const FALL_SAFE_TILES = 3
const HUNGER_DRAIN = 0.02       // por segundo
const STARVE_INTERVAL = 4       // segundos entre daños con hambre a 0
const DROWN_INTERVAL = 1        // segundo por daño sumergido
const DROWN_SECONDS = 15        // oxígeno

const FOODS = new Map([
    ['empanadillas', 8],
    // El trigo NO se come: hay que cocinarlo en el horno (sólo fase 4).
])

const now = () => globalThis.performance?.now?.() ?? Date.now()

export class Survival {
    /** Snapshot reutilizado para el HUD (sin asignación por frame). */
    #hudValues = null

    constructor({ worldId, world, player, camera } = {}) {
        this.worldId = worldId ?? null
        this.world = world ?? null
        this.player = player ?? null
        this.camera = camera ?? null
        this.key = this.worldId
            ? `mcp.world.survival.${this.worldId}`
            : 'mcp.survival.v1'

        registerSchema(this.key, {
            version: 1,
            migrations: {
                0: data => ({
                    mode: data?.mode === 'creative' ? 'creative' : 'survival',
                    health: Number.isFinite(data?.health) ? data.health : MAX_HEALTH,
                    hunger: Number.isFinite(data?.hunger) ? data.hunger : MAX_HUNGER,
                }),
            },
            validate: value => value && typeof value === 'object' ? null
                : new Error('estado de supervivencia inválido'),
        })

        const loaded = readVersioned(this.key)
        const data = loaded.value && typeof loaded.value === 'object' ? loaded.value : {}
        this.mode = data.mode === 'creative' ? 'creative' : 'survival'
        this.health = clamp(data.health, MAX_HEALTH)
        this.hunger = clamp(data.hunger, MAX_HUNGER)
        this.saturation = 0
        this.oxygen = DROWN_SECONDS
        this.lastDamageAt = -Infinity
        this.lastStarveAt = -Infinity
        this.lastDrownAt = -Infinity
        this.fallPeakY = null
        this.wasOnGround = true
        this.lastSaveAt = 0
        this.disposed = false
        this.hud = null
        this.foods = new Map(FOODS)
        // El drenaje de hambre/oxígeno debe sobrevivir a un cierre sin esperar
        // al debounce: flush directo al ocultar o cerrar la pestaña.
        this.onHide = () => { if (document.hidden) this.save() }
        this.onPageHide = () => this.save()
        try {
            document.addEventListener('visibilitychange', this.onHide)
            globalThis.addEventListener('pagehide', this.onPageHide)
        } catch {}
    }

    get isCreative() { return this.mode === 'creative' }

    registerFood(id, hunger) {
        if (typeof id === 'string' && id && Number.isFinite(hunger) && hunger > 0)
            this.foods.set(id, hunger)
    }

    snapshot() {
        return {
            mode: this.mode,
            health: this.health,
            hunger: this.hunger,
            hearts: this.health / 2,
            food: this.hunger / 2,
            oxygen: this.oxygen,
        }
    }

    /** Igual que snapshot(), pero rellenando SIEMPRE el mismo objeto: el HUD
     *  se refresca cada frame y así no se asigna un objeto nuevo por frame. */
    #fillHudValues(out) {
        out.mode = this.mode
        out.health = this.health
        out.hunger = this.hunger
        out.hearts = this.health / 2
        out.food = this.hunger / 2
        out.oxygen = this.oxygen
        return out
    }

    applyMode(mode) {
        const next = mode === 'survival' ? 'survival'
            : mode === 'creative' ? 'creative'
                : (this.mode === 'survival' ? 'creative' : 'survival')
        if (next === this.mode)
            return this.mode
        this.mode = next
        if (next === 'survival') {
            this.wasOnGround = true
            this.fallPeakY = null
        }
        this.save()
        notifyHooks('survival:mode', { mode: next })
        this.refreshHud()
        return this.mode
    }

    damage(amount, cause = 'generic') {
        if (this.isCreative || this.disposed)
            return 0
        if (globalThis.__commands?.isOpen || globalThis.__game?.isUiBlocking?.())
            return 0
        const value = Math.floor(Number(amount) || 0)
        if (value <= 0)
            return 0
        const stamp = now()
        if (stamp - this.lastDamageAt < INVULN_MS)
            return 0
        this.lastDamageAt = stamp
        const applied = Math.min(value, this.health)
        this.health -= applied
        notifyHooks('survival:damage', { amount: applied, cause, health: this.health })
        if (this.health <= 0)
            this.die(cause)
        this.save()
        this.refreshHud()
        return applied
    }

    die(cause) {
        this.world?.respawn?.()
        this.health = MAX_HEALTH
        this.hunger = MAX_HUNGER
        this.oxygen = DROWN_SECONDS
        this.fallPeakY = null
        this.wasOnGround = true
        // El inventario se conserva: no hay sistema de drops/recuperación.
        notifyHooks('survival:death', { cause, worldId: this.worldId })
        this.save()
    }

    tryEat(player = this.player) {
        if (this.isCreative || this.hunger >= MAX_HUNGER)
            return false
        const hand = player?.hand
        const id = idOf(hand?.type)
        const value = id ? this.foods.get(id) : null
        if (!value || hand.amount <= 0)
            return false
        if (!player.inventory?.consume?.(hand, 1))
            return false
        this.hunger = Math.min(MAX_HUNGER, this.hunger + value)
        this.save()
        this.refreshHud()
        return true
    }

    /** Sumergido: hoy siempre false (no hay bloque de agua en el repo). */
    isSubmerged() {
        const p = this.player
        if (!p || !this.world?.map)
            return false
        const y0 = Math.floor(p.position.y)
        const y1 = Math.floor(p.position.y + p.size.y - 0.001)
        const x = Math.floor(p.position.x + p.size.x / 2)
        for (let y = y0; y <= y1; y++) {
            const block = this.world.map.get(new Cord(x, y))
            if (WATER_IDS.has(idOf(block)))
                return true
        }
        return false
    }

    update(dt) {
        if (this.isCreative || this.disposed || !this.player)
            return

        const p = this.player
        // Daño por caída: medir desde el pico del salto, no desde velocity.y
        // (World/Entity lo ponen a 0 al aterrizar).
        if (p.on_ground === false) {
            if (this.wasOnGround)
                this.fallPeakY = p.position.y
            else if (this.fallPeakY == null || p.position.y > this.fallPeakY)
                this.fallPeakY = p.position.y
        } else if (p.on_ground === true && !this.wasOnGround && this.fallPeakY != null) {
            const drop = this.fallPeakY - p.position.y
            if (drop > FALL_SAFE_TILES)
                this.damage(Math.floor(drop - FALL_SAFE_TILES), 'fall')
            this.fallPeakY = null
        }
        this.wasOnGround = p.on_ground === true

        this.hunger = Math.max(0, this.hunger - HUNGER_DRAIN * Math.max(0, dt))
        const stamp = now()
        if (this.hunger <= 0 && stamp - this.lastStarveAt >= STARVE_INTERVAL * 1000) {
            this.lastStarveAt = stamp
            this.damage(1, 'starve')
        }

        // Ahogo preparado para cuando exista un bloque agua/water.
        if (this.isSubmerged()) {
            this.oxygen = Math.max(0, this.oxygen - Math.max(0, dt))
            if (this.oxygen <= 0 && stamp - this.lastDrownAt >= DROWN_INTERVAL * 1000) {
                this.lastDrownAt = stamp
                this.damage(1, 'drown')
            }
        } else {
            this.oxygen = DROWN_SECONDS
        }
        // El hambre baja lentamente pero se guarda: sin esto, recargar antes
        // del flush del shell restauraba valores viejos.
        this.scheduleSave()
        this.refreshHud()
    }

    /** Un /tp no es una caída: descartar el pico registrado antes del salto. */
    onTeleport() {
        this.fallPeakY = null
        this.wasOnGround = true
    }

    reset() {
        this.health = MAX_HEALTH
        this.hunger = MAX_HUNGER
        this.oxygen = DROWN_SECONDS
        this.fallPeakY = null
        this.wasOnGround = true
        this.lastDamageAt = -Infinity
        this.lastStarveAt = -Infinity
        this.save()
        this.refreshHud()
    }

    installHud(camera = this.camera) {
        if (!camera || this.hud)
            return this.hud
        this.hud = new SurvivalHud({ survival: this })
        const index = camera.ui.indexOf(camera.player?.inventory?.hotbar)
        if (index >= 0)
            camera.ui.splice(index, 0, this.hud)
        else
            camera.ui.push(this.hud)
        camera.resize?.(canvas)
        this.refreshHud()
        return this.hud
    }

    refreshHud() {
        if (!this.hud)
            return
        this.#hudValues ??= { mode: 'survival', health: 20, hunger: 20,
            hearts: 10, food: 10, oxygen: DROWN_SECONDS }
        this.hud.setValues(this.#fillHudValues(this.#hudValues))
    }

    save() {
        if (this.disposed)
            return true
        const ok = writeVersioned(this.key, 1, {
            mode: this.mode,
            health: this.health,
            hunger: this.hunger,
            savedAt: Date.now(),
        })
        if (!ok)
            notifyHooks('survival:saveError', { worldId: this.worldId })
        return ok
    }

    /** Guarda con throttle de 1 s: el primer drenaje se persiste al instante. */
    scheduleSave() {
        const stamp = Date.now()
        if (stamp - (this.lastSaveAt ?? 0) < 1000)
            return
        this.lastSaveAt = stamp
        this.save()
    }

    dispose() {
        if (this.disposed)
            return
        // Guardar ANTES de marcar disposed: save() hace early-return cuando
        // disposed=true y perdería el drenaje de los últimos <1 s.
        this.save()
        this.disposed = true
        try {
            document.removeEventListener('visibilitychange', this.onHide)
            globalThis.removeEventListener('pagehide', this.onPageHide)
        } catch {}
        if (this.hud && this.camera) {
            const i = this.camera.ui.indexOf(this.hud)
            if (i >= 0)
                this.camera.ui.splice(i, 1)
            this.hud = null
        }
    }
}

function clamp(value, max) {
    return Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : max
}

export default Survival
