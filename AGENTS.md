# AGENTS.md — minecraftsito-patatero

Rama de trabajo: `integrate-on-remote`. Base = rewrite del usuario (`game/`, `graphics/`, `ui/`, `inputs.js`); encima se portó el shell (menú, mundos, mods, consola, táctil). Sin tests ni CI en el repo.

## Arranque

- `index.html` y `game.html` cargan `assets/js/inputs.js` como módulo y un único entry inline: `await import('/assets/js/mods/boot.js')` y después `main.js` (índice) o `game.js` (partida).
- `mods/boot.js` se importa ANTES de graphics/game: publica `window.__mods` con `whenReady`, marca `document.documentElement.dataset.modsBoot` (`pending`/`ready`/`error`) y avisa `game:boot`.
- `game.js` construye `Map`/`Player`/`World`/`Camera`, crea el hook `__game` (`snapshot`, `solid`, `place`, `setSolid`, `debug`, slot `.shell`), lo publica con `publishGlobals` y llama `await installShell(...)` ANTES de `await setUpdate(update)`.
- `main.js` monta el menú de 7 hashes: `#main`, `#play`, `#create`, `#rename`, `#options`, `#controls`, `#mods`; expone `__uiPort`. `#play` ofrece Jugar/Renombrar/Eliminar por mundo.

## Arquitectura por carpetas

