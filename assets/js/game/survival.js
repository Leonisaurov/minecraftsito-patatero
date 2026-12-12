"use strict"

/**
 * Modo supervivencia: salud, hambre, daño por caída, muerte/respawn y HUD.
 * El estado es propiedad del mundo (clave propia por worldId) y se versiona
 * con shell/storage.js. En creativo todo el daño y el drenaje quedan inertes.
 */
import { canvas } from '../canvas.js'
import { BLOCKS, ITEMS } from '../graphics/game_assets.js'
import { idOf, FOODS as CORE_FOODS } from './blocks.js'
import { attachInventoryPersistence } from './inventory.js'
import { blockForId } from '../shell/edits.js'
import { readVersioned, writeVersioned, registerSchema } from '../shell/storage.js'
import { getRegistries } from '../mods/api.js'

const RULE_DEFS = [
    { name: 'keepInventory', type: 'boolean', value: true },
    { name: 'fallDamage', type: 'boolean', value: true },
    { name: 'hungerDrain', type: 'number', value: 1 },
    // Etapa III: duración del día en segundos [120,3600] (la consume shell/time
    // de C al integrar) y si spawnean hostiles (lo consume el spawn de A).
    { name: 'dayLength', type: 'number', value: 600, min: 120, max: 3600 },
    { name: 'hostiles', type: 'boolean', value: true },
]

function sanitizeRules(raw) {
    const rules = {}
    for (const def of RULE_DEFS) {
        const value = raw?.[def.name]
        if (def.type === 'boolean')
            rules[def.name] = typeof value === 'boolean' ? value : def.value
        else if (def.name === 'dayLength') {
            const n = Number(value)
            rules[def.name] = Number.isFinite(n)
                ? Math.min(def.max, Math.max(def.min, n)) : def.value
        }
        else
            rules[def.name] = Number.isFinite(Number(value)) && Number(value) >= 0
                ? Number(value) : def.value
    }
    return rules
}

function registeredGamemode(id) {
    try {
        const gamemodes = getRegistries()?.gamemodes ?? null
        if (!gamemodes)
            return null
        if (typeof gamemodes.get === 'function')
            return gamemodes.get(id) ?? null
        return gamemodes[id] ?? null
    } catch {
        return null
    }
}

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

