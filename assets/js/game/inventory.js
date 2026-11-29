/**
    * @typedef {Object} GRAPHIC_InventoryEntry
    * @property {ImageView} type
    * @property {TextView} amount
    * @property {RelativeLayout} selected
    */

import { BLOCKS } from "../graphics/game_assets.js"
import ImageView from "../ui/ImageView.js"
import LinearLayout from "../ui/LinearLayout.js"
import { C_PERCENTAGE, C_pXRATIO, C_SUB, C_SUM, CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { Cord } from "../ui/measures/cord.js"
import { Cord4 } from "../ui/measures/cord4.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import TextView from "../ui/TextView.js"
import { ALIGN, ORIENTATION } from "../ui/View.js"

const MAX_STACK = 64
export const INVENTORY_SIZE = new Cord(8, 4)

export class InventoryEntry {
    #type; #amount;
    constructor(type, amount) {
        this.#type = type
        this.#amount = amount

        this.repr = new RelativeLayout({
            bgcolor: '#000000bb',
            size: new Cord(
                C_SUB(C_pXRATIO(1/8), 8),
                C_SUB(C_pXRATIO(1/8), 8),
            ),
            align: [ALIGN.RIGHT, ALIGN.BOTTOM],
            padding: 4,
            border: {
                color: 'transparent',
                width: 2,
            },
        })
        this.repr_type = new ImageView({
            src: type,
            size: new Cord(
                CONTAINER_REFERENCE.MATCH_PARENT,
                CONTAINER_REFERENCE.MATCH_PARENT,
            ),
            padding: 4,
        })
        this.repr.addView(this.repr_type)
        this.repr_amount = new TextView({
            text: type == BLOCKS.air?'':amount,
            textProperties: new TextView.TextViewProperties({
                font_size: 20,
                color: 'white',
            }),
            size: new Cord(
                CONTAINER_REFERENCE.WRAP_CONTENT,
                CONTAINER_REFERENCE.WRAP_CONTENT,
            ),
            padding: 2,
        })
        this.repr.addView(this.repr_amount)
    }

    set type(type) {
        this.#type = type
        this.repr_type.src = type
        if (type == BLOCKS.air)
            this.repr_amount.set_text('')
    }

    set amount(amount) {
        this.#amount = amount
        this.repr_amount.set_text(this.#type == BLOCKS.air?'':amount)
    }

    get type() { return this.#type }
    get amount() { return this.#amount }
}

export class Inventory {
    constructor() {
        /** @type {Array<Array<InventoryEntry>>} */
            this.data = []
        for (let y = 0; y < INVENTORY_SIZE.y; y++) {
            /** @type {Array<InventoryEntry>} */
                const row = []
            for (let x = 0; x < INVENTORY_SIZE.x; x++) {
                const entry = new InventoryEntry(BLOCKS.air, 0)
                row.push(entry)
            }
            this.data.push(row)
        }
        this.hotbar_data = this.data[INVENTORY_SIZE.y - 1]

        this.hotbar = new LinearLayout({
            bgcolor: '#999d',
            size: new Cord(
                C_PERCENTAGE(80),
                CONTAINER_REFERENCE.WRAP_CONTENT,
            ),
            position: new Cord(
                C_PERCENTAGE(10),
                C_SUB(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.WRAP_CONTENT, 10),
            ),
            orientation: ORIENTATION.HORIZONTAL,
            padding: new Cord4(8, 8, 0, 8),
            gap: 8,
        })

        this.main = new LinearLayout({
            bgcolor: '#eee',
            size: new Cord(
                C_SUM(C_PERCENTAGE(80), 16),
                CONTAINER_REFERENCE.WRAP_CONTENT,
            ),
            position: new Cord(
                C_SUB(C_PERCENTAGE(10), 8),
                C_PERCENTAGE(40),
            ),
            border: {
                color: '#999d',
                width: 3,
            },
            orientation: ORIENTATION.VERTICAL,
            padding: 8,
            gap: 4,
        })

        for (let y = 0; y < this.data.length - 1; y++) {
            const row = this.data[y]
            const row_repr = new LinearLayout({
                bgcolor: '#999d',
                size: new Cord(
                    CONTAINER_REFERENCE.MATCH_PARENT,
                    CONTAINER_REFERENCE.WRAP_CONTENT,
                ),
                orientation: ORIENTATION.HORIZONTAL,
                padding: new Cord4(8, 8, 0, 8),
                gap: 8,
            })
            for (let x = 0; x < row.length; x++) {
                const entry = row[x].repr
                row_repr.addView(entry)
            }
            this.main.addView(row_repr)
        }

        for (let i = 0; i < 8; i++) {
            const entry = this.hotbar_data[i].repr
            this.hotbar.addView(entry)
        }
    }

    /**
        * @param {any} item 
        */
    add_item(item) {
        let first_empty = null
        let first_uncomplete = null
        const hotbar = this.hotbar_data

        for (let x = 0; x < hotbar.length; x++) {
                const entry = hotbar[x]
                switch (entry.type) {
                    case BLOCKS.air:
                        if (first_empty == null)
                            first_empty = entry
                        break
                    case item:
                        if (entry.amount < MAX_STACK) {
                            entry.amount++
                            return true
                        }
                }
        }

        for (let y = 0; y < this.data.length - 1; y++) {
            const row = this.data[y]
            for (let x = 0; x < row.length; x++) {
                const entry = row[x]
                switch (entry.type) {
                    case BLOCKS.air:
                        if (first_empty == null)
                            first_empty = entry
                        break
                    case item:
                        if (entry.amount < MAX_STACK && first_uncomplete == null)
                            first_uncomplete = entry
                        break
                }
            }
        }

        if (first_uncomplete != null) {
            first_uncomplete.amount++
            return true
        }

        if (first_empty != null) {
            first_empty.type = item
            first_empty.amount++
            return true
        }

        return false
    }
}