- `assets/js/game/` — entidades, mapa, mundo, cámara, física, crafting, ruido. Dueño de la simulación. `utils.js` centraliza también el parseo de coordenadas (`parseCoord`, `coordKeyOf`, `COLON_COORD`/`PAREN_COORD`): única implementación compartida por `game/map.js` y `shell/edits.js` (superconjunto tolerante: espacios opcionales, `{x,y}` redondeado).
- `game/map.js` — mundo determinista por semilla (`new Map(seed, onSet)`; la semilla de `mcp.worlds.v1` llega al `Map`, fallback `sample-world`): 8 planos de ruido por capa, biomas, cuevas, menas (`empanadillas`) y árboles por coordenada, chunk-LRU 64, `spawnPoint()` con corredor despejado, `generatedEntries()` como baseline de `edits` e `isBedrock()` estructural e irrompible (`y<=0`; `/set` y `ATTACK` no lo sobrescriben).
- `assets/js/graphics/` — assets, fuentes, imagen, dibujo. Dueño de texturas y fuentes.
- `assets/js/ui/` — `View`, `ViewRoot`, `LinearLayout`, `RelativeLayout`, `TextView`, `Button`, `ImageView`, `ScrollView`, `InputView`, `ItemSlot`, `InventoryGrid`, `Color`, `measures/`. Dueño exclusivo de la UI; `game.js`/`shell` solo crean estas vistas. `InventoryGrid` es la facilidad para menús con inventario/hotbar: construye N filas + hotbar enlazadas a `inventory.revision` (icono, cantidad y selección se repintan solas; no hace falta `refresh()` manual) y se coloca con `layoutGrid(x, y, cell, stepX, stepY, gap)`. Se salta el trabajo mientras el menú está cerrado (`isVisibleInTree()`).
- `assets/js/inputs.js` — único dueño de teclado/ratón (`keys`, `mouse` relativas al canvas, `keyDown`/`keyUp`, `clearKeys`).
- `assets/js/shell/` — `worlds`, `edits`, `commands`, `console`, `controls`, `furnace`, `game-shell`, `globals`, `mods`, `storage`. Capa portada; `game-shell.js` instala todo y `globals.js` centraliza los aliases; `linkGenerator` sólo re-enlaza si el generador ACTIVO cambió (registrar el generador de un mod ya no vacía la caché de terreno). `storage.js` es el único dueño del `localStorage` (`readVersioned`/`writeVersioned`/`registerSchema`/`watchStorage` y los accesos crudos `readRaw`/`removeRaw` para dueños de formatos propios como `edits.js` y `world-store.js`); clave ausente = v0, versión futura nunca se sobrescribe, corrupción nunca se borra. `utils.js` centraliza `makeBlockToString()` (antes triplicado en `commands.js`, `edits.js` y `assets-bridge.js`).
- `assets/js/game/survival.js` — modo supervivencia: salud/hambre, daño por caída y hambre, muerte/respawn, `/gamemode`, HUD. Dueño de `mcp.world.survival.<id>` (vía `storage.js`). En creativo todo es inerte. Enganchado en `game.js` tras `world.update(dt)`; expuesto como `__game.shell.survival`.
- `assets/js/ui/SurvivalHud.js` — 10 corazones + 10 muslos en `camera.ui` (no en `overlay.views`); `click()` devuelve `false` para no robar clics.
- `assets/js/game/furnace.js` — horno VANILLA: `Furnaces` guarda un `Furnace` por coordenada (varios hornos no comparten estado). Cocción 2 `trigo-4` + 1 combustible → 1 empanadilla (`COOK_TIME` 1.2 s); `FUEL_SECONDS` da la duración por material (tronco/wood 15 s, ladder 5 s, hojas 2 s); expone `burnRatio` (llama) y `cookProgress` (flecha); tope 64 por ranura; cocina aunque el menú esté cerrado. No está en `crafting.js`: la rejilla 2×2 no cocina sin horno.
- `assets/js/ui/FurnaceView.js` — menú del horno con `InventoryGrid` (3 filas + hotbar enlazadas a `inventory.revision`), llama que se llena al encender y baja desde arriba según `burnRatio`, flecha que se rellena con `cookProgress` y aviso debajo del panel. Meter trigo/tronco no exige seleccionar el stack (busca la primera entrada válida de la bolsa), pero una fase < 4 sostenida se rechaza. `k` se acota por ancho Y alto para que la hotbar del GUI no desborde el panel en ventanas bajas.
- `assets/js/shell/furnace.js` — instala el menú en `camera.overlay`, lo abre con clic derecho sobre el bloque `horno`, actualiza `Furnaces` cada frame y se publica como `__game.shell.furnace` (`open`, `close`, `state`, `at`, `view`). Persiste por mundo en `mcp.world.furnaces.<id>` (debounce 700 ms + flush en `pagehide`/`visibilitychange`; el mundo `debug` es efímero y no se guarda) y, si el bloque deja de ser `horno`, devuelve el contenido a la bolsa y borra el estado.
- `assets/js/mods/` — `api` (registro), `loader` (catálogo), `boot` (entry), `assets-bridge`. Catálogo en `mods/mods.json` con `mods/test-mod/` (bloque `bloque-patata`, comandos `/saluda` y `/modsaludo`, generador `test-mod-plano`); el horno ya NO es un mod.
- `assets/js/game/blocks.js` define los bloques atravesables (`air`, `agua`, flores, trigo); `entity.js`/`world.js` usan `isSolidBlock()` en vez de comparar con `BLOCKS.air`, y `isSolidAt(map, x, y)` en el hot path de colisión (sin `new Cord` por test; cae a `map.get({x,y})` sólo en stubs sin `getXY`). Las escaleras siguen siendo sólidas. `map.js` genera agua en los valles y rechaza spawn sumergido; las flores bajo copa se desplazan a un vecino llano de forma determinista. En bioma `seco` reparte las cuatro fases del trigo (`trigo`, `trigo-2`, `trigo-3`, `trigo-4`) por columna y semilla; al romper la fase 4 se obtiene `trigo-4`, las inferiores no dan botín. El trigo no se come: sólo el horno lo convierte en empanadillas.
- `assets/js/shell/debug-world.js` instala el mundo efímero `?world=debug` (semilla `debug`): suelo plano, horno, muestras y materiales para probar integraciones; reparte `trigo-4` (no `trigo` verde), tronco y empanadillas. Los fixtures se colocan con origen `'mod'` (van a `cords`) para sobrevivir a un re-enlace de generador; el mundo `debug` no se persiste. `resolveWorld` no lo crea en `localStorage`.
- `assets/js/shell/creative.js` instala el menú de creativo (Ctrl+E) sobre `camera.overlay` con `ui/`; el shell lo publica como `__game.shell.creative`. Usa su PROPIO fondo `assets/images/creative-gui.png` (generado por `creative_gui()`), no `inventory.png`: paleta infinita 9×4, inventario real 3×9 + hotbar y placa con el nombre del item. El item se lleva en el cursor (`CursorSlot` sigue al ratón): clic izquierdo toma/coloca un stack de 64, clic derecho una unidad, clic fuera suelta; al cerrar se suelta lo que hubiera en el cursor. La consola consume todo el teclado (keydown y keyup) mientras está abierta.
- Física: `Entity` es el motor (sub-steps, `applyForce`, gravedad de `World`); `Player` no tiene `update` propio. El cuerpo es el rectángulo opaco de `steve.png` (`204/233` de ancho). EPS se usa sólo dentro de los `floor()`, nunca sumado a posiciones. El escalón se resuelve con `lastGroundY`/`jumpStartY` + subida gradual (`stepTargetY`/`stepVy`), conserva el impulso de salto y está limitado a un bloque por periodo aéreo (`stepUsed`). `Entity.resetStepState()` apaga esos 6 campos: lo comparten el constructor, `world.respawn()` y `/tp` (un `/tp` que olvide un campo dejaba la gravedad congelada).
- `game/map.js` hot path: chunks con clave NUMÉRICA `(cx+32768)*65536+(cy+32768)` (string fuera de rango) y celdas `lx + ly*16` (chunk = `{cx, cy, cells: Map}`); `cords` sigue string-keyed (fuente de verdad de edits.js) con un índice numérico `#cordsByNum` de backfill perezoso — `edits.reset` borra vía `map.deleteCord(x,y)` para no dejarlo viejo; `waterLevel` tiene LRU propia (`waterCache`, igual que `heightAt`); `generateXY` escribe por `#setXY(x,y,block,origin)` sin asignar `Cord` (sólo se asigna en `onSet` de orígenes player/mod; el de `generate` reutiliza un Cord scratch porque edits.js nunca retiene la referencia). `Camera.draw` salta el blit de `air` comparando por `idOf(block) !== 'air'` (no por identidad: un generador de mod puede devolver el def del registro).

