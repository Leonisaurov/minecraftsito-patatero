"use strict"

/**
 * Estructuras vanilla del mundo (Etapa V-C, contrato §6): definiciones
 * registradas con `registerStructure` y sus `build(ctx)` PUROS sobre el ctx
 * del host (`shell/structures.js`). Este módulo no toca el terreno
 * generado ni `genVersion`: solo escribe bloques donde la plantilla manda,
 * adaptándose al suelo real por columna (nada flotante ni enterrado).
 *
 * ctx que entrega el host (contrato):
 *   ctx.x, ctx.y          ancla (columna, superficie en esa columna)
 *   ctx.structId, ctx.seedStr, ctx.rng()  semilla de la colocación
 *   ctx.set(x,y,id)       bloque absoluto (origen 'mod')
 *   ctx.local(dx,dy,id)   bloque relativo al ancla (dy 0 = superficie)
 *   ctx.surfaceY(x)       y del suelo sólido real en la columna (sin
 *                         contar copas de árbol: tronco/hojas se saltan)
 *   ctx.blockAt(x,y)      id string en la celda o null
 *   ctx.biomeAt(x)        bioma de la columna
 *   ctx.chest(x,y,lootTableId)  cofre CON botín (una sola tirada, host)
 *   ctx.settlement({name}) -> settlementId|null (facade de B si existe)
 *   ctx.home(x,y,bed?)    registra hogar; devuelve índice
 *   ctx.workplace(kind,x,y) registra puesto de trabajo; devuelve índice
 *   ctx.spawnNpc({profession,x,y,role:'home'|'work',index?,name?,variant?})
 *                         spawnea y enlaza hogar/trabajo POR ÍNDICE
 *                         (role 'home' consume hogares en orden de registro;
 *                         role 'work', los puestos; index explícito manda)
 *
 * Todas las plantillas piden primero las superficies de sus columnas
 * (`snap(ctx, x0, x1)`) ANTES de escribir: el suelo se nivela por columna
 * (rellena donde sobra hueco, despeja donde la colina estorba) y cada
 * bloque de la plantilla se apoya en suelo firme o en la fila de suelo.
 */

import { registerStructure, registerLootTable, getRegistries } from "../mods/api.js"

const VILLAGE_PREFIX = ["Villa", "Pueblo", "Aldea", "Colina", "Rincón", "Valle"]
const VILLAGE_ROOT = ["patata", "brote", "tierra", "semilla", "papa", "surco", "horno", "tronco"]
const VILLAGE_SUFFIX = ["", " Alta", " del Sur", " Nueva", " Vieja", " Cerrada"]

/** Nombre propio de aldea determinista por rng de la colocación. */
function villageName(rng) {
    const p = VILLAGE_PREFIX[Math.floor(rng() * VILLAGE_PREFIX.length)]
    const r = VILLAGE_ROOT[Math.floor(rng() * VILLAGE_ROOT.length)]
    const s = VILLAGE_SUFFIX[Math.floor(rng() * VILLAGE_SUFFIX.length)]
    return `${p}${r[0].toUpperCase()}${r.slice(1)}${s}`
}

/** Superficies de [x0..x1] ANTES de construir (foto del terreno real). */
function snap(ctx, x0, x1) {
    const out = {}
    for (let x = x0; x <= x1; x++)
        out[x] = ctx.surfaceY(x)
    return out
}

/**
 * Nivela las columnas de [x0..x1] a la fila `floorY` (suelo sólido):
 * donde el terreno baja, rellena con `fillId` hasta floorY; donde sube,
 * despeja sobre floorY. Devuelve las superficies originales.
 */
function levelColumns(ctx, surfaces, x0, x1, floorY, fillId) {
    for (let x = x0; x <= x1; x++) {
        const sy = surfaces[x]
        if (sy < floorY) {
            for (let y = sy + 1; y <= floorY; y++)
                ctx.set(x, y, fillId)
        } else if (sy > floorY) {
            for (let y = floorY + 1; y <= sy; y++)
                ctx.set(x, y, 'air')
        }
    }
    return surfaces
}

