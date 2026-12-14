"use strict"

/**
 * Mapa de exploración (Etapa V-C, contrato §7): panel con canvas propio
 * que muestrea `map.getXY` cada 2 teselas en una caja de 129×129 alrededor
 * del jugador (65×65 muestras), con caché por celda de 8 teselas (el
 * `terrainVersion` del mundo no se expone: la clave incluye la celda del
 * jugador, así el muestreo solo se repite al cruzarla o al forzar refresh).
 * Marcadores como rombos de color por tipo (`registerMarkerKind`) y el
 * jugador como flecha. Cierre con `CloseButton`; `blocksWorld` congela el
 * mundo (patrón horno). Sin handlers nuevos de entrada: los toques y clics
 * llegan por el hit-test estándar de `ui/`.
 */
import { ctx, canvas } from "../canvas.js"
import { idOf } from "../game/blocks.js"
import { getRegistries } from "../mods/api.js"
import CloseButton from "./CloseButton.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"

export const MAP_BOX = 129
export const MAP_STEP = 2
const HALF = Math.floor(MAP_BOX / 2)

const COLORS = {
    agua: '#2e6bc9', hojas: '#2e7d3a', tronco: '#6b4a2e', wood: '#a2733c',
    pasto: '#55a271', grass: '#55a271', tierra: '#8a5c39', labrada: '#6e4f30',
    'labrada-humeda': '#54402a', cobblestone: '#7b847d', piedra: '#7b847d',
    nieve: '#eef4f2', 'flor-azul': '#5aa7e8', 'flor-amarilla': '#f2d75e',
    cama: '#b8413f', cofre: '#a87c4a', horno: '#8c8c8c', trabajo: '#865b2f',
    trigo: '#7da95a', 'trigo-4': '#d9b45a', antorcha: '#ffd75e',
    'carbon-mineral': '#3a3a3a', 'hierro-mineral': '#c9a184', 'cobre-mineral': '#d78a5a',
}
const colorOf = id => COLORS[id] ?? (id === 'air' ? '#aac8d8' : '#5a5a5a')

class MapCanvasView extends View {
    constructor({ getState }) {
        super({ size: Cord.empty(), position: Cord.empty() })
        this.getState = getState
    }

    draw() {
        if (this.visibility !== VISIBILITY.VISIBLE)
            return
        const st = this.getState?.() ?? {}
        const x = this.position.x, y = this.position.y
        const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y)
        ctx.fillStyle = '#10151c'
        ctx.fillRect(x, y, w, h)
        const samples = st.samples ?? []
        if (!samples.length)
            return
        const side = Math.min(w, h)
        const ox = x + (w - side) / 2, oy = y + (h - side) / 2
        const cell = side / (MAP_BOX / MAP_STEP + 1)
        for (const s of samples) {
            // s.dx/s.dy en teselas mundo; la y del mundo crece hacia arriba.
            const gx = ox + (s.dx + HALF) / MAP_STEP * cell
            const gy = oy + (HALF - s.dy) / MAP_STEP * cell
            ctx.fillStyle = colorOf(s.id)
            ctx.fillRect(gx, gy, Math.ceil(cell) + 0.5, Math.ceil(cell) + 0.5)
        }
        // Marcadores: rombos del color de su tipo.
        for (const m of st.markers ?? []) {
            const dx = Number(m.x) - st.px, dy = Number(m.y) - st.py
            if (Math.abs(dx) > HALF || Math.abs(dy) > HALF)
                continue
            const cx = ox + (dx + HALF) / MAP_STEP * cell
            const cy = oy + (HALF - dy) / MAP_STEP * cell
            let color = '#ffd75e'
            try { color = getRegistries()?.markerKinds?.[m.kind]?.color ?? color } catch {}
            const r = Math.max(3, cell * 0.9)
            ctx.fillStyle = color
            ctx.strokeStyle = '#10151c'
            ctx.lineWidth = 1.5
            ctx.beginPath()
            ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy)
            ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy)
            ctx.closePath()
            ctx.fill(); ctx.stroke()
        }
        // Jugador: flecha (hacia la derecha si vx >= 0).
        const cx = ox + side / 2, cy = oy + side / 2
        const dir = st.vx < 0 ? -1 : 1
        const r = Math.max(5, cell * 1.4)
        ctx.fillStyle = '#ffffff'
        ctx.strokeStyle = '#10151c'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(cx + dir * r, cy)
        ctx.lineTo(cx - dir * r * 0.7, cy - r * 0.8)
        ctx.lineTo(cx - dir * r * 0.2, cy)
        ctx.lineTo(cx - dir * r * 0.7, cy + r * 0.8)
        ctx.closePath()
        ctx.fill(); ctx.stroke()
    }
}

