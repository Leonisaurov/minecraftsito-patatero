"use strict"

/** HUD de supervivencia: 10 corazones + 10 muslos dibujados en canvas. */
import { ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js"
import { View, VISIBILITY } from "./View.js"

const HEART = [
    '.##...##.',
    '#########',
    '#########',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....',
    '.........',
]

const FOOD = [
    '..#####..',
    '.#######.',
    '##.###.##',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '..#####..',
    '.........',
]

const BUBBLE = [
    '...##...',
    '..#..#..',
    '.#....#.',
    '.#....#.',
    '.#....#.',
    '.#....#.',
    '..#..#..',
    '...##...',
    '.........',
]

// Los iconos se rasterizan UNA VEZ. Antes cada frame hacía 950 fillRect
// (20 iconos × ~47 píxeles); ahora son 20 drawImage de 9×9, píxel idéntico.
const SPRITES = new Map()
function spritesFor(grid, full, empty) {
    let set = SPRITES.get(grid)
    if (!set) {
        const make = color => {
            const canvas = document.createElement('canvas')
            canvas.width = 9
            canvas.height = 9
            const g = canvas.getContext('2d')
            g.fillStyle = color
            for (let row = 0; row < grid.length; row++)
                for (let col = 0; col < grid[row].length; col++)
                    if (grid[row][col] === '#')
                        g.fillRect(col, row, 1, 1)
            return canvas
        }
        const half = document.createElement('canvas')
        half.width = 9
        half.height = 9
        const g = half.getContext('2d')
        for (let row = 0; row < grid.length; row++)
            for (let col = 0; col < grid[row].length; col++) {
                if (grid[row][col] !== '#')
                    continue
                g.fillStyle = col >= 5 ? empty : full
                g.fillRect(col, row, 1, 1)
            }
        set = { full: make(full), empty: make(empty), half }
        SPRITES.set(grid, set)
    }
    return set
}

function drawIcon(set, ox, oy, value) {
    const sprite = value >= 2 ? set.full : value === 1 ? set.half : set.empty
    ctx.drawImage(sprite, ox, oy)
}

export class SurvivalHud extends View {
    constructor({ survival } = {}) {
        super({
            size: new Cord(108, 33),
            position: new Cord(10, 10),
            visibility: VISIBILITY.GONE,
        })
        this.survival = survival
        this.values = { mode: 'survival', health: 20, hunger: 20 }
    }

    setValues(values) {
        this.values = values ?? this.values
        this.visibility = this.values.mode === 'survival'
            ? VISIBILITY.VISIBLE : VISIBILITY.GONE
    }

    // El HUD no roba clics del mundo ni de los menús.
    click() { return false }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const x = this.position.x
        const y = this.position.y
        const hearts = spritesFor(HEART, '#d63232', '#4a1c1c')
        const food = spritesFor(FOOD, '#b57b32', '#46311a')
        const bubbles = spritesFor(BUBBLE, '#9fe6ff', '#1d3b4a')
        for (let i = 0; i < 10; i++) {
            drawIcon(hearts, x + i * 10, y, this.values.health - i * 2)
            drawIcon(food, x + i * 10, y + 11, this.values.hunger - i * 2)
            if (this.values.oxygen != null && this.values.oxygen < 15)
                drawIcon(bubbles, x + i * 10, y + 22, this.values.oxygen - i * 2)
        }
    }
}

export default SurvivalHud
