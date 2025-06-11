export async function loadFont(path) {
    const font = new FontFace(path, `url(/assets/fonts/${path}.ttf)`)
    document.fonts.add(font)
    await font.load()
}
