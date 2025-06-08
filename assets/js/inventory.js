import blocks from "./blocks.js"
import { ctx, draw_image, notify_resize } from "./canvas.js";
import { Camera } from './camera.js'
import { Player } from "./player.js";
import { Cord } from "./map.js";

/**
    * @typedef {Object} InventoryEntry
    * @property {blocks} type
    * @property {number} amount
    */

/**
    * @class
    */
export class Inventory {
    constructor(slots, camera, player) {
        /** @type {Camera} */
        this.camera = camera;
        /** @type {Player} */
        this.player = player

        /** @type {Array<InventoryEntry>} */
        this.hotbar = []
        for (let i = 0; i < slots; i++) {
            this.hotbar.push({
                type:blocks.air, amount:0
            })
        }

        /** @type {Array<Array<InventoryEntry>>} */
        this.inventory = []
        this.is_inventory_visible = true

        for (let y = 0; y < 9; y++) {
            this.inventory.push([])
            for (let x = 0; x < 9; x++) {
                this.inventory[y].push({
                    type: blocks.air,
                    amount: 0
                })
            }
        }
        this.inventory[1][1].type = blocks.tnt 
        this.inventory[1][1].amount = 10

        this.selected_slot = 0

        notify_resize(this)
    }

    draw_hotbar() {
        for (let i = 0; i < this.hotbar.length; i++) {
            let block = this.hotbar[this.hotbar.length - i - 1]
            draw_image(block.type, this.slotX - this.slotSize * i + this.slotSize / 5, this.slotY + this.slotSize / 5, this.slotSize - this.slotSize / 5 * 2, this.slotSize - this.slotSize / 5 * 2)

            ctx.strokeStyle = '#000'
            ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)

            if (block.type == blocks.air)
                continue;
            ctx.fillStyle = '#fff'
            ctx.fillText(block.amount, this.slotX - this.slotSize * i + this.slotSize - 15, this.slotY + this.slotSize - 2, this.slotSize, this.slotSize)
        }

