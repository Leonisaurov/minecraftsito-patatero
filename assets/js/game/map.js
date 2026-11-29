import { BLOCKS } from "../graphics/game_assets.js";
import { Cord } from '../ui/measures/cord.js'

import { createNoise2D } from './simplex-noise.js';
import alea from './alea.js'
import { ORIENTATION, Struct, STRUCTS, Tree } from "./structs.js";

const CHUNK_SIZE = 16
const MAX_CHUNKS = 64
const AUX_CACHE_LIMIT = 64
const DEFAULT_SEED = 'sample-world'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/**
 * Acepta un Cord, un objeto {x,y} o las claves canónicas que usa edits.js:
 * `(x, y)` y `x:y`. Así la hidratación y el jugador comparten índice.
 */
function coordParts(cord) {
    if (cord && typeof cord === 'object' &&
        Number.isFinite(cord.x) && Number.isFinite(cord.y))
        return { x: Math.round(cord.x), y: Math.round(cord.y) }
    const text = String(cord ?? '')
    const colon = /^\s*(-?\d+)\s*:\s*(-?\d+)\s*$/.exec(text)
    if (colon)
        return { x: Number(colon[1]), y: Number(colon[2]) }
    const paren = /^\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*$/.exec(text)
    if (paren)
        return { x: Number(paren[1]), y: Number(paren[2]) }
    return null
}

function coordKey(x, y) { return `(${x}, ${y})` }
function chunkKey(x, y) {
    return `${Math.floor(x / CHUNK_SIZE)}:${Math.floor(y / CHUNK_SIZE)}`
}
function cellKey(x, y) { return `${x}:${y}` }

/**
 * `onSet(cord, block, origin)` es la costura explícita entre el mapa y la
 * persistencia. No se envuelve ni `get` ni `set_map`: cada escritura indica su
 * origen para que los observadores decidan qué registrar, sin banderas
 * reentrantes (una generación anidada dentro de `get` nunca es una edición).
 *
 * Orígenes: 'player' (incluye comandos), 'generate', 'mod' y 'hydrate'.
 *
 * Generación determinista: cada celda se deriva sólo de (seed, x, y). No hay
 * PRNG global, ni contadores dependientes del orden de lectura, ni escrituras
 * en columnas ajenas: los árboles de una columna se calculan mirando a sus
 * vecinos pero se materializan únicamente en la celda pedida.
 *
 * Estratos: superficie (pasto o tierra en seco), 3-5 celdas de tierra,
 * cobblestone y, desde y<=0, BLOCKS.command como bedrock. La capa y<=0 es
 * ESTRUCTURAL e infranqueable: `isBedrock` depende sólo de la coordenada, no
 * del bloque visible, y `set_map` rechaza cualquier intento de sobrescribirla
 * (jugador, comando, mod o hidratación). Por eso nunca se serializa como edición.
 */
export class Map {
    constructor(seed = DEFAULT_SEED, onSet = null) {
        this.onSet = typeof onSet === 'function' ? onSet : null

        // cords = celdas fijadas (jugador, mod, hidratación). edits.js lo lee
        // como fuente de verdad; la generación NUNCA escribe aquí.
        this.cords = {}

        // caché LRU de celdas generadas, agrupada en chunks de 16×16.
        // globalThis.Map: el nombre `Map` está tomado por esta propia clase.
        this.chunks = new globalThis.Map()
        this.heightCache = new globalThis.Map()
        this.biomeCache = new globalThis.Map()
        this.treeCache = new globalThis.Map()
        this.decoCache = new globalThis.Map()

        this.setSeed(seed)
    }

    /** Cambia el mundo: regenera los ruidos y descarta la caché; conserva cords. */
    setSeed(seed = DEFAULT_SEED) {
        this.seed = String(seed ?? DEFAULT_SEED)
        const noise = (layer) => createNoise2D(alea(`${this.seed}:${layer}`))
        this.nCont = noise('cont')
        this.nAlt = noise('alt')
        this.nDet = noise('det')
        this.nHum = noise('hum')
        this.nTemp = noise('temp')
        this.nCueva = noise('cueva')
        this.nMena = noise('mena')
        this.nDirt = noise('dirt')

        this.chunks.clear()
        this.heightCache.clear()
        this.biomeCache.clear()
        this.treeCache.clear()
        this.decoCache.clear()
        return this.seed
    }

    /** Altura de la superficie en la columna x, sin generar ni notificar. */
    heightAt(x) {
        const xi = Math.round(x)
        let value = this.heightCache.get(xi)
        if (value === undefined) {
            const raw = 12 + 6 * this.nCont(xi / 110, 0) +
                3 * this.nAlt(xi / 34, 0) + this.nDet(xi / 7, 0)
            value = clamp(Math.round(raw), 4, 32)
        }
        this.#remember(this.heightCache, xi, value)
        return value
    }

