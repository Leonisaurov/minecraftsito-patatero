"use strict"
import { BLOCKS, ITEMS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { ctx, draw_image, normalize } from "../canvas.js"
import { Cord } from "../ui/measures/cord.js"
import { Entity } from "./entity.js"
import { idOf } from "./blocks.js"
import { mouse } from "../inputs.js"
import { readZoomState, tileSizeFor, zoomTarget } from "./zoom.js"

import { LinearLayout } from '../ui/LinearLayout.js'
import { TextView } from '../ui/TextView.js'
import { ImageView } from '../ui/ImageView.js'
import { C_PERCENTAGE, C_pXRATIO, C_RATIO, C_SUB, C_SUM, C_XRATIO, C_YRATIO, CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { ALIGN, ORIENTATION, VISIBILITY } from "../ui/View.js"
import { Cord4 } from "../ui/measures/cord4.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import { Player } from "./player.js"

const ATTACK_COOLDOWN_MS = 220
const INTERACT_COOLDOWN_MS = 220
let lastAttackAt = -Infinity
let lastInteractAt = -Infinity
const drawFailedViews = new WeakSet()

// --- Fondos parallax (etapa III, C) -------------------------------------
// Capas discretas pre-renderizadas a offscreen anchos (2048 px) que se
// desplazan con offset modular según la x de cámara: coste por frame =
// 3-4 drawImage. El tinte se regenera sólo al cambiar de banda horaria
// (1000 ticks) o de bioma bajo el jugador. Sin DOM no se dibuja nada.
const BG_W = 2048
const SKY_STOPS = [
    [0, [175, 238, 238]], [10000, [175, 238, 238]], [12000, [242, 177, 131]],
    [13000, [20, 28, 51]], [23000, [20, 28, 51]], [24000, [175, 238, 238]],
]
const mix3 = (a, b, f) => a.map((c, i) => Math.round(c + (b[i] - c) * f))
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`
const mulberry32 = seed => () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
}
function skyRgbAt(t) {
    const v = Math.min(24000, Math.max(0, Number(t) || 0))
    for (let i = 1; i < SKY_STOPS.length; i++) {
        const [t1, c1] = SKY_STOPS[i]
        if (v <= t1) {
            const [t0, c0] = SKY_STOPS[i - 1]
            return mix3(c0, c1, t1 === t0 ? 0 : (v - t0) / (t1 - t0))
        }
    }
    return SKY_STOPS[0][1]
}
function makeCanvas(w, h) {
    try {
        const c = globalThis.document?.createElement('canvas')
        if (!c) return null
        c.width = w; c.height = h
        return c
    } catch { return null }
}
function ridgeCanvas(seed, baseY, amp, color) {
    const c = makeCanvas(BG_W, 420)
    if (!c) return null
    const g = c.getContext('2d')
    const rnd = mulberry32(seed)
    const pts = []
    let y = baseY
    for (let x = 0; x <= BG_W; x += 64) {
        y = Math.max(40, Math.min(360, y + (rnd() - 0.5) * amp))
        pts.push([x, y])
    }
    // Cerrar el bucle para que el wrap modular no muestre costura vertical:
    // la última cresta vuelve hacia la primera.
    g.fillStyle = color
    g.beginPath()
    g.moveTo(-64, 420)
    for (const [x, py] of pts) g.lineTo(x, py)
    g.lineTo(BG_W + 64, 420)
    g.closePath()
    g.fill()
    return c
}
function cloudsCanvas(color) {
    const c = makeCanvas(BG_W, 220)
    if (!c) return null
    const g = c.getContext('2d')
    const rnd = mulberry32(0xC10D5)
    g.fillStyle = color
    for (let i = 0; i < 16; i++) {
        const cx = rnd() * BG_W, cy = 20 + rnd() * 130
        const w = 90 + rnd() * 170, h = 14 + rnd() * 16
        g.fillRect(cx, cy, w, h)
        g.fillRect(cx + w * 0.2, cy - h * 0.7, w * 0.45, h * 0.8)
        g.fillRect(cx + w * 0.55, cy + h * 0.4, w * 0.35, h * 0.7)
        // Copia envuelta a la izquierda para el desplazamiento modular.
        g.fillRect(cx - BG_W, cy, w, h)
        g.fillRect(cx - BG_W + w * 0.2, cy - h * 0.7, w * 0.45, h * 0.8)
        g.fillRect(cx - BG_W + w * 0.55, cy + h * 0.4, w * 0.35, h * 0.7)
    }
    return c
}

/**
 * Cielo nocturno: estrellas pre-renderizadas en una tira de BG_W. La opacidad
 * la fija la hora en el momento del dibujo (no se cachea el alpha), así la
 * misma tira sirve para anochecer, noche cerrada y amanecer.
 */
function starsCanvas(seed) {
    const c = makeCanvas(BG_W, 380)
    if (!c) return null
    const g = c.getContext('2d')
    const rnd = mulberry32(seed)
    for (let i = 0; i < 90; i++) {
        const x = Math.round(rnd() * BG_W)
        const y = Math.round(10 + rnd() * 300)
        const big = rnd() > 0.86
        const a = 0.35 + rnd() * 0.55
        g.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`
        const s = big ? 3 : 2
        g.fillRect(x, y, s, s)
        if (big) {
            g.fillStyle = `rgba(255,255,255,${(a * 0.4).toFixed(2)})`
            g.fillRect(x - 1, y + 1, 1, 1)
            g.fillRect(x + s, y + 1, 1, 1)
            g.fillRect(x + 1, y - 1, 1, 1)
            g.fillRect(x + 1, y + s, 1, 1)
        }
    }
    return c
}

