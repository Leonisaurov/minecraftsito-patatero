"use strict"

/**
 * Menú de comercio con un habitante (Etapa V-B, contrato §7): ranuras con
 * iconos reales (ImageView vía ItemSlot + cantidad) para lo que entregas
 * (`give`) y lo que recibes (`take`), existencias y motivo si no está
 * disponible, la bolsa del habitante y tu inventario real enlazado con
 * InventoryGrid a `inventory.revision` (sin refresh manual). Clic en una
 * oferta disponible = ejecutar el trueque atómico vía
 * `economy.executeTrade(uid, key, inventory)`; si falta material, stock
 * o hueco, la oferta se muestra deshabilitada con su motivo y el clic no
 * mueve nada. Cierre con la CloseButton única de ui/ (blocksWorld).
 *
 * Geometría en espacio de referencia 176×266 como FurnaceView: k se
 * acota por ancho y alto para que la hotbar interior no desborde el
 * panel en ventanas bajas.
 */
import { canvas } from "../canvas.js"
import { BLOCKS } from "../graphics/game_assets.js"
import {
    BufferAdapter, InventoryAdapter, graphicForId, normalizeStack,
} from "../game/containers.js"
import CloseButton from "./CloseButton.js"
import InventoryGrid from "./InventoryGrid.js"
import ItemSlot from "./ItemSlot.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { GuiTitle, guiTitleProps, guiTitleRect, placeGuiClose } from "./GuiChrome.js"
import { guiMetrics } from "./measures/gui.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"

const MAX_ROWS = 6
const MAX_STACKS_PER_SIDE = 2
const PANEL_H_REF = 266
const ROW_H_REF = 22
const ROWS_Y_REF = 48

export class TradeView extends RelativeLayout {
    constructor({ inventory, player = null, economy = null, onClose = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = "trade"
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.inventory = inventory
        this.player = player
        this.economy = economy
        this.onClose = onClose
        this.inst = null
        this.message = null
        this.messageAt = 0
        this._offers = []
        this._invRevision = -1
        this._npcRevision = -1
        this._geom = null

        this.dim = new View({ bgcolor: "#00000066", on_click: () => this.hide() })
        this.panel = new View({
            bgcolor: "#b9b9b9",
            border: { color: "#555555", width: 2 },
        })
        this.title = new GuiTitle({ text: "Comercio", textProperties: guiTitleProps(2) })
        this.npcLabel = new TextView({
            text: "",
            textProperties: new TextView.TextViewProperties({ font_size: 10, color: "#444444" }),
        })
        this.status = new TextView({
            text: "",
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: "#c9b48c" }),
        })
        this.status.resize_up = () => this.status.invalidatePaint?.()
        this.closeButton = new CloseButton({
            bgcolor: "#5a2e22", border: { width: 1, color: "#ffb347" },
            onclick: () => this.hide(),
        })

        this.npcSlots = []
        for (let i = 0; i < 9; i++) {
            const slot = new ItemSlot({ on_click: () => 0 })
            this.npcSlots.push(slot)
        }

        this._rows = []
        for (let i = 0; i < MAX_ROWS; i++) {
            const row = { giveSlots: [], takeSlots: [], stock: null, reason: null, arrow: null, state: null }
            for (let j = 0; j < MAX_STACKS_PER_SIDE; j++) {
                const giveSlot = new ItemSlot({ on_click: () => this.tryTrade(i) })
                const takeSlot = new ItemSlot({ on_click: () => this.tryTrade(i) })
                row.giveSlots.push(giveSlot)
                row.takeSlots.push(takeSlot)
            }
            row.arrow = new TextView({
                text: ">",
                textProperties: new TextView.TextViewProperties({ font_size: 14, color: "#333333" }),
            })
            row.arrow.resize_up = () => row.arrow.invalidatePaint?.()
            row.stock = new TextView({
                text: "",
                textProperties: new TextView.TextViewProperties({ font_size: 10, color: "#333333" }),
            })
            row.stock.resize_up = () => row.stock.invalidatePaint?.()
            row.reason = new TextView({
                text: "",
                textProperties: new TextView.TextViewProperties({ font_size: 10, color: "#8a2015" }),
            })
            row.reason.resize_up = () => row.reason.invalidatePaint?.()
            this._rows.push(row)
        }

        this.grid = new InventoryGrid({ inventory, rows: 3, hotbar: true })