    /** 'llano', 'bosque', 'seco' o 'húmedo', según humedad y temperatura. */
    biomeAt(x) {
        const xi = Math.round(x)
        let value = this.biomeCache.get(xi)
        if (value === undefined) {
            const hum = this.nHum(xi / 70, 0)
            const temp = this.nTemp(xi / 90, 0)
            if (hum < -0.4 && temp > 0.35)
                value = 'seco'
            else if (hum > 0.3)
                value = 'húmedo'
            else if (temp < 0.05)
                value = 'bosque'
            else
                value = 'llano'
        }
        this.#remember(this.biomeCache, xi, value)
        return value
    }

    /**
     * Capa infranqueable: y<=0 es bedrock por definición estructural, con
     * independencia del bloque visible. Consulta pura, sin generar ni notificar.
     */
    isBedrock(cord) {
        const parts = coordParts(cord)
        return parts ? parts.y <= 0 : false
    }

    /** Número de chunks en la LRU (tope 64). */
    cacheSize() { return this.chunks.size }

    /** Tamaños de todas las LRU, para verificar que ninguna crece sin límite. */
    cacheSizes() {
        return {
            chunks: this.chunks.size,
            height: this.heightCache.size,
            biome: this.biomeCache.size,
            tree: this.treeCache.size,
            deco: this.decoCache.size,
        }
    }

    /**
     * Pares [key, block] de las celdas generadas vivas, con key canónica
     * `(x, y)` para que edits.js pueda precargar el baseline sin onSet.
     */
    generatedEntries() {
        const pairs = []
        for (const chunk of this.chunks.values()) {
            for (const [cell, block] of chunk) {
                const colon = cell.indexOf(':')
                pairs.push([
                    coordKey(Number(cell.slice(0, colon)), Number(cell.slice(colon + 1))),
                    block,
                ])
            }
        }
        return pairs
    }

