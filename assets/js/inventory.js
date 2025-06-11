import { BLOCKS, UI_GRAPHICS } from "./graphics.js"
import { ctx, draw_image, notify_resize } from "./canvas.js";
import { Camera } from './camera.js'
import { Player } from "./player.js";
import { Cord } from "./map.js";
import { process_recipe } from "./crafting.js";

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
        this.is_inventory_visible = true

        for (let y = 0; y < 5; y++) {
            this.inventory.push([])
            for (let x = 0; x < 9; x++) {
                this.inventory[y].push({
                    type: BLOCKS.air,
                    amount: 0,
                })
            }
        }

        /** @type {Array<InventoryEntry>} */
        this.hotbar = this.inventory[3]

        this.inventory_selected_slot = new Cord(null, null)

        this.hotbar_selected_slot = 0

        this.skin_rotation = false

        notify_resize(this)
    }

    draw_hotbar() {
        for (let i = 0; i < this.hotbar.length; i++) {
            ctx.fillStyle = '#444444bb'
            ctx.fillRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)
            ctx.strokeStyle = '#000'
            ctx.strokeRect(this.slotX - this.slotSize * i, this.slotY, this.slotSize, this.slotSize)

            const block = this.hotbar[this.hotbar.length - i - 1]
            draw_image(block.type, this.slotX - this.slotSize * i + this.slotSize / 5, this.slotY + this.slotSize / 5, this.slotSize - this.slotSize / 5 * 2, this.slotSize - this.slotSize / 5 * 2)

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
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (750/800))

        draw_image(UI_GRAPHICS.inventory, inventory_dialog_pos.x, inventory_dialog_pos.y, inventory_dialog_size.x, inventory_dialog_size.y)

        const size_mesure = new Cord(313, 294)

        const inventory_selection_ref = inventory_dialog_pos.copy()
        const inventory_slot_ref = inventory_dialog_pos.copy()

        inventory_selection_ref.x += inventory_dialog_size.x * 14.25 / size_mesure.x
        inventory_selection_ref.y += inventory_dialog_size.y * 148.5 / size_mesure.y

        inventory_slot_ref.x += inventory_dialog_size.x * 16.25 / size_mesure.x
        inventory_slot_ref.y += inventory_dialog_size.y * 150.5 / size_mesure.y

        const entry_step_x = inventory_dialog_size.x * 31.75 / size_mesure.x 
        const entry_step_y = inventory_dialog_size.y * 31.75 / size_mesure.y

        ctx.save()
        ctx.translate(inventory_selection_ref.x + entry_step_x + inventory_dialog_size.x * 46.5 / size_mesure.x - inventory_dialog_size.x * 50 / size_mesure.x / 2, inventory_dialog_pos.y + inventory_dialog_size.x * 85 / size_mesure.x)
        if (this.skin_rotation) {
            ctx.translate(inventory_dialog_size.x * 50 / size_mesure.x, 0)
            ctx.scale(-1, 1)
        }

        draw_image(UI_GRAPHICS.steve, 0, 0, inventory_dialog_size.x * 50 / size_mesure.x, inventory_dialog_size.x * 50 / size_mesure.x)

        ctx.restore()

        const selection_size = inventory_dialog_size.y * 28 / size_mesure.y
        const entry_size = inventory_dialog_size.y * 24 / size_mesure.y

        const text_size = inventory_dialog_size.x * 12 / size_mesure.x
        ctx.fillStyle = '#000'
        ctx.font = `bold ${text_size}px sans-serif`

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                if (this.inventory_selected_slot.x == x && this.inventory_selected_slot.y == y) {
                    ctx.fillStyle = '#444444bb'
                    ctx.fillRect(inventory_selection_ref.x + entry_step_x * x, inventory_selection_ref.y + entry_step_y * y, selection_size, selection_size)
                }
                const block = this.inventory[y][x]

                draw_image(block.type, inventory_slot_ref.x + entry_step_x * x, inventory_slot_ref.y + entry_step_y * y, entry_size, entry_size)

                if (block.amount < 1)
                    continue;
                ctx.fillStyle = '#000'
                ctx.fillText(block.amount, inventory_slot_ref.x + entry_step_x * x + entry_step_x/12 * 5, inventory_slot_ref.y + entry_step_y * y + entry_step_y * 0.87, 34, 34)
                // ctx.fillRect(inventory_slot_ref.x + 49.8 * x, inventory_slot_ref.y + 41 * y, 34, 34)
            }
        }

        const hotbar_offsetY = inventory_slot_ref.y + inventory_dialog_size.y * (31.75 * 3 + 7.75)  / size_mesure.y
        const hotbar_selection_offsetY = inventory_selection_ref.y + inventory_dialog_size.y * (31.75 * 3 + 7.75)  / size_mesure.y
        for (let slot = 0; slot < 9; slot++) {
            if (this.inventory_selected_slot.y == 3 && this.inventory_selected_slot.x == slot) {
                ctx.fillStyle = '#444444bb'
                ctx.fillRect(inventory_selection_ref.x + entry_step_x * slot, hotbar_selection_offsetY, selection_size, selection_size)
            }
            const block = this.hotbar[slot]
            draw_image(block.type, inventory_slot_ref.x + entry_step_x * slot, hotbar_offsetY, entry_size, entry_size)

            if (block.amount < 1)
                continue;
            ctx.fillStyle = '#000'
            ctx.fillText(block.amount, inventory_slot_ref.x + entry_step_x * slot + entry_step_x/12 * 5, hotbar_offsetY + entry_step_y * 0.87, 34, 34)
        }


        const craft_slot_ref = new Cord(inventory_slot_ref.x + inventory_dialog_size.x * 141.75 / size_mesure.x, inventory_dialog_pos.y + inventory_dialog_size.y * 48 / size_mesure.y)
        const craft_selection_ref = new Cord(inventory_selection_ref.x + inventory_dialog_size.x * 141.75 / size_mesure.x, inventory_dialog_pos.y + inventory_dialog_size.y * 46 / size_mesure.y)
        for (let x = 0; x < 2; x++) { 
            for (let y = 0; y < 2; y++) { 
                const slot = x + y * 2
                if (this.inventory_selected_slot.y == 4 && this.inventory_selected_slot.x == slot) {
                    ctx.fillStyle = '#444444bb'
                    ctx.fillRect(craft_selection_ref.x + entry_step_x * x, craft_selection_ref.y + entry_step_y * y, selection_size, selection_size)
                }

                const block = this.inventory[4][slot]
                draw_image(block.type, craft_slot_ref.x + entry_step_x * x, craft_slot_ref.y + entry_step_y * y, entry_size, entry_size)

                if (block.amount < 1)
                    continue;
                ctx.fillStyle = '#000'
                ctx.fillText(block.amount, craft_slot_ref.x + entry_step_x * x + entry_step_x/12 * 5, craft_slot_ref.y + entry_step_y * (y + 1) * 0.87, 34, 34)
            }
        }

        const crafted_item = this.inventory[4][4]
        if (this.inventory_selected_slot.y == 4 && this.inventory_selected_slot.x == 4) {
            ctx.fillStyle = '#444444bb'
            ctx.fillRect(craft_selection_ref.x + inventory_dialog_size.x * 98.5 / size_mesure.x, craft_selection_ref.y + inventory_dialog_size.y * 17.4 / size_mesure.y, selection_size, selection_size)
        }
        draw_image(crafted_item.type, craft_slot_ref.x + inventory_dialog_size.x * 98.5 / size_mesure.x, craft_slot_ref.y + inventory_dialog_size.y * 17.4 / size_mesure.y, entry_size, entry_size)
        if (crafted_item.amount != 0) {
            ctx.fillStyle = '#000'
            ctx.fillText(crafted_item.amount, craft_slot_ref.x + inventory_dialog_size.x * 98.5 / size_mesure.x + entry_step_x/12 * 5, craft_slot_ref.y + inventory_dialog_size.y * 17.4 / size_mesure.y + entry_step_y * 0.87, 34, 34)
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
        if (slot1_block.type == BLOCKS.air)
            return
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

            if (slot1.y == 4 || slot2.y == 4) {
                if (slot1.x == 4) {
                    for (let i = 0; i < 4; i++) {
                        if(this.inventory[4][i].type != BLOCKS.air)
                            this.inventory[4][i].amount--
                        if (this.inventory[4][i].amount == 0)
                            this.inventory[4][i].type = BLOCKS.air
                    }
                }
                const filler = {
                    type: BLOCKS.air,
                    amount: 0,
                }
                const crafted_item = process_recipe([
                    [this.inventory[4][0],  this.inventory[4][1],   filler],
                    [this.inventory[4][2],  this.inventory[4][3],   filler],
                    [filler,                filler,                 filler],
                ])

                this.inventory[4][4].type = crafted_item.type
                this.inventory[4][4].amount = crafted_item.amount
            }
            return
        }

        this.inventory[slot1.y][slot1.x] = slot2_block
        this.inventory[slot2.y][slot2.x] = slot1_block

        if (slot1.y == 4 || slot2.y == 4) {
            if (slot1.x == 4) {
                for (let i = 0; i < 4; i++) {
                    if(this.inventory[4][i].type != BLOCKS.air)
                        this.inventory[4][i].amount--
                    if (this.inventory[4][i].amount == 0)
                        this.inventory[4][i].type = BLOCKS.air
                }
            }
            const filler = {
                type: BLOCKS.air,
                amount: 0,
            }
            const crafted_item = process_recipe([
                [this.inventory[4][0],  this.inventory[4][1],   filler],
                [this.inventory[4][2],  this.inventory[4][3],   filler],
                [filler,                filler,                 filler],
            ])

            this.inventory[4][4].type = crafted_item.type
            this.inventory[4][4].amount = crafted_item.amount
        }
    }

    click_inventory(click) {
        const inventory_dialog_pos = new Cord(this.camera.offsetX + this.camera.tile_size / 2, this.camera.offsetY + this.camera.tile_size / 2)
        const inventory_dialog_size = new Cord(this.camera.camera_size - this.camera.tile_size, (this.camera.camera_size - this.camera.tile_size) * (750/800))

        if (!((click.x >= inventory_dialog_pos.x && click.x <= inventory_dialog_pos.x + inventory_dialog_size.x)
         && (click.y >= inventory_dialog_pos.y && click.y <= inventory_dialog_pos.y + inventory_dialog_size.y))) {
            this.is_inventory_visible = false
            return
        }

        const size_mesure = new Cord(313, 294)

        let inventory_selection_ref = inventory_dialog_pos.copy()

        inventory_selection_ref.x += inventory_dialog_size.x * 14.25 / size_mesure.x
        inventory_selection_ref.y += inventory_dialog_size.y * 148.5 / size_mesure.y

        const entry_step_x = inventory_dialog_size.x * 31.75 / size_mesure.x 
        const entry_step_y = inventory_dialog_size.y * 31.75 / size_mesure.y

        const entry_size = inventory_dialog_size.y * 26 / size_mesure.y

        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 9; x++) {
                if ((click.x >= inventory_selection_ref.x + entry_step_x * x && click.x <= inventory_selection_ref.x + entry_step_x * x + entry_size) &&
                    (click.y >= inventory_selection_ref.y + entry_step_y * y && click.y <= inventory_selection_ref.y + entry_step_y * y + entry_size)) {
                    if (x != 2) {
                        if (x < 2)
                            this.skin_rotation = true
                        else
                            this.skin_rotation = false
                    }
                    if (this.inventory_selected_slot.x == null) {
                        const block = this.inventory[y][x]
                        if (block.type == BLOCKS.air)
                            return
                        this.inventory_selected_slot.x = x
                        this.inventory_selected_slot.y = y
                        return
                    }

                    if (this.inventory_selected_slot.x == x && this.inventory_selected_slot.y == y) {
                        this.inventory_selected_slot.x = null
                        return
                    }

                    this.swap_slots(this.inventory_selected_slot, new Cord(x, y))
                    this.inventory_selected_slot.x = null
                    return
                }
            }
        }

        const hotbar_offsetY = inventory_selection_ref.y + inventory_dialog_size.y * (31.75 * 3 + 7.75)  / size_mesure.y
        for (let slot = 0; slot < 9; slot++) {
            if((click.x >= inventory_selection_ref.x + entry_step_x * slot && click.x <= inventory_selection_ref.x + entry_step_x * slot + entry_size) &&
                (click.y >= hotbar_offsetY && click.y <= hotbar_offsetY + entry_size)) {
                if (slot != 2) {
                    if (slot < 2)
                        this.skin_rotation = true
                    else
                        this.skin_rotation = false
                }
                if (this.inventory_selected_slot.x == null) {
                    const block = this.inventory[3][slot]
                    if (block.type == BLOCKS.air)
                        return
                    this.inventory_selected_slot.x = slot
                    this.inventory_selected_slot.y = 3
                    return
                }

                if (this.inventory_selected_slot.x == slot && this.inventory_selected_slot.y == 3) {
                    this.inventory_selected_slot.x = null
                    return
                }

                this.swap_slots(this.inventory_selected_slot, new Cord(slot, 3))
                this.inventory_selected_slot.x = null
                return
            }
        }

        const craft_slot_ref = new Cord(inventory_selection_ref.x + entry_step_x * 4.47125, inventory_dialog_pos.y + inventory_dialog_size.y * 48 / size_mesure.y)
        for (let x = 0; x < 2; x++) { 
            for (let y = 0; y < 2; y++) { 
                const slot = x + y * 2
                if((click.x >= craft_slot_ref.x + entry_step_x * x && click.x <= craft_slot_ref.x + entry_step_x * x + entry_step_x) &&
                    (click.y >= craft_slot_ref.y + entry_step_y * y && click.y <= craft_slot_ref.y + entry_step_y * y + entry_step_y)) {
                    this.skin_rotation = false
                    if (this.inventory_selected_slot.x == null) {
                        const block = this.inventory[4][slot]
                        if (block.type == BLOCKS.air)
                            return
                        this.inventory_selected_slot.x = slot
                        this.inventory_selected_slot.y = 4
                        return
                    }

                    if (this.inventory_selected_slot.x == slot && this.inventory_selected_slot.y == 4) {
                        this.inventory_selected_slot.x = null
                        return
                    }

                    this.swap_slots(this.inventory_selected_slot, new Cord(slot, 4))
                    this.inventory_selected_slot.x = null
                    return
                }
             }
        }

        if((click.x >= craft_slot_ref.x + inventory_dialog_size.x * 98.5 / size_mesure.x && click.x <= craft_slot_ref.x + inventory_dialog_size.x * 98.5 / size_mesure.x + entry_size) &&
           (click.y >= craft_slot_ref.y + inventory_dialog_size.y * 17.4 / size_mesure.y && click.y <= craft_slot_ref.y + inventory_dialog_size.y * 17.4 / size_mesure.y + entry_size)) {
            this.inventory_selected_slot.x = 4
            this.inventory_selected_slot.y = 4
            return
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
