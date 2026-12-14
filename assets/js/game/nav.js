"use strict"

/**
 * Navegación de habitantes (Etapa V-A, contrato §3): A* acotado y puro
 * sobre `map` (sin DOM, sin estado global). Celda = tesela de pies (x,y):
 * libres (x,y) y (x,y+1), apoyo sólido en (x,y-1) o escalera en (x,y).
 * Aristas: paso lateral al mismo nivel, subida de 1 (salto), caída de
 * hasta `maxDrop` (def. 3) a una celda apoyable y vertical por escalera.
 *
 * Nota de integración: `puerta-abierta` se trata como pasable (semántica
 * prevista en graphics/game_assets.js), aunque hoy `isSolidAt` la sigue
 * contando sólida en game/blocks.js (archivo de otro frente): el camino
 * la cruza, el cuerpo no, hasta que ese frente la marque pasable.
 */
import { isSolidAt, idOf } from './blocks.js'

const LADDER_ID = 'ladder'
const OPEN_DOOR_ID = 'puerta-abierta'

function blockIdAt(map, x, y) {
    if (!map)
        return null
    try {
        const block = typeof map.getXY === 'function' ? map.getXY(x, y) : map.get?.({ x, y })
        return idOf(block) ?? null
    } catch { return null }
}

export function isLadderAt(map, x, y) {
    return blockIdAt(map, x, y) === LADDER_ID
}

/** Pies/cabeza libres: no sólido, salvo escalera o puerta abierta. */
function freeAt(map, x, y) {
    const id = blockIdAt(map, x, y)
    if (id === LADDER_ID || id === OPEN_DOOR_ID)
        return true
    return !isSolidAt(map, x, y)
}

/** Apoyo válido bajo una celda de pies (x, y-1) sólido (no una escalera). */
function supportedAt(map, x, y) {
    return isSolidAt(map, x, y - 1) && blockIdAt(map, x, y - 1) !== LADDER_ID
        && blockIdAt(map, x, y - 1) !== OPEN_DOOR_ID
}

export function standable(map, x, y) {
    if (!map || !Number.isInteger(x) || !Number.isInteger(y))
        return false
    if (!freeAt(map, x, y) || !freeAt(map, x, y + 1))
        return false
    return supportedAt(map, x, y) || isLadderAt(map, x, y)
}

/**
 * Celda apoyable en la columna x al nivel de y o por debajo (búsqueda
 * hacia abajo acotada). Devuelve {x,y} (celda de pies) o null.
 */
export function groundBelow(map, x, y, maxScan = 32) {
    if (!map || !Number.isInteger(x) || !Number.isInteger(y))
        return null
    const limit = Math.max(0, Math.floor(Number(maxScan) || 0))
    for (let yy = y; yy >= y - limit; yy--) {
        if (standable(map, x, yy))
            return { x, y: yy }
    }
    return null
}

const keyOf = (x, y) => `${x},${y}`

/** Vecinos alcanzables desde una celda de pies apoyable. */
function neighbors(map, x, y, maxDrop) {
    const out = []
    const push = (nx, ny) => out.push({ x: nx, y: ny })
    for (const dx of [-1, 1]) {
        const nx = x + dx
        // Paso al mismo nivel y subida de 1 (salto).
        if (standable(map, nx, y))
            push(nx, y)
        else if (standable(map, nx, y + 1) && freeAt(map, nx, y + 1))
            push(nx, y + 1)
        // Caída de hasta maxDrop a celda apoyable (columna libre en el hueco).
        for (let d = 1; d <= maxDrop; d++) {
            const ny = y - d
            if (!standable(map, nx, ny))
                continue
            let clear = true
            for (let ry = ny + 1; ry <= y; ry++) {
                if (!freeAt(map, nx, ry)) { clear = false; break }
            }
            if (clear)
                push(nx, ny)
            break
        }
    }
    // Vertical por escalera (subir/bajar dentro de la columna de escalera).
    if (isLadderAt(map, x, y)) {
        if (standable(map, x, y + 1))
            push(x, y + 1)
        if (standable(map, x, y - 1))
            push(x, y - 1)
    }
    return out
}

