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

// Solape horizontal de un AABB con una tesela. Un bloque en diagonal solo
// ofrece 0.5 teselas de apoyo: NO basta para sostener al jugador.
function horizontal_overlap(x, sx, tx) {
  return Math.max(0, Math.min(x + sx, tx + 1) - Math.max(x, tx))
}

/**
 * Caras verticales que realmente se están penetrando. Se agrupa por fila de
 * teselas y se exige >50 % del ancho del AABB para contar como suelo/techo.
 * Así un bloque abajo-a-la-derecha no deja al personaje flotando.
 */
function contact_faces(map, x, y, sx, sy, prevY) {
  let floorTy = null, floorW = 0
  let ceilTy = null, ceilW = 0
  const prevBottom = prevY + sy
  const prevTop = prevY
  const need = 0.5 * sx + 1e-6
  for (let ty = Math.floor(y - 1); ty <= Math.floor(y + sy + 1); ty++) {
    let width = 0
    for (let tx = Math.floor(x - 1); tx <= Math.floor(x + sx + 1); tx++) {
      if (map.get(new Cord(tx, ty)) == BLOCKS.air)
        continue
      width += horizontal_overlap(x, sx, tx)
    }
    if (width <= need)
      continue
    const top = ty + 1
    if (prevBottom >= top - 0.06 && y < top && (floorTy === null || top > floorTy + 1)) {
      floorTy = ty
      floorW = width
    }
    if (prevTop <= ty + 0.06 && y + sy > ty && (ceilTy === null || ty < ceilTy)) {
      ceilTy = ty
      ceilW = width
    }
  }
  return { floorTy, floorW, ceilTy, ceilW }
}

/** Soporte real debajo del AABB (para on_ground y el salto). */
function has_floor_support(map, x, y, sx, sy) {
  let width = 0
  const yTile = Math.floor(y - 0.06)
  for (let tx = Math.floor(x - 1); tx <= Math.floor(x + sx + 1); tx++) {
    if (map.get(new Cord(tx, yTile)) == BLOCKS.air)
      continue
    width += horizontal_overlap(x, sx, tx)
  }
  return width > 0.5 * sx + 1e-6
}

// Resuelve X por colisión lateral y Y solo por caras superiores/inferiores
// reales; nunca elige el eje por penetración mínima.
function resolve_axis(entity, map, axis, stats, prevX, prevY) {
  const sx = entity.size.x
  const sy = entity.size.y
  if (axis == 'x') {
    for (let iter = 0; iter < 4; iter++) {
      let hit = null
      // Barrido desde la posición previa hasta la actual: si solo miramos la
      // previa, un frame puede colarse unas milésimas dentro del muro.
      const xLo = Math.min(prevX, entity.position.x)
      const xHi = Math.max(prevX + sx, entity.position.x + sx)
      for (let ty = Math.floor(prevY); ty <= Math.floor(prevY + sy); ty++) {
        // Un contacto de cabecera (techo) no es una pared: exigimos más de la
        // mitad de la altura del cuerpo para resolver en X.
        const vertical = Math.min(prevY + sy, ty + 1) - Math.max(prevY, ty)
        if (vertical <= 0.5 * sy)
          continue
        for (let tx = Math.floor(xLo - 1); tx <= Math.floor(xHi + 1); tx++) {
          if (map.get(new Cord(tx, ty)) == BLOCKS.air)
            continue
          if (horizontal_overlap(entity.position.x, sx, tx) <= 0 &&
              horizontal_overlap(prevX, sx, tx) <= 0)
            continue
          hit = tx
          break
        }
        if (hit !== null)
          break
      }
      if (hit === null)
        break
      const push_left = entity.position.x + sx - hit
      const push_right = hit + 1 - entity.position.x
      if (entity.velocity.x > 0 || (entity.velocity.x == 0 && push_left <= push_right))
        entity.position.x = hit - sx
      else
        entity.position.x = hit + 1
      stats.wall++
      entity.velocity.x = 0
      break
    }
    return
  }

  const faces = contact_faces(map, entity.position.x, entity.position.y, sx, sy, prevY)
  const vy_before = entity.velocity.y
  if (faces.floorTy !== null) {
    entity.position.y = faces.floorTy + 1
    entity.can_jump = true
    stats.floor++
  } else if (faces.ceilTy !== null) {
    entity.position.y = faces.ceilTy - sy
    stats.ceiling++
    stats.last_ceiling_vy_before = vy_before
  } else if (vy_before <= 0) {
    entity.can_jump = false
  }
  if (faces.floorTy !== null || faces.ceilTy !== null) {
    entity.velocity.y = 0
    if (faces.ceilTy !== null)
      stats.last_ceiling_vy_after = entity.velocity.y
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
    #gravity = new Cord(0, -22);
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
        return has_floor_support(this.map, entity.position.x, entity.position.y,
            entity.size.x, entity.size.y)
    }

    check_collide(entity) {
        const prevX = entity.position.x
        const prevY = entity.position.y
        resolve_axis(entity, this.map, 'x', this.stats, prevX, prevY)
        resolve_axis(entity, this.map, 'y', this.stats, prevX, prevY)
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
                const prev_x = entity.position.x
                const prev_y = entity.position.y
                entity.update(step)
                const next_y = entity.position.y
                entity.position.y = prev_y
                resolve_axis(entity, this.map, 'x', this.stats, prev_x, prev_y)
                entity.position.y = next_y
                resolve_axis(entity, this.map, 'y', this.stats, prev_x, prev_y)
            }
        }
    }
}