## Persistencia (localStorage)

- `mcp.worlds.v1` (mundos + último mundo), `mcp.settings.v1` (`touch`: auto/on/off), `mcp.mods.v1` (estado por mod), `mcp.console.v1` (historial, máx 50), `mcp.world.edits.<id>` (delta del jugador), `mcp.world.survival.<id>` y `mcp.world.furnaces.<id>` (contenido y mecha por horno; el mundo `debug` no se guarda).
- `edits.attach(map, worldId, meta)` hidrata y observa `map.onSet` encadenando el handler anterior (sin monkey-patching de `get`/`set_map`). Orígenes: `generate`, `hydrate`, `mod` y jugador. Guarda con debounce de 1500 ms, flush en `pagehide`/`visibilitychange`; `/reset` cancela el debounce.
- `map.cords` es la fuente de verdad; el terreno generado intacto no se serializa. Límites: 10000 ediciones / 1500000 chars.

## Registros y comandos

- `mods/api.js` centraliza bloques/items/texturas/biomas/generadores/recetas/comandos/vistas/hooks. IDs `[a-z0-9-]+`; comandos y vistas del núcleo reservados. Una vista de mod que viva en `camera.overlay` debe marcarse con `view.modOwner = '<id>'`: `clearMod()` retira los listeners del mod antes de emitir `mod-disabled`, y por eso el shell (core) es quien retira y libera esas vistas al desactivar.
- `loader.js` lee `/mods/mods.json`, exige `apiVersion` 1.x, ordena por `depends`/`loadAfter`; `enable`/`disable` revierte en caliente con `clearMod`. Fallos en `getRegistries().errors`.
- Consola: backtick o `/` abre, `Esc` cierra, `Enter` ejecuta, `↑`/`↓` historial, `Tab` completa. Base: `/help ?`, `/give`, `/set`, `/tp`, `/seed`, `/world`, `/inventory i`, `/mod`, `/clear`, `/save`, `/reset`, `/confirm`, `/cancel`. `~N` = relativo; `set`/`tp`/`reset` piden `/confirm`.

