import Cookies from './js-cookie.js'
import { canvas, ctx, notify_resize, setUpload } from './canvas.js'
import { Cord } from './map.js'
import { loadFont } from './fonts.js'
import { ALIGN, LinearView, TextView } from './ui-elements.js'

await loadFont('Caskaydia')

const camera_square_size = Math.min(canvas.offsetWidth, canvas.offsetHeight)

const menu = new LinearView({
    bgcolor: '#444444bb',
    size: new Cord(
        camera_square_size - 10,
        camera_square_size - 10,
    ),
    position: new Cord(0, 0),
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
})
notify_resize(menu)

const header = new TextView({
    text: 'Mundos',
    textProperties: new TextView.TextViewProperties({
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
        font_size: 30,
    }),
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

const world1 = new TextView({
    text: 'World1',
    position: new Cord(0, 0),
    size: new Cord(
        menu.size.x,
        menu.size.y / 10,
    ),
})

menu.addView(header)
menu.addView(world1)

const upload = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.offsetWidth, canvas.offsetHeight)

    menu.draw()
}

setUpload(upload)
