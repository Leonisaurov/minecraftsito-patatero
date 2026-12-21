"use strict"

/**
 * Habitantes shell (Etapa V-A, contratos §§2-4): cerebro de rutinas sobre
 * el EntityHost (sin runtime paralelo), navegación con seguimiento por
 * waypoints, suspensión regional y el builder de la demo de navegación.
 *
 * Firma para el orquestador (game-shell.js, tras installEntities):
 *
 *   import { installNpcs } from './npcs.js'
 *   const npcs = installNpcs({ map, world, camera, worldId, entities, player })
 *   // publica __game.shell.npcs
 *
 * El cerebro se inyecta con setNpcBrain() de game/npcs.js: el host lo
 * invoca a 4 Hz (escalonado por uid) como comportamiento `habitante` y
 * aquí se enriquece con el ctx del contrato §4 (nav/inv/time/…). La
 * suspensión regional corre 1×/s en el hook frame/after: a >64 teselas
 * del jugador (y fuera de pantalla) se suspende; a <48 se reactiva.
 */
import { addHook, removeHook, getRegistries, registerActivity, setCurrentMod } from '../mods/api.js'
import { keys } from '../inputs.js'
import { BLOCKS } from '../graphics/game_assets.js'
import { Cord } from '../ui/measures/cord.js'
import { FOODS } from '../game/blocks.js'
import { findPath, standable, groundBelow, isLadderAt } from '../game/nav.js'
import {
    PATATERO_TYPE, DEFAULT_PROFESSION, makeNpcData, ensureNpcData,
    registerInhabitants, setNpcBrain, countInStacks, addToStacks, takeFromStacks,
} from '../game/npcs.js'
import { readVersioned } from './storage.js'

const PATH_CACHE_MAX = 256
const SUSPEND_DIST = 64
const ACTIVATE_DIST = 48
const JUMP_VY = 8
const LADDER_VY = 4
const STUCK_SECONDS = 2.5
const MAX_REPLANS = 2
const FOODS_BY_HUNGER = Object.keys(FOODS).sort((a, b) => (FOODS[b].hunger ?? 0) - (FOODS[a].hunger ?? 0))

const clamp01 = v => Math.min(1, Math.max(0, Number(v) || 0))
const centerOf = e => ({ x: e.x + (e.w ?? 1) / 2, y: e.y + (e.h ?? 1) / 2 })

