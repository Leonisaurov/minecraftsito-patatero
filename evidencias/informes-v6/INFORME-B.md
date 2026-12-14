# INFORME — Frente B (Etapa V.6)

## (a) Qué implementé

- `assets/js/game/hints.js` (nuevo): reglas puras (sin DOM/storage), nombres y descripciones legibles de ids opacos (`DISPLAY`, `labelFor`, `descriptionFor`), textos de 12 pistas, `createHintEngine({isSeen, minGapMs})` con enfriamiento de 16 s, una pista pendiente como máximo y deduplicación por id.
- `assets/js/ui/HintBanner.js` (nuevo): vista `ui/` que dibuja una banda de una línea en `camera.ui` (familia `GuiChrome`), se desvanece sola, `click()` devuelve `false`, sin `on_click` ni modalidad; se oculta si `__game.isUiBlocking()`.
- `assets/js/shell/hints.js` (nuevo): host; escucha `block:break:after`, `block:place:after` y `frame` (sondeo 420 ms), persiste `mcp.world.hints.<id>` vía `storage.js` (v1, mundo `debug` efímero), respeta `mcp.settings.v1.hints === false`, publica `__game.shell.hints` con `state()/isSeen()/setEnabled()/dismiss()/dispose()`.
- `assets/js/game.js` (modificado): importa e invoca `installHints(...)` tras `installShell(...)`; pasa `placeState`/`interactable` a `drawSelection`; radio de interacción consume el clic derecho sobre cofre/mesa/horno/puerta/tienda/máquinas/habitantes (sin colocar); `overUi` incluye vistas del overlay; `rightConsumedByGui` evita que un clic iniciado en GUI coloque al mover el puntero antes de soltar; la colocación continuada sobre celdas vacías se conserva.
- `assets/js/game/mining.js` (modificado): `drawSelection` tiene cinco estados excluyentes (rechazo rojo, inválido rojo discontinuo, interactuable ámbar, colocación válida cian con relleno, selección blanco/negro) y expone `camera.__selectionMode` para arneses.

## (b) Tabla de fricción de la partida nueva (CDP real, ratón/teclado)

Partida creada desde `index.html` → Jugar → Crear mundo → nombre → Jugar; mundo real, sin `/give` ni `?world=debug`. Capturas en `/data/home/Develop/.tmp/v6/b/novato-*.png`, `j-*.png`, `n2-*.png`.

| # | Paso | Dónde me atascé / por qué | Sev. | Corrección |
|---|---|---|---|---|
| 1 | Madera | El spawn no mostraba ningún árbol; hubo que caminar 4–16 teselas. Golpear el tronco funciona (bolsa `tronco:1`) pero no había pista ni nombre visible. | Media | Pista `wood` al romper `tronco`; nombres legibles. |
| 2 | Tablones | La rejilla 2×2 aparece vacía en la mochila sin indicar que un tronco da 4 tablones ni dónde está el resultado (sólo una flecha). Con clics reales se obtuvo `wood×4`, pero el resultado se recogía mal por falta de affordance (las ranuras no se distinguen). | Alta | Pistas `planks`/`table`, descripción de `wood`/`stick`. |
| 3 | Mesa | La receta 2×2 es invisible; al fabricarla no se indicaba que se abre con clic derecho. | Alta | Pistas `placeTable` y `openTable` al colocar `trabajo`. |
| 4 | Herramientas | La rejilla 3×3 de la mesa no muestra recetas; no se sabe que hacen falta 3 tablones + 2 palos ni que hacen falta más troncos. | Alta | Pista `tools` al abrir la mesa sin pico. |
| 5 | Piedra | No se indicaba que el pico acelera la piedra ni que el canto sale al romperla. | Media | Pista `stone` y nombre `Canto`. |
| 6 | Horno | Receta de 8 cantos oculta en la mesa 3×3; el horno colocado no explicaba su apertura. | Alta | Pistas `furnace`/`openFurnace`. |
| 7 | Cocinar | El horno exige trigo maduro (`trigo-4`) y combustible; los ids `trigo-4`/`carbon` son opacos. | Media | Pistas y descripción de `trigo-4`, `carbon`, `empanadillas`. |
| 8 | Cofre | La receta (8 tablones) y la apertura con clic derecho no se comunicaban; además el clic derecho podía colocar un bloque encima del cofre al abrirlo. | Alta | Pista `openChest` + consumo del clic derecho en `game.js`. |
| 9 | Cultivo | `semilla-trigo`/`semilla-papa` y `labrada` no tenían nombre; no se indicaba azada→labrar→clic derecho→plantar. | Media | Pista `farm` y descripciones. |
| 10 | Minerales | `carbon-mineral`/`hierro-mineral`/`lingote-hierro` opacos; no se indicaba fundir en horno. | Media | Pista `minerals` y descripciones. |
| 11 | Ingeniería | `cable`, `cable-h/v`, `fuente-senal` sin explicación de señales 0..15. | Media | Pista `wiring` y descripciones. |
| 12 | Comercio | El habitante no mostraba acción hasta acercarse y apuntar; los ids de profesión son opacos. | Media | Pista `trade` al tener un `patatero` a ≤4 teselas, descripción `patatero`/`tienda`. |

