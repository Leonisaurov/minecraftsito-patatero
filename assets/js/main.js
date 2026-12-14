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
import { exportWorld, importWorld } from './shell/world-store.js'
import {
    ZOOM_MODES, ZOOM_LABELS, ZOOM_SETTINGS, detectPlatform,
    CUSTOM_SCALE_MIN, CUSTOM_SCALE_MAX,
} from './game/zoom.js'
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

/**
 * Los menús se diseñan en un espacio fijo de 790×660 y se escalan de forma
 * uniforme para caber en cualquier viewport. Antes el panel de 560/720/760 px
 * se recortaba en 390×844 y 844×390 (Q-V5-006). La transformación se aplica
 * ANTES de dibujar para que `screen_rect` (hover, InputView y X) use ya las
 * coordenadas reales; el clic se desescala con el mismo centro.
 */
const MENU_DESIGN = { w: 790, h: 660 }
let uiScale = 1
const menuCenter = () => ({ x: canvas.width / 2, y: canvas.height / 2 })
const fromScreen = click => {
    const c = menuCenter()
    return new Cord(
        (Number(click?.x) - c.x) / uiScale + c.x,
        (Number(click?.y) - c.y) / uiScale + c.y,
    )
}
ui.click = click => LinearLayout.prototype.click.call(ui, fromScreen(click))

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

function label(text, width, height, font_size = 20, color = MENU_THEME.text, align = [], opts = {}) {
    return new TextView({
        size: new Cord(width, height),
        text,
        align,
        textProperties: labelProps(font_size, color),
        ...opts,
    })
}

