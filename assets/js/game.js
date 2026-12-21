"use strict"

import { setUpdate, ctx, canvas, notify_resize, notify_click, rawDt, lastDt } from './canvas.js'
import { keys, mouse, keyUp, keyDown } from './inputs.js'
import { ACTIONS, ATTACK_KEY, is_pressed, axisX } from './shell/controls.js'
import { BLOCKS } from './graphics/game_assets.js'
import { isSolidBlock, isSolidAt, idOf } from './game/blocks.js'
import * as blocksModule from './game/blocks.js'
import { api as modsApi } from './mods/api.js'
import { Camera, tryAttack, tryInteract } from './game/camera.js'
import { Map } from './game/map.js'
import { Player, PLAYER_JUMP, ACCEL } from './game/player.js'
import { World } from './game/world.js'
import { Survival } from './game/survival.js'
import { createMiningState, resetMining, updateMining, drawCrack, drawSelection } from './game/mining.js'
import { Cord } from './ui/measures/cord.js'
import { VISIBILITY } from './ui/View.js'
import { installShell, resolveWorld } from './shell/game-shell.js'
import { installHints } from './shell/hints.js'
import { applyZoom } from './game/zoom.js'
import { publishGlobals } from './shell/globals.js'
import { loadFont } from './graphics/fonts.js'

// La partida también usa la fuente; sin esto AreFontsLoaded() resolvía vacío.
loadFont('Caskaydia')

// La semilla del mundo se resuelve ANTES de construir el Map: el terreno se
// genera con la semilla guardada (mundo-xxxx), no con el literal por defecto.
const session = resolveWorld('sample-world')
const map = new Map(session.seed)
const player = new Player(map)

const world = new World(map, player)
const camera = new Camera({
    world,
    player,
    tiles: 5,
})
camera.position.x = player.position.x
camera.position.y = player.position.y
notify_resize(camera)
notify_click(camera)

const survival = new Survival({ worldId: session.worldId, world, player, camera })
survival.installHud(camera)

// Temporización por fases para __game.debug().perf (tests/perf-cons2.mjs):
// sim = hooks+mundo+supervivencia+cámara (sin draw), render = draw()
// completo, ui = overlay.tick() medido con un wrapper tras installShell.
// Acumuladores planos: 3 lecturas de reloj por fase y frame, sin objetos.
const perfLive = {
    frames: 0,
    simTotalMs: 0, simLastMs: 0, simMaxMs: 0,
    renderTotalMs: 0, renderLastMs: 0, renderMaxMs: 0,
    uiTotalMs: 0, uiLastMs: 0, uiMaxMs: 0,
}
const PERF_FIELDS = {
    sim: ['simTotalMs', 'simLastMs', 'simMaxMs'],
    render: ['renderTotalMs', 'renderLastMs', 'renderMaxMs'],
    ui: ['uiTotalMs', 'uiLastMs', 'uiMaxMs'],
}
const perfAdd = (phase, ms) => {
    const [total, last, max] = PERF_FIELDS[phase]
    perfLive[total] += ms
    perfLive[last] = ms
    if (ms > perfLive[max])
        perfLive[max] = ms
}

// Un único contexto mutable por frame: los hooks reciben siempre el mismo
// objeto; sólo se reescriben sus campos (ni un objeto nuevo por frame).
const frameCtx = {
    dt: 0,
    phase: 'before',
    world, map, player, camera, keys, mouse, ctx, canvas,
}

// Boot se awaits en el entry HTML, pero el bridge puede sustituirse en un arnés;
// resolverlo en cada notify cuesta una propiedad y mantiene un único api.
const apiForHooks = () => globalThis.__mods?.api ?? modsApi
const notifyHooks = name => {
    const api = apiForHooks()
    if (api && typeof api.notify === 'function')
        api.notify(name, frameCtx)
    // api.notify ya captura y deduplica los fallos de cada hook.
}

