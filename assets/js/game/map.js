import { BLOCKS } from "../graphics/game_assets.js";
import { Cord } from '../ui/measures/cord.js'

import { createNoise2D } from './simplex-noise.js';
import alea from './alea.js'
import { ORIENTATION, Struct, STRUCTS, Tree } from "./structs.js";
const prng = alea('sample-world')
const noise2D = createNoise2D(prng);

/**
 * `onSet(cord, block, origin)` es la costura explícita entre el mapa y la
 * persistencia. No se envuelve ni `get` ni `set_map`: cada escritura indica su
 * origen para que los observadores decidan qué registrar, sin banderas
 * reentrantes (una generación anidada dentro de `get` nunca es una edición).
 *
 * Orígenes: 'player' (incluye comandos), 'generate', 'mod' y 'hydrate'.
 */
export class Map {
    constructor(onSet = null) {
        this.cords = {}
        this.onSet = typeof onSet === 'function' ? onSet : null

        this.lastLeft = 0
        this.flatLeft = 0
        this.flatLevelLeft = 0

        this.lastRight = 0
        this.flatRight = 0
        this.flatLevelRight = 0
    }

    set_map(cord, block, origin = 'player') {
        const saved = this.cords[cord] = block
        this.onSet?.(cord, block, origin)
        return saved
    }

    /**
        * @param {STRUCTS} struct 
        * @param {Cord} pos 
        * @param {ORIENTATION} orientation 
        */
    draw_struct(struct, pos, orientation, origin = 'player') {
        const guide = new Struct(struct, orientation)
        while (true) {
            const [block, offset] = guide.get_block()
            if (block == null)
                break
            this.set_map(new Cord(pos.x + offset.x, pos.y + offset.y), block, origin)
        }
    }

    generate(cord) {
        const groundE = 9
        const rockE = 15
        const e = Math.round(((noise2D(cord.x / 50, 0) + 1) / 2) * 50)

        if (e < cord.y || cord.y < 0) 
            return this.set_map(cord, BLOCKS.air, 'generate')
        if (e == cord.y) {
            this.set_map(cord, BLOCKS.grass, 'generate')

            if (cord.x < this.lastLeft) {
                this.lastLeft = cord.x
                if (this.flatLevelLeft != e) {
                    this.flatLeft = 0
                    this.flatLevelLeft = e
                } else if (this.flatLeft > 5) {
                    this.flatLeft = 0
                    this.draw_struct(Tree, cord, ORIENTATION.LEFT, 'generate')
                }
                this.flatLeft++
            } else if (cord.x > this.lastRight) {
                this.lastRight = cord.x
                if (this.flatLevelRight != e) {
                    this.flatRight = 0
                    this.flatLevelRight = e
                } else if (this.flatRight > 5) {
                    this.flatRight = 0
                    this.draw_struct(Tree, cord, ORIENTATION.RIGHT, 'generate')
                }
                this.flatRight++
            }
            return BLOCKS.grass
        }
        if (e - groundE < cord.y)
            return this.set_map(cord, BLOCKS.tierra, 'generate')
        if (e - groundE - rockE < cord.y)
            return this.set_map(cord, BLOCKS.cobblestone, 'generate')
        return this.set_map(cord, BLOCKS.command, 'generate')
    }

    get(cord) {
        let block = this.cords[cord]

        if (block != undefined) {
            return block
        }
        return this.generate(cord);
    }
}