/** Fila de ajuste numérico con −/+ y rótulo que se actualiza al instante. */
function numberRow(caption, key, value, step, format, width = 490) {
    const text = () => `${caption}: ${format(value())}`
    const valueLabel = label(text(), 320, 44, 18, MENU_THEME.text, [ALIGN.CENTER_VERTICAL])
    const change = delta => () => {
        const next = Math.min(1, Math.max(0, Math.round((value() + delta) * 100) / 100))
        if (settings.set({ [key]: next }))
            render()
    }
    const row = new LinearLayout({
        size: new Cord(width, 44),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 10,
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
    })
    row.addView(valueLabel)
    row.addView(button('−', 70, 44, change(-step)))
    row.addView(button('+', 70, 44, change(step)))
    return row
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

/* -------------------------------------------------------------------------
 * Exportar / importar mundos (§19). En V.5 los botones no hacían nada:
 * «Exportar» descartaba la cadena JSON que devuelve exportWorld() e
 * «Importar» llamaba a importWorld('') —siempre «JSON inválido»— una vez por
 * mundo. Ahora la exportación descarga un archivo real (con copia al
 * portapapeles como respaldo) y la importación abre un selector de archivo,
 * informa del resultado y nunca sobrescribe: importar dos veces el mismo
 * archivo crea una copia con id propio.
 * ---------------------------------------------------------------------- */
let statusText = ''
let statusTone = 'info'
let statusTimer = null
let statusView = null

function setStatus(text, tone = 'info') {
    statusText = text
    statusTone = tone
    if (statusView)
        statusView.set_text(text)
    clearTimeout(statusTimer)
    statusTimer = setTimeout(() => {
        statusText = ''
        if (statusView)
            statusView.set_text('')
    }, 6000)
}

const statusColor = () => statusTone === 'error' ? MENU_THEME.buttonDanger
    : statusTone === 'ok' ? MENU_THEME.title : MENU_THEME.textSoft

let lastDownload = null

function downloadText(filename, text) {
    try {
        const blob = new Blob([text], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.style.position = 'fixed'
        a.style.left = '-9999px'
        document.body.appendChild(a)
        a.click()
        setTimeout(() => { URL.revokeObjectURL(url); a.remove() }, 1500)
        lastDownload = { name: filename, bytes: text.length, at: Date.now() }
        return true
    } catch {
        return false
    }
}

const fileSafe = name => String(name ?? 'mundo')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'mundo'

/** Exporta un mundo y deja el JSON en el portapapeles como respaldo. */
async function doExportWorld(world) {
    const json = exportWorld(world.id)
    if (!json) {
        setStatus('No se pudo exportar este mundo', 'error')
        return null
    }
    const ok = downloadText(`${fileSafe(world.name)}.mcpworld.json`, json)
    let clipboard = false
    try { clipboard = await navigator.clipboard?.writeText?.(json) === undefined } catch { clipboard = false }
    // El mensaje no puede prometer algo que no ha pasado: si la descarga
    // falla y el portapapeles tampoco está, se dice la verdad (crítico r1).
    setStatus(ok
        ? `Mundo «${world.name}» exportado (${Math.round(json.length / 1024)} KB)`
        : clipboard
            ? 'Descarga bloqueada: el mundo está en el portapapeles'
            : 'No se pudo exportar: el navegador bloqueó la descarga y el portapapeles',
        ok || clipboard ? 'ok' : 'error')
    return json
}

/** Importa el texto de un archivo de mundo; informa y repinta la lista. */
function doImportWorldText(text) {
    const result = importWorld(text)
    if (!result?.ok) {
        setStatus(`Importación rechazada: ${result?.error ?? 'error desconocido'}`, 'error')
        return result
    }
    const name = worlds.list().find(w => w.id === result.id)?.name ?? result.id
    setStatus(`Mundo «${name}» importado como copia (${result.keys} datos)`, 'ok')
    render()
    return result
}

function pickWorldFile() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json,.mcpworld'
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    document.body.appendChild(input)
    input.addEventListener('change', () => {
        const file = input.files?.[0]
        if (!file) { input.remove(); return }
        const reader = new FileReader()
        reader.onload = () => {
            input.remove()
            doImportWorldText(String(reader.result ?? ''))
        }
        reader.onerror = () => {
            input.remove()
            setStatus('No se pudo leer el archivo', 'error')
        }
        reader.readAsText(file)
    })
    input.click()
}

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
    // Dos filas: nombre + metadatos arriba, acciones abajo. Antes todo cabía
    // en 64 px y la fecha bajaba de línea mientras los botones pisaban el
    // borde (Q-V5-011bis).
    const row = new LinearLayout({
        size: new Cord(690, 96),
        bgcolor: MENU_THEME.row,
        border: { width: 1, color: MENU_THEME.rowEdge },
        padding: new Cord4(10, 8, 10, 8),
        gap: 6,
        orientation: ORIENTATION.VERTICAL,
    })
    const meta = new LinearLayout({
        size: new Cord(666, 38),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 10,
    })
    meta.addView(label(world.name, 420, 38, 20, MENU_THEME.title,
        [ALIGN.CENTER_VERTICAL], { wrap: true, maxLines: 1 }))
    const date = new Date(world.lastPlayed).toLocaleDateString('es-ES',
        { day: '2-digit', month: 'short', year: 'numeric' })
    meta.addView(label(`Jugado: ${date}`, 220, 38, 15, MENU_THEME.textSoft,
        [ALIGN.CENTER_VERTICAL], { wrap: true, maxLines: 1 }))
    row.addView(meta)

    const actions = new LinearLayout({
        size: new Cord(666, 44),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 8,
        align: [ALIGN.CENTER_HORIZONTAL],
    })
    actions.addView(button('Jugar', 110, 44, () => startWorld(world.id), BTN_BG, true))
    actions.addView(button('Renombrar', 130, 44, () => {
        renameTarget = world.id
        navigate('rename')
    }, MENU_THEME.buttonAlt))
    // Dos clics para borrar: '¿Seguro?' 4 s, después se desarma solo.
    actions.addView(confirmButton('Eliminar', 120, 44, () => {
        worlds.remove(world.id)
        render()
    }))
    // El Frente A publica estas acciones en `__game.shell`. En el menú se usan
    // los módulos directamente: exportWorld descarga un archivo real y el
    // importador abre el selector de archivo (Q-V6-0xx, §19).
    actions.addView(button('Exportar', 120, 44, () => doExportWorld(world)))
    row.addView(actions)
    return row
}

