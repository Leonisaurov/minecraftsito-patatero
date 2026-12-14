"use strict"

import { BLOCKS, ITEMS } from "../graphics/game_assets.js"
import { loadImage } from "../graphics/image.js"
import { getRegistries } from "../mods/api.js"

// Etapa IV-B: gráficos de reserva para los ids nuevos cuyo PNG/entrada en
// game_assets.js aporta C al integrar. Sin esto, en este worktree los ids
// serían `undefined` y romperían mapa/recetas; con esto el juego arranca y
// el icono usa la textura de un bloque hermano ya cargado (placeholder de
// este worktree; al integrar, la entrada real de C manda). Si C ya añadió la
// entrada real, no se toca. También se espejan en el registro de mods (owner
// core) para que knownMaterialId/smelt de mods los reconozcan.
const FALLBACK_BLOCKS_IV = {
    'cobre-mineral': 'carbon-mineral', 'tolva': 'cobblestone', 'conducto': 'wood',
    'clasificador': 'cofre', 'fabrica': 'trabajo', 'segadora': 'trigo-4',
}
const FALLBACK_ITEMS_IV = { 'cobre-crudo': 'hierro-crudo', 'lingote-cobre': 'lingote-hierro' }
for (const [id, placeholder] of Object.entries(FALLBACK_BLOCKS_IV)) {
    if (!BLOCKS[id])
        BLOCKS[id] = { name: id, id, texture: id, img: BLOCKS[placeholder]?.img ?? loadImage(`assets/images/${id}.png`) }
    try {
        const reg = getRegistries()
        reg.blocks ??= Object.create(null)
        reg.blocks[id] ??= { id, texture: id }
        reg.blockOwners ??= Object.create(null)
        reg.blockOwners[id] ??= 'core'
    } catch {}
}
for (const [id, placeholder] of Object.entries(FALLBACK_ITEMS_IV)) {
    if (!ITEMS[id])
        ITEMS[id] = { name: id, id, texture: id, img: ITEMS[placeholder]?.img ?? loadImage(`assets/images/${id}.png`) }
    if (!BLOCKS[id])
        BLOCKS[id] = ITEMS[id]
    try {
        const reg = getRegistries()
        reg.items ??= Object.create(null)
        reg.items[id] ??= { id, texture: id }
        reg.itemOwners ??= Object.create(null)
        reg.itemOwners[id] ??= 'core'
    } catch {}
}

// Bloques decorativos que se atraviesan por completo. No son aire (se pueden
// romper, guardar y dibujar), pero NO ofrecen pared ni suelo al jugador.
const PASSABLE = new Set([
    'air',
    'agua',
    'flor',
    'cat-flower',
    'trigo',
    'trigo-2',
    'trigo-3',
    'trigo-4',
    // Etapas de cultivo de Etapa III (papa/zanahoria): plantas atravesables;
    // el registro con recordatorio de crecimiento vive en shell/farms.js.
    'papa-1',
    'papa-2',
    'papa-3',
    'zanahoria-1',
    'zanahoria-2',
    'zanahoria-3',
    // Decoración Etapa III (C): arbusto/flores/piedra suelta/papa silvestre
    // y la antorcha son atravesables (sin pared ni suelo).
    'arbusto',
    'flor-azul',
    'flor-amarilla',
    'piedra-suelta',
    'papa-silvestre',
    'antorcha',
    // Etapa V: la puerta ABIERTA se atraviesa (antes el swap puerta→
    // puerta-abierta dejaba la tesela sólida y nadie podía pasar).
    'puerta-abierta',
    // Etapa V-C: la cama es decorativa atravesable (mueble bajo en la
    // tesela de suelo de las casas; el habitante duerme "en" ella lógicamente
    // vía hogar, no necesita colisión propia).
    'cama',
])

export const idOf = graphic => graphic?.id ?? graphic?.name

/**
 * @param {any} graphic bloque devuelto por Map.get
 * @returns {boolean} true si detiene al jugador
 */
export function isSolidBlock(graphic) {
    if (graphic == null)
        return false
    const id = idOf(graphic)
    return id != null && !PASSABLE.has(id)
}

/**
 * ¿Sólido en (x, y) sin asignar un Cord por consulta? La física consulta
 * decenas de celdas por sub-step (hasta 6 sub-steps/frame): cada `new Cord`
 * era basura garantizada en el hot path. Un mapa stub sin getXY cae a get()
 * con un objeto plano (solo en arneses, nunca en el juego).
 */
