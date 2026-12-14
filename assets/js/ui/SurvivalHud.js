"use strict"

/** HUD de supervivencia: 10 corazones + 10 muslos dibujados en canvas. */
import { ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js"
import { hudMetrics } from "./measures/hud.js"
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

function drawIcon(set, ox, oy, size, value) {
    const sprite = value >= 2 ? set.full : value === 1 ? set.half : set.empty
    ctx.drawImage(sprite, ox, oy, size, size)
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
        this.icon = 9
        this.step = 10
        this.gapY = 2
    }

    /**
     * La escala del HUD sigue a la tesela del mundo (Q-V5-003): iconos de
     * 12..22 px en vez de 9 px fijos, con el margen recortado a la pantalla.
     * `survival.installHud` llama a `camera.resize` tras montarlo, así que este
     * resize se aplica nada más entrar en partida y en cada cambio de tamaño.
     */
    resize(father) {
        const m = hudMetrics()
        // Q-V5-023: en vertical la cámara se aleja (tile ≈ 56 px) y el factor
        // de tesela dejaba corazones de 12 px. Suelo y techo en PÍXELES:
        // 16..30 px, con la misma proporción entre corazón, muslo y burbuja.
        const icon = Math.max(16, Math.min(30, Math.round(m.tile * 0.30)))
        this.icon = icon
        this.step = icon + Math.max(1, Math.round(icon * 0.12))
        this.gapY = Math.max(1, Math.round(icon * 0.12))
        this.defined_size = new Cord(
            9 * this.step + icon,
            3 * icon + 2 * this.gapY,
        )
        // Si la build integrada ya retiró las insignias, el HUD va a la esquina.
        // Mientras sigan presentes (hay worktrees que aún las sirven), en
        // pantallas estrechas se baja lo justo para que la fila no quede tapada.
        let badgeSpace = 0
        try {
            const badge = document.querySelector('.test-badge')
            if (badge && m.w < 600) {
                const st = getComputedStyle(badge)
                if (st.display !== 'none' && st.visibility !== 'hidden')
                    badgeSpace = 46
            }
        } catch {}
        this.defined_position = new Cord(m.margin, m.margin + badgeSpace)
        super.resize(father)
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
        const s = this.icon
        const step = this.step
        const rowStep = s + this.gapY
        const hearts = spritesFor(HEART, '#d63232', '#4a1c1c')
        const food = spritesFor(FOOD, '#b57b32', '#46311a')
        const bubbles = spritesFor(BUBBLE, '#9fe6ff', '#1d3b4a')
        // Los sprites son pixel-art de 9×9: al escalarlos queremos píxeles
        // duros, no un degradado borroso.
        ctx.save()
        ctx.imageSmoothingEnabled = false
        for (let i = 0; i < 10; i++) {
            drawIcon(hearts, x + i * step, y, s, this.values.health - i * 2)
            drawIcon(food, x + i * step, y + rowStep, s, this.values.hunger - i * 2)
            if (this.values.oxygen != null && this.values.oxygen < 15)
                drawIcon(bubbles, x + i * step, y + rowStep * 2, s, this.values.oxygen - i * 2)
        }
        ctx.restore()
    }
}

export default SurvivalHud
