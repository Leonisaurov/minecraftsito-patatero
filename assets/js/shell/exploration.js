"use strict"

/**
 * Exploración (Etapa V-C, contrato §7): marcadores persistidos en
 * `mcp.world.markers.<id>` (v1; debug/demo efímeros en memoria) y facade
 * `__game.shell.exploration` = {add, list, remove, nearestDiscovery,
 * openMap, closeMap, discoverNow, dispose}. Auto-descubrimiento por
 * sondeo acotado 1×/s: colocación de estructura o asentamiento a <20
 * teselas del jugador => marcador `auto` (aldea/estructura). Comando
 * `/mapa` abre `ui/MapView.js`.
 *
 * Aquí viven también los registros core de esta capa (decisión C):
 *  - `registerVanillaMarkerKinds()`: aldea, estructura, hogar, manual.
 *  - `registerVanillaDialogues()`: una línea por profesión (la UI de
 *    diálogo tiene además fallback contextual por estado real).
 */

import { registerDialogue, registerMarkerKind, getRegistries } from "../mods/api.js"
import { MapView } from "../ui/MapView.js"
import { readVersioned, writeVersioned, registerSchema } from "./storage.js"

export const DISCOVERY_RADIUS = 20

let kindsRegistered = false
export function registerVanillaMarkerKinds() {
    if (kindsRegistered)
        return true
    kindsRegistered = true
    const reg = getRegistries()
    const kinds = [
        { id: 'aldea', name: 'Aldea', color: '#ffd75e' },
        { id: 'estructura', name: 'Estructura', color: '#7db3c9' },
        { id: 'hogar', name: 'Hogar', color: '#8fce6e' },
        { id: 'manual', name: 'Marcador', color: '#f2a65a' },
    ]
    for (const k of kinds)
        if (!reg?.markerKinds?.[k.id])
            registerMarkerKind(k)
    return true
}

let dialoguesRegistered = false
/** Diálogos vanilla por profesión (`registerDialogue` core, especie patatero). */
export function registerVanillaDialogues() {
    if (dialoguesRegistered)
        return true
    dialoguesRegistered = true
    const reg = getRegistries()
    const lines = {
        vecino: [
            'Buenas. Hace sol sobre el surco y la aldea parece tranquila.',
            'Mi casa está aquí al lado; si buscas cama, la mía tiene sitio.',
            'Los patateros de por aquí nos conocemos casi todos.',
        ],
        agricultor: [
            'El trigo maduro huele a horno. Cuatro granos buenos hacen una empanadilla.',
            'Siembro en el surco labrado y recojo solo lo maduro, fase cuatro.',
            'Un poco de agua en un extremo y el campo entero respira.',
        ],
        minero: [
            'En la mina vieja quedan vetas de carbono y cobre para rato.',
            'El pico canta distinto cuando la piedra esconde mena.',
            'Con tres trozos de carbón ya tienes una ficha en el pueblo.',
        ],
        herrero: [
            'El yunque no perdona: golpe seguro, hierro seguro.',
            'Trae cobre y carbón; de ahí salen herramientas de verdad.',
            'Hoy la fragua huele a tormenta y a trabajo bien hecho.',
        ],
        comerciante: [
            'Tengo fichas, comida y alguna herramienta, a precio justo.',
            'Seis papas por una ficha: esa es mi oferta de siempre.',
            'Si traes empanadillas, pago el doble que nadie.',
        ],
        transportista: [
            'Voy y vengo con el morral lleno; dime qué cofre necesita qué.',
            'El camino entre almacenes ya me lo sé de memoria.',
            'Cargar a tiempo vale más que cargar mucho.',
        ],
    }
    for (const [profession, profLines] of Object.entries(lines)) {
        const id = `dialogo-${profession}`
        if (!reg?.dialogues?.[id])
            registerDialogue({
                id, profession, species: 'patatero',
                lines: profLines,
                topics: ['trabajo', 'aldea'],
            })
    }
    if (!reg?.dialogues?.['dialogo-patatero'])
        registerDialogue({
            id: 'dialogo-patatero', species: 'patatero',
            lines: ['Soy patatero, como tú ves. Buenas tardes.'],
        })
    return true
}

