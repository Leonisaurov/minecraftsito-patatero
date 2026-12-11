"use strict"

import {
    registerBlock, registerCommand, registerGenerator,
} from '/assets/js/mods/api.js'

// El trigo conserva su textura: el mod de prueba no debe teñir la vegetación.

// Bloque registrado por el mod: permite comprobar que el delta guarda y
// restaura bloques de mods, no solo las identidades de BLOCKS.
registerBlock('bloque-patata', { texture: 'pasto' })

const saluda = () => 'Hola desde el mod de prueba'

// "saluda" es el comando del registro de mods; "modsaludo" es el alias que
// usa la consola de comandos del juego.
registerCommand('saluda', saluda)
registerCommand('modsaludo', saluda)

// Generador opcional: devuelve undefined para no alterar el terreno base.
// Un mod puede elegirlo con worlds.generator = 'test-mod-plano'.
registerGenerator('test-mod-plano', context => {
    if (context.y === context.height)
        return context.registry.blocks.grass
    if (context.y < context.height)
        return context.registry.blocks.tierra
    return context.registry.blocks.air
})
