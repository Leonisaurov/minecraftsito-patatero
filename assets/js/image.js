"use strict"
const images_promises = []

export function loadImage(src) {
    const img = new Image()
    
    const promise = new Promise((resolve, reject) => {
        img.onload = () => {
            resolve()
        }

        img.onerror = () => {
            reject(new Error(`Error al cargar la imagen desde ${src}`))
        }
    })
    images_promises.push(promise)

    img.src = src
    return img
}

export function AreImagesLoaded() {
    return Promise.all(images_promises)
}
