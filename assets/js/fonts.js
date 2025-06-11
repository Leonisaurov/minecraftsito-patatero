const fonts_promises = []

export async function loadFont(path) {
    const font = new FontFace(path, `url(/assets/fonts/${path}.ttf)`)
    document.fonts.add(font)

    fonts_promises.push(font.load())
}

export function AreFontsLoaded() {
    return Promise.all(fonts_promises)
}
