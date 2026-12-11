import { Cord } from "../ui/measures/cord.js";
import { isSolidAt } from "./blocks.js";

// EPS se usa SÓLO como margen dentro de los floor() para no contar la tesela
// justo en el borde. NUNCA se suma a la posición: un snap con +EPS mete el
// cuerpo en la tesela de arriba y bloquea pasillos de una tesela.
const EPS = 1e-4
// Corrección de esquina al entrar en un hueco de una tesela saltando: subir
// hasta un bloque (escalón) o bajar hasta 0.4 (techo) si el AABB cabe entero.
// Sólo en el aire: caminar no escala bloques, hace falta saltar.
const MAX_STEP_UP = 1
// Sólo cuenta como escalón si el borde está por encima del último suelo donde
// se estuvo parado. Crucar un hueco a la misma altura NO debe subir.
const MIN_STEP = 0.05
// La corrección se reparte entre sub-steps: el cuerpo espera en el borde y
// sube/baja a esta velocidad antes de avanzar. Nunca salta de una vez.
const STEP_SPEED = 12

function isSolid(map, tx, ty) {
    return isSolidAt(map, tx, ty)
}

function bump(stats, key) {
    stats[key] = (stats[key] ?? 0) + 1
}

/** ¿Cabe el AABB [x,x+sx]×[y,y+sy] en `map`? Mismo inset que los floor(). */
function boxBlocked(map, x, y, sx, sy) {
    for (let ty = Math.floor(y + EPS); ty <= Math.floor(y + sy - EPS); ty++) {
        for (let tx = Math.floor(x + EPS); tx <= Math.floor(x + sx - EPS); tx++) {
            if (isSolid(map, tx, ty))
                return true
        }
    }
    return false
}

/**
 * Resolución por eje sobre el destino ya integrado. El AABB es
 * [x, x+sx] × [y, y+sy] (esquina inferior-izquierda). Sin heurísticos de
 * "mitad de solape" ni posiciones anteriores: un bloque que el cuerpo no
 * toca de verdad nunca empuja al jugador.
 */
function resolveAxis(entity, map, axis, delta, stats) {
    if (!delta || !map)
        return
    const sx = entity.size.x
    const sy = entity.size.y
    const x0 = Math.floor(entity.position.x + EPS)
    const x1 = Math.floor(entity.position.x + sx - EPS)
    const y0 = Math.floor(entity.position.y + EPS)
    const y1 = Math.floor(entity.position.y + sy - EPS)

    if (axis === 'x') {
        let hit = null, hitTy = null
        const tx0 = Math.floor(entity.position.x + EPS)
        const tx1 = Math.floor(entity.position.x + sx - EPS)
        for (let tx = tx0; tx <= tx1 && hit === null; tx++) {
            for (let ty = y0; ty <= y1; ty++) {
                if (isSolid(map, tx, ty)) { hit = tx; hitTy = ty; break }
            }
        }
        if (hit === null)
            return

        // Corrección de esquina: si el bloque está en la fila de los pies y
        // subir al borde (o bajar bajo el techo) menos de MAX_CORNER deja el
        // cuerpo entero libre en el destino, se acomoda y se permite el avance.
        // Como máximo UN escalón por periodo aéreo: si no, al pegarse a un
        // muro alto se podía encadenar subida tras subida hasta coronarlo.
        if (!entity.on_ground && !entity.stepUsed) {
            let candidateY = null, limit = 0
            if (hitTy === y0) {
                candidateY = hitTy + 1
                limit = MAX_STEP_UP
            }
            const isStepUp = candidateY !== null && candidateY > entity.position.y
            if (candidateY !== null &&
                Math.abs(candidateY - entity.position.y) <= limit + EPS &&
                Math.abs(candidateY - entity.position.y) >= MIN_STEP &&
                (!isStepUp ||
                 (() => {
                    const ref = entity.lastGroundY ?? entity.jumpStartY
                    if (ref == null)
                        return true
                    // Un salto normal ya sube ~1.45 teselas: sin este límite,
                    // arco + escalón permitían coronar un muro de 2 bloques.
                    return (candidateY > ref + EPS || entity.position.y < ref - 0.1) &&
                        candidateY <= ref + 1 + EPS && entity.position.y <= ref + 1 + EPS
                 })()) &&
                !boxBlocked(map, entity.position.x, candidateY, sx, sy)) {
                // No avanzar todavía: quedarse en el borde y dejar que `update`
                // suba/baje a trozos. Así nunca se atraviesa el bloque ni se
                // produce un salto de Y de una tesela en un solo sub-step.
                entity.position.x = delta > 0 ? hit - sx : hit + 1
                entity.stepTargetY = candidateY
                entity.stepUsed = true
                entity.stepRising = candidateY > entity.position.y
                // Conservar el impulso ascendente: al coronar el bloque el
                // salto debe seguir su arco, no detenerse como ante un muro.
                entity.stepVy = Math.max(0, entity.velocity.y)
                entity.can_jump = false
                entity.velocity.x = 0
                entity.velocity.y = 0
                return
            }
        }

        // Snap exacto al borde: con el EPS dentro del test, la tesela del muro
        // queda fuera del cuerpo en el siguiente frame.
        entity.position.x = delta > 0 ? hit - sx : hit + 1
        entity.velocity.x = 0
        bump(stats, 'wall')
        return
    }

    let hit = null
    const ty0 = Math.floor(entity.position.y + EPS)
    const ty1 = Math.floor(entity.position.y + sy - EPS)
    for (let ty = ty0; ty <= ty1 && hit === null; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
            if (isSolid(map, tx, ty)) { hit = ty; break }
        }
    }
    if (hit === null) {
        entity.on_ground = false
        // Sin suelo NO se puede saltar, ni subiendo ni bajando: si no, el
        // impulso que queda tras un escalón permite un segundo salto en el aire.
        entity.can_jump = false
        return
    }
    // Si el sólido está en la fila de los pies, el cuerpo debe apoyarse ENCIMA
    // de él. Usar `hit - sy` aquí lo hundía casi dos teselas de golpe.
    const atFeet = hit === y0
    entity.position.y = atFeet ? hit + 1 : (delta > 0 ? hit - sy : hit + 1)
    const vyBefore = entity.velocity.y
    entity.velocity.y = 0
    if (delta > 0) {
        bump(stats, 'ceiling')
        stats.last_ceiling_vy_before = vyBefore
        stats.last_ceiling_vy_after = 0
    } else {
        entity.on_ground = true
        entity.can_jump = true
        entity.stepUsed = false
        entity.jumpStartY = null
        entity.lastGroundY = entity.position.y
        bump(stats, 'floor')
    }
}

