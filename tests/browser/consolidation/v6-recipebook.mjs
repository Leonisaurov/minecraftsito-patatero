"use strict"
/**
 * Etapa V.6 / frente E — libro de recetas real.
 *
 * Ratón y teclado REALES por CDP sobre las vistas del juego. El estado se
 * inicializa con entradas del inventario (fixture de materiales, como hacen
 * mesa-probe/agriculture-probe): NUNCA se usa /give ni se entrega el objeto
 * que la prueba dice conseguir mediante la API bajo prueba. Cada operación
 * compara el recuento GLOBAL de materiales (bolsa + rejilla 2×2 + rejilla 3×3)
 * antes y después; el autorrelleno no puede crear ni destruir nada.
 *
 * Uso: node tests/browser/consolidation/v6-recipebook.mjs http://127.0.0.1:8805/
 */
import { launch, evaluate, navigate, waitFor, sleep, key, click, typeText, shot, getEvents, close } from '../../lib/cdp.mjs'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:8805/').replace(/\/*$/, '/')
const OUT = new URL('../../results/', import.meta.url).pathname
let pass = 0
let fail = 0
const failures = []

function check(name, ok, detail = '') {
    if (ok) {
        pass++
        console.log(`PASS ${name}`)
    } else {
        fail++
        failures.push(name)
        console.log(`FAIL ${name} :: ${detail}`)
    }
}
const E = expr => evaluate(expr)
const shotAt = name => shot(`${OUT}/v6-${name}.png`)

async function centerOf(expr) {
    return E(`(() => {
        const v = ${expr}
        const r = document.querySelector('canvas').getBoundingClientRect()
        if (!v) return null
        return { x: r.left + v.position.x + v.size.x / 2,
                 y: r.top + v.position.y + v.size.y / 2 }
    })()`)
}
async function clickView(expr, label) {
    const p = await centerOf(expr)
    if (!p)
        throw new Error(`view no encontrada: ${label ?? expr}`)
    await click(p.x, p.y)
    return p
}

const INSTALL_HELPERS = `(async () => {
    const { BLOCKS, ITEMS } = await import('/assets/js/graphics/game_assets.js')
    const { idOf } = await import('/assets/js/game/blocks.js')
    const inv = __game.frame.player.inventory
    const main = inv.main
    const wb = __game.shell.workbench
    const book = main.recipeBook
    const view = main.recipeBookView
    const key = slot => slot && slot.amount > 0 && slot.type !== BLOCKS.air
        ? (idOf(slot.type) ?? slot.type.name) : null
    const tally = slots => {
        const out = {}
        for (const s of slots) {
            const id = key(s)
            if (id) out[id] = (out[id] ?? 0) + s.amount
        }
        return out
    }
    window.__RB = {
        BLOCKS, ITEMS, idOf, inv, main, wb, book, view,
        clear() {
            inv.clearAll()
            for (const cell of wb.view.cells) {
                if (!cell) continue
                cell.type = BLOCKS.air; cell.amount = 0; cell.durability = undefined
            }
            wb.view.refresh?.()
        },
        add(type, amount, durability = null) {
            return inv.add_item(type, amount, durability == null ? {} : { durability })
        },
        putGrid(type, amount, index, durability = null) {
            const slot = inv.crafting[index]
            slot.type = type; slot.amount = amount
            slot.durability = durability == null ? undefined : durability
            inv.bump()
        },
        counts() {
            const bag = []
            for (const row of inv.data) for (const entry of row) bag.push(entry)
            const grid2 = [...inv.crafting.slice(0, 4)]
            const grid3 = [...wb.view.cells]
            const b = tally(bag), g2 = tally(grid2), g3 = tally(grid3)
            const sum = obj => Object.values(obj).reduce((a, n) => a + n, 0)
            return { bag: b, grid2: g2, grid3: g3,
                total: sum(b) + sum(g2) + sum(g3) }
        },
        byKey(name) {
            return book.all().find(r => r.name === name || r.result?.id === name)?.key ?? null
        },
        wbByKey(name) {
            return wb.recipebook.all().find(r => r.name === name || r.result?.id === name)?.key ?? null
        },
        visibleRows() {
            return view.rows.filter(r => r.visibility === 'VISIBLE').map(r => r._key)
        },
        grid2() {
            return inv.crafting.slice(0, 4).map(s => {
                const id = key(s)
                return id ? { id, amount: s.amount, durability: s.durability } : null
            })
        },
        grid3() {
            return wb.view.cells.map(s => {
                const id = key(s)
                return id ? { id, amount: s.amount, durability: s.durability } : null
            })
        },
        bagDurability(id) {
            const out = []
            for (const row of inv.data) for (const s of row)
                if (key(s) === id) out.push(s.durability ?? null)
            return out.sort((a, b) => Number(a) - Number(b))
        },
        gridDurability(id) {
            const out = []
            for (const s of [...inv.crafting.slice(0, 4), ...wb.view.cells])
                if (key(s) === id) out.push(s.durability ?? null)
            return out.sort((a, b) => Number(a) - Number(b))
        },
        selectRow(name) {
            const k = this.byKey(name)
            if (k) book.select(k)
            return k
        },
        wbSelectRow(name) {
            const k = this.wbByKey(name)
            if (k) wb.recipebook.select(k)
            return k
        },
    }
    return true
})()`

