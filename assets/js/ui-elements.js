"use strict"

import { canvas } from "./canvas.js"
import { Cord } from "./map.js"

/**
    * @enum
    */
export const ALIGN = {
    CENTER_HORIZONTAL: 'CENTER_HORIZONTAL',
}

export class View {
    constructor(size, position, align) {
        /** @type {Cord} */
        this.size = size

        /** @type {Cord} */
        this.relative_position = position 
        this.position = new Cord(0, 0)

        /** @type {ALIGN} */
        this.align = align

    }

    resize(father) {
        if (father == null)
            father = canvas
        if (this.align == null)
            return

        switch (this.align) {
            case ALIGN.CENTER_HORIZONTAL:
                this.position.x = father.size.x / 2 - this.size.x / 2
                break
        }
    }

    draw() {

    }
}