// Cielo según la hora del mundo fijada con /time (shell.time, commands.js):
// 0-10000 día, 12000 atardecer, 13000-23000 noche. Sin valor, el turquesa
// histórico. El tiempo no avanza solo: /time fija la escena.
const SKY_STOPS = [
    [0, [175, 238, 238]],
    [10000, [175, 238, 238]],
    [12000, [242, 177, 131]],
    [13000, [20, 28, 51]],
    [23000, [20, 28, 51]],
    [24000, [175, 238, 238]],
]
const skyColor = () => {
    const t = globalThis.__game?.shell?.time?.value
    if (typeof t !== 'number' || !Number.isFinite(t))
        return 'paleturquoise'
    const v = Math.min(24000, Math.max(0, t))
    for (let i = 1; i < SKY_STOPS.length; i++) {
        const [t1, c1] = SKY_STOPS[i]
        if (v <= t1) {
            const [t0, c0] = SKY_STOPS[i - 1]
            const f = t1 === t0 ? 0 : (v - t0) / (t1 - t0)
            const [r, g, b] = c0.map((c, j) => Math.round(c + (c1[j] - c) * f))
            return `rgb(${r},${g},${b})`
        }
    }
    return 'paleturquoise'
}

const draw = () => {
    ctx.fillStyle = skyColor()
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    // camera.draw ya no pinta el contorno histórico: el único contorno es
    // drawSelection (mining.js), con filtro de alcance y objetivo válido.
    camera.draw(map)
    // Un solo indicador a la vez: minar / colocar / interactuar / fuera de
    // alcance se deciden en mining.js con estos campos (sin dos contornos
    // contradiciéndose). El tile apuntado es el MISMO que usan las acciones.
    drawSelection(camera, {
        tile: camera.selected_tile,
        map,
        reachOk: selectionInReach(),
        placeState: placementState(),
        interactable: !!interactTargetId(),
        hidden: isUiBlocking() || !mouse.inside,
        changedAt: selectionChangedAt,
        rejectedAt: selectionRejectedAt,
    })
    drawCrack(miningState, camera)
}

/** ¿El tile apuntado está al alcance de la mano del jugador? */
const selectionInReach = () => {
    const tile = camera.selected_tile
    if (!tile)
        return false
    const pc = playerCenterNow()
    return Math.hypot(tile.x + 0.5 - pc.x, tile.y + 0.5 - pc.y) <= SELECT_REACH
}

const a = Cord.empty()

// --- Pulido V.5 / Frente B: salto responsivo y selección legible -----------
// Coyote time y jump buffering son SOLO de entrada: no tocan SPEED, ACCEL,
// impulso de salto (8), gravedad (22) ni sub-steps. Ventana corta (90 ms),
// suficiente para perdonar un frame de reloj sin permitir doble salto.
const JUMP_GRACE_MS = 90
const SELECT_REACH = 2.5
// Bloques cuya interacción (clic derecho) abre GUI o cambia el mundo: el
// indicador los marca y el botón derecho NO debe colocar un bloque encima.
// Espejo de INTERACT_LABELS de camera.js, ampliado con las GUIs de Etapa IV/V.
const INTERACTABLE_IDS = new Set([
    'cofre', 'trabajo', 'horno', 'bloque-comandos', 'command',
    'puerta', 'puerta-abierta', 'palanca', 'boton', 'placa-presion',
    'cama', 'tienda', 'colmenar', 'prensa-patata', 'fabrica',
    'tolva', 'clasificador', 'segadora', 'conducto',
])
let coyoteUntil = -Infinity
let jumpBufferUntil = -Infinity
let coyoteConsumed = false
let selectionChangedAt = -Infinity
let selectionRejectedAt = -Infinity
let lastSelectionKey = ''
let rightWasDown = false
let rightConsumedByGui = false
// V.6: true mientras dura la pulsación en la que se COLOCÓ un bloque. Los
// hosts de shell (cofre/horno/mesa/...) abren en el flanco de pulsación; sin
// esto, colocar un cofre y seguir pulsando lo abría en el mismo gesto.
let placedThisPress = false
let interactProbeAt = -Infinity
let cachedInteractId = null
const nowMs = () => performance.now()

/** Id del bloque interactuable bajo la mira (o null). Sondeo a 200 ms. */
const interactTargetId = () => {
    const tile = camera.selected_tile
    if (!tile || !selectionInReach())
        return null
    const now = nowMs()
    if (now - interactProbeAt < 200)
        return cachedInteractId
    interactProbeAt = now
    const id = blockIdAt(tile.x, tile.y)
    cachedInteractId = id && INTERACTABLE_IDS.has(id) ? id : null
    if (!cachedInteractId && entityInReach())
        cachedInteractId = 'entidad'
    return cachedInteractId
}

