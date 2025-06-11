"use strict"
import { AreImagesLoaded } from "./image.js"
import { Cord } from "./map.js"

let resize_hooks = []
export const notify_resize = obj => {
    obj.resize()
    resize_hooks.push(obj)
}

let click_hooks = []
export const notify_click = obj => {
    click_hooks.push(obj)
}

export let canvas = document.querySelector('canvas')
canvas.size = new Cord(null, null)
canvas.addEventListener('click', ev => {
    const x = ev.offsetX;
    const y = ev.offsetY;

    click_hooks.forEach(obj => obj.click(new Cord(x, y)))
})

const resizeCanvas = () => {
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight

    canvas.size.x = canvas.width
    canvas.size.y = canvas.height

    resize_hooks.forEach(obj => obj.resize())
}

resizeCanvas()
window.addEventListener('resize', resizeCanvas)

export let ctx = canvas.getContext('2d')

export async function setUpload(upload) {
    await AreImagesLoaded()
    const wrapper = () => {
        upload()
        requestAnimationFrame(wrapper)
    }

    wrapper()
}

export function draw_image(img, x, y, h, w) {
    ctx.drawImage(img.img, x, y, h, w)
}

export const window_size = new Cord(
    window.innerWidth,
    window.innerHeight,
)
