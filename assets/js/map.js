import { BLOCKS } from "./graphics.js";
import { set_device } from "./controls.js";

const cord_pattern = /^(-?\d+):(-?\d+)$/

export class Cord {
    constructor(x, y) {
        this.x = (x == null?null:parseInt(x))
        this.y = (y == null?null:parseInt(y))
    }

    get 0() {
        return this.x
    }

    get 1() {
        return this.y
    }

    copy() {
        return new Cord(this.x, this.y)
    }

    add(cord) {
        this.x += cord.x;
        this.y += cord.y;

        return this
    }

    toAdd(cord) {
        const new_cord = this.copy()
        return new_cord.add(cord)
    }

    sub(cord) {
        this.x -= cord.x;
        this.y -= cord.y;
    }

    equals(cord) {
        return this.x == cord.x && this.y == cord.y
    }

    static from(repr) {
        let [_, x, y] = cord_pattern.exec(repr)
        if (x && y)
            return new Cord(x, y)
    }

    toString() {
        return `${this.x}:${this.y}`
    }
}

import { createNoise2D } from './simplex-noise.js';
import alea from './alea.js'
import { ORIENTATION, Struct, STRUCTS, Tree } from "./structs.js";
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