/**
 * Estado de la celda apuntada para el indicador de COLOCACIÓN:
 * 'valid' (aire al alcance sin solapar el cuerpo), 'invalid' (ocupada,
 * fuera de alcance o sobre el jugador) o null (mano vacía/no aplica).
 */
const placementState = () => {
    const tile = camera.selected_tile
    if (!tile)
        return null
    const held = idOf(player.hand?.type)
    if (!held || held === 'air')
        return null
    if (!selectionInReach())
        return 'invalid'
    const id = blockIdAt(tile.x, tile.y)
    if (id && id !== 'air')
        return null // bloque seleccionable: manda el contorno de minería
    if (INTERACTABLE_IDS.has(id) || interactTargetId())
        return null
    const overlap = tile.x < player.position.x + player.size.x &&
        tile.x + 1 > player.position.x &&
        tile.y < player.position.y + player.size.y &&
        tile.y + 1 > player.position.y
    return overlap ? 'invalid' : 'valid'
}

/** El puntero está sobre una vista del overlay (aunque no bloquee el mundo). */
const pointerOverOverlay = () => {
    const views = globalThis.__game?.shell?.overlay?.views ?? []
    for (const view of views) {
        if (!view || view.visibility !== VISIBILITY.VISIBLE)
            continue
        if (typeof view.contains === 'function' && view.contains(mouse.x, mouse.y))
            return true
    }
    return false
}

// Minería temporizada de supervivencia (game/mining.js): en creativo la
// rotura sigue siendo instantánea vía tryAttack.
const miningState = createMiningState()
// Una pulsación mantenida mientras se abre un menú NO se reanuda al cerrar:
// tras el flanco a bloqueado se exige soltar todo (ratón, F, movimiento y
// salto) antes de rearmar cualquier acción sobre el mundo.
let wasBlocked = false
let suppressHeld = false
const anyActionHeld = () =>
    !!keys.mouseLeft || !!keys.mouseRight ||
    is_pressed(ATTACK_KEY) ||
    is_pressed(ACTIONS.LEFT) || is_pressed(ACTIONS.RIGHT) ||
    is_pressed(ACTIONS.INTERACT) ||
    axisX() !== 0

/**
 * Unica regla de "hay un menu encima". Cualquier vista del overlay marcada con
 * `blocksWorld` (creativo, horno, consola) congela ataque, colocacion, salto,
 * movimiento e inventario. Así no se puede romper/colocar el mundo a ciegas.
 */
const hasBlockingOverlay = () =>
    (globalThis.__game?.shell?.overlay?.views ?? [])
        .some(view => view?.blocksWorld === true && view.visibility === VISIBILITY.VISIBLE)

const isUiBlocking = () =>
    globalThis.__commands?.isOpen === true ||
    player.is_inventory_open === true ||
    hasBlockingOverlay()

// --- Combate / interact sobre entidades (Etapa III-A, seam de game.js) ---
// Con ataque mantenido o pulsado, si hay una entidad viva a ≤2.5 teselas en
// el lado de la mira (o del jugador al no apuntar a un lado), se golpea a la
// entidad EN VEZ de minar ese frame: cooldown 350 ms compartido con el swing
// (player.lastSwingAt), daño por herramienta en mano (tabla de B defensiva:
// blocksModule.toolDamageFor si existe → metadato del registro → tabla
// corta de espadas → 1 a puño), retroceso vx += facing*3 si sobrevive y
// llamada defensiva a consumeHeldUse (durabilidad de B) si existe. La muerte
// entrega def.drops desde EntityHost.kill: el daño se aplica igual y cada
// drop solo entra si cabe entero; si no cabe se pierde (documentado ahí).
// Interact (clic derecho) sobre una entidad ejecuta su interact ANTES que
// colocar y lo consume (no coloca bloque).
const COMBAT_COOLDOWN_MS = 350
const COMBAT_RANGE = 2.5
let lastCombatAt = -Infinity

const entitiesFacadeOf = () => {
    try {
        const f = globalThis.__game?.shell?.entities
        if (f && typeof f.list === 'function')
            return f
        const h = f?.host
        return h && typeof h.list === 'function' ? h : null
    } catch { return null }
}

const heldIdNow = () => {
    try { return idOf(player.hand?.type) ?? null } catch { return null }
}

