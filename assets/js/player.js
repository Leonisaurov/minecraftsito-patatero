import { BLOCKS, UI_GRAPHICS } from "./graphics.js"
import { ctx, draw_image } from "./canvas.js";
import { ACTIONS } from "./controls.js";
import { Inventory } from "./inventory.js";
import { Cord } from "./map.js";

export class Player {
    constructor(camera, map) {
        this.camera = camera;
        this.camera.set_player(this)

        this.map = map

        this.x = 2
        this.y = 2

        this.inventory = new Inventory(camera, this)
        this.camera.ui.inventory = this.inventory
        this.hand = this.inventory.hotbar[0]
        this.hand.type = BLOCKS.tronco
        this.hand.amount = 10

        this.look_left = false
        this.selected_block = new Cord(this.x + 1, this.y + 1)

        this.on_ground = true
        this.one_move = true
        this.gravity_timer = null
        this.gravity = 500


        while (map.get(this.camera.position) != BLOCKS.air)
            this.camera.position.y++
    }

    draw() {
        if (this.look_left) {
            ctx.translate((this.x + 1) * this.camera.tile_size, this.y * this.camera.tile_size)
            ctx.scale(-1, 1)
        } else {
            ctx.translate(this.x * this.camera.tile_size, this.y * this.camera.tile_size)
        }

        draw_image(UI_GRAPHICS.steve, 0, 0, this.camera.tile_size, this.camera.tile_size);
        ctx.fillStyle = '#333333bb'
        ctx.fillRect(this.camera.tile_size / 8, this.camera.tile_size / 16 * 10, this.camera.tile_size / 8, this.camera.tile_size / 8);
        draw_image(this.hand.type, this.camera.tile_size / 8, this.camera.tile_size / 16 * 10, this.camera.tile_size / 8, this.camera.tile_size / 8);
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
        if (ground == BLOCKS.air) {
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
        let condicion = block != BLOCKS.air
        return condicion
    }

    /**
        * @param {ACTIONS} action 
        */
    move(action)  {
        let pos
        switch(action) {
            case ACTIONS.UP:
                if (!(this.selected_block.x == this.x && this.selected_block.y == this.camera.tiles - this.y + 1)) {
                    this.selected_block = new Cord(this.x, this.camera.tiles - this.y + 1)
                    break;
                }
                if (!this.on_ground)
                    break
                pos = this.get_abs_pos()
                pos.y++
                if (this.collide(pos))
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
                if (!(this.selected_block.x == this.x - 1 && this.selected_block.y == this.camera.tiles - this.y)) {
                    this.selected_block = new Cord(this.x - 1, this.camera.tiles - this.y)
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
                if (!(this.selected_block.x == this.x + 1 && this.selected_block.y == this.camera.tiles - this.y)) {
                    this.selected_block = new Cord(this.x + 1, this.camera.tiles - this.y)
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
                pos = this.camera.position.copy()
                pos.x += this.selected_block.x - 2
                pos.y += this.selected_block.y - 3
                if (this.map.get(pos) == BLOCKS.air && this.hand.type != BLOCKS.air) {
                    this.map.set_map(pos, this.hand.type)
                    this.hand.amount--
                    if (this.hand.amount <= 0) {
                        this.hand.type = BLOCKS.air
                    }
                } else {
                    if (this.hand.type == BLOCKS.air) {
                        this.inventory.give(this.map.get(pos))
                    } else if (this.map.get(pos) == this.hand.type) {
                        this.hand.amount++
                    } else {
                        this.inventory.give(this.map.get(pos))
                    }
                    this.map.set_map(pos, BLOCKS.air)
                }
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
            case ACTIONS.OPEN_INVENTORY:
                this.inventory.is_inventory_visible = !this.inventory.is_inventory_visible
                break;
        }
    }
}
