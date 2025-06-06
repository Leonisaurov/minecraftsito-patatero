"use strict"
import { ctx, draw_image, notify_click } from "./canvas.js"

export class UI {
    constructor() {
        this.btns = []
        notify_click(this)
    }

    addButton(txt, position, size, action) {
        this.btns.push({ txt, position, size, action })
    }

    draw(showUI) {
        this.btns.forEach(btn => {
            if (!showUI && !btn.txt.always)
                return
            if (btn.txt.image != undefined) {
                const agle = (btn.txt.rotate || 0) * Math.PI / 180

                ctx.save()
                ctx.translate(btn.position.x + btn.size.x / 2, btn.position.y + btn.size.y / 2)
                ctx.rotate(agle)

                ctx.translate(-btn.size.x / 2, -btn.size.y / 2)

                draw_image(btn.txt.image, 0, 0, btn.size.x, btn.size.y)

                ctx.restore()
                return
            }
            ctx.fillStyle = '#bbbbbbbb'
            ctx.fillRect(btn.position.x, btn.position.y, btn.size.x, btn.size.y)

            ctx.fillStyle = '#000000'
            ctx.font = btn.txt.size + 'px sans-serif'
            ctx.fillText(btn.txt.content, btn.position.x + btn.size.x / 5, btn.position.y + btn.size.y / 7 * 5, btn.size.x, btn.size.y)
        })
    }

    click(click) {
        this.btns.forEach(btn => {
            if ((click.x >= btn.position.x && click.x <= btn.position.x + btn.size.x) &&
                (click.y >= btn.position.y && click.y <= btn.position.y + btn.size.y))
                btn.action(click)
        })
    }
}