const toolDamageForHeld = heldId => {
    const held = typeof heldId === 'string' ? heldId : heldIdNow()
    if (!held || held === 'air')
        return 1
    try {
        const d = typeof blocksModule.toolDamageFor === 'function'
            ? Number(blocksModule.toolDamageFor(held)) : NaN
        if (Number.isFinite(d) && d > 0)
            return d
    } catch {}
    try {
        const meta = modsApi.getRegistries?.()?.items?.[held]
        const raw = meta?.toolDamage ?? meta?.damage ?? meta?.tool?.damage
        const d = typeof raw === 'object' && raw !== null ? Number(raw.damage) : Number(raw)
        if (Number.isFinite(d) && d > 0)
            return d
    } catch {}
    const table = { 'espada-hierro': 5, espada: 4, 'espada-piedra': 3, pico: 2, 'pico-piedra': 2, hacha: 2 }
    return table[held] ?? 1
}

const playerCenterNow = () => ({
    x: player.position.x + (player.size?.x ?? 0) / 2,
    y: player.position.y + (player.size?.y ?? 0) / 2,
})

const facingDirNow = () => {
    try {
        const pc = playerCenterNow()
        const dx = (camera.selected_tile?.x ?? pc.x) + 0.5 - pc.x
        if (Math.abs(dx) > 0.25)
            return dx > 0 ? 1 : -1
    } catch {}
    return player.look_left ? -1 : 1
}

// Línea de visión muestreada (condición 1 del crítico): segmento centro del
// jugador → centro de la entidad, muestras cada ≤0.25 teselas (alcance ≤2.5
// ⇒ ≤10). Si un bloque sólido cruza el segmento no hay ataque NI reset de la
// minería en curso: el objetivo tras el muro simplemente no existe para el
// combate y el golpe de minería sigue su curso ese frame.
const losClear = (a, b) => {
    const dist = Math.hypot(b.x - a.x, b.y - a.y)
    const steps = Math.max(1, Math.ceil(dist / 0.25))
    for (let i = 1; i < steps; i++) {
        const t = i / steps
        const x = a.x + (b.x - a.x) * t
        const y = a.y + (b.y - a.y) * t
        if (isSolidAt(map, Math.floor(x), Math.floor(y)))
            return false
    }
    return true
}

const entityInReach = () => {
    const facade = entitiesFacadeOf()
    if (!facade)
        return null
    let list = []
    try { list = facade.list() ?? [] } catch { return null }
    const pc = playerCenterNow()
    const facing = facingDirNow()
    let best = null
    for (const inst of list) {
        if (!inst || !(inst.health > 0))
            continue
        const cx = inst.x + (inst.w ?? 1) / 2
        const cy = inst.y + (inst.h ?? 1) / 2
        const dist = Math.hypot(cx - pc.x, cy - pc.y)
        if (dist > COMBAT_RANGE)
            continue
        const side = Math.sign(cx - pc.x)
        if (side !== 0 && side !== facing && Math.abs(cx - pc.x) > 0.6)
            continue
        if (!losClear(pc, { x: cx, y: cy }))
            continue
        if (!best || dist < best.dist)
            best = { inst, cx, cy, dist, facing }
    }
    return best
}

const audioPlay = name => {
    try { globalThis.__game?.shell?.audio?.play?.(name) } catch {}
}

const blockIdAt = (x, y) => {
    try {
        const b = typeof map.getXY === 'function' ? map.getXY(x, y) : map.get({ x, y })
        return idOf(b)
    } catch { return null }
}

const tryCombat = () => {
    const now = performance.now()
    if (now - lastCombatAt < COMBAT_COOLDOWN_MS)
        return false
    const target = entityInReach()
    if (!target)
        return false
    lastCombatAt = now
    player.lastSwingAt = now
    const facade = entitiesFacadeOf()
    const damageAmount = toolDamageForHeld()
    const applied = facade.damage(target.inst.uid, damageAmount, 'player')
    // El golpe a la entidad sustituye a la minería en curso (también al
    // ejercer el seam directamente, no solo desde update()).
    resetMining(miningState)
    try { player.consumeHeldUse?.() } catch {}
    audioPlay(applied > 0 ? 'hitEntity' : 'swing')
    if (applied > 0) {
        const alive = (typeof facade.get === 'function' ? facade.get(target.inst.uid) : target.inst)
        if (alive)
            alive.vx += target.facing * 3
    }
    return true
}

