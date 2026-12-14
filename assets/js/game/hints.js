"use strict"

/**
 * Pistas contextuales (Etapa V.6, frente B): REGLAS PURAS, sin DOM, sin
 * localStorage y sin importar ui/. Recibe eventos del juego (`break`, `place`)
 * y una instantánea periódica de la bolsa/entorno (`state`) y decide QUÉ pista
 * mostrar, como máximo una cada `minGapMs` y nunca dos veces la misma.
 *
 * El host es `shell/hints.js`: persiste los ids ya vistos, crea la vista y
 * llama a `observe`. Mantener la decisión aquí permite probar las reglas sin
 * navegador y que la UI sea una vista más de `ui/`.
 */

/** Nombres comprensibles para ids que antes sólo se veían como texto interno. */
export const DISPLAY = Object.freeze({
    tronco: { name: 'Tronco', desc: 'Madera en bruto. Golpéalo a mano para conseguir tablones.' },
    wood: { name: 'Tablón', desc: 'Madera lista para fabricar. 1 tronco da 4 tablones.' },
    stick: { name: 'Palo', desc: 'Varilla de madera: mango de herramientas y circuitos.' },
    trabajo: { name: 'Mesa de trabajo', desc: 'Abre con clic derecho: fabrica herramientas y objetos 3×3.' },
    pico: { name: 'Pico de madera', desc: 'Mina piedra y mineral más rápido que a mano.' },
    'pico-piedra': { name: 'Pico de piedra', desc: 'Pico reforzado con cantos.' },
    'pico-hierro': { name: 'Pico de hierro', desc: 'Pico reforzado con lingotes de hierro.' },
    hacha: { name: 'Hacha', desc: 'Corta troncos y madera con tres veces más rapidez.' },
    azada: { name: 'Azada', desc: 'Labra pasto o tierra para preparar cultivos.' },
    cobblestone: { name: 'Canto', desc: 'Piedra rota. Ocho cantos forman un horno.' },
    horno: { name: 'Horno', desc: 'Cocina con combustible. Ábrelo con clic derecho.' },
    cofre: { name: 'Cofre', desc: 'Guarda objetos. Ábrelo con clic derecho.' },
    'trigo-4': { name: 'Trigo maduro', desc: 'Se recolecta con la azada y se cocina en el horno.' },
    'semilla-trigo': { name: 'Semilla de trigo', desc: 'Planta sobre tierra labrada con clic derecho.' },
    'semilla-papa': { name: 'Semilla de papa', desc: 'Planta sobre tierra labrada con clic derecho.' },
    papa: { name: 'Papa', desc: 'Alimento. Córtala en semillas o cocínala.' },
    empanadillas: { name: 'Empanadillas', desc: 'Comida lista: pulsa H para comer.' },
    carbon: { name: 'Carbón', desc: 'Combustible de horno y material de ingeniería.' },
    'carbon-mineral': { name: 'Mena de carbón', desc: 'Mineral que da carbón al romperse.' },
    'hierro-mineral': { name: 'Mena de hierro', desc: 'Mineral que da hierro crudo al fundirse.' },
    'hierro-crudo': { name: 'Hierro crudo', desc: 'Se funde en el horno para obtener lingotes.' },
    'lingote-hierro': { name: 'Lingote de hierro', desc: 'Metal para herramientas y máquinas.' },
    cable: { name: 'Cable', desc: 'Conduce señales de 0 a 15. Conéctalo a fuentes y compuertas.' },
    'cable-h': { name: 'Cable horizontal', desc: 'Segmento horizontal de una línea de señal.' },
    'cable-v': { name: 'Cable vertical', desc: 'Segmento vertical de una línea de señal.' },
    'fuente-senal': { name: 'Fuente de señal', desc: 'Inyecta señal al cable cercano.' },
    fabrica: { name: 'Fábrica', desc: 'Transforma materiales automáticamente. Ábrela con clic derecho.' },
    tienda: { name: 'Puesto de comercio', desc: 'Trueque con el habitante. Ábrelo con clic derecho.' },
    patatero: { name: 'Habitante patatero', desc: 'Habla y comercia con él con clic derecho.' },
    flor: { name: 'Flor', desc: 'Planta decorativa; se recoge al romperla.' },
    agua: { name: 'Agua', desc: 'No se puede minar a mano.' },
})

