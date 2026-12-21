# QUALITY_V6 — Registro de calidad de la Etapa V.6

Registro vivo de hallazgos y correcciones de la etapa de consolidación.
Estados: `Detectado` → `Reproducido` → `En corrección` → `Corregido` →
`Pendiente de revisión` → `Verificado` (`Reabierto` si un crítico lo tumba).

Severidad: **P0** pérdida de datos / bloqueo / corrupción · **P1** defecto grave
de jugabilidad, funcionalidad o primera impresión · **P2** calidad, ergonomía o
presentación evidentes · **P3** refinamiento menor.

Base de la etapa: `7a2125b` (checkpoint `checkpoint-v5-7a2125b`).
Registro de la etapa anterior: `QUALITY_V5.md` (se conserva; sus pendientes se
arrastran aquí con ID nuevo y referencia cruzada).

---

## Resumen por estado

| Estado | Nº |
|---|---|
| Corregido y verificado con prueba | 46 defectos distintos (60 entradas descontando duplicados entre frentes) |
| Pendiente abierto | 3 (Q-V6-014 aldea P1 parcial, Q-V6-027 subsuelo P3, Q-V6-028 indicador P3) |

Verificación final: CI del commit de cierre en verde (36/36 suites + Firefox
7/7); detalle en `ENTREGA_V6.md §12`.

---

## Correcciones del orquestador

### Q-V6-001 — `agriculture-probe` corrompía al jugador y ocultaba fallos reales (P1, §3)
- **Síntoma**: en CI la suite fallaba en cascada (`minar hierro-mineral profundo`,
  `horno: hierro-crudo → lingote`, `mesa: pico-hierro`, `durabilidad`, `recarga`)
  y la entrega V.5 lo atribuyó a «flakiness de arnés por tiempo de espera».
- **Reproducido** (local, 1 ejecución): `DIAG objetivo undefined,undefined fuera de
  alcance: jugador acercado a null` seguido de `DIAG escalera: rendido` y
  `DIAG pilar N: placed="timeout"`.
- **Causa**: el bucle de escalera llamaba `mineTile(bodyTile)` con `bodyTile =
  {tx, ty, id}` (sin `x`/`y`). `__tileScreen(NaN, NaN)` devolvía `{NaN, NaN}` y la
  corrección de alcance del arnés hacía `player.position.x = NaN`: el personaje
  quedaba corrupto y todo lo posterior fallaba por arrastre. `progression.mjs`
  tenía el mismo patrón (ahí sólo lanzaba una excepción capturada, por eso pasaba
  casi siempre).
- **Corrección**: `mouseTile` valida coordenadas finitas y falla con mensaje claro;
  la corrección de alcance ignora `dx` no finito; las dos llamadas pasan
  `{x, y}`. El resto de la cadena (escalera de 1 tesela, pilares) se aborda en
  Q-V6-002.
- **Prueba**: `tests/browser/consolidation/agriculture-probe.mjs` (ver §3 del
  informe de cierre para las repeticiones).
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: frente A.

### Q-V6-002 — Escalera de excavación de 1 tesela: el techo bloquea al jugador (P1, §3)
- **Síntoma**: tras corregir Q-V6-001, la sonda seguía sin llegar a 3 de hierro.
- **Reproducido**: la escalera baja 5 pasos y en el sexto el jugador no avanza
  (`DIAG escalera: rendido`): el túnel deja 1 tesela de alto y el cuerpo mide ~1.8.
- **Causa**: el arnés excavaba una escalera de 1 de alto y sólo limpiaba el hueco
  una vez. Un jugador real cava 2 de alto.
- **Corrección**: (frente A) escalera de 2 teselas, avance verificado por estado y
  bucle que no se rinde mientras queden menas alcanzables.
- **Estado**: En corrección. **Responsable**: frente A.

