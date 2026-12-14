# INFORME — Frente D, Etapa V.6

Commit: `ca3865e` (`V6-D: zoom configurable, GUIs secundarias coherentes, inventario ergonómico y táctil`). Sin push.

## (a) Qué se implementó, por archivo

- **`assets/js/game/zoom.js`** (nuevo): 5 modos (`close`, `normal`, `explore`, `build`, `custom`) + escala continua [0.6, 2.2]; estado móvil/escritorio independiente en `mcp.settings.v1` vía `__settings`; `tile = min(ancho, alto) / objetivo(eje corto)`; detección de plataforma (URL `?touch=`, ajuste `touch`, `maxTouchPoints`, override `__zoomPlatform`).
- **`assets/js/game/camera.js`**: `resize()` lee el zoom y calcula `tile_size`/`cols`/`rows`/offsets; se retira el tope 7×5 (el modo cercano muestra menos teselas a propósito); `applyZoom()`/`getZoom()`; assert de escala válida. `tileAt`/`tileAtExact` no se tocan: siguen derivando de `tile_size`.
- **`assets/js/inputs.js`**: `onWheel` (rueda), `onPinch` (pinza de 2 dedos sobre el canvas, sin 3 dedos), mira congelada durante la pinza y cooldown hasta soltar todos los dedos; reenvío del mousedown derecho al hit-test de ranuras.
- **`assets/js/shell/controls.js`**: teclas `−`/`=`/`+` y `Z` (con guard de menú), botones táctiles dedicados `−`/`+` con chip de modo, integración de la pinza. Clase propia `.mcp-zoom-btn` para no romper el contrato de 4 botones `.mcp-btn`.
- **`assets/styles/main.css`**: zoom cluster arriba-derecha, ancho FIJO del chip (corregido: al crecer el texto, los botones se desplazaban y un dedo caía en el canvas).
- **`assets/js/shell/worlds.js`**: `zoomModeMobile/zoomScaleMobile/zoomModeDesktop/zoomScaleDesktop` en `settings.get()/set()` (mismo esquema v1).
- **`assets/js/ui/StackCursor.js`, `slotClicks.js`** (nuevos): cursor flotante, tomar/soltar/intercambiar, partir por la mitad con clic derecho, una unidad con cursor lleno, transferencia rápida.
- **`assets/js/ui/ItemSlot.js`, `InventoryGrid.js`**: registro de clic derecho y opción `onRightClick`.
- **`assets/js/ui/ChestView.js`, `FurnaceView.js`**: cursor + arrastre, división, Shift-clic y doble tap (equivalente táctil) bolsa↔cofre/horno; devolución del cursor al cerrar. `WorkbenchView`/`InventoryView` NO tocados (frente E).
- **`assets/js/ui/MapView.js`, `TradeView.js`**: corregidos desbordes al redimensionar (844×390: mapa de 422 px de alto y aviso de comercio fuera de pantalla).
- **`tests/browser/consolidation/v6-touch-zoom.mjs`** (nuevo): suite CDP con táctil real en 5 resoluciones.

## (b) Encuadre: teselas visibles y px del personaje (≈ `tile_size`)

`ANTES` = V.5 `min(alto/5, ancho/7)`. Medido = suite; calculado = aplicación de la fórmula (no ejecutado en esas resoluciones).

| Resolución | ANTES teselas / px | Normal DESPUÉS | Cercano | Exploración |
|---|---|---|---|---|
| 390×844 | 7×16 / 56 (medido) | 5×11 / **81** (medido) | 4×8 / 106 (medido) | 7×15 / 57 (medido) |
| 844×390 | 11×5 / 78 (calculado) | 11×5 / 78 (calculado) | 8×4 / 101 (calculado) | 15×5 / 55 (calculado) |
| 1366×768 | 9×5 / 154 (calculado) | 9×5 / 154 (calculado) | 7×4 / 200 (calculado) | 13×7 / 108 (calculado) |
| 1920×1080 | 9×5 / 216 (calculado) | 9×5 / 216 (calculado) | 7×4 / 281 (calculado) | 18×7 / 151 (calculado) |

También medido: 320×568 (normal 67 px, cercano 87), 412×915 (86/112), 800×1280 (167/217), 1280×800 (160/208). En vertical el personaje pasa de 56 a 81 px sin letterbox. En apaisado el `normal` coincide con V.5; la mejora ahí la dan `cercano`/`construcción`. Exploración es deliberadamente el modo alejado.

## (c) Cableado pendiente para el orquestador

- **`assets/js/game.js:32,39`** y **`shell/game-shell.js:10,302,551,570`**: sin cambios obligatorios — `Camera.resize()` ya lee los ajustes, `controls.js` se importa en ambos módulos y publica `__settings` ya cubre los 4 campos nuevos.
- **`assets/js/main.js` (~258-269, pantalla `#options`)**: pendiente el selector visible de los 5 modos y el slider de escala; debe llamar a `setZoom`/`cycleZoomMode`/`zoomBy` de `assets/js/game/zoom.js`. Hoy se cambia con `Z`, rueda, `−`/`=` y los botones táctiles, y se persiste solo, pero no hay UI en Opciones.
- **`shell/storage.js`**: sin cambio de esquema (`mcp.settings.v1` sigue en v1; campos aditivos).

## (d) Pruebas ejecutadas

- `node tests/assets-check.mjs` → **ASSETS OK** (149 archivos).
- `MCP_TEST_OUT=... tcr node tests/browser/consolidation/v6-touch-zoom.mjs http://127.0.0.1:8804/` → **153/153 PASS** (2 corridas; la 3ª se abortó por RAM libre del sistema al haber ~43 Chromium de otros frentes; se repitió sin `tcr` → 153/153). Versiones anteriores: 3/3 corridas limpias.
- `node tests/browser/consolidation/verify-d-touch.mjs http://127.0.0.1:8804/` → **20/20 PASS** (regresión táctil V.5).
- Arnés temporal `/data/home/Develop/.tmp/v6/d/secondary.mjs` (CDP, TradeView/DialogView/MapView a 1280×720→844×390→390×844): **SECONDARY OK**, 0 vistas fuera de pantalla (201/12/7 rects revisados).
- Capturas en `/data/home/Develop/.tmp/v6/d/results/`: `v6-zoom-390x844-{close,normal,explore}.png`, `v6-furnace-*.png`, `v6-resize-*.png`, `v6-secondary-*.png`.

## (e) Lo que quedó sin hacer / deuda

- Selector de zoom en `#options` (`main.js`, del orquestador).
- Ergonomía nueva sólo en cofre y horno; mesa e inventario principal siguen con su contrato anterior (frente E).
- Pinza validada por emulación CDP, **sin dispositivo Android físico**; entrega de `pointercancel` de fabricantes queda pendiente en hardware.
- Con zoom «cercano» en pantallas bajas (320×568, 800×1280) un bloque a 1 tesela puede caer bajo la hotbar: la suite vuelve a `normal` para abrir el horno. No afecta al apuntado, pero el HUD puede tapar el objetivo en encuadre extremo.
- No se ejecutó la batería completa `tests/run-all.mjs` (prohibida para frentes).