const prettify = id => String(id ?? '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim()

/** Nombre visible de un bloque/item; nunca devuelve el id crudo si hay nombre. */
export const labelFor = id => {
    if (id == null || id === 'air')
        return 'Aire'
    return DISPLAY[id]?.name ?? prettify(id)
}

/** Descripción corta para tooltips o para la pista contextual. */
export const descriptionFor = id => DISPLAY[id]?.desc ?? ''

/** Textos de una línea. Ninguno abre una ventana ni bloquea el juego. */
export const HINT_TEXT = Object.freeze({
    wood: 'Conseguiste madera: abre la mochila con E y pon un tronco en la rejilla 2×2.',
    planks: 'Tablón → 4 tablones: colócalo en una casilla de la rejilla 2×2 y toma el resultado.',
    table: 'Con 4 tablones en la rejilla 2×2 fabricas una mesa de trabajo.',
    placeTable: 'Mesa en la mochila: selecciónala y haz clic derecho sobre el suelo para colocarla.',
    openTable: 'Mesa colocada: clic derecho sobre ella para abrir la rejilla 3×3.',
    tools: 'En la mesa: 3 tablones arriba y 2 palos abajo fabrican un pico.',
    stone: ' Selecciona el pico y golpea la piedra: suelta cantos para el horno.',
    furnace: 'Ocho cantos en la mesa fabrican un horno. Colócalo con clic derecho.',
    openFurnace: 'Horno colocado: clic derecho para abrirlo y meter trigo maduro + combustible.',
    chest: 'Fabrica un cofre en la mesa (8 tablones) y colócalo con clic derecho.',
    openChest: 'Cofre colocado: clic derecho para guardar objetos.',
    farm: 'Semillas en mano: labra tierra con la azada y haz clic derecho para plantar.',
    minerals: 'Carbón y hierro se funden en el horno; el lingote sirve para herramientas mejores.',
    wiring: 'Coloca un cable y una fuente de señal: la ingeniería empieza con la señal.',
    trade: 'Habitante cerca: clic derecho para hablar y comerciar.',
})

const HINT_IDS = Object.keys(HINT_TEXT)

/**
 * @param {{isSeen?:(id:string)=>boolean, minGapMs?:number, now?:()=>number}} opts
 */
export function createHintEngine({ isSeen = () => false, minGapMs = 16000, now = () => Date.now() } = {}) {
    let lastAt = -Infinity
    let pending = null

    const allowed = id => HINT_IDS.includes(id) && !isSeen(id)

    /** Pistas por estado: se comprueban en orden de progresión. */
    const stateRule = s => {
        const c = s?.counts ?? {}
        const has = id => (c[id] ?? 0) > 0
        if (has('tronco')) return 'wood'
        if (has('wood')) return 'planks'
        if (has('trabajo')) return s.workbenchPlaced ? 'openTable' : 'placeTable'
        if (s.workbenchOpen && !has('pico')) return 'tools'
        if (has('pico') && !has('cobblestone')) return 'stone'
        if (has('cobblestone') && !has('horno')) return 'furnace'
        if (has('horno')) return s.furnacePlaced ? 'openFurnace' : 'openFurnace'
        if (has('cofre')) return s.chestPlaced ? 'openChest' : 'openChest'
        if (has('semilla-trigo') || has('semilla-papa')) return 'farm'
        if (has('carbon') || has('lingote-hierro')) return 'minerals'
        if (has('cable') || has('cable-h') || has('cable-v')) return 'wiring'
        if (s.nearNpc) return 'trade'
        return null
    }

    const eventRule = event => {
        if (event?.kind === 'break') {
            if (event.blockId === 'tronco') return 'wood'
            if (event.blockId === 'cobblestone') return 'stone'
            if (event.blockId === 'carbon-mineral' || event.blockId === 'hierro-mineral') return 'minerals'
        }
        if (event?.kind === 'place') {
            if (event.blockId === 'trabajo') return 'openTable'
            if (event.blockId === 'horno') return 'openFurnace'
            if (event.blockId === 'cofre') return 'openChest'
            if (String(event.blockId ?? '').startsWith('cable')) return 'wiring'
        }
        return null
    }

    /** Devuelve `{id, text}` o null. Nunca lanza si el event/esNAP son raros. */
    const observe = (kind, payload = {}) => {
        let candidate = null
        try {
            candidate = kind === 'state' ? stateRule(payload) : eventRule({ ...payload, kind })
        } catch { return null }
        if (!candidate || !allowed(candidate))
            return null
        // Un evento puede adelantarse a la instantánea; se guarda y se emite
        // en cuanto pase el enfriamiento, sin repetir nunca el mismo id.
        if (now() - lastAt < minGapMs) {
            if (!pending)
                pending = candidate
            return null
        }
        const id = pending ?? candidate
        pending = null
        if (!allowed(id))
            return null
        lastAt = now()
        return { id, text: HINT_TEXT[id] }
    }

    return {
        observe,
        get pending() { return pending },
        ids: HINT_IDS.slice(),
        reset() { lastAt = -Infinity; pending = null },
    }
}

export default createHintEngine
