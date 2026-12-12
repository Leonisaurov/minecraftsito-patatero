"use strict"

/**
 * Instalación shell de entidades de mod.
 *
 * Firma para el cableado del orquestador en shell/game-shell.js:
 *
 *   const entities = installEntities({ map, world, camera, worldId, effects })
 *   // effects: fachada u host de game/effects.js (opcional; si falta se
 *   // busca __game.shell.effects y, si tampoco, las entidades no reciben
 *   // multiplicadores — gravityOf/damageTaken valen 1).
 *
 * Publica __game.shell.entities = {host, spawn, despawn, list, get, damage,
 * save, dispose}. Idempotente: una segunda llamada devuelve la fachada ya
 * instalada (game-shell y una sonda pueden invocarla sin duplicar hosts).
 *
 * - Actualiza el host una vez por frame en el hook 'frame' (fase 'after',
 *   el mismo patrón que shell/furnace.js).
 * - Persiste las instancias (solo tipos con persistent !== false) en
 *   `mcp.world.entities.<worldId>` schema v1, debounce 700 ms + flush en
 *   pagehide/visibilitychange. El mundo `debug` es efímero: no guarda.
 * - Al cargar, los tipos no registrados se saltan con aviso (restore()).
 * - Al desactivar un mod ('mod-disabled'), desaparecen sus instancias:
 *   este listener es del core, así que sobrevive a clearMod (que retira
 *   antes los listeners del propio mod).
 */
import { EntityHost } from '../game/entities.js'
import { addHook, removeHook, onChange } from '../mods/api.js'
import { readVersioned, writeVersioned, registerSchema } from './storage.js'

const SAVE_DEBOUNCE_MS = 700

export function installEntities({ map, world, camera = null, worldId = null, effects = null } = {}) {
    const shell = globalThis.__game?.shell
    if (shell?.entities && typeof shell.entities === 'object')
        return shell.entities

    const fx = effects ?? globalThis.__game?.shell?.effects ?? null
    const host = new EntityHost({ map, world, effects: fx, player: world?.player ?? null })
    host.attachWorld(world)

    const persist = typeof worldId === 'string' && worldId !== '' && worldId !== 'debug'
    const key = persist ? `mcp.world.entities.${worldId}` : null
    let saveTimer = null

    if (persist) {
        registerSchema(key, {
            version: 1,
            migrations: {
                0: data => ({
                    entities: Array.isArray(data?.entities) ? data.entities : [],
                }),
            },
            validate: value => value && Array.isArray(value.entities)
                ? null : new Error('estado de entidades inválido'),
        })
        const saved = readVersioned(key)
        if (saved.status === 'ok' || saved.status === 'migrated') {
            // Meta opcional (claves viejas sin ella ⇒ host queda como hoy).
            try { host.restoreMeta?.(saved.value?.meta) } catch {}
            const { restored, skipped } = host.restore(saved.value?.entities ?? [])
            if (skipped)
                console.warn(`[entities] carga: ${skipped} instancia(s) ignoradas (tipo no registrado)`)
            if (restored)
                console.info?.(`[entities] ${restored} instancia(s) restauradas de ${worldId}`)
        }
    }

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        return writeVersioned(key, 1, { entities: host.serialize(), meta: host.serializeMeta() })
    }
    const scheduleSave = () => {
        if (!persist)
            return
        if (saveTimer != null)
            clearTimeout(saveTimer)
        saveTimer = setTimeout(save, SAVE_DEBOUNCE_MS)
    }

    const onFrame = frameCtx => {
        if (frameCtx?.phase !== 'after')
            return
        host.update(frameCtx.dt ?? 0)
        // La cría escribe la meta (speciesBredAt) desde onUpdate/behavior:
        // sin evento de facade que programe el guardado, se programa aquí.
        try { if (host.consumeMetaDirty?.()) scheduleSave() } catch {}
    }
    addHook('frame', onFrame)

    const unlinkDisabled = onChange((_registry, event = {}) => {
        if (event.type !== 'mod-disabled' || !event.mod)
            return
        let changed = false
        for (const inst of host.list()) {
            // Tipo del mod desactivado o, en su defecto, tipo ya ausente del
            // registro tras clearMod: en ambos casos la instancia sale.
            if (Array.isArray(event.entities) && event.entities.includes(inst.typeId)) {
                host.despawn(inst.uid, 'mod-disabled')
                changed = true
            } else if (!host.typeOf(inst.typeId)) {
                host.despawn(inst.uid, 'mod-disabled')
                changed = true
            }
        }
        if (changed)
            scheduleSave()
    })

    const facade = {
        host,
        spawn: (typeId, x, y, opts) => {
            const inst = host.spawn(typeId, x, y, opts)
            if (inst)
                scheduleSave()
            return inst
        },
        despawn: (uid, reason) => {
            const ok = host.despawn(uid, reason)
            if (ok)
                scheduleSave()
            return ok
        },
        damage: (uid, amount, source) => {
            const applied = host.damage(uid, amount, source)
            if (applied > 0)
                scheduleSave()
            return applied
        },
        interact: (uid, extra) => {
            const used = host.interact(uid, extra)
            if (used)
                scheduleSave()
            return used
        },
        list: () => host.list(),
        get: uid => host.get(uid),
        speciesBredAt: typeId => host.speciesBredAt(typeId),
        save,
        dispose() {
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            removeHook('frame', onFrame)
            try { unlinkDisabled?.() } catch {}
            document.removeEventListener('visibilitychange', onVisibility)
            globalThis.removeEventListener?.('pagehide', onPageHide)
            for (const inst of [...host.list()])
                host.despawn(inst.uid, 'dispose')
            if (globalThis.__game?.shell?.entities === facade)
                delete globalThis.__game.shell.entities
        },
    }

    const onVisibility = () => { if (document.hidden) save() }
    const onPageHide = () => save()
    document.addEventListener('visibilitychange', onVisibility)
    globalThis.addEventListener?.('pagehide', onPageHide)

    if (shell && typeof shell === 'object')
        shell.entities = facade
    return facade
}

export default installEntities
