"use strict"

import { createCommands } from './commands.js'
import { clear_pressed } from './controls.js'

const MARK = Symbol.for('mcp.shell.console.installed')

// Teclas que inputs.js traduce a movimiento/interacción. Se interceptan en
// fase capture para que escribir en la consola nunca mueva al jugador.
const CONTROL_KEYS = new Set([
    ' ', 'Enter', 'w', 'a', 's', 'd', 'e',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
])

async function tryImport(specifier) {
    try { return await import(specifier) } catch { return null }
}

/** Intenta usar las vistas extendidas de ui/; si falta alguna, cae al DOM simple. */
async function loadExtendedUi() {
    const [inputMod, scrollMod, coreMod, components] = await Promise.all([
        tryImport('../ui/InputView.js'),
        tryImport('../ui/ScrollView.js'),
        tryImport('../view/core.js'),
        tryImport('../view/components.js'),
    ])
    const InputView = inputMod?.InputView ?? inputMod?.default
    const ScrollView = scrollMod?.ScrollView ?? scrollMod?.default
    const ViewRoot = coreMod?.ViewRoot ?? coreMod?.default
    const h = components?.h
    if (typeof InputView !== 'function' || typeof ScrollView !== 'function' ||
        typeof ViewRoot !== 'function' || typeof h !== 'function')
        return null
    return { InputView, ScrollView, ViewRoot, h }
}

/** Adaptador sobre las vistas de ui/ (canvas). */
function createCanvasAdapter(kit, overlay, state, handlers) {
    const { h } = kit
    const width = () => overlay.viewport?.w || globalThis.innerWidth || 1280
    const height = () => overlay.viewport?.h || globalThis.innerHeight || 720
    const panelW = () => Math.min(760, Math.max(320, width() - 40))
    const panelH = () => Math.min(460, Math.max(220, height() - 140))

    const input = h('input', {
        x: 8, y: () => panelH() - 44,
        w: () => panelW() - 16, h: 30,
        maxLength: 256,
        value: '/',
        placeholder: '/help',
        bg: '#ffffff', color: '#111111',
        font: 'monospace', fontSize: 16,
        onConfirm: value => handlers.onConfirm(value),
        onCancel: () => handlers.onCancel(),
    })
    const logScroll = h('scroll', {
        x: 8, y: 38,
        w: () => panelW() - 16, h: () => panelH() - 90,
        bg: '#00000088', pad: 4, gap: 2,
    })
    const panel = h('frame', {
        x: () => Math.max(8, (width() - panelW()) / 2),
        y: () => 50,
        w: panelW, h: panelH,
        bg: '#121212ee', border: 'bevel',
        visible: false,
    },
        h('text', {
            x: 10, y: 8, w: () => panelW() - 20, h: 22,
            text: 'Consola — Enter ejecuta · Esc cierra · ↑/↓ historial · Tab autocompleta',
            font: 'sans-serif', fontSize: 14, color: '#8fcc8f',
        }),
        logScroll,
        input,
    )
    const hudButton = h('button', {
        text: '>_',
        x: () => width() - 58, y: () => height() - 40,
        w: 48, h: 28,
        font: 'monospace', fontSize: 16, color: '#9f9', bg: '#111111cc',
        onClick: () => handlers.onToggle(),
    })
    overlay.add(hudButton, panel)
    overlay.invalidate?.()

    const adapter = {
        mode: 'canvas',
        ui: {
            input, panel, logScroll, hudButton,
            get isOpen() { return state.isOpen },
        },
        setVisible(open) {
            panel.visible = open
            input.visible = open
            panel.invalidate?.()
        },
        focus() { input.focus?.(); },
        blur() { input.blur?.(); },
        getValue() { return String(input.value ?? '') },
        setValue(value) { input.setValue?.(String(value ?? '')); },
        selectAll() {
            try {
                const el = input.el
                el?.setSelectionRange?.(0, el.value.length)
            } catch {}
        },
        caretEnd() {
            try {
                const el = input.el
                el?.setSelectionRange?.(el.value.length, el.value.length)
            } catch {}
        },
        refreshLog(lines) {
            for (const child of logScroll.children ?? [])
                child.dispose?.()
            if (logScroll.children)
                logScroll.children.length = 0
            if (lines.length)
                logScroll.add?.(...lines.map(text => h('text', {
                    text, w: 'fill', h: 18,
                    font: 'monospace', fontSize: 14, color: '#e8e8e8',
                })))
            logScroll.offset = 1e9
            logScroll.invalidate?.()
        },
        invalidate() { overlay.invalidate?.() },
        dispose() {
            input.dispose?.()
            if (Array.isArray(overlay.children))
                overlay.children = overlay.children.filter(view => view !== panel && view !== hudButton)
            overlay.invalidate?.()
        },
    }
    return adapter
}