const tryInteractEntity = () => {
    const target = entityInReach()
    if (!target)
        return false
    const facade = entitiesFacadeOf()
    if (!facade || typeof facade.interact !== 'function')
        return false
    let used = false
    try {
        used = facade.interact(target.inst.uid, { player, heldId: heldIdNow() })
    } catch { return false }
    if (used)
        player.lastSwingAt = performance.now()
    return used === true
}

const update = dt => {
    const perfT0 = performance.now()
    frameCtx.dt = dt
    frameCtx.phase = 'before'
    notifyHooks('player:beforeUpdate')
    notifyHooks('frame')

    // Entrada como aceleración de Entity: con friction.x = exp(-ACCEL/4.5)
    // la velocidad sostenida es 4.5 u/s sin curvas propias del jugador.
    // Se SUMA (applyForce), no se asigna, para no pisar lo que escribió un
    // hook `player:beforeUpdate` en `acceleration`.
    const blocked = isUiBlocking()
    if (blocked && !wasBlocked) {
        resetMining(miningState)
        suppressHeld = true
    }
    // Solo se rearme DESBLOQUEADO y sin nada pulsado: una pulsación que nace
    // dentro del menú y se mantiene al cerrar no debe actuar sobre el mundo.
    if (suppressHeld && !blocked && !anyActionHeld())
        suppressHeld = false
    wasBlocked = blocked
    // Un menú modal (inventario, horno, creativo, consola) oculta la hotbar
    // del mundo: cada GUI dibuja su propia fila sincronizada dentro del panel.
    if (player.inventory.hotbar)
        player.inventory.hotbar.visibility =
            blocked ? VISIBILITY.INVISIBLE : VISIBILITY.VISIBLE
    const left = !suppressHeld && is_pressed(ACTIONS.LEFT)
    const right = !suppressHeld && is_pressed(ACTIONS.RIGHT)
    // Eje analógico del joystick táctil (0 sin cluster): manda sobre el
    // digital cuando hay inclinación; el teclado sigue siendo todo/nada.
    const analog = (blocked || suppressHeld) ? 0 : axisX()
    const digital = (right ? 1 : 0) - (left ? 1 : 0)
    // Efecto de velocidad (game/effects.js): multiplicador sobre ACCEL; sin
    // efectos speedOf devuelve 1 y la aceleración es la histórica.
    let speedMul = 1
    try {
        const m = globalThis.__game?.shell?.effects?.speedOf?.('player')
        if (Number.isFinite(m) && m > 0)
            speedMul = m
    } catch {}
    a.x = blocked ? 0 : (analog !== 0 ? analog : digital) * ACCEL * speedMul
    a.y = 0
    player.applyForce(a)
    if (!blocked) {
        if (left)
            player.look_left = true
        else if (right)
            player.look_left = false
        // La hotbar y cualquier vista del overlay consumen el clic: ni ataque
        // ni colocación deben filtrarse al mundo mientras se apunta una GUI.
        const overUi = !!camera.uiAt?.(new Cord(mouse.x, mouse.y)) || pointerOverOverlay()
        const attackHeld = !suppressHeld &&
            ((!overUi && keys.mouseLeft) || is_pressed(ATTACK_KEY))
        const modeDef = survival.modeDef?.() ?? null
        // Entidad en alcance manda sobre la minería este frame (y comparte
        // el swing/cooldown del golpe). Sin objetivo, minería como hasta hoy.
        const combatHit = attackHeld && tryCombat()
        if (combatHit) {
            resetMining(miningState)
        } else if (modeDef?.instantBreak) {
            if (attackHeld)
                tryAttack(player, camera.selected_tile)
        } else if (attackHeld || miningState.key) {
            // Supervivencia: mantener el ataque acumula progreso; al completar
            // se rompe con {mined:true} (respeta drops y bolsa llena).
            const completed = updateMining(miningState, {
                map, player, tile: camera.selected_tile,
                attackHeld, blocked, instantBreak: false, mode: modeDef,
                reachOk: true,
                heldId: player.hand?.type?.name ?? player.hand?.type?.id ?? null,
            }, dt)
            if (completed)
                player.do(Player.Action.ATTACK, camera.selected_tile, { mined: true })
        }
        // Registro de flanco del botón derecho: la shell abre cofre/mesa/horno
        // en su hook de 'frame'; el bucle NO debe colocar encima ese mismo frame
        // ni repetir la interacción al soltar. La colocación continuada sigue
        // funcionando con la pulsación mantenida sobre celdas vacías.
        const rightDown = !!keys.mouseRight
        if (!rightDown) {
            rightWasDown = false
            rightConsumedByGui = false
            placedThisPress = false
        }
        if (rightDown && !rightWasDown)
            rightConsumedByGui = false
        if (!suppressHeld && !overUi && !rightConsumedByGui && rightDown &&
            !tryInteractEntity() && !survival.tryEat(player)) {
            const tile = camera.selected_tile
            const beforeId = blockIdAt(tile.x, tile.y)
            // Interactuar consume el clic: ni el bucle ni el shell colocan nada,
            // ni aunque el puntero se mueva fuera antes de soltar el botón.
            if (beforeId && INTERACTABLE_IDS.has(beforeId)) {
                rightWasDown = true
                rightConsumedByGui = true
            } else {
                const overlap = tile.x < player.position.x + player.size.x &&
                    tile.x + 1 > player.position.x &&
                    tile.y < player.position.y + player.size.y &&
                    tile.y + 1 > player.position.y
                if (tryInteract(player, tile)) {
                    const afterId = blockIdAt(tile.x, tile.y)
                    if (afterId !== beforeId) {
                        audioPlay('place')
                        placedThisPress = true
                    }
                    else if (beforeId !== 'air' || overlap)
                        // Celda ocupada o el cuerpo solapa: destello rojo breve
                        // en el contorno; sin bloques no se marca rechazo.
                        selectionRejectedAt = nowMs()
                }
                rightWasDown = true
            }
        }
    }
    world.update(dt)
    // Salto en buffer: si el jugador pulsó justo antes de aterrizar, se
    // dispara en el primer frame con suelo. Sin cambios en la física.
    if (player.can_jump) {
        coyoteUntil = nowMs() + JUMP_GRACE_MS
        coyoteConsumed = false
        if (jumpBufferUntil > nowMs()) {
            player.velocity.y = PLAYER_JUMP
            player.can_jump = false
            coyoteUntil = -Infinity
            coyoteConsumed = true
            jumpBufferUntil = -Infinity
        }
    }
    survival.update(dt)
    notifyHooks('player:update')
    camera.update(dt)
    notifyHooks('camera:update')
    const selKey = `${camera.selected_tile.x},${camera.selected_tile.y}`
    if (selKey !== lastSelectionKey) {
        lastSelectionKey = selKey
        selectionChangedAt = nowMs()
    }
    const perfDrawStart = performance.now()
    perfAdd('sim', perfDrawStart - perfT0)
    draw()
    const perfAfterDraw = performance.now()
    perfAdd('render', perfAfterDraw - perfDrawStart)
    frameCtx.phase = 'after'
    notifyHooks('frame')
    perfAdd('sim', performance.now() - perfAfterDraw)
    perfLive.frames++
}