export function installNpcs({ map, world = null, camera = null, worldId = null, entities = null, player = null } = {}) {
    const shellOf = () => { try { return globalThis.__game?.shell ?? null } catch { return null } }
    const existing = shellOf()?.npcs
    if (existing && typeof existing.dispose === 'function')
        return existing
    const entitiesFacade = entities ?? shellOf()?.entities ?? null
    const host = entitiesFacade?.host ?? entitiesFacade ?? null
    const theMap = map ?? world?.map ?? null
    if (!host || !theMap || typeof host.spawn !== 'function')
        return { dispose() {}, spawnInhabitant: () => null, get: () => null, list: () => [], inhabitants: () => [], activateNear: () => 0, suspendFar: () => 0, installDemoNavegacion: () => null }

    // Especie core (antes de que el orquestador cablee: si faltan los
    // tipos —p. ej. instalación sin game-shell—, se registran aquí).
    try {
        if (!getRegistries()?.entities?.[PATATERO_TYPE])
            registerInhabitants()
    } catch {}

    // Rescate de persistidos que installEntities saltó por llegar antes
    // que el registro de la especie (patrón animals-probe).
    try {
        if (typeof worldId === 'string' && worldId && worldId !== 'debug') {
            const saved = readVersioned(`mcp.world.entities.${worldId}`)
            if ((saved.status === 'ok' || saved.status === 'migrated') && Array.isArray(saved.value?.entities)) {
                const have = new Set(host.list().map(e => e.uid))
                const missing = saved.value.entities.filter(r => r?.typeId === PATATERO_TYPE && !have.has(r.uid))
                if (missing.length)
                    host.restore(missing)
                host.restoreInactive?.(saved.value?.inactive ?? {})
            }
        }
    } catch {}

    // ------------------------------------------------------------- navegación
    let terrainVersion = 0
    const pathCache = new Map()
    const cachedPath = (from, to) => {
        const mapKey = `${from.x},${from.y}>${to.x},${to.y}@${terrainVersion}`
        if (pathCache.has(mapKey)) {
            const hit = pathCache.get(mapKey)
            pathCache.delete(mapKey)
            pathCache.set(mapKey, hit)
            return hit
        }
        const path = findPath(theMap, from, to)
        pathCache.set(mapKey, path)
        while (pathCache.size > PATH_CACHE_MAX)
            pathCache.delete(pathCache.keys().next().value)
        return path
    }

    // terrainVersion encadenando map.onSet UNA vez (patrón mechanisms).
    const prevOnSet = typeof theMap.onSet === 'function' ? theMap.onSet : null
    const chainedOnSet = (cord, block, origin) => {
        terrainVersion++
        prevOnSet?.(cord, block, origin)
    }
    try { theMap.onSet = chainedOnSet } catch {}

    const cellOf = inst => {
        const cols = [Math.floor(inst.x + (inst.w ?? 1) / 2), Math.floor(inst.x), Math.floor(inst.x + (inst.w ?? 1) - 1e-4)]
        const row = Math.floor(inst.y + 1e-4)
        for (const cx of cols) {
            if (standable(theMap, cx, row))
                return { x: cx, y: row }
        }
        for (const cx of cols) {
            const g = groundBelow(theMap, cx, row)
            if (g)
                return g
        }
        return { x: cols[0], y: row }
    }

    const resolveTarget = (x, y) => {
        const cx = Math.floor(Number(x)), cy = Math.floor(Number(y))
        if (!Number.isFinite(cx + cy))
            return null
        if (standable(theMap, cx, cy))
            return { x: cx, y: cy }
        return groundBelow(theMap, cx, cy)
    }

    function navStep(inst, state, npc, tx, ty, dt, speedMul = 1) {
        const c = centerOf(inst)
        const target = resolveTarget(tx, ty)
        if (!target)
            return 'blocked'
        const arrived = Math.abs(c.x - (target.x + 0.5)) < 0.55 &&
            Math.abs(inst.y - target.y) < 0.65
        const nav = state.nav ??= { path: null, wi: 0, key: '', replans: 0, lastDist: Infinity, stuckT: 0, status: 'moving' }
        if (arrived) {
            inst.vx = 0
            if (inst.climbing) { inst.climbing = false; inst.vy = 0 }
            nav.status = 'arrived'
            return 'arrived'
        }
        const distNow = Math.hypot(target.x + 0.5 - c.x, target.y - inst.y)
        if (distNow < nav.lastDist - 0.05) {
            nav.lastDist = distNow
            nav.stuckT = 0
        } else {
            nav.stuckT += dt
        }
        const planKey = `${target.x},${target.y}`
        if (!nav.path || nav.key !== planKey || nav.wi >= nav.path.length) {
            const from = cellOf(inst)
            const path = cachedPath(from, target)
            if (!path) {
                inst.vx = 0
                if (inst.climbing) { inst.climbing = false; inst.vy = 0 }
                nav.status = 'blocked'
                return 'blocked'
            }
            nav.path = path
            nav.wi = 0
            nav.key = planKey
            nav.lastDist = distNow
            nav.stuckT = 0
        }
        if (nav.stuckT >= STUCK_SECONDS) {
            if (nav.replans < MAX_REPLANS) {
                nav.replans++
                nav.path = null
                nav.stuckT = 0
                return navStep(inst, state, npc, tx, ty, dt, speedMul)
            }
            inst.vx = 0
            if (inst.climbing) { inst.climbing = false; inst.vy = 0 }
            nav.status = 'failed'
            nav.path = null
            return 'failed'
        }
        // Seguir el waypoint actual: vx hacia su centro; salto si sube 1.
        while (nav.wi < nav.path.length) {
            const wp = nav.path[nav.wi]
            const cur = cellOf(inst)
            if (wp.x === cur.x && wp.y === cur.y) { nav.wi++; continue }
            break
        }
        const wp = nav.path[nav.wi] ?? target
        const wpX = wp.x + 0.5
        const dx = wpX - c.x
        const speed = Math.max(0.4, Math.abs(Number(instSpeed(inst)) || 2.2) * speedMul)
        const isFinal = nav.wi >= nav.path.length - 1
        const slow = isFinal ? Math.min(1, Math.max(0.35, Math.abs(dx) * 1.2)) : 1
        inst.vx = Math.abs(dx) < 0.08 ? 0 : Math.sign(dx) * speed * slow
        const curCell = cellOf(inst)
        const vertical = wp.x === curCell.x && wp.y !== curCell.y
        const ladderColumn = isLadderAt(theMap,curCell.x, curCell.y) ||
            isLadderAt(theMap,curCell.x, curCell.y + 1) ||
            isLadderAt(theMap,wp.x, wp.y)
        // Entrar en la columna de escalera también es trepar: sin intención
        // previa el cuerpo chocaría con el listón (es sólido) antes de subir.
        const enteringLadder = !vertical && wp.x !== curCell.x &&
            (isLadderAt(theMap,wp.x,wp.y) || isLadderAt(theMap,wp.x,wp.y+1)) &&
            wp.y >= curCell.y
        if ((vertical && ladderColumn) || enteringLadder) {
            // Subida/bajada por escalera de mano: velocidad constante en la
            // columna, sin teletransporte. El host suspende la gravedad mientras
            // `climbing` esté activo y el cuerpo siga dentro de la escalera.
            inst.climbing = true
            inst._climbDir = Math.sign(wp.y - curCell.y) || 1
            inst.vy = LADDER_VY * inst._climbDir
        } else {
            if (inst.climbing && !vertical) { inst.climbing = false; inst.vy = 0 }
            if (wp.y > curCell.y && inst.on_ground)
                inst.vy = JUMP_VY
        }
        nav.status = 'moving'
        return 'moving'
    }

    function instSpeed(inst) {
        try { return host.typeOf?.(inst.typeId)?.speed } catch { return 2.2 }
    }

    function resetNav(state, targetKey = null) {
        if (state.nav) {
            state.nav.path = null
            state.nav.wi = 0
            state.nav.key = targetKey ?? ''
            state.nav.replans = 0
            state.nav.lastDist = Infinity
            state.nav.stuckT = 0
            state.nav.status = 'moving'
        }
    }

    // ------------------------------------------------------------------ ctx §4
    const economyStub = {
        offersFor: () => [], executeTrade: () => ({ ok: false, reason: 'economy-not-installed' }),
        invAdapter: null, reserve: () => false, release: () => {}, reservedBy: () => null,
        questFor: () => null, acceptQuest: () => false, turnInQuest: () => ({ ok: false }),
        initStock: () => {}, restock: () => {},
    }
    const settlementsStub = {
        get: () => null, list: () => [], npcsOf: () => [], settlementAt: () => null,
        homesOf: () => [], workplacesOf: () => [],
    }

    function makeCtx(inst, npc, state, bctx, dt) {
        const nav = {
            goto(x, y) {
                state.navTarget = { x: Math.floor(Number(x)), y: Math.floor(Number(y)) }
                const status = navStep(inst, state, npc, x, y, dt, state.speedMul ?? 1)
                state.navStatus = status
                return status
            },
            stop() { inst.vx = 0; resetNav(state) },
            target() {
                return state.nav?.key ? (state.navTarget ?? null) : (state.navTarget ?? null)
            },
        }
        const ctx = {
            entity: inst, data: inst.data, npc, state, map: theMap, dt,
            ia: bctx.ia, def: bctx.def,
            nav,
            inv: {
                count: id => countInStacks(npc.inventory, id),
                add: (id, n) => addToStacks(npc.inventory, id, n),
                take: (id, n) => takeFromStacks(npc.inventory, id, n),
                stacks: () => npc.inventory,
            },
            containers: {
                adapterAt: (x, y) => {
                    try { return shellOf()?.auto?.adapterAt?.(x, y) ?? null } catch { return null }
                },
                transferTo: (adapter, id, n) => {
                    try {
                        if (typeof adapter?.transferTo === 'function') return adapter.transferTo(id, n) === true
                        if (typeof adapter?.insert === 'function') return adapter.insert(id, n) > 0
                        return false
                    } catch { return false }
                },
                withdrawFrom: (adapter, id, n) => {
                    try {
                        if (typeof adapter?.withdrawFrom === 'function') return adapter.withdrawFrom(id, n) === true
                        if (typeof adapter?.take === 'function') return adapter.take(id, n) > 0
                        return false
                    } catch { return false }
                },
            },
            time: {
                isNight: () => bctx.ia.isNight(),
                phase: () => (((bctx.ia.time() % 24000) + 24000) % 24000) / 24000,
            },
            playerPos: () => bctx.ia.playerPos(),
            distToPlayer: () => bctx.ia.distToPlayer(),
            home: () => npc.home ?? null,
            workplace: () => npc.workplace ?? null,
            say: (k, vars) => { state.lastSay = { k, vars: vars ?? null }; return k },
            setActivity: (name, opts) => setActivity(inst, name, opts),
        }
        Object.defineProperty(ctx, 'economy', {
            enumerable: true, get: () => shellOf()?.economy ?? economyStub,
        })
        Object.defineProperty(ctx, 'settlements', {
            enumerable: true, get: () => shellOf()?.settlements ?? settlementsStub,
        })
        return ctx
    }

    function setActivity(inst, name, opts = null) {
        if (name === 'irA' || name === 'irAE')
            name = 'ira'
        const state = inst.behaviorState ??= {}
        if (state.activity !== name || opts != null) {
            state.activity = name
            state.activityOpts = opts
            state.actT = 0
            if (name === 'ira' && opts)
                state.navTarget = { x: opts.x, y: opts.y }
            if (name === 'vagar')
                state.navTarget = null
            resetNav(state)
        }
        return name
    }

    // ---------------------------------------------------------- actividades core
    const activities = {
        esperar(ctx, opts) {
            ctx.entity.vx = 0
            ctx.state.actT += ctx.dt
            const seconds = Math.max(0.25, Number(opts?.seconds) || 2.5)
            return ctx.state.actT >= seconds ? 'done' : undefined
        },
        vagar(ctx, opts) {
            const st = ctx.state
            st.actT += ctx.dt
            if (!st.navTarget || ctx.state.navStatus === 'arrived') {
                const anchor = opts?.anchor ?? ctx.npc.home ?? { x: ctx.entity.x, y: ctx.entity.y }
                const r = 3 + Math.floor(ctx.ia.random() * 4)
                const dx = Math.floor(ctx.ia.random() * (r * 2 + 1)) - r
                ctx.state.navTarget = { x: Math.floor(anchor.x) + dx, y: Math.floor(anchor.y) }
            }
            const status = ctx.nav.goto(ctx.state.navTarget.x, ctx.state.navTarget.y)
            if (status === 'arrived' || status === 'blocked' || status === 'failed' || st.actT > 25) {
                ctx.state.navTarget = null
                return 'done'
            }
            return undefined
        },
        ira(ctx, opts) {
            const target = opts ?? ctx.state.navTarget ?? ctx.state.activityOpts
            if (!target)
                return 'done'
            ctx.state.navTarget = { x: target.x, y: target.y }
            const status = ctx.nav.goto(target.x, target.y)
            return (status === 'arrived' || status === 'blocked' || status === 'failed') ? 'done' : undefined
        },
        dormir(ctx) {
            const home = ctx.npc.home
            if (home) {
                const c = centerOf(ctx.entity)
                const atHome = Math.abs(c.x - (home.x + 0.5)) < 0.7 && Math.abs(ctx.entity.y - home.y) < 0.7
                if (!atHome) {
                    const status = ctx.nav.goto(home.x, home.y)
                    if (status !== 'moving')
                        return 'done'
                    return undefined
                }
            }
            ctx.entity.vx = 0
            ctx.npc.needs.sleep = clamp01(ctx.npc.needs.sleep - ctx.dt * 0.09)
            ctx.npc.needs.safety = clamp01(ctx.npc.needs.safety + ctx.dt * 0.05)
            if (ctx.npc.needs.sleep <= 0.15 || !ctx.time.isNight())
                return 'done'
            return undefined
        },
        comer(ctx) {
            for (const id of FOODS_BY_HUNGER) {
                if (ctx.inv.count(id) > 0) {
                    if (ctx.inv.take(id, 1)) {
                        ctx.npc.needs.hunger = 0
                        return 'done'
                    }
                }
            }
            ctx.npc.needs.hunger = clamp01(ctx.npc.needs.hunger)
            return 'done'
        },
        socializar(ctx) {
            const st = ctx.state
            st.actT += ctx.dt
            let target = null
            let best = 25
            for (const other of host.list()) {
                if (other === ctx.entity || !other.data?.npc)
                    continue
                const d = Math.hypot(other.x - ctx.entity.x, other.y - ctx.entity.y)
                if (d < best) { best = d; target = { x: other.x, y: other.y }; ctx.npc.knownUids ??= [] }
            }
            if (!target) {
                const pp = ctx.playerPos()
                if (pp)
                    target = pp
            }
            if (!target)
                return 'done'
            if (target.uid !== st.socialUid) {
                st.socialUid = target.uid ?? null
                ctx.state.navTarget = null
            }
            if (Math.hypot(target.x - ctx.entity.x, target.y - ctx.entity.y) < 2.2) {
                ctx.entity.vx = 0
                return st.actT > 3 ? 'done' : undefined
            }
            const status = ctx.nav.goto(target.x, target.y)
            return (status === 'blocked' || status === 'failed' || st.actT > 25) ? 'done' : undefined
        },
    }
    // Los ids de registro son [a-z0-9-]+: la actividad core es `ira`
    // (el contrato la nombra irA; setActivity/activityRun aceptan ese alias).

    try {
        setCurrentMod('core')
        for (const [id, run] of Object.entries(activities))
            registerActivity(id, run)
        setCurrentMod('core')
    } catch {}

    // ------------------------------------------------------------------ cerebro
    const playerNow = () => {
        try { return player ?? world?.player ?? host.playerOf?.() ?? shellOf()?.player ?? null } catch { return player }
    }

    function hostileNear(inst) {
        const c = centerOf(inst)
        for (const other of host.list()) {
            if (other === inst)
                continue
            let def = null
            try { def = host.typeOf?.(other.typeId) } catch {}
            if (!def?.hostile)
                continue
            const oc = centerOf(other)
            if (Math.hypot(oc.x - c.x, oc.y - c.y) < 6)
                return other
        }
        return null
    }

    function activityRun(ctx, name) {
        // Core (mías): run(ctx, opts-de-actividad). De B/mod: run(ctx, dt)
        // según la firma de registerActivity; nunca opts donde va dt.
        // Crítico A (CONFIRMADO): una actividad que lanza se marca fallida
        // y se degrada a 'esperar' UNA vez — antes el cerebro la
        // re-elegía y la relanzaba a 4 Hz para siempre.
        try {
            if (typeof activities[name] === 'function') {
                const result = activities[name](ctx, ctx.state.activityOpts)
                return result === 'done' ? 'done' : undefined
            }
            const entry = getRegistries()?.activities?.[name]
            const regRun = typeof entry?.run === 'function' ? entry.run : typeof entry?.fn === 'function' ? entry.fn : null
            if (typeof regRun !== 'function')
                return 'done'
            const result = regRun(ctx, ctx.dt)
            return result === 'done' ? 'done' : undefined
        } catch (error) {
            const st = ctx.state
            st.failedActivities ??= {}
            if (!st.failedActivities[name]) {
                st.failedActivities[name] = true
                console.warn(`[npcs] actividad ${name} falló y queda degradada:`, error?.message ?? error)
            }
            try { setActivity(ctx.entity, 'esperar') } catch {}
            ctx.entity.vx = 0
            return 'done'
        }
    }

    function brain(bctx, dt) {
        const inst = bctx.entity
        const npc = ensureNpcData(inst)
        const state = inst.behaviorState ??= {}
        const ctx = makeCtx(inst, npc, state, bctx, dt)
        const iaDt = Math.max(0.001, Number(dt) || 0.25)

        // Necesidades: solo decaen en activas (el cerebro no corre suspendidas).
        npc.needs.hunger = clamp01(npc.needs.hunger + iaDt / 300)
        if (state.activity !== 'dormir')
            npc.needs.sleep = clamp01(npc.needs.sleep + iaDt / 1200)
        state.lastHealth ??= inst.health
        const hurt = inst.health < state.lastHealth - 0.01
        state.lastHealth = inst.health
        if (hurt)
            state.hurtT = (state.hurtT ?? 0) + 6
        else if (state.hurtT > 0)
            state.hurtT = Math.max(0, state.hurtT - iaDt)

        const danger = (state.hurtT > 0) || hostileNear(inst)
        if (danger) {
            const home = npc.home
            npc.needs.safety = clamp01(npc.needs.safety - iaDt * 0.05)
            if (home && (state.activity !== 'ira' || !state.fleeHome)) {
                state.fleeHome = true
                state.speedMul = 1.5
                setActivity(inst, 'ira', { x: home.x, y: home.y })
            } else if (!home) {
                inst.vx = 0
            }
        } else {
            state.fleeHome = false
            state.speedMul = 1
            npc.needs.safety = clamp01(npc.needs.safety + iaDt * 0.02)
        }

        const isNight = ctx.time.isNight()
        let decided = null
        if (!danger) {
            if ((isNight || npc.needs.sleep > 0.85) && npc.home) {
                if (state.activity !== 'dormir')
                    setActivity(inst, 'dormir')
                decided = 'dormir'
            } else if (npc.needs.hunger > 0.75 && FOODS_BY_HUNGER.some(id => ctx.inv.count(id) > 0)) {
                if (state.activity !== 'comer')
                    setActivity(inst, 'comer')
                decided = 'comer'
            } else if (state.direct) {
                if (state.activity !== 'ira' || state.activityOpts?.x !== state.direct.x)
                    setActivity(inst, 'ira', state.direct)
                decided = 'ira'
            }
        }

        if (!decided) {
            const prof = getRegistries()?.professions?.[npc.profession]
            if (prof && typeof prof.activityFn === 'function' && state.failedProfession !== npc.profession) {
                state.professionRun = stageProfession(ctx, prof, iaDt)
                decided = 'profession'
            } else if (prof && Array.isArray(prof.activities) && prof.activities.length) {
                const next = prof.activities.find(id =>
                    getRegistries()?.activities?.[id] && !state.failedActivities?.[id]) ?? null
                if (next) {
                    if (state.activity !== next)
                        setActivity(inst, next)
                    decided = next
                }
            }
            if (!decided) {
                // Vecino por defecto (sin B): puesto/hogar o vagar+socializar.
                state.profT = (state.profT ?? 0) + iaDt
                if (npc.workplace && state.profPhase !== 'work') {
                    if (state.activity !== 'ira' || state.activityOpts?.x !== npc.workplace.x)
                        setActivity(inst, 'ira', { x: npc.workplace.x, y: npc.workplace.y })
                    decided = 'ira'
                } else if (npc.workplace && state.profPhase === 'work' && state.profT > 6) {
                    state.profPhase = 'home'
                    state.profT = 0
                    if (npc.home)
                        setActivity(inst, 'ira', { x: npc.home.x, y: npc.home.y })
                    decided = 'ira'
                } else if (state.activity === 'esperar' || state.activity === 'vagar' || state.activity === 'socializar') {
                    decided = state.activity
                } else if ((state.activityRun === 'done' || !state.activity) && state.profT > 2) {
                    state.profT = 0
                    const pick = ia.random() < 0.65 ? 'vagar' : 'socializar'
                    setActivity(inst, pick, pick === 'vagar' ? { anchor: npc.home ?? centerOf(inst) } : null)
                    decided = pick
                } else {
                    decided = state.activity ?? 'vagar'
                    if (!state.activity)
                        setActivity(inst, 'vagar', { anchor: npc.home ?? centerOf(inst) })
                }
            }
        }

        // Correr la actividad elegida (core del registro o la propia).
        let result
        if (decided === 'profession') {
            result = state.professionRun
        } else {
            result = activityRun(ctx, state.activity ?? decided)
        }
        state.activityRun = result
        if (result === 'done') {
            const finishedAtHome = state.fleeHome && npc.home &&
                Math.abs(centerOf(inst).x - (npc.home.x + 0.5)) < 1
            if (state.activity === 'ira' && state.direct &&
                state.activityOpts?.x === state.direct.x && state.activityOpts?.y === state.direct.y)
                state.direct = null
            state.activity = null
            state.activityOpts = null
            resetNav(state)
            if (finishedAtHome) {
                state.fleeHome = false
                setActivity(inst, 'esperar', { seconds: 2 })
            } else if (npc.workplace && decided === 'ira' && npc.workplace.x === state.navTarget?.x) {
                state.profPhase = 'work'
                state.profT = 0
                setActivity(inst, 'esperar', { seconds: 6 })
            }
        }
        // Profesión con fase de trabajo: al esperar en el puesto, volver a casa.
        if (state.activity === 'esperar' && npc.workplace && state.profPhase === 'work') {
            state.profT = (state.profT ?? 0) + iaDt
            if (decided === 'ira')
                state.profT = 0
        }
    }

    function stageProfession(ctx, prof, iaDt) {
        try {
            const result = prof.activityFn(ctx)
            if (typeof result === 'string')
                setActivity(ctx.entity, result)
            return result === 'done' ? 'done' : undefined
        } catch (error) {
            if (!ctx.state._profWarned) {
                ctx.state._profWarned = true
                console.warn(`[npcs] profesión ${prof.id}:`, error?.message ?? error)
            }
            // Crítico A: degradar UNA vez (el cerebro no reintenta esta
            // profesión para este habitante; cae al vecino por defecto).
            ctx.state.failedProfession = prof.id
            ctx.entity.vx = 0
            return 'done'
        }
    }

    const prevBrain = setNpcBrain(brain)

    // ---------------------------------------------------------- frame: región + interact
    let regionAcc = 0
    let rightWasDown = false
    const isVisibleOnScreen = inst => {
        const cam = camera ?? world?.camera ?? null
        const pos = cam?.position
        if (!pos)
            return false
        const halfX = Math.max(8, (cam.tiles?.x ?? cam.tiles?.width ?? 24) / 2)
        const halfY = Math.max(8, (cam.tiles?.y ?? cam.tiles?.height ?? 16) / 2)
        const c = centerOf(inst)
        return Math.abs(c.x - pos.x) <= halfX + 2 && Math.abs(c.y - pos.y) <= halfY + 2
    }

    const facade = {
        spawnInhabitant(opts = {}) {
            const species = typeof opts.species === 'string' && opts.species ? opts.species : PATATERO_TYPE
            let typeId = species
            try {
                const regType = getRegistries()?.inhabitantTypes?.[species]
                if (regType?.entityType)
                    typeId = regType.entityType
            } catch {}
            const spawner = entitiesFacade?.spawn ?? ((t, x, y, o) => host.spawn(t, x, y, o))
            const explicitUid = Number.isInteger(Number(opts.uid)) ? Number(opts.uid) : undefined
            // Crítico A r2 (A3b): sin data del caller NO se pasa `data:{}` —
            // así un uid que reutiliza una inactiva hereda su data (raíz y
            // npc) en el host en vez de perderla.
            const inst = spawner(typeId, Number(opts.x) || 0, Number(opts.y) || 0, {
                uid: explicitUid,
                health: opts.health,
                ...(opts.data ? { data: opts.data } : {}),
            })
            if (!inst)
                return null
            const inheritedNpc = inst.data?.npc && typeof inst.data.npc === 'object'
                ? inst.data.npc : null
            const fresh = makeNpcData({
                ...opts, species, uid: inst.uid,
                seed: opts.seed ?? `${species}:${inst.uid}:${opts.x},${opts.y}`,
            })
            if (inheritedNpc && explicitUid != null && opts.data == null) {
                // Restauración por uid: se conserva el npc heredado
                // (inventario/relaciones) salvo campos que el caller sí fijó.
                const picked = {}
                for (const k of ['home', 'workplace', 'settlementId', 'profession', 'name', 'variant']) {
                    if (opts[k] !== undefined)
                        picked[k] = opts[k]
                }
                inst.data.npc = { ...inheritedNpc, ...picked }
            } else {
                inst.data.npc = fresh
            }
            return inst
        },
        get(uid) {
            return host.get(uid)
        },
        list() {
            return host.list().filter(e => e.data?.npc || e.typeId === PATATERO_TYPE)
        },
        inhabitants() {
            return host.list().filter(e => e.data?.npc || e.typeId === PATATERO_TYPE)
        },
        inactive() {
            const lists = host.inactiveLists?.() ?? { suspended: [], orphans: [] }
            const isNpc = r => r?.data?.npc || r?.typeId === PATATERO_TYPE
            return { suspended: lists.suspended.filter(isNpc), orphans: lists.orphans.filter(isNpc) }
        },
        activateNear(x, y, r = ACTIVATE_DIST) {
            let n = 0
            const lists = host.inactiveLists?.() ?? { suspended: [], orphans: [] }
            for (const rec of [...lists.suspended, ...lists.orphans]) {
                if (!(rec.data?.npc || rec.typeId === PATATERO_TYPE))
                    continue
                if (Math.hypot(rec.x - x, rec.y - y) <= r && host.activate?.(rec.uid))
                    n++
            }
            if (n) {
                try { entitiesFacade?.save?.() } catch {}
            }
            return n
        },
        suspendFar(px, py) {
            let n = 0
            const c = { x: Number(px), y: Number(py) }
            for (const inst of [...host.list()]) {
                if (!(inst.data?.npc || inst.typeId === PATATERO_TYPE))
                    continue
                const ic = centerOf(inst)
                if (Math.hypot(ic.x - c.x, ic.y - c.y) > SUSPEND_DIST && !isVisibleOnScreen(inst)) {
                    const rec = host.suspend?.(inst.uid)
                    if (rec)
                        n++
                }
            }
            if (n) {
                try { entitiesFacade?.save?.() } catch {}
            }
            return n
        },
        goto(uid, x, y) {
            const inst = host.get(uid)
            if (!inst)
                return false
            ensureNpcData(inst)
            inst.behaviorState.direct = { x: Math.floor(Number(x)), y: Math.floor(Number(y)) }
            setActivity(inst, 'ira', inst.behaviorState.direct)
            return true
        },
        setActivity(uid, name, opts = null) {
            const inst = host.get(uid)
            if (!inst)
                return false
            setActivity(inst, name, opts)
            return true
        },
        activityOf(uid) {
            const inst = host.get(uid)
            return inst ? (inst.behaviorState?.activity ?? null) : null
        },
        onDialogRequest: null,
        onInteract: null,
        // Pausa de IA para arneses que prueban el terreno primitivo sin
        // interferencia de habitantes (no afecta a partidas normales).
        setPaused(on) { npcsPaused = on !== false; return npcsPaused },
        get paused() { return npcsPaused },
        installDemoNavegacion(ctx = {}) {
            return installDemoNavegacion({ map: theMap, world, camera, entities: entitiesFacade, npcs: facade, player: playerNow(), ...ctx })
        },
        dispose() {
            removeHook('frame', onFrame)
            try {
                if (theMap.onSet === chainedOnSet)
                    theMap.onSet = prevOnSet
            } catch {}
            setNpcBrain(prevBrain)
            if (shellOf()?.npcs === facade)
                delete shellOf().npcs
        },
    }

    function regionTick() {
        const p = playerNow()
        const pp = p?.position ? centerOf({ x: p.position.x, y: p.position.y, w: p.size?.x ?? 0.8, h: p.size?.y ?? 1.7 }) : null
        if (!pp)
            return
        facade.suspendFar(pp.x, pp.y)
        facade.activateNear(pp.x, pp.y, ACTIVATE_DIST)
        try { host.rehydrateOrphans?.() } catch {}
    }

    // Arnés: `?nonpcs=1` congela la IA DESDE el primer frame.
    let npcsPaused = new URLSearchParams(globalThis.location?.search ?? '')
        .has('nonpcs')
    function onFrame(frameCtx) {
        if (frameCtx?.phase !== 'after')
            return
        if (npcsPaused)
            return
        regionAcc += Math.max(0, Number(frameCtx.dt) || 0)
        if (regionAcc >= 1) {
            regionAcc = 0
            regionTick()
        }
        // Interact por diálogo (patrón horno): flanco de clic derecho, sin
        // UI bloqueante, jugador a <3.5 y cursor SOBRE el sprite del NPC
        // (bbox exacto, sin margen: con +1, colocar un bloque junto a un
        // aldeano abría el diálogo y robaba el clic — crítico integración).
        const down = !!keys.mouseRight
        try {
            const cam = frameCtx.camera ?? camera
            const selected = cam?.selected_tile
            const p = frameCtx.player ?? playerNow()
            if (down && !rightWasDown && !globalThis.__game?.placedThisPress?.() && selected && p &&
                !globalThis.__commands?.isOpen &&
                !globalThis.__game?.isUiBlocking?.()) {
                const pc = centerOf({ x: p.position.x, y: p.position.y, w: p.size?.x ?? 0.8, h: p.size?.y ?? 1.7 })
                for (const inst of host.list()) {
                    if (!(inst.data?.npc || inst.typeId === PATATERO_TYPE))
                        continue
                    const ic = centerOf(inst)
                    if (Math.hypot(ic.x - pc.x, ic.y - pc.y) >= 3.5)
                        continue
                    const x0 = Math.floor(inst.x), x1 = Math.floor(inst.x + inst.w - 1e-4)
                    const y0 = Math.floor(inst.y), y1 = Math.floor(inst.y + inst.h - 1e-4)
                    if (selected.x >= x0 && selected.x <= x1 && selected.y >= y0 && selected.y <= y1) {
                        const interact = entitiesFacade?.interact ?? ((uid, extra) => host.interact(uid, extra))
                        interact(inst.uid, { via: 'dialogue' })
                        break
                    }
                }
            }
        } catch {}
        rightWasDown = down
    }
    addHook('frame', onFrame)

    if (shellOf() && typeof shellOf() === 'object')
        shellOf().npcs = facade
    return facade
}