const clampVariant = rng => Math.floor(rng() * 3)

/**
 * Despeja copas de árbol que cuelgan sobre una estructura: los troncos pueden
 * quedar fuera de la huella y las hojas tapaban casas, pozos y ruinas.
 */
function clearCanopy(ctx, x0, x1, fromY, rows = 6) {
    for (let x = x0; x <= x1; x++) {
        for (let y = fromY; y <= fromY + rows; y++) {
            const id = ctx.blockAt?.(x, y)
            if (id === 'hojas' || id === 'tronco')
                ctx.set(x, y, 'air')
        }
    }
}

/**
 * Casa de `w` columnas con la puerta a la izquierda (row de paso libre en
 * floorY+1), cama y (opcional) cofre dentro. Devuelve
 * {floorY, doorX, bedAt, chestAt|null, insideX}.
 * estilo: 'llanura' (wood/tierra) | 'bosque' (tronco/hojas) | 'almacen'.
 */
function buildHouse(ctx, surfaces, ox, w, estilo, { chestTable = null, loot = null } = {}) {
    const floorY = surfaces[ox + 1] ?? surfaces[ox]
    levelColumns(ctx, surfaces, ox, ox + w - 1, floorY, 'tierra')
    // Jerarquía de materiales (Etapa V.5): cimiento de piedra, pared de tablón
    // en la llanura y de tronco en el bosque, viga y cumbrera de tronco, techo
    // de hojas. Antes pared y techo compartían textura (wood/wood) y la casa
    // se leía como un bloque macizo de ladrillo.
    const wall = estilo === 'bosque' ? 'tronco' : 'wood'
    const roof = 'hojas'
    const upper = ox + w - 1
    // Suelo: tablón dentro, cimiento de piedra en los bordes.
    for (let x = ox; x < ox + w; x++)
        ctx.set(x, floorY, 'wood')
    ctx.set(ox, floorY, 'cobblestone')
    ctx.set(upper, floorY, 'cobblestone')
    // Esquinas de tronco hasta el alero (sostienen el techo) y paredes de 2
    // de alto. Alero y cumbrera en 2 filas: la casa entera mide 5 teselas y
    // cabe en el viewport (con 3 filas de techo no se veía nunca completa).
    for (let dy = 1; dy <= 2; dy++) {
        ctx.set(ox, floorY + dy, 'tronco')
        ctx.set(upper, floorY + dy, 'tronco')
    }
    ctx.set(ox, floorY + 1, 'air')     // puerta
    // Alero de una tesela por lado (hojas) y cumbrera corta.
    for (let x = ox - 1; x <= upper + 1; x++)
        ctx.set(x, floorY + 3, roof)
    const mid = ox + Math.floor(w / 2)
    ctx.set(mid, floorY + 4, roof)
    if (w >= 6)
        ctx.set(mid - 1, floorY + 4, roof)
    // Interior despejado (por si el terreno traía árbol/raíz en la foto).
    for (let x = ox + 1; x < upper; x++) {
        ctx.set(x, floorY + 1, 'air')
        ctx.set(x, floorY + 2, 'air')
    }
    // Cama sobre el suelo, junto a la pared derecha; cofre a su lado.
    const bedAt = { x: upper - 1, y: floorY + 1 }
    ctx.set(bedAt.x, bedAt.y, 'cama')
    let chestAt = null
    if (chestTable) {
        chestAt = { x: ox + 1, y: floorY + 1 }
        ctx.set(chestAt.x, chestAt.y, 'cofre')
        ctx.chest?.(chestAt.x, chestAt.y, chestTable)
    }
    if (loot === 'horno')
        ctx.set(ox + 2, floorY + 1, 'horno')
    // Antorcha EN EL SUELO junto a la cama: colgada de una pared inexistente
    // flotaba en el aire (solo hay postes en las esquinas).
    if (w >= 5)
        ctx.set(upper - 2, floorY + 1, 'antorcha')
    // Copas de árbol que cuelgan sobre el tejado.
    clearCanopy(ctx, ox - 1, upper + 1, floorY + 6, 6)
    return {
        floorY, doorX: ox, bedAt, chestAt,
        insideX: ox + 1, insideY: floorY + 1, w, estilo,
    }
}