/** Luna pixel-art (disco con muescas) con halo suave. */
function drawMoon(g, cx, cy, r, alpha) {
    g.save()
    g.globalAlpha = alpha
    const halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 3.5)
    halo.addColorStop(0, 'rgba(226,236,255,0.22)')
    halo.addColorStop(1, 'rgba(226,236,255,0)')
    g.fillStyle = halo
    g.fillRect(cx - r * 3.5, cy - r * 3.5, r * 7, r * 7)
    g.fillStyle = '#e9eefb'
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.fill()
    // Muescas (pixel-art): cráteres y borde comido a la derecha.
    g.fillStyle = '#cdd6ea'
    g.fillRect(cx - r * 0.45, cy - r * 0.5, r * 0.34, r * 0.34)
    g.fillRect(cx + r * 0.1, cy + r * 0.12, r * 0.26, r * 0.26)
    g.fillRect(cx - r * 0.2, cy + r * 0.42, r * 0.2, r * 0.18)
    g.restore()
}

/**
 * Único punto de ataque: comparten cooldown el clic izquierdo (camera.click) y
 * el teclado/táctil (game.js). Así no hace falta tocar player.js ni duplicar
 * temporizadores. Devuelve true sólo cuando se ejecutó la acción.
 */
export function tryAttack(player, tile) {
    if (!player || typeof player.do !== 'function' || !tile)
        return false
    const now = globalThis.performance?.now?.() ?? Date.now()
    if (now - lastAttackAt < ATTACK_COOLDOWN_MS)
        return false
    lastAttackAt = now
    player.do(Player.Action.ATTACK, tile)
    return true
}

/** INTERACT con flanco/cooldown: el botón derecho mantenido no repetía la acción. */
export function tryInteract(player, tile) {
    if (!player || typeof player.do !== 'function' || !tile)
        return false
    const now = globalThis.performance?.now?.() ?? Date.now()
    if (now - lastInteractAt < INTERACT_COOLDOWN_MS)
        return false
    lastInteractAt = now
    player.do(Player.Action.INTERACT, tile)
    return true
}

/**
 * Encuadre de emergencia usado SÓLO si el ajuste de zoom diera una escala
 * inválida. El encuadre normal ya no usa estos mínimos: lo manda el modo de
 * zoom elegido (teselas visibles en el eje corto, ver `game/zoom.js`). El
 * mundo llena SIEMPRE la pantalla: no hay cuadrado con letterbox.
 */
const MIN_COLS = 7
const MIN_ROWS = 5

/** Bloques que NO delimitan la superficie del terreno (no abren subsuelo). */
const NON_GROUND = new Set([
    'air', 'hojas', 'arbusto', 'flor', 'flor-azul', 'flor-amarilla', 'cat-flower',
    'trigo', 'trigo-2', 'trigo-3', 'trigo-4', 'semilla-trigo', 'semilla-papa',
    'papa-1', 'papa-2', 'papa-3', 'zanahoria-1', 'zanahoria-2', 'zanahoria-3',
    'papa-silvestre', 'ladder', 'agua', 'antorcha', 'cama', 'puerta-abierta',
    'piedra-suelta', 'cable', 'cable-h', 'cable-v', 'cable-x', 'palanca', 'boton',
    'placa-presion', 'lampara-senal', 'lampara-senal-encendida', 'fuente-senal',
    'repetidor', 'inversor', 'compuerta-and', 'compuerta-or', 'compuerta-xor',
    'memoria-sr', 'contador', 'comparador', 'temporizador', 'detector-flanco',
])

/**
 * Etiqueta de interacción: qué hace el clic derecho sobre lo que apuntas.
 * Sin esto el jugador nuevo no sabe que el horno, el cofre, la mesa, la puerta
 * o un habitante son interactuables (Etapa V.5 §23). Se muestra una sola línea
 * corta, con el nombre visible del bloque, nunca el id interno.
 */
const INTERACT_LABELS = Object.freeze({
    cofre: 'Abrir cofre',
    trabajo: 'Abrir mesa de trabajo',
    horno: 'Abrir horno',
    'bloque-comandos': 'Abrir bloque de comandos',
    puerta: 'Abrir puerta',
    'puerta-abierta': 'Cerrar puerta',
    palanca: 'Usar palanca',
    boton: 'Pulsar botón',
    'placa-presion': 'Pisar la placa',
    cama: 'Descansar',
    tienda: 'Comerciar',
    colmenar: 'Recoger miel',
    'prensa-patata': 'Usar la prensa',
    fabrica: 'Abrir la fábrica',
})
const ENTITY_LABELS = Object.freeze({
    patatero: 'Hablar',
    gallina: 'Alimentar',
    cerdo: 'Alimentar',
    vaca: 'Alimentar',
    oveja: 'Alimentar',
    papaseta: 'Alimentar',
    acechador: 'Atacar',
})
const HINT_REACH = 3.4

