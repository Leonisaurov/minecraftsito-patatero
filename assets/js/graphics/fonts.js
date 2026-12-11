const fonts_promises = []

export function loadFont(path) {
    const font = new FontFace(path, `url(/assets/fonts/${path}.ttf)`)
    document.fonts.add(font)

    fonts_promises.push(font.load().catch(error => {
        console.warn(`[graficos] fuente ${path} no disponible:`, error?.message ?? error)
    }))
}

export function AreFontsLoaded() {
    return Promise.all(fonts_promises)
}
