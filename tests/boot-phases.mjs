"use strict"
// Frente A (Etapa V.6): arranque por fases, separadas y con perfil FRÍO.
// Mide con N corridas independientes (perfil de Chromium nuevo cada una):
//   1. responseStart / domContentLoaded (documento)
//   2. primera pintura de la pantalla de carga (FCP + marca del splash)
//   3. primer clearRect/drawImage del canvas (primer fotograma de canvas)
//   4. primer fotograma con mundo completo (marca __bootMarks.worldReady)
//   5. primer momento interactivo (marca __bootMarks.interactive: setUpdate
//      activo, isUiBlocking() false y splash retirado)
// Sin dependencias. Escribe tests/results/boot-phases-<tag>.json y una tabla.
//   node tests/boot-phases.mjs http://127.0.0.1:8801/ v6 [N]
import { launch, evaluate, waitFor, send, sleep, close, OUT } from './lib/cdp.mjs'
import { mkdtempSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8801').replace(/\/*$/, '')
const TAG = process.argv[3] ?? 'v6'
const N = Math.max(5, Number(process.argv[4]) || 5)
const URL = `${BASE}/game.html?world=debug`
const KEYS = ['docStart', 'fcp', 'firstCanvas', 'worldReady', 'interactive']

const median = a => {
  const s = a.filter(v => Number.isFinite(v)).sort((x, y) => x - y)
  if (!s.length) return null
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const min = a => { const s = a.filter(Number.isFinite); return s.length ? Math.min(...s) : null }
const max = a => { const s = a.filter(Number.isFinite); return s.length ? Math.max(...s) : null }
const fmt = v => v == null ? '—' : v.toFixed(1).padStart(8)

async function oneRun(i) {
  // Perfil NUEVO por corrida: caché HTTP y disco fríos de verdad.
  const profile = mkdtempSync(path.join(os.homedir(), 'Develop/.tmp/v6/a/boot-profile-'))
  await launch({ url: 'about:blank', width: 1280, height: 720, profile })
  try {
    // Page.navigate directo: `navigate()` espera readyState=complete, que
    // incluye módulos con top-level await y puede exceder su plazo con caché
    // fría. Aquí la espera es por ESTADO de la marca interactiva.
    await send('Page.navigate', { url: URL })
    // Espera de ESTADO: la marca interactiva la pone el bucle real, no un sleep.
    await waitFor('window.__bootMarks?.interactive != null', 45000).catch(() => {})
    await sleep(250)
    const data = await evaluate(`(() => {
      const nav = performance.getEntriesByType('navigation')[0] ?? {}
      const paint = Object.fromEntries(performance.getEntriesByType('paint')
        .map(e => [e.name, e.startTime]))
      const M = window.__bootMarks ?? {}
      const marks = {}
      for (const k of ${JSON.stringify(KEYS)}) marks[k] = Number.isFinite(M[k]) ? M[k] : null
      return {
        responseStart: Number.isFinite(nav.responseStart) ? nav.responseStart : null,
        domContentLoaded: Number.isFinite(nav.domContentLoadedEventEnd)
          ? nav.domContentLoadedEventEnd : (Number.isFinite(nav.domContentLoadedEventStart) ? nav.domContentLoadedEventStart : null),
        fcpPaint: Number.isFinite(paint['first-contentful-paint']) ? paint['first-contentful-paint'] : null,
        marks,
        hasGame: !!window.__game,
        bootAttr: document.documentElement.dataset.boot ?? null,
      }
    })()`)
    return {
      run: i + 1,
      responseStart: data.responseStart,
      domContentLoaded: data.domContentLoaded,
      fcpPaint: data.fcpPaint,
      splashMark: data.marks.fcp,
      firstCanvas: data.marks.firstCanvas,
      worldReady: data.marks.worldReady,
      interactive: data.marks.interactive,
      docStart: data.marks.docStart,
      hasGame: data.hasGame,
      bootAttr: data.bootAttr,
    }
  } finally {
    await close()
  }
}

const runs = []
for (let i = 0; i < N; i++) {
  const r = await oneRun(i)
  runs.push(r)
  console.log(`  corrida ${i + 1}/${N}: canvas=${fmt(r.firstCanvas)} mundo=${fmt(r.worldReady)} interactivo=${fmt(r.interactive)}`)
}

const phases = {
  'responseStart': runs.map(r => r.responseStart),
  'domContentLoaded': runs.map(r => r.domContentLoaded),
  'FCP (pintura splash)': runs.map(r => r.fcpPaint),
  'FCP (marca propia)': runs.map(r => r.splashMark),
  'primer canvas': runs.map(r => r.firstCanvas),
  'mundo completo': runs.map(r => r.worldReady),
  'interactivo': runs.map(r => r.interactive),
}
const summary = Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, {
  p50: median(v), min: min(v), max: max(v), n: v.filter(Number.isFinite).length,
}]))

const table = []
table.push('| Fase | mediana (ms) | min | max | n |')
table.push('|---|---:|---:|---:|---:|')
for (const [k, s] of Object.entries(summary))
  table.push(`| ${k} | ${fmt(s.p50)} | ${fmt(s.min)} | ${fmt(s.max)} | ${s.n}/${N} |`)
const diff = (a, b) => runs.map((_, i) => {
  const x = phases[a][i], y = phases[b][i]
  return Number.isFinite(x) && Number.isFinite(y) ? y - x : null
}).filter(Number.isFinite)
table.push('')
table.push('| Delta | mediana (ms) |')
table.push('|---|---:|')
for (const [a, b] of [['responseStart', 'FCP (pintura splash)'],
                      ['FCP (pintura splash)', 'primer canvas'],
                      ['primer canvas', 'mundo completo'],
                      ['mundo completo', 'interactivo']])
  table.push(`| ${b} − ${a} | ${fmt(median(diff(a, b)))} |`)

await mkdir(OUT, { recursive: true })
const outFile = path.join(OUT, `boot-phases-${TAG}.json`)
await writeFile(outFile, JSON.stringify({
  tag: TAG, base: BASE, url: URL, runs: N, profile: 'cold (nuevo por corrida)',
  at: new Date().toISOString(), runs_detail: runs, summary,
}, null, 2) + '\n')

console.log('')
console.log(`Arranque por fases — ${TAG} — ${N} corridas frías — ${URL}`)
console.log(table.join('\n'))
console.log(`JSON: ${outFile}`)
