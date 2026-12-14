"use strict"
// Frente B — sonda de combate (Etapa V.5): alcance 2.5, cooldown 350 ms,
// daño por herramienta, retroceso y línea de visión (sin golpes a través de
// muros ni fuera de alcance).
import { launch, navigate, evaluate, waitFor, sleep, close, getEvents } from '../../lib/cdp.mjs'
const BASE = (process.argv[2] ?? 'http://127.0.0.1:8802').replace(/\/*$/, '')
const results = []
const check = (n, p, d = '') => { results.push({n, p:!!p}); console.log(`${p?'PASS':'FAIL'} ${n}${d?' — '+d:''}`) }
const page = e => evaluate(e)
await launch({ url:'about:blank', width:960, height:540 })
try {
  await navigate(`${BASE}/game.html?world=debug`)
  await waitFor('Boolean(window.__game?.combat?.strike && window.__game?.shell?.entities)', 25000)
  await sleep(500)
  const dmg = await page(`(() => ({fist:__game.combat.damageFor(),
    sword:__game.combat.damageFor('espada-hierro'), pick:__game.combat.damageFor('pico')}))()`)
  check('daño por herramienta: puño 1 / espada 5 / pico 2',
    dmg.fist===1 && dmg.sword===5 && dmg.pick===2, JSON.stringify(dmg))

  const near = await page(`(() => {
    const p=__world.player, h=__game.shell.entities.host??__game.shell.entities
    const type=h.list()[0]?.typeId ?? 'patatero'
    const px=p.position.x+p.size.x/2, py=p.position.y+p.size.y/2
    for(let x=Math.floor(px);x<=Math.floor(px)+4;x++)
      for(let y=Math.floor(py);y<=Math.floor(py)+3;y++) __game.setSolid(x,y,false)
    const inst=h.spawn?.(type, px+1.7, py, {})
    __world.camera.selected_tile.x=Math.floor(px)+1
    window.__cUid=inst?.uid??null
    const t=__game.combat.target()
    const list=h.list()
    const e=h.get(window.__cUid)
    return {type, uid:window.__cUid, found:!!t, dist:t?.dist??null,
      list:list.map(i=>({uid:i.uid,h:i.health,x:i.x,y:i.y})),
      ent:e?{uid:e.uid,h:e.health,x:e.x,y:e.y,w:e.w,hh:e.h}:null,
      los:__game.combat.losClear({x:px,y:py},{x:e?.x+e?.w/2,y:e?.y+e?.h/2}),
      sel:{x:__world.camera.selected_tile.x,y:__world.camera.selected_tile.y}}
  })()`)
  check('alcance 2.5: entidad a 2.0 teselas es objetivo', near.found, JSON.stringify(near))
  const hit = await page(`(() => {
    const h=__game.shell.entities.host??__game.shell.entities
    const px=__world.player.position.x
    __world.camera.selected_tile.x=Math.floor(px)+1
    const before=h.get(window.__cUid)?.health
    const ok=__game.combat.strike()
    const e=h.get(window.__cUid)
    const second=__game.combat.strike()
    return {ok, before, after:e?.health??null, vx:e?.vx??null, second}
  })()`)
  check('golpe aplica daño y retroceso; cooldown 350 ms bloquea el segundo',
    hit.ok && hit.after<hit.before && hit.vx>0 && hit.second===false, JSON.stringify(hit))

  const far = await page(`(() => {
    const p=__world.player, h=__game.shell.entities.host??__game.shell.entities
    if(window.__cUid!=null) h.despawn?.(window.__cUid)
    for(const e of h.list()) if(e.x>p.position.x+0.5 && e.x<p.position.x+5) h.despawn?.(e.uid)
    const type=h.list()[0]?.typeId??'patatero'
    const px=p.position.x+p.size.x/2, py=p.position.y+p.size.y/2
    const inst=h.spawn?.(type, px+2.9, py, {})
    __world.camera.selected_tile.x=Math.floor(px)+1
    const t=__game.combat.target()
    return {found:!!t, dist:t?.dist??null}
  })()`)
  check('alcance 2.5: entidad a 2.9 teselas NO es objetivo', !far.found, JSON.stringify(far))
  const los = await page(`(() => {
    const p=__world.player
    const a={x:p.position.x+0.4,y:p.position.y+0.5}, b={x:p.position.x+2.4,y:p.position.y+0.5}
    const mx=Math.floor((a.x+b.x)/2), my=Math.floor(a.y)
    __game.setSolid(mx,my,false)
    const clear=__game.combat.losClear(a,b)
    // Muro sólido a mitad del segmento
    __game.setSolid(mx,my,true)
    const blocked=__game.combat.losClear(a,b)
    __game.setSolid(mx,my,false)
    return {clear, blocked, mx, my}
  })()`)
  check('línea de visión: muro bloquea el golpe', los.clear && !los.blocked, JSON.stringify(los))
  const errs = getEvents().exception
  check('sin excepciones de página', errs.length===0, errs.slice(0,2).map(e=>e.text).join(' | '))
  const ok = results.filter(r=>r.p).length
  console.log(`\n${ok}/${results.length} PASS`)
  if(ok!==results.length) process.exitCode=1
} catch(err) { console.error('FALLO:',err.stack??err.message); process.exitCode=1 }
finally { await close() }
