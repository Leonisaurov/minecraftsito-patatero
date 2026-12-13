import { loadImage } from "./image.js";

// Prefijo RELATIVO al documento (`assets/images/...`, sin barra inicial):
// así el juego carga igual en la raíz del dominio que servido desde un
// subdirectorio (p. ej. GitHub Pages en /<repo>/game.html). No usar rutas
// absolutas propias desde el documento.
export const dry = path => ({
    name: path,
    img: loadImage(`assets/images/${path}.png`),
})

/**
    * @enum
    */
export const BLOCKS = {
    grass: dry('pasto'),
    empanadillas: dry('Empanadillas'),
    air: dry('air'),
    cobblestone: dry('cobblestone'),
    command: dry('command'),
    'bloque-comandos': dry('bloque-comandos'),
    flor: dry('flor'),
    agua: dry('agua'),
    hojas: dry('hojas'),
    horno: dry('horno'),
    ladder: dry('ladder'),
    pasto: dry('pasto'),
    tienda: dry('tienda'),
    tierra: dry('tierra'),
    'tnt-1': dry('tnt-1'),
    'tnt-2': dry('tnt-2'),
    tnt: dry('tnt'),
    trabajo: dry('trabajo'),
    'trigo-2': dry('trigo-2'),
    'trigo-3': dry('trigo-3'),
    'trigo-4': dry('trigo-4'),
    trigo: dry('trigo'),
    tronco: dry('tronco'),
    wood: dry('wood'),
    'cat-flower': dry('cat-flower'),
    cofre: dry('cofre'),
    // Etapa III (C+B): entradas VISUALES aditivas. La metadata (pasable/
    // drop/dureza) es del frente B en game/blocks.js: nieve (sólida),
    // arbusto/flor-azul/flor-amarilla/piedra-suelta/papa-silvestre
    // (pasables; papa-silvestre con drop `papa`), labrada(-humeda),
    // antorcha (emisor de luz radio 4), menas y etapas de cultivo.
    nieve: dry('nieve'),
    arbusto: dry('arbusto'),
    'flor-azul': dry('flor-azul'),
    'flor-amarilla': dry('flor-amarilla'),
    'piedra-suelta': dry('piedra-suelta'),
    'papa-silvestre': dry('papa-silvestre'),
    labrada: dry('labrada'),
    'labrada-humeda': dry('labrada-humeda'),
    antorcha: dry('antorcha'),
    'carbon-mineral': dry('carbon-mineral'),
    'hierro-mineral': dry('hierro-mineral'),
    'papa-1': dry('papa-1'),
    'papa-2': dry('papa-2'),
    'papa-3': dry('papa-3'),
    'zanahoria-1': dry('zanahoria-1'),
    'zanahoria-2': dry('zanahoria-2'),
    'zanahoria-3': dry('zanahoria-3'),
    // Etapa IV (C): entradas VISUALES de TODOS los ids nuevos de A/B/C
    // (metadata en blocks.js de B: puerta sólida / puerta-abierta pasable,
    // cables pasables, pistones/plataforma/tolva/etc. sólidos).
    cable: dry('cable'),
    'cable-h': dry('cable-h'),
    'cable-v': dry('cable-v'),
    'cable-x': dry('cable-x'),
    palanca: dry('palanca'),
    boton: dry('boton'),
    'placa-presion': dry('placa-presion'),
    'fuente-senal': dry('fuente-senal'),
    'lampara-senal': dry('lampara-senal'),
    'lampara-senal-encendida': dry('lampara-senal-encendida'),
    repetidor: dry('repetidor'),
    inversor: dry('inversor'),
    'compuerta-and': dry('compuerta-and'),
    'compuerta-or': dry('compuerta-or'),
    'compuerta-xor': dry('compuerta-xor'),
    'memoria-sr': dry('memoria-sr'),
    contador: dry('contador'),
    comparador: dry('comparador'),
    temporizador: dry('temporizador'),
    'detector-flanco': dry('detector-flanco'),
    'sensor-jugador': dry('sensor-jugador'),
    'sensor-criatura': dry('sensor-criatura'),
    'sensor-luz': dry('sensor-luz'),
    'sensor-hora': dry('sensor-hora'),
    'sensor-cultivo': dry('sensor-cultivo'),
    'sensor-inventario': dry('sensor-inventario'),
    'sensor-horno': dry('sensor-horno'),
    tolva: dry('tolva'),
    conducto: dry('conducto'),
    clasificador: dry('clasificador'),
    fabrica: dry('fabrica'),
    segadora: dry('segadora'),
    puerta: dry('puerta'),
    'puerta-abierta': dry('puerta-abierta'),
    piston: dry('piston'),
    'piston-adhesivo': dry('piston-adhesivo'),
    plataforma: dry('plataforma'),
    'cobre-mineral': dry('cobre-mineral'),
}