/** Min-heap mínimo por f (A* acotado, sin dependencias). */
class MinHeap {
    constructor() { this.items = [] }
    get size() { return this.items.length }
    push(item) {
        const a = this.items
        a.push(item)
        let i = a.length - 1
        while (i > 0) {
            const p = (i - 1) >> 1
            if (a[p].f <= a[i].f) break
            ;[a[p], a[i]] = [a[i], a[p]]
            i = p
        }
    }
    pop() {
        const a = this.items
        const top = a[0]
        const last = a.pop()
        if (a.length) {
            a[0] = last
            let i = 0
            for (;;) {
                const l = i * 2 + 1, r = l + 1
                let m = i
                if (l < a.length && a[l].f < a[m].f) m = l
                if (r < a.length && a[r].f < a[m].f) m = r
                if (m === i) break
                ;[a[m], a[i]] = [a[i], a[m]]
                i = m
            }
        }
        return top
    }
}

const heuristic = (x, y, tx, ty) => Math.abs(x - tx) + Math.abs(y - ty)

/**
 * A* acotado entre celdas de pies. `from`/`to` {x,y} (se redondean a
 * tesela; `to` se resuelve a la celda apoyable de su columna si no lo es).
 * Devuelve la lista de celdas (sin repetir `from`, con `to` al final)
 * o null si no hay ruta dentro del presupuesto.
 */
export function findPath(map, from, to, { maxNodes = 4096, maxDrop = 3 } = {}) {
    if (!map || !from || !to)
        return null
    const sx = Math.floor(Number(from.x)), sy = Math.floor(Number(from.y))
    const tx0 = Math.floor(Number(to.x)), ty0 = Math.floor(Number(to.y))
    if (!Number.isFinite(sx + sy + tx0 + ty0))
        return null
    if (!standable(map, sx, sy))
        return null
    let tx = tx0, ty = ty0
    if (!standable(map, tx, ty)) {
        const g = groundBelow(map, tx, ty)
        if (!g)
            return null
        tx = g.x
        ty = g.y
    }
    if (sx === tx && sy === ty)
        return []
    const budget = Math.max(16, Math.floor(Number(maxNodes) || 4096))
    const drop = Math.max(0, Math.floor(Number(maxDrop) || 0))
    const came = new Map()
    const gScore = new Map([[keyOf(sx, sy), 0]])
    const closed = new Set()
    const heap = new MinHeap()
    heap.push({ x: sx, y: sy, f: heuristic(sx, sy, tx, ty) })
    let explored = 0
    while (heap.size) {
        const cur = heap.pop()
        const ck = keyOf(cur.x, cur.y)
        if (closed.has(ck))
            continue
        closed.add(ck)
        if (++explored > budget)
            return null
        if (cur.x === tx && cur.y === ty) {
            const path = []
            let node = cur
            while (node && !(node.x === sx && node.y === sy)) {
                path.push({ x: node.x, y: node.y })
                node = came.get(keyOf(node.x, node.y)) ?? null
            }
            return path.reverse()
        }
        const g0 = gScore.get(ck) ?? Infinity
        for (const nb of neighbors(map, cur.x, cur.y, drop)) {
            const nk = keyOf(nb.x, nb.y)
            if (closed.has(nk))
                continue
            const stepCost = nb.y === cur.y + 1 ? 1.5 : nb.y < cur.y ? 1 + (cur.y - nb.y) * 0.25 : 1
            const ng = g0 + stepCost
            if (ng < (gScore.get(nk) ?? Infinity)) {
                gScore.set(nk, ng)
                came.set(nk, cur)
                heap.push({ x: nb.x, y: nb.y, f: ng + heuristic(nb.x, nb.y, tx, ty) })
            }
        }
    }
    return null
}

export default findPath