export class Entity {
    constructor(position = Cord.empty()) {
        this.position = position
        this.velocity = Cord.empty()
        this.max_velocity = new Cord(1, 1)
        this.acceleration = Cord.empty()
        this.friction = new Cord(0.001, 1)

        this.size = new Cord(1, 1)
        this.on_ground = false
        this.can_jump = false
        this.resetStepState()
    }

    /**
     * Apaga el estado del escalón/salto. Lo comparten el constructor, el
     * respawn y /tp: un teletransporte que olvide un campo dejaba la gravedad
     * congelada (stepTargetY vivo) o contaba una caída vieja. No toca
     * velocidad ni can_jump: eso lo decide cada llamador.
     */
    resetStepState() {
        this.lastGroundY = null
        this.stepTargetY = null
        this.stepRising = false
        this.stepVy = 0
        this.stepUsed = false
        this.jumpStartY = null
        return this
    }

    /***
     * @param {Cord} force 
     */
    applyForce(force) {
        this.acceleration.add(force)
    }

    /**
     * Integración y colisión del motor (World la llama una vez por sub-step).
     * El gravedad la añade World con applyForce; aquí sólo se integra y se
     * resuelve: X con la Y aún no integrada, Y con la X ya resuelta. Ese orden
     * evita que un mini-hundimiento sobre el suelo se convierta en un muro.
     */
    update(dt, world) {
        const vyBefore = this.velocity.y
        this.velocity.add(this.acceleration.x * dt, this.acceleration.y * dt)
        // Referencia de despegue: Needed cuando el salto se inyecta sin pasar
        // por un aterrizaje previo (stubs, /tp, mods). Así el escalón sigue
        // limitado a un bloque por encima del punto de partida.
        if (this.jumpStartY == null && this.velocity.y > 0)
            this.jumpStartY = this.position.y
        else if (vyBefore <= 0 && this.velocity.y > 0)
            this.jumpStartY = this.position.y
        if (this.velocity.x > this.max_velocity.x) this.velocity.x = this.max_velocity.x
        else if (this.velocity.x < -this.max_velocity.x) this.velocity.x = -this.max_velocity.x

        if (this.velocity.y > this.max_velocity.y) this.velocity.y = this.max_velocity.y
        else if (this.velocity.y < -this.max_velocity.y) this.velocity.y = -this.max_velocity.y

        const fx = Math.pow(this.friction.x, dt)
        const fy = Math.pow(this.friction.y, dt)
        this.velocity.x *= fx
        if (this.velocity.x < 0.005 && this.velocity.x > -0.005)
            this.velocity.x = 0
        this.velocity.y *= fy
        if (this.velocity.y < 0.005 && this.velocity.y > -0.005)
            this.velocity.y = 0

        const dx = this.velocity.x * dt
        const stats = world?.stats ?? {}
        const map = world?.map

        // X con la Y anterior: resolver Y primero haría aterrizar sobre la
        // esquina de un muro que only se está rozando al pasar.
        this.position.x += dx
        resolveAxis(this, map, 'x', dx, stats)

        if (this.stepTargetY !== null) {
            // Acomodo gradual en el borde, sin integrar ni resolver Y: el hueco
            // destino ya se comprobó libre antes de empezar.
            const target = this.stepTargetY
            if (map && boxBlocked(map, this.position.x, target, this.size.x, this.size.y)) {
                this.stepTargetY = null
            } else {
                const diff = target - this.position.y
                const maxStep = STEP_SPEED * dt
                this.position.y += Math.abs(diff) <= maxStep
                    ? diff
                    : Math.sign(diff) * maxStep
                this.velocity.y = this.stepVy
                if (Math.abs(target - this.position.y) <= EPS) {
                    this.position.y = target
                    this.stepTargetY = null
                    if (this.stepRising) {
                        this.on_ground = true
                        // `can_jump` lo pone el aterrizaje real en Y; darlo aquí
                        // permitía un segundo salto en el aire al coronar.
                        this.lastGroundY = target
                    }
                }
            }
        } else {
            // `dy` se calcula DESPUÉS de X: si X puso vy=0 al chocar, no debe
            // integrarse el impulsos que traía de antes del contacto.
            const dy = this.velocity.y * dt
            this.position.y += dy
            resolveAxis(this, map, 'y', dy, stats)
        }

        this.acceleration.x = 0; this.acceleration.y = 0
    }
}