### Q-V6-003 — «Exportar» e «Importar» del menú no hacían nada (P1, §19)
- **Reproducido**: `main.js` llamaba `shell.exportWorld(id)` y **descartaba** la
  cadena JSON devuelta (sin descarga, sin portapapeles, sin aviso), e
  `shell.importWorld('')` en cada fila de mundo, que siempre devuelve
  `{ok:false, error:'JSON inválido'}`. La funcionalidad existía sólo en el núcleo.
- **Corrección**: exportación real (descarga de `<nombre>.mcpworld.json` +
  portapapeles como respaldo + línea de estado) e importación por selector de
  archivo con resultado visible; el botón de importar es único, no uno por mundo.
- **Prueba**: `tests/persistence-v6.mjs` (15/15).
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

### Q-V6-004 — Importar un mundo en un perfil limpio era imposible (P1, §19)
- **Reproducido**: en un navegador sin mundos, `importWorld` devolvía
  `{ok:false, error:'registro de mundos no legible'}` porque la clave
  `mcp.worlds.v1` aún no existe. Es decir: **no se podía restaurar una copia en un
  navegador nuevo**, que es justo el caso de uso de la exportación.
- **Corrección**: registro ausente o vacío ⇒ estado vacío; registro corrupto o en
  versión futura sigue rechazándose sin sobrescribir.
- **Prueba**: `tests/persistence-v6.mjs` → «perfil limpio» + «import por interfaz».
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

### Q-V6-005 — Eliminar un mundo dejaba huérfanos todos sus datos (P2, §19)
- **Reproducido**: `worlds.remove()` sólo llamaba a `edits.clear(id)`; el resto de
  claves `mcp.world.<subsistema>.<id>` (supervivencia, inventario, hornos, cofres,
  mesas, circuitos, máquinas, entidades, habitantes, granjas, marcadores,
  asentamientos) quedaban para siempre. En la prueba: 19 claves tras borrar.
- **Corrección**: `purgeWorldData(id)` en `world-store.js`, invocado tras persistir
  el registro (si la escritura falla, no se borra nada).
- **Prueba**: `tests/persistence-v6.mjs` → «eliminar mundo: purga de TODOS sus datos».
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

---

## Deudas arrastradas de V.5 (reabiertas con ID propio)

| V.5 | Descripción | Estado en V.6 |
|---|---|---|
| Q-V5-019 | No hay libro de recetas: fabricar es a ciegas | **Corregido** (frente E) → Q-V6-010 |
| Q-V5-021 | `TextView` no re-parte el texto al redimensionar | Corregido (frente D) |
| Q-V5-022 | Flakiness residual del arnés | **Corregido** (frentes A + orquestador) → Q-V6-001/002 |
| Q-V5-023 | Corazones y hambre diminutos en vertical | Corregido (frente D) |
| — | Zoom vertical: el mundo se veía muy alejado (V.5 lo documentó como «decisión de diseño») | **Corregido** (frente D) → Q-V6-013 |
| — | Composición de aldeas pendiente (Q-V5-017) | Q-V6-014 (frente C) |
| — | `PERFORMANCE.md`/`ENTREGA_V5.md`: 596 ms era el FCP del splash, no el primer frame jugable | **Corregido** (orquestador) → Q-V6-015 |
| — | Benchmarks de V.5 medidos con 5 frentes en paralelo: no concluyentes | **Corregido** (orquestador) → Q-V6-016 |

---

## Hallazgos por frente

Los informes completos de cada frente están en `evidencias/informes-v6/`.
Aquí queda lo que se corrigió, con su prueba, y lo que sigue abierto.

### Frente A — rendimiento, arranque, estabilidad y pruebas (`INFORME-A.md`)

