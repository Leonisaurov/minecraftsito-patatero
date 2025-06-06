import blocks from "./blocks.js";
import { ctx, draw_image } from "./canvas.js";
import { ACTIONS } from "./controls.js";
import { Cord } from "./map.js";

export class Player {
    constructor(camera, map) {
        this.camera = camera;
        this.camera.set_player(this)

        this.map = map

        this.x = 2
        this.y = 2

        this.look_left = false
        this.selected_block = new Cord(this.x + 1, this.y + 1)

        this.on_ground = true
        this.one_move = true
        this.gravity_timer = null
        this.gravity = 400


        while (map.get(this.camera.position) != blocks.air)
            this.camera.position.y++
    }

    draw() {
        if (this.look_left) {
            ctx.translate((this.x + 1) * this.camera.tile_size, this.y * this.camera.tile_size)
            ctx.scale(-1, 1)
        } else {
            ctx.translate(this.x * this.camera.tile_size, this.y * this.camera.tile_size)
        }

        draw_image(blocks.steve, 0, 0, this.camera.tile_size, this.camera.tile_size);
    }

    get_abs_pos() {
        let pos = this.camera.position.copy()
        pos.x += this.x - 2
        pos.y -= this.y - 2

        return pos
    }

    check_ground() {
        let pos = this.get_abs_pos()
        pos.y--

        let ground = this.map.get(pos)
        if (ground == blocks.air) {
            return false
        }
        return true
    }

    fall() {
        if (this.gravity_timer != null)
            return
        this.on_ground = false

        const falling = () => {
            if (!this.check_ground()) {
                if (this.y < this.camera.tiles - 2) {
                    this.y++;
                    this.selected_block.y-- 
                } else
                    this.camera.move(ACTIONS.DOWN)
            }
            if (!this.check_ground()) {
                return this.gravity_timer = setTimeout(falling, this.gravity)
            }
            this.on_ground = true
            this.one_move = true
            this.gravity_timer = null
        }
        this.gravity_timer = setTimeout(falling, this.gravity)
    }

    collide(pos) {
        let block = this.map.get(pos)
        let condicion = block != blocks.air
        return condicion
    }

    /**
        * @param {ACTIONS} action 
        */
    move(action)  {
        let pos
        switch(action) {
            case ACTIONS.UP:
                this.selected_block = new Cord(this.x, this.camera.tiles - this.y + 1)
                if (!this.on_ground)
                    break
                if (this.y > 1)
                    this.y--;
                else
                    this.camera.move(action)
                this.selected_block = new Cord(this.x, this.camera.tiles - this.y + 1)
                if (!this.check_ground())
                    this.fall()
                break;
            case ACTIONS.DOWN:
                this.selected_block = new Cord(this.x, this.camera.tiles - this.y - 1)
                break;
            case ACTIONS.LEFT:
                this.selected_block = new Cord(this.x - 1, this.camera.tiles - this.y)
                if (!this.look_left) {
                    this.look_left = true
                    break;
                }
                if (!this.one_move)
                    break
                if (!this.on_ground)
                    this.one_move = false

                pos = this.get_abs_pos()
                pos.x--
                if (this.collide(pos))
                    break
                if (this.x > 1)
                    this.x--;
                else
                    this.camera.move(action)
                this.selected_block = new Cord(this.x - 1, this.camera.tiles - this.y)

                if (this.check_ground()) {
                    if (this.gravity_timer == null)
                        break;
                    clearTimeout(this.gravity_timer)
                    this.gravity_timer = null
                    this.on_ground = true
                    this.one_move = true
                } else
                    this.fall()
                break;
            case ACTIONS.RIGHT:
                this.selected_block = new Cord(this.x + 1, this.camera.tiles - this.y)
                if (this.look_left) {
                    this.look_left = false
                    break;
                }

                if (!this.one_move)
                    break
                if (!this.on_ground)
                    this.one_move = false

                pos = this.get_abs_pos()
                pos.x++
                if (this.collide(pos))
                    break
                if (this.x < this.camera.tiles - 2)
                    this.x++;
                else
                    this.camera.move(action)
                this.selected_block = new Cord(this.x + 1, this.camera.tiles - this.y)

                if (this.check_ground()) {
                    if (this.gravity_timer == null)
                        break;
                    clearTimeout(this.gravity_timer)
                    this.gravity_timer = null
                    this.on_ground = true
                    this.one_move = true
                } else
                    this.fall()
                break;
            case ACTIONS.INTERACT:
                pos = this.get_abs_pos()
                pos.x += this.selected_block.x - this.x
                pos.y += this.selected_block.y - this.camera.tiles + 2
                console.log(pos)
                this.map.set_map(pos, blocks.air)
                if (this.check_ground()) {
                    if (this.gravity_timer == null)
                        break;
                    clearTimeout(this.gravity_timer)
                    this.gravity_timer = null
                    this.on_ground = true
                    this.one_move = true
                } else
                    this.fall()
        }
    }
}
