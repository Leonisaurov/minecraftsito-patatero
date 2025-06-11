import Cookies from './js-cookie.js'
import { canvas, ctx, setUpload } from './canvas.js'
import { Cord } from './map.js'
import { loadFont } from './fonts.js'

await loadFont('Caskaydia')

const menu = function(){
    const size = Math.min(canvas.offsetWidth, canvas.offsetHeight)
    return {
        size: new Cord(
            size,
            size,
        ),
        position: new Cord(
            canvas.offsetWidth / 2 - size / 2,
            0
        ),
    }
}()

const header = function() {
    const size = menu.size.y / 10
    return {
        size: new Cord(
            menu.size.x,
            size,
        ),
        position: menu.position,
    }
}()

const header_text = function() {
    const text = 'Mundos'
    const font = {
        size: header.size.x / 10,
        family: 'Caskaydia'
    }

    ctx.font = `${font.size}px ${font.family}`
    const measure = ctx.measureText(text)
    const size = new Cord(
        measure.width,
        measure.emHeightAscent,
    )

    return {
        text,
        font,
        size,
        position: new Cord(
            menu.position.x + header.size.x / 2 - size.x / 2,
            menu.position.y + header.size.y / 2 - size.y / 2
        ),
    }
}()

const upload = () => {
    ctx.fillStyle = 'paleturquoise'
    ctx.fillRect(0, 0, canvas.offsetWidth, canvas.offsetHeight)

    ctx.fillStyle = '#444444bb'
    ctx.fillRect(menu.position.x, menu.position.y, menu.size.x, menu.size.y)

    ctx.fillStyle = '#c6c6c6'
    ctx.fillRect(header.position.x, header.position.y, header.size.x, header.size.y)

    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.strokeRect(header.position.x, header.position.y, header.size.x, header.size.y)

    ctx.fillStyle = '#f00'
    ctx.fillRect(header_text.position.x, header_text.position.y, header_text.size.x, header_text.size.y)

    ctx.fillStyle = '#000'
    ctx.font = `${header_text.font.size}px ${header_text.font.family}`
    ctx.fillText(header_text.text, header_text.position.x, header_text.position.y + header_text.size.y)
}

setUpload(upload)
