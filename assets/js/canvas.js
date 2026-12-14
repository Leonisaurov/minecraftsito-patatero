"use strict"
import { AreFontsLoaded } from "./graphics/fonts.js"
import { AreImagesLoaded } from "./graphics/image.js"
import { Cord } from "./ui/measures/cord.js";

let resize_hooks = []
export const notify_resize = obj => {
    obj.resize(canvas)
    resize_hooks.push(obj)
}

let click_hooks = []
export const notify_click = obj => {
    click_hooks.push(obj)
}

export let canvas = document.querySelector('canvas')
canvas.inner_size = Cord.empty()
canvas.total_inner_size = Cord.empty()
canvas.addEventListener('click', ev => {
    const x = ev.offsetX;
    const y = ev.offsetY;

    // El último hook registrado es el que está encima: parar en el primero
    // que consuma el clic evita que la consola y el juego reciban el mismo clic.
    for (let i = click_hooks.length - 1; i >= 0; i--) {
        if (click_hooks[i].click(new Cord(x, y)))
            break
    }
})

const resizeCanvas = () => {
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight

    canvas.inner_size.x = canvas.width
    canvas.total_inner_size.x = canvas.width
    canvas.inner_size.y = canvas.height
    canvas.total_inner_size.y = canvas.height

    resize_hooks.forEach(obj => obj.resize(canvas))
}

resizeCanvas()
window.addEventListener('resize', resizeCanvas)

export let ctx = canvas.getContext('2d')

/**
 * Las vistas importan `ctx` como enlace vivo: cambiarlo permite renderizar el
 * overlay en un canvas offscreen y hacer un único blit por frame.
 */
export function setRenderContext(next) { ctx = next }
export const getRenderContext = () => ctx

let init_fn = null
export function setInit(init) {
    init_fn = init
}

// dt real del frame y dt entregado al bucle (limitado a 50 ms). Expuestos como
// enlaces de modulo en vivo para el arnes de verificacion; setUpdate no cambia.
export let rawDt = 0
export let lastDt = 0

let updateStarted = false
export async function setUpdate(update) {
    if (updateStarted)
        return
    updateStarted = true

    // Q-V5-001: el bucle arranca sin esperar a las ~140 texturas ni a la
    // fuente. `draw_image` ya descarta imágenes sin cargar, así que el cielo y
    // la escena se pintan desde el primer frame; las texturas aparecen cuando
    // llegan. El splash se retira en cuanto hay un frame real: antes el body
    // y el propio splash mantienen el tema, nunca una pantalla blanca.
    // La promesa sigue devolviéndose para quien awaits setUpdate().
    const ready = Promise.all([AreImagesLoaded(), AreFontsLoaded()]).catch(() => {})

    if (init_fn)
        init_fn()

    let lastTime = null
    let firstFrameDone = false
    const wrapper = (time) => {
        if (lastTime === null) {
            rawDt = 0
            lastDt = 0
            update(0)
            lastTime = typeof time === 'number' ? time : performance.now()
        } else {
            rawDt = Math.max(0, (time - lastTime) / 1000)
            lastDt = Math.min(rawDt, 0.05)
            update(lastDt)
            lastTime = time
        }
        if (!firstFrameDone) {
            firstFrameDone = true
            document.documentElement.dataset.boot = 'ready'
        }
        requestAnimationFrame(wrapper)
    }
    wrapper()
    await ready
}

export function draw_image(img, x, y, h, w) {
    const source = img?.img ?? img
    // Un bloque de mod sin textura cargada (o una imagen rota) no debe tirar
    // el drawImage y congelar el bucle entero: simplemente no se dibuja.
    if (!source || !source.width || !source.height)
        return
    ctx.drawImage(source, x, y, h, w)
}

export function normalize(x, y, w, h) {
    ctx.translate(x, y)
    ctx.scale(w, h)
}

export const window_size = new Cord(
    window.innerWidth,
    window.innerHeight,
)
