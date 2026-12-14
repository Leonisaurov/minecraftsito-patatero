"use strict"

/**
 * Diálogo social con un habitante (Etapa V-C, contrato §7): retrato con el
 * frame real de su profesión (`ENTITY_GRAPHICS['patatero-<prof>']`),
 * nombre/profesión/actividad REAL (`inst.data.npc` +
 * `inst.behaviorState.activity` si A lo publica; si no, profesión, noche
 * y hogar), una línea de diálogo del registro `registerDialogue` por
 * profesión/especie o fallback contextual del estado real, y botones:
 * Hablar tema (otra línea), Comerciar (perezoso `economy.openTrade`),
 * Encargo (perezoso `economy.questFor/acceptQuest/turnInQuest`) y Cerrar
 * (`CloseButton`). `blocksWorld`: el mundo no recibe el clic ni el jugador
 * se mueve con el panel abierto (hit-test estándar de `ui/`, táctil igual).
 *
 * Apertura: `openDialogFor(inst, deps)` — el orquestador cablea en
 * game-shell `npcs.onDialogRequest = inst => openDialogFor(inst, {...})`
 * (hook de A en shell/npcs.js); aquí solo se resuelve la vista singleton
 * en el overlay y se abre. Sin overlay/economy, todo degrada a texto.
 */
import { ctx, canvas } from "../canvas.js"
import { ENTITY_GRAPHICS, UI_GRAPHICS } from "../graphics/game_assets.js"
import { getRegistries } from "../mods/api.js"
import Button from "./Button.js"
import CloseButton from "./CloseButton.js"
import ImageView from "./ImageView.js"
import setRect from "./setRect.js"
import TextView from "./TextView.js"
import { Cord } from "./measures/cord.js"
import { CONTAINER_REFERENCE } from "./measures/AspectRation.js"
import { RelativeLayout } from "./RelativeLayout.js"
import { View, VISIBILITY } from "./View.js"

const ACTIVITY_TEXT = {
    dormir: 'durmiendo', sleep: 'durmiendo',
    comer: 'comiendo', eat: 'comiendo',
    vagar: 'paseando', wander: 'paseando',
    esperar: 'esperando', idle: 'esperando tranquilo',
    irAE: 'en camino', goto: 'en camino',
    socializar: 'charlando con la aldea',
    cosechar: 'cosechando trigo maduro', farm: 'trabajando la granja',
    minar: 'picando piedra y mena', mine: 'picando piedra y mena',
    herreria: 'trabajando la fragua', smelt: 'atizando el horno',
    comerciar: 'atendiendo el puesto', trade: 'atendiendo el puesto',
    transportar: 'cargando el morral', haul: 'cargando el morral',
    huir: 'huyendo al refugio', flee: 'huyendo al refugio',
    failed: 'bloqueado en su ruta',
}

const PROFESSION_TEXT = {
    vecino: 'Vecino', agricultor: 'Agricultor', minero: 'Minero',
    herrero: 'Herrero', comerciante: 'Comerciante', transportista: 'Transportista',
}

const npcOf = inst => {
    if (!inst || typeof inst !== 'object')
        return {}
    return (inst.data?.npc && typeof inst.data.npc === 'object')
        ? inst.data.npc
        : (inst.data && typeof inst.data === 'object' ? inst.data : {})
}
const activityOf = (inst, npc) => {
    const bs = inst?.behaviorState ?? inst?.data?.behaviorState ?? {}
    const raw = bs.activity ?? bs.mode ?? npc.activity ?? inst?.activity ?? null
    return raw == null || raw === '' ? null : String(raw)
}
const isNightNow = () => {
    try {
        const t = globalThis.__game?.shell?.time
        if (typeof t?.isNight === 'function')
            return t.isNight() === true
        if (typeof t?.phase === 'function') {
            const p = String(t.phase())
            return p.includes('night') || p.includes('noche')
        }
        const v = Number(t?.value ?? t?.now ?? NaN)
        if (Number.isFinite(v))
            return v >= 13000 && v < 23000
    } catch {}
    return false
}