        ctx.strokeStyle = '#f00'
        let i = this.hotbar.length - this.selected_slot - 1
        ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)
    }

    draw_inventory() {
        ctx.fillStyle = '#33333355'
        ctx.fillRect(this.camera.offsetX, this.camera.offsetY, this.camera.camera_size, this.camera.camera_size)

        this.camera.showUI = false

        const inventory_dialog_pos = new Cord(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2)
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (466 / 1164))

        draw_image(blocks.inventory, inventory_dialog_pos.x, inventory_dialog_pos.y, inventory_dialog_size.x, inventory_dialog_size.y)

        ctx.fillStyle = '#000'

        const size_mesure = new Cord(490, 196)

        let inventory_slot_ref = inventory_dialog_pos.copy()

        inventory_slot_ref.x += inventory_dialog_size.x * 28.5 / size_mesure.x
        inventory_slot_ref.y += inventory_dialog_size.y * 13.5 / size_mesure.y

        const entry_step_x = inventory_dialog_size.x * 49.8 / size_mesure.x 
        const entry_step_y = inventory_dialog_size.y * 41 / size_mesure.y

        const entry_size = inventory_dialog_size.y * 34 / size_mesure.y

        const text_size = inventory_dialog_size.x * 12 / size_mesure.x
        ctx.font = `1500 ${text_size}px sans-serif`

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                const block = this.inventory[x][y]
                draw_image(block.type, inventory_slot_ref.x + entry_step_x * x, inventory_slot_ref.y + entry_step_y * y, entry_size, entry_size)

                if (block.amount < 1)
                    continue;
                ctx.fillStyle = '#000'
                ctx.fillText(block.amount, inventory_slot_ref.x + entry_step_x * x + entry_step_x/12 * 5, inventory_slot_ref.y + entry_step_y * y + entry_step_y / 9 * 8, 34, 34)
                // ctx.fillRect(inventory_slot_ref.x + 49.8 * x, inventory_slot_ref.y + 41 * y, 34, 34)
            }
        }

        let hotbar_offsetY = inventory_slot_ref.y + inventory_dialog_size.y * (41 * 3 + 9.5)  / size_mesure.y
        for (let slot = 0; slot < 9; slot++) {
            let block = this.hotbar[slot]
            draw_image(block.type, inventory_slot_ref.x + entry_step_x * slot, hotbar_offsetY, entry_size, entry_size)
            if (block.amount < 1)
                continue;
            ctx.fillStyle = '#fff'
            ctx.fillText(block.amount, inventory_slot_ref.x + entry_step_x * slot + entry_step_x/2, hotbar_offsetY + entry_step_y / 9 * 8, 34, 34)
        }
    }

    draw() {
        if (this.is_inventory_visible)
            this.draw_inventory()
        else
            this.draw_hotbar()
    }

    click_hotbar(click) {
        for (let i = 0; i < this.hotbar.length; i++) {
            if((click.x >= this.slotX - this.slotSize * i && click.x <= this.slotX - this.slotSize * i + this.slotSize) &&
                (click.y >= this.slotY && click.y <= this.slotY + this.slotSize)) {
                this.selected_slot = this.hotbar.length - i - 1
                this.player.hand = this.hotbar[this.selected_slot]
            }
        }
    }

    click_inventory(click) {
        const inventory_dialog_pos = new Cord(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2)
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (466 / 1164))
        if (!((click.x >= inventory_dialog_pos.x && click.x <= inventory_dialog_pos.x + inventory_dialog_size.x)
         && (click.y >= inventory_dialog_pos.y && click.y <= inventory_dialog_pos.y + inventory_dialog_size.y))) {
            return
        }

        const size_mesure = new Cord(490, 196)

        let inventory_slot_ref = inventory_dialog_pos.copy()

        inventory_slot_ref.x += inventory_dialog_size.x * 28.5 / size_mesure.x
        inventory_slot_ref.y += inventory_dialog_size.y * 13.5 / size_mesure.y

        const entry_step_x = inventory_dialog_size.x * 49.8 / size_mesure.x 
        const entry_step_y = inventory_dialog_size.y * 41 / size_mesure.y

        const entry_size = inventory_dialog_size.y * 34 / size_mesure.y

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                const block = this.inventory[x][y]
                if ((click.x >= inventory_slot_ref.x + entry_step_x * x && click.x <= inventory_slot_ref.x + entry_step_x * x + entry_size) &&
                    (click.y >= inventory_slot_ref.y + entry_step_y * y && click.y <= inventory_slot_ref.y + entry_step_y * y + entry_size)) {
                    alert(`Slot: ${x + 1}:${y + 1} clicked. Type: ${block.type.name}`)
                    return;
                }
            }
        }
        // let hotbar_offsetY = inventory_slot_ref.y + inventory_dialog_size.y * (41 * 3 + 9.5)  / size_mesure.y
        // for (let slot = 0; slot < 9; slot++) {
        //     let block = this.hotbar[slot]
        //     draw_image(block.type, inventory_slot_ref.x + entry_step_x * slot, hotbar_offsetY, entry_size, entry_size)
        //     if (block.amount < 1)
        //         continue;
        //     ctx.fillStyle = '#fff'
        //     ctx.fillText(block.amount, inventory_slot_ref.x + entry_step_x * slot + entry_step_x/2, hotbar_offsetY + entry_step_y / 9 * 8, 34, 34)
        // }
    }

    click(click) {
        if (this.is_inventory_visible)
            this.click_inventory(click)
        else
            this.click_hotbar(click)
    }

    resize() {
        this.slotSize = this.camera.camera_size / (this.hotbar.length + 2)

        this.slotX = this.camera.offsetX + this.camera.camera_size - this.slotSize * 2
        this.slotY = this.camera.offsetY + this.camera.camera_size - this.slotSize
    }

    give(block) {
        for (let slot of this.hotbar) {
            if (slot.type == block || slot.type == blocks.air) {
                slot.type = block
                slot.amount++
               return;
            }
        }
    }
}