## Reglas de diseño de menús (NO NEGOCIABLE)

- Un menú de Minecraft se parece a Minecraft: **cuadrícula de ranuras con iconos reales de los bloques/items** (`ImageView` con el `BLOCKS`/`ITEMS` correspondiente), no botones de texto ni formularios.
- Los menús se organizan en **secciones/pestañas con sus items** (creativo: bloques de construcción, naturales, plantas, etc.); nunca una lista plana de `TextView`/`Button` con el id escrito.
- El inventario/horno se abre con **clic derecho sobre el bloque colocado**. No se añaden comandos de consola para abrir menús: la consola es modal y no debe abrir otras ventanas encima. El clic derecho sobre el bloque debe consumirse sin colocar otro bloque.
- Las ranuras se dibujan con el mismo sistema `ui/` que el inventario (`RelativeLayout` + `ImageView` + `TextView` de cantidad) y comparten su escala; el hit-test y el dibujo usan las mismas coordenadas.
- Nada de "menú de crear" con `Button(text=id)`: eso está prohibido. Si un menú no se parece al inventario de Minecraft, no está terminado.

## Reglas de diseño

- Dueños: `ui/` para UI, `inputs.js` para teclado/ratón, `shell/globals.js` para globales (`publishGlobals`/`lookup`/`clearGlobals`: `__world`, `__worlds`, `__settings`, `__edits`, `__mods`, `__commands`, `__uiPort` y la facade en `__game.shell`; `boot.js` y `console.js` escriben a través de sus accessors), `map.onSet` para ediciones.
- Hit-test de clics: una HOJA sin `on_click` NO consume (antes sí, y obligaba al parche `position_layout.click` de camera.js, ya retirado); un layout consume si un hijo consumió o si tiene `on_click` propio; un handler EJECUTADO consume salvo `false` explícito (los slots devuelven 0 al rechazar — `insertInput` — y 0 es falsy: con `?? true` el clic caía al dim y cerraba el horno). `Button` hace su propio bounds-check. `ui/setRect.js` es la geometría absoluta compartida (inventario/horno/creativo; la variante de creativo añade `resize`).
- Menús: `game.js` oculta `player.inventory.hotbar` en cuanto `isUiBlocking()` es cierto (inventario, horno, creativo, consola) y la restaura al cerrar; cada GUI dibuja su propia fila de hotbar dentro del panel. Un menú de mod debe usar `ui/InventoryGrid` para esa fila, no copiar ranuras a mano.
- Física: lerp exponencial en `game/camera.js` (`α = 1 - e^(-dt/τ)`, τ=0.14); colisión por ejes con sub-steps en `game/world.js`; `dt = Math.min(rawDt, 0.05)` en `canvas.js`. `Camera.uiAt(click)` detecta vistas interactivas bajo el puntero (mediante `View.contains`/`screen_rect`) y `game.js` la usa para que los botones de ratón NO rompan/colocen al seleccionar la hotbar; la tecla `f` sigue atacando igual.
- Performance: `ui/TextView.js`/`ui/ImageView.js` salen después de `super.draw()` si no hay texto/imagen que pintar (evita `save`/`clip`/`fillText`/`restore` en las ranuras vacías; el guard de imagen mira `src?.img ?? src`, NO `img`); `game/blocks.js` exporta `idOf` para no duplicarlo en `survival.js`. `shell/worlds.js` cachea la lista saneada validando el string crudo (`readRaw`) — así la invalida cualquier escritura, incluso una directa de los arneses en la misma página (los eventos `storage` no se disparan ahí); `console.js` no reconstruye el log con la consola cerrada (`onLog`/`onClear` con guard `isOpen`; al abrir, `open()` ya refresca); `survival.js` rellena SIEMPRE el mismo objeto de HUD (`#hudValues`). `ui/Color.js`: hex de 4 bits lineal (`d*17`), `toHex` con padding y keywords CSS cacheadas con un probe reutilizado (los fallos NO se cachean). `mods/api.js` capsa `state.warnings` al mismo tope que errors. `ui/SurvivalHud.js` rasteriza los 3 estados de cada icono una vez en canvas offscreen (20 `drawImage`/frame en vez de ~950 `fillRect`); `game/map.js` expone `getXY(x,y)`/`generateXY(x,y)` y `game/camera.js` las usa en el bucle de terreno para no asignar ~50 `Cord`/frame. `notifyHooks` y `position_ui.set_text` se midieron por debajo del ruido: no tocar. `ui/ViewRoot.js` cachea el overlay en un canvas offscreen: `tick()` repinta sólo cuando `_dirty` y blita RECORTADO al bbox de las vistas visibles (`#visibleBounds`; sin vistas visibles no hay blit — el canvas principal se repinta entero cada frame; si una vista visible aún no tiene `screen_rect`, blit completo, si no una vista recién visible jamás llega a medirse); `canvas.js` expone `setRenderContext`/`getRenderContext` porque las vistas importan `ctx` como enlace vivo. `overlay.invalidate()` marca repintado SIN re-layout; `View.invalidatePaint()` hace lo mismo a través de los ancestros (`ViewRoot` lo sobrescribe) y `ItemSlot.resize_up()` lo usa porque su geometría ya la fija `layout()` (antes, un cambio de inventario en el horno re-colocaba el panel 74 veces: 92 ms; ahora ~2 ms y 0 re-layouts). Invalidan: `creative` (cursor y placa desde listeners `mousemove`/`pointermove`, NUNCA desde `draw()` — con `_dirty=false` no se llama y se congelaba), `furnace`/`console` (refresh) y `InputView` (valor, foco y `selectionchange` del caret). `perf-menu2.mjs`: `overlay.tick()` 11.784 ms → 0.184 ms con menú abierto.
- Sin Firebase, sin sistema `view/` anterior, sin depender del `ui.js` legacy, sin monkey-patching de `map.get`/`set_map` (ni del parche de instancia `position_layout.click` de camera.js: la semántica nueva de `View.click` lo hace innecesario), sin `tryImport` de rutas fantasma, sin `dt % 0.1`, sin worktrees sin integrar. Eliminados además `graphics/graphics.js` (duplicado legacy de `game_assets.js`, sin importadores) e `Inventory.give()` (código muerto: cero llamadores, `/give` usa `add_item`).
- Arte generado: `python3 tools/generate_graphics.py` y `python3 tools/generate_variants.py` (sin dependencias). Se eliminaron `assets/js/game/crosshair_assets.js` (duplicaba `UI_GRAPHICS.crosshair`, que `camera.js` sí usa) y `assets/js/js-cookie.js` (bundle de jsDelivr sin imports ni uso de cookies).

