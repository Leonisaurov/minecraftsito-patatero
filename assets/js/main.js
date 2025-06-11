import Cookies from './js-cookie.js'
import { canvas, ctx, notify_resize, setUpload } from './canvas.js'
import { Cord } from './map.js'
import { loadFont } from './fonts.js'
import { ALIGN, LinearView, TextView, View } from './ui-elements.js'

await loadFont('Caskaydia')

// const header_text = function() {
//     const text = 'Mundos'
//     const font = {
//         size: header.size.y / 2,
//         family: 'Caskaydia'
//     }
//
//     ctx.font = `${font.size}px ${font.family}`
//     const measure = ctx.measureText(text)
//     const size = new Cord(
//         measure.width,
//         measure.emHeightAscent,
//     )
//
//     return {
//         text,
//         font,
//         size,
//         position: new Cord(
//             menu.position.x + header.size.x / 2 - size.x / 2,
//             menu.position.y + header.size.y / 2 - size.y / 2
//         ),
//     }
// }()
//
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
    text: 'Hola',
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

const upload = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.offsetWidth, canvas.offsetHeight)

    menu.draw()
    //
    // ctx.fillStyle = '#444444bb'
    // ctx.fillRect(menu.position.x, menu.position.y, menu.size.x, menu.size.y)
    //
    // ctx.fillStyle = '#c6c6c6'
    // ctx.fillRect(header.position.x, header.position.y, header.size.x, header.size.y)
    //
    // ctx.strokeStyle = '#000'
    // ctx.lineWidth = 2
    // ctx.strokeRect(header.position.x, header.position.y, header.size.x, header.size.y)
    //
    // ctx.fillStyle = '#f00'
    // ctx.fillRect(header_text.position.x, header_text.position.y, header_text.size.x, header_text.size.y)
    //
    // ctx.fillStyle = '#000'
    // ctx.font = `${header_text.font.size}px ${header_text.font.family}`
    // ctx.fillText(header_text.text, header_text.position.x, header_text.position.y + header_text.size.y)
}

setUpload(upload)
