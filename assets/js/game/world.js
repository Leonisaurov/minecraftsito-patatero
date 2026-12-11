"use strict"
import { isSolidAt } from "./blocks.js";
import { Cord } from "../ui/measures/cord.js";

const MAX_SUBSTEP = 1 / 120
const MAX_STEPS = 6
const MAX_DT = 0.05
const EPS = 1e-4

/**
 * ¿Toca el cuerpo [x, x+sx] × [y, y+sy] algún bloque sólido? Convención de
 * Entity: `position` es la esquina inferior-izquierda.
 */
function body_blocked(map, x, y, sx = 1, sy = 1) {
  for (let ty = Math.floor(y + EPS); ty <= Math.floor(y + sy - EPS); ty++) {
    for (let tx = Math.floor(x + EPS); tx <= Math.floor(x + sx - EPS); tx++) {
      if (isSolidAt(map, tx, ty))
        return true
    }
  }
  return false
}

/** Busca un x con el suelo plano (±5 teselas) usando heightAt del mapa. */
function flatSpawn(map, originX) {
  if (typeof map.heightAt !== 'function')
    return null
  const height = x => {
    try {
      const h = map.heightAt(x)
      return Number.isFinite(h) ? Math.round(h) : null
    } catch {
      return null
    }
  }
  const base = Number.isFinite(originX) ? Math.round(originX) : 0
  for (let radius = 0; radius <= 64; radius++) {
    for (const dx of radius === 0 ? [0] : [radius, -radius]) {
      const x = base + dx
      const h = height(x)
      if (h == null)
        continue
      let flat = true
      for (let k = -5; k <= 5 && flat; k++)
        flat = height(x + k) === h
      if (!flat)
        continue
      return new Cord(x, h + 1)
    }
  }
  return null
}

export class World {
    constructor(map, player) {
        this.map = map
        this.player = player
        this.entities = [player]
        this.gravity = new Cord(0, -22)
        // Contadores numericos para el arnes; sin referencias mutables al juego.
        this.stats = {
            wall: 0,
            floor: 0,
            ceiling: 0,
            last_ceiling_vy_before: null,
            last_ceiling_vy_after: null,
        }
        this.respawn()
    }

    /** Devuelve al jugador a un corredor despejado y hace snap de la cámara. */
    respawn() {
        const player = this.player ?? this.entities?.[0]
        if (!player?.position)
            return null
        const map = this.map
        let placed = false
        try {
            const point = typeof map?.spawnPoint === 'function' ? map.spawnPoint() : null
            if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
                player.position.x = point.x
                player.position.y = point.y
                placed = true
            }
        } catch {}
        if (!placed) {
            const flat = flatSpawn(map, player.position.x)
            if (flat) {
                player.position.x = flat.x
                player.position.y = flat.y
            }
        }
        // El jugador nace sobre aire con suelo debajo; nunca dentro de un bloque.
        const sx = player.size?.x ?? 1
        const sy = player.size?.y ?? 1
        for (let guard = 0; guard < 256 &&
             body_blocked(map, player.position.x, player.position.y, sx, sy);
             guard++)
            player.position.y++
        if (player.velocity) {
            player.velocity.x = 0
            player.velocity.y = 0
        }
        if (player.acceleration) {
            player.acceleration.x = 0
            player.acceleration.y = 0
        }
        player.on_ground = false
        player.can_jump = false
        player.resetStepState?.()
        // Sin lerp desde la posición anterior: la cámara arranca en el spawn.
        const camera = this.camera
        if (camera?.position) {
            camera.position.x = player.position.x
            camera.position.y = player.position.y
        }
        return player.position
    }

    on_ground(entity) {
        return !!entity?.on_ground
    }

    /** Fachada: el snap ocurre dentro de `update`, no aquí. */
    check_collide(_entity) {}

    update(dt) {
        dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), MAX_DT) : 0
        if (dt <= 0)
            return
        const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / MAX_SUBSTEP)))
        const step = dt / steps
        // Gravedad × efecto (game/effects.js): una lectura por frame; sin
        // efectos gravityOf devuelve 1 y se aplica la gravedad histórica.
        let effects = null
        try { effects = globalThis.__game?.shell?.effects ?? null } catch {}
        const gravityMulFor = entity => {
            if (!effects || typeof effects.gravityOf !== 'function')
                return 1
            const target = entity === this.player ? 'player'
                : (entity?.uid != null ? String(entity.uid) : null)
            if (target == null)
                return 1
            try {
                const m = effects.gravityOf(target)
                return Number.isFinite(m) && m > 0 ? m : 1
            } catch { return 1 }
        }
        for (const entity of this.entities) {
            if (!entity || typeof entity.update !== 'function')
                continue
            // La entrada del frame se mantiene constante en todos los sub-steps.
            const external = entity.acceleration.copy()
            const mul = gravityMulFor(entity)
            const gravity = mul === 1 ? this.gravity
                : { x: this.gravity.x * mul, y: this.gravity.y * mul }
            for (let i = 0; i < steps; i++) {
                entity.acceleration.x = external.x
                entity.acceleration.y = external.y
                entity.applyForce(gravity)
                entity.update(step, this)
            }
        }
    }
}
