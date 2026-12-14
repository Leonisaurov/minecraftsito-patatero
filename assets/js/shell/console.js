"use strict"

import { createCommands } from './commands.js'
import { clear_pressed } from './controls.js'
import InputView from '../ui/InputView.js'
import ScrollView from '../ui/ScrollView.js'
import LinearLayout from '../ui/LinearLayout.js'
import TextView from '../ui/TextView.js'
import Button from '../ui/Button.js'
import { Cord } from '../ui/measures/cord.js'
import { VISIBILITY } from '../ui/View.js'
import { ctx } from '../canvas.js'

const MARK = Symbol.for('mcp.shell.console.installed')

const panelWidth = (_parent, container) => Math.min(760, Math.max(320, container.x - 40))
const panelHeight = (_parent, container) => Math.min(460, Math.max(220, container.y - 140))

/** Consola dibujada con las vistas reales de ui/, sobre camera.overlay. */
function createCanvasAdapter(overlay, state, handlers) {
    const width = () => overlay.viewport?.w || globalThis.innerWidth || 1280
    const height = () => overlay.viewport?.h || globalThis.innerHeight || 720
    const lineProperties = { font_size: 14, font: 'monospace', color: '#e8e8e8' }

    const logLine = text => new TextView({
        size: new Cord((_parent, container) => Math.max(100, container.x - 8), 18),
        text,
        textProperties: lineProperties,
    })

    // Las líneas largas (p. ej. /help) se parten en palabras al ancho del panel;
    // TextView recorta con ctx.clip(), así que una sola línea se perdería.
    const wrapLogLine = (text, maxWidth) => {
        ctx.save()
        ctx.font = `${lineProperties.font_size}px ${lineProperties.font}`
        const lines = []
        let current = ''
        for (const word of String(text).split(/\s+/)) {
            const candidate = current ? `${current} ${word}` : word
            if (current && ctx.measureText(candidate).width > maxWidth) {
                lines.push(current)
                current = word
            } else {
                current = candidate
            }
        }
        if (current)
            lines.push(current)
        ctx.restore()
        return lines.length ? lines : ['']
    }

    const input = new InputView({
        size: new Cord((_parent, container) => Math.max(100, container.x - 16), 30),
        position: new Cord(0, 0),
        value: '/',
        placeholder: '/help',
        maxLength: 256,
        bgcolor: '#ffffff',
        border: { width: 1, color: '#8fcc8f' },
        textProperties: { font_size: 16, font: 'monospace', color: '#111111' },
        onConfirm: value => handlers.onConfirm(value),
        onCancel: () => handlers.onCancel(),
    })

    const logScroll = new ScrollView({
        size: new Cord(
            (_parent, container) => Math.max(100, container.x - 16),
            (_parent, container) => Math.max(40, container.y - 90),
        ),
        position: new Cord(0, 0),
        bgcolor: '#00000088',
        views: [], gap: 2, padding: 4,
    })

    const title = new TextView({
        size: new Cord((_parent, container) => Math.max(100, container.x - 20), 22),
        position: new Cord(0, 0),
        text: 'Consola',
        textProperties: { font_size: 14, font: 'sans-serif', color: '#8fcc8f' },
    })

    const suggestions = new TextView({
        size: new Cord((_parent, container) => Math.max(100, container.x - 16), 18),
        position: new Cord(0, 0),
        text: '',
        textProperties: { font_size: 12, font: 'monospace', color: '#ffd777' },
    })

    const panel = new LinearLayout({
        size: new Cord(panelWidth, panelHeight),
        position: new Cord(
            (parent, container) => Math.max(8, (container.x - panelWidth(parent, container)) / 2),
            50,
        ),
        bgcolor: '#121212ee',
        border: { width: 2, color: '#8fcc8f' },
        views: [], gap: 4, padding: 6,
    })
    panel.addView(title)
    panel.addView(logScroll)
    panel.addView(suggestions)
    panel.addView(input)

    const hudButton = new Button({
        text: '>_',
        size: new Cord(48, 28),
        position: new Cord(
            (_parent, container) => container.x - 58,
            (_parent, container) => container.y - 40,
        ),
        bgcolor: '#111111cc',
        textProperties: { font_size: 16, font: 'monospace', color: '#99ff99' },
        onclick: () => handlers.onToggle(),
    })

    panel.visibility = VISIBILITY.GONE
    panel.blocksWorld = true
    input.visibility = VISIBILITY.GONE
    overlay.add(panel, hudButton)
    overlay.invalidate?.()

    const adapter = {
        mode: 'canvas',
        ui: {
            input, panel, logScroll, suggestions, hudButton,
            get isOpen() { return state.isOpen },
            getValue: () => adapter.getValue(),
            setValue: value => adapter.setValue(value),
            focus: () => adapter.focus(),
            blur: () => adapter.blur(),
        },
        setVisible(open) {
            const visibility = open ? VISIBILITY.VISIBLE : VISIBILITY.GONE
            panel.visibility = visibility
            input.visibility = visibility
            panel.invalidate?.()
            overlay.invalidate?.()
        },
        focus() { input.focus(); },
        blur() { input.blur(); },
        getValue() { return String(input.value ?? ''); },
        setValue(value) { input.setValue(String(value ?? '')); },
        selectAll() {
            try {
                input.el?.setSelectionRange?.(0, input.el.value.length)
            } catch {}
        },
        caretEnd() {
            try {
                input.el?.setSelectionRange?.(input.el.value.length, input.el.value.length)
            } catch {}
        },
        refreshLog(lines) {
            for (const view of logScroll.views)
                view.dispose?.()
            logScroll.views.length = 0
            // Ancho de wrap = ancho real del panel menos padding. Antes se
            // restaban 300 px fijos al viewport: en 390 px de ancho el texto
            // se partía a 100 px y dejaba media consola vacía.
            const vw = overlay.viewport?.w || globalThis.innerWidth || 1280
            const pw = panelWidth(null, { x: vw })
            const maxWidth = Math.max(120, Math.min(720, pw - 44))
            // El título se acorta en pantallas estrechas (antes se cortaba).
            title.text = pw < 520
                ? 'Consola · Enter ejecuta · Esc cierra'
                : 'Consola — Enter ejecuta · Esc cierra · ↑/↓ historial · Tab autocompleta'
            for (const text of lines)
                for (const line of wrapLogLine(text, maxWidth))
                    logScroll.addView(logLine(line))
            logScroll.scroll(1e9)
            logScroll.invalidate?.()
            overlay.invalidate?.()
        },
        invalidate() { overlay.invalidate?.(); },
        dispose() {
            // onKey/onKeyUp viven en installConsole(), no en este scope:
            // quitarlos aquí lanzaba ReferenceError y abortaba el dispose.
            input.dispose()
            logScroll.dispose()
            overlay.views = overlay.views.filter(view => view !== panel && view !== hudButton)
            overlay.invalidate?.()
        },
    }
    return adapter
}