function registeredLines(inst, npc, activity) {
    let all = []
    try { all = Object.values(getRegistries()?.dialogues ?? {}) } catch {}
    const byProfession = all.find(d => d.profession && d.profession === npc.profession)
    const bySpecies = all.find(d => !d.profession && d.species && d.species === npc.species)
    const picked = byProfession ?? bySpecies ?? null
    if (!picked)
        return null
    try {
        const ctxObj = { inst, npc, profession: npc.profession, species: npc.species, activity }
        const lines = typeof picked.lines === 'function' ? picked.lines(ctxObj) : picked.lines
        if (Array.isArray(lines) && lines.length)
            return lines.map(String)
        if (typeof lines === 'string' && lines)
            return [lines]
    } catch {}
    return null
}

function fallbackLine({ npc, activity, night }) {
    if (activity) {
        const text = ACTIVITY_TEXT[activity] ?? `en ${activity}`
        if (night && activity !== 'dormir' && activity !== 'sleep')
            return `Es de noche y aun así estoy ${text}. Ven a mi casa si quieres hablar.`
        return `Estoy ${text} ahora mismo.`
    }
    if (night)
        return 'De noche busco mi cama; esta aldea duerme pronto.'
    if (npc.home)
        return 'Vivo aquí cerca. Si me ves pasear, es que la rutina va bien.'
    const prof = PROFESSION_TEXT[npc.profession] ?? 'vecino'
    return `Soy ${npc.name ?? 'un patatero'}, ${prof.toLowerCase()} de esta aldea.`
}

export class DialogView extends RelativeLayout {
    constructor({ player = null } = {}) {
        super({
            size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, CONTAINER_REFERENCE.MATCH_PARENT),
            position: new Cord(0, 0),
        })
        this.tag = 'dialog'
        this.blocksWorld = true
        this.visibility = VISIBILITY.GONE
        this.player = player
        this.inst = null
        this.deps = {}
        this._lineIdx = 0
        this._lines = null
        this._activity = null
        this._npc = {}

        this.dim = new View({ bgcolor: '#00000066', on_click: () => this.hide() })
        this.panel = new View({
            bgcolor: '#e7d6ae', border: { width: 2, color: '#865b2f' },
        })
        this.portrait = new ImageView({ src: UI_GRAPHICS.steve })
        this.nameText = new TextView({
            text: 'Habitante',
            textProperties: new TextView.TextViewProperties({ font_size: 17, color: '#4b3320' }),
        })
        this.subText = new TextView({
            text: '',
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#7a5a35' }),
        })
        this.lineText = new TextView({
            text: '',
            textProperties: new TextView.TextViewProperties({ font_size: 13, color: '#3a2718' }),
        })
        this.statusText = new TextView({
            text: '',
            textProperties: new TextView.TextViewProperties({ font_size: 12, color: '#8c2f35' }),
        })
        for (const t of [this.nameText, this.subText, this.lineText, this.statusText])
            t.resize_up = () => t.invalidatePaint?.()