keyUp(ACTIONS.INVENTORY, () => {
    // Si hay otro menú abierto, 'E' no debe abrir también el inventario.
    if (globalThis.__commands?.isOpen || hasBlockingOverlay())
        return
    player.is_inventory_open = !player.is_inventory_open
})

// Salto como IMPULSO en el flanco de la tecla, no como aceleración de un frame:
// antes a 30 fps o tras un stall el salto llegaba a 15 u/s y subía ~4 teselas.
keyDown(ACTIONS.INTERACT, () => {
    if (suppressHeld || isUiBlocking())
        return
    const now = nowMs()
    if (player.can_jump || (!coyoteConsumed && now <= coyoteUntil)) {
        // Salto normal o gracia tras dejar el suelo: mismo impulso de siempre.
        player.velocity.y = PLAYER_JUMP
        player.can_jump = false
        coyoteUntil = -Infinity
        coyoteConsumed = true
        jumpBufferUntil = -Infinity
    } else {
        // En el aire: guardar la intención por si aterriza dentro de la ventana.
        jumpBufferUntil = now + JUMP_GRACE_MS
    }
})

// Atajos de supervivencia fuera de ACTIONS (no cambiar el contrato canónico
// que verifica input-design-verify). 'h' come, 'g' alterna modo.
keyDown('h', () => {
    if (isUiBlocking())
        return
    survival.tryEat(player)
})
keyDown('g', () => {
    if (isUiBlocking())
        return
    survival.applyMode()
})