| ID | Sev | Hallazgo | Estado |
|---|---|---|---|
| A-1 | P1 | Escalera de excavación de 1 tesela: el techo bloquea al jugador (`DIAG escalera: rendido`) | Corregido: 2 teselas de alto, esperas de estado, sin rendirse |
| A-2 | P1 | `mouseTile` con `{tx,ty}` dejaba `player.position.x = NaN` | Corregido (= Q-V6-001) |
| A-3 | P2 | Pilares: timeouts por techo sobre la cabeza | Corregido: despeje proactivo de dos filas |
| A-4 | P2 | Faltaban asserts de posición finita / suelo sólido / recurso recogido | Añadidos en ambas suites |
| A-5 | P1 | El «primer frame» publicado era el FCP del splash | Corregido: `tests/boot-phases.mjs` con 5 fases separadas |
| A-6 | **P0** | Disco al 98 %: 29 perfiles de Chromium huérfanos (2,5 GB) mataron una sesión hermana con `ENOSPC` | Corregido: `tempProfile()` con `.pid`, barrido de `~/Develop/.tmp/*profile*`, 8 suites migradas, `profile-leak-verify` 5/5 |

### Frente B — jugabilidad, progresión y construcción (`INFORME-B.md`)

| ID | Sev | Hallazgo | Estado |
|---|---|---|---|
| B-1 | P1 | Un jugador nuevo no descubre tablones→mesa→herramientas→horno: nada lo explica | Corregido: `game/hints.js` (12 pistas con enfriamiento), `shell/hints.js` (persistencia `mcp.world.hints.<id>`), `ui/HintBanner.js` (banda en `camera.ui`, no bloquea) |
| B-2 | P2 | Ids opacos en pantalla (`trigo-4`, `cable-h`, `trabajo`) | Corregido: `DISPLAY`/`labelFor`/`descriptionFor` con nombre y descripción |
| B-3 | P1 | El clic derecho sobre cofre/horno/mesa podía colocar un bloque encima | Corregido: `INTERACTABLE_IDS` consume el clic y `rightConsumedByGui` evita que un clic nacido en GUI coloque al moverse |
| B-4 | P2 | Un solo contorno para cinco situaciones distintas | Corregido: `drawSelection` con 5 estados (select/valid/invalid/interact/reject) y `camera.__selectionMode` observable |
| B-5 | P3 | El estado `out-of-reach` del indicador **no es alcanzable** con ratón: `tileAt` recorta a la caja de puntería (x±2, y+3) y el alcance es 2.5 | **Pendiente de decisión**: se conserva como defensa; la sonda comprueba el recorte documentado |

### Frente C — arte, animaciones, criaturas y aldeas (`INFORME-C.md`)

| ID | Sev | Hallazgo | Estado |
|---|---|---|---|
| C-01 | P2 | Brazos flotantes (antebrazo separado del torso) en ataque y daño | Corregido: `arm_r_x`/`arm_l_x` en `generate_player.py` y `RIGHT_HAND` |
| C-02 | P2 | Faltaban 6 estados del protagonista (arranque, freno, giro, escalada, uso, construcción) | Corregido: 16 frames nuevos + lógica de flancos en `player-anim.js` (17 estados) |
| C-03 | P2 | El agricultor parecía caminar en círculos | Corregido: 36 frames `-work-*` y `framesForNpc` por `profPhase` |
| C-04 | P2 | Animales con una sola pose | Corregido: 30 frames (pastar/huir/saltar) y `framesForAnimal` por `behaviorState.mode` |
| C-05 | P1 (parcial) | Aldea: la plaza no conectaba con todas las casas (`nav.findPath`) | **Parcial**: plaza con pozo y antorchas, camino nivelado, rampas, calle continua x17→x30; faltan rampas por casa con su `doorX` real |
| C-06 | P1 | `inventory.png` decía «HOCCHILA» | Corregido: «MOCHILA» (M de 5 columnas; bitmap y captura 1×/4×) |
| C-07 | P2 | Tres voces podían sumar >1 sin limitador | Corregido: `DynamicsCompressor` (−6 dB, ratio 20, ataque 3 ms) + `WaveShaper` techo 0.95; medido en `OfflineAudioContext`: solo +0,18 dB, suma sintética 1,37→0,91 |
| C-08 | P3 | Muro de subsuelo con borde recto en una columna sólida aislada | **Abierto**: parche propuesto en `INFORME-C.md §6`, no aplicado (cambia el comportamiento V.5 «aire encerrado» y no hay medición que demuestre mejora) |
| C-09 | P2 | Sin herramientas de evidencia para animación (no hay ffmpeg/PIL) | `tools/gif.py` (GIF89a en Python puro) y `tools/capture-anim.mjs`; 22 GIFs verificados en Chromium |

