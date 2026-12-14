"use strict"

/**
 * Cabecera y cierre compartidos por TODAS las GUIs del juego.
 * Una sola altura, tipografía, color y posición de la X; las vistas siguen
 * siendo vistas de `ui/` (nada de paneles dibujados a mano) y el hit-test
 * comparte los rects que fija `setRect`.
 */
import { ctx } from "../canvas.js"
import TextView from "./TextView.js"
import { setRect } from "./setRect.js"
import { ALIGN } from "./View.js"

export const GUI_TITLE_STYLE = Object.freeze({
    // Paleta de la banda «MOCHILA» del inventario: la cabecera de horno,
    // cofre, mesa, comercio y máquinas usa la misma madera y el mismo crema.
    band: '#7a4f28',
    accent: '#c99a52',
    color: '#f5e6c8',
    font: 'Caskaydia',
})

/** Banda de título: se dibuja antes del texto para no taparlo. */
export class GuiTitle extends TextView {
    constructor(opts = {}) {
        // La cabecera siempre va centrada en su banda: era el único texto del
        // HUD que quedaba alineado a la izquierda y rompía la simetría de la
        // cabecera del inventario.
        super({ ...opts, align: opts.align ?? [ALIGN.CENTER_HORIZONTAL] })
    }

    draw() {
        const { x, y } = this.position
        const w = Math.max(0, this.size.x)
        const h = Math.max(0, this.size.y)
        if (w > 0 && h > 0) {
            ctx.save()
            ctx.fillStyle = GUI_TITLE_STYLE.band
            ctx.fillRect(x, y, w, h)
            ctx.fillStyle = GUI_TITLE_STYLE.accent
            ctx.fillRect(x, y + h - 2, w, 2)
            ctx.restore()
        }
        super.draw()
    }
}

/** Propiedades de texto de la cabecera, con el mismo tamaño relativo. */
export const guiTitleProps = (k, color = GUI_TITLE_STYLE.color) =>
    new TextView.TextViewProperties({
        font_size: Math.max(11, Math.min(18, Math.round(10 * k))),
        color,
        font: GUI_TITLE_STYLE.font,
    })

/**
 * Banda superior: pegada al borde del panel, sin invadir las ranuras de la
 * primera fila (que empiezan hacia las 17 unidades de la GUI).
 */
export const guiTitleRect = (m, inset = 0) => ({
    x: m.X + m.margin + inset,
    y: m.Y,
    w: m.W - 2 * m.margin - inset * 2,
    h: Math.max(16, Math.round(13 * m.k)),
})

/** X única: 44 px táctiles, misma esquina y mismo margen en toda GUI. */
export function placeGuiClose(view, m) {
    return setRect(view,
        m.X + m.W - m.margin - m.close,
        m.Y + m.margin,
        m.close, m.close)
}
