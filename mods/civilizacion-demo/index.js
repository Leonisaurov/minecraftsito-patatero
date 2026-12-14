"use strict"

// Mod demo de la Etapa V-C: profesión original `apicultor-patatero` con
// actividad que pasea a las flores reales y produce el ítem nuevo
// `miel-patatero` (solo junto a una flor real y con enfriamiento; nada
// sale de la nada), un trueque (miel×2 → ficha), un diálogo y la
// estructura pequeña `colmenar`. SOLO APIs públicas de mods/api.js.
// Texturas: el puente de mods busca `assets/images/<texture>.png`
// (formato de test-mod); las genera tools/generate_npcs.py y hay copia
// junto al mod (miel-patatero.png/colmenar.png en esta carpeta).

import {
    registerActivity, registerBlock, registerDialogue, registerItem,
    registerLootTable, registerProfession, registerStructure, registerTrade,
} from '../../assets/js/mods/api.js'

registerItem('miel-patatero', { texture: 'miel-patatero' })
registerBlock('colmenar', { texture: 'colmenar' })

registerLootTable({
    id: 'colmenar-miel',
    rolls: [
        { id: 'miel-patatero', amount: 2, chance: 0.8 },
        { id: 'flor-azul', amount: 1, chance: 0.5 },
    ],
})

// Paseo a flores: busca la flor real más cercana al puesto/hogar en un
// radio de 8 teselas, camina hasta ella (ctx.nav si A lo integra) y, ya
// junto a ella y cumplido el enfriamiento (8 s de actividad), produce
// 1 miel a su inventario (ctx.inv). Sin flor, sin nav o sin inv no
// produce nada: la miel solo nace de una flor real visitada.
const FLOWER_IDS = new Set(['flor-azul', 'flor-amarilla', 'flor', 'cat-flower', 'papa-silvestre'])
registerActivity('apicultor-paseo', ctx => {
    const state = ctx.state ?? (ctx.state = {})
    state.t = (state.t ?? 0) + (Number(ctx.dt) || 0)
    const npc = ctx.npc ?? {}
    const anchor = ctx.workplace?.() ?? npc.workplace ?? ctx.home?.() ?? npc.home ?? null
    const ent = ctx.entity ?? {}
    const ex = Math.floor(Number(ent.x ?? ent.position?.x) || 0)
    const ey = Math.floor(Number(ent.y ?? ent.position?.y) || 0)
    const cx = Math.round(Number(anchor?.x) || ex)
    const cy = Math.round(Number(anchor?.y) || ey)
    const map = ctx.map ?? null
    const idAt = (x, y) => {
        try {
            const b = typeof map?.getXY === 'function' ? map.getXY(x, y) : map?.get?.({ x, y })
            return b?.id ?? b?.name ?? null
        } catch { return null }
    }
    let flower = null
    let best = Infinity
    for (let dy = -2; dy <= 2 && !flower; dy++) {
        for (let dx = -8; dx <= 8; dx++) {
            const x = cx + dx, y = cy + dy
            if (!FLOWER_IDS.has(idAt(x, y)))
                continue
            const d = Math.abs(x - ex) + Math.abs(y - ey)
            if (d < best) {
                best = d
                flower = { x, y }
            }
        }
    }
    if (!flower) {
        ctx.say?.('apicultor-sin-flores')
        return 'waiting'
    }
    const status = typeof ctx.nav?.goto === 'function'
        ? ctx.nav.goto(flower.x, flower.y)
        : (best <= 1 ? 'arrived' : 'moving')
    if (status === 'arrived' || best <= 1) {
        if (state.t >= 8 && typeof ctx.inv?.add === 'function') {
            const added = ctx.inv.add('miel-patatero', 1)
            if (added > 0) {
                state.t = 0
                ctx.say?.('apicultor-miel')
            }
        }
        return 'working'
    }
    return status === 'blocked' || status === 'failed' ? 'waiting' : 'moving'
})

registerTrade({
    id: 'miel-por-ficha',
    profession: 'apicultor-patatero',
    give: [{ id: 'miel-patatero', amount: 2 }],
    take: [{ id: 'ficha', amount: 1 }],
    stock: 6,
})

registerProfession({
    id: 'apicultor-patatero',
    name: 'Apicultor',
    workplaceKind: 'colmenar',
    activities: ['apicultor-paseo'],
    tools: ['azada'],
    trades: [{
        id: 'miel-por-ficha',
        give: [{ id: 'miel-patatero', amount: 2 }],
        take: [{ id: 'ficha', amount: 1 }],
        stock: 6,
    }],
})

registerDialogue({
    id: 'dialogo-apicultor',
    profession: 'apicultor-patatero',
    species: 'patatero',
    lines: [
        'Las abejas de mis colmenas no pican a quien huele a flor.',
        'Dos tarros de mi miel valen una ficha. Justo, ¿eh?',
        'Paseo entre flores cada mañana; la miel sabe al campo entero.',
    ],
    topics: ['miel', 'flores'],
})

// Estructura pequeña: tres colmenas sobre suelo firme, flores plantadas
// al lado, un cofre con miel y el apicultor en su puesto. ctx es el del
// contrato §6 (set/local/surfaceY/chest/workplace/spawnNpc).
registerStructure({
    id: 'colmenar',
    frequency: 0.05,
    biomes: ['llano', 'bosque', 'patatero'],
    build(ctx) {
        const ox = Math.round(Number(ctx.x) || 0)
        const floorY = Math.round(Number(ctx.surfaceY?.(ox) ?? ctx.y) || 0)
        for (let dx = -1; dx <= 4; dx++)
            ctx.set(ox + dx, floorY, 'tierra')
        ctx.set(ox, floorY + 1, 'colmenar')
        ctx.set(ox + 1, floorY + 1, 'colmenar')
        ctx.set(ox + 2, floorY + 1, 'colmenar')
        ctx.set(ox + 3, floorY + 1, 'flor-azul')
        ctx.set(ox + 4, floorY + 1, 'flor')
        ctx.set(ox + 1, floorY + 2, 'flor-azul')
        ctx.set(ox + 4, floorY + 1, 'cofre')
        ctx.chest?.(ox + 4, floorY + 1, 'colmenar-miel')
        ctx.workplace?.('colmenar', ox + 1, floorY + 1)
        ctx.spawnNpc?.({
            profession: 'apicultor-patatero', species: 'patatero',
            x: ox + 1, y: floorY + 1, role: 'work', index: 0,
        })
    },
})
