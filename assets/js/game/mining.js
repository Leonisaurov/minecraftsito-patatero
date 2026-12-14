"use strict"

/**
 * Minería temporizada (supervivencia): progreso por tile mientras se mantiene
 * el ataque, con grieta dibujada sobre el bloque. El llamador (game.js, lo
 * cablea el orquestador) pasa cada frame `attackHeld`, `blocked` (UI modal),
 * `reachOk` y `heldId`; en creativo (`instantBreak`) no se usa: la rotura es
 * inmediata vía `tryAttack`. Cuando `updateMining` devuelve true, este frame
 * completó la rotura y el llamador debe ejecutar `player.do(ATTACK, tile,
 * {mined:true})`.
 */
import { ctx } from "../canvas.js"
import { idOf, hardnessFor, isMineableId, toolSpeedFor } from "./blocks.js"

export function createMiningState() {
    return { key: null, progress: 0, needed: 0, blockId: null, x: null, y: null }
}

export function resetMining(state) {
    if (!state)
        return state
    state.key = null
    state.progress = 0
    state.needed = 0
    state.blockId = null
    state.x = null
    state.y = null
    return state
}

const tileXY = tile => {
    if (!tile)
        return null
    const x = Math.floor(Number(tile.x) || 0)
    const y = Math.floor(Number(tile.y) || 0)
    return { x, y }
}

const blockAt = (deps, x, y) => {
    const map = deps.map
    if (!map)
        return null
    if (typeof map.getXY === 'function')
        return map.getXY(x, y)
    if (typeof map.get === 'function') {
        try { return map.get({ x, y }) } catch { return null }
    }
    return null
}

/**
 * @returns {boolean} true si este frame completó la rotura.
 */
export function updateMining(state, deps = {}, dt = 0) {
    if (!state)
        return false
    const mode = deps.mode ?? null
    const instantBreak = deps.instantBreak ?? mode?.instantBreak ?? false
    const tile = tileXY(deps.tile)
    const reset = () => { resetMining(state); return false }

    if (instantBreak || deps.blocked || !deps.attackHeld || deps.reachOk === false || !tile)
        return reset()
    const map = deps.map ?? deps.player?.map
    if (!map)
        return reset()
    if (typeof map.isBedrock === 'function') {
        let bedrock = false
        try { bedrock = map.isBedrock({ x: tile.x, y: tile.y }) } catch {}
        if (bedrock)
            return reset()
    }
    const block = blockAt({ ...deps, map }, tile.x, tile.y)
    const blockId = idOf(block)
    if (!block || blockId == null || blockId === 'air' || blockId === 'agua' || !isMineableId(blockId))
        return reset()

    const key = `${tile.x},${tile.y}`
    if (state.key !== key || state.blockId !== blockId) {
        // Cambiar de tile o de bloque NO transfiere el progreso anterior.
        state.key = key
        state.blockId = blockId
        state.x = tile.x
        state.y = tile.y
        state.progress = 0
    }
    const heldId = deps.heldId ?? idOf(deps.player?.hand?.type)
    const speed = toolSpeedFor(heldId ?? null, blockId)
    // Seam de efectos (cons2-A cablea la fachada): `needed /= miningOf('player')`
    // si existe. Lectura defensiva por frame de minería (try/catch, coste cero
    // sin efectos instalados); un multiplicador no finito o ≤0 se ignora (=1).
    let miningMult = 1
    try {
        const effects = deps.effects ?? globalThis.__game?.shell?.effects
        const mult = typeof effects?.miningOf === "function"
            ? Number(effects.miningOf('player')) : NaN
        if (Number.isFinite(mult) && mult > 0)
            miningMult = mult
    } catch {}
    const needed = hardnessFor(blockId) /
        ((speed > 0 && Number.isFinite(speed) ? speed : 1) * miningMult)
    state.needed = needed
    const delta = Math.max(0, Number(dt) || 0)
    state.progress = Math.min(1, (state.progress || 0) + (needed > 0 ? delta / needed : 1))
    if (state.progress >= 1) {
        resetMining(state)
        return true
    }
    return false
}

/** Semilla simple y estable por tile/bloque para las líneas de fractura. */
function seeded(seedText) {
    let hash = 2166136261
    for (let i = 0; i < seedText.length; i++) {
        hash ^= seedText.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    let s = hash >>> 0 || 1
    return () => {
        s = Math.imul(s ^ (s >>> 15), s | 1) ^ s
        s ^= s + Math.imul(s ^ (s >>> 7), s | 61)
        return ((s ^ (s >>> 14)) >>> 0) / 4294967296
    }
}

/**
 * Dibuja la grieta (5 etapas) sobre el tile en pantalla. Replica la
 * matemática de `Camera.draw`: `normalize(offset, tile_size)` + el
 * `translate` dependiente de `camera.position` y el bucle
 * `by = ry - y + tile_offset`, de donde la celda del tile es
 * `gx = bx - rx + tile_offset`, `gy = ry - by + tile_offset`.
 */
export function drawCrack(state, camera) {
    if (!state || !camera || !state.key || !(state.progress > 0))
        return
    const bx = state.x, by = state.y
    if (bx == null || by == null || !camera.tile_size || !camera.offset)
        return
    const px = camera.position.x
    let tx
    if (px < 0) {
        const p = -px % 1
        tx = p === 0 ? 0 : p - 1
    } else {
        tx = -px % 1
    }
    const rx = Math.floor(px)
    const ry = Math.floor(camera.position.y)
    const gx = bx - rx + (camera.tile_offset_x ?? camera.tile_offset) + tx
    const gy = ry - by + camera.tile_offset + (camera.position.y % 1)

    const stage = Math.min(4, Math.floor(state.progress * 5))
    const lines = stage + 1
    const rand = seeded(`${state.blockId}@${bx},${by}`)
    ctx.save()
    ctx.translate(camera.offset.x, camera.offset.y)
    ctx.scale(camera.tile_size, camera.tile_size)
    ctx.strokeStyle = `rgba(20,12,8,${0.35 + stage * 0.13})`
    ctx.lineWidth = 0.045
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i < lines; i++) {
        const sx = gx + 0.5 + (rand() - 0.5) * 0.3
        const sy = gy + 0.5 + (rand() - 0.5) * 0.3
        let cx = sx, cy = sy
        ctx.moveTo(cx, cy)
        const segments = 2 + stage
        for (let sLine = 0; sLine < segments; sLine++) {
            cx += (rand() - 0.5) * (0.32 + stage * 0.05)
            cy += (rand() - 0.5) * (0.32 + stage * 0.05)
            cx = Math.max(gx + 0.04, Math.min(gx + 0.96, cx))
            cy = Math.max(gy + 0.04, Math.min(gy + 0.96, cy))
            ctx.lineTo(cx, cy)
        }
    }
    ctx.stroke()
    ctx.restore()
}

export default updateMining
