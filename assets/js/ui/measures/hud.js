"use strict"

/**
 * Métricas compartidas del HUD en unidades de tesela.
 *
 * El hotbar y el HUD de supervivencia antes usaban porcentajes de pantalla
 * (`C_PERCENTAGE(80)` / `C_pXRATIO(1/8)`): una ranura medía 183 px en 1920×1080
 * y 30 px en 390×844. Aquí la unidad es la tesela del mundo (`tile_size`), con
 * topes en píxeles para que el HUD no sea monstruoso en 4K ni ilegible en un
 * móvil. La fórmula de tesela es la misma que usa `Camera.resize` (orquestador).
 */
import { canvas } from "../../canvas.js"

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function hudMetrics() {
    const w = Math.max(1, canvas.width)
    const h = Math.max(1, canvas.height)
    const tile = Math.min(h / 5, w / 7)
    return {
        w,
        h,
        tile,
        /** Lado de una ranura de la hotbar (~media tesela, topes 38..88 px). */
        slot: clamp(tile * 0.5, 38, 88),
        /** Separación entre ranuras. */
        gap: clamp(tile * 0.035, 3, 8),
        /** Relleno del panel de la hotbar. */
        pad: clamp(tile * 0.04, 5, 10),
        /** Margen del HUD respecto al borde de la pantalla. */
        margin: clamp(tile * 0.05, 8, 24),
    }
}

/** Medida `Cord` evaluada en cada resize: lado de una ranura, en píxeles. */
export const slotMeasure = () => hudMetrics().slot
