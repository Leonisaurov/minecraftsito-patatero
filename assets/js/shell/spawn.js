"use strict"

/**
 * Spawner natural (Etapa III, A).
 *
 * Firma para el cableado del orquestador en shell/game-shell.js (después de
 * installEntities e installEffects):
 *
 *   const spawner = installSpawner({ map, world, camera, worldId, entities })
 *   // entities: fachada de shell/entities.js ({host, spawn, despawn, list,
 *   // get}) o el EntityHost directamente. effects: reservado (sin uso aún).
 *   // Publica __game.shell.spawner {tick, dispose, stats}.
 *
 * Tick cada 2 s con presupuesto de 4 intentos. Solo tipos con
 * def.natural: bioma (map.biomeAt) si se declara, horas por
 * shell.time.value (0..24000; 'day' <13000, 'night' ≥13000, [from,to] con
 * envoltura si from>to), superficie sólida+bajo y aire en cuerpo, distancia
 * al jugador 9..24, tope por tipo maxNearby en radio 24 (elección ponderada
 * por natural.weight). Los hostiles exigen además la regla de supervivencia
 * `hostiles` ≠ false (lectura defensiva vía __game.shell.survival.getRule;
 * sin regla instalada vale true, como el defecto de COORDINATION).
 * Retira en cada tick a los naturales (data.natural, no persistentes) a
 * >48 teselas; data.tamed|named|persistent|baby jamás se retiran.
 */
import { getRegistries } from '../mods/api.js'
import { isSolidAt, idOf } from '../game/blocks.js'

const TICK_MS = 2000
const MAX_ATTEMPTS = 4
const MIN_DIST = 9
const MAX_DIST = 24
const RETIRE_DIST = 48
const NEARBY_RADIUS = 24

function timeValueNow() {
    try {
        const t = globalThis.__game?.shell?.time
        const v = t?.value ?? t?.get?.() ?? globalThis.__game?.shell?.getWorldTime?.()
        return Number.isFinite(Number(v)) ? Number(v) : 6000
    } catch { return 6000 }
}

function hourMatches(hours, value) {
    if (hours === undefined || hours === null)
        return true
    const v = Math.min(24000, Math.max(0, value))
    if (hours === 'day')
        return v < 13000
    if (hours === 'night')
        return v >= 13000
    if (Array.isArray(hours) && hours.length === 2) {
        const [from, to] = hours
        return from <= to ? (v >= from && v < to) : (v >= from || v < to)
    }
    return true
}

function hostilesAllowed() {
    try {
        const survival = globalThis.__game?.shell?.survival
        const rule = typeof survival?.getRule === 'function' ? survival.getRule('hostiles') : undefined
        return rule !== false
    } catch { return true }
}

