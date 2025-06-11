import { canvas, ctx, notify_click, notify_resize, setInit, setUpdate } from './canvas.js'
import { Cord } from './map.js'
import { loadFont } from './fonts.js'

import LinearLayout from './ui/LinearLayout.js'
import TextView from './ui/TextView.js'
import { ALIGN } from './ui/View.js'
import ImageView from './ui/ImageView.js'
import { ORIENTATION } from './ui/View.js'
import Button from './ui/Button.js'
import { Color } from './ui/Color.js'

loadFont('Caskaydia')

const body = new LinearLayout({
    bgcolor: 'paleturquoise',
    size: new Cord(canvas.offsetWidth, canvas.offsetHeight),
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL]
})
notify_resize(body)
notify_click(body)

const worlds = ["casa", "Mega Mina"]

const init = () => {
    const camera_square_size = Math.min(canvas.offsetWidth, canvas.offsetHeight)
    const menu = new LinearLayout({
        bgcolor: '#444444bb',
        size: new Cord(
            camera_square_size - 10,
            camera_square_size - 10,
        ),
        position: new Cord(0, 0),
        align: ALIGN.CENTER_HORIZONTAL,
        gap: 8,
    })
    body.addView(menu)

    const header = new TextView({
        text: 'Mundos',
        textProperties: new TextView.TextViewProperties({
            font_size: 30,
        }),
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
        bgcolor: "#aaa",
        size: new Cord(
            menu.size.x,
            menu.size.y / 10,
        ),
        position: new Cord(0, 0),
        border: {
            wigth: 10,
            color: '#000'
        },
    })
    menu.addView(header)

    for (let world of worlds) {
        const world_label = new LinearLayout({
            bgcolor: '#aaa',
            position: new Cord(0, 0),
            orientation: ORIENTATION.HORIZONTAL,
            size: new Cord(
                menu.size.x - 20,
                menu.size.y / 10,
            ),
        })
        menu.addView(world_label)

        const thumbnail = new ImageView({
            size: new Cord(
                world_label.size.y,
                world_label.size.y,
            ),
            padding: 4,
        })
        world_label.addView(thumbnail)

        const name = new TextView({
            text: world,
            textProperties: new TextView.TextViewProperties({
                font_size: 18,
            }),
            align: ALIGN.CENTER_VERTICAL,
            padding: 4,
            position: new Cord(0, 0),
            size: new Cord(
                world_label.size.x - world_label.size.y * 2,
                world_label.size.y,
            ),
        })
        world_label.addView(name)

        const remove_btn = new Button({
            text: "Remove",
            size: new Cord(
                world_label.size.y,
                world_label.size.y,
            ),
            align: [ALIGN.CENTER_VERTICAL, ALIGN.CENTER_HORIZONTAL],
            bgcolor: new Color(255),
            bgcolor_onclick: '#999',
            onclick: (btn) => {
                btn.father.remove()
            },
        })
        world_label.addView(remove_btn)
    }
}

setInit(init)

const draw = () => {
    body.draw()
}

const update = (delta) => {
    body.update(delta)

    draw()
}

await setUpdate(update)