### Frente D — cámara y zoom, interfaces, Android (`INFORME-D.md`)

| ID | Sev | Hallazgo | Estado |
|---|---|---|---|
| D-1 | P1 | En vertical (390×844) el personaje medía 56 px y se veían 7×16 teselas | Corregido: `game/zoom.js` con 5 presets + escala continua, móvil/escritorio independientes; **81 px normal / 106 px cercano** medidos |
| D-2 | P1 | El zoom guardado no se aplicaba al entrar en partida (`Camera.resize` corre antes de publicar `__settings`) | Corregido: `applyZoom()` tras `installShell` (medido: `tile_size` 187 px con modo «cercano») |
| D-3 | P2 | Las GUIs secundarias se desbordaban al redimensionar (mapa, comercio) | Corregido en `MapView`/`TradeView`; 0 vistas fuera de pantalla en 3 resoluciones |
| D-4 | P2 | Inventario sin transferencia rápida, división ni arrastre | Corregido: `StackCursor` + `slotClicks` (Shift-clic, mitad, arrastre, doble tap) en cofre y horno |
| D-5 | P3 | Sin control de zoom táctil | Corregido: pinza de 2 dedos + botones −/+ con chip de modo (clase propia, no rompe el contrato de 4 botones) |
| D-6 | P3 | Sin selector de zoom en Opciones | Corregido por el orquestador: fila de 5 presets + escala en `#options` |

### Frente E — libro de recetas (`INFORME-E.md`)

| ID | Sev | Hallazgo | Estado |
|---|---|---|---|
| Q-V6-010 | **P1** | Fabricar era a ciegas: ninguna UI mostraba las recetas | Corregido: libro en 2×2 y 3×3 sobre el matcher real (`recipesForGridSize`/`listRecipes`/`matchRecipe`), con búsqueda, categorías, filtro «fabricable», faltantes, patrón y autorrelleno transaccional |
| E-1 | P1 | `InventoryView.resize` reventaba al construirse (orden de creación) | Corregido con guardas |
| E-2 | P1 | Autorrelleno 3×3 descontaba la bolsa y dejaba la rejilla vacía | Corregido: materializar la celda antes de escribir + rollback |
| E-3 | P2 | El panel tapaba la rejilla 3×3 a 1280×800 | Corregido: tope de 260 px |
| E-4 | P2 | Filas sin iconos y patrón dibujado fuera de pantalla (doble traslación) | Corregido |
| E-5 | P2 | Nombres crudos en la lista («wood», «trabajo») | Corregido por el orquestador con `labelFor` |

---

## Correcciones del orquestador (integración)

### Q-V6-006 — El libro de recetas mostraba ids crudos y un botón desproporcionado (P2, §6/§15)
- **Reproducido**: `v6-inventario-libro.png` — lista con «wood», «trabajo», «stick» y
  un botón «Libro» de 194×57 px solapando el panel de la mesa.
- **Causa**: el frente E y el frente B trabajaron en paralelo; el catálogo usaba
  `graphicForId(id).name` (el id) en vez de los nombres humanos de `game/hints.js`,
  y la geometría del botón se calculó en unidades de GUI sin comprobar el
  resultado a tamaño real.
- **Corrección**: `nameForId` usa `labelFor`; el botón pasa a «Recetas», con
  borde, texto centrado y tamaño proporcional bajo el resultado.
- **Prueba**: captura `book-inv.png` (antes/después) y `v6-recipebook` 37/37.
- **Estado**: Corregido.

### Q-V6-007 — El zoom elegido no se aplicaba al entrar en partida (P1, §8)
- **Reproducido**: elegir «Cercano» en Opciones y abrir la partida: `tile_size`
  seguía en 144 px (normal) en vez de 187 px.