<!-- Etapa V.5 -->
## Vista, subsuelo y presentación (Etapa V.5)

- **Viewport**: `Camera.resize()` elige `tile_size = min(alto/5, ancho/7)` y expone `cols`, `rows`,
  `view {x,y}`, `offset {x,y}`, `tile_offset` (vertical) y `tile_offset_x` (horizontal). La vista
  LLENA la pantalla: ya no hay cuadrado central con letterbox (en 16:9 se perdía el 42 % del ancho).
  Todo dibujo en espacio de tesela usa `tile_offset_x` para x. `tileAtExact(x,y)` devuelve la
  tesela dibujada bajo el punto: `sx = (x-offset.x)/tile - tile_offset_x + position.x`,
  `sy = ceil(-(y-offset.y)/tile + tile_offset + position.y)` (el `ceil`, no `floor(+1)`, para que
  el píxel del borde superior de una tesela cuente como suyo). `tileAt` es lo mismo **con recorte
  a la caja de alcance** del jugador (`pcx±2`, `py -2.5/+3`): es una asistencia de puntería, no
  un error. Las sondas usan `window.__tileScreen(bx,by)` (inyectado por `tests/lib/cdp.mjs`);
  no repitas la fórmula a mano.
- **Traslaciones**: `camera.draw` deja el contexto en el espacio de teselas para terreno y
  entidades; `shell.particles` y `shell.lighting` aplican su PROPIO `normalize(offset, tile)`, así
  que se invocan con la transformación ya deshecha (antes se aplicaba dos veces y las partículas
  salían fuera de pantalla).
