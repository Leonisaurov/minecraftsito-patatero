import { BLOCKS } from "../graphics/game_assets.js";
import { isSolidBlock } from "./blocks.js"
import { Cord } from '../ui/measures/cord.js'
import { parseCoord, coordKeyOf } from '../utils.js'

import { createNoise2D } from './simplex-noise.js';
import alea from './alea.js'
import { ORIENTATION, Struct, STRUCTS, Tree } from "./structs.js";

// Las cuatro fases de crecimiento del trigo. La generación reparte todas para
// que el mundo muestre el ciclo completo, no sólo la semilla (etapa 0).
const WHEAT_STAGES = [BLOCKS.trigo, BLOCKS['trigo-2'], BLOCKS['trigo-3'], BLOCKS['trigo-4']]

const CHUNK_SIZE = 16
const MAX_CHUNKS = 64
const AUX_CACHE_LIMIT = 64
const DEFAULT_SEED = 'sample-world'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/**
 * Único parser de coordenadas (utils.js): acepta Cord, {x,y} y las claves
 * canónicas `(x, y)` / `x:y`. Así la hidratación y el jugador comparten índice.
 */
const coordParts = parseCoord
const coordKey = coordKeyOf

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
    // Generador opcional aportado por un mod. Se enlaza desde el shell con
    // setGenerator(): map.js NO importa mods/api.js, así no hay ciclo de módulos.
    #generatorFn = null
    #generatorKey = null
    #generatorRegistry = null
    #genCtx = null
    #cordsByNum = null
    /** Cord reutilizado para notificar onSet con origen 'generate': edits.js
     *  sólo lee (x, y) y nunca guarda la referencia; las escrituras del
     *  jugador/mod sí reciben un Cord nuevo por si alguien lo retiene. */
    #notifyCord = new Cord(0, 0)

    /** Clave numérica sin colisiones para |x|,|y| <= 2^20 (COORD_LIMIT=1e6). */
    #cordNum(x, y) {
        if (x >= -1048576 && x <= 1048576 && y >= -1048576 && y <= 1048576)
            return (x + 1048576) * 2097152 + (y + 1048576)
        return coordKey(x, y) // fuera de rango: clave string, sin colisiones
    }

    /** Clave del chunk: numérica en rango seguro, string fuera de él. */
    #chunkKeyNum(cx, cy) {
        if (cx >= -32768 && cx <= 32767 && cy >= -32768 && cy <= 32767)
            return (cx + 32768) * 65536 + (cy + 32768)
        return `${cx}:${cy}`
    }

    constructor(seed = DEFAULT_SEED, onSet = null) {
        this.onSet = typeof onSet === 'function' ? onSet : null

        // cords = celdas fijadas (jugador, mod, hidratación). edits.js lo lee
        // como fuente de verdad; la generación NUNCA escribe aquí.
        this.cords = {}

        // Índice numérico de cords para el hot path (getXY/colisiones): evitar
        // el hasOwnProperty con clave string por celda. La fuente de verdad
        // sigue siendo `cords` (edits.js la serializa): el índice es un cache
        // con lazy backfill (cualquier entrada de cords que falte en el índice
        // se incorpora en la primera consulta) y deleteCord() lo mantiene al
        // día en el único borrado directo (edits.reset).
        this.#cordsByNum = new globalThis.Map()

        // caché LRU de celdas generadas, agrupada en chunks de 16×16.
        // globalThis.Map: el nombre `Map` está tomado por esta propia clase.
        // Claves numéricas (cx+32768)*65536+(cy+32768); fuera de rango, string.
        // Cada chunk es {cx, cy, cells: Map<lx + ly*16, block>}.
        this.chunks = new globalThis.Map()
        this.heightCache = new globalThis.Map()
        this.waterCache = new globalThis.Map()
        this.biomeCache = new globalThis.Map()
        this.treeCache = new globalThis.Map()
        this.decoCache = new globalThis.Map()

        // ctx reutilizable: una sola asignación por celda, sin basura por tesela.
        // `defaultBlock()` acepta coordenadas opcionales (por defecto, la celda
        // actual) y devuelve el bloque que la generación estándar produciría.
        this.#genCtx = {
            x: 0, y: 0, seed: this.seed ?? DEFAULT_SEED, height: 0,
            biome: 'llano', registry: null,
            defaultBlock: (x, y) => this.defaultBlock(
                x ?? this.#genCtx.x, y ?? this.#genCtx.y),
        }

        this.setSeed(seed)
    }

    /** Descarta la caché de terreno generado; NO toca cords (las ediciones). */
    clearGenerated() {
        this.chunks.clear()
        this.heightCache.clear()
        this.waterCache.clear()
        this.biomeCache.clear()
        this.treeCache.clear()
        this.decoCache.clear()
        return this
    }

    /**
     * Enlaza (o retira, con fn=null) el generador de un mod. Cambiar el
     * generador invalida el terreno cacheado; las ediciones del jugador siguen
     * intactas en `cords`. `registry` suele ser el registro de bloques del
     * registro de mods; por defecto, los bloques del núcleo.
     */
    setGenerator(fn, key = 'custom', registry = null) {
        this.#generatorFn = typeof fn === 'function' ? fn : null
        this.#generatorKey = this.#generatorFn
            ? (typeof key === 'string' && key ? key : 'custom') : null
        this.#generatorRegistry = registry ?? BLOCKS
        if (this.#genCtx)
            this.#genCtx.registry = this.#generatorRegistry
        this.clearGenerated()
        return this.#generatorFn
    }

    /** Nombre clave del generador enlazado, o null si se usa el estándar. */
    generatorKey() { return this.#generatorKey }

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
        // Etapa IV-B: capa propia de la mena de cobre (sembrar por nombre no
        // desplaza las capas históricas `mena`/`dirt`/`patch-biome`).
        this.nCobre = noise('cobre-mena')
        this.nDirt = noise('dirt')
        // Etapa III (C): capa de parches del bioma `patatero`. Capa NUEVA
        // (`alea(seed:'patch-biome')`): no desplaza ninguna semilla de las
        // capas anteriores, así el ruido histórico no cambia.
        this.nPatch = noise('patch-biome')

        this.clearGenerated()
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

    /**
     * Bioma por columna. Históricos: 'llano', 'bosque', 'seco', 'húmedo'
     * (humedad/temperatura continuas). Etapa III añade dos ids por UMBRALES
     * sobre las mismas funciones continuas, sin tocar `heightAt`:
     *
     * - `montana`: `heightAt(x) >= 18` (la altura histórica oscila 4..20
     *   según la semilla; ≥18 es el ~1-4 % de columnas más altas: los
     *   picos). SOLAPE DOCUMENTADO: gana a cualquier bioma histórico en
     *   esas columnas (superficie pasa a piedra/nieve, árboles escasos).
     *   Es la única banda que reclasifica columnas antes
     *   llano/bosque/seco/húmedo; las ediciones guardadas (`cords`) de
     *   mundos existentes se conservan tal cual (manda la edición).
     * - `patatero`: sólo donde antes salía `llano` (hum ∈ [-0.4, 0.3],
     *   temp ≥ 0.05), con altura suave 10..17 y parche `nPatch > 0.30`.
     *   Fuera de ese parche la salida histórica no cambia.
     *
     * Todo sigue siendo función pura de (seed, x): sin orden de visita.
     */
    biomeAt(x) {
        const xi = Math.round(x)
        let value = this.biomeCache.get(xi)
        if (value === undefined) {
            const h = this.heightAt(xi)
            if (h >= 18)
                value = 'montana'
            else {
                const hum = this.nHum(xi / 70, 0)
                const temp = this.nTemp(xi / 90, 0)
                if (hum < -0.4 && temp > 0.35)
                    value = 'seco'
                else if (hum > 0.3)
                    value = 'húmedo'
                else if (temp < 0.05)
                    value = 'bosque'
                else if (h >= 10 && h <= 17 && this.nPatch(xi / 48, 0) > 0.30)
                    value = 'patatero'
                else
                    value = 'llano'
            }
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
            water: this.waterCache.size,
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
            const baseX = chunk.cx * CHUNK_SIZE
            const baseY = chunk.cy * CHUNK_SIZE
            for (const [cell, block] of chunk.cells) {
                const lx = cell % CHUNK_SIZE
                const ly = (cell - lx) / CHUNK_SIZE
                pairs.push([coordKey(baseX + lx, baseY + ly), block])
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
        const cx = Math.floor(x / CHUNK_SIZE)
        const cy = Math.floor(y / CHUNK_SIZE)
        const key = this.#chunkKeyNum(cx, cy)
        let chunk = this.chunks.get(key)
        if (!chunk) {
            chunk = { cx, cy, cells: new globalThis.Map() }
            if (this.chunks.size >= MAX_CHUNKS) {
                const oldest = this.chunks.keys().next().value
                if (oldest !== undefined)
                    this.chunks.delete(oldest)
            }
        }
        // lx/ly ∈ [0, 15] siempre (cx/cy son floor), así que la clave celda
        // cabe en un número pequeño: cero strings en el hot path.
        chunk.cells.set((x - cx * CHUNK_SIZE) + (y - cy * CHUNK_SIZE) * CHUNK_SIZE, block)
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

    /** Probabilidad pura de que la columna x sea raíz de árbol. */
    #treeChance(x) {
        // Un árbol no nace en una columna sumergida.
        if (this.heightAt(x) <= this.waterLevel(x))
            return false
        const biome = this.biomeAt(x)
        const hum = (this.nHum(x / 70, 0) + 1) / 2
        let chance = 0.10 + 0.25 * hum
        if (biome === 'bosque')
            chance += 0.12
        else if (biome === 'húmedo')
            chance += 0.05
        else if (biome === 'seco')
            chance -= 0.06
        else if (biome === 'montana')
            chance *= 0.18 // etapa III: árboles escasos en altura
        else if (biome === 'patatero')
            chance *= 0.6 // colinas abiertas, menos arbolado que el llano
        return chance > 0 && this.#flatForTree(x) &&
            alea(`${this.seed}:tree:${x}`)() < chance
    }

    /**
     * Presencia de árbol en la raíz x; función PURA de (seed, x) para CUALQUIER
     * x (incluyendo negativo). El veto consulta #treeChance de las 4 columnas
     * previas en vez de recursar: finito, memoizado e independiente del orden
     * de generación (R5E-2 + sonda ascendente/descendente). Ser conservador
     * (vetar chances, no árboles ya elegidos) evita copas solapadas.
     */
    #treeAt(x) {
        const cached = this.treeCache.get(x)
        if (cached !== undefined) {
            this.#remember(this.treeCache, x, cached)
            return cached
        }
        let ok = this.#treeChance(x)
        if (ok) {
            for (let c = x - 4; c < x; c++) {
                if (this.#treeChance(c)) {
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
            if (!placed)
                value = null
            else if (this.biomeAt(x) === 'seco') {
                // Fase determinista por columna: las cuatro etapas conviven.
                const stage = Math.floor(alea(`${this.seed}:wheat:${x}`)() * WHEAT_STAGES.length)
                value = WHEAT_STAGES[stage]
            } else {
                // Etapa III: reparto de decoración por bioma. La PRESENCIA
                // (`placed`, arriba) no cambia: sólo cambia qué planta se
                // dibuja, para no alterar la densidad histórica. Los ids
                // nuevos (`papa-silvestre`, `arbusto`, `flor-azul`,
                // `flor-amarilla`, `piedra-suelta`) son entradas visuales de
                // graphics/game_assets.js; su metadata de paso/drop es de B
                // en game/blocks.js (contrato: papa-silvestre pasable con
                // drop `papa`). Fallback defensivo a `flor` si la textura
                // aún no estuviera enlazada.
                const biome = this.biomeAt(x)
                const pick = alea(`${this.seed}:deco-kind:${x}`)()
                const named = (id, fallback = BLOCKS.flor) => BLOCKS[id] ?? fallback
                if (biome === 'montana')
                    value = pick < 0.45 ? named('piedra-suelta', BLOCKS.cobblestone)
                        : pick < 0.65 ? named('arbusto')
                        : pick < 0.8 ? named('flor-azul')
                        : null
                else if (biome === 'patatero')
                    value = pick < 0.55 ? named('papa-silvestre')
                        : pick < 0.8 ? named('flor-amarilla')
                        : named('arbusto')
                else if (biome === 'húmedo')
                    value = pick < 0.5 ? named('flor-azul')
                        : pick < 0.8 ? BLOCKS.flor
                        : named('arbusto')
                else if (biome === 'bosque')
                    value = pick < 0.4 ? BLOCKS.flor
                        : pick < 0.6 ? named('flor-azul')
                        : pick < 0.8 ? named('flor-amarilla')
                        : named('arbusto')
                else
                    value = pick < 0.5 ? BLOCKS.flor
                        : pick < 0.75 ? named('flor-amarilla')
                        : pick < 0.9 ? named('flor-azul')
                        : named('arbusto')
            }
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
        // Las hojas bajo el nivel del agua se ahogan: no se dibujan.
        if (y <= this.waterLevel(x))
            return null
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

    /** ¿Hay copa de árbol justo encima de esta columna? */
    #underCanopy(x) {
        return !!this.#treeBlockAt(x, this.heightAt(x) + 2)
    }

    /**
     * Flor/trigo en h+1. Si la columna está bajo una copa, la planta se
     * desplaza a un vecino llano y libre: en 2D una flor bajo las hojas queda
     * tapada. El destino se deriva sólo de (seed, x) y del vecino —sin escribir
     * en otra columna ni PRNG global— para no romper el determinismo.
     */
    #flowerAt(x) {
        if (this.#underCanopy(x))
            return null
        const h = this.heightAt(x)
        const own = this.#decoAt(x)
        if (own)
            return own
        for (const n of [x - 1, x + 1]) {
            if (!this.#decoAt(n) || !this.#underCanopy(n) || this.heightAt(n) !== h)
                continue
            // Preferir el vecino derecho; si está ocupado, el izquierdo.
            let dest = null
            if (!this.#underCanopy(n + 1) && this.heightAt(n + 1) === h)
                dest = n + 1
            else if (!this.#underCanopy(n - 1) && this.heightAt(n - 1) === h)
                dest = n - 1
            if (dest !== x)
                continue
            // Evitar que dos vecinos desplacen su flor a la misma celda:
            // gana el vecino izquierdo.
            if (n === x + 1 && this.#decoAt(x - 1) && this.#underCanopy(x - 1) &&
                !this.#underCanopy(x))
                continue
            return this.#decoAt(n)
        }
        return null
    }

    /** Nivel del agua: los valles bajos se inundan de forma determinista.
     *  Caché LRU por columna: la consulta por celda en #baseBlock,
     *  #treeBlockAt y #corridorClear re-evaluaba el ruido cada vez. */
    waterLevel(x) {
        const xi = Math.round(x)
        let value = this.waterCache.get(xi)
        if (value === undefined)
            value = 8 + 1.2 * this.nCont(xi / 140, 0)
        this.#remember(this.waterCache, xi, value)
        return value
    }

    /** Terreno base de la celda, sin overrides ni árboles. */
    #baseBlock(x, y) {
        const h = this.heightAt(x)
        if (y > h) {
            // Agua superficial:charset h+1..nivel, sin escribir en cords.
            if (y <= this.waterLevel(x))
                return BLOCKS.agua
            return y === h + 1 ? (this.#flowerAt(x) ?? BLOCKS.air) : BLOCKS.air
        }
        if (y <= 0)
            return BLOCKS.command
        if (y === h) {
            const biome = this.biomeAt(x)
            if (biome === 'seco')
                return BLOCKS.tierra
            // Etapa III `montana`: piedra aflorando y nieve ligera en los
            // picos (bloque visual `nieve` de game_assets; sólido).
            if (biome === 'montana')
                return h >= 19 ? (BLOCKS.nieve ?? BLOCKS.grass) : BLOCKS.cobblestone
            return BLOCKS.grass
        }
        // Boca de cueva y menas en la franja que realmente ve la cámara de
        // 5 teselas (y ∈ [h-4, h-1]); antes quedaban enterradas y nunca se veían.
        if (y < h && y >= h - 4 && y > 2 && this.nCueva(x / 13, y / 11) > 0.72)
            return BLOCKS.air
        // Menas Etapa III-B (deterministas por coordenada, densidades bajas
        // medidas: carbón ~0.7 % y hierro ~0.8 % de su franja): carbón somero
        // a 2–10 bajo la superficie; hierro profundo (>12 bajo superficie O
        // cerca del bedrock y<=4, siempre a >=7 de profundidad: con la
        // superficie media en ~12, ">12" a secas caería sobre el bedrock).
        // Se comprueban ANTES que la mena de empanadillas histórica en su
        // franja, que conserva su umbral.
        const depth = h - y
        if (depth >= 2 && depth <= 10 && y > 2 && this.nMena(x / 4, y / 4) > 0.84)
            return BLOCKS['carbon-mineral']
        // Etapa IV-B: cobre en franja media (5–14 bajo superficie, entre el
        // carbón somero y el hierro profundo), con ruido propio. Se evalúa
        // DESPUÉS del carbón (donde el carbón ya casó, no cambia nada) y
        // ANTES del hierro: el único solape posible es una celda que habría
        // sido hierro y pasa a cobre si el ruido de cobre casa antes; el
        // resto de celdas de carbón/hierro/empanadillas conservan su salida.
        // Documentado aquí según el contrato §B de Etapa IV.
        if (depth >= 5 && depth <= 14 && y > 2 && this.nCobre(x / 4 + 37, y / 4 - 11) > 0.85)
            return BLOCKS['cobre-mineral']
        if (depth >= 7 && (depth > 12 || y <= 4) && y > 0 && this.nMena(x / 3 + 10, y / 3) > 0.88)
            return BLOCKS['hierro-mineral']
        if (y < h && y >= h - 4 && this.nMena(x / 5, y / 5) > 0.86)
            return BLOCKS.empanadillas
        let dirt = clamp(3 + Math.floor((this.nDirt(x / 9, 0) + 1) * 1.5), 3, 5)
        if (this.biomeAt(x) === 'montana')
            dirt = Math.min(dirt, 2) // piedra aflorando casi en superficie
        if (y > h - dirt)
            return BLOCKS.tierra
        return BLOCKS.cobblestone
    }

    set_map(cord, block, origin = 'player') {
        const parts = coordParts(cord)
        if (!parts) {
            // Cord no numérico (legado): clave literal, igual que antes.
            this.cords[String(cord)] = block
            this.onSet?.(cord, block, origin)
            return block
        }
        return this.#setXY(parts.x, parts.y, block, origin)
    }

    /** Núcleo numérico de set_map; generateXY lo usa sin asignar un Cord. */
    #setXY(x, y, block, origin) {
        // Bedrock estructural: en y<=0 se rechaza TODO origen salvo 'generate'
        // (que crea la capa en la LRU). Ni /set, ni ATTACK, ni mod, ni hydrate
        // pueden dejar una entrada en cords: bedrock nunca se serializa.
        if (y <= 0 && origin !== 'generate')
            return BLOCKS.command
        if (origin === 'generate') {
            this.#putGenerated(x, y, block)
        } else {
            this.cords[coordKey(x, y)] = block
            this.#cordsByNum.set(this.#cordNum(x, y), block)
        }
        if (this.onSet) {
            const notifyCord = origin === 'generate' ? this.#notifyCord : new Cord(x, y)
            if (origin === 'generate') {
                notifyCord.x = x
                notifyCord.y = y
            }
            this.onSet(notifyCord, block, origin)
        }
        return block
    }

    /** Borra una celda de cords (y su índice numérico). La usa edits.reset. */
    deleteCord(x, y) {
        const key = coordKey(x, y)
        if (!Object.prototype.hasOwnProperty.call(this.cords, key))
            return false
        delete this.cords[key]
        this.#cordsByNum.delete(this.#cordNum(x, y))
        // Crítico A: notificar el cambio (terreno regenerado) para que las
        // cachés vivas (ruta de nav) no sirvan estados viejos. Origen
        // 'hydrate': edits lo ignora (no marca delta) y el resto de
        // observadores sí invalida.
        try {
            this.onSet?.(new Cord(x, y), this.generateXY(x, y), 'hydrate')
        } catch {}
        return true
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

    /** Bloque que produciría la generación estándar en la celda (x, y). */
    defaultBlock(x, y) {
        // Mundo de pruebas: suelo continuo y aire limpio, sin agua/cuevas/
        // árboles que estorben al probar horno, inventario o física.
        if (this.seed === 'debug') {
            if (y <= 0)
                return BLOCKS.command
            if (y <= 6)
                return BLOCKS.cobblestone
            if (y === 7)
                return BLOCKS.pasto
            return BLOCKS.air
        }
        return this.#treeBlockAt(x, y) ?? this.#baseBlock(x, y)
    }

    /**
     * Genera una celda y la guarda en la LRU, notificando origen 'generate'.
     * El generador del mod recibe un ctx reutilizable; si devuelve undefined se
     * conserva el bloque base. El resultado SIEMPRE pasa por set_map(...,'generate'),
     * de modo que nunca entra en `cords` ni contamina el delta de ediciones.
     */
    generate(cord) {
        const parts = coordParts(cord)
        if (!parts)
            return this.cords[String(cord)]
        return this.generateXY(parts.x, parts.y)
    }

    /** Igual que generate(), pero sin parsear ni asignar un Cord para el caller. */
    generateXY(x, y) {
        let block = this.defaultBlock(x, y)
        if (this.#generatorFn) {
            const ctx = this.#genCtx
            ctx.x = x
            ctx.y = y
            ctx.seed = this.seed
            ctx.height = this.heightAt(x)
            ctx.biome = this.biomeAt(x)
            ctx.registry = this.#generatorRegistry
            let value
            try {
                value = this.#generatorFn(ctx)
            } catch (error) {
                console.warn(`[map] generador ${this.#generatorKey ?? 'custom'}: ${error?.message ?? error}`)
                value = undefined
            }
            if (value !== undefined)
                block = value
        }
        // Bedrock es estructural: gana incluso si el mod devuelve otro bloque.
        if (y <= 0)
            block = BLOCKS.command
        return this.#setXY(x, y, block, 'generate')
    }

    get(cord) {
        if (cord && typeof cord === 'object' &&
            Number.isFinite(cord.x) && Number.isFinite(cord.y))
            return this.getXY(Math.round(cord.x), Math.round(cord.y))
        const parts = coordParts(cord)
        if (!parts)
            return this.cords[String(cord)]
        return this.getXY(parts.x, parts.y)
    }

    /** Fast path numérico: el bucle de terreno evita ~50 Cord/frame. */
    getXY(x, y) {
        // cords por índice numérico: sin string por consulta. Si el índice no
        // sabe de la celda, el hasOwnProperty canónico resuelve y rellena el
        // índice (backfill perezoso; cubre escrituras directas a cords).
        const num = this.#cordNum(x, y)
        const index = this.#cordsByNum
        const indexed = index.get(num)
        if (indexed !== undefined)
            return indexed
        const key = coordKey(x, y)
        if (Object.prototype.hasOwnProperty.call(this.cords, key)) {
            const block = this.cords[key]
            index.set(num, block)
            return block
        }
        const cx = Math.floor(x / CHUNK_SIZE)
        const cy = Math.floor(y / CHUNK_SIZE)
        const chunkKey = this.#chunkKeyNum(cx, cy)
        const chunk = this.chunks.get(chunkKey)
        if (chunk) {
            const cell = (x - cx * CHUNK_SIZE) + (y - cy * CHUNK_SIZE) * CHUNK_SIZE
            const block = chunk.cells.get(cell)
            if (block !== undefined) {
                this.#touchChunk(chunkKey, chunk)
                return block
            }
        }
        return this.generateXY(x, y)
    }

    /**
     * Corredor despejado a la altura del cuerpo. Suelo sólido a h en todo el
     * rango (descarta desniveles, cuevas y huecos) y aire en h+1 / h+2
     * (descarta troncos y hojas). Mismo bloque efectivo que ve Player/World.
     */
    #corridorClear(x, h, left, right, twoHigh) {
        for (let c = x - left; c <= x + right; c++) {
            // El spawn nunca nace sumergido: exigir suelo por encima del nivel
            // del agua (objeción confirmada por el crítico del plan).
            if (h <= this.waterLevel(c))
                return false
            // Las plantas (flor/trigo/agua) son transparentes: no son suelo ni
            // pared para el corredor de spawn (D-11 / R5I-03).
            if (!isSolidBlock(this.getXY(c, h)))
                return false
            if (isSolidBlock(this.getXY(c, h + 1)))
                return false
            if (twoHigh && isSolidBlock(this.getXY(c, h + 2)))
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
