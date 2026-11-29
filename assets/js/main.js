"use strict"
import { canvas, ctx, notify_click, notify_resize, setUpdate } from './canvas.js'
import { Cord } from './ui/measures/cord.js'
import { Cord4 } from './ui/measures/cord4.js'
import { ALIGN, ORIENTATION, VISIBILITY } from './ui/View.js'
import { Color } from './ui/Color.js'
import { CONTAINER_REFERENCE } from './ui/measures/AspectRation.js'
import LinearLayout from './ui/LinearLayout.js'
import TextView from './ui/TextView.js'
import Button from './ui/Button.js'
import { ScrollView } from './ui/ScrollView.js'
import { InputView } from './ui/InputView.js'
import { worlds, settings, NAME_MAX } from './shell/worlds.js'
import { publishGlobals } from './shell/globals.js'
import * as modsModule from './shell/mods.js'
import { loadFont } from './graphics/fonts.js'

loadFont('Caskaydia')

const FONT = 'Caskaydia'
const WRAP = CONTAINER_REFERENCE.WRAP_CONTENT
const BTN_BG = '#7a7a7a'
const BTN_FG = '#f5f5f5'

const ui = new LinearLayout({
    size: new Cord(
        CONTAINER_REFERENCE.MATCH_PARENT,
        CONTAINER_REFERENCE.MATCH_PARENT,
    ),
    bgcolor: '#2f2f2f',
    padding: 0,
    align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
    orientation: ORIENTATION.HORIZONTAL,
})
notify_resize(ui)
notify_click(ui)

const navigate = name => {
    if (location.hash == `#${name}`)
        render()
    else
        location.hash = name
}

function panel(title, width) {
    const view = new LinearLayout({
        size: new Cord(width, WRAP),
        bgcolor: '#c6c6c6',
        border: { width: 2, color: '#e8e8e8' },
        padding: new Cord4(18, 16, 18, 16),
        orientation: ORIENTATION.VERTICAL,
        gap: 10,
    })
    // Todos los hijos directos del panel usan el ancho interior, así que el
    // layout los centra de verdad en vez de alinearlos al borde izquierdo.
    const addView = view.addView.bind(view)
    view.addView = child => {
        // Sustituye MATCH_PARENT por un ancho fijo: evalRef sumaría el ancho
        // usado por los botones de la fila y la sacaría del panel.
        if (child?.defined_size) {
            const y = typeof child.defined_size.y === 'number' ? child.defined_size.y
                : (typeof child.size?.y === 'number' ? child.size.y : 40)
            child.defined_size = new Cord(width - 36, y)
        }
        addView(child)
    }
    view.addView(new TextView({
        size: new Cord(width - 36, 52),
        text: title,
        align: [ALIGN.CENTER_HORIZONTAL],
        textProperties: { font_size: 34, color: '#3b3b3b', font: FONT },
    }))
    return view
}

function label(text, width, height, font_size = 20, color = '#333333', align = []) {
    return new TextView({
        size: new Cord(width, height),
        text,
        align,
        textProperties: { font_size, color, font: FONT },
    })
}

function button(text, width, height, onclick, bgcolor = BTN_BG) {
    return new Button({
        size: new Cord(width, height),
        text,
        bgcolor,
        align: [ALIGN.CENTER_HORIZONTAL],
        padding: 4,
        textProperties: { font_size: 22, color: BTN_FG, font: FONT },
        onclick,
    })
}

function buttonRow(buttons) {
    const row = new LinearLayout({
        size: new Cord(CONTAINER_REFERENCE.MATCH_PARENT, 52),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 12,
        align: [ALIGN.CENTER_HORIZONTAL],
    })
    buttons.forEach(view => row.addView(view))
    return row
}

function startWorld(id) {
    worlds.play(id)
    location.href = `/game.html?world=${encodeURIComponent(id)}`
}

let renameTarget = null