- **Causa**: `Camera.resize()` corre antes de `installShell()` publica
  `__settings`, así que `readZoomState()` caía al valor por defecto y nadie
  volvía a aplicar el zoom.
- **Corrección**: `applyZoom()` en `game.js` justo después de `installShell`.
- **Prueba**: sonda `probe-zoom-boot.mjs` → `tile:187.2, cols 7, rows 4`.
- **Estado**: Corregido.


### Q-V6-024 — Colocar un cofre/horno/mesa y seguir pulsando abría su GUI (P2, §9)
- **Reproducido**: en `?world=debug`, clic derecho con un cofre en la mano sobre
  una celda de aire: el bloque se coloca y, en el fotograma siguiente, la vista
  del cofre se abre sola (`blocking=true`, indicador en `select` en vez de
  `interact`). Con un horno o una mesa, igual.
- **Causa**: los hosts de `shell/` (9: cofre, horno, mesa, auto, circuitos,
  bloque de comandos, máquinas, mecanismos, habitantes) abren en el **flanco de
  pulsación**; el mismo clic que coloca el bloque deja la tecla pulsada y el
  host ve el bloque recién colocado como interactuable.
- **Corrección**: `game.js` expone `placedThisPress()` (verdadero mientras dura
  la pulsación en la que se colocó algo) y los 9 hosts lo consultan antes de
  abrir.
- **Prueba**: sonda `dbg-chest.mjs` → tras colocar `mode=interact`,
  `blocking=false`; `v6-build-probe` 16/16 ×3.
- **Estado**: Corregido.

### Q-V6-025 — `?nofauna=1` no pausaba la puesta de huevos (P1 de arnés, §3)
- **Reproducido**: `progression` fallaba de forma intermitente el assert de
  bolsa tras recargar con `despuesTotal=56` frente a `54`; el desglose por item
  mostró `+2 huevo`.
- **Causa**: `?nofauna=1` solo anulaba `spawner.tick`; una gallina restaurada
  del mundo seguía ejecutando su comportamiento y metía huevos en la bolsa
  (`giveToPlayer`). Era la misma causa que Q-V5-001.
- **Corrección**: `vanilla-animals.js` no pone huevos si la URL lleva
  `nofauna` (solo se pausa la puesta; el resto del comportamiento sigue).
- **Prueba**: `progression` 56/56.
- **Estado**: Corregido.

### Q-V6-026 — Clic sintético de 0 ms y clic sobre la mesa sin cámara asentada (P2 de arnés, §3)
- **Reproducido**: `v6-touch-zoom` fallaba «horno abierto con clic derecho» en
  2-4 de 5 resoluciones de forma intermitente; `v6-recipebook` fallaba a veces
  al abrir la mesa tras recargar.
- **Causa**: `rightTap` pulsaba y soltaba en el mismo tick (el bucle podía no
  ver `mouseRight`) y el clic de la mesa se enviaba antes de que la cámara
  terminara de asentarse tras la recarga.
- **Corrección**: el tap dura 70 ms (como un clic real); la mesa espera a que la
  cámara esté quieta y `selected_tile` sea la mesa.
- **Prueba**: `v6-touch-zoom` 153/153; `v6-recipebook` 37/37.
- **Estado**: Corregido.

### Pendientes abiertos (registrados con ID propio)

- **Q-V6-027 (subsuelo, P3)**: el muro de subsuelo se ancla a la primera tesela
  sólida visible; una columna sólida aislada deja un borde recto. Parche
  propuesto en `evidencias/informes-v6/INFORME-C.md §6`, **no aplicado**: cambia
  el comportamiento verificado de V.5 («aire encerrado») y no hay medición que
  demuestre mejora.
- **Q-V6-028 (indicador, P3)**: el estado `out-of-reach` del indicador no es
  alcanzable con ratón porque `tileAt` recorta la selección a la caja de
  puntería (x±2, y+3) y el alcance es 2.5. Se conserva como defensa.
- **Q-V6-029 (aldea, P1 parcial, = Q-V6-014)**: transitabilidad total de la
  aldea pendiente (rampas por casa con su `doorX` real).
