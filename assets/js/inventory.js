import { BLOCKS, UI_GRAPHICS } from "./graphics.js"
import { ctx, draw_image, notify_resize } from "./canvas.js";
import { Camera } from './camera.js'
import { Player } from "./player.js";
import { Cord } from "./map.js";

/**
    * @typedef {Object} InventoryEntry
    * @property {BLOCKS} type
    * @property {number} amount
    */

const MAX_STACK = 64

/**
    * @class
    */
export class Inventory {
    constructor(camera, player) {
        /** @type {Camera} */
        this.camera = camera;
        /** @type {Player} */
        this.player = player

        /** @type {Array<Array<InventoryEntry>>} */
        this.inventory = []
        this.is_inventory_visible = false

        for (let y = 0; y < 4; y++) {
            this.inventory.push([])
            for (let x = 0; x < 9; x++) {
                this.inventory[y].push({
                    type: BLOCKS.air,
                    amount: 0
                })
            }
        }

        /** @type {Array<InventoryEntry>} */
        this.hotbar = this.inventory[3]

        this.inventory_selected_slot = new Cord(null, null)

        this.hotbar_selected_slot = 0

        notify_resize(this)
    }

    draw_hotbar() {
        for (let i = 0; i < this.hotbar.length; i++) {
            let block = this.hotbar[this.hotbar.length - i - 1]
            draw_image(block.type, this.slotX - this.slotSize * i + this.slotSize / 5, this.slotY + this.slotSize / 5, this.slotSize - this.slotSize / 5 * 2, this.slotSize - this.slotSize / 5 * 2)

            ctx.strokeStyle = '#000'
            ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)

            if (block.type == BLOCKS.air)
                continue;
            ctx.fillStyle = '#000'
            ctx.fillText(block.amount, this.slotX - this.slotSize * i + this.slotSize - 15, this.slotY + this.slotSize - 2, this.slotSize, this.slotSize)
        }