export function installExploration({
    map = null, player = null, world = null, worldId = null,
    overlay = null, structures = null, settlements = null,
} = {}) {
    const shellNow = () => { try { return globalThis.__game?.shell ?? null } catch { return null } }
    const existing = shellNow()?.exploration
    if (existing && typeof existing.dispose === 'function')
        return existing
    if (!map || !player)
        return { dispose() {}, add: () => null, list: () => [], remove: () => false, nearestDiscovery: () => null }

    registerVanillaMarkerKinds()
    registerVanillaDialogues()

    const persist = typeof worldId === 'string' && worldId !== '' &&
        worldId !== 'debug' && !worldId.startsWith('demo-')
    const key = persist ? `mcp.world.markers.${worldId}` : null

    const markers = []
    const byId = new globalThis.Map()
    let saveTimer = null

    const save = () => {
        if (!persist)
            return false
        saveTimer = null
        return writeVersioned(key, 1, { markers, savedAt: Date.now() })
    }
    const scheduleSave = () => {
        if (!persist || saveTimer != null)
            return
        saveTimer = setTimeout(save, 700)
    }
    if (persist && key) {
        registerSchema(key, {
            version: 1,
            migrations: { 0: d => d && typeof d === 'object' ? d : { markers: [] } },
            validate: v => v && typeof v === 'object' ? null : new Error('marcadores inválidos'),
        })
        const loaded = readVersioned(key)
        const saved = loaded.status !== 'future' ? loaded.value : null
        for (const m of saved?.markers ?? []) {
            if (m && typeof m === 'object' && m.id && !byId.has(m.id)) {
                markers.push(m)
                byId.set(m.id, m)
            }
        }
    }

    const structuresFacade = () => {
        try { return structures ?? shellNow()?.structures ?? null } catch { return null }
    }
    const settlementsFacade = () => {
        try { return settlements ?? shellNow()?.settlements ?? null } catch { return null }
    }
    const playerPos = () => ({
        x: Number(player.position?.x) || 0,
        y: Number(player.position?.y) || 0,
    })

    /**
     * Añade (o devuelve el ya existente) un marcador. Dedup: mismo
     * `sourceId` (colocación/asentamiento origen) o misma kind a <=2
     * teselas. Devuelve el marcador guardado.
     */
    const add = ({ kind = 'manual', name = '', x = 0, y = 0, auto = false, sourceId = null } = {}) => {
        const xi = Math.round(Number(x)), yi = Math.round(Number(y))
        if (!Number.isFinite(xi) || !Number.isFinite(yi))
            return null
        if (sourceId) {
            const found = markers.find(m => m.sourceId === sourceId)
            if (found)
                return found
        }
        const near = markers.find(m => m.kind === kind &&
            Math.abs(m.x - xi) <= 2 && Math.abs(m.y - yi) <= 2)
        if (near)
            return near
        const marker = {
            id: sourceId ?? `${kind}@${xi},${yi}`,
            kind: String(kind), name: String(name || kind),
            x: xi, y: yi, auto: auto === true,
            ...(sourceId ? { sourceId } : {}),
            createdAt: Date.now(),
        }
        markers.push(marker)
        byId.set(marker.id, marker)
        scheduleSave()
        mapView?.refresh?.()
        return marker
    }
    const remove = id => {
        const i = markers.findIndex(m => m.id === id)
        if (i < 0)
            return false
        markers.splice(i, 1)
        byId.delete(id)
        scheduleSave()
        mapView?.refresh?.()
        return true
    }
    const list = () => markers.map(m => ({ ...m }))
    /** Marcador auto más cercano (o el más cercano si no hay autos). */
    const nearestDiscovery = (x, y) => {
        const px = Number(x ?? playerPos().x), py = Number(y ?? playerPos().y)
        let best = null
        for (const m of markers) {
            const d = Math.hypot(m.x - px, m.y - py)
            const better = !best ||
                (m.auto && !best.marker.auto) ||
                (m.auto === best.marker.auto && d < best.distance)
            if (better)
                best = { marker: { ...m }, distance: d }
        }
        return best
    }

    // ---- mapa (/mapa) -------------------------------------------------------
    let mapView = null
    const ensureMapView = () => {
        if (mapView)
            return mapView
        const ov = overlay ?? shellNow()?.overlay ?? null
        if (!ov || typeof ov.add !== 'function')
            return null
        mapView = new MapView({ map, player, markers: () => list() })
        ov.add(mapView)
        return mapView
    }
    const openMap = () => {
        const view = ensureMapView()
        if (!view)
            return false
        view.resize()
        view.open()
        try { (overlay ?? shellNow()?.overlay)?.invalidate?.() } catch {}
        return true
    }
    const closeMap = () => {
        mapView?.hide?.()
        try { (overlay ?? shellNow()?.overlay)?.invalidate?.() } catch {}
        return true
    }

    // ---- auto-descubrimiento acotado ----------------------------------------
    const discoverNow = () => {
        const { x: px, y: py } = playerPos()
        const found = []
        try {
            const sf = structuresFacade()
            const placements = typeof sf?.list === 'function' ? sf.list() : []
            for (const p of placements ?? []) {
                if (!p || p.skipped || !p.built)
                    continue
                if (Math.hypot(p.x - px, p.y - py) > DISCOVERY_RADIUS)
                    continue
                const kind = String(p.structId ?? '').startsWith('aldea') ? 'aldea' : 'estructura'
                const m = add({
                    kind, name: p.name ?? p.structId ?? 'Estructura',
                    x: p.x, y: p.y, auto: true, sourceId: `place:${p.id}`,
                })
                if (m)
                    found.push(m)
            }
        } catch {}
        try {
            const ef = settlementsFacade()
            const all = typeof ef?.list === 'function' ? ef.list() : []
            for (const s of all ?? []) {
                if (!s)
                    continue
                const sx = Number(s.x), sy = Number(s.y)
                if (!Number.isFinite(sx) || !Number.isFinite(sy))
                    continue
                if (Math.hypot(sx - px, sy - py) > DISCOVERY_RADIUS)
                    continue
                const m = add({
                    kind: 'aldea', name: s.name ?? 'Aldea',
                    x: sx, y: sy, auto: true, sourceId: `settlement:${s.id ?? s.name}`,
                })
                if (m)
                    found.push(m)
            }
        } catch {}
        return found
    }
    const timer = setInterval(() => { try { discoverNow() } catch {} }, 1000)
    try { timer?.unref?.() } catch {}

    // ---- comando /mapa --------------------------------------------------------
    let commandRegistered = false
    const registerMapCommand = () => {
        if (commandRegistered)
            return
        commandRegistered = true
        const spec = {
            run: () => (openMap() ? 'Mapa abierto.' : 'No se pudo abrir el mapa.'),
            usage: '/mapa',
            description: 'Abre el mapa de exploración.',
            args: [],
        }
        try {
            const cmds = globalThis.__commands ?? shellNow()?.commands ?? null
            if (typeof cmds?.registerCommand === 'function') {
                cmds.registerCommand('mapa', spec)
                return
            }
        } catch {}
        // Sin facade de consola todavía: el registro de mods bridgea a la
        // consola cuando se instala (patrón shell/commands).
        try { registerCommandViaApi('mapa', spec) } catch {}
    }
    const registerCommandViaApi = (name, spec) => {
        // Import diferido vía el registro: registerCommand de mods/api se
        // re-exporta ahí; shell/commands lo puentea a la consola.
        import('../mods/api.js')
            .then(m => m.registerCommand?.(name, spec))
            .catch(() => {})
    }
    registerMapCommand()

    const facade = {
        installed: true,
        add, list, remove, nearestDiscovery,
        openMap, closeMap,
        get mapView() { return mapView },
        discoverNow,
        save,
        dispose() {
            clearInterval(timer)
            if (saveTimer != null)
                clearTimeout(saveTimer)
            save()
            try {
                const ov = overlay ?? shellNow()?.overlay
                if (ov && mapView)
                    ov.views = (ov.views ?? []).filter(v => v !== mapView)
                mapView?.dispose?.()
            } catch {}
            mapView = null
            const sh = shellNow()
            if (sh && sh.exploration === facade)
                delete sh.exploration
        },
    }
    try {
        const sh = shellNow()
        if (sh && typeof sh === 'object' && !sh.exploration)
            sh.exploration = facade
    } catch {}
    return facade
}

export default installExploration
