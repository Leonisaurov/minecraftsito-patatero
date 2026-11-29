"use strict"

import { ctx, draw_image } from "../canvas.js";
import { UI_GRAPHICS } from "../graphics/game_assets.js";
import { Cord } from "./measures/cord.js";
import { View } from "./View.js";

export class ImageView extends View {
    constructor({
        size = Cord.wrap(), position, bgcolor, padding, border,
        src = UI_GRAPHICS.steve, on_click, flipX = false,
    }) {
        super({ size, position, bgcolor, padding, border, on_click })
        this.src = src
        this.flipX = flipX
        this.used_size = new Cord(src.img.naturalWidth, src.img.naturalHeight)
    }

    draw() {
        const move = super.draw()
        const x = this.position.x + this.padding.x
        const y = this.position.y + this.padding.y
        const w = this.size.x - this.padding.h * 2
        const h = this.size.y - this.padding.w * 2
        if (this.flipX) {
            ctx.save()
            ctx.translate(x + w / 2, 0)
            ctx.scale(-1, 1)
            ctx.translate(-(x + w / 2), 0)
        }
        draw_image(this.src, x, y, w, h)
        if (this.flipX)
            ctx.restore()
        return move
    }
}

export default ImageView;