export function isSolidAt(map, x, y) {
    if (!map)
        return false
    const block = typeof map.getXY === 'function'
        ? map.getXY(x, y)
        : map.get?.({ x, y })
    return isSolidBlock(block)
}

/**
 * Segundos a mano desnuda para romper cada bloque (`Infinity` = no minable:
 * aire/agua nunca se minan y command/bedrock son irrompibles por minería;
 * el bedrock además lo protege estructuralmente `map.isBedrock`).
 */
export const HARDNESS = Object.freeze({
    'hojas': 0.15, 'flor': 0.15, 'cat-flower': 0.15,
    'trigo': 0.15, 'trigo-2': 0.15, 'trigo-3': 0.15, 'trigo-4': 0.15,
    'papa-1': 0.15, 'papa-2': 0.15, 'papa-3': 0.15,
    'zanahoria-1': 0.15, 'zanahoria-2': 0.15, 'zanahoria-3': 0.15,
    'arbusto': 0.15, 'flor-azul': 0.15, 'flor-amarilla': 0.15,
    'piedra-suelta': 0.3, 'papa-silvestre': 0.15, 'antorcha': 0.15,
    'agua': Infinity, 'air': Infinity,
    'tierra': 0.4, 'pasto': 0.4, 'grass': 0.4,
    'labrada': 0.4, 'labrada-humeda': 0.4,
    'tronco': 0.9, 'wood': 0.8, 'trabajo': 0.9, 'cofre': 0.9,
    'cobblestone': 2.4, 'horno': 1.8, 'empanadillas': 1.8, 'Empanadillas': 1.8,
    'carbon-mineral': 2.4, 'hierro-mineral': 3.2, 'cobre-mineral': 2.8,
    // Etapa IV-B: transporte/máquinas (sólidos; el conducto es sólido como
    // bloque aunque su tránsito interno sea un buffer, contrato §B).
    'tolva': 1.2, 'conducto': 0.8, 'clasificador': 1.2, 'fabrica': 2.0, 'segadora': 1.5,
    'ladder': 0.3, 'tnt': 0.2, 'tnt-1': 0.2, 'tnt-2': 0.2, 'tienda': 0.8,
    'command': Infinity, 'bedrock': Infinity, 'bloque-comandos': Infinity,
})

export const hardnessFor = id => {
    const key = typeof id === 'string' ? id : idOf(id)
    return key != null && Object.prototype.hasOwnProperty.call(HARDNESS, key)
        ? HARDNESS[key] : 0.8
}

export const isMineableId = id => Number.isFinite(hardnessFor(id))

const idOrNull = value => typeof value === 'string' ? value : idOf(value)

/**
 * Multiplicador de velocidad de la herramienta en mano (`heldId`: id string,
 * gráfico o null = mano desnuda → 1). El metadato de un mod
 * (`getRegistries().items[id].tool = {speed, types[]}`) manda sobre la tabla
 * core cuando `types` incluye el bloque (o `'*'`). Sin herramienta adecuada
 * se mina a velocidad base (nunca imposible).
 */
export function toolSpeedFor(heldId, blockId) {
    const held = idOrNull(heldId)
    const block = idOrNull(blockId)
    if (!held || held === 'air')
        return 1
    try {
        const meta = getRegistries()?.items?.[held]?.tool
        if (meta && Number.isFinite(Number(meta.speed)) && Number(meta.speed) > 0) {
            const types = meta.types ?? meta.type ?? []
            if (types === '*' || (Array.isArray(types) && (types.includes('*') || types.includes(block))))
                return Number(meta.speed)
        }
    } catch {}
    const stoneLike = ['cobblestone', 'horno', 'tierra', 'pasto', 'grass',
        'labrada', 'labrada-humeda', 'carbon-mineral', 'hierro-mineral', 'cobre-mineral', 'empanadillas']
    switch (held) {
        case 'pico':
            return stoneLike.includes(block) ? 3 : 1
        case 'pico-piedra':
            return stoneLike.includes(block) ? 4.5 : 1
        case 'pico-hierro':
            return stoneLike.includes(block) ? 6 : 1
        case 'pala':
            return ['tierra', 'pasto', 'grass', 'labrada', 'labrada-humeda'].includes(block) ? 3 : 1
        case 'azada':
            // Labrar en sí es INTERACT instantáneo (player.js + farms.js);
            // si la azada se usa para romper a mano, vale ×3 en suelo.
            return ['tierra', 'pasto', 'grass', 'labrada', 'labrada-humeda'].includes(block) ? 3 : 1
        case 'hacha':
            return ['tronco', 'wood', 'trabajo', 'cofre', 'hojas'].includes(block) ? 3 : 1
        default:
            return 1
    }
}

