"use strict"

import {
    registerBehavior, registerBlock, registerCommand, registerEffect, registerEntity, registerGenerator,
} from '../../assets/js/mods/api.js'

// El trigo conserva su textura: el mod de prueba no debe teñir la vegetación.

// Bloque registrado por el mod: permite comprobar que el delta guarda y
// restaura bloques de mods, no solo las identidades de BLOCKS.
registerBlock('bloque-patata', { texture: 'pasto' })

const saluda = () => 'Hola desde el mod de prueba'

// "saluda" es el comando del registro de mods; "modsaludo" es el alias que
// usa la consola de comandos del juego. La forma objeto ejercita los
// metadatos (usage/description/args) que /help y el autocompletado exponen.
registerCommand('saluda', {
    run: saluda,
    usage: '/saluda',
    description: 'Saluda desde el mod de prueba.',
    args: [],
})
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

// Comportamiento demo de mod (Etapa III-A registerBehavior): si el jugador
// se queda cerca (entre 1.5 y 6 teselas) durante 3 s seguidos, la patata se
// queda quieta (marco) mirándolo — micro-vx hacia él solo para girar el
// frente (la histéresis del host exige |vx|>0.15). El retardo evita que el
// paseo heredado se congele al pasar junto al jugador.
registerBehavior('patata-marco', ctx => {
    const e = ctx.entity
    const pp = ctx.ia.playerPos()
    const dist = ctx.ia.distToPlayer()
    const near = pp && dist >= 1.5 && dist < 6
    ctx.state.nearFor = near ? (ctx.state.nearFor ?? 0) + (ctx.dt ?? 0.25) : 0
    if (near && ctx.state.nearFor >= 3) {
        ctx.data.marco = true
        const dir = pp.x >= e.x + e.w / 2 ? 1 : -1
        e.vx = e._facing === dir ? 0 : dir * 0.2
    } else {
        ctx.data.marco = false
        e.vx = 0
    }
})

// Entidad demo (cons2/A): camina en la dirección guardada en data.dir y
// gira al chocar con una pared (hitWall lo fija el host tras el golpe) o
// al quedarse sin suelo delante. Vida 6; data persiste por mundo. Con el
// comportamiento patata-marco activo cerca del jugador, onUpdate cede.
registerEntity({
    id: 'patata-corredora',
    texture: 'flor',
    frames: { idle: ['flor'], walk: ['flor'] },
    width: 0.8,
    height: 0.8,
    health: 6,
    gravity: 22,
    speed: 2,
    collide: true,
    persistent: true,
    behavior: 'patata-marco',
    onSpawn(ctx) {
        if (ctx.data.dir !== 1 && ctx.data.dir !== -1)
            ctx.data.dir = 1
        ctx.entity.vx = ctx.data.dir * 2
    },
    onUpdate(ctx) {
        const e = ctx.entity
        if (ctx.data.marco)
            return
        if (e.hitWall)
            ctx.data.dir = ctx.data.dir === 1 ? -1 : 1
        e.vx = ctx.data.dir * 2
    },
    onDamage(ctx) {
        ctx.data.hits = (ctx.data.hits ?? 0) + 1
    },
})

// Efecto demo: viento ×1.5 de velocidad durante 30 s (hasta nivel 4).
registerEffect({
    id: 'viento',
    name: 'Viento',
    duration: 30,
    maxLevel: 4,
    modifiers: { speed: 1.5 },
})
