"use strict"

/**
 * Demo de aldea V.6: construye una aldea-llanura explícitamente y comprueba
 * con game/nav.js que sus puntos de interés están conectados.
 *
 * Cableado para el orquestador en shell/demo-worlds.js (archivo suyo):
 *
 *   import { installVillageDemo } from './villages.js'
 *   // dentro de installDemoWorlds({...}, id), junto a demo-aldea:
 *   case 'demo-aldea-v6': {
 *     const demo = installVillageDemo({ map, player, structures })
 *     if (demo) spawnOverride = { x: demo.placement.x + 1, y: demo.placement.y + 1 }
 *     break
 *   }
 *   // y anadir 'demo-aldea-v6' a DEMO_IDS / DEMO_LABELS
 *
 * No toca almacenamiento ni persiste nada (mundo efímero de demostración).
 */
import { verifyVillagePaths } from '../game/villages.js'

export function installVillageDemo({ map = null, player = null, structures = null } = {}) {
    if (!map || !structures || typeof structures.buildAt !== 'function')
        return null
    const ox = Math.max(3, Math.floor(Number(player?.position?.x) || 0) + 3)
    const oy = Math.max(3, Math.floor(Number(player?.position?.y) || 0))
    const placement = structures.buildAt('aldea-llanura', ox, oy, 'demo-aldea-v6|s1')
    if (!placement || placement.error)
        return { placement, paths: null, error: placement?.error ?? 'sin-colocacion' }

    const wps = placement.workplaces ?? []
    const plaza = wps.find(w => w.kind === 'plaza')
    const anchors = [
        ...(plaza ? [{ id: 'plaza', x: plaza.x, y: plaza.y }] : []),
        ...(placement.homes ?? []).map((h, i) => ({ id: `casa-${i}`, x: h.x, y: h.y })),
        ...wps.filter(w => w !== plaza).map((w, i) => ({ id: w.kind || `puesto-${i}`, x: w.x, y: w.y })),
    ]
    const paths = verifyVillagePaths(map, anchors)
    placement.pathCheck = paths
    return { placement, paths, anchors }
}

export default installVillageDemo