export class Camera extends Entity {
    constructor({ world, player, tiles }) {
        super()
        this.map = world.map
        this.entities = world.entities
        this.player = player
        this.tiles = tiles
        this.rows = tiles
        this.cols = tiles
        this.view = new Cord(0, 0)
        this.selected_tile = new Cord(0, 26)
        this.tile_offset = Math.floor(tiles / 2)
        this.tile_offset_x = Math.floor(tiles / 2)

        // Zoom configurable (V.6): estado resuelto de `mcp.settings.v1`.
        // `tile_size` sigue siendo LA única fuente de la transformación, así
        // que `tileAt`/`tileAtExact` y `__tileScreen` siguen siendo exactos.
        this.zoom = readZoomState()
        this.zoomMode = this.zoom.mode
        this.zoomScale = this.zoom.scale
        this.zoomPlatform = this.zoom.platform
        this.zoomFactor = this.zoom.factor
        this.zoomTarget = 0

        // Seguimiento crítico sin velocidad: α = 1 - e^(-dt/τ). Sin muelle, sin rebote.
        this.follow_tau = 0.14
        this.snap_distance = 0.02

        // Seams opcionales de etapa III (los instala el orquestador vía
        // shell.particles / shell.lighting; si faltan, se resuelven del
        // shell en cada draw sin coste apreciable).
        this.particles = null
        this.lighting = null
        this._bgCache = null
        this._bgKey = ''
        // Etiqueta de interacción (HUD contextual): texto, alfa animada y
        // caché con throttle para no recorrer entidades cada frame.
        this._hint = { text: '', alpha: 0, at: -1e9, x: 0, y: 0 }

        this.ui = []
        const position_layout = new LinearLayout({
            size: new Cord(
                CONTAINER_REFERENCE.MATCH_PARENT,
                CONTAINER_REFERENCE.MATCH_PARENT,
            ),
            align: [ALIGN.BOTTOM, ALIGN.RIGHT],
            padding: new Cord4(0, 0, 120, 300),
        })
        // Q-V5-005: las coordenadas son información de depuración, no HUD.
        // Se muestran sólo con ?debug=1 o activando __game.shell.debugHud.
        this._debugHudUrl = (() => {
            try { return new URLSearchParams(globalThis.location?.search ?? '').get('debug') === '1' }
            catch { return false }
        })()
        this.position_ui = new TextView({
            bgcolor: '#000000aa',
            visibility: this._debugHudUrl ? VISIBILITY.VISIBLE : VISIBILITY.GONE,
            text: this.player.position.toString(),
            textProperties: {
                color: 'ghostwhite',
                font_size: 25,
            },
            size: new Cord(
                CONTAINER_REFERENCE.WRAP_CONTENT,
                C_SUM(CONTAINER_REFERENCE.WRAP_CONTENT, 3),
            ),
            padding: 8,
        })
        // Es sólo una etiqueta de coordenadas: no consume clics. La semántica
        // de View/LinearLayout (hojas y contenedores sin on_click dejan pasar
        // el clic) hace innecesario el parche position_layout.click de antes.
        position_layout.addView(this.position_ui)
        this.ui.push(position_layout)
        this.ui.push(this.player.inventory.hotbar)
        this.ui.push(this.player.inventory.main)
    }

