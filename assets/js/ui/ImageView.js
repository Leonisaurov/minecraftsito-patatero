"use strict"

import { ctx, draw_image } from "../canvas.js";
import { UI_GRAPHICS } from "../graphics.js";
import { Cord } from "../map.js";
import { View } from "./View.js";

class ImageView extends View {
    constructor({
        size, position = new Cord(0, 0), bgcolor, border,
        img = UI_GRAPHICS.steve,
    }) {
        super({ size, position, bgcolor, border })
        this.img = img
    }

    draw() {
        const move = super.draw()
        draw_image(this.img, this.position.x, this.position.y, this.size.x, this.size.y)
        return move
    }
}

export default ImageView;
