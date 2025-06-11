import { canvas, ctx, notify_resize, setInit, setUpdate } from './canvas.js'
import { Cord } from './map.js'
import { loadFont } from './fonts.js'

import LinearLayout from './ui/LinearLayout.js'
import TextView from './ui/TextView.js'
import { ALIGN } from './ui/View.js'

await loadFont('Caskaydia')

const body = new LinearLayout({
    bgcolor: 'paleturquoise',
    size: new Cord(canvas.offsetWidth, canvas.offsetHeight),
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL]
})
notify_resize(body)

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

    const world_label = new LinearLayout({
        bgcolor: '#aaa',
        position: new Cord(0, 0),
        size: new Cord(
            menu.size.x - 20,
            menu.size.y / 10,
        ),
   })

    const label = new TextView({
        text: 'Hola',
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
        bgcolor: '#aaa',
        position: new Cord(0, 0),
        size: new Cord(
            menu.size.x - 20,
            menu.size.y / 10,
        ),
    })

    menu.addView(header)
    menu.addView(world_label)
    menu.addView(label)
}

setInit(init)

const update = () => {
    body.draw()
}

setUpdate(update)
