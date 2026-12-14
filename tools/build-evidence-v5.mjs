"use strict"
// Genera la sección «Etapa V.5» de evidencias.html a partir de un manifiesto
// JSON y copia las imágenes a evidencias/v5/. Sin dependencias.
//
// Uso: node tools/build-evidence-v5.mjs <manifiesto.json>
//
// Formato del manifiesto:
//   { "sections": [ { "title": "...", "intro": "...", "items": [
//       { "src": "/ruta/absoluta.png", "name": "v5/mi-captura.png",
//         "title": "Antes/después del HUD", "caption": "texto",
//         "alt": "descripción", "compare": ["/ruta/antes.png", "/ruta/despues.png"],
//         "link": "game.html?world=debug", "linkText": "Abrir demo" } ] } ] }
//
// `compare` (opcional) copia dos imágenes y las presenta lado a lado con las
// etiquetas «Antes» / «Después».
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'evidencias', 'v5')
const manifestPath = process.argv[2]
if (!manifestPath) {
    console.error('uso: node tools/build-evidence-v5.mjs <manifiesto.json>')
    process.exit(1)
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
await mkdir(OUT_DIR, { recursive: true })

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

async function copy(src, name) {
    const target = path.join(ROOT, 'evidencias', name)
    await mkdir(path.dirname(target), { recursive: true })
    await copyFile(src, target)
    return name
}

const out = []
for (const section of manifest.sections ?? []) {
    out.push(`  <h2>${esc(section.title)}</h2>`)
    if (section.intro)
        out.push(`  <p class="lead">${section.intro}</p>`)
    out.push('  <div class="grid">')
    for (const item of section.items ?? []) {
        if (Array.isArray(item.compare) && item.compare.length === 2) {
            const [before, after] = await Promise.all([
                copy(item.compare[0], item.name.replace(/\.png$/, '-antes.png')),
                copy(item.compare[1], item.name.replace(/\.png$/, '-despues.png')),
            ])
            out.push(`    <figure${item.wide ? ' class="wide"' : ''}>
      <div class="ba">
        <div><img src="evidencias/${before}" alt="Antes: ${esc(item.alt)}"><span>Antes</span></div>
        <div><img src="evidencias/${after}" alt="Después: ${esc(item.alt)}"><span>Después</span></div>
      </div>
      <figcaption><strong>${esc(item.title)}.</strong> ${item.caption ?? ''}${item.link ? `<br><a class="demo-link" href="${esc(item.link)}">${esc(item.linkText ?? 'Abrir demo')}</a>` : ''}</figcaption>
    </figure>`)
        } else {
            const name = await copy(item.src, item.name)
            out.push(`    <figure${item.wide ? ' class="wide"' : ''}>
      <img src="evidencias/${name}" alt="${esc(item.alt)}">
      <figcaption><strong>${esc(item.title)}.</strong> ${item.caption ?? ''}${item.link ? `<br><a class="demo-link" href="${esc(item.link)}">${esc(item.linkText ?? 'Abrir demo')}</a>` : ''}</figcaption>
    </figure>`)
        }
    }
    out.push('  </div>')
}

const html = out.join('\n')
const target = path.join(ROOT, 'evidencias', 'v5-section.html')
await writeFile(target, html + '\n')
console.log(`sección escrita en ${path.relative(ROOT, target)} (${html.length} bytes)`)