/** Granja: surco labrado con trigo maduro y un cubo de agua al final. */
function buildFarm(ctx, surfaces, ox, cols) {
    const floorY = surfaces[ox]
    levelColumns(ctx, surfaces, ox, ox + cols, floorY, 'tierra')
    for (let x = ox; x < ox + cols; x++) {
        ctx.set(x, floorY, 'labrada')
        ctx.set(x, floorY + 1, 'trigo-4')
    }
    // Un extremo húmedo junto al agua.
    ctx.set(ox + cols, floorY, 'tierra')
    ctx.set(ox + cols, floorY + 1, 'agua')
    return { floorY, x: ox + 1, y: floorY + 1 }
}

/** Puesto de mercado: dos postes, tejadillo de hojas y mesa de trabajo. */
function buildStall(ctx, surfaces, ox) {
    const floorY = surfaces[ox]
    levelColumns(ctx, surfaces, ox, ox + 2, floorY, 'tierra')
    ctx.set(ox, floorY, 'tierra')
    ctx.set(ox + 1, floorY, 'tierra')
    ctx.set(ox + 2, floorY, 'tierra')
    ctx.set(ox, floorY + 1, 'tronco')
    ctx.set(ox + 2, floorY + 1, 'tronco')
    for (let x = ox; x <= ox + 2; x++)
        ctx.set(x, floorY + 2, 'hojas')
    ctx.set(ox + 1, floorY + 2, 'hojas')
    ctx.set(ox + 1, floorY + 1, 'trabajo')
    return { floorY, x: ox + 1, y: floorY + 1, tableAt: { x: ox + 1, y: floorY + 1 } }
}

/**
 * V6-C: plaza con pozo y antorchas. Se apoya en la foto de superficies ya
 * tomada, así que se adapta al relieve como las casas. El pozo es agua real
 * rodeada de piedra; las antorchas dan iluminación nocturna a la calle.
 */
function buildPlaza(ctx, surfaces, ox, width = 5) {
    for (let x = ox; x < ox + width; x++) {
        const sy = surfaces[x]
        if (sy == null)
            continue
        ctx.set(x, sy, 'tierra')
        for (let y = sy + 1; y <= sy + 3; y++)
            ctx.set(x, y, 'air')
    }
    const cx = ox + Math.floor(width / 2)
    const sy = surfaces[cx]
    if (sy != null) {
        for (let x = cx - 1; x <= cx + 1; x++)
            ctx.set(x, sy, 'cobblestone')
        ctx.set(cx, sy, 'agua')
        ctx.set(cx - 1, sy + 1, 'cobblestone')
        ctx.set(cx + 1, sy + 1, 'cobblestone')
        ctx.set(cx, sy + 2, 'cobblestone')
    }
    for (const x of [ox, ox + width - 1]) {
        const y = surfaces[x]
        if (y != null)
            ctx.set(x, y + 1, 'antorcha')
    }
    // El ancla de la plaza debe ser un punto TRANSITABLE: el centro es el
    // agua del pozo y está rodeado de piedra, así que nav no puede salir.
    const px = ox + width - 1
    return { x: px, y: (surfaces[px] ?? sy) + 1 }
}

