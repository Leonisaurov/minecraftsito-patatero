"use strict"
import { BLOCKS } from "../graphics/game_assets.js";
import { Cord } from "../ui/measures/cord.js";

const MAX_SUBSTEP = 1 / 120
const MAX_STEPS = 6

function rectsCollide(p1x, p1y, p2x, p2y, s1x, s1y, s2x, s2y) {
  return (
    p1x < p2x + s2x &&
    p1x + s1x > p2x &&
    p1y < p2y + s2y &&
    p1y + s1y > p2y
  );
}

// Teselas solidas que solapan el AABB real [x, x+sx] x [y, y+sy]. Se acota con
// una tesela de margen porque una resolucion previa puede mover la entidad.
function overlapping_solid_tiles(map, x, y, sx, sy, out) {
  out.length = 0
  const x0 = Math.floor(x - 1)
  const x1 = Math.floor(x + sx + 1)
  const y0 = Math.floor(y - 1)
  const y1 = Math.floor(y + sy + 1)
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!rectsCollide(x, y, tx, ty, sx, sy, 1, 1))
        continue
      if (map.get(new Cord(tx, ty)) == BLOCKS.air)
        continue
      out.push(tx, ty)
    }
  }
}

// Resuelve un eje a la vez usando el AABB real; nunca elige el eje por
// penetracion minima (eso permitia resolver un muro lateral hacia arriba).
function resolve_axis(entity, map, axis, stats) {
  const sx = entity.size.x
  const sy = entity.size.y
  const tiles = []
  for (let iter = 0; iter < 4; iter++) {
    overlapping_solid_tiles(map, entity.position.x, entity.position.y, sx, sy, tiles)
    if (tiles.length == 0)
      break
    const tx = tiles[0]
    const ty = tiles[1]
    let hit_ceiling = false
    if (axis == 'x') {
      const push_left = entity.position.x + sx - tx
      const push_right = tx + 1 - entity.position.x
      if (entity.velocity.x > 0 || (entity.velocity.x == 0 && push_left <= push_right))
        entity.position.x = tx - sx
      else
        entity.position.x = tx + 1
      stats.wall++
      entity.velocity.x = 0
    } else {
      const vy_before = entity.velocity.y
      const push_down = entity.position.y + sy - ty
      const push_up = ty + 1 - entity.position.y
      if (entity.velocity.y < 0 || (entity.velocity.y == 0 && push_up <= push_down)) {
        entity.position.y = ty + 1
        entity.can_jump = true
        stats.floor++
      } else {
        entity.position.y = ty - sy
        stats.ceiling++
        stats.last_ceiling_vy_before = vy_before
        hit_ceiling = true
      }
      entity.velocity.y = 0
      if (hit_ceiling)
        stats.last_ceiling_vy_after = entity.velocity.y
    }
  }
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
    #gravity = new Cord(0, -30);
    constructor(map, player) {
        this.map = map
        this.player = player
        this.entities = [player]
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

    /**
     * Devuelve al jugador a un corredor despejado y hace snap de la cámara.
     * Se usa al construir el mundo y al cambiar de generador/semilla en caliente
     * (si no, el jugador podría quedarse dentro de la roca recién generada).
     */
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
        for (let guard = 0; guard < 256 && map.get(player.position) != BLOCKS.air; guard++)
            player.position.y++
        if (player.velocity) {
            player.velocity.x = 0
            player.velocity.y = 0
        }
        if (player.acceleration) {
            player.acceleration.x = 0
            player.acceleration.y = 0
        }
        // Sin lerp desde la posición anterior: la cámara arranca en el spawn.
        const camera = this.camera
        if (camera?.position) {
            camera.position.x = player.position.x
            camera.position.y = player.position.y
        }
        return player.position
    }

    on_ground(entity) {
        const position = entity.position.toSub(0, 1)
        position.y = Math.ceil(position.y)
        const ground = this.map.get(position)
        return ground != BLOCKS.air
    }

    check_collide(entity) {
        resolve_axis(entity, this.map, 'x', this.stats)
        resolve_axis(entity, this.map, 'y', this.stats)
    }

    update(dt) {
        // Sub-steps para que ningun frame atraviese una tesela. La fuerza externa
        // (entrada del jugador) se mantiene durante todo el frame original.
        const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / MAX_SUBSTEP)))
        const step = dt / steps
        for (const entity of this.entities) {
            const external = entity.acceleration.copy()
            for (let i = 0; i < steps; i++) {
                entity.acceleration.x = external.x
                entity.acceleration.y = external.y
                entity.applyForce(this.#gravity)
                // Integracion separada por ejes: X se resuelve con la Y anterior.
                // Si no, el mini-hundimiento sobre el suelo se resuelve como un
                // muro lateral y el jugador se desplaza en diagonal.
                const prev_y = entity.position.y
                entity.update(step)
                const next_y = entity.position.y
                entity.position.y = prev_y
                resolve_axis(entity, this.map, 'x', this.stats)
                entity.position.y = next_y
                resolve_axis(entity, this.map, 'y', this.stats)
            }
        }
    }
}