/**
 * Demo de navegación (contrato §10, la cablea el orquestador): suelo
 * plano, escalón de 1, escaleras de 2 (1+2), pozo con escalera (bajada
 * física por peldaños junto a la columna de escaleras; el motor aún no
 * trepa escaleras sólidas), puerta abierta junto al vano (puerta-abierta
 * sigue sólida en blocks.js: el paso es el vano), casa a un lado y puesto
 * al otro. Sin persistir: bloques con origen 'mod' en el mapa dado.
 *
 * ctx: {map, player?, npcs?, entities?, origin?:{x,y}}
 * Devuelve {uids, origin, home, workplace} o null sin mapa/fachada.
 */
export function installDemoNavegacion(ctx = {}) {
    const map = ctx.map ?? null
    const npcs = ctx.npcs ?? globalThis.__game?.shell?.npcs ?? null
    if (!map || !npcs || typeof npcs.spawnInhabitant !== 'function')
        return null
    const origin = ctx.origin ?? (() => {
        const p = ctx.player ?? globalThis.__game?.frame?.player ?? null
        return p?.position
            ? { x: Math.floor(p.position.x), y: Math.floor(p.position.y) }
            : { x: 0, y: 8 }
    })()
    const ox = Math.floor(Number(origin.x) || 0)
    const oy = Math.floor(Number(origin.y) || 8)
    const set = (x, y, id) => {
        const block = BLOCKS[id]
        if (!block)
            return false
        try { map.set_map(new Cord(x, y), block, 'mod'); return true } catch { return false }
    }
    // Corredor limpio y suelo continuo (salvo el pozo 22..32).
    for (let x = ox - 10; x <= ox + 46; x++) {
        for (let y = oy; y <= oy + 3; y++)
            set(x, y, 'air')
        if (x < ox + 22 || x > ox + 32)
            set(x, oy - 1, 'tierra')
        else
            set(x, oy - 1, 'air')
    }
    // Escalón de 1 y plataforma (pies oy+1 entre ox+8..ox+11).
    for (let x = ox + 8; x <= ox + 11; x++)
        set(x, oy, 'cobblestone')
    // Escaleras de 1 y 2: peldaño a ox+15 (pies oy+1), plataforma ox+16..18 (pies oy+2).
    set(ox + 15, oy, 'cobblestone')
    for (let x = ox + 16; x <= ox + 18; x++) {
        set(x, oy, 'cobblestone')
        set(x, oy + 1, 'cobblestone')
    }
    for (let x = ox + 19; x <= ox + 21; x++)
        set(x, oy + 1, 'cobblestone') // meseta de bajada (pies oy+2) enlaza con el suelo vía el peldaño inverso
    // Pozo (22..32): fondo en oy-5 (pies oy-4), peldaños de bajada/subida.
    // Primero se vacía el interior (el terreno natural bajo el suelo
    // varía por semilla y no debe tapar peldaños ni fondo).
    for (let x = ox + 22; x <= ox + 32; x++) {
        for (let y = oy - 4; y <= oy - 2; y++)
            set(x, y, 'air')
    }
    for (let x = ox + 25; x <= ox + 29; x++) {
        set(x, oy - 5, 'cobblestone')
        set(x, oy - 4, 'air')
        set(x, oy - 3, 'air')
        set(x, oy - 2, 'air')
    }
    set(ox + 22, oy - 2, 'cobblestone')
    set(ox + 23, oy - 3, 'cobblestone')
    set(ox + 24, oy - 4, 'cobblestone')
    set(ox + 30, oy - 4, 'cobblestone')
    set(ox + 31, oy - 3, 'cobblestone')
    set(ox + 32, oy - 2, 'cobblestone')
    // Hueco con escalera BAJO el fondo (ox+26, oy-5/oy-6): una columna de
    // escalera en las filas del cuerpo bloquearía el paso físico (la
    // escalera es sólida en el motor); así el fondo se cruza pisando la
    // tesela de escalera como suelo y el eje vertical queda para nav.
    for (let x = ox + 25; x <= ox + 27; x++) {
        set(x, oy - 6, 'air')
        set(x, oy - 7, 'cobblestone')
    }
    set(ox + 26, oy - 5, 'ladder')
    set(ox + 26, oy - 6, 'ladder')
    // Descenso desde la meseta (pies oy+2 en ox+21) al primer peldaño (pies oy-1 en ox+22): caída de 3.
    // Muro con vano y puerta abierta batiente en ox+36 (dintel oy+2..oy+3).
    set(ox + 36, oy + 2, 'cobblestone')
    set(ox + 36, oy + 3, 'cobblestone')
    // Batiente abierta sobre el dintel: en el vano bloquearía el paso
    // porque puerta-abierta aún es sólida para isSolidAt (ver cabecera).
    set(ox + 35, oy + 2, 'puerta-abierta')
    // Marcas de casa/puesto: cama de referencia visual (bloque si existe) y el puesto.
    const home = { x: ox - 4, y: oy }
    const workplace = { kind: 'puesto', x: ox + 40, y: oy }
    try { if (BLOCKS.cama) set(home.x - 1, oy - 1, 'cama') } catch {}
    set(workplace.x, oy - 1, 'trabajo')
    const inst = npcs.spawnInhabitant({
        species: PATATERO_TYPE, profession: DEFAULT_PROFESSION,
        x: home.x + 0.1, y: home.y, home, workplace,
        inventory: [{ id: 'empanadillas', amount: 2 }],
    })
    return inst ? { uids: [inst.uid], origin: { x: ox, y: oy }, home, workplace } : null
}

export default installNpcs