- **Subsuelo**: antes de las teselas, `camera.draw` pinta una pared de fondo (patrón de tierra
  oscurecido, creado una vez con `setTransform` a 1 tesela) desde la primera tesela sólida visible
  o la línea de superficie generada. Sin esto, túneles, cuevas y pozos mostraban el paisaje del
  fondo. No oscurece el aire abierto: la penumbra la pone `lighting` y el cielo su propio degradado.
- **Selección**: `game/mining.js:drawSelection` (trazo negro exterior + claro interior, pulso al
  cambiar de objetivo, rojo al rechazar) solo sobre bloques minables/sólidos y dentro de alcance.
  `camera.draw` ya NO dibuja el contorno histórico.
- **HUD contextual**: `camera.drawCrosshair` pinta además la acción disponible bajo la mira
  (`INTERACT_LABELS`/`ENTITY_LABELS`, alcance 3.4, throttle 120 ms, oculta bajo menús).
- **Cielo**: fondo parallax a pantalla completa con nubes, dos crestas tintadas por hora/bioma,
  estrellas y luna (`starsCanvas`/`drawMoon`, sin assets) cuando la hora es nocturna.
- **Estructuras** (`game/structures.js`): materiales con jerarquía (cimiento de piedra, pared de
  tablón/tronco, techo de hojas, postes de tronco), casa de 5 teselas de alto, mina como pozo con
  escalera de mano, ruina con perfil de derrumbe sin bloques flotantes y `clearCanopy` para que las
  copas de los árboles no atraviesen tejados.
- **Arranque**: `setUpdate()` arranca el bucle SIN esperar texturas ni fuente; el `<div id="boot-splash">`
  cubre el primer frame y se retira con `html[data-boot="ready"]`. La fuente se sirve en subconjunto
  (`assets/fonts/Caskaydia-subset.ttf`, generado por `tools/font_subset.py`) verificada por bitmap
  en `tests/font-bitmap-verify.mjs`.
- **Consola**: el wrap del registro se calcula con el ancho real del panel (`panelWidth()`), no con
  `viewport-300`; el título se acorta por debajo de 520 px.


## Verificación

- Arnés FUERA del repo: `/data/home/Develop/.tmp/menu-verify/` y `/data/home/Develop/.tmp/cam-col-verify/` (física/puntero). Servidor estático en la raíz, Chromium headless sobre `127.0.0.1`.
- Gates sobre servidor: `integration-verify.mjs` (:8765, PASS=47), `ui-port-verify.mjs` (:8768, PASS=38), `ui-layer-verify.mjs` (:8770, PASS=13), `input-design-verify.mjs` (:8771, 17/17), `furnace-sync-verify.mjs` (10/10: hotbar oculta/restaura, grid enlazado sin clics, cambio de inventario <16 ms y aislamiento del horno core al desactivar un mod), `furnace-cook-verify.mjs` (15/15: horno core, duración por material, tope 64, apertura con clic derecho, rechazo de fase < 4, llama/flecha animadas, cocción y recogida). `persist-design-verify.mjs` apunta a una ruta `file://` configurada dentro del arnés. Salidas: `resultados-*.txt`.
- Deploy: surge.sh sigue sirviendo la versión legacy; en el repo no hay herramienta de deploy.

