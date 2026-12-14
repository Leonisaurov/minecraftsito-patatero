"use strict"

/**
 * Verificación de aldeas transitables (Etapa V.6, Frente C).
 *
 * `verifyVillagePaths(map, anchors)` usa EXCLUSIVAMENTE game/nav.js (A* con
 * celdas de pies y apoyo real) para comprobar que hay camino entre la plaza,
 * las casas y la granja. No mueve al jugador ni escribe en el mapa: es una
 * sonda pura sobre el terreno ya construido.
 *
 * `anchors` = [{id, x, y}, ...] en coordenadas de tesela de los puntos de
 * interés (casa, plaza, granja, puesto). Devuelve {ok, nodes, paths, errors}.
 */
import { groundBelow, findPath } from './nav.js'

const finite = v => Number.isFinite(Number(v)) ? Number(v) : null

/** Celda de pies navegable más cercana bajo/beside un punto de interés. */
export function footNear(map, x, y, radius = 3) {
    const fx = finite(x), fy = finite(y)
    if (fx == null || fy == null)
        return null
    // Orden importa: el punto exacto PRIMERO. Buscar hacia arriba antes
    // encontraba el tejado de una casa como "pie" del habitante y nav
    // declaraba la aldea incomunicada aunque la calle sí estuviera unida.
    const offsets = [[0, 0]]
    for (let d = 1; d <= radius; d++)
        offsets.push([d, 0], [-d, 0], [0, -d], [0, d])
    for (const [dx, dy] of offsets) {
        const g = groundBelow(map, Math.round(fx + dx), Math.round(fy + dy), 3)
        if (g)
            return g
    }
    return null
}

/**
 * Comprueba la conectividad de la aldea. `central` es el id del ancla que
 * actúa de plaza (por defecto 'plaza'); se conecta cada ancla restante.
 */
export function verifyVillagePaths(map, anchors, { maxNodes = 4096, central = 'plaza' } = {}) {
    const points = (Array.isArray(anchors) ? anchors : [])
        .map(a => ({ id: a?.id ?? '?', foot: footNear(map, a?.x, a?.y) }))
        .filter(p => p.foot)
    const hub = points.find(p => p.id === central) ?? points[0]
    const paths = []
    const errors = []
    if (!hub)
        return { ok: false, nodes: 0, paths, errors: ['sin-anclas'] }
    for (const p of points) {
        if (p === hub)
            continue
        const path = findPath(map, hub.foot, p.foot, { maxNodes })
        const ok = Array.isArray(path) && path.length > 0
        paths.push({ from: hub.id, to: p.id, ok, length: ok ? path.length : 0 })
        if (!ok)
            errors.push(`${hub.id}->${p.id}`)
    }
    // La plaza y la granja son el eje mínimo exigido por el contrato.
    const hasPlaza = points.some(p => p.id === 'plaza')
    const hasFarm = points.some(p => String(p.id).startsWith('granja'))
    return {
        ok: errors.length === 0 && hasPlaza && hasFarm,
        nodes: points.length,
        paths, errors,
        hasPlaza, hasFarm,
    }
}

export default verifyVillagePaths
