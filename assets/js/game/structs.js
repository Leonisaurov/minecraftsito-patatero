import { BLOCKS } from "../graphics/game_assets.js";
import { Cord } from "../ui/measures/cord.js";

/**
    * @enum
    */
export const ORIENTATION = {
    LEFT: -1,
    RIGHT: 1,
}

export class Struct {
    /**
        * @param {Array<Array<BLOCKS>>} grid
        * @param {ORIENTATION} orientation 
        */
    constructor(grid, orientation) {
        this.orientation = orientation
        this.grid = grid
        this.struct_size = new Cord(grid[0].length, grid.length)
        this.cursor = new Cord(0, 0)
    }

    /** @param {Cord} cord  */
    get_block() {
        if (this.cursor.x >= this.struct_size.x) {
            this.cursor.y++
            this.cursor.x = 0
        }
        if (this.cursor.y >= this.struct_size.y)
            return [null, null]

        const x = this.cursor.x
        const y = this.cursor.y

        const block = this.grid[y][x] || BLOCKS.air
        const offset = this.cursor.copy()

        offset.y = this.struct_size.y - offset.y
        if (this.orientation == ORIENTATION.LEFT) {
            offset.x = -offset.x - 1
        }

        this.cursor.x++
        return [block, offset]
    }
}

export const Tree = [
    [0,             0,              BLOCKS.hojas,   0,              0],
    [0,             BLOCKS.hojas,   BLOCKS.hojas,   BLOCKS.hojas,   0],
    [0,             BLOCKS.hojas,   BLOCKS.tronco,  BLOCKS.hojas,   0],
    [BLOCKS.hojas,  BLOCKS.hojas,   BLOCKS.tronco,  BLOCKS.hojas,   BLOCKS.hojas],
    [0,             0,              BLOCKS.tronco,  0,              0],
];

/**
    * @enum
    */
export const STRUCTS = {
    Tree: Tree
}
