"use strict"

/**
 * Dueño único de los globales de depuración / verificación del juego.
 *
 * Contrato de los aliases (todos se definen AQUÍ, una sola vez):
 *  - `__game`: hook de depuración de game.js. `snapshot()` y `debug()` solo
 *    leen; `solid()/place()/setSolid()` son acciones de depuración. NO es la
 *    facade viva: su propiedad `shell` es el slot que installShell rellena.
 *  - `__game.shell`: facade viva del shell (installed, commands, overlay,
 *    openConsole/closeConsole, dispose...). Se publica EN el slot del hook,
 *    nunca sustituyendo `__game` ni su contrato de depuración.
 *  - `__uiPort`: superficie de depuración del menú (solo verificación).
 *  - `__world`, `__worlds`, `__settings`, `__edits`, `__mods`, `__commands`:
 *    facadas vivas usadas por los arneses CDP. `mods/boot.js` publica `__mods`
 *    antes de que este módulo se evalúe y `shell/console.js` publica
 *    `__commands`; ambas escrituras pasan por el setter de aquí, así que el
 *    punto de definición sigue siendo único.
 *
 * publishGlobals(values, owner) registra qué dueño publicó cada alias;
 * lookup(name) lee sin crear nada; clearGlobals(owner) retira SOLO los aliases
 * publicados por ese dueño. El dueño del hook de depuración nunca se limpia al
 * disponer el shell: clearGlobals(facade) sólo vacía el slot `shell`.
 */

// Dueño implícito de las escrituras externas documentadas (boot.js, console.js).
const EXTERNAL = Symbol('mcp.globals.external')

const ALIASES = Object.freeze([
    '__game', '__world', '__worlds', '__settings', '__edits', '__mods',
    '__commands', '__uiPort',
])

const store = Object.create(null)
const ownersByAlias = new Map(ALIASES.concat('__game.shell').map(name => [name, new Set()]))
const aliasesByOwner = new Map()

const accessors = Object.create(null)
for (const name of ALIASES) {
    accessors[name] = {
        get: () => lookup(name),
        set: value => {
            store[name] = value
            remember(EXTERNAL, name)
        },
    }
}

const isOurAccessor = (name, descriptor) =>
    !!descriptor && descriptor.get === accessors[name].get && descriptor.set === accessors[name].set

function remember(owner, name) {
    ownersByAlias.get(name).add(owner)
    const names = aliasesByOwner.get(owner) ?? new Set()
    names.add(name)
    aliasesByOwner.set(owner, names)
}

/** Define (o redefine) el accessor: aquí está el único punto de definición. */
function defineAlias(name) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
    if (descriptor && !isOurAccessor(name, descriptor)) {
        // boot.js ya publicó __mods antes de que este módulo se evaluara.
        store[name] = descriptor.value
        remember(EXTERNAL, name)
    }
    Object.defineProperty(globalThis, name, {
        configurable: true,
        enumerable: true,
        get: accessors[name].get,
        set: accessors[name].set,
    })
}

/** Recupera el accessor si alguien borró la propiedad (console.js en dispose). */
function syncAlias(name) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
    if (!descriptor) {
        delete store[name]
        defineAlias(name)
    } else if (!isOurAccessor(name, descriptor)) {
        defineAlias(name)
    }
}

for (const name of ALIASES)
    defineAlias(name)

export function lookup(name) {
    if (name === '__game.shell')
        return store.__game && typeof store.__game === 'object' ? store.__game.shell ?? null : null
    if (!ALIASES.includes(name))
        return undefined
    syncAlias(name)
    return name in store ? store[name] : undefined
}

/** Publica aliases a nombre de `owner`; devuelve una copia de lo publicado. */
export function publishGlobals(values = {}, owner = EXTERNAL) {
    const published = {}
    for (const [name, value] of Object.entries(values)) {
        if (name === '__game.shell') {
            const hook = store.__game
            if (hook && typeof hook === 'object')
                hook.shell = value
            else
                store['__game.shell'] = value // el hook aún no se ha publicado
            remember(owner, name)
            published[name] = value
            continue
        }
        if (!ALIASES.includes(name))
            throw new TypeError(`publishGlobals: alias desconocido ${name}`)
        syncAlias(name)
        store[name] = value
        if (name === '__game' && '__game.shell' in store && value && typeof value === 'object') {
            value.shell = store['__game.shell']
            delete store['__game.shell']
        }
        remember(owner, name)
        published[name] = value
    }
    return Object.freeze(published)
}

/** Limpia únicamente los aliases publicados por `owner`. */
export function clearGlobals(owner = EXTERNAL) {
    const names = aliasesByOwner.get(owner) ?? new Set()
    for (const name of names) {
        const owners = ownersByAlias.get(name)
        owners?.delete(owner)
        if (owners?.size)
            continue
        if (name === '__game.shell') {
            const hook = store.__game
            if (hook && typeof hook === 'object' && hook.shell != null)
                hook.shell = null // sólo el slot publicado por el shell
        } else {
            delete store[name]
        }
    }
    aliasesByOwner.delete(owner)
    for (const name of ALIASES)
        syncAlias(name)
    return [...names]
}

export default { publishGlobals, lookup, clearGlobals }