// Dueño del hook de depuración: installShell publica su facade en `hook.shell`
// a través de globals.js, pero nunca sustituye ni limpia este objeto.
const GAME_OWNER = Symbol('mcp.game.globals')

// Hook de depuracion: datos copiados y un slot `shell` que installShell rellena.
// No se congela porque el shell necesita publicar su facade aquí.
const hook = {
    shell: null,
    // Etapa III-A: helpers del seam de combate/interact (mismos que usa el
    // bucle; la sonda los ejerce sin esperas de ratón sintético).
    combat: {
        strike: tryCombat,
        interact: tryInteractEntity,
        target: entityInReach,
        damageFor: toolDamageForHeld,
        losClear,
        miningState: () => miningState,
    },
    isUiBlocking,
    // Observabilidad del pulido de salto (arnés tests/browser/consolidation/b-*):
    // ventanas absolutas en ms de performance.now().
    feelState: () => ({
        now: nowMs(), coyoteUntil, jumpBufferUntil,
        coyoteConsumed, canJump: player.can_jump,
        graceMs: JUMP_GRACE_MS,
    }),
    // Mismo objeto que reciben los hooks: observable sin asignar por frame.
    frame: frameCtx,
    snapshot() {
        return {
            t: performance.now(),
            player: {
                x: player.position.x,
                y: player.position.y,
                vx: player.velocity.x,
                vy: player.velocity.y,
                can_jump: player.can_jump,
                size: { x: player.size.x, y: player.size.y },
            },
            camera: { x: camera.position.x, y: camera.position.y },
            selected: { x: camera.selected_tile.x, y: camera.selected_tile.y },
        }
    },
    solid(x, y) {
        return isSolidBlock(map.get(new Cord(x, y)))
    },
    place(x, y) {
        const type = player.hand && player.hand.type != BLOCKS.air
            ? player.hand.type
            : BLOCKS.tierra
        map.set_map(new Cord(x, y), type)
        return true
    },
    setSolid(x, y, is_solid) {
        map.set_map(new Cord(x, y), is_solid ? BLOCKS.tierra : BLOCKS.air)
        return !!is_solid
    },
    /** ¿Se colocó un bloque en la pulsación actual? (hosts de shell) */
    placedThisPress() {
        return placedThisPress
    },
    debug() {
        return {
            rawDt,
            lastDt,
            // Semilla con la que se construyó el Map de esta partida.
            seed: session.seed,
            worldId: session.worldId,
            stats: { ...world.stats },
            tiles: camera.tiles,
            perf: {
                ...perfLive,
                simAvgMs: perfLive.frames ? perfLive.simTotalMs / perfLive.frames : 0,
                renderAvgMs: perfLive.frames ? perfLive.renderTotalMs / perfLive.frames : 0,
                uiAvgMs: perfLive.frames ? perfLive.uiTotalMs / perfLive.frames : 0,
            },
            snapshot: hook.snapshot(),
        }
    },
}
publishGlobals({ __game: hook }, GAME_OWNER)

await installShell({
    map, player, world, camera, survival,
    worldId: session.worldId,
    seed: session.seed,
})

// V.6 frente B: pistas contextuales. Instalado DESPUÉS del shell para que la
// fachada (__game.shell.hints) ya exista y el host pueda consultar workbench/
// furnace/entities. La banda va en camera.ui: nunca bloquea ni roba clics.
hook.hints = installHints({ camera, player, map, worldId: session.worldId })

// V.6 frente D: el zoom guardado se aplica al ENTRAR en partida. `Camera.resize`
// corre antes de que exista `__settings` (installShell), así que sin esta
// llamada el modo guardado no se veía hasta cambiar el zoom a mano.
applyZoom()

// Medición de la fase UI sin tocar shell/: wrapper sobre overlay.tick()
// (attachOverlayDraw lo invoca como método, así que la propiedad manda).
try {
    const ov = globalThis.__game?.shell?.overlay
    if (ov && typeof ov.tick === 'function' && !ov.__cons2PerfWrapped) {
        const origTick = ov.tick.bind(ov)
        ov.__cons2PerfWrapped = true
        ov.tick = (...args) => {
            const start = performance.now()
            try { return origTick(...args) }
            finally { perfAdd('ui', performance.now() - start) }
        }
    }
} catch {}

await setUpdate(update)