/** Aldea completa (llanura o bosque): casas, almacén, plaza, granja y puesto. */
function buildVillage(ctx, estilo) {
    const rng = ctx.rng
    const ox = ctx.x
    const houseCount = 2 + Math.floor(rng() * 2) // 2-3 viviendas
    const widths = []
    for (let i = 0; i < houseCount; i++)
        widths.push(5 + Math.floor(rng() * 2)) // 5-6
    const storeW = 6
    const farmCols = 4 + Math.floor(rng() * 2) // 4-5 surcos
    const plazaW = 5
    const gap = 3
    // Huella total para la foto de superficies ANTES de escribir nada.
    let cursor = ox
    const houseOx = []
    for (let i = 0; i < houseCount; i++) {
        houseOx.push(cursor)
        cursor += widths[i] + gap
    }
    const storeOx = cursor
    cursor += storeW + gap
    const plazaOx = cursor
    cursor += plazaW + gap
    const farmOx = cursor
    cursor += farmCols + 2
    const stallOx = cursor
    const endX = stallOx + 3
    const surfaces = snap(ctx, ox, endX)

    const sid = ctx.settlement?.({ name: villageName(rng) }) ?? null
    const houses = []
    for (let i = 0; i < houseCount; i++) {
        const h = buildHouse(ctx, surfaces, houseOx[i], widths[i], estilo)
        houses.push(h)
        ctx.home?.(h.insideX, h.insideY, h.bedAt)
    }
    const store = buildHouse(ctx, surfaces, storeOx, storeW,
        estilo === 'bosque' ? 'bosque' : 'almacen',
        { chestTable: 'aldea-almacen', loot: estilo === 'bosque' ? null : 'horno' })
    ctx.home?.(store.insideX, store.insideY, store.bedAt)
    const plaza = buildPlaza(ctx, surfaces, plazaOx, plazaW)
    const farm = buildFarm(ctx, surfaces, farmOx, farmCols)
    const stall = buildStall(ctx, surfaces, stallOx)

    // V6-C: camino CONTINUO y transitable. Antes sólo se pintaba la tesela
    // de superficie: con desniveles, hojas y cultivos encima, game/nav.js
    // no encontraba camino de la plaza a la granja. Ahora se nivela a una
    // cota común (sin borrar puertas) y se despeja la altura de un cuerpo.
    const roadXs = []
    for (let x = ox; x <= endX; x++) {
        const insideHouse = houses.some(h => x >= h.doorX && x < h.doorX + h.w) ||
            (x >= storeOx && x < storeOx + storeW)
        if (insideHouse || (x >= plazaOx && x < plazaOx + plazaW) ||
            (x >= farmOx && x <= farmOx + farmCols + 1))
            continue
        if (surfaces[x] != null)
            roadXs.push(x)
    }
    const roadY = roadXs.reduce((m, x) => Math.max(m, surfaces[x]), 0) + 1
    for (const x of roadXs) {
        const sy = surfaces[x]
        for (let y = sy + 1; y < roadY; y++)
            ctx.set(x, y, 'tierra')
        ctx.set(x, roadY, 'tierra')
        ctx.set(x, roadY + 1, 'air')
        ctx.set(x, roadY + 2, 'air')
    }
    // Rampas en entradas: casa/plaza y plaza/granja quedan unidas aunque su
    // suelo esté más alto o más bajo que la cota del camino (nav sólo sube 1).
    const ramps = [plazaOx - 1, plazaOx + plazaW, farmOx - 1, farmOx + farmCols + 2,
        ...houses.flatMap(h => [h.doorX - 1, h.doorX, h.doorX + h.w]),
        storeOx - 1, storeOx + storeW]
    for (const x of ramps) {
        const sy = surfaces[x]
        if (sy == null)
            continue
        if (sy < roadY)
            for (let y = sy + 1; y <= roadY; y++)
                ctx.set(x, y, 'tierra')
        else if (sy > roadY)
            for (let y = roadY + 1; y <= sy + 1; y++)
                ctx.set(x, y, 'air')
        ctx.set(x, roadY + 1, 'air')
        ctx.set(x, roadY + 2, 'air')
    }
    // El ancla de la plaza es la calle junto al pozo, no el agua del pozo.
    ctx.workplace?.('plaza', plazaOx - 1, roadY)
    plaza.x = plazaOx - 1
    plaza.y = roadY

    // Puestos del asentamiento y habitantes enlazados por índice.
    const farmWp = ctx.workplace?.('granja', farm.x, farm.y) ?? null
    const storeWp = ctx.workplace?.('almacen', store.insideX, store.insideY) ?? null
    const stallWp = ctx.workplace?.('comercio', stall.x, stall.y) ?? null
    void farmWp; void storeWp; void stallWp
    const homes = [...houses, store]
    homes.forEach((h, i) => {
        if (i === 0)
            ctx.spawnNpc?.({
                profession: 'vecino', species: 'patatero',
                x: h.insideX, y: h.insideY, role: 'home', index: i,
                variant: clampVariant(rng), settlementId: sid,
            })
        else if (i === 1)
            ctx.spawnNpc?.({
                profession: 'transportista', species: 'patatero',
                x: h.insideX, y: h.insideY, role: 'home', index: i,
                variant: clampVariant(rng), settlementId: sid,
            })
    })
    ctx.spawnNpc?.({
        profession: 'agricultor', species: 'patatero',
        x: farm.x, y: farm.y, role: 'work', index: 0,
        variant: clampVariant(rng), settlementId: sid,
    })
    ctx.spawnNpc?.({
        profession: 'comerciante', species: 'patatero',
        x: stall.x + 1, y: stall.y, role: 'work', index: 2,
        variant: clampVariant(rng), settlementId: sid,
    })
    return { settlementId: sid, houses: homes.length, plaza, farm, stall }
}