export function installSpawner({ map, world, camera = null, worldId = null, entities = null, effects = null } = {}) {
    void effects
    void camera
    const shell = globalThis.__game?.shell
    if (shell?.spawner && typeof shell.spawner === 'object' && typeof shell.spawner.tick === 'function')
        return shell.spawner

    const facadeIn = entities ?? shell?.entities ?? null
    const host = facadeIn?.host ?? facadeIn ?? null
    const stats = { ticks: 0, attempts: 0, spawned: 0, retired: 0 }

    const playerOf = () => {
        try {
            return world?.player ?? globalThis.__game?.frame?.player ??
                globalThis.__game?.shell?.player ?? null
        } catch { return world?.player ?? null }
    }

    const tick = () => {
        stats.ticks++
        if (!host || !map)
            return { spawned: 0, retired: 0, attempts: 0 }
        const player = playerOf()
        const pp = player?.position
        if (!pp)
            return { spawned: 0, retired: 0, attempts: 0 }
        const pcx = pp.x + (player.size?.x ?? 0) / 2
        const pcy = pp.y + (player.size?.y ?? 0) / 2

        // Retirada de naturales lejanos (nunca tamed/named/persistent/baby).
        let retired = 0
        try {
            for (const inst of typeof host.list === 'function' ? host.list() : []) {
                const data = inst.data ?? {}
                if (!data.natural || data.tamed || data.named || data.persistent || data.baby)
                    continue
                const dx = inst.x + (inst.w ?? 1) / 2 - pcx
                const dy = inst.y + (inst.h ?? 1) / 2 - pcy
                if (Math.hypot(dx, dy) > RETIRE_DIST) {
                    if (host.despawn(inst.uid, 'spawn-retire'))
                        retired++
                }
            }
        } catch {}
        stats.retired += retired

        let registry = {}
        try { registry = getRegistries()?.entities ?? {} } catch {}
        const timeValue = timeValueNow()
        const allowHostiles = hostilesAllowed()
        const allTypes = Object.values(registry).filter(def => def?.natural)
        const eligible = () => allTypes.filter(def => {
            if (def.hostile && !allowHostiles)
                return false
            if (!hourMatches(def.natural.hours, timeValue))
                return false
            const maxNearby = def.natural.maxNearby
            if (maxNearby != null) {
                let count = 0
                for (const inst of host.list()) {
                    if (inst.typeId !== def.id)
                        continue
                    const dx = inst.x + (inst.w ?? 1) / 2 - pcx
                    const dy = inst.y + (inst.h ?? 1) / 2 - pcy
                    if (Math.hypot(dx, dy) <= NEARBY_RADIUS)
                        count++
                }
                if (count >= maxNearby)
                    return false
            }
            return true
        })

        let spawned = 0
        let attempts = 0
        while (attempts < MAX_ATTEMPTS) {
            const pool = eligible()
            if (!pool.length)
                break
            attempts++
            stats.attempts++
            const totalWeight = pool.reduce((s, d) => s + Math.max(0.01, Number(d.natural.weight) || 1), 0)
            let roll = Math.random() * totalWeight
            let def = pool[pool.length - 1]
            for (const cand of pool) {
                roll -= Math.max(0.01, Number(cand.natural.weight) || 1)
                if (roll <= 0) {
                    def = cand
                    break
                }
            }
            // Distancia HORIZONTAL 9..24 (contrato): lado al azar × módulo.
            // (Un ángulo radial dejaría el offset horizontal en ~0.)
            const dist = MIN_DIST + Math.random() * (MAX_DIST - MIN_DIST)
            const side = Math.random() < 0.5 ? -1 : 1
            const tx = Math.round(pcx + side * dist)
            // Superficie REAL de la columna (no solo heightAt: el mundo
            // debug allana el terreno por edits y heightAt no lo refleja):
            // primer sólido bajando desde sobre la altura teórica, con aire
            // encima y sin contar copas de hojas como suelo.
            let surfaceY = null
            const scanTop = (typeof map.heightAt === 'function'
                ? map.heightAt(tx) : Math.floor(pcy)) + 8
            for (let y = scanTop; y >= 0; y--) {
                if (!isSolidAt(map, tx, y))
                    continue
                if (isSolidAt(map, tx, y + 1) || isSolidAt(map, tx, y + 2))
                    continue
                try {
                    const below = typeof map.getXY === 'function' ? map.getXY(tx, y) : null
                    if (idOf(below) === 'hojas')
                        continue
                } catch {}
                surfaceY = y + 1
                break
            }
            if (surfaceY == null)
                continue
            const biomes = def.natural.biomes
            if (Array.isArray(biomes) && biomes.length && typeof map.biomeAt === 'function') {
                if (!biomes.includes(map.biomeAt(tx)))
                    continue
            }
            const feetRow = Math.floor(surfaceY + 1e-4)
            if (!isSolidAt(map, tx, feetRow - 1))
                continue
            if (isSolidAt(map, tx, feetRow) ||
                isSolidAt(map, tx, Math.floor(surfaceY + (def.height ?? 1) - 1e-4)))
                continue
            // Ni en agua ni bajo agua.
            try {
                const atFeet = typeof map.getXY === 'function' ? map.getXY(tx, feetRow) : null
                if (idOf(atFeet) === 'agua')
                    continue
            } catch {}
            const inst = host.spawn(def.id, tx, surfaceY, {
                data: { natural: true, bornAt: Date.now() },
            })
            if (inst)
                spawned++
        }
        stats.spawned += spawned
        return { spawned, retired, attempts, worldId }
    }

    const timer = setInterval(tick, TICK_MS)
    try { timer.unref?.() } catch {}

    const facade = {
        host,
        tick,
        stats: () => ({ ...stats }),
        dispose() {
            clearInterval(timer)
            if (globalThis.__game?.shell?.spawner === facade)
                delete globalThis.__game.shell.spawner
        },
    }
    if (shell && typeof shell === 'object')
        shell.spawner = facade
    return facade
}

export default installSpawner
