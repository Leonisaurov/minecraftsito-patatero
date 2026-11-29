"use strict"
import { BLOCKS } from "../graphics/game_assets.js";
import { Cord } from "../ui/measures/cord.js";
import { todo } from "../utils.js";

function rectsCollide(p1x, p1y, p2x, p2y, s1x, s1y, s2x, s2y) {
  return (
    p1x < p2x + s2x &&
    p1x + s1x > p2x &&
    p1y < p2y + s2y &&
    p1y + s1y > p2y
  );
}

// r: { x, y, width, height } (x,y = esquina superior izquierda)
function collisionSide(p1x, p1y, p2x, p2y, s1x, s1y, s2x, s2y) {
  // centros
  const cx1 = p1x + s1x / 2;
  const cy1 = p1y + s1y / 2;
  const cx2 = p2x + s2x / 2;
  const cy2 = p2y + s2y / 2;

  // mitad tamaños
  const halfW = (s1x + s2x) / 2;
  const halfH = (s1y + s2y) / 2;

  // delta entre centros
  const dx = cx1 - cx2;
  const dy = cy1 - cy2;

  // si no colisionan, retorna null
  if (Math.abs(dx) >= halfW || Math.abs(dy) >= halfH) return null;

  // profundidades de solapamiento
  const overlapX = halfW - Math.abs(dx);
  const overlapY = halfH - Math.abs(dy);

  if (overlapX < overlapY) {
    // resolver en X
    if (dx > 0) {
      // moving está a la derecha del static => colisión por la izquierda del moving
      return { side: "left", sep: { x: overlapX, y: 0 } };
    } else {
      return { side: "right", sep: { x: -overlapX, y: 0 } };
    }
  } else {
    // resolver en Y
    if (dy > 0) {
      return { side: "top", sep: { x: 0, y: overlapY } };
    } else {
      return { side: "bottom", sep: { x: 0, y: -overlapY } };
    }
  }
}

export class World {
    #gravity = new Cord(0, -30);
    constructor(map, player) {
        this.map = map
        while (map.get(player.position) != BLOCKS.air)
            player.position.y++
        map.set_map(new Cord(-2, 26), BLOCKS.tnt)

        this.entities = [player]
    }

    on_ground(entity) {
        const position = entity.position.toSub(0, 1)
        position.y = Math.ceil(position.y)
        const ground = this.map.get(position)
        return ground != BLOCKS.air
    }

    check_collide(entity) {
        let colide
        const position = entity.position.copy()
            .apply(Math.ceil)
        position.y--
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                if (colide.side == 'top') {
                    entity.can_jump = true
                    entity.position.y = position.y + 1
                    entity.velocity.y = 0
                }
            }
        }
        position.x--
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                if (colide.side == 'top') {
                    entity.can_jump = true
                    entity.position.y = position.y + 1
                    entity.velocity.y = 0
                }
            }
        }
        position.y++
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'bottom':
                        entity.position.y = position.y - 1
                        entity.velocity.y = 0
                        break;
                }
            }
        }
        position.x++
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'bottom':
                        entity.position.y = position.y - 1
                        entity.velocity.y = 0
                        break
                }
            }
        }
        position.x--
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'left':
                        entity.position.x = position.x + 1
                        entity.velocity.x = 0
                        break;
                }
            }
        }
        position.x++
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'right':
                        entity.position.x = position.x - 1
                        entity.velocity.x = 0
                        break
                }
            }
        }
        position.x--
        position.y--
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'left':
                        entity.position.x = position.x + 1
                        break;
                }
            }
        }
        position.x++
        if (this.map.get(position) != BLOCKS.air) {
            if ((colide = collisionSide(entity.position.x, entity.position.y, position.x, position.y, entity.size.x, entity.size.y, 1, 1)) != null) {
                switch (colide.side) {
                    case 'right':
                        entity.position.x = position.x - 1
                        break
                }
            }
        }
    }

    update(dt) {
        for (const entity of this.entities) {
            entity.applyForce(this.#gravity)
            entity.update(dt)
            this.check_collide(entity)
        }
    }
}