/** Ruina: muros rotos de cobblestone, escombros, vegetación y botín. */
function buildRuina(ctx) {
    const ox = ctx.x
    const w = 9
    const surfaces = snap(ctx, ox, ox + w - 1)
    const floorY = surfaces[ox + Math.floor(w / 2)]
    levelColumns(ctx, surfaces, ox, ox + w - 1, floorY, 'tierra')
    // Suelo derruido: piedra con huecos de tierra y cascotes sueltos.
    const holes = new Set([2, 5, 7])
    for (let x = ox; x < ox + w; x++) {
        ctx.set(x, floorY, holes.has(x - ox) ? 'tierra' : 'cobblestone')
        ctx.set(x, floorY + 1, 'air')
        ctx.set(x, floorY + 2, 'air')
        ctx.set(x, floorY + 3, 'air')
    }
    // Muro trasero con perfil de derrumbe: alto en los extremos, hundido en el
    // centro. Sin agujeros en mitad del muro (quedaban trozos flotando).
    const heights = [3, 3, 2, 1, 0, 1, 2, 3, 3]
    for (let i = 0; i < w; i++) {
        for (let dy = 1; dy <= heights[i]; dy++)
            ctx.set(ox + i, floorY + dy, 'cobblestone')
    }
    // Escombros: cascotes sueltos sobre el suelo derruido.
    ctx.set(ox + 3, floorY + 1, 'piedra-suelta')
    ctx.set(ox + 6, floorY + 1, 'piedra-suelta')
    // Vegetación que reclama el sitio (en bioma seco no crece).
    let biome = ''
    try { biome = ctx.biomeAt?.(ox) ?? '' } catch {}
    if (biome !== 'seco') {
        ctx.set(ox + 1, floorY + 1, 'arbusto')
        ctx.set(ox + 7, floorY + 1, 'flor-azul')
    }
    // Botín: cama podrida y cofre al abrigo de las dos columnas altas.
    ctx.set(ox + 5, floorY + 1, 'cama')
    ctx.set(ox + 2, floorY + 1, 'cofre')
    ctx.chest?.(ox + 2, floorY + 1, 'ruina')
    clearCanopy(ctx, ox, ox + w - 1, floorY + 4, 6)
    return { floorY }
}

/** Cabaña de refugio: casa pequeña de bosque con cofre y cama. */
function buildCabana(ctx) {
    const ox = ctx.x
    const surfaces = snap(ctx, ox, ox + 6)
    const h = buildHouse(ctx, surfaces, ox, 5, 'bosque', { chestTable: 'cabana' })
    ctx.set(ox + 5, h.floorY, 'tierra')
    ctx.set(ox + 6, h.floorY, 'tierra')
    ctx.set(ox + 5, h.floorY + 1, 'antorcha')
    return h
}