// Alimentos core desde blocks.js (Etapa III-B): empanadilla +8, papa cruda
// +3, papa cocida +7, zanahoria +4, huevo +2, huevo cocido +5, leche +2
// (limpia efectos si existe la fachada). El trigo en grano NO se come:
// solo se cocina en el horno. registerFood() de un mod sobrescribe estos.
const FOODS = new Map(
    Object.entries(CORE_FOODS).map(([id, def]) => [id, def.hunger]))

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
                    mode: typeof data?.mode === 'string' && data.mode ? data.mode : 'survival',
                    health: Number.isFinite(data?.health) ? data.health : MAX_HEALTH,
                    hunger: Number.isFinite(data?.hunger) ? data.hunger : MAX_HUNGER,
                    rules: sanitizeRules(data?.rules),
                }),
            },
            validate: value => value && typeof value === 'object' ? null
                : new Error('estado de supervivencia inválido'),
        })

        const loaded = readVersioned(this.key)
        // Versión futura: tratar como vacío (writeVersioned protege al escribir).
        const data = loaded.status !== 'future' && loaded.value && typeof loaded.value === 'object'
            ? loaded.value : {}
        this.mode = typeof data.mode === 'string' && data.mode &&
            (data.mode === 'creative' || data.mode === 'survival' || registeredGamemode(data.mode))
            ? data.mode : 'survival'
        this.rules = sanitizeRules(data.rules)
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
        // Bolsa persistente por mundo (clave propia mcp.world.inventory.<id>,
        // ver game/inventory.js): se hidrata ahora, antes de installShell y
        // de que el jugador note nada; debug queda efímero sin tocar grants.
        this.inventoryHandle = attachInventoryPersistence({
            inventory: this.player?.inventory ?? null,
            player: this.player,
            worldId: this.worldId,
            resolveType: id => BLOCKS[id] ?? ITEMS[id] ?? blockForId(id),
            warn: message => console.warn(`[inventory] ${message}`),
        })
    }

    get isCreative() { return this.mode === 'creative' }

    /**
     * Flags del modo vigente. Un modo registrado por un mod sin flags usa
     * los defaults de supervivencia (documentado en COORDINATION §3).
     */
    modeDef() {
        const id = this.mode
        const reg = registeredGamemode(id)
        if (id === 'creative' && !reg)
            return { id, instantBreak: true, damage: false, hunger: false }
        if (id === 'survival' && !reg)
            return { id, instantBreak: false, damage: true, hunger: true }
        const flags = reg && typeof reg === 'object' ? reg : {}
        return {
            id,
            instantBreak: flags.instantBreak === true,
            damage: flags.damage !== false,
            hunger: flags.hunger !== false,
        }
    }

    /** IDs aceptados: creative/survival o cualquier gamemode registrado. */
    validMode(id) {
        return id === 'creative' || id === 'survival' || registeredGamemode(id) != null
    }

    setMode(id) {
        if (typeof id !== 'string' || !this.validMode(id))
            return false
        if (id === this.mode)
            return true
        this.mode = id
        if (!this.modeDef().damage || id === 'survival') {
            this.wasOnGround = true
            this.fallPeakY = null
        }
        this.save()
        notifyHooks('survival:mode', { mode: id })
        this.refreshHud()
        return true
    }

    listRules() {
        return RULE_DEFS.map(def => ({
            name: def.name, type: def.type, value: this.rules?.[def.name] ?? def.value,
        }))
    }

    getRule(name) {
        return RULE_DEFS.some(def => def.name === name) ? this.rules?.[name] : undefined
    }

    setRule(name, value) {
        const def = RULE_DEFS.find(d => d.name === name)
        if (!def || !this.rules)
            return false
        if (def.type === 'boolean') {
            if (typeof value !== 'boolean')
                return false
            this.rules[name] = value
        } else {
            const n = Number(value)
            if (!Number.isFinite(n) || n < 0)
                return false
            this.rules[name] = def.min != null || def.max != null
                ? Math.min(def.max ?? n, Math.max(def.min ?? 0, n)) : n
        }
        this.save()
        notifyHooks('survival:rule', { name, value: this.rules[name] })
        this.refreshHud()
        return true
    }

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

    /** Sin argumento alterna creative↔survival (compat con la tecla `g`). */
    applyMode(mode) {
        if (mode == null) {
            this.setMode(this.mode === 'creative' ? 'survival' : 'creative')
            return this.mode
        }
        if (this.validMode(mode))
            this.setMode(mode)
        return this.mode
    }

    damage(amount, cause = 'generic') {
        if (this.isCreative || !this.modeDef().damage || this.disposed)
            return 0
        if (cause === 'fall' && this.rules?.fallDamage === false)
            return 0
        if (globalThis.__commands?.isOpen || globalThis.__game?.isUiBlocking?.())
            return 0
        const value = Math.floor(Number(amount) || 0)
        if (value <= 0)
            return 0
        // Seam de efectos (cons2-A): multiplicador único de daño recibido en
        // este punto. Lectura defensiva (try/catch): sin fachada es no-op;
        // multiplicador no finito o <0 se ignora (=1); 0 = inmunidad (no
        // consume ni el sello de invulnerabilidad).
        let damageMult = 1
        try {
            const effects = globalThis.__game?.shell?.effects
            const mult = typeof effects?.damageTakenOf === "function"
                ? Number(effects.damageTakenOf('player')) : NaN
            if (Number.isFinite(mult) && mult >= 0)
                damageMult = mult
        } catch {}
        const scaled = Math.floor(value * damageMult)
        if (scaled <= 0)
            return 0
        const stamp = now()
        if (stamp - this.lastDamageAt < INVULN_MS)
            return 0
        this.lastDamageAt = stamp
        const applied = Math.min(scaled, this.health)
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
        // keepInventory=true (default) conserva la bolsa; false la vacía.
        if (this.rules?.keepInventory === false) {
            const inv = this.player?.inventory
            if (typeof inv?.clearAll === 'function')
                inv.clearAll()
            else if (inv) {
                for (const row of inv.data ?? [])
                    for (const entry of row) { entry.type = inv.data.flat().find(e => e)?.type; entry.amount = 0 }
            }
        }
        notifyHooks('survival:death', { cause, worldId: this.worldId })
        this.save()
        this.refreshHud()
    }

    tryEat(player = this.player) {
        if (this.isCreative || !this.modeDef().hunger || this.hunger >= MAX_HUNGER)
            return false
        const hand = player?.hand
        const id = idOf(hand?.type)
        // Precedencia: registro de la API de mods > facade registerFood >
        // tabla core (sembrada en this.foods).
        let apiFood = null
        try { apiFood = id ? getRegistries()?.foods?.[id]?.hunger ?? null : null } catch {}
        const value = apiFood ?? (id ? this.foods.get(id) : null)
        if (!value || hand.amount <= 0)
            return false
        if (!player.inventory?.consume?.(hand, 1))
            return false
        this.hunger = Math.min(MAX_HUNGER, this.hunger + value)
        // Leche (Etapa III-B): restaura +2 y limpia los efectos del jugador
        // vía la fachada defensiva si A la instaló (sin efectos es no-op).
        if (id === 'leche') {
            try {
                const effects = globalThis.__game?.shell?.effects
                if (typeof effects?.clear === 'function')
                    effects.clear('player')
                else if (typeof effects?.clearAll === 'function')
                    effects.clearAll('player')
            } catch {}
        }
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
        // Cambio de slot de hotbar sin bump(): la persistencia lo detecta aquí.
        try { this.inventoryHandle?.track?.() } catch {}
        const def = this.modeDef()
        if (this.disposed || !this.player || (!def.damage && !def.hunger))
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
            if (drop > FALL_SAFE_TILES && def.damage && this.rules?.fallDamage !== false)
                this.damage(Math.floor(drop - FALL_SAFE_TILES), 'fall')
            this.fallPeakY = null
        }
        this.wasOnGround = p.on_ground === true

        if (def.hunger) {
            const drain = HUNGER_DRAIN * (this.rules?.hungerDrain ?? 1) * Math.max(0, dt)
            this.hunger = Math.max(0, this.hunger - drain)
        }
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
            rules: { ...(this.rules ?? sanitizeRules(null)) },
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
        try { this.inventoryHandle?.dispose?.() } catch {}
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
