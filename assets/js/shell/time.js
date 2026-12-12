"use strict"

/**
 * Ciclo día/noche (etapa III, frente C). El tiempo AVANZA solo y persiste
 * por mundo en `mcp.world.time.<id>` (schema v1 vía shell/storage.js).
 *
 * Dueño único del setter: NO hay un segundo reloj. Todo el avance y todo
 * `/time set` escriben en el mismo `setWorldTime` de shell/commands.js
 * (compartido vía game-shell → `__game.shell.time`); este módulo sólo
 * incrementa ese valor y lo vuelca a disco. El tinte del cielo lo sigue
 * leyendo game.js de `shell.time.value` (no se toca aquí).
 *
 * Contrato: 24000 ticks por `dayLength` segundos. `dayLength` se lee en
 * cada avance de la regla de supervivencia (`survival.getRule('dayLength')`,
 * la define B; lectura defensiva: si no existe, defecto 600, clamp
 * [120, 3600]). El mundo `debug` es efímero: avanza en sesión pero no
 * persiste nada.
 */
import { getWorldTime, setWorldTime, WORLD_TIME_MAX } from './commands.js'
import { registerSchema, readVersioned, writeVersioned } from './storage.js'

export const DAY_LENGTH_DEFAULT = 600
export const DAY_LENGTH_MIN = 120
export const DAY_LENGTH_MAX = 3600
export const TIME_SAVE_MS = 5000

const clampDayLength = value => {
    const n = Number(value)
    if (!Number.isFinite(n)) return DAY_LENGTH_DEFAULT
    return Math.min(DAY_LENGTH_MAX, Math.max(DAY_LENGTH_MIN, n))
}

// La fachada de supervivencia puede llegar tarde (game-shell la instala
// antes que el tiempo en el cableado del orquestador); se resuelve en cada
// lectura, igual que el resto del shell.
const survivalOf = options => {
    if (options?.survival) return options.survival
    try { return globalThis.__game?.shell?.survival ?? null } catch { return null }
}

export function resolveDayLength(options = {}) {
    if (Number.isFinite(Number(options.dayLength)) && options.dayLength != null)
        return clampDayLength(options.dayLength)
    const survival = survivalOf(options)
    try {
        const rule = typeof survival?.getRule === 'function'
            ? survival.getRule('dayLength') : undefined
        if (rule != null) return clampDayLength(rule)
    } catch {}
    return DAY_LENGTH_DEFAULT
}

export function installTime(options = {}) {
    const worldId = typeof options.worldId === 'string' && options.worldId
        ? options.worldId : null
    const ephemeral = !worldId || worldId === 'debug'
    const key = ephemeral ? null : `mcp.world.time.${worldId}`
    const tickMs = Number.isFinite(Number(options.tickMs)) && Number(options.tickMs) > 0
        ? Number(options.tickMs) : 250

    if (key) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => ({
                    time: Number.isFinite(Number(data?.time)) ? Number(data.time) : 0,
                }),
            },
            validate: value => value && typeof value === 'object' &&
                Number.isFinite(Number(value.time)) &&
                Number(value.time) >= 0 && Number(value.time) <= WORLD_TIME_MAX
                ? null : new Error('hora de mundo inválida'),
        })
        // Restaurar al cargar (versión futura/corrupta: no tocar, se conserva).
        const loaded = readVersioned(key)
        if (loaded.status === 'ok' || loaded.status === 'migrated') {
            const t = Number(loaded.value?.time)
            if (Number.isFinite(t)) setWorldTime(Math.round(t) % WORLD_TIME_MAX)
        }
    }

    let disposed = false
    let frac = 0          // resto fraccionario de ticks entre avances
    let lastSaveAt = 0
    let lastTickAt = Date.now()

    const save = () => {
        lastSaveAt = Date.now()
        if (!key) return false
        return writeVersioned(key, 1, { time: getWorldTime() })
    }

    // Avance manual/testeable: `seconds` de reloj de juego. Devuelve la hora.
    const advance = seconds => {
        const s = Number(seconds)
        if (!Number.isFinite(s) || s <= 0 || disposed) return getWorldTime()
        const dayLength = resolveDayLength(options)
        frac += s * (WORLD_TIME_MAX / dayLength)
        const whole = Math.floor(frac)
        frac -= whole
        if (whole > 0)
            setWorldTime((getWorldTime() + whole) % WORLD_TIME_MAX)
        if (Date.now() - lastSaveAt >= TIME_SAVE_MS) save()
        return getWorldTime()
    }

    const timer = setInterval(() => {
        const now = Date.now()
        const dt = Math.min(5, Math.max(0, (now - lastTickAt) / 1000))
        lastTickAt = now
        advance(dt)
    }, tickMs)
    // En Node (arneses) el intervalo no debe mantener vivo el proceso.
    try { timer.unref?.() } catch {}

    const onHide = () => { save() }
    try {
        globalThis.addEventListener?.('pagehide', onHide)
        globalThis.document?.addEventListener?.('visibilitychange', onHide)
    } catch {}

    const facade = {
        worldId,
        key,
        ephemeral,
        // Espejo del setter compartido: /time y el ciclo escriben lo mismo.
        get value() { return getWorldTime() },
        get time() { return getWorldTime() },
        getWorldTime,
        setWorldTime: value => {
            const applied = setWorldTime(value)
            if (applied != null) { frac = 0; save() }
            return applied
        },
        set: value => facade.setWorldTime(value),
        advance,
        dayLength: () => resolveDayLength(options),
        save,
        dispose() {
            if (disposed) return
            save()
            disposed = true
            clearInterval(timer)
            try {
                globalThis.removeEventListener?.('pagehide', onHide)
                globalThis.document?.removeEventListener?.('visibilitychange', onHide)
            } catch {}
        },
    }
    return facade
}

export default installTime