        const btnProps = new TextView.TextViewProperties({ font_size: 13, color: '#f2dfb4' })
        const btnBorder = { width: 1, color: '#ffb347' }
        this.topicButton = new Button({
            text: 'Hablar tema', bgcolor: '#6b4a2e', border: btnBorder,
            textProperties: btnProps, onclick: () => this.nextTopic(),
        })
        this.tradeButton = new Button({
            text: 'Comerciar', bgcolor: '#6b4a2e', border: btnBorder,
            textProperties: btnProps, onclick: () => this.pressTrade(),
        })
        this.questButton = new Button({
            text: 'Encargo', bgcolor: '#6b4a2e', border: btnBorder,
            textProperties: btnProps, onclick: () => this.pressQuest(),
        })
        this.closeButton = new CloseButton({
            bgcolor: '#3a1f18', border: { width: 1, color: '#ffb347' },
            onclick: () => this.hide(),
        })
        for (const v of [this.dim, this.panel, this.portrait, this.nameText, this.subText,
            this.lineText, this.statusText, this.topicButton, this.tradeButton,
            this.questButton, this.closeButton])
            this.addView(v)
    }

    get isOpen() { return this.visibility === VISIBILITY.VISIBLE }

    _economy() {
        try {
            return this.deps.economy ??
                globalThis.__game?.shell?.economy ?? null
        } catch { return null }
    }

    _hasTrades() {
        const eco = this._economy()
        try {
            const offers = typeof eco?.offersFor === 'function'
                ? eco.offersFor(this.inst) : null
            return Array.isArray(offers) && offers.length > 0
        } catch { return false }
    }

    _questState() {
        const eco = this._economy()
        try {
            const q = typeof eco?.questFor === 'function' ? eco.questFor(this.inst) : null
            return q?.state ?? null
        } catch { return null }
    }

    _refreshButtons() {
        const eco = this._economy()
        this.tradeButton.visibility = this._hasTrades() ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        const qs = this._questState()
        this.questButton.visibility = eco ? VISIBILITY.VISIBLE : VISIBILITY.GONE
        this.questButton.set_text(qs === 'offered' ? 'Aceptar encargo'
            : qs === 'active' ? 'Entregar encargo' : 'Encargo')
        this.topicButton.visibility = (this._lines?.length ?? 0) > 1
            ? VISIBILITY.VISIBLE : VISIBILITY.GONE
    }

    _showLine() {
        const line = this._lines?.[this._lineIdx % this._lines.length] ?? ''
        this.lineText.set_text(String(line))
    }

    nextTopic() {
        if (!this._lines?.length)
            return 0
        this._lineIdx++
        this._showLine()
        this.invalidatePaint()
        return 1
    }

    pressTrade() {
        const eco = this._economy()
        const open = eco?.openTrade ?? eco?.openCommerce ?? eco?.tradeWith ?? null
        if (typeof open !== 'function') {
            this.statusText.set_text('Este habitante no comercia ahora.')
            this.invalidatePaint()
            return 0
        }
        const inst = this.inst
        this.hide() // el puesto de B ocupa el overlay a continuación
        try { open.call(eco, inst) } catch {}
        return 1
    }

    pressQuest() {
        const eco = this._economy()
        if (!eco) {
            this.statusText.set_text('Sin encargos disponibles.')
            this.invalidatePaint()
            return 0
        }
        const state = this._questState()
        try {
            if (state === 'offered' && typeof eco.acceptQuest === 'function') {
                eco.acceptQuest(this.inst)
                this.statusText.set_text('Encargo aceptado. Trae lo pedido y vuelve.')
            } else if (state === 'active' && typeof eco.turnInQuest === 'function') {
                const res = eco.turnInQuest(this.inst)
                this.statusText.set_text(res?.ok === false
                    ? 'Aún no puedo entregar ese encargo.'
                    : 'Encargo entregado. ¡Gracias!')
            } else if (typeof eco.questFor === 'function' && eco.questFor(this.inst)) {
                this.statusText.set_text('Encargo en curso.')
            } else {
                this.statusText.set_text('Ahora no tengo ningún encargo para ti.')
            }
        } catch {
            this.statusText.set_text('El encargo no se pudo completar.')
        }
        this._refreshButtons()
        this.invalidatePaint()
        return 1
    }

    openFor(inst, deps = {}) {
        this.inst = inst ?? null
        this.deps = deps ?? {}
        if (deps.player && !this.player)
            this.player = deps.player
        const npc = npcOf(inst)
        this._npc = npc
        const activity = activityOf(inst, npc)
        this._activity = activity
        const name = npc.name ?? inst?.name ?? 'Habitante'
        const profession = npc.profession ?? 'vecino'
        const species = npc.species ?? 'patatero'
        const profText = PROFESSION_TEXT[profession] ?? profession
        const actText = activity
            ? (ACTIVITY_TEXT[activity] ?? activity)
            : (isNightNow() ? 'de noche, junto a su hogar' : 'en la aldea')
        this.nameText.set_text(String(name))
        this.subText.set_text(`${profText} · ${species} · ${actText}`)
        // Retrato real de la profesión (+ variante si la instancia la trae).
        const variant = Number(npc.variant ?? 0)
        const key = variant > 0
            ? `patatero-${profession}-v${variant}` : `patatero-${profession}`
        const frames = ENTITY_GRAPHICS[key] ?? ENTITY_GRAPHICS[`patatero-${profession}`]
        try {
            this.portrait.src = frames?.[0] ?? UI_GRAPHICS.steve
            this.portrait.used_size = new Cord(
                this.portrait.src.img?.naturalWidth ?? 0,
                this.portrait.src.img?.naturalHeight ?? 0)
        } catch {}
        this._lines = registeredLines(inst, { ...npc, profession, species }, activity) ??
            [fallbackLine({ npc: { ...npc, name, profession }, activity, night: isNightNow() })]
        this._lineIdx = 0
        this._showLine()
        this.statusText.set_text('')
        this._refreshButtons()
        this.visibility = VISIBILITY.VISIBLE
        this.resize()
        this.invalidatePaint()
        return this
    }

    hide() {
        this.visibility = VISIBILITY.GONE
        this.inst = null
        this.invalidatePaint()
        return this
    }

    state() {
        const npc = this._npc ?? {}
        return {
            open: this.isOpen,
            name: npc.name ?? null,
            profession: npc.profession ?? null,
            species: npc.species ?? null,
            activity: this._activity,
            line: this.lineText.text,
            hasTrades: this.tradeButton.visibility === VISIBILITY.VISIBLE,
            quest: this._questState(),
        }
    }

    resize() {
        setRect(this, 0, 0, canvas.width, canvas.height)
        setRect(this.dim, 0, 0, canvas.width, canvas.height)
        let W = Math.min(380, canvas.width - 20)
        let H = 206
        const scale = Math.min(1, Math.max(0.55, (canvas.height - 24) / H))
        W *= scale; H *= scale
        const X = (canvas.width - W) / 2, Y = (canvas.height - H) / 2
        setRect(this.panel, X, Y, W, H)
        const px = 12 * scale
        setRect(this.portrait, X + 12 * scale, Y + 14 * scale, 56 * scale, 72 * scale)
        setRect(this.nameText, X + 80 * scale, Y + 14 * scale, W - 92 * scale, 20 * scale)
        setRect(this.subText, X + 80 * scale, Y + 36 * scale, W - 92 * scale, 16 * scale)
        setRect(this.lineText, X + px, Y + 96 * scale, W - 2 * px, 34 * scale)
        const cs = Math.max(30, 34 * scale)
        setRect(this.closeButton, X + W - cs - 8 * scale, Y + 8 * scale, cs, cs)
        const bw = (W - 4 * px - 2 * 8 * scale) / 3
        const by = Y + H - 44 * scale
        setRect(this.topicButton, X + px, by, bw, 30 * scale)
        setRect(this.tradeButton, X + px + bw + 8 * scale, by, bw, 30 * scale)
        setRect(this.questButton, X + px + 2 * (bw + 8 * scale), by, bw, 30 * scale)
        setRect(this.statusText, X + px, Y + H - 68 * scale, W - 2 * px, 16 * scale)
        return this
    }
}

let singleton = null

/** Resuelve el overlay desde deps o el shell y abre el diálogo (singleton). */
export function openDialogFor(inst, deps = {}) {
    let overlay = deps.overlay ?? null
    let player = deps.player ?? null
    try {
        const shell = globalThis.__game?.shell
        overlay ??= shell?.overlay ?? null
        player ??= shell?.player ?? globalThis.__game?.frame?.player ?? null
    } catch {}
    if (!overlay || typeof overlay.add !== 'function')
        return null
    if (!singleton) {
        singleton = new DialogView({ player })
        overlay.add(singleton)
    }
    singleton.deps = deps ?? {}
    singleton.openFor(inst, deps)
    try { overlay.invalidate?.() } catch {}
    return singleton
}

export function closeDialogFor() {
    singleton?.hide?.()
    return true
}

export function dialogView() { return singleton }

export default DialogView