export class MapView extends RelativeLayout {
    constructor({ map = null, player = null, markers = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = 'map'
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.map = map
        this.player = player
        this._markersFn = typeof markers === 'function' ? markers : () => []
        this._samples = []
        this._cacheKey = null

        this.dim = new View({ bgcolor: '#00000066', on_click: () => this.hide() })
        this.panel = new View({
            bgcolor: '#e7d6ae', border: { width: 2, color: '#865b2f' },
        })
        this.title = new TextView({
            text: 'Mapa',
            textProperties: new TextView.TextViewProperties({ font_size: 16, color: '#4b3320' }),
        })
        this.title.resize_up = () => this.title.invalidatePaint?.()
        this.legend = new TextView({
            text: '',
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#7a5a35' }),
        })
        this.legend.resize_up = () => this.legend.invalidatePaint?.()
        this.closeButton = new CloseButton({
            bgcolor: '#3a1f18', border: { width: 1, color: '#ffb347' },
            onclick: () => this.hide(),
        })
        this.mapCanvas = new MapCanvasView({ getState: () => this._drawState() })
        for (const v of [this.dim, this.panel, this.mapCanvas, this.title, this.legend, this.closeButton])
            this.addView(v)
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    _playerPos() {
        const p = this.player?.position ?? { x: 0, y: 0 }
        return { x: Number(p.x) || 0, y: Number(p.y) || 0 }
    }

    _drawState() {
        const { x, y } = this._playerPos()
        return {
            samples: this._samples,
            markers: this._markersFn() ?? [],
            px: Math.floor(x), py: Math.floor(y),
            vx: Number(this.player?.vx ?? this.player?.velocity?.x ?? 0) || 0,
        }
    }

    /** Muestrea el terreno (caché por celda de 8 teselas del jugador). */
    sample(force = false) {
        if (!this.map || typeof this.map.getXY !== 'function')
            return this._samples
        const { x, y } = this._playerPos()
        const cx = Math.floor(x / 8), cy = Math.floor(y / 8)
        const key = `${cx},${cy}`
        if (!force && this._cacheKey === key)
            return this._samples
        this._cacheKey = key
        const px = Math.floor(x), py = Math.floor(y)
        const out = []
        for (let dy = -HALF; dy <= HALF; dy += MAP_STEP) {
            for (let dx = -HALF; dx <= HALF; dx += MAP_STEP) {
                let id = 'air'
                try { id = idOf(this.map.getXY(px + dx, py + dy)) ?? 'air' } catch {}
                out.push({ dx, dy, id })
            }
        }
        this._samples = out
        return out
    }

    open() {
        this.visibility = VISIBILITY.VISIBLE
        this.sample(true)
        const n = (this._markersFn() ?? []).length
        this.legend.set_text(n ? `${n} marca(s) descubiertas` : 'Sin marcas todavía: explora')
        this.resize()
        this.refresh()
        return this
    }

    hide() {
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        return this
    }

    refresh() {
        this.sample()
        this.invalidatePaint()
        return this
    }

    state() {
        return {
            open: this.isOpen,
            samples: this._samples.length,
            markers: (this._markersFn() ?? []).length,
            box: MAP_BOX, step: MAP_STEP,
        }
    }

    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        const side = Math.min(canvas.width - 24, canvas.height - 24, 640)
        // El alto NO puede crecer con el ancho en pantallas apaisadas: en
        // 844×390 el panel medía 422 px y se salía por arriba y por abajo.
        const W = Math.max(220, side)
        const H = Math.max(200, Math.min(side + 56, canvas.height - 24))
        const X = Math.max(0, (canvas.width - W) / 2)
        const Y = Math.max(0, (canvas.height - H) / 2)
        setRect(this.panel, X, Y, W, H)
        setRect(this.mapCanvas, X + 10, Y + 34, W - 20, H - 78)
        setRect(this.title, X + 10, Y + 8, W - 70, 20)
        const cs = Math.max(34, Math.min(44, W * 0.09))
        setRect(this.closeButton, X + W - cs - 8, Y + 6, cs, cs)
        setRect(this.legend, X + 10, Y + H - 34, W - 20, 18)
        return this
    }
}

export default MapView
