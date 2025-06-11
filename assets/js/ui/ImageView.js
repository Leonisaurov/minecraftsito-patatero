"use strict"

import { draw_image } from "../canvas.js";
import { UI_GRAPHICS } from "../graphics.js";
import { Cord } from "../map.js";
import { View } from "./View.js";

class ImageView extends View {
    constructor({
        size, position = new Cord(0, 0), bgcolor, padding, border,
        img = UI_GRAPHICS.steve,
    }) {
        super({ size, position, bgcolor, padding, border })
        this.img = img
    }

    draw() {
        const move = super.draw()
        draw_image(this.img, this.position.x + this.padding.x, this.position.y + this.padding.y, this.size.x - this.padding.h * 2, this.size.y - this.padding.w * 2)
        return move
    }
}

export default ImageView;