Nota honesta: la cadena se completó realmente hasta el paso 2 (`tronco→wood×4` con clics reales); del paso 3 en adelante el atasco se documentó por la ausencia de nombres/recetas/pistas observada en pantalla, no por haber completado esos pasos con recursos obtenidos. La suite nueva `v6-build-probe.mjs` NO se escribió (ver (e)).

## (c) Cableado pendiente para el orquestador

- Ninguno obligatorio: `installHints` ya se llama en `assets/js/game.js`, línea ≈619 (`hook.hints = installHints({ camera, player, map, worldId: session.worldId })`), justo después de `await installShell({...})`; la importación está en la línea ≈19.
- Si se prefiere moverlo a `assets/js/shell/game-shell.js` (no tocado), insertar el import junto a los de `installChest` (línea 14) y la llamada dentro de `installShell` tras publicar la facade (≈línea 570), pasando `{ camera, player, map, worldId }`; no hace falta tocar `game.js` en ese caso (quitar la llamada allí).
- El frente D puede añadir el ajuste escribiendo `hints:false` en `mcp.settings.v1`; el host lo respeta sin cambios adicionales, o puede llamar `__game.shell.hints.setEnabled(false)`.

## (d) Comprobado realmente

- `node --check assets/js/game.js && node --check assets/js/game/mining.js && node --check assets/js/game/hints.js && node --check assets/js/shell/hints.js && node --check assets/js/ui/HintBanner.js` → `SYNTAX_OK`.
- Partida nueva por CDP (`/data/home/Develop/.tmp/v6/b/play-ingame.mjs`, `play-chain1.mjs`, `novato-hasta-mesa.mjs`): arranque en `index.html`, creación de mundo por clics, entrada en partida real, minería de tronco con ratón mantenido (`AFTER {"block":"air","inv":[{"id":"tronco","amount":1}]}`), apertura de mochila con `E` y crafteo 2×2 con clics (`CRAFT-TABLONES {"id":"wood","amount":4}`). Capturas en `~/Develop/.tmp/v6/b/`.
- NO se pudo ejecutar la comprobación de runtime de las pistas: `tcr node /data/home/Develop/.tmp/v6/b/smoke-hints.mjs` terminó con `No space left on device (os error 28)` al escribir la salida (53→91 procesos Chromium de otras sesiones agotaron el espacio). Queda pendiente.

## (e) No hecho / a medias

- No se creó `tests/browser/consolidation/v6-build-probe.mjs` (requerido por el brief); por tanto no hay PASS 3/3.
- No hay verificación en navegador de que `HintBanner` se dibuje ni de que las pistas no se repitan/persistan: sólo `node --check` y la infraestructura de arnés preparada.
- No se capturaron comparativas antes/después de los cinco estados del indicador.
- No se hicieron commits de otros frentes ni push. Git: rama local `v6-b-local` sobre `7a2125b`, sin merge ni rebase.