/**
 * Durabilidad en usos (Etapa III-B): solo herramientas. Cifras justificadas
 * por material y ritmo de uso medido en la progresión: la madera rinde para
 * la fase inicial (~60 bloques), la piedra cubre la fase media (~2×) y el
 * hierro (~4×) la construcción larga; la azada solo se gasta labrando (uso
 * esporádico) y las espadas aguantan más golpes que bloques porque el
 * combate es intermitente frente a la minería continua.
 */
export const TOOL_DURABILITY = Object.freeze({
    pico: 60,
    'pico-piedra': 130,
    'pico-hierro': 250,
    pala: 60,
    hacha: 60,
    azada: 90,
    espada: 200,
    'espada-piedra': 300,
    'espada-hierro': 450,
})

/** Daño por golpe en metadato para el combate de A (Etapa III): puño = 1. */
export const TOOL_DAMAGE = Object.freeze({
    espada: 2,
    'espada-piedra': 3,
    'espada-hierro': 5,
})

const idStr = value => typeof value === 'string' ? value : idOf(value)

export const isToolId = id => {
    const key = idStr(id)
    if (key == null)
        return false
    if (Object.prototype.hasOwnProperty.call(TOOL_DURABILITY, key))
        return true
    try {
        return getRegistries()?.items?.[key]?.tool != null
    } catch {
        return false
    }
}

/** Usos plenos del tipo (una entrada sin `durability` = herramienta nueva). */
export const maxDurabilityFor = id => {
    const key = idStr(id)
    if (key == null)
        return null
    if (Object.prototype.hasOwnProperty.call(TOOL_DURABILITY, key))
        return TOOL_DURABILITY[key]
    try {
        const meta = getRegistries()?.items?.[key]?.tool
        const uses = Number(meta?.durability ?? meta?.uses)
        return Number.isFinite(uses) && uses > 0 ? Math.floor(uses) : null
    } catch {
        return null
    }
}

export const toolDamageFor = id => {
    const key = idStr(id)
    if (key == null)
        return null
    if (Object.prototype.hasOwnProperty.call(TOOL_DAMAGE, key))
        return TOOL_DAMAGE[key]
    try {
        const dmg = Number(getRegistries()?.items?.[key]?.damage)
        return Number.isFinite(dmg) && dmg > 0 ? dmg : null
    } catch {
        return null
    }
}

/** Tope de pila por id: 1 en herramientas y en el cubo reutilizable, 64 en el resto. */
export function stackLimitFor(id) {
    const key = idStr(id)
    if (key === 'cubo')
        return 1
    return isToolId(key) ? 1 : 64
}

/**
 * Tabla de alimentos core (Etapa III-B), consultada por Survival vía su
 * `registerFood` (un mod puede sobrescribir cualquier valor). El trigo en
 * grano (`trigo-4`) NO se come: solo se cocina en el horno (empanadillas);
 * la leche limpia los efectos negativos si la fachada de efectos existe.
 */
export const FOODS = Object.freeze({
    empanadillas: Object.freeze({ hunger: 8 }),
    papa: Object.freeze({ hunger: 3 }),
    'papa-cocida': Object.freeze({ hunger: 7 }),
    zanahoria: Object.freeze({ hunger: 4 }),
    huevo: Object.freeze({ hunger: 2 }),
    'huevo-cocido': Object.freeze({ hunger: 5 }),
    leche: Object.freeze({ hunger: 2 }),
})

/**
 * Botín al romper un bloque: identidad salvo las excepciones documentadas.
 * `trigo`/`trigo-2`/`trigo-3` no dan nada (solo la fase 4 da grano);
 * `hojas` no deja nada (evita farming infinito); `flor`/`cat-flower` se
 * recuperan a sí mismas; la mena `empanadillas` sigue dando empanadillas.
 * @returns {{type:any, amount:number}|null}
 */