/**
 * Instala la consola sobre el world del juego usando sólo ui/. Nunca lanza
 * hacia el llamador: sin overlay de ui/ no hay consola que instalar.
 */
export async function installConsole(world, ctx = {}) {
    if (!world)
        return null
    if (world[MARK])
        return world[MARK]
    if (globalThis.__commands?.world === world && globalThis.__commands.installed)
        return globalThis.__commands

    const overlay = world.camera?.overlay
    if (!overlay || typeof overlay.add !== 'function')
        throw new TypeError('installConsole necesita un camera.overlay de ui/')

    const state = { isOpen: false }
    const seed = ctx.seed ?? 'sample-world'
    const worldId = ctx.worldId ?? null
    const api = ctx.api ?? null
    const mods = ctx.mods ?? api?.mods ?? null
    let adapter = null
    let commands = null

    const handlers = {
        onToggle: () => state.isOpen ? facade.close() : facade.open(),
        onConfirm: value => {
            const line = String(value ?? '')
            adapter?.setValue('')
            void facade.execute(line)
        },
        onCancel: () => facade.close(),
    }

    commands = createCommands({
        world, seed, worldId, api, mods, ui: state,
        map: ctx.map ?? world.map ?? null,
        player: ctx.player ?? world.player ?? null,
        camera: world.camera ?? ctx.camera ?? null,
        inventory: ctx.player?.inventory ?? ctx.inventory ?? null,
        survival: ctx.survival ?? null,
        // Con la consola cerrada el rebuild no se ve: cada pushLog (p. ej. un
        // aviso de edits) reconstruía hasta 40 TextView para nada. Al abrir,
        // open() ya hace refresh() completo.
        onLog: () => { if (state.isOpen) adapter?.refreshLog(commands.log.slice(-40)) },
        onClear: () => { if (state.isOpen) adapter?.refreshLog([]) },
    })
    adapter = createCanvasAdapter(overlay, state, handlers)
    adapter.ui.input.onChange = () => refreshSuggestions()
    adapter.refreshLog(commands.log.slice(-40))

    let historyIndex = 0

    function refresh() {
        try { adapter.refreshLog(commands.log.slice(-40)) } catch {}
    }

    function open() {
        if (state.isOpen)
            return facade
        clear_pressed()
        state.isOpen = true
        historyIndex = commands.history.length
        adapter.setVisible(true)
        refresh()
        adapter.setValue('/')
        adapter.selectAll()
        adapter.focus()
        return facade
    }

    function close() {
        if (!state.isOpen)
            return facade
        clear_pressed()
        // Cerrar no debe dejar una confirmación olvidada que se ejecute al
        // volver a abrir y teclear /confirm.
        if (commands.pending)
            commands.cancel()
        state.isOpen = false
        adapter.setVisible(false)
        adapter.blur()
        return facade
    }

    async function execute(line, extra = {}) {
        const result = await commands.execute(line, extra)
        historyIndex = commands.history.length
        return result
    }

    function moveHistory(delta) {
        const entries = commands.history
        if (!entries.length)
            return
        historyIndex = Math.max(0, Math.min(entries.length, historyIndex + delta))
        adapter.setValue(historyIndex < entries.length ? entries[historyIndex] : '')
        adapter.caretEnd()
    }

    let tabState = null
    let suggestionInfo = []

    function renderSuggestions(index = -1) {
        if (!suggestionInfo.length) {
            adapter.ui.suggestions.set_text('')
            return
        }
        const shown = suggestionInfo.slice(0, 5).map((item, i) =>
            `${i === index ? '▸' : ' '} ${item.value}${item.label ? ` (${item.label})` : ''}`)
        const rest = suggestionInfo.length - shown.length
        if (rest > 0)
            shown.push(`  … y ${rest} más`)
        adapter.ui.suggestions.set_text(shown.join('  '))
    }

    function refreshSuggestions() {
        suggestionInfo = typeof commands.completeInfo === 'function'
            ? commands.completeInfo(adapter.getValue()) : []
        renderSuggestions()
    }

    function autocomplete(backwards = false) {
        const value = adapter.getValue()
        const info = typeof commands.completeInfo === 'function'
            ? commands.completeInfo(value)
            : commands.complete(value).map(item => ({ value: item, label: '' }))
        if (!info.length) {
            suggestionInfo = []
            renderSuggestions()
            return
        }
        suggestionInfo = info
        if (info.length === 1) {
            adapter.setValue(`${info[0].value} `)
            adapter.caretEnd()
            tabState = null
            renderSuggestions(0)
            return
        }
        // Prefijo común: '/se' -> '/set' sin elegir entre opciones todavía.
        let common = info[0].value
        for (const item of info) {
            while (!item.value.startsWith(common))
                common = common.slice(0, -1)
        }
        const trimmedCommon = common.trimEnd()
        if (trimmedCommon.length > value.trimEnd().length) {
            adapter.setValue(`${trimmedCommon} `)
            adapter.caretEnd()
            tabState = null
            renderSuggestions()
            return
        }
        if (!tabState || tabState.value !== value)
            tabState = { value, index: backwards ? info.length - 1 : 0 }
        else
            tabState.index = (tabState.index + (backwards ? -1 : 1) + info.length) % info.length
        const chosen = info[tabState.index]
        adapter.setValue(`${chosen.value} `)
        adapter.caretEnd()
        // Recalcular: si el argumento ya está completo no deben quedar
        // sugerencias duplicadas como "/give X X".
        refreshSuggestions()
    }

    function onKey(ev) {
        if (!state.isOpen) {
            // No secuestrar '/' en inputs ajenos (p. ej. un mod con su propio
            // campo de texto): InputView ya hace este guard en su listener.
            const t = ev.target
            const inForeignInput = t instanceof HTMLInputElement ||
                t instanceof HTMLTextAreaElement || t?.isContentEditable === true
            if (inForeignInput)
                return
            if (ev.key === '`' || ev.key === '/') {
                ev.preventDefault()
                ev.stopImmediatePropagation()
                open()
            }
            return
        }
        if (ev.key === 'Escape') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            close()
            return
        }
        if (ev.key === 'Enter') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            const line = adapter.getValue()
            adapter.setValue('')
            void execute(line)
            return
        }
        if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            moveHistory(ev.key === 'ArrowUp' ? -1 : 1)
            return
        }
        if (ev.key === 'Tab') {
            ev.preventDefault()
            ev.stopImmediatePropagation()
            autocomplete(ev.shiftKey === true)
            return
        }
        // Sin preventDefault: el input nativo sigue insertando el carácter.
        // stopImmediatePropagation evita que inputs.js registre movimiento,
        // salto, ataque o inventario mientras se está escribiendo.
        ev.stopImmediatePropagation()
    }
    // El keyup también debe consumirse: game.js abre el inventario en el
    // keyup de 'e', que llegaba aunque el keydown se hubiera frenado.
    function onKeyUp(ev) {
        if (state.isOpen)
            ev.stopImmediatePropagation()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('keyup', onKeyUp, true)

    const facade = {
        installed: true,
        mode: adapter.mode,
        world,
        ui: adapter.ui,
        log: commands.log,
        history: commands.history,
        registry: commands.registry,
        open,
        close,
        execute,
        register: commands.registerCommand,
        registerCommand: commands.registerCommand,
        complete: commands.complete,
        confirm: commands.confirm,
        cancel: commands.cancel,
        clear: () => { commands.clear(); refresh() },
        commands,
        seed,
        worldId,
        dispose() {
            try { commands.__mcpModsUnsubscribe?.() } catch {}
            document.removeEventListener('keydown', onKey, true)
            document.removeEventListener('keyup', onKeyUp, true)
            adapter.dispose()
            if (globalThis.__commands === facade)
                delete globalThis.__commands
            if (world[MARK] === facade)
                delete world[MARK]
        },
        get isOpen() { return state.isOpen },
    }

    world[MARK] = facade
    globalThis.__commands = facade
    return facade
}

export default installConsole
