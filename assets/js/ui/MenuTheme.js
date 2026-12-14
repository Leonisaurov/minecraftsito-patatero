"use strict"

// Tema del menú: paleta, métricas y helpers de dibujo reutilizables.
// Sin dependencias nuevas: solo reutiliza el sistema ui/ ya existente.
import { ctx } from "../canvas.js"
import { Cord } from "./measures/cord.js"
import { Cord4 } from "./measures/cord4.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { ALIGN, ORIENTATION } from "./View.js"
import LinearLayout from "./LinearLayout.js"
import TextView from "./TextView.js"

const WRAP = CONTAINER_REFERENCE.WRAP_CONTENT
const FONT = 'Caskaydia'

/** Paleta patatera: teal de acento sobre grises cálidos y biselados. */
export const MENU_THEME = Object.freeze({
    accent: '#2d7d78',
    accentDeep: '#1b5551',
    accentSoft: '#63b3ad',
    backdrop: '#242b2b',
    panel: '#c9c5b8',
    panelHeader: '#b8b3a3',
    panelEdge: '#4c4a44',
    panelEdgeLight: '#f2f0e8',
    separator: '#969185',
    row: '#b4b0a3',
    rowEdge: '#eeece2',
    scroll: '#a8a497',
    button: '#7a7a7a',
    buttonAlt: '#5b6f8c',
    buttonDanger: '#8c5b5b',
    buttonOn: '#4c7a3c',
    buttonText: '#f5f5f5',
    title: '#3b3b3b',
    text: '#333333',
    textSoft: '#5a564e',
    textDanger: '#8c2f2f',
    field: '#ffffff',
    metrics: Object.freeze({
        paddingX: 18,
        paddingY: 16,
        gap: 10,
        titleHeight: 52,
        borderOuter: 2,
        borderInner: 1,
        bevel: 3,
        accentLine: 3,
    }),
})

/** Propiedades de texto cacheables: se crean una vez, nunca por frame. */
export const titleProps = (font_size = 34, color = MENU_THEME.title) =>
    ({ font_size, color, font: FONT })
export const labelProps = (font_size = 20, color = MENU_THEME.text) =>
    ({ font_size, color, font: FONT })
export const buttonProps = (font_size = 22, color = MENU_THEME.buttonText) =>
    ({ font_size, color, font: FONT })

/** Estilo base del panel (mismas métricas que antes: sin desbordes). */
export const panelStyle = () => {
    const m = MENU_THEME.metrics
    return {
        bgcolor: MENU_THEME.panel,
        border: { width: m.borderOuter, color: MENU_THEME.panelEdge },
        padding: new Cord4(m.paddingX, m.paddingY, m.paddingX, m.paddingY),
        gap: m.gap,
    }
}

/** Estilo base de un botón del menú; el estado fino lo resuelve MenuButton. */
export const buttonStyle = (bgcolor = MENU_THEME.button) => ({
    bgcolor,
    border: { width: MENU_THEME.metrics.borderInner, color: MENU_THEME.separator },
    padding: 4,
    textProperties: buttonProps(),
})

const box = view => ({
    x: view.position.x,
    y: view.position.y,
    w: view.size.x,
    h: view.size.y,
})

/**
 * Marco coherente: doble bisel y una sola marca de acento, la línea teal bajo
 * la cabecera (paintTitleSeparator). Antes había dos rayas teal en las esquinas
 * que parecían botones pero no cerraban nada: se retiran.
 * Se dibuja tras los hijos: solo toca el marco.
 */
export function paintPanelFrame(ctx, view) {
    const { x, y, w, h } = box(view)
    const m = MENU_THEME.metrics
    ctx.save()
    ctx.globalAlpha = 1
    ctx.strokeStyle = MENU_THEME.panelEdgeLight
    ctx.lineWidth = m.borderInner
    ctx.strokeRect(x + m.bevel, y + m.bevel, w - m.bevel * 2, h - m.bevel * 2)
    ctx.strokeStyle = MENU_THEME.separator
    ctx.strokeRect(x + m.bevel + 2, y + m.bevel + 2, w - (m.bevel + 2) * 2, h - (m.bevel + 2) * 2)
    ctx.restore()
}

/** Franja de cabecera: va antes del texto del título para no taparlo. */
export function paintTitleBand(ctx, view) {
    const { x, y, w, h } = box(view)
    ctx.save()
    ctx.globalAlpha = 1
    ctx.fillStyle = MENU_THEME.panelHeader
    ctx.fillRect(x - 16, y - 4, w + 32, h + 4)
    ctx.restore()
}

/** Separador teal bajo la cabecera, dentro de la altura propia del título. */
export function paintTitleSeparator(ctx, view) {
    const { x, y, w, h } = box(view)
    ctx.save()
    ctx.globalAlpha = 1
    ctx.fillStyle = MENU_THEME.accent
    ctx.fillRect(x, y + h - 3, w, 2)
    ctx.restore()
}

/** Título con jerarquía: franja, texto y separador sin cambiar su altura. */
export class MenuTitle extends TextView {
    draw() {
        paintTitleBand(ctx, this)
        super.draw()
        paintTitleSeparator(ctx, this)
    }
}

/**
 * Panel tematizado. Conserva `panel(title, width)` y la saturación de ancho
 * de los hijos que evita desbordes, y añade marco biselado y cabecera.
 */
export class MenuPanel extends LinearLayout {
    constructor(title, width) {
        const m = MENU_THEME.metrics
        super({
            size: new Cord(width, WRAP),
            ...panelStyle(),
            orientation: ORIENTATION.VERTICAL,
        })
        const addView = this.addView.bind(this)
        this.addView = child => {
            // MATCH_PARENT sumaría el ancho de los hermanos de la fila.
            if (child?.defined_size) {
                const y = typeof child.defined_size.y === 'number' ? child.defined_size.y
                    : (typeof child.size?.y === 'number' ? child.size.y : 40)
                child.defined_size = new Cord(width - m.paddingX * 2, y)
            }
            addView(child)
        }
        this.addView(new MenuTitle({
            size: new Cord(width - m.paddingX * 2, m.titleHeight),
            text: title,
            align: [ALIGN.CENTER_HORIZONTAL],
            textProperties: titleProps(),
        }))
    }

    draw() {
        super.draw()
        paintPanelFrame(ctx, this)
    }
}