    /** LRU genérica para las cachés auxiliares; mueve al final en cada uso. */
    #remember(cache, key, value) {
        if (!cache.has(key) && cache.size >= AUX_CACHE_LIMIT) {
            const oldest = cache.keys().next().value
            if (oldest !== undefined)
                cache.delete(oldest)
        }
        cache.delete(key)
        cache.set(key, value)
    }

    #touchChunk(key, chunk) {
        this.chunks.delete(key)
        this.chunks.set(key, chunk)
    }

    #putGenerated(x, y, block) {
        const key = chunkKey(x, y)
        let chunk = this.chunks.get(key)
        if (!chunk) {
            chunk = new globalThis.Map()
            if (this.chunks.size >= MAX_CHUNKS) {
                const oldest = this.chunks.keys().next().value
                if (oldest !== undefined)
                    this.chunks.delete(oldest)
            }
        }
        chunk.set(cellKey(x, y), block)
        this.#touchChunk(key, chunk)
    }

    /** Suelo plano para un árbol: ±5 columnas con altura a lo sumo 1 distinta. */
    #flatForTree(x) {
        const base = this.heightAt(x)
        for (let dx = -5; dx <= 5; dx++)
            if (Math.abs(this.heightAt(x + dx) - base) > 1)
                return false
        return true
    }

    /** Presencia de árbol en la raíz x; depende sólo de seed y x. */
    #treeAt(x) {
        const cached = this.treeCache.get(x)
        if (cached !== undefined) {
            this.#remember(this.treeCache, x, cached)
            return cached
        }
        const biome = this.biomeAt(x)
        const hum = (this.nHum(x / 70, 0) + 1) / 2
        let chance = 0.10 + 0.25 * hum
        if (biome === 'bosque')
            chance += 0.12
        else if (biome === 'húmedo')
            chance += 0.05
        else if (biome === 'seco')
            chance -= 0.06

        let ok = chance > 0 && this.#flatForTree(x) &&
            alea(`${this.seed}:tree:${x}`)() < chance
        // Hueco libre: una copa no nace encima de otra ya elegida a la izquierda.
        if (ok) {
            for (let c = x - 4; c < x; c++) {
                if (this.#treeAt(c)) {
                    ok = false
                    break
                }
            }
        }
        this.#remember(this.treeCache, x, ok)
        return ok
    }

    /** Flor o trigo sobre la superficie; patrón fijo por columna y seed. */
    #decoAt(x) {
        const cached = this.decoCache.get(x)
        let value = cached
        if (value === undefined) {
            const roll = alea(`${this.seed}:deco:${x}`)()
            const placed = roll < 0.20 || ((x % 11) + 11) % 11 === 4
            value = placed
                ? (this.biomeAt(x) === 'seco' ? BLOCKS.trigo : BLOCKS.flor)
                : null
        }
        this.#remember(this.decoCache, x, value)
        return value
    }

    /**
     * Bloque de un árbol que, con raíz en c, cae sobre la columna x. Se calcula
     * sin escribir en c: el Struct coloca el tronco en la columna 2 del grid y
     * su fila inferior (offset.y=1) se asienta sobre h(c)+1.
     */
    #treeBlockAt(x, y) {
        for (let c = x - 4; c <= x + 4; c++) {
            if (!this.#treeAt(c))
                continue
            const col = x - c
            if (col < 0 || col >= Tree[0].length)
                continue
            const row = this.heightAt(c) + Tree.length - y
            if (row < 0 || row >= Tree.length)
                continue
            const block = Tree[row][col]
            if (block)
                return block
        }
        return null
    }

    /** Terreno base de la celda, sin overrides ni árboles. */
    #baseBlock(x, y) {
        const h = this.heightAt(x)
        if (y > h)
            return y === h + 1 ? (this.#decoAt(x) ?? BLOCKS.air) : BLOCKS.air
        if (y <= 0)
            return BLOCKS.command
        if (y === h)
            return this.biomeAt(x) === 'seco' ? BLOCKS.tierra : BLOCKS.grass
        if (y < h - 4 && y > 2 && this.nCueva(x / 13, y / 11) > 0.72)
            return BLOCKS.air
        if (y < h - 5 && this.nMena(x / 5, y / 5) > 0.86)
            return BLOCKS.empanadillas
        const dirt = clamp(3 + Math.floor((this.nDirt(x / 9, 0) + 1) * 1.5), 3, 5)
        if (y > h - dirt)
            return BLOCKS.tierra
        return BLOCKS.cobblestone
    }

    set_map(cord, block, origin = 'player') {
        const parts = coordParts(cord)
        // Bedrock estructural: en y<=0 se rechaza TODO origen salvo 'generate'
        // (que crea la capa en la LRU). Ni /set, ni ATTACK, ni mod, ni hydrate
        // pueden dejar una entrada en cords: bedrock nunca se serializa.
        if (parts && this.isBedrock(parts) && origin !== 'generate')
            return BLOCKS.command
        const key = parts ? coordKey(parts.x, parts.y) : String(cord)
        if (origin === 'generate' && parts)
            this.#putGenerated(parts.x, parts.y, block)
        else
            this.cords[key] = block
        this.onSet?.(parts ? new Cord(parts.x, parts.y) : cord, block, origin)
        return block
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

    /** Genera una celda y la guarda en la LRU, notificando origen 'generate'. */
    generate(cord) {
        const parts = coordParts(cord)
        if (!parts)
            return this.cords[String(cord)]
        const { x, y } = parts
        const block = this.#treeBlockAt(x, y) ?? this.#baseBlock(x, y)
        return this.set_map(new Cord(x, y), block, 'generate')
    }

    get(cord) {
        const parts = coordParts(cord)
        if (!parts)
            return this.cords[String(cord)]
        const { x, y } = parts
        const key = coordKey(x, y)
        if (Object.prototype.hasOwnProperty.call(this.cords, key))
            return this.cords[key]
        const chunk = chunkKey(x, y)
        const local = cellKey(x, y)
        const cached = this.chunks.get(chunk)
        if (cached && cached.has(local)) {
            const block = cached.get(local)
            this.#touchChunk(chunk, cached)
            return block
        }
        return this.generate(cord)
    }

    /**
     * Corredor despejado a la altura del cuerpo. Suelo sólido a h en todo el
     * rango (descarta desniveles, cuevas y huecos) y aire en h+1 / h+2
     * (descarta troncos y hojas). Mismo bloque efectivo que ve Player/World.
     */
    #corridorClear(x, h, left, right, twoHigh) {
        for (let c = x - left; c <= x + right; c++) {
            const ground = this.get(new Cord(c, h))
            if (!ground || ground === BLOCKS.air)
                return false
            if (this.get(new Cord(c, h + 1)) !== BLOCKS.air)
                return false
            if (twoHigh && this.get(new Cord(c, h + 2)) !== BLOCKS.air)
                return false
        }
        return true
    }

    /**
     * Primer x (por distancia al origen, hasta 600) con suelo plano y corredor
     * libre. Se relaja por niveles, pero el nivel mínimo garantiza 1 celda a
     * la izquierda y 3 a la derecha: 'd' nunca choca con un muro al nacer.
     */
    spawnPoint() {
        const tiers = [
            { left: 3, right: 5, twoHigh: true },
            { left: 2, right: 4, twoHigh: false },
            { left: 2, right: 3, twoHigh: false },
            { left: 1, right: 3, twoHigh: false },
        ]
        for (const tier of tiers) {
            for (let radius = 0; radius <= 600; radius++) {
                for (const x of radius === 0 ? [0] : [radius, -radius]) {
                    const h = this.heightAt(x)
                    if (this.#corridorClear(x, h, tier.left, tier.right, tier.twoHigh))
                        return new Cord(x, h + 1)
                }
            }
        }
        // Último recurso: al menos la celda propia y la inmediatamente a la
        // derecha deben estar libres, para que 'd' nunca choque al nacer.
        for (let radius = 0; radius <= 600; radius++) {
            for (const x of radius === 0 ? [0] : [radius, -radius]) {
                const h = this.heightAt(x)
                if (this.#corridorClear(x, h, 1, 1, false))
                    return new Cord(x, h + 1)
            }
        }
        return new Cord(0, this.heightAt(0) + 1)
    }
}

export default Map
