const fonts_promises = []

// Q-V5-014: Caskaydia se sirve en subconjunto (32 KB en vez de 2,8 MB).
// La familia conserva su nombre: ninguna vista tiene que cambiar.
const SUBSET_FILES = { Caskaydia: 'Caskaydia-subset.ttf' }

export function loadFont(path) {
    const file = SUBSET_FILES[path] ?? `${path}.ttf`
    const font = new FontFace(path, `url(assets/fonts/${file})`)
    document.fonts.add(font)

    fonts_promises.push(font.load().catch(error => {
        console.warn(`[graficos] fuente ${path} no disponible:`, error?.message ?? error)
    }))
}

export function AreFontsLoaded() {
    return Promise.all(fonts_promises)
}