/**
    * @enum
    */
export const ITEMS = {
    stick: dry('stick'),
    pico: dry('pico'),
    'pico-piedra': dry('pico-piedra'),
    pala: dry('pala'),
    hacha: dry('hacha'),
    carbon: dry('carbon'),
// Etapa III (C+B): ítems visuales (metadata en game/blocks.js de B):
    // azada, progresión de hierro, espadas y alimentos/semillas.
    azada: dry('azada'),
    'pico-hierro': dry('pico-hierro'),
    espada: dry('espada'),
    'espada-piedra': dry('espada-piedra'),
    'espada-hierro': dry('espada-hierro'),
    'lingote-hierro': dry('lingote-hierro'),
    'hierro-crudo': dry('hierro-crudo'),
    'semilla-trigo': dry('semilla-trigo'),
    'semilla-papa': dry('semilla-papa'),
    papa: dry('papa'),
    'papa-cocida': dry('papa-cocida'),
    zanahoria: dry('zanahoria'),
    huevo: dry('huevo'),
    'huevo-cocido': dry('huevo-cocido'),
    leche: dry('leche'),
    cubo: dry('cubo'),
    lana: dry('lana'),
    // Etapa IV (C): ítems de cobre, llave y demo pure-papa.
    'cobre-crudo': dry('cobre-crudo'),
    'lingote-cobre': dry('lingote-cobre'),
    llave: dry('llave'),
    'pure-papa': dry('pure-papa'),
}

/**
 * Texturas de entidades vanilla (etapa III): 2 frames (idle/caminar) por
 * especie. El frente A las consume por nombre de fichero al registrar las
 * entidades (`texture: 'gallina-0'`, frames); este mapa sólo fija el
 * contrato de nombres y precarga las imágenes vía dry().
 */
export const ENTITY_GRAPHICS = {
    // Etapa IV-C: tercer frame de marcha (-2, paso intermedio) en
    // gallina/cerdo/vaca/oveja; papaseta y acechador intactos.
    gallina: [dry('gallina-0'), dry('gallina-1'), dry('gallina-2')],
    cerdo: [dry('cerdo-0'), dry('cerdo-1'), dry('cerdo-2')],
    vaca: [dry('vaca-0'), dry('vaca-1'), dry('vaca-2')],
    oveja: [dry('oveja-0'), dry('oveja-1'), dry('oveja-2')],
    papaseta: [dry('papaseta-0'), dry('papaseta-1')],
    acechador: [dry('acechador-0'), dry('acechador-1')],
}

/**
    * @enum
    */
export const UI_GRAPHICS = {
    steve: dry('steve'),
    button: dry('btn'),
    aButton: dry('action-btn'),
    guiButton: dry('gui-btn'),
    inventory: dry('inventory'),
    creative: dry('creative-gui'),
    inventoryBtn: dry('inventoryBtn'),
    crosshair: dry('crosshair'),
    furnace: dry('furnace-gui'),
}
