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
        // Sin imagen no hay nada que blitear: draw_image ya lo ignoraba, pero
        // aún se hacían save/translate/scale/restore por cada ranura vacía.
        const source = this.src?.img ?? this.src
        if (!source || !source.width || !source.height)
            return move
        const x = this.position.x + this.padding.x
        const y = this.position.y + this.padding.y
        // Cord4: x=izquierda, y=arriba, h=derecha, w=abajo.
        const w = this.size.x - this.padding.x - this.padding.h
        const h = this.size.y - this.padding.y - this.padding.w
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
