"use strict"

/**
 * Iluminación 2D por teselas (etapa III, frente C).
 *
 * Canvas offscreen del tamaño del viewport (en espacio de rejilla) que se
 * recomputa SOLO al invalidarse: cambio de bloque (map.onSet encadenado,
 * patrón edits.js), cambio de franja horaria (banda de 1000 ticks), resize
 * o salto de ventana al cruzar una tesela. Entre recomputes, `draw()` es un
 * único drawImage: coste por frame ≈ 0.
 *
 * Nivel por tesela (0..1):
 *   ambiente(hora) × factor de profundidad + emisores (máx, no suma)
 * - ambiente: día 1.0 → atardecer 0.7 → noche 0.45 (mínimo legible, nunca
 *   negro). Sin hora conocida se asume día.
 * - profundidad: bajo `heightAt(x)` oscurece hasta ×0.5 (de noche en
 *   cueva ≈ 0.22, el «hasta 0.25» del contrato).
 * - emisores: bloques con registro de luz. Core: `antorcha` radio 4.
 *   Mods: `api.registerLightBlock(id, radius)` de A — se consume de forma
 *   defensiva desde `getRegistries()` (`lightBlocks`/`lights`/`light`, cada
 *   entrada número-radio o `{radius}`) porque esa API la añade A en otra
 *   rama; sin ella mandan los defaults core. Caída lineal con la distancia.
 *
 * Dibujo: capa oscura `rgba` por nivel tras terreno+entidades y antes de
 * la UI (seam en camera.js → `shell.lighting.draw(camera)`).
 */
import { ctx, normalize } from '../canvas.js'
import { idOf } from './blocks.js'
import { getRegistries } from '../mods/api.js'

const CORE_LIGHTS = Object.freeze({ antorcha: 4 })
const HOUR_BAND = 1000
const DARK = '4,6,20'
const MAX_DARK_ALPHA = 0.72

const AMBIENT_STOPS = [
    [0, 1], [10000, 1], [12000, 0.7], [13000, 0.45], [23000, 0.45], [24000, 1],
]

export function ambientAt(time) {
    const t = Number(time)
    if (!Number.isFinite(t)) return 1
    const v = Math.min(24000, Math.max(0, t))
    for (let i = 1; i < AMBIENT_STOPS.length; i++) {
        const [t1, a1] = AMBIENT_STOPS[i]
        if (v <= t1) {
            const [t0, a0] = AMBIENT_STOPS[i - 1]
            return a0 + (a1 - a0) * (t1 === t0 ? 0 : (v - t0) / (t1 - t0))
        }
    }
    return 1
}

function registryLights(extra = {}) {
    const out = { ...CORE_LIGHTS, ...extra }
    try {
        const reg = getRegistries() ?? {}
        for (const key of ['lightBlocks', 'lights', 'light']) {
            const table = reg[key]
            if (!table) continue
            const entries = typeof table.entries === 'function'
                ? [...table.entries()] : Object.entries(table)
            for (const [id, def] of entries) {
                const radius = typeof def === 'number' ? def : Number(def?.radius ?? def?.range)
                if (typeof id === 'string' && Number.isFinite(radius) && radius > 0)
                    out[id] = radius
            }
        }
    } catch {}
    return out
}