    draw() {
        const vw = this.view?.x || this.size
        const vh = this.view?.y || this.size
        const cols = this.cols || this.tiles
        const rows = this.rows || this.tiles
        const offX = this.tile_offset_x ?? this.tile_offset
        ctx.save()
        ctx.beginPath()
        ctx.rect(this.offset.x, this.offset.y, vw, vh)
        ctx.clip()

        // Fondo parallax (cielo degradado por hora, nubes y siluetas) bajo
        // el terreno jugable: nunca tapa las teselas.
        try { this.#drawBackground() } catch {}

        normalize(this.offset.x, this.offset.y, this.tile_size, this.tile_size)
        ctx.save()

        const px = this.position.x
        if (px < 0) {
            let p = -px % 1
            if (p == 0)
                ctx.translate(0, this.position.y % 1)
            else
                ctx.translate(p - 1, this.position.y % 1)
        } else
            ctx.translate(-px % 1, this.position.y % 1)
        const rx = Math.floor(px)
        const ry = Math.floor(this.position.y)

        // Fondo de subsuelo (Etapa V.5): todo lo que queda por debajo del
        // primer bloque sólido de cada columna se pinta oscuro ANTES de las
        // teselas. Sin esto, cualquier túnel, cueva o pozo era un agujero al
        // cielo: al minar hacia abajo aparecía el paisaje de fondo y una mina
        // parecía una ventana. Una pasada de getXY por columna y un rect por
        // columna; las teselas sólidas se dibujan encima.
        try {
            // Pared de fondo: textura de tierra oscurecida (patrón en caché)
            // en vez de un plano negro liso. Un `createPattern` con la imagen
            // real mantiene la estética pixel-art sin dibujar celda a celda.
            const dirt = BLOCKS.tierra?.img
            if (this._wallPattern === undefined || this._wallPatternSrc !== dirt) {
                this._wallPatternSrc = dirt
                this._wallPattern = null
                try {
                    this._wallPattern = dirt ? ctx.createPattern(dirt, 'repeat') : null
                    // El patrón vive en espacio de usuario (1 unidad = 1
                    // tesela): sin reescalarlo, una textura de 16 px cubriría
                    // 16 teselas y se vería como un plano liso.
                    const w = dirt?.naturalWidth || dirt?.width
                    const h = dirt?.naturalHeight || dirt?.height
                    if (this._wallPattern && typeof DOMMatrix === 'function' && w && h)
                        this._wallPattern.setTransform?.(new DOMMatrix([1 / w, 0, 0, 1 / h, 0, 0]))
                } catch {}
            }
            const wall = this._wallPattern
            for (let x = -1; x <= cols + 1; x++) {
                const bx = rx + x - offX
                // Tramo de subsuelo: de la primera a la última tesela sólida
                // visibles de la columna, es decir el aire ENCERRADO (cueva,
                // túnel, cámara). Un pozo abierto desde arriba no tiene sólido
                // por encima y sigue enseñando cielo, que es lo correcto.
                // Plantas, muebles, cables y antorchas no cuentan como suelo.
                let firstRow = -1
                let lastRow = -1
                for (let y = -1; y <= rows; y++) {
                    const by = ry - y + this.tile_offset
                    const id = idOf(this.map.getXY(bx, by))
                    if (NON_GROUND.has(id))
                        continue
                    if (firstRow < 0)
                        firstRow = y
                    lastRow = y
                }
                if (firstRow < 0 || lastRow <= firstRow)
                    continue
                const start = firstRow
                const h = lastRow - firstRow + 1
                if (wall) {
                    ctx.fillStyle = wall
                    ctx.fillRect(x, start, 1, h)
                }
                ctx.fillStyle = wall ? 'rgba(9,12,20,0.70)' : '#161a24'
                ctx.fillRect(x, start, 1, h)
            }
        } catch {}
        // Etapa IV-C (solo dibujo): facades defensivas resueltas una vez por
        // frame. Sin circuits/mechanisms (pre-integración) todo es null y el
        // bucle de terreno es el histórico, sin coste apreciable.
        let mechFacade = null
        let circuitsFacade = null
        try {
            mechFacade = this.mechanisms ?? globalThis.__game?.shell?.mechanisms ?? null
            circuitsFacade = this.circuits ?? globalThis.__game?.shell?.circuits ?? null
        } catch {}
        const signalLevelAt = (bx, by) => {
            try {
                const fn = typeof circuitsFacade?.levelAt === 'function' ? circuitsFacade.levelAt
                    : typeof circuitsFacade?.powerAt === 'function' ? circuitsFacade.powerAt : null
                return fn ? Math.max(0, Math.min(15, Math.round(Number(fn.call(circuitsFacade, bx, by)) || 0))) : 0
            } catch { return 0 }
        }
        for (let y = -1; y <= rows; y++) {
            for (let x = -1; x <= cols; x++) {
                const bx = rx + x - offX
                const by = ry - y + this.tile_offset
                const block = this.map.getXY(bx, by)
                // El aire no blitea nada: su PNG es transparente y gastaba
                // fill-rate en ~49 teselas/frame. Comparar por id (no por
                // identidad): un generador de mod puede devolver el def del
                // registro {id:'air'}, no el gráfico de BLOCKS.
                const bid = idOf(block)
                if (bid !== 'air') {
                    // Glide de pistón (150 ms): el bloque empujado se dibuja
                    // rezagado hacia su origen; la lógica ya lo movió.
                    let glide = null
                    try { glide = mechFacade?.glidesAt?.(bx, by) ?? null } catch {}
                    // §16-C: sprite de pistón rotado por facing (la textura
                    // mira al este en reposo: cabeza de madera a la derecha)
                    // y brazo/cabeza al extenderse, en el marco rotado.
                    // facing mechanisms: 0=este,1=sur(pantalla abajo),
                    // 2=oeste,3=norte(pantalla arriba). Sin facade (o sin
                    // estado) at() es null/0 y se dibuja como hasta hoy.
                    let pistonAngle = 0
                    let pistonExtended = false
                    if (bid === 'piston' || bid === 'piston-adhesivo') {
                        try {
                            const info = mechFacade?.at?.(bx, by) ?? null
                            if (info) {
                                const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2]
                                pistonAngle = angles[info.facing] ?? 0
                                pistonExtended = info.extended === true
                            }
                        } catch {}
                    }
                    if (glide && (!glide.id || glide.id === bid))
                        draw_image(block, x + (glide.sx ?? 0), y + (glide.sy ?? 0), 1, 1)
                    else if (pistonAngle !== 0 || pistonExtended) {
                        ctx.save()
                        ctx.translate(x + 0.5, y + 0.5)
                        ctx.rotate(pistonAngle)
                        draw_image(block, -0.5, -0.5, 1, 1)
                        if (pistonExtended) {
                            // Brazo + cabeza en el marco rotado (+x = facing).
                            ctx.fillStyle = '#8a5c39'
                            ctx.fillRect(0.16, -0.13, 0.34, 0.26)
                            ctx.fillStyle = '#a2733c'
                            ctx.fillRect(0.44, -0.21, 0.11, 0.42)
                            ctx.fillStyle = '#5d3b22'
                            ctx.fillRect(0.44, -0.21, 0.11, 0.07)
                            if (bid === 'piston-adhesivo') {
                                ctx.fillStyle = '#57a967'
                                ctx.fillRect(0.52, -0.10, 0.05, 0.20)
                            }
                        }
                        ctx.restore()
                    }
                    else
                        draw_image(block, x, y, 1, 1)
                    // Brillo por nivel de señal en cables y lámparas (0..15).
                    if (circuitsFacade && bid &&
                        (bid.startsWith('cable') || bid === 'lampara-senal')) {
                        const lvl = signalLevelAt(bx, by)
                        if (lvl > 0) {
                            ctx.fillStyle = `rgba(255,214,110,${0.10 + (lvl / 15) * 0.45})`
                            ctx.fillRect(x, y, 1, 1)
                        }
                    }
                }
                // El contorno de selección lo dibuja `game/mining.js:drawSelection`
                // (trazo doble claro/oscuro, solo sobre objetivos válidos y
                // dentro de alcance). Aquí ya no se pinta nada.
            }
        }
        ctx.restore()

        for (const entity of this.entities) {
            const px = -this.position.x + offX + entity.position.x
            const py = this.position.y - entity.position.y + this.tile_offset
            ctx.translate(px, py)
            // Sombra de contacto (Etapa IV-C): elipse oscura bajo los pies,
            // en el espacio local de la entidad (unidades de tesela).
            try {
                const ew = entity.size?.x ?? entity.w ?? 0.8
                const eh = entity.size?.y ?? entity.h ?? 1
                ctx.save()
                ctx.fillStyle = 'rgba(0,0,0,0.28)'
                ctx.beginPath()
                ctx.ellipse(ew / 2, Math.max(0.05, eh - 0.03), ew * 0.42, 0.07, 0, 0, Math.PI * 2)
                ctx.fill()
                ctx.restore()
            } catch {}
            entity.draw(this.tile_size)
            ctx.translate(-px, -py)
        }

        // Etapa IV-C: overlay de inspección (apagado por defecto = coste
        // cero con salida temprana) e ítems en tránsito si el host de
        // transporte expone listas. Todo defensivo: sin circuits/auto no
        // se dibuja nada de esto.
        try {
            let inspectOn = false
            const circ = circuitsFacade
            if (circ && typeof circ.inspect === 'function') {
                const v = circ.inspect()
                inspectOn = v === true || v?.on === true || v?.enabled === true
            } else if (circ && 'inspect' in circ) {
                const v = circ.inspect
                inspectOn = v === true || v?.on === true
            } else {
                const v = mechFacade?.inspect?.()
                inspectOn = v === true
            }
            if (inspectOn) {
                const FLOW_IDS = new Set(['conducto', 'clasificador', 'tolva'])
                const SIGNAL_IDS = new Set([
                    'cable', 'cable-h', 'cable-v', 'cable-x', 'palanca', 'boton',
                    'placa-presion', 'fuente-senal', 'lampara-senal', 'repetidor',
                    'inversor', 'compuerta-and', 'compuerta-or', 'compuerta-xor',
                    'memoria-sr', 'contador', 'comparador', 'temporizador',
                    'detector-flanco', 'sensor-jugador', 'sensor-criatura',
                    'sensor-luz', 'sensor-hora', 'sensor-cultivo',
                    'sensor-inventario', 'sensor-horno', 'piston', 'piston-adhesivo',
                    'puerta', 'puerta-abierta', 'plataforma',
                ])
                ctx.save()
                ctx.font = '600 0.17px Caskaydia, monospace'
                ctx.textBaseline = 'middle'
                ctx.textAlign = 'center'
                for (let gy = -1; gy <= rows; gy++) {
                    for (let gx = -1; gx <= cols; gx++) {
                        const bx = rx + gx - offX
                        const by = ry - gy + this.tile_offset
                        const bid = idOf(this.map.getXY(bx, by))
                        if (!bid || bid === 'air')
                            continue
                        if (SIGNAL_IDS.has(bid)) {
                            const lvl = signalLevelAt(bx, by)
                            // Placa pequeña en la esquina: el número ya no
                            // desborda la tesela ni tapa el sprite del bloque.
                            ctx.fillStyle = lvl > 0 ? 'rgba(52,34,8,0.88)' : 'rgba(10,16,18,0.72)'
                            ctx.fillRect(gx + 0.64, gy + 0.05, 0.3, 0.26)
                            ctx.fillStyle = lvl > 0 ? '#ffd66e' : '#a9b6b2'
                            ctx.fillText(String(lvl), gx + 0.79, gy + 0.185)
                        }
                        if ((bid === 'piston' || bid === 'piston-adhesivo') &&
                            mechFacade?.stuckAt?.(bx, by)) {
                            ctx.strokeStyle = '#ff5040'
                            ctx.lineWidth = 0.07
                            ctx.beginPath()
                            ctx.moveTo(gx + 0.18, gy + 0.18)
                            ctx.lineTo(gx + 0.82, gy + 0.82)
                            ctx.moveTo(gx + 0.82, gy + 0.18)
                            ctx.lineTo(gx + 0.18, gy + 0.82)
                            ctx.stroke()
                        }
                        if (FLOW_IDS.has(bid)) {
                            let facing = 0
                            try { facing = mechFacade?.at?.(bx, by)?.facing ?? 0 } catch {}
                            const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]] // pantalla
                            const [vx, vy] = dirs[facing] ?? dirs[0]
                            const cx = gx + 0.5, cy = gy + 0.5, r = 0.22
                            ctx.fillStyle = '#63e6d5'
                            ctx.beginPath()
                            ctx.moveTo(cx + vx * r, cy + vy * r)
                            ctx.lineTo(cx - vy * r * 0.8 - vx * r * 0.5,
                                cy + vy * r * 0.8 - vx * r * 0.5)
                            ctx.lineTo(cx - vx * r * 0.5 + vy * r * 0.8,
                                cy - vy * r * 0.5 - vx * r * 0.8)
                            ctx.closePath()
                            ctx.fill()
                        }
                    }
                }
                ctx.restore()
            }
            // Ítems en tránsito (host B): lista defensiva, dibujo pequeño.
            try {
                const auto = globalThis.__game?.shell?.auto ?? null
                const transit = typeof auto?.transit === 'function' ? auto.transit()
                    : typeof auto?.transitItems === 'function' ? auto.transitItems()
                        : typeof auto?.transitList === 'function' ? auto.transitList() : null
                if (Array.isArray(transit)) {
                    for (const it of transit) {
                        const wx = Number(it?.x), wy = Number(it?.y)
                        if (!Number.isFinite(wx) || !Number.isFinite(wy))
                            continue
                        const g = BLOCKS[it.id] ?? ITEMS[it.id] ?? null
                        if (!g)
                            continue
                        const gx = wx - rx + offX
                        const gy = ry - wy + this.tile_offset
                        draw_image(g, gx + 0.25, gy + 0.25, 0.5, 0.5)
                    }
                }
            } catch {}
        } catch {}

        // Partículas y luz: cada host aplica SU PROPIO normalize(offset, tile),
        // así que se dibujan con la transformación de teselas ya deshecha (la
        // de terreno+entidades). Antes se llamaban dentro de ese espacio y el
        // doble `normalize` las escalaba y desplazaba otra vez: las partículas
        // acababan fuera de pantalla y la luz caía sobre otra zona.
        ctx.restore()
        try {
            const parts = this.particles ?? globalThis.__game?.shell?.particles
            parts?.draw?.(this)
        } catch {}
        try {
            const lighting = this.lighting ?? globalThis.__game?.shell?.lighting
            lighting?.draw?.(this)
        } catch {}

        const debugHud = this._debugHudUrl || globalThis.__game?.shell?.debugHud === true
        const debugVisibility = debugHud ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        if (this.position_ui.visibility !== debugVisibility)
            this.position_ui.visibility = debugVisibility
        if (debugHud)
            this.position_ui.set_text(this.player.position.toString(2))
        for (const layout of this.ui) {
            // Una vista que lanza al dibujar (p. ej. un HUD de mod) no debe
            // romper el frame entero: se avisa una sola vez por vista.
            try {
                layout.draw()
            } catch (err) {
                if (!drawFailedViews.has(layout)) {
                    drawFailedViews.add(layout)
                    console.warn('[camera] vista que falla al dibujar:', err)
                }
            }
        }
    }

    /**
     * Fondo parallax en píxeles de pantalla (dentro del clip del viewport,
     * antes del transform de teselas). Cielo con gradiente por hora, nubes
     * a la deriva y dos capas de siluetas (colinas/montañas) con tinte por
     * hora y bioma. Todo pre-renderizado por bandas: por frame sólo hay
     * offsets modulares y drawImage.
     */
    #drawBackground() {
        const size = this.view?.x || this.size
        const height = this.view?.y || this.size
        if (!size || !this.offset) return
        let time = 0
        try { time = Number(globalThis.__game?.shell?.time?.value) || 0 } catch {}
        let biome = ''
        try { biome = this.map?.biomeAt?.(Math.floor(this.player?.position?.x ?? 0)) ?? '' } catch {}
        const band = Math.floor(time / 1000)
        const key = `${band}|${biome}`
        if (this._bgKey !== key || !this._bgCache) {
            const sky = skyRgbAt(time)
            const dayF = Math.min(1, Math.max(0, (sky[0] + sky[1] + sky[2]) / 560))
            // Tinte por bioma: montaña = gris azulado, seco = cálido,
            // húmedo/bosque = verde más profundo, resto = neutro.
            let far = mix3(sky, [88, 122, 110], 0.55)
            let near = mix3(sky, [52, 84, 66], 0.72)
            if (biome === 'montana') {
                far = mix3(sky, [110, 124, 140], 0.62)
                near = mix3(sky, [76, 90, 108], 0.78)
            } else if (biome === 'seco') {
                far = mix3(sky, [168, 132, 84], 0.5)
                near = mix3(sky, [120, 92, 56], 0.66)
            }
            // De noche las siluetas se fusionan casi con el cielo.
            far = mix3(far, sky, (1 - dayF) * 0.35)
            near = mix3(near, sky, (1 - dayF) * 0.25)
            const cloudColor = dayF > 0.4 ? 'rgba(255,255,255,0.85)' : 'rgba(90,104,140,0.55)'
            this._bgCache = {
                sky,
                far: ridgeCanvas(1234, 190, 130, rgb(far)),
                near: ridgeCanvas(987, 230, 90, rgb(near)),
                clouds: cloudsCanvas(cloudColor),
                stars: starsCanvas(0x57A25),
            }
            this._bgKey = key
        }
        const bg = this._bgCache
        const ox = this.offset.x, oy = this.offset.y
        // Cielo degradado: cenit = color de hora, horizonte más claro.
        const horizon = mix3(bg.sky, [255, 255, 255], 0.22)
        const gradient = ctx.createLinearGradient(0, oy, 0, oy + height)
        gradient.addColorStop(0, rgb(bg.sky))
        gradient.addColorStop(0.65, rgb(horizon))
        gradient.addColorStop(1, rgb(mix3(horizon, bg.sky, 0.5)))
        ctx.fillStyle = gradient
        ctx.fillRect(ox, oy, size, height)

        const tilePx = this.tile_size || size / (this.tiles || 7)
        const camX = this.position?.x ?? 0
        const drift = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000
        // Ancho del patrón: el doble del viewport para que el módulo nunca
        // descubra el borde en pantallas ultrapanorámicas.
        const patW = Math.max(size * 1.6, height * 2)
        const drawLayer = (img, factor, baseYFrac, heightFrac, extraDrift = 0) => {
            if (!img) return
            const patH = height * heightFrac
            const off = -(((camX * factor * tilePx) + extraDrift * tilePx) % patW + patW) % patW
            const y = oy + height * baseYFrac
            ctx.drawImage(img, ox + off - patW, y, patW, patH)
            ctx.drawImage(img, ox + off, y, patW, patH)
            ctx.drawImage(img, ox + off + patW, y, patW, patH)
        }
        // Nubes: capa alta, deriva lenta propia además de la cámara.
        drawLayer(bg.clouds, 0.12, 0.04, 0.22, drift * 0.02)
        drawLayer(bg.far, 0.35, 0.34, 0.34)
        drawLayer(bg.near, 0.6, 0.46, 0.36)

        // Noche: estrellas y luna. La opacidad sale de la hora (dayF), así que
        // aparecen en el atardecer y se van al amanecer sin campos extra.
        const dayF = Math.min(1, Math.max(0, (bg.sky[0] + bg.sky[1] + bg.sky[2]) / 560))
        const nightF = Math.min(1, Math.max(0, (0.9 - dayF) / 0.5))
        if (nightF > 0.02) {
            ctx.save()
            ctx.globalAlpha = nightF
            if (bg.stars)
                drawLayer(bg.stars, 0.06, 0.0, 0.62, drift * 0.004)
            // Luna: parallax muy lento, arriba a la derecha.
            const moonR = Math.max(10, height * 0.035)
            const moonW = Math.max(size * 1.9, height * 2)
            const moonOff = -(((camX * 0.03 * tilePx) + drift * tilePx * 0.0015) % moonW + moonW) % moonW
            drawMoon(ctx, ox + size * 0.74 + moonOff * 0.08, oy + height * 0.14, moonR, 0.95)
            ctx.restore()
        }
    }

    /**
     * La crosshair se dibuja el ÚLTIMO, después del overlay del shell, para que
     * siga viéndose encima del menú creativo, la consola o el horno.
     * Escala con la tesela (antes 25 px fijos: invisible en pantallas grandes
     * y desproporcionada en pequeñas) y se oculta fuera del viewport.
     */
    drawCrosshair() {
        const x = Number(mouse?.x), y = Number(mouse?.y)
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return
        if (this.offset && (x < this.offset.x || y < this.offset.y ||
            x > this.offset.x + (this.view?.x ?? this.size) ||
            y > this.offset.y + (this.view?.y ?? this.size)))
            return
        const s = Math.max(16, Math.min(38, (this.tile_size || 120) * 0.15))
        draw_image(UI_GRAPHICS.crosshair, x - s / 2, y - s / 2, s, s)
        this.#drawInteractionHint(x, y)
    }

    /**
     * Texto bajo la mira con la acción disponible sobre el objetivo. Se
     * recalcula como mucho cada 120 ms (recorrer entidades cada frame cuesta
     * una lista de hasta 400 instancias) y se desvanece al cambiar de estado.
     */
    #drawInteractionHint(x, y) {
        const hint = this._hint
        if (!hint)
            return
        let blocked = false
        try { blocked = globalThis.__game?.isUiBlocking?.() === true } catch {}
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        if (blocked) {
            hint.text = ''
        } else if (now - hint.at > 120) {
            hint.at = now
            hint.text = this.#hintTextAt()
        }
        const target = hint.text ? 1 : 0
        const fadeDt = Math.min(0.12, Math.max(0, (now - (hint.fadeAt ?? now)) / 1000))
        hint.fadeAt = now
        hint.alpha += (target - hint.alpha) * Math.min(1, fadeDt * 10)
        if (hint.alpha < 0.02) {
            hint.alpha = 0
            return
        }
        const size = Math.max(13, Math.min(24, (this.tile_size || 120) * 0.115))
        ctx.save()
        ctx.globalAlpha = Math.min(1, hint.alpha)
        ctx.font = `${Math.round(size)}px Caskaydia`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const tw = ctx.measureText(hint.text).width
        const padX = size * 0.6
        const bh = Math.round(size * 1.7)
        const bw = Math.round(tw + padX * 2)
        const bx = Math.round(Math.min(Math.max(x, bw / 2 + 6), (this.view?.x ?? this.size) - bw / 2 - 6))
        const by = Math.round(y + size * 1.15)
        ctx.fillStyle = 'rgba(12,18,20,0.82)'
        ctx.fillRect(bx - bw / 2, by, bw, bh)
        ctx.strokeStyle = 'rgba(120,220,205,0.55)'
        ctx.lineWidth = 1
        ctx.strokeRect(bx - bw / 2 + 0.5, by + 0.5, bw - 1, bh - 1)
        ctx.fillStyle = '#eef7f4'
        ctx.fillText(hint.text, bx, by + bh / 2 + 0.5)
        ctx.restore()
    }

    /** Acción disponible sobre el tile apuntado o sobre una entidad cercana. */
    #hintTextAt() {
        try {
            const p = this.player
            if (!p?.position || !this.selected_tile)
                return ''
            const pcx = p.position.x + (p.size?.x ?? 1) / 2
            const pcy = p.position.y + (p.size?.y ?? 1) / 2
            const t = this.selected_tile
            const id = idOf(this.map?.getXY?.(t.x, t.y))
            const label = id ? INTERACT_LABELS[id] : ''
            if (label) {
                const d = Math.hypot(t.x + 0.5 - pcx, t.y + 0.5 - pcy)
                if (d <= HINT_REACH)
                    return label
            }
            const facade = globalThis.__game?.shell?.entities
            const list = typeof facade?.list === 'function' ? facade.list() : null
            if (!Array.isArray(list) || !list.length)
                return ''
            let best = null
            for (const inst of list) {
                if (!inst || !(inst.health > 0))
                    continue
                const cx = (inst.x ?? 0) + (inst.w ?? 1) / 2
                const cy = (inst.y ?? 0) + (inst.h ?? 1) / 2
                const d = Math.hypot(cx - pcx, cy - pcy)
                if (d > HINT_REACH)
                    continue
                // Sólo si el puntero está sobre la criatura o muy cerca.
                const gx = cx - Math.floor(this.position.x) + (this.tile_offset_x ?? this.tile_offset)
                const gy = Math.floor(this.position.y) - cy + this.tile_offset
                const px = this.offset.x + gx * this.tile_size
                const py = this.offset.y + gy * this.tile_size
                const near = Math.hypot(mouse.x - px, mouse.y - py) <= this.tile_size * 1.1
                if (!near)
                    continue
                if (!best || d < best.d)
                    best = { d, id: inst.typeId }
            }
            return best ? (ENTITY_LABELS[best.id] ?? '') : ''
        } catch { return '' }
    }

    /**
     * Tile apuntado desde una posición de canvas. Lo usa update() para la
     * crosshair y click() para atacar: así un tap no ataca con el tile del
     * frame anterior (M-04).
     */
    /**
     * Tesela EXACTA bajo un punto de pantalla, sin recorte de alcance.
     * `tileAt` añade el recorte a la caja de alcance del jugador (asistencia
     * de puntería: apuntar a la esquina de la pantalla selecciona lo más
     * lejano que se puede alcanzar). Para contratos de «qué hay bajo el
     * puntero» usa ésta.
     */
    tileAtExact(x, y) {
        const offX = this.tile_offset_x ?? this.tile_offset
        const sx = (x - this.offset.x) / this.tile_size - offX + this.position.x
        const sy = Math.ceil(-(y - this.offset.y) / this.tile_size + this.tile_offset + this.position.y)
        return new Cord(Math.floor(sx), Math.floor(sy))
    }

    tileAt(x, y) {
        const p = this.player
        const pcx = p.position.x + p.size.x / 2
        const offX = this.tile_offset_x ?? this.tile_offset
        // +1 en vertical: `draw` traslada la rejilla por la parte fraccionaria
        // de la cámara, así que la fila correcta bajo el puntero es d+1.
        let sx = (x - this.offset.x) / this.tile_size - offX + this.position.x
        if (sx < pcx)
            p.look_left = true
        else if (sx > pcx + 1)
            p.look_left = false
        // Alcance generoso: a media tesela o en pleno salto se debe poder
        // seleccionar bloques por encima/debajo del cuerpo, no sólo el de al lado.
        if (sx < pcx - 2)
            sx = pcx - 2
        else if (sx > pcx + 2.5)
            sx = pcx + 2.5
        // `ceil` en vez de `floor(+1)`: el píxel del borde superior de una
        // tesela también le pertenece (el rango dibujado es [top, top+1)).
        let sy = Math.ceil(-(y - this.offset.y) / this.tile_size + this.tile_offset + this.position.y)
        if (sy < p.position.y - 2.5)
            sy = p.position.y - 2.5
        else if (sy > p.position.y + 3)
            sy = p.position.y + 3
        return new Cord(Math.floor(sx), Math.floor(sy))
    }

    update(dt) {
        // Lerp exponencial independiente del framerate: monotonico, sin overshoot.
        const px = this.player.position.x
        const py = this.player.position.y
        const alpha = 1 - Math.exp(-dt / this.follow_tau)
        this.position.x += (px - this.position.x) * alpha
        this.position.y += (py - this.position.y) * alpha
        if (Math.abs(px - this.position.x) < this.snap_distance)
            this.position.x = px
        if (Math.abs(py - this.position.y) < this.snap_distance)
            this.position.y = py

        // Con una UI modal encima la mira queda congelada: mover el cursor
        // sobre el menú no re-apunta el tile ni gira al jugador.
        if (globalThis.__game?.isUiBlocking?.())
            return
        const tile = this.tileAt(mouse.x, mouse.y)
        this.selected_tile.x = tile.x
        this.selected_tile.y = tile.y
    }

    resize(canvas) {
        const w = Math.max(1, canvas.width)
        const h = Math.max(1, canvas.height)
        // Zoom V.6: la escala se elige en TESLAS VISIBLES del eje corto, no
        // con un divisor fijo de alto/ancho. Lee el ajuste en cada resize, así
        // un cambio de orientación o de móvil→escritorio se reencuadra solo.
        this.zoom = readZoomState()
        this.zoomMode = this.zoom.mode
        this.zoomScale = this.zoom.scale
        this.zoomPlatform = this.zoom.platform
        this.zoomFactor = this.zoom.factor
        this.zoomTarget = zoomTarget(this.zoom, h >= w ? 'portrait' : 'landscape')
        const tile = tileSizeFor(w, h, this.zoom)
        // Asserts baratos: una escala no finita o un viewport sin llenar
        // rompería la inversión exacta de `__tileScreen`. Fallar en voz alta
        // en desarrollo, degradar al encuadre histórico en producción.
        if (!Number.isFinite(tile) || tile <= 0) {
            console.assert(false, '[camera] tile_size inválido; usando encuadre seguro')
            this.tile_size = Math.min(h / MIN_ROWS, w / MIN_COLS)
        } else
            this.tile_size = tile
        const safe = this.tile_size
        // Sin tope inferior de 7×5: el modo «cercano» muestra MENOS teselas
        // a propósito. Forzar 7 aquí rompía `offset` (negativo) y con él la
        // inversión exacta de `__tileScreen`.
        this.cols = Math.max(1, Math.ceil(w / safe - 1e-6))
        this.rows = Math.max(1, Math.ceil(h / safe - 1e-6))
        this.view.x = w
        this.view.y = h
        // `size` se conserva por compatibilidad (métricas de diálogos y luz):
        // es el lado corto en píxeles de la vista.
        this.size = Math.min(w, h)
        this.tile_offset = Math.floor(this.rows / 2)
        this.tile_offset_x = Math.floor(this.cols / 2)
        this.offset = new Cord((w - this.cols * safe) / 2, (h - this.rows * safe) / 2)
        for (const layout of this.ui) {
            layout.resize(canvas)
        }
    }

    /** Recalcular con el zoom vigente (lo llama `game/zoom.js:applyZoom`). */
    applyZoom() {
        const el = globalThis.document?.querySelector?.('canvas')
        if (el)
            this.resize(el)
    }

    /** Sonda de verificación: modo/escala/teselas con la geometría actual. */
    getZoom() {
        return {
            mode: this.zoomMode, scale: this.zoomScale,
            platform: this.zoomPlatform, factor: this.zoomFactor,
            target: this.zoomTarget, tile: this.tile_size,
            cols: this.cols, rows: this.rows,
            view: { x: this.view?.x, y: this.view?.y },
        }
    }

    click(click) {
        for (let i = this.ui.length - 1; i >= 0; i--) {
            const ui = this.ui[i]
            const clicked = ui.click(click)
            if (clicked) return
        }
        if (!globalThis.__game?.isUiBlocking?.())
            tryAttack(this.player, this.tileAt(click.x, click.y))
    }

    /**
     * ¿Hay una vista interactiva (p. ej. la hotbar) bajo el puntero? El ataque
     * del bucle va por `keys.mouseLeft`, no por el evento click, así que hacía
     * falta esta comprobación para que seleccionar un slot no rompa/coloque.
     */
    uiAt(click) {
        if (!click)
            return false
        const walk = view => {
            if (!view || view.visibility !== VISIBILITY.VISIBLE)
                return false
            if (typeof view.on_click === 'function' && view.contains?.(click.x, click.y))
                return true
            for (const child of (view.views ?? []))
                if (walk(child))
                    return true
            return false
        }
        for (let i = this.ui.length - 1; i >= 0; i--)
            if (walk(this.ui[i]))
                return true
        return false
    }
}
