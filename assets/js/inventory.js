import blocks from "./blocks.js"
import { ctx, draw_image, notify_resize } from "./canvas.js";
import { Camera } from './camera.js'
import { Player } from "./player.js";

/**
    * @class
    */
export class Inventory {
    constructor(slots, camera, player) {
        /** @type {Camera} */
        this.camera = camera;
        /** @type {Player} */
        this.player = player

        this.slots = []
        for (let i = 0; i < slots; i++) {
            this.slots.push({type:blocks.air, amount:0})
        }

        this.selected_slot = 0

        notify_resize(this)
    }

    draw() {
        for (let i = 0; i < this.slots.length; i++) {
            let block = this.slots[this.slots.length - i - 1]
            draw_image(block.type, this.slotX - this.slotSize * i + this.slotSize / 5, this.slotY + this.slotSize / 5, this.slotSize - this.slotSize / 5 * 2, this.slotSize - this.slotSize / 5 * 2)

            ctx.strokeStyle = '#000'
            ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)

            if (block.type == blocks.air)
                continue;
            ctx.fillStyle = '#fff'
            ctx.fillText(block.amount, this.slotX - this.slotSize * i + this.slotSize - 15, this.slotY + this.slotSize - 2, this.slotSize, this.slotSize)
        }

        ctx.strokeStyle = '#f00'
        let i = this.slots.length - this.selected_slot - 1
        ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)

        this.camera.showUI = false
        ctx.fillStyle = 'whitesmoke'
        ctx.fillRect(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2, this.camera.camera_size - this.camera.tile_size, this.camera.camera_size - this.camera.tile_size)
    }

    click(click) {
        for (let i = 0; i < this.slots.length; i++) {
            if((click.x >= this.slotX - this.slotSize * i && click.x <= this.slotX - this.slotSize * i + this.slotSize) &&
                (click.y >= this.slotY && click.y <= this.slotY + this.slotSize)) {
                this.selected_slot = this.slots.length - i - 1
                this.player.hand = this.slots[this.selected_slot]
            }
       }
    }

    resize() {
        this.slotSize = this.camera.camera_size / (this.slots.length + 2)

        this.slotX = this.camera.offsetX + this.camera.camera_size - this.slotSize * 2
        this.slotY = this.camera.offsetY + this.camera.camera_size - this.slotSize
    }

    give(block) {
        for (let slot of this.slots) {
            if (slot.type == block || slot.type == blocks.air) {
                slot.type = block
                slot.amount++
               return;
            }
        }
    }
}