export function installLighting(options = {}) {
    const { map, camera } = options
    if (!map || !camera) throw new TypeError('installLighting necesita map y camera')
    const lights = registryLights(options.lights ?? {})

    let canvas = null
    let g = null
    try {
        canvas = globalThis.document?.createElement('canvas') ?? null
        g = canvas?.getContext('2d') ?? null
    } catch { canvas = null; g = null }

    let dirty = true
    let lastBand = null
    let lastRx = null
    let lastRy = null
    let lastSize = 0
    let lastCols = 0
    let lastRows = 0
    let levels = []
    let sky = new Uint8Array(0)
    let gridW = 0
    let gridH = 0
    let cells = 0
    let emitters = []
    const stats = { recomputes: 0, lastMs: 0, tiles: 0, emitters: 0 }

    const getTime = () => {
        try {
            const v = typeof options.getTime === 'function' ? options.getTime()
                : globalThis.__game?.shell?.time?.value
            return Number.isFinite(Number(v)) ? Number(v) : 0
        } catch { return 0 }
    }

    // Nivel base (sin emisores) de una tesela del mundo.
    const baseLevel = (x, y, ambient) => {
        const depth = map.heightAt(x) - y
        if (depth <= 0) return ambient
        return ambient * Math.max(0.5, 1 - depth * 0.1)
    }

    // Nivel con emisores conocidos (lista ya recogida de la ventana).
    const withEmitters = (x, y, base) => {
        let level = base
        for (const e of emitters) {
            const dx = x - e.x, dy = y - e.y
            const dist = Math.hypot(dx, dy)
            if (dist > e.radius) continue
            const lit = 1 - dist / (e.radius + 1)
            if (lit > level) level = lit
        }
        return Math.min(1, Math.max(0.12, level))
    }

    // Nivel puntual (sonda/tests): busca emisores en la caja radio alrededor.
    const levelAt = (x, y) => {
        const xi = Math.round(x), yi = Math.round(y)
        let level = baseLevel(xi, yi, ambientAt(getTime()))
        for (const [id, radius] of Object.entries(lights)) {
            const r = Math.ceil(radius)
            for (let bx = xi - r; bx <= xi + r; bx++)
                for (let by = yi - r; by <= yi + r; by++) {
                    if (map.getXY(bx, by) == null) continue
                    if (idOf(map.getXY(bx, by)) !== id) continue
                    const dist = Math.hypot(xi - bx, yi - by)
                    if (dist <= radius)
                        level = Math.max(level, 1 - dist / (radius + 1))
                }
        }
        return Math.min(1, Math.max(0.12, level))
    }

    // Encadenar onSet (patrón edits.js): cualquier bloque invalida la luz.
    const prevOnSet = typeof map.onSet === 'function' ? map.onSet : null
    map.onSet = (cord, block, origin) => {
        dirty = true
        if (prevOnSet) return prevOnSet(cord, block, origin)
        return undefined
    }

    function recompute() {
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now())
        const cols = camera.cols ?? camera.tiles ?? 7
        const rows = camera.rows ?? camera.tiles ?? 7
        const offX = camera.tile_offset_x ?? camera.tile_offset ?? 0
        const offY = camera.tile_offset ?? 0
        gridW = cols + 2 // gx ∈ [-1, cols]
        gridH = rows + 2
        cells = gridW * gridH
        const rx = Math.floor(camera.position.x)
        const ry = Math.floor(camera.position.y)
        const ambient = ambientAt(getTime())
        const radiusTable = registryLights(options.lights ?? {})
        Object.assign(lights, radiusTable)

        // 1) Recoger emisores de la ventana visible (una pasada getXY).
        emitters = []
        for (let gy = -1; gy <= rows; gy++)
            for (let gx = -1; gx <= cols; gx++) {
                const bx = rx + gx - offX
                const by = ry - gy + offY
                const id = idOf(map.getXY(bx, by))
                const radius = id != null ? radiusTable[id] : undefined
                if (radius != null)
                    emitters.push({ x: bx, y: by, radius })
            }

        // 2) Niveles por celda de rejilla. `sky[i]` marca el aire abierto por
        // encima de la superficie: ahí NO se pinta oscuridad (el cielo ya lleva
        // su degradado por hora en el fondo parallax; una capa encima dejaba
        // una banda diagonal visible). El nivel se calcula igual, así que la
        // sonda de luz (`levelAt`) y los sensores siguen viendo día/noche.
        levels = new Float32Array(cells)
        sky = new Uint8Array(cells)
        let i = 0
        for (let gy = -1; gy <= rows; gy++)
            for (let gx = -1; gx <= cols; gx++, i++) {
                const bx = rx + gx - offX
                const by = ry - gy + offY
                levels[i] = withEmitters(bx, by, baseLevel(bx, by, ambient))
                sky[i] = map.heightAt(bx) - by <= 0 ? 1 : 0
            }

        // 3) Pintar el offscreen (si hay DOM): UNA celda = UN píxel. El blit a
        // pantalla escala el canvas con interpolación bilineal (el ctx
        // principal tiene imageSmoothingEnabled por defecto), así que la
        // rejilla gruesa queda como un degradado suave. Antes se pintaba a
        // 144 px por celda con `cell+1` de solape: cada borde de tesela
        // acumulaba alfa y dejaba una rejilla oscura visible sobre el cielo.
        if (canvas && g) {
            if (canvas.width !== gridW || canvas.height !== gridH) {
                canvas.width = gridW
                canvas.height = gridH
            }
            g.clearRect(0, 0, gridW, gridH)
            let j = 0
            for (let gy = 0; gy < gridH; gy++)
                for (let gx = 0; gx < gridW; gx++, j++) {
                    if (sky[j]) continue
                    const alpha = (1 - levels[j]) * MAX_DARK_ALPHA
                    if (alpha <= 0.01) continue
                    g.fillStyle = `rgba(${DARK},${alpha.toFixed(3)})`
                    g.fillRect(gx, gy, 1, 1)
                }
            lastSize = camera.size
        }
        lastRx = rx; lastRy = ry
        lastCols = cols; lastRows = rows
        lastBand = Math.floor(getTime() / HOUR_BAND)
        dirty = false
        stats.recomputes++
        stats.tiles = cells
        stats.emitters = emitters.length
        stats.lastMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
        return stats.lastMs
    }

    // Misma traslación fraccionaria que el bucle de terreno de camera.js.
    const applyTerrainTranslate = () => {
        const px = camera.position.x
        if (px < 0) {
            const p = -px % 1
            if (p == 0) ctx.translate(0, camera.position.y % 1)
            else ctx.translate(p - 1, camera.position.y % 1)
        } else
            ctx.translate(-px % 1, camera.position.y % 1)
    }

    const needsRecompute = () => {
        if (dirty) return true
        if (!canvas) return true
        if ((camera.size ?? 0) !== lastSize && lastSize !== 0) return true
        if ((camera.cols ?? 0) !== lastCols) return true
        if ((camera.rows ?? 0) !== lastRows) return true
        if (Math.floor(camera.position.x) !== lastRx) return true
        if (Math.floor(camera.position.y) !== lastRy) return true
        if (Math.floor(getTime() / HOUR_BAND) !== lastBand) return true
        return false
    }

    const draw = cam => {
        const camRef = cam ?? camera
        if (camRef !== camera) return
        if (needsRecompute()) recompute()
        const cols = camera.cols ?? camera.tiles ?? 7
        const rows = camera.rows ?? camera.tiles ?? 7
        ctx.save()
        normalize(camera.offset.x, camera.offset.y, camera.tile_size, camera.tile_size)
        ctx.save()
        applyTerrainTranslate()
        if (canvas && g && canvas.width > 0) {
            ctx.drawImage(canvas, -1, -1, cols + 2, rows + 2)
        } else {
            // Sin DOM (arnés sin canvas): rects directos por nivel.
            let i = 0
            for (let gy = -1; gy <= rows; gy++)
                for (let gx = -1; gx <= cols; gx++, i++) {
                    const alpha = (1 - (levels[i] ?? 1)) * MAX_DARK_ALPHA
                    if (alpha <= 0.01) continue
                    ctx.fillStyle = `rgba(${DARK},${alpha.toFixed(3)})`
                    ctx.fillRect(gx, gy, 1, 1)
                }
        }
        ctx.restore()
        ctx.restore()
    }

    const invalidate = () => { dirty = true }

    return {
        canvas,
        ctx: g,
        levels: () => levels,
        stats,
        emitters: () => [...emitters],
        levelAt,
        ambientAt: () => ambientAt(getTime()),
        recompute,
        invalidate,
        draw,
        dispose() {
            if (typeof map.onSet === 'function' && prevOnSet)
                map.onSet = prevOnSet
            else if (typeof map.onSet === 'function')
                map.onSet = null
            dirty = true
        },
    }
}

export default installLighting
