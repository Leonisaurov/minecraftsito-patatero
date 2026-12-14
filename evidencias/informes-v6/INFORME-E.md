# INFORME — Frente E (libro de recetas), Etapa V.6

## 1. Resumen

Libro de recetas auténtico integrado en la fabricación personal 2×2 y en la
mesa 3×3. El catálogo se lee del registro real (`recipesForGridSize()` →
`listRecipes()` sobre `RECIPES` + `getRegistries().recipes`) y la validación del
autorrelleno usa `matchRecipe`, el mismo matcher de mesa/fábrica: **no existe
registro paralelo de recetas**. El autorrelleno es transaccional (plan puro
sobre copias + aplicación con snapshot/rollback), devuelve lo que hubiera en la
rejilla antes de colocar, conserva durabilidad, y rechaza sin tocar nada cuando
faltan materiales o la bolsa está llena. Cerrar/cancelar devuelve los sobrantes.
El panel es lateral y no tapa la rejilla ni el resultado; usa `ui/` (iconos
reales, `ItemSlot`, `GuiChrome`, `CloseButton`, `ScrollView`), búsqueda,
categorías derivadas de metadatos, filtro «fabricable», detalle con patrón,
ingredientes/cantidades y faltantes, y teclado (↑/↓, Enter, Esc, `l`).

## 2. Hallazgos

| ID | sev | reproducción | evidencia (comando + salida) | causa | corrección | prueba | estado |
|---|---|---|---|---|---|---|---|
| V6E-001 | alta | Cargar `game.html?world=debug` con el libro cableado | `tcr node /data/home/Develop/.tmp/v6/E/smoke.mjs` → `TypeError: Cannot read properties of undefined (reading 'isCloseButton') at setRect … InventoryView.resize:209` | `buildSlots()` dispara `resize()` antes de crear `bookButton` | Guardas `if (this.bookButton)` / `this.recipeBookView?.layout(m)` en `InventoryView.resize` (y equivalente en `WorkbenchView.resize`) | v6-recipebook 3/3 | cerrado |
| V6E-002 | alta | Arranque con el libro abierto por un `emit()` de mods | `tcr node …/smoke.mjs` → `waitFor timeout` / `CDP timeout: Runtime.evaluate` | `book.onStateChange → refresh()` se ejecutaba durante el arranque con geometría aún no inicializada, bloqueando el hilo | `onStateChange` solo refresca si `isOpen`; `open()` refresca y re-layout tras fijar `rect` | v6-recipebook 3/3 | cerrado |
| V6E-003 | media | Abrir el libro: filas sin iconos | Captura `tests/results/v6-inventario-libro.png` (inicial, filas vacías) | Las vistas hijas de cada fila no tenían `layout()` | `RecipeBookView.layout` coloca icono/nombre/estado de cada fila | v6-recipebook (`detalle`, `búsqueda`) | cerrado |
| V6E-004 | media | Panel de detalle sin patrón ni ingredientes | Misma captura: hueco bajo «Patrón» | Patrón/ingredientes eran hijos de `detail` (posición no nula) con coordenadas absolutas → doble traslación, dibujo fuera de pantalla | Se añaden a la raíz (0,0), en orden posterior al fondo | v6-recipebook (`detalle: patrón…`) | cerrado |
| V6E-005 | **alta** | Autorrelleno en mesa 3×3: bolsa −8, rejilla vacía | `tcr node …/wbdiag.mjs` → `r.ok=true` pero `after.cells` todos `null`, bolsa `wood 2` | `workbench.cells` arranca con `null`; `writeSlot` devolvía early y las unidades desaparecían | `applyPlan` materializa la celda antes de escribir (y en rollback) | v6-recipebook (`autorrelleno 3×3…`, conservación) | cerrado |
| V6E-006 | media | Mesa 3×3 a 1280×800: libro sobre la rejilla | `v6-recipebook` → `FAIL el libro no tapa la rejilla 3×3` con `w=294` | 272 px libres al lado de la GUI; el panel necesitaba ≤264 | Tope de ancho 260 px | v6-recipebook 3/3 (`el libro no tapa…`) | cerrado |
| V6E-007 | baja | Dos intentos de la suite fueron terminados a mitad | `[tcr] RAM libre del sistema por debajo del umbral; grupo terminado`, exit 137 | Presión de memoria de otros trabajos en la máquina (varios Chromium) | Reintento con `tcr -r 512 -c 2 -m 2G`; 3 ejecuciones limpias | v6-recipebook 3/3 | cerrado (entorno) |
| V6E-008 | baja | El puerto asignado 8805 respondía pero servía otro árbol | `ss -ltnp \| grep 8805` → PID 2324520, `readlink -f /proc/2324520/cwd` → `/data/home/Develop/.tmp/pulido-V5/evidence/c/before-src` | Servidor estático huérfano de otro trabajo, no se mató | Suite ejecutada contra `http://127.0.0.1:18805/` (servidor de este worktree) | `curl -s -o /dev/null -w '%{http_code}' …/game.html` → 200 | reportado al orquestador |

