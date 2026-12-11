import { loadImage } from "./image.js";

export const dry = path => ({
    name: path,
    img: loadImage(`/assets/images/${path}.png`),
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
