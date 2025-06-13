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
import { CONTAINER_REFERENCE } from './ui/AspectRation.js'

loadFont('Caskaydia')

const body = new LinearLayout({
    bgcolor: 'paleturquoise',
    size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
    padding: 5,
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
})
notify_resize(body)
// notify_click(body)

const init = () => {
    const menu = new LinearLayout({
        bgcolor: '#444444bb',
        size: new Cord(
            100,
            CONTAINER_REFERENCE.MATCH_PARENT,
        ),
    })
    body.addView(menu)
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