## 3. Archivos tocados / contratos

- `assets/js/game/crafting.js:330` (`mod` en descriptores), `:342` (`recipePattern`), `:368` (`recipesForGridSize`). Añade proyección del mismo esquema; **no cambia** `matchRecipe`, `process_recipe`, `recipeKeyOf` ni el consumo.
- `assets/js/shell/recipebook.js` (nuevo): `snapshotSlots:46`, `writeSlot:53`, `graphicForId:76`, `categoryOf:107`, `planAutofill:198`, `planReturn:250`, `RecipeBook:268`, `autofill:411`, `returnAll:442`, `close:469`.
- `assets/js/ui/RecipeBookView.js` (nuevo): vista de lista/detalle/Patrón/faltantes con `ScrollView`, `InputView`, `Button`, `CloseButton`, `ItemSlot`; teclado en `:162-176`, layout en `:187`, refresh en `:317`.
- `assets/js/ui/InventoryView.js:58-110` (botón, libro, cierre, `l`), `:210` (geometría), `:271` (devolución si E cierra la GUI), `:297` (prioridad de clics), `:322` (dispose).
- `assets/js/ui/WorkbenchView.js:106-151` (libro 3×3, cierre, prioridad de clics), `:327` (`markCrafted`), `:376` (anclaje), `:411` (dispose).
- `assets/js/shell/workbench.js:357` (facade `recipebook`/`recipeBookView`), `:394` (`view.dispose()`), `:401` (publica `__game.shell.recipebook`).
- `tests/browser/consolidation/v6-recipebook.mjs` (nuevo): suite CDP con 37 asserts.

Contrato nuevo para el orquestador: `__game.shell.recipebook` expone el libro 3×3;
el libro 2×2 está en `__game.frame.player.inventory.main.recipeBook` y su vista
en `.recipeBookView`. No se requiere cablear nada en `game.js`/`game-shell.js`.

## 4. Cableado pendiente

Ninguno. Las vistas se construyen solas en los constructores que ya existen
(`Inventory` → `InventoryView`, `installWorkbench` → `WorkbenchView`). Si se
quiere un atajo global distinto de `l` en el inventario, ese cambio pertenece a
`game.js` (fuera de este frente).

## 5. Suites ejecutadas

```
tcr node tests/browser/consolidation/v6-recipebook.mjs http://127.0.0.1:18805/   # PASS=37 FAIL=0
tcr node tests/browser/consolidation/v6-recipebook.mjs http://127.0.0.1:18805/   # PASS=37 FAIL=0
tcr -r 512 -c 2 -m 2G node tests/browser/consolidation/v6-recipebook.mjs http://127.0.0.1:18805/  # PASS=37 FAIL=0
tcr -r 512 -c 2 -m 2G node tests/browser/consolidation/mesa-probe.mjs http://127.0.0.1:18805/     # {"open":true,"pass":true}
tcr -r 512 -c 2 -m 2G node tests/browser/consolidation/agriculture-probe.mjs http://127.0.0.1:18805/  # (ver salida pegada abajo)
```
Dos intentos intermedios de `v6-recipebook` fueron matados por el guardia de
RAM libre de `tcr` (exit 137); no se contabilizan como ejecuciones. Capturas:
`tests/results/v6-{inventario-libro,filtros,faltantes,autofill-correcto,rechazo-bolsa-llena,mod-desactivado,recarga,mesa-libro,mesa-autofill}.png`.

## 6. Riesgos, dudas y lo NO hecho

- «Descubiertas» se mantiene en memoria por sesión (marca ✔ al seleccionar/fabricar); **no** se ha creado una clave `mcp.*` nueva: la persistencia sigue siendo propiedad de `shell/storage.js` y el mundo `debug` sigue efímero.
- Con viewport muy estrecho donde no caben 260 px al lado de la GUI, el panel se coloca sobre el lado izquierdo del inventario (deja su rejilla libre) pero podría solapar la rejilla de la mesa: no se probó por debajo de 1000 px de ancho.
- La navegación con teclado está implementada (↑/↓/Enter/Esc) pero no forma parte de los 37 asserts de la suite.
- No se han tocado los archivos prohibidos (`game.js`, `game-shell.js`, `main.js`, `index.html`, `game.html`, `ui/GuiChrome.js`, `ui/ItemSlot.js`, `ui/InventoryGrid.js`, `game/inventory.js`, …). No se ha hecho push.
- No se generó arte nuevo: se reutilizan `BLOCKS`/`ITEMS` y la familia visual existente.

## 7. Arte generado

Ninguno; por tanto no hay comandos de regeneración ni semillas nuevas.