function worldRow(world) {
    const row = new LinearLayout({
        size: new Cord(690, 64),
        bgcolor: '#a2a2a2',
        border: { width: 1, color: '#ffffff' },
        padding: new Cord4(6, 4, 6, 4),
        gap: 8,
        orientation: ORIENTATION.HORIZONTAL,
    })
    row.addView(label(world.name, 180, 56, 20, '#222222', [ALIGN.CENTER_VERTICAL]))
    row.addView(label(new Date(world.lastPlayed).toLocaleDateString('es-ES'), 100, 56, 16, '#444444', [ALIGN.CENTER_VERTICAL]))
    row.addView(button('Jugar', 90, 44, () => startWorld(world.id)))
    row.addView(button('Renombrar', 130, 44, () => {
        renameTarget = world.id
        navigate('rename')
    }, '#5b6f8c'))
    row.addView(button('Eliminar', 90, 44, () => {
        worlds.remove(world.id)
        render()
    }, '#8c5b5b'))
    return row
}

function playScreen() {
    const view = panel('Mundos', 760)
    const list = worlds.list().slice().sort((a, b) => b.lastPlayed - a.lastPlayed)
    const scroll = new ScrollView({
        size: new Cord(700, 330),
        bgcolor: '#8b8b8b',
        border: { width: 2, color: '#555555' },
        padding: new Cord4(5, 5, 5, 5),
        gap: 8,
    })
    if (list.length)
        list.forEach(world => scroll.addView(worldRow(world)))
    else
        scroll.addView(label('Todavía no hay mundos. ¡Crea el primero!', 660, 60, 20, '#444444', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(scroll)
    view.addView(buttonRow([
        button('Crear mundo', 220, 48, () => navigate('create')),
        button('Volver', 160, 48, () => navigate('main')),
    ]))
    return view
}

function createScreen() {
    const view = panel('Crear mundo', 560)
    const create = name => {
        if (worlds.create(name))
            navigate('play')
    }
    const input = new InputView({
        size: new Cord(490, 50),
        placeholder: 'Nombre del mundo',
        maxLength: 24,
        textProperties: { font_size: 22, color: '#222222', font: FONT },
        onConfirm: create,
        onCancel: () => navigate('play'),
    })
    view.addView(label('Ponle un nombre a tu mundo', 490, 32, 18, '#444444', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(input)
    view.addView(buttonRow([
        button('Crear', 180, 48, () => create(input.value)),
        button('Cancelar', 180, 48, () => navigate('play')),
    ]))
    // Al entrar en #create el campo ya tiene el foco; escribir sustituye el
    // placeholder y no depende de acertar con el clic en el canvas.
    input.focus()
    input.el.select()
    return view
}

function renameScreen() {
    const view = panel('Renombrar mundo', 560)
    const world = worlds.get(renameTarget)
    if (!world) {
        view.addView(label('Ese mundo ya no existe.', 490, 40, 18, '#8c2f2f', [ALIGN.CENTER_HORIZONTAL]))
        view.addView(buttonRow([
            button('Volver', 180, 48, () => navigate('play')),
        ]))
        return view
    }
    const warning = label('', 490, 34, 16, '#8c2f2f', [ALIGN.CENTER_HORIZONTAL])
    const save = name => {
        if (worlds.rename(renameTarget, name)) {
            navigate('play')
        } else {
            warning.set_text('Escribe un nombre válido (entre 1 y 24 caracteres).')
            view.invalidate()
        }
    }
    const input = new InputView({
        size: new Cord(490, 50),
        value: world.name,
        maxLength: NAME_MAX,
        placeholder: 'Nombre del mundo',
        textProperties: { font_size: 22, color: '#222222', font: FONT },
        onConfirm: save,
        onCancel: () => navigate('play'),
    })
    view.addView(label('Escribe el nuevo nombre', 490, 30, 18, '#444444', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(input)
    view.addView(warning)
    view.addView(buttonRow([
        button('Guardar', 180, 48, () => save(input.value)),
        button('Cancelar', 180, 48, () => navigate('play')),
    ]))
    // Foco inmediato y selección del nombre actual: al escribir se reemplaza.
    input.focus()
    input.el.select()
    return view
}

function optionsScreen() {
    const view = panel('Opciones', 560)
    view.addView(label('Controles táctiles', 490, 36, 20, '#444444', [ALIGN.CENTER_HORIZONTAL]))
    for (const [value, text] of [['auto', 'Auto'], ['on', 'Siempre'], ['off', 'Nunca']]) {
        const current = settings.get().touch
        const view_button = button(text, 340, 48, () => {
            if (settings.set({ touch: value }))
                render()
        })
        view_button.bind('bgcolor', () => Color.from(settings.get().touch == value ? '#4c7a3c' : BTN_BG))
        view.addView(view_button)
    }
    view.addView(button('Volver', 220, 48, () => navigate('main')))
    return view
}

function controlsScreen() {
    const view = panel('Controles', 640)
    for (const text of [
        'WASD / Flechas — Moverse',
        'E — Abrir inventario',
        'Espacio / Enter — Interactuar',
        'Clic — Elegir un bloque',
    ])
        view.addView(label(text, 580, 42, 20, '#333333', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Volver', 220, 48, () => navigate('main')))
    return view
}

function modsScreen() {
    const view = panel('Mods', 720)
    const api = modsModule.mods ?? modsModule.default ?? modsModule
    const installed = typeof api.details == 'function'
        ? api.details()
        : typeof api.list == 'function' ? api.list() : []
    const errors = Array.isArray(api.errors) ? api.errors.slice(-4) : []

    if (!installed.length)
        view.addView(label('No hay mods instalados.', 650, 44, 20, '#444444', [ALIGN.CENTER_HORIZONTAL]))
    for (const mod of installed) {
        const row = new LinearLayout({
            size: new Cord(660, 72),
            bgcolor: '#a2a2a2',
            border: { width: 1, color: '#ffffff' },
            padding: new Cord4(8, 6, 8, 6),
            gap: 8,
            orientation: ORIENTATION.HORIZONTAL,
        })
        row.addView(label(`${mod.name ?? mod.id}  v${mod.version ?? '?'}`, 400, 56, 20, '#222222', [ALIGN.CENTER_VERTICAL]))
        row.addView(button(mod.enabled ? 'Desactivar' : 'Activar', 170, 46, () => {
            const changed = mod.enabled
                ? api.disable?.(mod.id)
                : api.enable?.(mod.id)
            if (changed)
                location.reload()
            else
                render()
        }))
        view.addView(row)
    }
    if (errors.length)
        view.addView(label(`Errores: ${errors.map(error => error.message).join(' | ')}`, 650, 60, 14, '#8c2f2f', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Volver', 220, 48, () => navigate('main')))
    return view
}

function mainScreen() {
    const view = panel('Minecraftsito Patatero', 560)
    view.addView(label('Edición Patatero', 490, 30, 18, '#666666', [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Jugar', 380, 52, () => navigate('play')))
    view.addView(button('Opciones', 380, 52, () => navigate('options')))
    view.addView(button('Controles', 380, 52, () => navigate('controls')))
    view.addView(button('Mods', 380, 52, () => navigate('mods')))
    return view
}

const screens = {
    main: mainScreen,
    play: playScreen,
    create: createScreen,
    rename: renameScreen,
    options: optionsScreen,
    controls: controlsScreen,
    mods: modsScreen,
}

let screen = null

function render() {
    let name = location.hash.replace(/^#/, '') || 'main'
    if (!screens[name]) {
        name = 'main'
        history.replaceState(null, '', '#main')
    }
    if (screen)
        screen.dispose()
    ui.views.length = 0
    ui.used_size = Cord.empty()
    screen = screens[name]()
    ui.addView(screen)
    ui.invalidate()
}

window.addEventListener('hashchange', render)
if (!location.hash)
    history.replaceState(null, '', '#main')
render()

// Superficie de depuración / verificación: no altera el comportamiento del menú.
const MENU_OWNER = Symbol('mcp.menu.globals')
publishGlobals({
    __uiPort: {
        ui,
        screens,
        render,
        navigate,
        get screen() { return screen },
    },
}, MENU_OWNER)

const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ui.drawInto(ctx)
}

const update = delta => {
    ui.update(delta)
    draw()
}

await setUpdate(update)
