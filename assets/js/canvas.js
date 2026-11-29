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

    click_hooks.forEach(obj => obj.click(new Cord(x, y)))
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

let init_fn = null
export function setInit(init) {
    init_fn = init
}

export async function setUpdate(update) {
    await AreImagesLoaded()
    await AreFontsLoaded()

    let lastTime = null
    const wrapper = (time) => {
        if (!lastTime)
            update(0)
        else
            update((time - lastTime) / 1000 % 0.1)
        lastTime = time
        requestAnimationFrame(wrapper)
    }

    if (init_fn)
        init_fn()
    wrapper()
}

export function draw_image(img, x, y, h, w) {
    ctx.drawImage(img.img, x, y, h, w)
}

export function normalize(x, y, w, h) {
    ctx.translate(x, y)
    ctx.scale(w, h)
}

export const window_size = new Cord(
    window.innerWidth,
    window.innerHeight,
)
