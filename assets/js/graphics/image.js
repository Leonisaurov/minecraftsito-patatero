"use strict"
const images_promises = []
const cache = new Map()

/** Una sola Image por URL: no se descarga dos veces la misma textura. */
export function loadImage(src) {
    if (cache.has(src))
        return cache.get(src)
    const img = new Image()
    // Un asset roto no debe dejar el juego sin bucle: se avisa y se resuelve.
    const promise = new Promise(resolve => {
        img.onload = () => resolve()
        img.onerror = () => {
            console.warn(`[graficos] no se pudo cargar ${src}`)
            resolve()
        }
    })
    images_promises.push(promise)
    img.src = src
    cache.set(src, img)
    return img
}

export function AreImagesLoaded() {
    return Promise.all(images_promises)
}