/** Adaptador DOM: funciona aunque ui/ no tenga InputView/ScrollView todavía. */
function createDomAdapter(state, handlers) {
    const root = document.createElement('div')
    root.id = 'mcp-console'
    root.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none;font-family:monospace;'

    const hudButton = document.createElement('button')
    hudButton.type = 'button'
    hudButton.textContent = '>_'
    hudButton.tabIndex = -1
    hudButton.setAttribute('aria-label', 'Abrir consola')
    hudButton.style.cssText = 'position:absolute;right:12px;bottom:12px;width:48px;height:28px;pointer-events:auto;background:#111a;color:#9f9;border:2px solid #8fcc8f;font-size:16px;cursor:pointer;'
    hudButton.addEventListener('click', handlers.onToggle)

    const panel = document.createElement('div')
    panel.style.cssText = 'display:none;position:absolute;left:50%;top:40px;transform:translateX(-50%);width:min(760px,calc(100vw - 40px));height:min(460px,calc(100vh - 140px));background:#121212ee;border:2px solid #8fcc8f;box-shadow:0 8px 24px #000a;pointer-events:auto;flex-direction:column;'

    const title = document.createElement('div')
    title.textContent = 'Consola — Enter ejecuta · Esc cierra · ↑/↓ historial · Tab autocompleta'
    title.style.cssText = 'padding:8px;color:#8fcc8f;font-size:13px;border-bottom:1px solid #8fcc8f55;'

    const logScroll = document.createElement('div')
    logScroll.setAttribute('aria-label', 'Registro de la consola')
    logScroll.style.cssText = 'flex:1;overflow:auto;padding:8px;color:#e8e8e8;font-size:14px;white-space:pre-wrap;word-break:break-word;'

    const input = document.createElement('input')
    input.type = 'text'
    input.maxLength = 256
    input.value = '/'
    input.placeholder = '/help'
    input.setAttribute('aria-label', 'Comando')
    input.autocomplete = 'off'
    input.style.cssText = 'margin:0;border:0;border-top:1px solid #8fcc8f55;background:#ffffff;color:#111111;font:16px monospace;padding:8px;width:calc(100% - 16px);'

    panel.append(title, logScroll, input)
    root.append(hudButton, panel)
    document.body.appendChild(root)

    return {
        mode: 'dom',
        ui: {
            input, panel, logScroll, hudButton,
            get isOpen() { return state.isOpen },
        },
        setVisible(open) { panel.style.display = open ? 'flex' : 'none'; },
        focus() {
            try { input.focus({ preventScroll: true }) } catch { input.focus() }
        },
        blur() { input.blur(); },
        getValue() { return input.value },
        setValue(value) { input.value = String(value ?? '') },
        selectAll() {
            try { input.setSelectionRange(0, input.value.length) } catch {}
        },
        caretEnd() {
            try { input.setSelectionRange(input.value.length, input.value.length) } catch {}
        },
        refreshLog(lines) {
            logScroll.textContent = lines.join('\n')
            logScroll.scrollTop = logScroll.scrollHeight
        },
        invalidate() {},
        dispose() {
            hudButton.removeEventListener('click', handlers.onToggle)
            root.remove()
        },
    }
}

/**
 * Instala la consola sobre el world del juego. Nunca lanza hacia el llamador:
 * si ui/ extendida no está disponible, degrada a un panel DOM con aviso.
 */
export async function installConsole(world, ctx = {}) {
    if (!world)
        return null
    if (world[MARK])
        return world[MARK]
    if (globalThis.__commands?.world === world && globalThis.__commands.installed)
        return globalThis.__commands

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

    const kit = await loadExtendedUi()
    const overlay = world.camera?.overlay
    if (kit && overlay && typeof overlay.add === 'function') {
        try {
            commands = createCommands({
                world, seed, worldId, api, mods, ui: state,
                map: ctx.map ?? world.map ?? null,
                player: ctx.player ?? world.player ?? null,
                camera: world.camera ?? ctx.camera ?? null,
                inventory: ctx.player?.inventory ?? ctx.inventory ?? null,
                onLog: line => adapter?.refreshLog(commands.log.slice(-40)),
                onClear: () => adapter?.refreshLog([]),
            })
            adapter = createCanvasAdapter(kit, overlay, state, handlers)
        } catch (error) {
            console.warn('[shell] consola canvas no disponible:', error?.message ?? error)
            adapter?.dispose?.()
            adapter = null
            commands = null
        }
    }

    if (!adapter) {
        commands = createCommands({
            world, seed, worldId, api, mods, ui: state,
            map: ctx.map ?? world.map ?? null,
            player: ctx.player ?? world.player ?? null,
            camera: world.camera ?? ctx.camera ?? null,
            inventory: ctx.player?.inventory ?? ctx.inventory ?? null,
            onLog: () => adapter?.refreshLog(commands.log.slice(-40)),
            onClear: () => adapter?.refreshLog([]),
        })
        try {
            adapter = createDomAdapter(state, handlers)
        } catch (error) {
            console.warn('[shell] consola DOM no disponible:', error?.message ?? error)
            return null
        }
        commands.pushLog('Consola simple: ui/ extendida no disponible (InputView/ScrollView).')
    }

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
        state.isOpen = false
        adapter.setVisible(false)
        adapter.blur()
        return facade
    }

    async function execute(line) {
        const result = await commands.execute(line)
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

    function autocomplete() {
        const matches = commands.complete(adapter.getValue())
        if (matches.length === 1) {
            adapter.setValue(`${matches[0]} `)
            adapter.caretEnd()
        } else if (matches.length > 1) {
            commands.pushLog(`Sugerencias: ${matches.join(', ')}`)
        }
    }

    function onKey(ev) {
        if (!state.isOpen) {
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
            autocomplete()
            return
        }
        if (CONTROL_KEYS.has(ev.key)) {
            // Sin preventDefault: el input nativo sigue insertando el carácter.
            // stopImmediatePropagation evita que inputs.js registre movimiento.
            ev.stopImmediatePropagation()
        }
    }
    document.addEventListener('keydown', onKey, true)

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
            document.removeEventListener('keydown', onKey, true)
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