function playScreen() {
    const view = panel('Mundos', 760)
    const list = worlds.list().slice().sort((a, b) => b.lastPlayed - a.lastPlayed)
    const scroll = new ScrollView({
        size: new Cord(700, 400),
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
    // Estado de exportación/importación: una línea, sin ventanas encima.
    statusView = label(statusText, 700, 26, 16, statusColor(), [ALIGN.CENTER_HORIZONTAL])
    view.addView(statusView)
    view.addView(buttonRow([
        button('Crear mundo', 220, 48, () => navigate('create'), BTN_BG, true),
        button('Importar', 180, 48, pickWorldFile, MENU_THEME.buttonAlt),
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

    // Audio (Q-V5-007): los mismos nombres que consumen game/audio.js y el
    // Frente C. Escala 0..1 en pasos de 0.1; la última pulsación se guarda.
    view.addView(label('Sonido', 490, 28, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(numberRow('Efectos', 'sfxVolume', () => settings.get().sfxVolume,
        0.1, v => `${Math.round(v * 100)} %`))
    view.addView(numberRow('Música', 'musicVolume', () => settings.get().musicVolume,
        0.1, v => `${Math.round(v * 100)} %`))
    view.addView(label('Silenciar efectos', 490, 28, 18, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    view.addView(optionRow('muteSfx', [[false, 'No'], [true, 'Sí']], 150))

    // Zoom (V.6, frente D): cinco presets + escala continua. Se edita la
    // plataforma actual (móvil o escritorio); cada una guarda la suya, así que
    // cambiar el zoom en el móvil no toca el del ordenador.
    const platform = detectPlatform(settings.get())
    const zoomKeys = ZOOM_SETTINGS[platform]
    const zoomMode = () => settings.get()[zoomKeys.mode] ?? 'normal'
    const zoomScale = () => settings.get()[zoomKeys.scale] ?? 1
    view.addView(label(`Zoom (${platform === 'mobile' ? 'móvil' : 'escritorio'})`,
        490, 28, 20, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL]))
    const zoomRow = new LinearLayout({
        size: new Cord(490, 40),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 6,
        align: [ALIGN.CENTER_HORIZONTAL],
    })
    for (const mode of ZOOM_MODES) {
        const b = button(ZOOM_LABELS[mode], 92, 40, () => {
            settings.set({ [zoomKeys.mode]: mode })
            render()
        })
        b.bind('bgcolor', () => Color.from(zoomMode() === mode ? MENU_THEME.buttonOn : BTN_BG))
        zoomRow.addView(b)
    }
    view.addView(zoomRow)
    const scaleRow = new LinearLayout({
        size: new Cord(490, 40),
        orientation: ORIENTATION.HORIZONTAL,
        gap: 10,
        align: [ALIGN.CENTER_HORIZONTAL, ALIGN.CENTER_VERTICAL],
    })
    const scaleLabel = label(`Escala personalizada: ${Math.round(zoomScale() * 100)} %`,
        320, 40, 18, MENU_THEME.text, [ALIGN.CENTER_VERTICAL])
    const scaleStep = delta => () => {
        const next = Math.min(CUSTOM_SCALE_MAX, Math.max(CUSTOM_SCALE_MIN,
            Math.round((zoomScale() + delta) * 100) / 100))
        settings.set({ [zoomKeys.scale]: next, [zoomKeys.mode]: 'custom' })
        render()
    }
    scaleRow.addView(scaleLabel)
    scaleRow.addView(button('−', 60, 40, scaleStep(-0.1)))
    scaleRow.addView(button('+', 60, 40, scaleStep(0.1)))
    view.addView(scaleRow)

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
        'Clic izq. — romper bloque',
        'Mover el ratón — elegir objetivo',
        'Clic der. — colocar / interactuar',
        'Móvil: stick para andar · botones a la derecha',
    ])
        view.addView(label(text, 580, 38, 19, MENU_THEME.text, [ALIGN.CENTER_HORIZONTAL],
            { wrap: true, maxLines: 2 }))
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
        row.addView(label(`${mod.name ?? mod.id}  v${mod.version ?? '?'}`, 400, 56, 18,
            MENU_THEME.title, [ALIGN.CENTER_VERTICAL], { wrap: true, maxLines: 2 }))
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
        view.addView(label(`Errores: ${errors.map(error => error.message).join(' | ')}`,
            650, 72, 14, MENU_THEME.textDanger, [ALIGN.CENTER_HORIZONTAL],
            { wrap: true, maxLines: 3 }))
    if (warnings.length)
        view.addView(label(`Avisos: ${warnings.map(w => w.message ?? String(w)).join(' | ')}`,
            650, 60, 13, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL],
            { wrap: true, maxLines: 3 }))
    view.addView(button('Volver', 220, 48, () => navigate('main'), BTN_BG, true))
    return view
}

function mainScreen() {
    const view = panel('Minecraftsito Patatero', 560)
    view.addView(label('◆ Edición Patatero', 490, 30, 18, MENU_THEME.accentDeep, [ALIGN.CENTER_HORIZONTAL]))
    // Guía discreta de primera sesión: una sola línea, sin tutorial modal.
    view.addView(label('Jugar → elige un mundo · W/A/S/D para moverte · E para el inventario',
        490, 36, 14, MENU_THEME.textSoft, [ALIGN.CENTER_HORIZONTAL],
        { wrap: true, maxLines: 2 }))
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
        // §19: superficie para verificar exportación/importación reales.
        exportWorld: doExportWorld,
        importWorld: doImportWorldText,
        get status() { return statusText },
        get lastDownload() { return lastDownload },
        setStatus,
    },
}, MENU_OWNER)

const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // El fondo cubre TODO el canvas: la raíz se escala y no alcanza los bordes.
    ctx.fillStyle = MENU_THEME.backdrop
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    uiScale = Math.min(1, canvas.width / MENU_DESIGN.w, canvas.height / MENU_DESIGN.h)
    const c = menuCenter()
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.scale(uiScale, uiScale)
    ctx.translate(-c.x, -c.y)
    ui.drawInto(ctx)
    ctx.restore()
}

const update = delta => {
    ui.update(delta)
    draw()
}

await setUpdate(update)
