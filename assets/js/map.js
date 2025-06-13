import { BLOCKS } from "./graphics.js";
import { set_device } from "./controls.js";

const cord_pattern = /^(-?\d+):(-?\d+)$/

export class Cord {
    #x;
    #offset_x;
    #y;
    #offset_y;

    constructor(x, y) {
        if (!(x == null && x == undefined)) {
            if (typeof x == 'number') {
                this.#x = x
            } else if (typeof x == 'string') {
                this.#x = parseInt(x)
            } else if (typeof x == 'symbol') {
                this.#x = x
                this.#offset_x = 0
                this.size = new Cord(0, 0)
                this.container = new Cord(0, 0)
            }
        } else
            this.#x = null

        if (!(y == null && y == undefined)) {
            if (typeof y == 'number') {
                this.#y = y
            } else if (typeof y == 'string') {
                this.#y = parseInt(y)
            } else if (typeof y == 'symbol') {
                this.#y = y
                this.#offset_y = 0
                if (!this.size) {
                    this.size = new Cord(0, 0)
                    this.container = new Cord(0, 0)
                }
            }
        } else
            this.#y = null
    }

    /**
        * @param {Cord} size 
        * @param {Cord} container
        */
    resize(size, container) {
        this.size = size.copy()
        this.container = container.copy()
        console.log(this.container)
    }

    get x() {
        switch (this.#x) {
            case CONTAINER_REFERENCE.WRAP_CONTENT:
                return this.size.x + this.#offset_x
            case CONTAINER_REFERENCE.MATCH_PARENT:
                console.log("MATCH")
                console.log("CONTAINER: ", this.container)
                console.log("OFFSET: ", this.#offset_x)
                return this.container.x + this.#offset_x
        }
        if (this.#offset_x)
            return this.#x + this.#offset_x
        return this.#x
    }

    set x(value) {
        this.#x = value
    }

    set y(value) {
        this.#y = value
    }

    get y() {
        switch (this.#y) {
            case CONTAINER_REFERENCE.WRAP_CONTENT:
                return this.size.y + this.#offset_y
            case CONTAINER_REFERENCE.MATCH_PARENT:
                return this.container.y + this.#offset_y
        }

        if (this.#offset_y)
            return this.#y + this.#offset_y
        return this.#y
    }

    get 0() {
        return this.x
    }

    get 1() {
        return this.y
    }

    copy() {
        const new_cord = new Cord(this.#x, this.#y)
        new_cord.#offset_x = this.#offset_x
        new_cord.#offset_y = this.#offset_y
        return new_cord
    }

    add(cord) {
        this.#offset_x += cord.x
        this.#offset_y += cord.y

        return this
    }

    toAdd(cord) {
        const new_cord = this.copy()
        return new_cord.add(cord)
    }

    toString() {
        return `${this.#x + this.#offset_x}:${this.#y + this.#offset_y}`
    }
}

import { createNoise2D } from './simplex-noise.js';
import alea from './alea.js'
import { ORIENTATION, Struct, STRUCTS, Tree } from "./structs.js";
import { CONTAINER_REFERENCE } from "./ui/AspectRation.js";
const prng = alea('sample-world')
const noise2D = createNoise2D(prng);

export class Map {
    constructor() {
        this.cords = {}

        this.lastLeft = 0
        this.flatLeft = 0
        this.flatLevelLeft = 0

        this.lastRight = 0
        this.flatRight = 0
        this.flatLevelRight = 0
    }

    set_map(cord, block) {
        return this.cords[cord] = block
    }

    /**
        * @param {STRUCTS} struct 
        * @param {Cord} pos 
        * @param {ORIENTATION} orientation 
        */
    draw_struct(struct, pos, orientation) {
        const guide = new Struct(struct, orientation)
        while (true) {
            const [block, offset] = guide.get_block()
            if (block == null)
                break
            this.set_map(new Cord(pos.x + offset.x, pos.y + offset.y), block)
        }
    }

    generate(cord) {
        const groundE = 9
        const rockE = 15
        const e = Math.round(((noise2D(cord.x / 50, 0) + 1) / 2) * 50)

        if (e < cord.y || cord.y < 0) 
            return this.set_map(cord, BLOCKS.air)
        if (e == cord.y) {
            this.set_map(cord, BLOCKS.grass)

            if (cord.x < this.lastLeft) {
                this.lastLeft = cord.x
                if (this.flatLevelLeft != e) {
                    this.flatLeft = 0
                    this.flatLevelLeft = e
                } else if (this.flatLeft > 5) {
                    this.flatLeft = 0
                    this.draw_struct(Tree, cord, ORIENTATION.LEFT)
                }
                this.flatLeft++
            } else if (cord.x > this.lastRight) {
                this.lastRight = cord.x
                if (this.flatLevelRight != e) {
                    this.flatRight = 0
                    this.flatLevelRight = e
                } else if (this.flatRight > 5) {
                    this.flatRight = 0
                    this.draw_struct(Tree, cord, ORIENTATION.RIGHT)
                }
                this.flatRight++
            }
            return BLOCKS.grass
        }
        if (e - groundE < cord.y)
            return this.set_map(cord, BLOCKS.tierra)
        if (e - groundE - rockE < cord.y)
            return this.set_map(cord, BLOCKS.cobblestone)
        return this.set_map(cord, BLOCKS.command)
    }

    get(cord) {
        let block = this.cords[cord]

        if (block != undefined) {
            return block
        }
        return this.generate(cord);
    }
}
