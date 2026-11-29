"use strict"

// Punto de entrada único: se importa ANTES que graphics.js/game.js desde el
// HTML. Los mods se aplican al registro antes de que se creen los assets.
import { api, getRegistries } from './api.js'
import { loader, load, markReady } from './loader.js'

const bridge = {
    api,
    loader,
    ready: false,
    whenReady: null,
    errors: getRegistries().errors,
}

globalThis.__mods = bridge
document.documentElement.dataset.modsBoot = 'pending'
bridge.whenReady = load()

try {
    await bridge.whenReady
    markReady()
    bridge.ready = true
    document.documentElement.dataset.modsBoot = 'ready'
    notifyBoot()
} catch (error) {
    document.documentElement.dataset.modsBoot = 'error'
    getRegistries().errors.push({
        mod: 'boot',
        scope: 'boot',
        message: error instanceof Error ? error.message : String(error),
    })
}

function notifyBoot() {
    try {
        api.notify('game:boot', { mods: bridge })
    } catch (error) {
        getRegistries().errors.push({
            mod: 'boot',
            scope: 'game:boot',
            message: error instanceof Error ? error.message : String(error),
        })
    }
}
