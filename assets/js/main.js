import { canvas, ctx, notify_click, notify_resize, setInit, setUpdate } from './canvas.js'
import { Cord } from "./ui/measures/cord.js";
import { loadFont } from './graphics/fonts.js'

import LinearLayout from './ui/LinearLayout.js'
import { ALIGN } from './ui/View.js'
import ImageView from './ui/ImageView.js'
import { ORIENTATION } from './ui/View.js'
import Button from './ui/Button.js'
import { CONTAINER_REFERENCE } from './ui/measures/AspectRation.js'
import { BLOCKS, dry, UI_GRAPHICS } from './graphics/game_assets.js';
import { Cord4 } from './ui/measures/cord4.js';

loadFont('Caskaydia')
// TODO: No se

const ui = new LinearLayout({
    size: new Cord(
        CONTAINER_REFERENCE.MATCH_PARENT,
        CONTAINER_REFERENCE.MATCH_PARENT,
    ),
    padding: 5,
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
    orientation: ORIENTATION.HORIZONTAL,
})
notify_resize(ui)
notify_click(ui)

const close_btn_i = dry('close-button')
const init = () => {
    const menu = new LinearLayout({
        bgcolor: '#c6c6c6',
        size: new Cord(
            CONTAINER_REFERENCE.WRAP_CONTENT,
            CONTAINER_REFERENCE.WRAP_CONTENT,
        ),
        orientation: ORIENTATION.VERTICAL,
    })
    ui.addView(menu)

    const toolbar = new LinearLayout({
        bgcolor: '#a6a6a6',
        size: new Cord(
            CONTAINER_REFERENCE.MATCH_PARENT,
            CONTAINER_REFERENCE.WRAP_CONTENT,
        ),
        align: [ALIGN.RIGHT],
        padding: 4,
    })
    menu.addView(toolbar)

    const close_btn = new ImageView({
        src: close_btn_i,
        size: new Cord(
            30,
            30,
        ),
        on_click: _ => {
            menu.remove()
        },
    })
    toolbar.addView(close_btn)

    const player_view = new ImageView({
        img: UI_GRAPHICS.steve,
        size: new Cord(
            60,
            60,
        ),
    })
    menu.addView(player_view)

    const inventory = new LinearLayout({
        bgcolor: '#d0d0d0',
        size: new Cord(
            CONTAINER_REFERENCE.WRAP_CONTENT,
            CONTAINER_REFERENCE.WRAP_CONTENT,
        ),
        padding: 6,
    })
    menu.addView(inventory)

    for (let y = 0; y < 4; y++) {
        const inventory_row = new LinearLayout({
            // bgcolor: '#a0a0a0',
            size: new Cord(
                CONTAINER_REFERENCE.WRAP_CONTENT,
                CONTAINER_REFERENCE.WRAP_CONTENT,
            ),
            orientation: ORIENTATION.HORIZONTAL,
            padding: new Cord4(
                1, 0, 1, y == 2?8:2,
            ),
            gap: 2,
        })
        inventory.addView(inventory_row)

        for (let x = 0; x < 9; x++) {
            const inventory_item = new ImageView({
                src: BLOCKS.air,
                bgcolor: '#b6b6b6',
                size: new Cord(
                    30,
                    30
                ),
            })
            inventory_row.addView(inventory_item)
        }
    }
}

setInit(init)

const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // ui.draw()
}

const update = (delta) => {
    // ui.update(delta)

    draw()
}

await setUpdate(update)
