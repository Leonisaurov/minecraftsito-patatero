"use strict"
// V.6: comprueba que un perfil abandonado por un SIGKILL se barre en la
// siguiente ejecución. No lanza Chromium: sólo crea el perfil gestionado en
// un hijo, lo mata, y verifica que sweepOrphanProfiles() del helper lo borra.
//   node tests/profile-leak-verify.mjs
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tempProfile, sweepOrphanProfiles } from './lib/cdp.mjs'

const childCode = `
import { tempProfile } from ${JSON.stringify(new URL('./lib/cdp.mjs', import.meta.url).pathname)}
const p = tempProfile('leaktest-profile-')
process.stdout.write(p + '\\n')
setInterval(() => {}, 1000)
`
const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
  stdio: ['ignore', 'pipe', 'pipe'],
})
let raw = ''
child.stdout.on('data', c => { raw += c.toString() })
const exited = new Promise(resolve => child.on('exit', resolve))

const deadline = Date.now() + 15000
while (!raw.includes('\n') && Date.now() < deadline)
  await new Promise(r => setTimeout(r, 50))
const profile = raw.trim()
console.log(`perfil del hijo: ${profile || '(ninguno)'}`)

if (!profile) {
  console.log('FAIL el hijo no publicó su perfil')
  child.kill('SIGKILL')
  process.exit(1)
}
const pid = Number(readFileSync(`${profile}/.pid`, 'utf8').trim())
console.log(`PASS .pid escrito al crear el perfil: pid=${pid} (hijo=${child.pid})`)
console.log(`${existsSync(profile) ? 'PASS' : 'FAIL'} perfil existe mientras el hijo vive`)
child.kill('SIGKILL')
await exited
await new Promise(r => setTimeout(r, 100))
console.log(`${existsSync(profile) ? 'PASS' : 'FAIL'} perfil sigue tras SIGKILL (debe existir hasta el barrido)`)
const removed = sweepOrphanProfiles()
console.log(`PASS barrido ejecutado: ${removed} perfiles eliminados`)
console.log(`${existsSync(profile) ? 'FAIL' : 'PASS'} perfil huérfano eliminado por sweepOrphanProfiles() en la siguiente ejecución`)
if (existsSync(profile)) process.exit(1)
