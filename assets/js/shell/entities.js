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
 * - Etapa V §1: el payload guarda además `inactive:{suspended,orphans}`
 *   (claves viejas sin ella cargan igual). Al desactivar un mod
 *   ('mod-disabled') sus instancias se vuelven huérfanas recuperables
 *   (orphanize, nunca despawn); cualquier otro evento de registro dispara
 *   rehydrateOrphans() con throttle. Este listener es del core, así que
 *   sobrevive a clearMod (que retira antes los del propio mod).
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
            // Inactivas (Etapa V): suspendidas a su cola, huérfanas con tipo
            // presente a activas; el resto quedan huérfanas recuperables.
            try {
                const inactive = host.restoreInactive?.(saved.value?.inactive ?? {})
                if (inactive?.restored)
                    console.info?.(`[entities] ${inactive.restored} huérfana(s) reactivadas al cargar`)
            } catch {}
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
        return writeVersioned(key, 1, {
            entities: host.serialize(),
            meta: host.serializeMeta(),
            inactive: host.inactiveLists?.() ?? { suspended: [], orphans: [] },
        })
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

    let rehydrateTimer = null
    const queueRehydrate = () => {
        if (rehydrateTimer != null)
            return
        rehydrateTimer = setTimeout(() => {
            rehydrateTimer = null
            try {
                if (host.rehydrateOrphans?.())
                    scheduleSave()
            } catch {}
        }, 150)
    }

    const unlinkDisabled = onChange((_registry, event = {}) => {
        if (event.type === 'mod-disabled' && event.mod) {
            let changed = false
            const gone = inst => (Array.isArray(event.entities) && event.entities.includes(inst.typeId)) ||
                !host.typeOf(inst.typeId)
            for (const inst of host.list()) {
                // Etapa V §1: huérfana recuperable, NUNCA despawn (sin
                // onDeath y sin perder data/inventario al reactivar el mod).
                if (gone(inst) && host.orphanize?.(inst.uid))
                    changed = true
            }
            try {
                for (const rec of host.inactiveLists?.().suspended ?? []) {
                    if (gone(rec) && host.orphanize?.(rec.uid))
                        changed = true
                }
            } catch {}
            if (changed)
                scheduleSave()
            return
        }
        // Cualquier otro evento de registro puede traer de vuelta el tipo
        // de una huérfana: rehidratar con throttle simple.
        queueRehydrate()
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
        // Etapa V §1: categorías inactivas (persistidas en el mismo v1).
        suspend: uid => {
            const rec = host.suspend?.(uid) ?? null
            if (rec)
                scheduleSave()
            return rec
        },
        activate: uid => {
            const inst = host.activate?.(uid) ?? null
            if (inst)
                scheduleSave()
            return inst
        },
        orphanize: uid => {
            const rec = host.orphanize?.(uid) ?? null
            if (rec)
                scheduleSave()
            return rec
        },
        suspendOrphan: uid => {
            const rec = host.orphanize?.(uid) ?? null
            if (rec)
                scheduleSave()
            return rec
        },
        rehydrate: () => {
            const n = host.rehydrateOrphans?.() ?? 0
            if (n)
                scheduleSave()
            return n
        },
        inactive: () => host.inactiveLists?.() ?? { suspended: [], orphans: [] },
        speciesBredAt: typeId => host.speciesBredAt(typeId),
        save,
        dispose() {
            if (saveTimer != null)
                clearTimeout(saveTimer)
            if (rehydrateTimer != null)
                clearTimeout(rehydrateTimer)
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
