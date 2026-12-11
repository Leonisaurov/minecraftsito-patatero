"use strict"

/**
 * Menú creativo estilo Minecraft: el item se lleva EN EL CURSOR, la paleta es
 * infinita y el inventario/hotbar de abajo es el real del jugador. Usa su
 * propio fondo (creative-gui.png), no el del inventario.
 */
import { BLOCKS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { mouse } from "../inputs.js"
import { canvas } from "../canvas.js"
import ImageView from "../ui/ImageView.js"
import TextView from "../ui/TextView.js"
import Button from "../ui/Button.js"
import CloseButton from "../ui/CloseButton.js"
import ItemSlot from "../ui/ItemSlot.js"
import setRectShared from "../ui/setRect.js"
import { CONTAINER_REFERENCE } from "../ui/measures/AspectRation.js"
import { Cord } from "../ui/measures/cord.js"
import { RelativeLayout } from "../ui/RelativeLayout.js"
import { View, VISIBILITY } from "../ui/View.js"
import { Color } from "../ui/Color.js"

const BASE_W = 360
const BASE_H = 330
const P_COLS = 9
const P_ROWS = 4
const MAX_STACK = 64

const SECTIONS = [
    { name: 'Construcción', test: id => /^(pasto|tierra|cobblestone|wood|tronco|command|tnt|tienda|horno|bloque-patata)/.test(id) },
    { name: 'Naturaleza', test: id => /^(empanadillas|hojas|ladder|flor|cat-flower|trigo)/.test(id) },
    { name: 'Todo', test: () => true },
]

const nameOf = graphic => graphic?.name ?? graphic?.id ?? graphic?.texture ?? ''
const air = () => ({ type: BLOCKS.air, amount: 0 })

/** Ranura que sigue al ratón: el stack que lleva el jugador "en la mano". */
class CursorSlot extends ItemSlot {
    click() { return false }
    draw() {
        this.position.x = mouse.x - this.size.x / 2
        this.position.y = mouse.y - this.size.y / 2
        super.draw()
    }
}

// Variante local: igual que la compartida, pero además re-resuelve medidas
// (el creativo depende del resize para el cursor/hover que siguen al ratón).
function setRect(view, x, y, w, h) {
    setRectShared(view, x, y, w, h)
    view.resize(view.father ?? null)
}

export function installCreative(world, ctx = {}) {
    const overlay = ctx.overlay ?? world?.camera?.overlay
    const player = ctx.player ?? world?.player
    if (!overlay || typeof overlay.add !== 'function' || !player)
        return { open: () => false, close: () => false, dispose: () => false }

    let isOpen = false
    let section = 0
    let page = 0
    let held = null

    const root = new RelativeLayout({
        size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
        position: new Cord(0, 0),
    })
    root.visibility = VISIBILITY.GONE
    root.blocksWorld = true

    const dropHeld = () => {
        if (!held)
            return true
        held = null
        refresh()
        return true
    }
    const dim = new View({ bgcolor: '#00000066', on_click: dropHeld })
    const background = new ImageView({ src: UI_GRAPHICS.creative, on_click: dropHeld })
    const tabs = SECTIONS.map((s, i) => new Button({
        text: s.name,
        bgcolor: i === 0 ? '#4a3a63' : '#241a33',
        border: { width: 1, color: '#a886cf' },
        textProperties: { font_size: 11, font: 'sans-serif', color: '#f3e6ff' },
        onclick: () => { section = i; page = 0; refresh() },
    }))
    const pageLabel = new TextView({
        text: '',
        textProperties: new TextView.TextViewProperties({ font_size: 11, color: '#d9c2f5' }),
    })
    const prevPage = new Button({
        text: '<', bgcolor: '#241a33', border: { width: 1, color: '#8a6bb0' },
        textProperties: { font_size: 13, color: '#f3e6ff' },
        onclick: () => { page = Math.max(0, page - 1); refresh() },
    })
    const nextPage = new Button({
        text: '>', bgcolor: '#241a33', border: { width: 1, color: '#8a6bb0' },
        textProperties: { font_size: 13, color: '#f3e6ff' },
        onclick: () => { page++; refresh() },
    })
    const close = new CloseButton({
        bgcolor: '#3a1f18', border: { width: 1, color: '#ffb347' },
        onclick: () => setOpen(false),
    })
    const nameView = new TextView({
        text: '',
        textProperties: new TextView.TextViewProperties({ font_size: 11, color: '#f3e6ff' }),
    })

    // Paleta infinita (9x4).
    const palette = []
    for (let i = 0; i < P_COLS * P_ROWS; i++) {
        const slot = new ItemSlot({ on_click: () => handleSlot(slotAtView(slot), false) })
        slot.slotKind = 'palette'
        palette.push(slot)
    }
    // Inventario real del jugador: 3 filas + hotbar (fila 3).
    const invSlots = []
    for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 9; col++) {
            const slot = new ItemSlot({
                on_click: () => {
                    const hit = slotAtView(slot)
                    handleSlot(hit, false)
                    if (row === 3)
                        player.inventory?.selectSlot?.(col, 3)
                    player.syncHand?.()
                },
            })
            slot.slotKind = 'inventory'
            slot.slotRow = row
            slot.slotCol = col
            invSlots.push(slot)
        }
    }
    const cursorSlot = new CursorSlot({ on_click: null })
    cursorSlot.slotKind = 'cursor'

    // Fondo primero, cursor al final: se dibuja por encima de todo.
    for (const view of [dim, background, pageLabel, prevPage, nextPage, close, nameView,
        ...tabs, ...palette, ...invSlots, cursorSlot])
        root.addView(view)
    overlay.add(root)

    function currentIds() {
        const all = Object.keys(BLOCKS).filter(id => id !== 'air' && BLOCKS[id]).sort()
        return SECTIONS[section].name === 'Todo'
            ? all
            : all.filter(SECTIONS[section].test)
    }

    function paletteGraphic(slot) {
        return slot._graphic && slot._graphic !== BLOCKS.air ? slot._graphic : null
    }
    function entryOf(slot) {
        return player.inventory?.entryAt?.(slot.slotRow, slot.slotCol) ?? null
    }
    function slotAtView(slot) {
        if (slot.slotKind === 'palette')
            return { kind: 'palette', graphic: paletteGraphic(slot) }
        if (slot.slotKind === 'inventory')
            return { kind: 'inventory', row: slot.slotRow, col: slot.slotCol,
                graphic: entryOf(slot)?.type ?? BLOCKS.air }
        return null
    }

    function slotAt(x, y) {
        for (const slot of invSlots) {
            if (x >= slot.position.x && x <= slot.position.x + slot.size.x &&
                y >= slot.position.y && y <= slot.position.y + slot.size.y)
                return slotAtView(slot)
        }
        for (const slot of palette) {
            if (x >= slot.position.x && x <= slot.position.x + slot.size.x &&
                y >= slot.position.y && y <= slot.position.y + slot.size.y)
                return slotAtView(slot)
        }
        return null
    }

    /** Clic izquierdo = stack completo / soltar; derecho = una unidad. */
    function handleSlot(hit, right) {
        if (!hit)
            return dropHeld()
        if (hit.kind === 'palette') {
            if (hit.graphic)
                held = { type: hit.graphic, amount: right ? 1 : MAX_STACK }
            refresh()
            return true
        }
        const entry = player.inventory?.entryAt?.(hit.row, hit.col)
        if (!entry)
            return true
        const inv = player.inventory
        if (!held) {
            if (entry.type !== BLOCKS.air) {
                held = { type: entry.type, amount: entry.amount }
                entry.type = BLOCKS.air
                entry.amount = 0
                inv?.bump?.()
            }
        } else if (entry.type === BLOCKS.air) {
            const n = right ? 1 : held.amount
            entry.type = held.type
            entry.amount = n
            held.amount -= n
            if (held.amount <= 0)
                held = null
            inv?.bump?.()
        } else if (entry.type === held.type && entry.amount < MAX_STACK) {
            const n = right ? 1 : Math.min(MAX_STACK - entry.amount, held.amount)
            entry.amount += n
            held.amount -= n
            if (held.amount <= 0)
                held = null
            inv?.bump?.()
        } else if (!right && entry.type !== held.type) {
            // Intercambio: el stack de la ranura pasa al cursor.
            const swap = { type: entry.type, amount: entry.amount }
            entry.type = held.type
            entry.amount = held.amount
            held = swap
            inv?.bump?.()
        }
        refresh()
        return true
    }

    function onContext(ev) {
        if (!isOpen || ev.defaultPrevented)
            return
        ev.preventDefault()
        handleSlot(slotAt(ev.offsetX, ev.offsetY), true)
    }
    canvas.addEventListener('contextmenu', onContext)

    function refresh() {
        const ids = currentIds()
        const pages = Math.max(1, Math.ceil(ids.length / (P_COLS * P_ROWS)))
        page = Math.min(page, pages - 1)
        const shown = ids.slice(page * P_COLS * P_ROWS, (page + 1) * P_COLS * P_ROWS)
        palette.forEach((slot, i) => {
            const graphic = shown[i] ? BLOCKS[shown[i]] : BLOCKS.air
            slot.setItem(graphic, 0)
            slot.setSelected(!!held && held.type === graphic)
        })
        invSlots.forEach(slot => {
            const entry = entryOf(slot)
            slot.setItem(entry?.type ?? BLOCKS.air, entry?.amount ?? 0)
            slot.setSelected(player.inventory?.selected?.x === slot.slotCol &&
                player.inventory?.selected?.y === slot.slotRow)
        })
        cursorSlot.setItem(held?.type ?? BLOCKS.air, held?.amount ?? 0)
        pageLabel.set_text(`${section + 1}/${SECTIONS.length}  ·  ${page + 1}/${pages}`)
        tabs.forEach((tab, i) => {
            tab.bgcolor = Color.from(i === section ? '#4a3a63' : '#241a33')
        })
        updateHover()
        overlay.invalidate?.()
    }

    function resize() {
        // Escala la composición completa; en móvil cabe sin desbordar.
        const k = Math.min(2, (canvas.width - 40) / BASE_W, (canvas.height - 40) / BASE_H)
        const W = BASE_W * k, H = BASE_H * k
        const X = (canvas.width - W) / 2
        const Y = (canvas.height - H) / 2
        setRect(dim, 0, 0, canvas.width, canvas.height)
        setRect(background, X, Y, W, H)
        // X cuadrada con mínimo táctil de 30 (antes 26k×12k, chata).
        const closeSize = Math.max(30, 26 * k)
        setRect(close, X + W - closeSize - 4 * k, Y + 2 * k, closeSize, closeSize)
        // Fuentes escaladas con k solo hacia abajo (antes fijas: con k<1 se
        // salían del botón; con k>1 el tamaño de siempre ya llena el hueco).
        for (const tab of tabs)
            tab.textProperties.font_size = Math.max(8, Math.min(11, 11 * k))
        pageLabel.textProperties.font_size = Math.max(8, Math.min(11, 11 * k))
        prevPage.textProperties.font_size = Math.max(8, Math.min(13, 13 * k))
        nextPage.textProperties.font_size = Math.max(8, Math.min(13, 13 * k))
        nameView.textProperties.font_size = Math.max(8, Math.min(11, 11 * k))
        tabs.forEach((tab, i) => setRect(tab, X + 18 * k + i * 74 * k,
            Y + 18 * k, 70 * k, 14 * k))
        setRect(pageLabel, X + 252 * k, Y + 18 * k, 62 * k, 14 * k)
        setRect(prevPage, X + 318 * k, Y + 18 * k, 18 * k, 14 * k)
        setRect(nextPage, X + 338 * k, Y + 18 * k, 16 * k, 14 * k)
        setRect(nameView, X + 204 * k, Y + 179 * k, 142 * k, 10 * k)
        const size = 30 * k, gap = 8 * k
        palette.forEach((slot, i) => slot.layout(
            X + 12 * k + (i % P_COLS) * (size + gap),
            Y + 38 * k + Math.floor(i / P_COLS) * (34 * k), size, 11 * k))
        invSlots.forEach((slot, i) => {
            const row = Math.floor(i / 9), col = i % 9
            slot.layout(X + 12 * k + col * (size + gap),
                Y + (row === 3 ? 294 : 192 + row * 34) * k, size, 11 * k)
        })
        cursorSlot.layout(0, 0, 34 * k, 12 * k)
        refresh()
    }

    // El nombre del item señalado (o del que lleva el cursor) siempre visible.
    // La invalidación va en el listener de ratón, NO en draw(): con el overlay
    // cacheado, draw() no se llama mientras `_dirty` sea false (ciclo muerto).
    let lastName = ''
    let lastX = -1, lastY = -1
    function updateHover() {
        if (!isOpen)
            return
        if (mouse.x !== lastX || mouse.y !== lastY) {
            lastX = mouse.x
            lastY = mouse.y
            overlay.invalidate?.()
        }
        const hit = slotAt(mouse.x, mouse.y)
        const hovered = hit?.graphic && hit.graphic !== BLOCKS.air ? hit.graphic : null
        const graphic = hovered ?? held?.type
        const name = graphic && graphic !== BLOCKS.air ? nameOf(graphic) : ''
        if (name !== lastName) {
            nameView.set_text(name)
            lastName = name
            overlay.invalidate?.()
        }
    }
    function onPointerMove() { updateHover() }
    document.addEventListener('mousemove', onPointerMove)
    document.addEventListener('pointermove', onPointerMove)

    function setOpen(open) {
        isOpen = !!open
        root.visibility = isOpen ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        if (isOpen) {
            resize()
            refresh()
        } else {
            held = null
            refresh()
        }
        overlay.invalidate?.()
        return isOpen
    }

    const isCtrlE = ev => (ev.ctrlKey || ev.metaKey) &&
        (ev.key === 'e' || ev.key === 'E') && !ev.altKey

    function onKeyDown(ev) {
        if (!isCtrlE(ev) || ev.repeat)
            return
        if (globalThis.__commands?.isOpen || player.is_inventory_open ||
            (globalThis.__game?.shell?.overlay?.views ?? []).some(v =>
                v !== root && v?.blocksWorld === true && v.visibility === VISIBILITY.VISIBLE))
            return
        ev.preventDefault()
        ev.stopImmediatePropagation()
        setOpen(!isOpen)
    }
    function onKeyUp(ev) {
        if (!isCtrlE(ev))
            return
        ev.preventDefault()
        ev.stopImmediatePropagation()
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)
    overlay.resize?.(canvas)
    resize()

    return {
        get isOpen() { return isOpen },
        get held() { return held },
        open: () => setOpen(true),
        close: () => setOpen(false),
        toggle: () => setOpen(!isOpen),
        panel: root,
        resize,
        refresh,
        dispose() {
            document.removeEventListener('keydown', onKeyDown, true)
            document.removeEventListener('keyup', onKeyUp, true)
            canvas.removeEventListener('contextmenu', onContext)
            document.removeEventListener('mousemove', onPointerMove)
            document.removeEventListener('pointermove', onPointerMove)
            overlay.views = (overlay.views ?? []).filter(view => view !== root)
            root.dispose?.()
            overlay.invalidate?.()
            return true
        },
    }
}

export default installCreative
