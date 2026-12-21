"use strict"
// Genera la sección «Etapa V.6» de evidencias.html a partir de un manifiesto
// JSON y copia las imágenes/GIFs a evidencias/v6/. Sin dependencias.
//
// Uso: node tools/build-evidence-v6.mjs <manifiesto.json> [--splice]
//
// Formato del manifiesto:
//   { "sections": [ { "title": "...", "intro": "...", "items": [
//       { "src": "/ruta/absoluta.png", "name": "v6/mi-captura.png",
//         "title": "...", "caption": "...", "alt": "...",
//         "compare": ["/ruta/antes.png", "/ruta/despues.png"],
//         "gif": true, "wide": true,
//         "link": "game.html?world=debug", "linkText": "Abrir demo" } ] } ] }
//
// `--splice` inserta la sección generada en evidencias.html justo después de
// `<main>` (las etapas más recientes van arriba) entre los marcadores
// <!-- V6:INICIO --> y <!-- V6:FIN -->, reemplazándolos si ya existen.
import { copyFile, mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'evidencias', 'v6')
const manifestPath = process.argv[2]
const SPLICE = process.argv.includes('--splice')
if (!manifestPath) {
    console.error('uso: node tools/build-evidence-v6.mjs <manifiesto.json> [--splice]')
    process.exit(1)
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
await mkdir(OUT_DIR, { recursive: true })

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')

async function copy(src, name) {
    const target = path.join(ROOT, 'evidencias', name)
    await mkdir(path.dirname(target), { recursive: true })
    await copyFile(src, target)
    const info = await stat(target)
    return { name, bytes: info.size }
}

const out = []
let total = 0
let bytes = 0
for (const section of manifest.sections ?? []) {
    out.push(`  <h2>${esc(section.title)}</h2>`)
    if (section.intro)
        out.push(`  <p class="lead">${section.intro}</p>`)
    out.push('  <div class="grid">')
    for (const item of section.items ?? []) {
        const wide = item.wide ? ' class="wide"' : ''
        const link = item.link
            ? `<br><a class="demo-link" href="${esc(item.link)}">${esc(item.linkText ?? 'Abrir demo')}</a>`
            : ''
        if (Array.isArray(item.compare) && item.compare.length === 2) {
            const base = item.name.replace(/\.(png|gif)$/, '')
            const [before, after] = await Promise.all([
                copy(item.compare[0], `${base}-antes.png`),
                copy(item.compare[1], `${base}-despues.png`),
            ])
            bytes += before.bytes + after.bytes
            total += 2
            out.push(`    <figure${wide}>
      <div class="ba">
        <div><img src="evidencias/${before.name}" alt="Antes: ${esc(item.alt)}"><span>Antes</span></div>
        <div><img src="evidencias/${after.name}" alt="Después: ${esc(item.alt)}"><span>Después</span></div>
      </div>
      <figcaption><strong>${esc(item.title)}.</strong> ${item.caption ?? ''}${link}</figcaption>
    </figure>`)
            continue
        }
        const copied = await copy(item.src, item.name)
        bytes += copied.bytes
        total++
        const media = item.gif
            ? `<img class="anim" src="evidencias/${copied.name}" alt="${esc(item.alt)}">`
            : `<img src="evidencias/${copied.name}" alt="${esc(item.alt)}">`
        out.push(`    <figure${wide}>
      ${media}
      <figcaption><strong>${esc(item.title)}.</strong> ${item.caption ?? ''}${link}</figcaption>
    </figure>`)
    }
    out.push('  </div>')
}

const html = out.join('\n')
const target = path.join(ROOT, 'evidencias', 'v6-section.html')
await writeFile(target, html + '\n')
console.log(`sección escrita en ${path.relative(ROOT, target)} (${html.length} bytes, ${total} medios, ${(bytes / 1048576).toFixed(1)} MB)`)

if (SPLICE) {
    const pagePath = path.join(ROOT, 'evidencias.html')
    const page = await readFile(pagePath, 'utf8')
    const block = `<!-- V6:INICIO -->\n${html}\n<!-- V6:FIN -->`
    const hasMarkers = page.includes('<!-- V6:INICIO -->') && page.includes('<!-- V6:FIN -->')
    const next = hasMarkers
        ? page.replace(/<!-- V6:INICIO -->[\s\S]*?<!-- V6:FIN -->/, block)
        : page.replace(/(<main>[\s\S]*?<\/h1>[\s\S]*?<\/p>\n)/, `$1${block}\n`)
    if (next === page) {
        console.error('no se pudo insertar la sección: revisa los marcadores de evidencias.html')
        process.exit(1)
    }
    await writeFile(pagePath, next)
    console.log(`evidencias.html actualizado (${hasMarkers ? 'marcadores reemplazados' : 'insertado tras <main>'})`)
}
