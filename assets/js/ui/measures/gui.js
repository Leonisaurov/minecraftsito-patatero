"use strict"

/**
 * Métrica ÚNICA de las GUIs del juego (ronda 2 del Frente D).
 *
 * Antes cada panelCalculaba su escala por su cuenta: horno/cofre/mesa usaban
 * `min(352/ancho_ref, (alto-44)/alto_ref)`, inventario `min(size-tile, ...)`,
 * creativo `min(2, ...)` y máquinas otra fórmula. Resultado: paneles de 470,
 * 565 y 700 px en la misma pantalla, con X y cabeceras distintas.
 *
 * Aquí todas comparten:
 *  - un ancho común derivado del viewport (con tope por altura según el
 *    contenido de cada GUI, que sí puede mandar el alto);
 *  - el mismo margen (4 % del ancho del panel);
 *  - el mismo offset de cierre (44 px táctiles, esquina superior derecha).
 *
 * `refW/refH` son las unidades INTERNAS de cada vista (176×166, 800×750,
 * 360×330, ...): no cambian las coordenadas de slot, sólo la escala.
 */
import { canvas } from "../../canvas.js"

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function guiMetrics(refW = 176, refH = 166) {
    const w = Math.max(1, canvas.width)
    const h = Math.max(1, canvas.height)
    const common = clamp(Math.min(w * 0.72, h * 0.92), 280, 900)
    // Sólo recorta el ancho comun cuando el CONTENIDO (refH) es tan alto que
    // no cabe: mesa/cofre/horno/inventario comparten los 662 px a 1280×720.
    const maxByHeight = h * 0.96 * refW / refH
    const W = Math.min(common, maxByHeight)
    const H = W * refH / refW
    const margin = Math.max(4, Math.round(W * 0.04))
    return {
        W, H,
        X: Math.round((w - W) / 2),
        Y: Math.round((h - H) / 2),
        k: W / refW,
        margin,
        close: 44,
    }
}