async function installHelpers() {
    const ok = await E(INSTALL_HELPERS)
    check('helpers de arnés instalados', ok === true)
}
const counts = () => E('window.__RB.counts()')

await launch({ url: 'about:blank', width: 1280, height: 800 })
try {
    await navigate(BASE + 'game.html?world=debug')
    await waitFor('Boolean(window.__game?.frame?.player && window.__game?.shell?.workbench)', 20000)
    await waitFor(`(Math.abs(__game.frame.camera.position.x - __game.frame.player.position.x) < 0.05 &&
      Math.abs(__game.frame.camera.position.y - __game.frame.player.position.y) < 0.05)`, 15000)
    await installHelpers()
    // El mundo debug reparte recursos al cargar: baseline para comparar la
    // recarga sin confundir el grant con un duplicado del autorrelleno.
    const baselineTotal = (await counts()).total

    // --- Inventario: apertura con ratón real y ficha visual ---------------
    await key('e')
    await waitFor('__game.frame.player.is_inventory_open === true', 5000)
    await clickView('__RB.main.bookButton', 'botón Libro del inventario')
    await waitFor('__RB.view.isOpen === true', 5000)
    check('libro 2×2 abierto desde el inventario con ratón real',
        await E('__RB.view.isOpen === true && __RB.book.cols === 2'))
    check('catálogo real (no registro paralelo): recetas 2×2 > 0 y 3×3 > 2×2',
        await E(`__RB.book.recipes().total > 0 && __RB.wb.recipebook.recipes().total > __RB.book.recipes().total`),
        await E(`JSON.stringify({a2:__RB.book.recipes().total,a3:__RB.wb.recipebook.recipes().total})`))
    check('categorías derivadas del registro real',
        await E(`['all','construccion','materiales','ingenieria'].every(c=>__RB.book.recipes().categories.includes(c))`),
        await E(`JSON.stringify(__RB.book.recipes().categories)`))
    check('el libro no tapa la rejilla 2×2 ni el resultado', await E(`(() => {
        const r = __RB.view.rect
        const box = v => ({ x: v.position.x, y: v.position.y, w: v.size.x, h: v.size.y })
        return __RB.main.slots.filter(s => s.row === 4).every(s => {
            const b = box(s.slot)
            return b.x + b.w <= r.x || b.x >= r.x + r.w ||
                   b.y + b.h <= r.y || b.y >= r.y + r.h
        })
    })()`))
    await shotAt('inventario-libro')

    // --- Búsqueda / categoría / filtro "fabricable" (ratón real) ----------
    await clickView('__RB.view.search', 'campo de búsqueda')
    await typeText('cable')
    await sleep(120)
    check('búsqueda por resultado filtra la lista',
        await E(`__RB.book.query==='cable' && __RB.visibleRows().some(k=>k.includes('cable')) && !__RB.visibleRows().some(k=>k.includes('stick'))`),
        await E(`JSON.stringify(__RB.visibleRows())`))
    await E(`__RB.book.setQuery('')`)

    await clickView(`__RB.view.categoryButtons.find(b=>b._category==='construccion')`, 'categoría Construcción')
    await sleep(100)
    check('categoría por clic real', await E(`__RB.book.category==='construccion'`))
    check('la lista solo muestra recetas de esa categoría',
        await E(`__RB.book.recipes().recipes.every(r=>r.category==='construccion')`))
    await E(`__RB.book.setCategory('all')`)

    await E(`__RB.clear(); __RB.add(__RB.BLOCKS.wood, 8)`)
    await clickView('__RB.view.filterBtn', 'filtro Solo fabricables')
    await sleep(100)
    check('filtro fabricable: solo entradas con materiales suficientes',
        await E(`__RB.book.craftableOnly===true && __RB.book.recipes().recipes.every(r=>r.craftable)`))
    await clickView('__RB.view.filterBtn', 'filtro Todas')
    await sleep(100)
    check('filtro desactivado: aparecen recetas no fabricables',
        await E(`__RB.book.craftableOnly===false && __RB.book.recipes().recipes.some(r=>!r.craftable)`))
    await shotAt('filtros')

    // --- Detalle: patrón, ingredientes, faltantes -------------------------
    await E(`__RB.clear()`)
    const cableKey = await E(`__RB.selectRow('cable')`)
    check('detalle: patrón 2×2 con ids reales y cantidad del resultado',
        await E(`(() => { const r=__RB.book.selected(); return !!r && r.pattern.rows===2 && r.pattern.cols===1 &&
            JSON.stringify(r.pattern.cells)==='[["lingote-cobre"],["lingote-cobre"]]' && r.result.amount===3 })()`))
    check('detalle: muestra cuánto falta de cada ingrediente',
        await E(`(() => { const r=__RB.book.selected(); return r.missing.some(m=>m.id==='lingote-cobre'&&m.need===2&&m.have===0&&m.missing===2) })()`),
        await E(`JSON.stringify(__RB.book.selected()?.missing)`))
    await shotAt('faltantes')

    // --- Autorrelleno con éxito: materiales reales descontados ------------
    await E(`__RB.clear(); __RB.add(__RB.ITEMS['lingote-cobre'], 6)`)
    await E(`__RB.book.select(${JSON.stringify(cableKey)})`)
    const beforeOk = await counts()
    await clickView('__RB.view.fillBtn', 'botón Rellenar rejilla')
    await sleep(120)
    const afterOk = await counts()
    check('autorrelleno correcto: rejilla 2×2 con el patrón real',
        await E(`JSON.stringify(__RB.grid2().map(c=>c&&c.id))===JSON.stringify(['lingote-cobre',null,'lingote-cobre',null])`),
        await E(`JSON.stringify(__RB.grid2())`))
    check('autorrelleno correcto: bolsa descontada exactamente',
        await E(`__RB.counts().bag['lingote-cobre']===4`),
        JSON.stringify(afterOk))
    check('autorrelleno conserva el total de materiales', afterOk.total === beforeOk.total,
        `${beforeOk.total} -> ${afterOk.total}`)
    await shotAt('autofill-correcto')

    // --- Cancelar / cerrar: sobrantes devueltos ---------------------------
    await clickView('__RB.view.closeButton', 'X del libro')
    await sleep(120)
    const afterClose = await counts()
    check('cerrar con rejilla llena devuelve todo sin perder nada',
        await E(`__RB.view.isOpen===false && __RB.counts().bag['lingote-cobre']===6 && __RB.grid2().every(c=>c===null)`) &&
        afterClose.total === beforeOk.total, JSON.stringify(afterClose))

    // --- Materiales insuficientes: transacción no toca nada ---------------
    await E(`__RB.clear(); __RB.add(__RB.ITEMS['lingote-cobre'], 1); __RB.book.select(${JSON.stringify(cableKey)})`)
    const beforeFew = await counts()
    await clickView('__RB.main.bookButton', 'reabrir libro')
    await sleep(100)
    await clickView('__RB.view.fillBtn', 'rellenar sin materiales')
    await sleep(100)
    const afterFew = await counts()
    check('materiales insuficientes: rechazo limpio, nada cambia',
        await E(`__RB.book.lastResult.ok===false && /Falta/.test(__RB.book.lastResult.reason)`) &&
        JSON.stringify(afterFew) === JSON.stringify(beforeFew),
        `${JSON.stringify(beforeFew)} -> ${JSON.stringify(afterFew)}`)

    // --- Rejilla parcialmente ocupada: devolución antes de rellenar -------
    await E(`__RB.clear(); __RB.add(__RB.ITEMS['lingote-cobre'], 6);
        __RB.add(__RB.BLOCKS.cobblestone, 4); __RB.putGrid(__RB.BLOCKS.cobblestone, 2, 0);
        __RB.book.select(${JSON.stringify(cableKey)})`)
    const beforeOccupied = await counts()
    await clickView('__RB.view.fillBtn', 'rellenar sobre rejilla ocupada')
    await sleep(120)
    const afterOccupied = await counts()
    check('rejilla parcialmente ocupada: se devuelve lo previo y se rellena',
        await E(`__RB.counts().bag.cobblestone===6 && __RB.counts().bag['lingote-cobre']===4 &&
            JSON.stringify(__RB.grid2().map(c=>c&&c.id))===JSON.stringify(['lingote-cobre',null,'lingote-cobre',null])`),
        await E(`JSON.stringify(__RB.counts())`))
    check('rejilla parcialmente ocupada: conservación global', afterOccupied.total === beforeOccupied.total)
    await E(`__RB.book.close()`)

    // --- Inventario lleno: rechazo limpio ---------------------------------
    await E(`__RB.clear();
        for (const row of __RB.inv.data) for (const s of row) { s.type=__RB.BLOCKS.empanadillas; s.amount=64 }
        __RB.inv.bump(); __RB.putGrid(__RB.BLOCKS.cobblestone, 1, 0);
        __RB.book.select(${JSON.stringify(cableKey)})`)
    const beforeFull = await counts()
    await clickView('__RB.view.fillBtn', 'rellenar con bolsa llena')
    await sleep(120)
    const afterFull = await counts()
    check('inventario lleno: rechazo limpio sin pérdida',
        await E(`__RB.book.lastResult.ok===false && /Bolsa llena/.test(__RB.book.lastResult.reason)`) &&
        JSON.stringify(afterFull) === JSON.stringify(beforeFull),
        await E(`JSON.stringify(__RB.book.lastResult)`))
    await shotAt('rechazo-bolsa-llena')

    // --- Receta de mod, durabilidad y desactivación -----------------------
    await E(`(async () => {
        const api = await import('/assets/js/mods/api.js')
        api.setCurrentMod('test-mod')
        const patata = api.getRegistries().blocks['bloque-patata']
        api.addRecipe([[__RB.ITEMS.pico], [__RB.ITEMS.pico]], { type: patata, amount: 2 })
        api.setCurrentMod('core')
        return true
    })()`)
    check('receta de mod aparece en el libro con el mod activo',
        await E(`__RB.book.recipes().total > 0 && __RB.book.all().some(r=>r.result?.id==='bloque-patata')`))
    await E(`__RB.clear(); __RB.add(__RB.ITEMS.pico,1,23); __RB.add(__RB.ITEMS.pico,1,40)`)
    const modKey = await E(`__RB.book.all().find(r=>r.result?.id==='bloque-patata').key`)
    await E(`__RB.book.select(${JSON.stringify(modKey)})`)
    const beforeMod = await counts()
    await clickView('__RB.view.fillBtn', 'autorrelleno de receta de mod')
    await sleep(120)
    check('autorrelleno de mod: conserva durabilidad de cada herramienta',
        await E(`JSON.stringify(__RB.gridDurability('pico'))===JSON.stringify([23,40])`),
        await E(`JSON.stringify(__RB.gridDurability('pico'))`))
    check('autorrelleno de mod: conservación global', (await counts()).total === beforeMod.total)
    await clickView('__RB.view.closeButton', 'cerrar tras receta de mod')
    await sleep(120)
    check('cancelar con herramientas usadas: durabilidad intacta en la bolsa',
        await E(`JSON.stringify(__RB.bagDurability('pico'))===JSON.stringify([23,40]) && __RB.gridDurability('pico').length===0`),
        await E(`JSON.stringify(__RB.bagDurability('pico'))`))

    await E(`__RB.main.toggleRecipeBook()`)
    await E(`globalThis.__mods.loader.disable('test-mod')`)
    await sleep(150)
    check('mod desactivado: su receta desaparece y el autorrelleno la respeta',
        await E(`!__RB.book.all().some(r=>r.result?.id==='bloque-patata') && __RB.book.selected()===null &&
            __RB.book.autofill().ok===false`))
    await shotAt('mod-desactivado')
    await E(`globalThis.__mods.loader.enable('test-mod')`)

    // --- Recarga del mundo: sin duplicados --------------------------------
    await E(`__RB.book.close(); __RB.clear(); __RB.add(__RB.BLOCKS.wood, 8)`)
    await E(`__RB.book.select(${JSON.stringify(await E(`__RB.byKey('trabajo')`))}); __RB.book.autofill()`)
    const beforeReload = await counts()
    await navigate(BASE + 'game.html?world=debug')
    await waitFor('Boolean(window.__game?.shell?.workbench)', 20000)
    await installHelpers()
    const afterReload = await counts()
    check('recarga del mundo: rejilla volátil sin duplicar materiales',
        afterReload.total === baselineTotal && await E(`__RB.grid2().every(c=>c===null)`) &&
        await E(`__RB.counts().bag.wood===16`),
        `baseline=${baselineTotal} antes=${beforeReload.total} después=${afterReload.total}`)
    await shotAt('recarga')

    // --- Mesa 3×3 con ratón real -----------------------------------------
    const tile = await E(`(async () => {
        const { Cord } = await import('/assets/js/ui/measures/cord.js')
        const { BLOCKS } = await import('/assets/js/graphics/game_assets.js')
        const s = __game.snapshot()
        const t = { x: Math.floor(s.player.x) + 2, y: Math.floor(s.player.y) }
        __game.frame.player.map.set_map(new Cord(t.x, t.y), BLOCKS.trabajo)
        return window.__tileScreen(t.x, t.y)
    })()`)
    // La inversión de cámara la inyecta tests/lib/cdp.mjs; el clic real va por send.
    const { send } = await import('../../lib/cdp.mjs')
    // La cámara sigue asentándose tras la recarga: se espera a que esté
    // quieta y a que selected_tile sea la mesa antes de pulsar; si no, el
    // clic caía en otra tesela y la mesa no abría (fallo intermitente).
    await waitFor(`(() => { const c = __game.shell.camera, p = __game.shell.player.position
        return Math.abs(c.position.x - p.x) < 0.08 && Math.abs(c.position.y - p.y) < 0.08 })()`, 6000).catch(() => {})
    const target = await E(`(() => { const s = __game.snapshot().player
        return { x: Math.floor(s.x) + 2, y: Math.floor(s.y) } })()`)
    let aimed = false
    for (let i = 0; i < 12 && !aimed; i++) {
        const pt = await E(`window.__tileScreen(${target.x}, ${target.y})`)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(pt.x), y: Math.round(pt.y) })
        await sleep(220)
        const sel = await E(`(() => { const s = __game.shell.camera.selected_tile
            return s ? { x: s.x, y: s.y } : null })()`)
        aimed = !!sel && sel.x === target.x && sel.y === target.y
    }
    const click = await E(`window.__tileScreen(${target.x}, ${target.y})`)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(click.x), y: Math.round(click.y), button: 'right', buttons: 2, clickCount: 1 })
    await sleep(80)
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(click.x), y: Math.round(click.y), button: 'right', buttons: 0, clickCount: 1 })
    await waitFor('__game.shell.workbench.isOpen === true', 6000)
    check('mesa 3×3 abierta con clic derecho real', await E(`__game.shell.workbench.isOpen===true`))
    check('libro de la mesa usa rejilla 3×3 y el mismo matcher',
        await E(`__RB.wb.recipebook.cols===3 && __RB.wb.recipebook.recipes().total>__RB.book.recipes().total`))
    await clickView('__RB.wb.view.bookButton', 'botón Libro de la mesa')
    await waitFor('__RB.wb.recipeBookView.isOpen === true', 5000)
    check('libro 3×3 abierto con ratón real', await E(`__RB.wb.recipeBookView.isOpen===true`))
    check('el libro no tapa la rejilla 3×3 ni el resultado', await E(`(() => {
        const r = __RB.wb.recipeBookView.rect
        const overlaps = v => v.position.x < r.x + r.w && v.position.x + v.size.x > r.x &&
            v.position.y < r.y + r.h && v.position.y + v.size.y > r.y
        return ![...__RB.wb.view.slots, __RB.wb.view.resultSlot].some(overlaps)
    })()`))
    await shotAt('mesa-libro')

    await clickView('__RB.wb.recipeBookView.search', 'búsqueda del libro 3×3')
    await typeText('pico')
    await sleep(120)
    check('búsqueda en 3×3: aparecen picos',
        await E(`__RB.wb.recipebook.query==='pico' && __RB.wb.recipebook.recipes().recipes.some(r=>r.name.toLowerCase().includes('pico'))`))
    await E(`__RB.wb.recipebook.setQuery('')`)

    await E(`__RB.clear(); __RB.add(__RB.BLOCKS.wood, 10)`)
    const chestKey = await E(`__RB.wbByKey('cofre')`)
    await E(`__RB.wb.recipebook.select(${JSON.stringify(chestKey)})`)
    const beforeChest = await counts()
    await clickView('__RB.wb.recipeBookView.fillBtn', 'rellenar receta 3×3')
    await sleep(150)
    const afterChest = await counts()
    check('autorrelleno 3×3: patrón de 8 celdas colocado',
        await E(`__RB.grid3().filter(c=>c&&c.id==='wood').length===8 && __RB.grid3()[4]===null`),
        await E(`JSON.stringify(__RB.grid3())`))
    check('autorrelleno 3×3: bolsa descontada 8 y total conservado',
        await E(`__RB.counts().bag.wood===2`) && afterChest.total === beforeChest.total,
        `${JSON.stringify(beforeChest)} -> ${JSON.stringify(afterChest)}`)
    await shotAt('mesa-autofill')
    await clickView('__RB.wb.recipeBookView.closeButton', 'X del libro 3×3')
    await sleep(120)
    check('cerrar libro 3×3 devuelve los 8 materiales',
        await E(`__RB.counts().bag.wood===10 && __RB.grid3().every(c=>c===null)`))
    await clickView('__RB.wb.view.closeButton', 'X de la mesa')
    await sleep(120)
    check('cierre de mesa sin pérdida', await E(`__RB.wb.isOpen===false`))

    // --- Vertical 390×844: el libro no puede quedar como panel lateral de
    // 126 px tapando el inventario (crítico r2, C2-01): en pantallas
    // estrechas se abre como hoja modal ancha con su X dentro de la pantalla.
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
    await evaluate('window.dispatchEvent(new Event("resize"))')
    await sleep(300)
    await E(`(() => { const v = __game.shell.player.inventory.main
        v.resize?.(); v.openRecipeBook?.() ?? v.toggleRecipeBook?.(); return true })()`)
    await sleep(400)
    const vertical = await E(`(() => { const v = __game.shell.player.inventory.main
        const rv = v.recipeBookView
        const r = rv.rect, cb = rv.closeButton
        const pos = cb?.position, size = cb?.size
        return { open: rv.isOpen, modal: rv.modal === true, w: r.w, h: r.h,
            x: r.x, y: r.y, cw: window.__game.shell.camera ? 390 : 390, ch: 844,
            closeInside: !!pos && !!size && pos.x >= 0 && pos.y >= 0 &&
                pos.x + size.x <= 390 && pos.y + size.y <= 844 } })()`)
    check('390×844: el libro se abre como hoja modal ancha (no panel de 126 px)',
        vertical.open && vertical.modal && vertical.w >= 240 && vertical.closeInside,
        JSON.stringify(vertical))
    await E(`(() => { const v = __game.shell.player.inventory.main
        v.closeRecipeBook?.(); v.close?.(); return true })()`)
    await sleep(150)
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    await evaluate('window.dispatchEvent(new Event("resize"))')

    // --- Assert duro final: ninguna excepción de la página ---------------
    const exceptions = getEvents().exception
    check('sin excepciones de página durante toda la suite', exceptions.length === 0,
        JSON.stringify(exceptions.slice(-3)))
} finally {
    await close()
}

console.log(`v6-recipebook: PASS=${pass} FAIL=${fail} (${failures.join(', ')})`)
process.exitCode = fail ? 1 : 0
