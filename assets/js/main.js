"use strict"
import { canvas, ctx, notify_click, notify_resize, setUpdate } from './canvas.js'
import { Cord } from './ui/measures/cord.js'
import { Cord4 } from './ui/measures/cord4.js'
import { ALIGN, ORIENTATION } from './ui/View.js'
import { Color } from './ui/Color.js'
import { CONTAINER_REFERENCE } from './ui/measures/AspectRation.js'
import LinearLayout from './ui/LinearLayout.js'
import TextView from './ui/TextView.js'
import { ScrollView } from './ui/ScrollView.js'
import { InputView } from './ui/InputView.js'
import { MENU_THEME, MenuPanel, labelProps, buttonProps } from './ui/MenuTheme.js'
import MenuButton from './ui/MenuButton.js'
import { worlds, settings, NAME_MAX } from './shell/worlds.js'
import { publishGlobals } from './shell/globals.js'
import * as modsModule from './shell/mods.js'
import { loadFont } from './graphics/fonts.js'

loadFont('Caskaydia')

const FONT = 'Caskaydia'
const BTN_BG = MENU_THEME.button
const BTN_FG = MENU_THEME.buttonText

const ui = new LinearLayout({
    size: new Cord(
        CONTAINER_REFERENCE.MATCH_PARENT,
        CONTAINER_REFERENCE.MATCH_PARENT,
    ),
    bgcolor: MENU_THEME.backdrop,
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
    // MenuPanel conserva el ancho forzado de los hijos (sin desbordes) y añade
    // marco biselado, franja de cabecera y separador teal.
    return new MenuPanel(title, width)
}

function label(text, width, height, font_size = 20, color = MENU_THEME.text, align = []) {
    return new TextView({
        size: new Cord(width, height),
        text,
        align,
        textProperties: labelProps(font_size, color),
    })
}

function button(text, width, height, onclick, bgcolor = BTN_BG, focused = false) {
    return new MenuButton({
        size: new Cord(width, height),
        text,
        bgcolor,
        align: [ALIGN.CENTER_HORIZONTAL],
        padding: 4,
        textProperties: buttonProps(22, BTN_FG),
        onclick,
        focused,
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
    // Relativo al documento: sirve igual desde la raíz que desde /<repo>/.
    location.href = `game.html?world=${encodeURIComponent(id)}`
}

let renameTarget = null

/**
 * Botón de confirmación en dos clics: el primero arma (cambia el rótulo),
 * el segundo ejecuta. Sin esto, "Eliminar" borraba un mundo al primer toque
 * mientras el resto de acciones destructivas (consola) piden confirmación.
 */
function confirmButton(text, width, height, onclick) {
    const b = button(text, width, height, null, MENU_THEME.buttonDanger)
    let armed = false
    let timer = null
    b.onclick = () => {
        if (armed) {
            clearTimeout(timer)
            armed = false
            b.set_text(text)
            onclick(b)
            return
        }
        armed = true
        b.set_text('¿Seguro?')
        timer = setTimeout(() => {
            armed = false
            b.set_text(text)
        }, 4000)
    }
    return b
}

function worldRow(world) {
    const row = new LinearLayout({
        size: new Cord(690, 64),
        bgcolor: MENU_THEME.row,
        border: { width: 1, color: MENU_THEME.rowEdge },
        padding: new Cord4(6, 4, 6, 4),
        gap: 8,
        orientation: ORIENTATION.HORIZONTAL,
    })
    row.addView(label(world.name, 180, 56, 20, MENU_THEME.title, [ALIGN.CENTER_VERTICAL]))
    row.addView(label(new Date(world.lastPlayed).toLocaleDateString('es-ES'), 100, 56, 16, MENU_THEME.textSoft, [ALIGN.CENTER_VERTICAL]))
    row.addView(button('Jugar', 90, 44, () => startWorld(world.id)))
    row.addView(button('Renombrar', 130, 44, () => {
        renameTarget = world.id
        navigate('rename')
    }, MENU_THEME.buttonAlt))
    // "Eliminar" mide ~103px a 22px Caskaydia: con 90px y padding 4 se
    // recortaba. 130px deja el rótulo entero sin empujar a sus hermanos.
    // Dos clics para borrar: '¿Seguro?' 4 s, después se desarma solo.
    row.addView(confirmButton('Eliminar', 130, 44, () => {
        worlds.remove(world.id)
        render()
    }))
    return row
}

function playScreen() {
    const view = panel('Mundos', 760)
    const list = worlds.list().slice().sort((a, b) => b.lastPlayed - a.lastPlayed)
    const scroll = new ScrollView({
        size: new Cord(700, 330),
        bgcolor: MENU_THEME.scroll,
        border: { width: 2, color: MENU_THEME.panelEdge },
        padding: new Cord4(5, 5, 5, 5),
        gap: 8,
    })
    if (list.length)
        list.forEach(world => scroll.addView(worldRow(world)))
    else
        scroll.addView(label('Todavía no hay mundos. ¡Crea el primero!', 660, 60, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(scroll)
    view.addView(buttonRow([
        button('Crear mundo', 220, 48, () => navigate('create'), BTN_BG, true),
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
    view.addView(label('Ponle un nombre a tu mundo', 490, 32, 18, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(input)
    view.addView(buttonRow([
        button('Crear', 180, 48, () => create(input.value), BTN_BG, true),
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
        view.addView(label('Ese mundo ya no existe.', 490, 40, 18, MENU_THEME.textDanger, [ALIGN.CENTER_HORIZONTAL]))
        view.addView(buttonRow([
            button('Volver', 180, 48, () => navigate('play'), BTN_BG, true),
        ]))
        return view
    }
    const warning = label('', 490, 34, 16, MENU_THEME.textDanger, [ALIGN.CENTER_HORIZONTAL])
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
    view.addView(label('Escribe el nuevo nombre', 490, 30, 18, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(input)
    view.addView(warning)
    view.addView(buttonRow([
        button('Guardar', 180, 48, () => save(input.value), BTN_BG, true),
        button('Cancelar', 180, 48, () => navigate('play')),
    ]))
    // Foco inmediato y selección del nombre actual: al escribir se reemplaza.
    input.focus()
    input.el.select()
    return view
}

function optionsScreen() {
    const view = panel('Opciones', 560)
    // Grupos en fila (no apilados): con los dos ajustes nuevos el panel
    // desbordaba a 400 px de alto tal como estaba (captura de tour).
    const optionRow = (keyName, choices, width) => {
        const row = new LinearLayout({
            size: new Cord(490, 44),
            orientation: ORIENTATION.HORIZONTAL,
            gap: 10,
            align: [ALIGN.CENTER_HORIZONTAL],
        })
        for (const [value, text] of choices) {
            const view_button = button(text, width, 44, () => {
                if (settings.set({ [keyName]: value }))
                    render()
            })
            view_button.bind('bgcolor', () => Color.from(settings.get()[keyName] == value ? MENU_THEME.buttonOn : BTN_BG))
            row.addView(view_button)
        }
        return row
    }
    view.addView(label('Controles táctiles', 490, 30, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(optionRow('touch', [['auto', 'Auto'], ['on', 'Siempre'], ['off', 'Nunca']], 150))
    // Apuntado táctil: absoluto (la mira va al dedo) o relativo (el dedo
    // arrastra la mira desde donde estaba, sin tapar el objetivo).
    view.addView(label('Apuntado táctil', 490, 30, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(optionRow('touchAimMode', [['absolute', 'Absoluto'], ['relative', 'Relativo']], 170))
    // Zona muerta del joystick (única, de la curva): −/+ en pasos de 0.05
    // dentro de [0.05, 0.4]; el valor guardado lo sanea settings.get().
    const deadzoneText = () => `Zona muerta del stick: ${settings.get().stickDeadzone.toFixed(2)}`
    const dzLabel = label(deadzoneText(), 320, 44, 18, MENU_THEME.text, [ALIGN.CENTER_VERTICAL])
    const dzStep = delta => () => {
        const next = Math.min(0.4, Math.max(0.05,
            Math.round((settings.get().stickDeadzone + delta) * 100) / 100))
        if (settings.set({ stickDeadzone: next }))
            dzLabel.set_text(deadzoneText())
    }
    const dzRow = new LinearLayout({
        size: new Cord(490, 44),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 10,
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
    })
    dzRow.addView(dzLabel)
    dzRow.addView(button('−', 70, 44, dzStep(-0.05)))
    dzRow.addView(button('+', 70, 44, dzStep(0.05)))
    view.addView(dzRow)
    view.addView(button('Volver', 220, 48, () => navigate('main'), BTN_BG, true))
    return view
}

function controlsScreen() {
    const view = panel('Controles', 640)
    for (const text of [
        'A/D o ←/→ — Moverse',
        'E — Abrir inventario',
        'Espacio — Saltar · F — Atacar',
        'H — Comer · G — Cambiar modo',
        'Ctrl+E — Menú creativo',
        'Clic izq. — romper bloque · mover ratón — seleccionar',
        'Clic der. — colocar / interactuar / comer',
    ])
        view.addView(label(text, 580, 42, 20, MENU_THEME.text, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Volver', 220, 48, () => navigate('main'), BTN_BG, true))
    return view
}

function modsScreen() {
    const view = panel('Mods', 720)
    const api = modsModule.mods ?? modsModule.default ?? modsModule
    const installed = typeof api.details == 'function'
        ? api.details()
        : typeof api.list == 'function' ? api.list() : []
    const errors = Array.isArray(api.errors) ? api.errors.slice(-4) : []
    const warnings = Array.isArray(api.warnings) ? api.warnings.slice(-4) : []

    if (!installed.length)
        view.addView(label('No hay mods instalados.', 650, 44, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    for (const mod of installed) {
        const row = new LinearLayout({
            size: new Cord(660, 72),
            bgcolor: MENU_THEME.row,
            border: { width: 1, color: MENU_THEME.rowEdge },
            padding: new Cord4(8, 6, 8, 6),
            gap: 8,
            orientation: ORIENTATION.HORIZONTAL,
        })
        row.addView(label(`${mod.name ?? mod.id}  v${mod.version ?? '?'}`, 400, 56, 20, MENU_THEME.title, [ALIGN.CENTER_VERTICAL]))
        row.addView(button(mod.enabled ? 'Desactivar' : 'Activar', 170, 46, async () => {
            const changed = await (mod.enabled
                ? api.disable?.(mod.id)
                : api.enable?.(mod.id))
            if (changed)
                location.reload()
            else
                render()
        }))
        view.addView(row)
    }
    if (errors.length)
        view.addView(label(`Errores: ${errors.map(error => error.message).join(' | ')}`, 650, 60, 14, MENU_THEME.textDanger, [ALIGN.CENTER_HORIZONTAL]))
    if (warnings.length)
        view.addView(label(`Avisos: ${warnings.map(w => w.message ?? String(w)).join(' | ')}`, 650, 60, 13, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Volver', 220, 48, () => navigate('main'), BTN_BG, true))
    return view
}

function mainScreen() {
    const view = panel('Minecraftsito Patatero', 560)
    view.addView(label('◆ Edición Patatero', 490, 30, 18, MENU_THEME.accentDeep, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(button('Jugar', 380, 52, () => navigate('play'), BTN_BG, true))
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
