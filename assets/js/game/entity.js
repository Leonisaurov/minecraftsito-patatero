import { Cord } from "../ui/measures/cord.js";

export class Entity {
    constructor(position = Cord.empty()) {
        this.position = position
        this.velocity = Cord.empty()
        this.max_velocity = new Cord(1, 1)
        this.acceleration = Cord.empty()
        this.friction = new Cord(0.001, 1)

        this.size = new Cord(1, 1)
    }

    /***
     * @param {Cord} force 
     */
    applyForce(force) {
        this.acceleration.add(force)
    }

    update(dt) {
        this.velocity.add(this.acceleration.x * dt, this.acceleration.y * dt)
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

        this.position.x += this.velocity.x * dt
        this.position.y += this.velocity.y * dt

        this.acceleration.x = 0; this.acceleration.y = 0
    }
}