/**
 * Mina vieja: pozo vertical con escalera de mano, marco de tronco en la boca,
 * forro de cobblestone, antorcha a media profundidad y veta al fondo.
 * Un pozo se lee como mina en 2D y no necesita una ladera; la galería
 * horizontal anterior solo funcionaba si había colina y si no parecía un muro.
 */
function buildMina(ctx) {
    const ox = ctx.x
    const depth = 7
    const surfaces = snap(ctx, ox - 1, ox + 3)
    const surfaceY = surfaces[ox + 1] ?? surfaces[ox]
    const bottom = surfaceY - depth
    // Pozo de 2 de ancho, con escalera de mano en la columna izquierda.
    for (let y = bottom + 1; y <= surfaceY; y++) {
        ctx.set(ox + 1, y, 'air')
        ctx.set(ox + 2, y, 'air')
        ctx.set(ox + 1, y, 'ladder')
    }
    // Forro de piedra a ambos lados y suelo firme al fondo.
    for (let y = bottom; y <= surfaceY + 1; y++) {
        ctx.set(ox, y, 'cobblestone')
        ctx.set(ox + 3, y, 'cobblestone')
    }
    ctx.set(ox + 1, bottom, 'cobblestone')
    ctx.set(ox + 2, bottom, 'cobblestone')
    // Boca: marco de tronco con dintel a ambos lados del pozo.
    ctx.set(ox, surfaceY + 1, 'tronco')
    ctx.set(ox + 3, surfaceY + 1, 'tronco')
    ctx.set(ox, surfaceY + 2, 'tronco')
    ctx.set(ox + 3, surfaceY + 2, 'tronco')
    ctx.set(ox + 1, surfaceY + 2, 'tronco')
    ctx.set(ox + 2, surfaceY + 2, 'tronco')
    // Vetas en el forro (se ven al bajar) y antorcha a media profundidad.
    ctx.set(ox, bottom + 2, 'carbon-mineral')
    ctx.set(ox + 3, bottom + 3, 'hierro-mineral')
    ctx.set(ox + 3, bottom + 5, 'cobre-mineral')
    ctx.set(ox, bottom + 4, 'carbon-mineral')
    ctx.set(ox + 2, bottom + 1, 'antorcha')
    // Cofre al fondo, junto al pie de la escalera.
    ctx.set(ox + 2, bottom + 1, 'cofre')
    ctx.chest?.(ox + 2, bottom + 1, 'mina')
    // Escombros junto a la boca, en la superficie.
    ctx.set(ox - 1, surfaceY + 1, 'piedra-suelta')
    clearCanopy(ctx, ox - 1, ox + 4, surfaceY + 3, 7)
    return { floorY: surfaceY }
}

/** Santuario patatero: plataforma, pilares con antorcha y cofre votivo. */
function buildSantuario(ctx) {
    const ox = ctx.x
    const surfaces = snap(ctx, ox, ox + 6)
    const floorY = surfaces[ox + 3]
    levelColumns(ctx, surfaces, ox, ox + 6, floorY, 'tierra')
    for (let x = ox; x <= ox + 6; x++)
        ctx.set(x, floorY, 'cobblestone')
    // Dos pilares de tronco con antorcha y dintel de hojas.
    for (const px of [ox, ox + 6]) {
        ctx.set(px, floorY + 1, 'tronco')
        ctx.set(px, floorY + 2, 'tronco')
        ctx.set(px, floorY + 3, 'antorcha')
    }
    for (let x = ox; x <= ox + 6; x++)
        ctx.set(x, floorY + 3, 'hojas')
    // Pedestal central con el ídolo: bloque de empanadillas sobre tronco.
    ctx.set(ox + 3, floorY + 1, 'tronco')
    ctx.set(ox + 3, floorY + 2, 'empanadillas')
    ctx.set(ox + 2, floorY + 1, 'flor')
    ctx.set(ox + 4, floorY + 1, 'flor-azul')
    ctx.set(ox + 1, floorY + 1, 'cofre')
    ctx.chest?.(ox + 1, floorY + 1, 'santuario')
    return { floorY }
}