        this.addView(this.dim)
        this.addView(this.panel)
        this.addView(this.title)
        this.addView(this.npcLabel)
        for (const slot of this.npcSlots)
            this.addView(slot)
        for (const row of this._rows) {
            for (const slot of [...row.giveSlots, ...row.takeSlots])
                this.addView(slot)
            this.addView(row.arrow)
            this.addView(row.stock)
            this.addView(row.reason)
        }
        this.addView(this.status)
        this.addView(this.closeButton)
        this.addView(this.grid)
    }

    _economy() {
        if (this.economy)
            return this.economy
        try { return globalThis.__game?.shell?.economy ?? null } catch { return null }
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    offers() { return [...this._offers] }

    open(inst) {
        this.inst = inst ?? null
        this.message = null
        this._invRevision = -1
        this._npcRevision = -1
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.refresh()
        return this
    }

    hide() {
        this.visibility = VISIBILITY.GONE
        this.invalidatePaint()
        this.onClose?.()
        return this
    }

    dispose() {
        this.hide()
    }

    say(text) {
        this.message = String(text)
        this.messageAt = performance.now()
        this.status.set_text(this.message)
        this.invalidatePaint()
    }

    /** Disponibilidad por el lado del jugador (material y hueco tras dar). */
    _playerCheck(offer) {
        if (!offer.available)
            return { ok: false, label: offer.reason ?? 'No disponible' }
        if (!this.inventory)
            return { ok: false, label: 'Sin inventario' }
        const adapter = new InventoryAdapter(this.inventory)
        const sim = new BufferAdapter({ slotCount: Math.max(1, adapter.slots().length) })
        sim.deserialize(adapter.slots())
        for (const raw of offer.give) {
            const stack = normalizeStack(raw)
            if (!stack)
                continue
            const got = sim.extract(
                { id: stack.id, durability: stack.durability, meta: stack.meta }, stack.amount)
            if (!got || got.amount < stack.amount)
                return { ok: false, label: `Te falta ${stack.id}` }
        }
        for (const raw of offer.take) {
            const stack = normalizeStack(raw)
            if (!stack)
                continue
            if (sim.insert(stack) < stack.amount)
                return { ok: false, label: 'Sin hueco en tu bolsa' }
        }
        return { ok: true, label: null }
    }

    _layoutRows() {
        const geom = this._geom
        if (!geom)
            return
        const { X, Y, k } = geom
        const cell = 18 * k
        this._rows.forEach((row, i) => {
            const offer = this._offers[i] ?? null
            const rowY = Y + (ROWS_Y_REF + i * ROW_H_REF) * k
            const giveCount = offer ? Math.min(MAX_STACKS_PER_SIDE, offer.give.length) : 0
            const takeCount = offer ? Math.min(MAX_STACKS_PER_SIDE, offer.take.length) : 0
            row.giveSlots.forEach((slot, j) => {
                slot.layout(X + (8 + j * 19) * k, rowY, cell, Math.max(8, 11 * k))
                slot.visibility = offer && j < giveCount ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            })
            const arrowX = X + (8 + Math.max(1, giveCount) * 19) * k
            setRect(row.arrow, arrowX, rowY + 2 * k, 12 * k, 14 * k)
            row.arrow.visibility = offer ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            row.takeSlots.forEach((slot, j) => {
                const tx = X + (8 + Math.max(1, giveCount) * 19 + 13 + j * 19) * k
                slot.layout(tx, rowY, cell, Math.max(8, 11 * k))
                slot.visibility = offer && j < takeCount ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            })
            const textX = X + 118 * k
            setRect(row.stock, textX, rowY + 1 * k, 56 * k, 11 * k)
            setRect(row.reason, textX, rowY + 11 * k, 56 * k, 11 * k)
            row.stock.visibility = offer ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            row.reason.visibility = offer ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        })
    }

    refresh() {
        const economy = this._economy()
        const inst = this.inst
        const npc = inst?.data?.npc ?? null
        const profession = npc?.profession ?? null
        const name = npc?.name ?? profession ?? 'Habitante'
        this.title.set_text(npc?.name || profession ? `${name}` : 'Comercio')
        this.npcLabel.set_text(npc ? `Bolsa de ${name}${profession ? ` (${profession})` : ''}` : '')

        const offers = inst && economy && typeof economy.offersFor === 'function'
            ? (economy.offersFor(inst) ?? []) : []
        this._offers = offers.slice(0, MAX_ROWS)

        // Bolsa del habitante (primeras 9 pilas no vacías).
        let npcAdapter = null
        try { npcAdapter = (inst && economy?.invAdapter?.(inst)) || null } catch {}
        const npcStacks = npcAdapter?.slots?.().filter(Boolean) ?? []
        this.npcSlots.forEach((slot, i) => {
            const stack = npcStacks[i] ?? null
            slot.setItem(stack ? graphicForId(stack.id) : BLOCKS.air, stack?.amount ?? 0)
        })
        this._npcRevision = npcAdapter?.revision ?? -1

        this._rows.forEach((row, i) => {
            const offer = this._offers[i] ?? null
            row.state = null
            if (!offer) {
                row.stock.set_text('')
                row.reason.set_text('')
                return
            }
            const check = this._playerCheck(offer)
            row.state = check
            const paintSlot = (slot, raw) => {
                const stack = raw ? normalizeStack(raw) : null
                slot.setItem(stack ? graphicForId(stack.id) : BLOCKS.air, stack?.amount ?? 0)
                slot.border.color = check.ok ? 'transparent' : '#8a3324'
                if (stack && !check.ok)
                    slot.bgcolor = '#555555aa'
            }
            row.giveSlots.forEach((slot, j) => paintSlot(slot, offer.give[j] ?? null))
            row.takeSlots.forEach((slot, j) => paintSlot(slot, offer.take[j] ?? null))
            row.stock.set_text(offer.infinite ? 'inf.' : `quedan ${offer.stockLeft ?? 0}`)
            row.reason.set_text(check.ok ? '' : (check.label ?? ''))
        })
        this._layoutRows()

        this._invRevision = this.inventory?.revision ?? -1
        const fresh = this.message && performance.now() - this.messageAt < 2200
        if (!fresh) {
            this.status.set_text(this._offers.length
                ? `${this._offers.length} oferta(s): pulsa una para intercambiar.`
                : 'Este habitante no comercia.')
        } else {
            this.status.set_text(this.message)
        }
        this.invalidatePaint()
    }

    tryTrade(index) {
        let offer = this._offers[index] ?? null
        const economy = this._economy()
        if (!offer || !this.inst || !economy)
            return 0
        // La oferta visible puede estar obsoleta (el habitante repone o
        // vende por otra vía): se recalcula en fresco antes de comprobar.
        try {
            const fresh = economy.offersFor?.(this.inst)?.find(o => o.key === offer.key)
            if (fresh)
                offer = fresh
        } catch {}
        const check = this._playerCheck(offer)
        if (!check.ok) {
            this.say(check.label ?? 'No disponible.')
            this.refresh()
            return 0
        }
        const uid = this.inst.uid ?? this.inst
        let result = null
        try { result = economy.executeTrade(uid, offer.key, this.inventory) } catch (error) {
            this.say(`No se pudo comerciar: ${error?.message ?? error}`)
            return 0
        }
        if (!result?.ok) {
            this.say(result?.reason ?? 'No se pudo comerciar.')
            this.refresh()
            return 0
        }
        const gave = (result.give ?? offer.give).map(s => `${s.amount} ${s.id}`).join(', ')
        const took = (result.take ?? offer.take).map(s => `${s.amount} ${s.id}`).join(', ')
        this.say(`Intercambio hecho: diste ${gave} y recibiste ${took}.`)
        this.refresh()
        return 1
    }

    update(delta) {
        super.update(delta)
        if (this.visibility !== VISIBILITY.VISIBLE || !this.inst)
            return
        const invRevision = this.inventory?.revision ?? -1
        let npcRevision = -1
        try { npcRevision = this._economy()?.invAdapter?.(this.inst)?.revision ?? -1 } catch {}
        if (invRevision !== this._invRevision || npcRevision !== this._npcRevision)
            this.refresh()
        if (this.message && performance.now() - this.messageAt > 2200) {
            this.message = null
            this.refresh()
        }
    }

    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        const m = guiMetrics(176, PANEL_H_REF)
        const k = m.k
        const W = m.W
        const H = m.H
        const X = m.X
        const Y = m.Y
        this._geom = { X, Y, k, W, H }

        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        setRect(this.panel, X, Y, W, H)
        const t = guiTitleRect(m)
        setRect(this.title, t.x, t.y, t.w, t.h)
        this.title.textProperties = guiTitleProps(k)
        this.title.textProperties.refresh(String(this.title.text ?? ''))
        setRect(this.npcLabel, X + 8 * k, Y + 18 * k, 150 * k, 10 * k)
        placeGuiClose(this.closeButton, m)
        this.npcSlots.forEach((slot, i) => {
            slot.layout(X + (8 + i * 18) * k, Y + 27 * k, 17 * k, Math.max(8, 10 * k))
        })
        // El aviso va BAJO el panel, pero en ventanas bajas (844×390) el panel
        // casi llena la altura: recortar aquí dejaba el texto fuera de pantalla.
        setRect(this.status, X + 4 * k,
            Math.min(Y + H + 6, canvas.height - 20), W - 8 * k, 16)
        this._layoutRows()
        this.grid.layoutGrid(
            X + 8 * k, Y + 184 * k, 18 * k, 18 * k, 18 * k, 4 * k, 11)
        return this
    }
}

export default TradeView