        ctx.strokeStyle = '#f00'
        let i = this.hotbar.length - this.hotbar_selected_slot - 1
        ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)
    }

    draw_inventory() {
        ctx.fillStyle = '#33333355'
        ctx.fillRect(this.camera.offsetX, this.camera.offsetY, this.camera.camera_size, this.camera.camera_size)

        const inventory_dialog_pos = new Cord(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2)
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (466 / 1164))

        draw_image(UI_GRAPHICS.inventory, inventory_dialog_pos.x, inventory_dialog_pos.y, inventory_dialog_size.x, inventory_dialog_size.y)

        ctx.fillStyle = '#000'

        const size_mesure = new Cord(490, 196)

        let inventory_slot_ref = inventory_dialog_pos.copy()

        inventory_slot_ref.x += inventory_dialog_size.x * 28.5 / size_mesure.x
        inventory_slot_ref.y += inventory_dialog_size.y * 13.5 / size_mesure.y

        const entry_step_x = inventory_dialog_size.x * 49.8 / size_mesure.x 
        const entry_step_y = inventory_dialog_size.y * 41 / size_mesure.y

        const entry_size = inventory_dialog_size.y * 34 / size_mesure.y

        const text_size = inventory_dialog_size.x * 12 / size_mesure.x
        ctx.font = `bold ${text_size}px sans-serif`

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                if (this.inventory_selected_slot.x == x && this.inventory_selected_slot.y == y) {
                    ctx.fillStyle = '#f00'
                    ctx.fillRect(inventory_slot_ref.x + entry_step_x * x, inventory_slot_ref.y + entry_step_y * y, entry_size, entry_size)
                }
                const block = this.inventory[y][x]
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
            if (this.inventory_selected_slot.y == 3 && this.inventory_selected_slot.x == slot) {
                ctx.fillStyle = '#f00'
                ctx.fillRect(inventory_slot_ref.x + entry_step_x * slot, hotbar_offsetY, entry_size, entry_size)
            }
            const block = this.hotbar[slot]
            draw_image(block.type, inventory_slot_ref.x + entry_step_x * slot, hotbar_offsetY, entry_size, entry_size)
            if (block.amount < 1)
                continue;
            ctx.fillStyle = '#000'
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
                this.hotbar_selected_slot = this.hotbar.length - i - 1
                this.player.hand = this.hotbar[this.hotbar_selected_slot]
            }
        }
    }

    /**
        * @param {Cord} slot1 
        * @param {Cord} slot2
        */
    swap_slots(slot1, slot2) {
        const slot1_block = this.inventory[slot1.y][slot1.x]
        const slot2_block = this.inventory[slot2.y][slot2.x]
        if (slot1_block.type == slot2_block.type) {
            slot2_block.amount += slot1_block.amount
            const res = slot2_block.amount - MAX_STACK
            if (res > 0) {
                slot2_block.amount = MAX_STACK
                slot1_block.amount = res
                return
            }
            slot1_block.amount = 0
            slot1_block.type = BLOCKS.air
            return
        }

        this.inventory[slot1.y][slot1.x] = slot2_block
        this.inventory[slot2.y][slot2.x] = slot1_block
    }

    click_inventory(click) {
        const inventory_dialog_pos = new Cord(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2)
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (466 / 1164))
        if (!((click.x >= inventory_dialog_pos.x && click.x <= inventory_dialog_pos.x + inventory_dialog_size.x)
         && (click.y >= inventory_dialog_pos.y && click.y <= inventory_dialog_pos.y + inventory_dialog_size.y))) {
            this.is_inventory_visible = false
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
                if ((click.x >= inventory_slot_ref.x + entry_step_x * x && click.x <= inventory_slot_ref.x + entry_step_x * x + entry_size) &&
                    (click.y >= inventory_slot_ref.y + entry_step_y * y && click.y <= inventory_slot_ref.y + entry_step_y * y + entry_size)) {
                    if (this.inventory_selected_slot.x != null) {
                        if (this.inventory_selected_slot.y == y && this.inventory_selected_slot.x == x) {
                            this.inventory_selected_slot.x = null
                            continue
                        }

                        this.swap_slots(this.inventory_selected_slot, new Cord(x, y))
                        this.inventory_selected_slot.x = null
                    } else
                        this.inventory_selected_slot = new Cord(x, y)
                    return;
                }
            }
        }

        const hotbar_offsetY = inventory_slot_ref.y + inventory_dialog_size.y * (41 * 3 + 9.5)  / size_mesure.y
        for (let slot = 0; slot < 9; slot++) {
            if ((click.x >= inventory_slot_ref.x + entry_step_x * slot && click.x <= inventory_slot_ref.x + entry_step_x * slot + entry_size) &&
                (click.y >= hotbar_offsetY && click.y <= hotbar_offsetY + entry_size)) {
                if (this.inventory_selected_slot.x != null) {
                    if (this.inventory_selected_slot.y == 3 && this.inventory_selected_slot.x == slot) {
                        this.inventory_selected_slot.x = null
                        continue
                    }
                    this.swap_slots(this.inventory_selected_slot, new Cord(slot, 3))
                    this.inventory_selected_slot.x = null
                } else
                    this.inventory_selected_slot = new Cord(slot, 3)
                return;
            }
        }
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

    /**
        * @param {BLOCKS. block 
        */
    give(block) {
        for (let slot of this.hotbar) {
            if (slot.type == block && slot.amount < MAX_STACK) {
                slot.type = block
                slot.amount++
                return;
            }
        }

        for (let slot of this.hotbar) {
            if (slot.type == BLOCKS.air) {
                slot.type = block
                slot.amount = 1
                return;
            }
        }

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                const slot = this.inventory[y][x]
                if (slot.type == block && slot.amount < MAX_STACK) {
                    slot.amount++
                    return
                }
            }
        }

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                const slot = this.inventory[y][x]
                if (slot.type == BLOCKS.air) {
                    slot.type = block
                    slot.amount = 1
                    return
                }
            }
        }
    }
}
