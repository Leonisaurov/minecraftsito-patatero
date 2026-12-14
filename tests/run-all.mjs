"use strict"
// Runner central de la batería integrada: levanta un servidor estático
// sobre la raíz del repo, ejecuta assets-check y todas las suites de
// navegador en secuencia, y resume PASS/FAIL por suite.
// Uso: node tests/run-all.mjs [--keep-server]   (puerto MCP_TEST_PORT, def. 8977)
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sweepOrphanProfiles } from './lib/cdp.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = process.env.MCP_TEST_PORT ?? '8977'
const BASE = `http://127.0.0.1:${PORT}`
const KEEP = process.argv.includes('--keep-server')

const SUITES = [
  ['assets-check', ['tests/assets-check.mjs']],
  ['physics', ['tests/browser/physics-verify.mjs', BASE + '/']],
  ['pointer', ['tests/browser/pointer-verify.mjs', BASE + '/']],
  ['consolidation-a', ['tests/browser/consolidation/verify-a.mjs', BASE]],
  ['consolidation-a2', ['tests/browser/consolidation/verify-a2.mjs', BASE]],
  ['consolidation-b', ['tests/browser/consolidation/verify-b.mjs', BASE]],
  ['consolidation-b2', ['tests/browser/consolidation/verify-b2.mjs', BASE]],
  ['consolidation-b3', ['tests/browser/consolidation/verify-b3.mjs', BASE]],
  ['consolidation-c', ['tests/browser/consolidation/verify-c.mjs', BASE]],
  ['probes', ['tests/browser/consolidation/fuga-probe.mjs', BASE + '/']],
  ['probes', ['tests/browser/consolidation/mesa-probe.mjs', BASE + '/']],
  ['probes', ['tests/browser/consolidation/c1-probe.mjs', BASE + '/']],
  ['probes', ['tests/browser/consolidation/hooks-probe.mjs', BASE + '/']],
  ['entities', ['tests/browser/consolidation/entities-probe.mjs', BASE + '/']],
  ['animals', ['tests/browser/consolidation/animals-probe.mjs', BASE + '/']],
  ['world', ['tests/browser/consolidation/world-probe.mjs', BASE + '/']],
  ['progression', ['tests/browser/consolidation/progression.mjs', BASE]],
  ['agriculture', ['tests/browser/consolidation/agriculture-probe.mjs', BASE + '/']],
  ['circuits', ['tests/browser/consolidation/circuits-probe.mjs', BASE + '/']],
  ['automation', ['tests/browser/consolidation/automation-probe.mjs', BASE + '/']],
  ['mechanisms', ['tests/browser/consolidation/mechanisms-probe.mjs', BASE + '/']],
  ['etapa5-economy', ['tests/browser/consolidation/etapa5-economy-probe.mjs', BASE + '/']],
  ['etapa5-npcs', ['tests/browser/consolidation/etapa5-npcs-probe.mjs', BASE + '/']],
  ['etapa5-world', ['tests/browser/consolidation/etapa5-world-probe.mjs', BASE + '/']],
  // --- Etapa V.5: suites nuevas de los frentes ---------------------------------
  ['font-bitmap', ['tests/font-bitmap-verify.mjs', BASE + '/']],
  ['persistence', ['tests/persistence-v5.mjs', BASE + '/']],
  ['persistence-v6', ['tests/persistence-v6.mjs', BASE]],
  ['touch', ['tests/browser/consolidation/verify-d-touch.mjs', BASE + '/']],
  ['feel', ['tests/browser/consolidation/b-feel-probe.mjs', BASE + '/']],
  ['stairs', ['tests/browser/consolidation/b-stairs-probe.mjs', BASE + '/']],
  ['combat', ['tests/browser/consolidation/b-combat-probe.mjs', BASE + '/']],
  ['survival-feel', ['tests/browser/consolidation/b-survival-probe.mjs', BASE + '/']],
  // --- Etapa V.6 -------------------------------------------------------------
  ['build-v6', ['tests/browser/consolidation/v6-build-probe.mjs', BASE]],
  ['recipebook-v6', ['tests/browser/consolidation/v6-recipebook.mjs', BASE]],
  ['touch-zoom-v6', ['tests/browser/consolidation/v6-touch-zoom.mjs', BASE + '/']],
  ['profile-leak', ['tests/profile-leak-verify.mjs']],
]

function run(cmd, args, logName) {
  return new Promise(resolve => {
    const t0 = Date.now()
    const child = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    const cap = d => { out += d; if (out.length > 400_000) out = out.slice(-400_000) }
    child.stdout.on('data', cap)
    child.stderr.on('data', cap)
    const timer = setTimeout(() => { child.kill('SIGKILL') }, 600_000)
    child.on('close', async code => {
      clearTimeout(timer)
      try {
        const { mkdir, writeFile } = await import('node:fs/promises')
        const dir = path.join(ROOT, 'tests/results/logs')
        await mkdir(dir, { recursive: true })
        await writeFile(path.join(dir, `${logName}.log`), out)
      } catch {}
      resolve({ code: code ?? 1, ms: Date.now() - t0, tail: out.trim().split('\n').slice(-3).join(' | '), lines: out.trim().split('\n') })
    })
  })
}

async function waitServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok) return true } catch {}
    await new Promise(r => setTimeout(r, 200))
  }
  return false
}

const server = spawn('python3', ['-m', 'http.server', PORT, '--bind', '127.0.0.1'],
  { cwd: ROOT, stdio: 'ignore' })
let failures = 0
try {
  if (!await waitServer(BASE + '/index.html'))
    throw new Error(`servidor no respondió en ${BASE}`)
  // Q-V5-010: los perfiles de suites matadas por timeout no reciben close().
  const swept = sweepOrphanProfiles()
  console.log(`servidor de pruebas en ${BASE} (raíz: ${ROOT})`)
  if (swept) console.log(`barrido de perfiles huérfanos: ${swept} eliminados`)
  let logIndex = 0
  for (const [name, args] of SUITES) {
    process.stdout.write(`… ${name}: `)
    const r = await run(process.execPath, args, `${logIndex++}-${name}`)
    const pass = r.code === 0
    if (!pass) {
      failures++
      console.log(`FAIL (${(r.ms / 1000).toFixed(1)}s) — líneas de fallo (log completo en tests/results/logs/):`)
      const interesting = r.lines.map((line, i) => [line, i])
        .filter(([line]) => /FAIL|"pass": false|Error|error/.test(line))
      const shown = new Set()
      for (const [, i] of interesting.slice(0, 12)) {
        for (let j = Math.max(0, i - 2); j <= Math.min(r.lines.length - 1, i + 6); j++) {
          if (shown.has(j)) continue
          shown.add(j)
          console.log(`    ${r.lines[j]}`)
        }
      }
      if (!interesting.length)
        for (const line of r.lines.slice(-15)) console.log(`    ${line}`)
    } else {
      console.log(`PASS (${(r.ms / 1000).toFixed(1)}s) ${r.tail.slice(0, 220)}`)
    }
  }
} finally {
  if (!KEEP) server.kill('SIGTERM')
  else console.log(`servidor dejado vivo (PID ${server.pid}) en ${BASE}`)
}
console.log(failures === 0 ? 'RUN-ALL OK' : `RUN-ALL ${failures} SUITES EN FALLO`)
process.exitCode = failures === 0 ? 0 : 1
