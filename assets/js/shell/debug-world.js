"use strict"

/** Mundo de pruebas: terreno plano, horno, muestras y materiales. */
import { Cord } from '../ui/measures/cord.js'
import { getRegistries } from '../mods/api.js'
import { BLOCKS } from '../graphics/game_assets.js'

export function installDebugWorld({ map, player, seed } = {}) {
    if (seed !== 'debug' || !map || !player)
        return false
    // Usar los gráficos reales (BLOCKS tiene .img); el registro de la API
    // guarda {id, texture} sin imagen y draw_image no podría dibujarlo.
    const registry = getRegistries()?.blocks ?? {}
    const block = id => BLOCKS[id] ?? registry[id] ?? null

    // Horno listo para usar: abrir con clic derecho sobre él.
    // Origen 'mod' (no 'generate'): los fixtures van a `cords` y sobreviven a
    // un re-enlace de generador; el mundo debug no los persiste (no existe
    // en `worlds`, así que edits nunca vuelca su delta).
    const horno = block('horno')
    if (horno)
        map.set_map(new Cord(12, 8), horno, 'mod')

    // Muestra de bloques para probar texturas, colisión y creativo.
    const samples = ['trigo', 'trigo-2', 'trigo-3', 'trigo-4', 'tronco',
        'empanadillas', 'flor', 'tnt', 'cobblestone', 'pasto', 'hojas',
        'ladder', 'tienda', 'trabajo', 'cofre']
    samples.forEach((id, i) => {
        const b = block(id)
        if (b)
            map.set_map(new Cord(14 + i, 8), b, 'mod')
    })

    // Materiales para cocinar y comer sin tener que buscarlos. El horno sólo
    // acepta la espiga madura (fase 4): dar `trigo` a secas no servía para
    // probar la cocción. Las fases inferiores quedan como muestras en el suelo.
    const inv = player.inventory
    for (const [id, n] of [['trigo-4', 16], ['tronco', 16], ['empanadillas', 8],
        ['wood', 16], ['cobblestone', 8], ['trabajo', 1], ['cofre', 1]]) {
        const b = block(id)
        if (!b)
            continue
        for (let i = 0; i < n; i++)
            inv?.add_item?.(b)
    }

    player.position.x = 10
    player.position.y = 8
    // La cámara arranca encima del jugador: sin esto el mundo `debug` paneaba
    // desde x=0 hasta el jugador durante ~1,3 s y cualquier sonda que
    // calculara coordenadas de clic al cargar apuntaba a otra tesela.
    try {
        player.velocity.x = 0
        player.velocity.y = 0
        player.on_ground = false
        const camera = globalThis.__world?.camera ?? globalThis.__game?.frame?.camera
        if (camera?.position) {
            camera.position.x = player.position.x
            camera.position.y = player.position.y
        }
    } catch {}
    return true
}

export default installDebugWorld