export function dropFor(block) {
    const id = idOrNull(block)
    if (id == null)
        return null
    // Etapas inmaduras de cultivo: sin botín (igual que el trigo verde).
    // La etapa final de un cultivo CON registro la cosecha farms.js con su
    // tabla de drops; sin registro (planta salvaje/creativo) cae aquí.
    if (id === 'trigo' || id === 'trigo-2' || id === 'trigo-3' || id === 'hojas' ||
        id === 'papa-1' || id === 'papa-2' ||
        id === 'zanahoria-1' || id === 'zanahoria-2')
        return null
    if (!isMineableId(id))
        return null
    // Menas de Etapa III: carbón ×1 (player.js suma el segundo ×1-2
    // determinista por coordenada) e hierro crudo fundible.
    if (id === 'carbon-mineral')
        return ITEMS.carbon ? { type: ITEMS.carbon, amount: 1 } : null
    if (id === 'hierro-mineral')
        return ITEMS['hierro-crudo'] ? { type: ITEMS['hierro-crudo'], amount: 1 } : null
    // Etapa IV-B: la mena de cobre suelta cobre-crudo (fundible a lingote).
    if (id === 'cobre-mineral')
        return ITEMS['cobre-crudo'] ? { type: ITEMS['cobre-crudo'], amount: 1 } : null
    if (id === 'papa-3' || id === 'papa-silvestre')
        return ITEMS.papa ? { type: ITEMS.papa, amount: 1 } : null
    if (id === 'zanahoria-3')
        return ITEMS.zanahoria ? { type: ITEMS.zanahoria, amount: 1 } : null
    // Puerta abierta al romperse suelta el ítem puerta (un solo ítem para
    // ambos estados; el estado abierto es derivado, no otro objeto).
    if (id === 'puerta-abierta')
        return BLOCKS.puerta ? { type: BLOCKS.puerta, amount: 1 } : null
    // El suelo labrado vuelve a ser tierra al romperse (no se apila labrada:
    // se labra con la azada).
    if (id === 'labrada' || id === 'labrada-humeda')
        return BLOCKS.tierra ? { type: BLOCKS.tierra, amount: 1 } : null
    const type = BLOCKS[id] ?? BLOCKS[id.toLowerCase()] ?? ITEMS[id] ??
        (typeof block === 'object' ? block : null)
    return type ? { type, amount: 1 } : null
}

// --- Etapa IV-B: movilidad para mecanismos (§10 del contrato) ---
// Todo bloque con estado por coordenada es inmóvil SIEMPRE (horno, cofre,
// cmdblock, cultivos/labrada, máquinas y transporte, circuitos C, puertas y
// pistones). El registro de mods de A (`registerBlockMobility`) puede declarar
// movilidad por id: se lee defensivamente de getRegistries() en cada llamada
// sin cachear, y solo manda sobre ids sin estado propio conocido.
const IMMOBILE_IDS = new Set([
    'command', 'bedrock', 'bloque-comandos', 'horno', 'cofre', 'trabajo',
    'labrada', 'labrada-humeda',
    'trigo', 'trigo-2', 'trigo-3', 'trigo-4',
    'papa-1', 'papa-2', 'papa-3', 'zanahoria-1', 'zanahoria-2', 'zanahoria-3',
    'tolva', 'conducto', 'clasificador', 'fabrica', 'segadora',
    'puerta', 'puerta-abierta', 'piston', 'piston-adhesivo', 'plataforma',
    'cable', 'cable-h', 'cable-v', 'cable-x',
])

export function movableFor(id) {
    const key = idStr(id)
    if (key == null || key === 'air')
        return false
    try {
        const reg = getRegistries()
        // registerBlockMobility (api.js) escribe blockMobilities con
        // entradas {movable}; se aceptan también las claves singulares.
        const declaredRaw = reg?.blockMobility?.[key] ?? reg?.mobilities?.[key] ??
            reg?.blockMobilities?.[key] ?? reg?.blocks?.[key]?.movable
        const declared = (declaredRaw && typeof declaredRaw === 'object')
            ? declaredRaw.movable : declaredRaw
        if (declared != null && !IMMOBILE_IDS.has(key))
            return declared === true
    } catch {}
    return !IMMOBILE_IDS.has(key)
}

export default isSolidBlock