let vanillaRegistered = false

/** Registra las 6 estructuras vanilla y sus tablas de botín (idempotente). */
export function registerVanillaStructures() {
    if (vanillaRegistered)
        return true
    vanillaRegistered = true
    const reg = getRegistries()
    const has = id => Boolean(reg?.structures?.[id])
    const lootDefs = [
        {
            id: 'aldea-almacen', rolls: [
                { id: 'papa', amount: 3, chance: 1 },
                { id: 'trigo-4', amount: 4, chance: 0.85 },
                { id: 'ficha', amount: 2, chance: 0.5 },
                { id: 'antorcha', amount: 2, chance: 0.6 },
                { id: 'empanadillas', amount: 1, chance: 0.4 },
                { id: 'semilla-trigo', amount: 3, chance: 0.6 },
            ],
        },
        {
            id: 'ruina', rolls: [
                { id: 'papa', amount: 2, chance: 0.9 },
                { id: 'ficha', amount: 3, chance: 0.45 },
                { id: 'pico-piedra', amount: 1, chance: 0.3 },
                { id: 'carbon', amount: 4, chance: 0.6 },
                { id: 'flor-azul', amount: 1, chance: 0.5 },
            ],
        },
        {
            id: 'cabana', rolls: [
                { id: 'papa', amount: 2, chance: 1 },
                { id: 'antorcha', amount: 2, chance: 0.7 },
                { id: 'trigo-4', amount: 3, chance: 0.7 },
                { id: 'ficha', amount: 1, chance: 0.35 },
            ],
        },
        {
            id: 'mina', rolls: [
                { id: 'carbon', amount: 6, chance: 1 },
                { id: 'cobre-crudo', amount: 3, chance: 0.7 },
                { id: 'hierro-crudo', amount: 2, chance: 0.5 },
                { id: 'antorcha', amount: 4, chance: 0.8 },
                { id: 'ficha', amount: 2, chance: 0.4 },
            ],
        },
        {
            id: 'santuario', rolls: [
                { id: 'ficha', amount: 3, chance: 0.8 },
                { id: 'empanadillas', amount: 2, chance: 0.8 },
                { id: 'papa-cocida', amount: 2, chance: 0.7 },
                { id: 'flor-azul', amount: 2, chance: 0.6 },
            ],
        },
    ]
    for (const def of lootDefs)
        if (!reg?.lootTables?.[def.id])
            registerLootTable(def)

    const defs = [
        {
            id: 'aldea-llanura', frequency: 0.03,
            biomes: ['llano', 'patatero', 'húmedo'],
            build: ctx => buildVillage(ctx, 'llanura'),
        },
        {
            id: 'aldea-bosque', frequency: 0.03,
            biomes: ['bosque', 'húmedo'],
            build: ctx => buildVillage(ctx, 'bosque'),
        },
        {
            id: 'ruina', frequency: 0.08,
            biomes: ['llano', 'seco', 'bosque', 'patatero', 'húmedo'],
            build: buildRuina,
        },
        {
            id: 'cabana', frequency: 0.06,
            biomes: ['llano', 'bosque', 'húmedo', 'patatero'],
            build: buildCabana,
        },
        {
            id: 'mina-vieja', frequency: 0.08, subsurface: true,
            biomes: ['montana', 'seco'],
            build: buildMina,
        },
        {
            id: 'santuario-patatero', frequency: 0.04,
            biomes: ['patatero', 'llano', 'seco'],
            build: buildSantuario,
        },
    ]
    for (const def of defs)
        if (!has(def.id))
            registerStructure(def)
    return true
}

export const VANILLA_STRUCTURE_IDS = [
    'aldea-llanura', 'aldea-bosque', 'ruina', 'cabana', 'mina-vieja', 'santuario-patatero',
]

export default registerVanillaStructures
