"use strict"
// Integridad de recursos sin navegador: sintaxis de todo el JS del repo,
// texturas referenciadas por dry() existentes y PNG válidos, generadores
// Python compilables. Uso: node tests/assets-check.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
const fail = msg => { failures++; console.log('FAIL', msg) }
const ok = msg => console.log('OK  ', msg)

function walk(dir, exts, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'results') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, exts, out)
    else if (exts.includes(path.extname(e.name))) out.push(p)
  }
  return out
}

// 1) Sintaxis JS (node --check por archivo; los .mjs de tests también)
const jsFiles = walk(ROOT, ['.js', '.mjs']).filter(p => !p.includes(`${path.sep}results${path.sep}`))
for (const f of jsFiles) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }) }
  catch (e) { fail(`sintaxis ${path.relative(ROOT, f)}: ${String(e.stderr ?? e).slice(0, 300)}`) }
}
ok(`sintaxis JS (${jsFiles.length} archivos)`)

// 2) Toda textura dry('<name>') tiene assets/images/<name>.png válido
const assetsSrc = readFileSync(path.join(ROOT, 'assets/js/graphics/game_assets.js'), 'utf8')
const names = [...assetsSrc.matchAll(/dry\('([^']+)'\)/g)].map(m => m[1])
const dupes = names.filter((n, i) => names.indexOf(n) !== i)
if (dupes.length) console.log('nota: dry() duplicados (alias):', [...new Set(dupes)].join(', '))
let textures = 0
for (const name of new Set(names)) {
  const file = path.join(ROOT, 'assets/images', `${name}.png`)
  if (!existsSync(file)) { fail(`textura ausente: assets/images/${name}.png`); continue }
  const buf = readFileSync(file)
  const isPng = buf.length > 24 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71
  if (!isPng) { fail(`no es PNG: ${name}.png`); continue }
  textures++
}
ok(`texturas dry() presentes y PNG (${textures} únicas)`)

// 2b) PNG de assets/images que nadie referencia (huérfanos: aviso, no fallo)
const allCode = walk(path.join(ROOT, 'assets'), ['.js']).map(f => readFileSync(f, 'utf8')).join('\n')
const orphans = readdirSync(path.join(ROOT, 'assets/images')).filter(n => n.endsWith('.png'))
  .map(n => n.slice(0, -4))
  .filter(name => !names.includes(name) && !allCode.includes(name))
if (orphans.length) console.log('nota: PNG sin referencia en assets/js:', orphans.join(', '))

// 3) Generadores Python compilan
const tools = walk(path.join(ROOT, 'tools'), ['.py'])
for (const f of tools) {
  try { execFileSync('python3', ['-m', 'py_compile', f], { stdio: 'pipe' }) }
  catch (e) { fail(`py_compile ${path.relative(ROOT, f)}: ${String(e.stderr ?? e).slice(0, 300)}`) }
}
ok(`generadores Python (${tools.length} archivos)`)

// 4) HTML sin rutas absolutas a recursos propios (compatibilidad subdirectorio/Pages)
for (const html of ['index.html', 'game.html']) {
  const s = readFileSync(path.join(ROOT, html), 'utf8')
  const abs = s.match(/(?:src|href)="\/(assets|mods)\//g)
  if (abs) fail(`${html} usa rutas absolutas propias: ${abs.join(', ')}`)
}
ok('HTML sin rutas absolutas /assets|/mods')

console.log(failures === 0 ? 'ASSETS OK' : `ASSETS ${failures} FALLOS`)
process.exitCode = failures === 0 ? 0 : 1
