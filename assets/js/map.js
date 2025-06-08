import blocks from "./blocks.js";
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
const prng = new alea('sample-world')()
const noise2D = createNoise2D(prng);

export class Map {
    constructor() {
        this.cords = {}
    }

    set_map(cord, block) {
        return this.cords[cord] = block
    }

    generate(cord) {
        const groundE = 9
        const rockE = 15
        const e = Math.round(((noise2D(cord.x / 50, 0) + 1) / 2) * 50)

        if (e < cord.y || cord.y < 0) 
            return this.set_map(cord, blocks.air)
        if (e == cord.y)
            return this.set_map(cord, blocks.grass)
        if (e - groundE < cord.y)
            return this.set_map(cord, blocks.tierra)
        if (e - groundE - rockE < cord.y)
            return this.set_map(cord, blocks.cobblestone)
        return this.set_map(cord, blocks.command)
    }

    get(cord) {
        let block = this.cords[cord]

        if (block != undefined) {
            return block
        }
        return this.generate(cord);
    }
}
