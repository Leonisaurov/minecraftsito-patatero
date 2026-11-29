"use strict"

import { draw_image } from "../canvas.js";
import { UI_GRAPHICS } from "../graphics/game_assets.js";
import { Cord } from "./measures/cord.js";
import { View } from "./View.js";

export class ImageView extends View {
    constructor({
        size = Cord.wrap(), position, bgcolor, padding, border,
        src = UI_GRAPHICS.steve, on_click,
    }) {
        super({ size, position, bgcolor, padding, border, on_click })
        this.src = src
        this.used_size = new Cord(src.img.naturalWidth, src.img.naturalHeight)
    }

    draw() {
        const move = super.draw()
        draw_image(this.src, this.position.x + this.padding.x, this.position.y + this.padding.y, this.size.x - this.padding.h * 2, this.size.y - this.padding.w * 2)
        return move
    }
}

export default ImageView;