---

## Etapa V.6 — consolidación del pulido (§1-§26)

Sin sistemas nuevos de mundo: se corrige, mide y pule. Lo que cambia de arquitectura:

- **Pistas contextuales** (`game/hints.js` reglas puras + `shell/hints.js` host + `ui/HintBanner.js`):
  banda de una línea en `camera.ui` (nunca en el overlay, nunca bloquea), 12 pistas con enfriamiento
  de 16 s y sin repetición, persistidas en `mcp.world.hints.<id>`, desactivables con
  `mcp.settings.v1.hints === false` o `__game.shell.hints.setEnabled(false)`.
  `DISPLAY`/`labelFor`/`descriptionFor` son la fuente única de nombres legibles.
- **Zoom** (`game/zoom.js` + `Camera.resize` + `inputs.js` + `shell/controls.js`):
  `tile_size = min(ancho, alto) / objetivo(eje corto)`; cinco presets (cercano, normal,
  exploración, construcción, personalizado) y escala continua [0.6, 2.2], con ajustes
  INDEPENDIENTES móvil/escritorio (`zoomModeMobile/zoomScaleMobile`, `zoomModeDesktop/zoomScaleDesktop`).
  `applyZoom()` en `game.js` tras `installShell` (sin él, `Camera.resize` corría antes de que
  existiera `__settings` y el modo guardado no se aplicaba). Gesto: pinza de 2 dedos sobre el canvas
  (congela la mira y, al levantar un dedo, el restante **recupera** el apuntado) o botones −/+.
  `tileAt*` no cambia: precisión de apuntado y alcance son invariantes al zoom.
- **Libro de recetas** (`shell/recipebook.js` + `ui/RecipeBookView.js`): lee el registro real
  (`recipesForGridSize`/`listRecipes`) y valida con `matchRecipe`. Autorrelleno transaccional
  (plan puro sobre copias + snapshot/rollback), devuelve lo que hubiera en la rejilla, conserva
  durabilidad y rechaza sin tocar nada si faltan materiales o la bolsa está llena. En inventario
  2×2 y mesa 3×3; `__game.shell.recipebook` expone el de la mesa.
- **Indicador de objetivo único** (`game/mining.js:drawSelection`): cinco estados excluyentes
  (`reject`, `invalid`, `interact`, `out-of-reach`, `valid`, `select`) con
  `camera.__selectionMode` observable para arneses. `INTERACTABLE_IDS` en `game.js` consume el clic
  derecho sobre cofre/horno/mesa/puerta/tienda/máquinas (no coloca encima) y `rightConsumedByGui`
  evita que un clic nacido en una GUI coloque al mover el puntero.
- **Arranque medido por fases**: `__bootMarks` en `index.html`/`game.html` (paint, `clearRect`,
  mundo listo, interactivo) y `tests/boot-phases.mjs`. El FCP del splash NO es el primer frame
  jugable: no se usa como métrica de arranque.
- **Persistencia de mundos**: exportar descarga `<nombre>.mcpworld.json` (con portapapeles de
  respaldo) e importar abre un selector de archivo; importar en un perfil limpio funciona;
  eliminar un mundo purga TODOS sus `mcp.world.*.<id>` (`purgeWorldData`).
- **Pruebas**: la batería pasa a 36 suites (`tests/run-all.mjs`) con `persistence-v6`,
  `build-v6`, `recipebook-v6`, `touch-zoom-v6` y `profile-leak`. Todo perfil de Chromium se crea
  con `tempProfile()` (`tests/lib/cdp.mjs`), que escribe un `.pid` y se barre si el proceso muere:
  sin esto, 29 perfiles huérfanos (2,5 GB) llenaron el disco y mataron sesiones por `ENOSPC`.
  `tests/firefox-smoke.mjs` (WebDriver puro, job aparte en CI) declara `SKIP` honesto si no hay
  `geckodriver`.
