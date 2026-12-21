# ENTREGA — Etapa V.6: consolidación del pulido y experiencia del jugador

Registro de calidad: `QUALITY_V6.md` (y `QUALITY_V5.md`, conservado).
Evidencias jugables: `evidencias.html` → sección «Etapa V.6».
Método y números de rendimiento: `PERFORMANCE.md`.
Informes por frente: `evidencias/informes-v6/INFORME-{A,B,C,D,E}.md`.

## 1. Resumen ejecutivo

La etapa no añade sistemas de mundo nuevos: estabiliza, mide, corrige y pule.
Lo más relevante:

- **Las pruebas dejaron de mentir.** La causa de `agriculture-probe` no era
  «flakiness de tiempo»: el arnés pasaba `{tx, ty}` a `mouseTile` y dejaba
  `player.position.x = NaN`, corrompiendo al jugador y arrastrando seis asserts
  en cascada. Además la escalera de excavación era de 1 tesela y el techo
  bloqueaba al jugador. Ambas corregidas con esperas de estado y asserts duros
  (posición finita, suelo sólido, recurso en bolsa).
- **Disco lleno (P0).** 29 perfiles de Chromium huérfanos (2,5 GB) llevaron el
  disco al 98 % y mataron una sesión con `ENOSPC`. Ahora todo perfil se crea con
  `tempProfile()` (`.pid` + barrido) y 8 suites se migraron; verificado con una
  prueba que mata una suite con `SIGKILL`.
- **El libro de recetas existe** (2×2 y mesa 3×3) sobre el matcher real, con
  búsqueda, categorías, filtro «fabricable», faltantes, patrón y autorrelleno
  transaccional con rollback.
- **Zoom configurable**: a 390×844 el personaje pasa de 56 px a **81 px**
  (normal) y **106 px** (cercano), con cinco presets + escala continua y
  ajustes independientes móvil/escritorio. Apuntado y alcance invariantes.
- **Progresión descubrible**: 12 pistas contextuales discretas (banda de una
  línea en `camera.ui`, nunca bloquea), nombres legibles y descripciones para
  los ids opacos; los indicadores de construcción distinguen cinco situaciones.
- **Persistencia arreglada de verdad**: exportar descargaba nada, importar
  llamaba a `importWorld('')` y en un perfil limpio era imposible importar;
  borrar un mundo dejaba 19 claves huérfanas.
- **Arranque medido por fases** (documento, splash, canvas, mundo, interactivo):
  el «primer frame 596 ms» de V.5 era el FCP del splash. `PERFORMANCE.md`
  corregido y benchmarks repetidos con la máquina en solitario.
- **Arte y criaturas**: 17 estados del protagonista (6 nuevos), 66 frames de
  actividad (animales pastando/huyendo/saltando, habitantes trabajando), brazos
  flotantes corregidos, rótulo «MOCHILA» (estaba «HOCCHILA»), limitador de audio
  medido (sin recorte) y aldea con plaza, pozo y calles.
- **Firefox en CI** por WebDriver puro (job aparte), con `SKIP` honesto cuando no
  hay `geckodriver`; **sin dispositivo Android real**: táctil por emulación CDP.

## 2. Commits

| Momento | Commit |
|---|---|
| Base (checkpoint Etapa V.5, publicado) | `7a2125b` (rama `checkpoint-v5-7a2125b`) |
| Orquestador: export/import reales, purga sin huérfanos, arnés sin NaN | `ee92a65` |
| Orquestador: registro de calidad y generador de evidencias V.6 | `4faacbb` |
| Orquestador: corrige la afirmación de arranque de V.5 | `9263df3` |
| Orquestador: descarga de exportación verificada (crítico r1) | `9906834` |
| Orquestador: persistence-v6 en la batería | `dfde27c` |
| Frente B (pistas, indicadores, interacción segura) | `a15a4d2` + sonda `39b9637` |
| Frente A (escalera, boot-phases, Firefox, perfiles) | `519de1a`…`4f74798` |
| Frente D (zoom, GUIs, inventario, táctil) | `952b959` |
| Frente E (libro de recetas) | `8d28ebb`…`3b94c0a` |
| Orquestador: selector de zoom y `applyZoom()` al arrancar | `6402a5f` |
| Orquestador: nombres legibles y botón «Recetas» | `ae0a201` |
| Orquestador: pinza devuelve el apuntado; sonda diurna | `adc5661` |
| Frente C (arte, criaturas, aldea, audio, GIF) | `735be6e`…`09e5ad9` |
| Orquestador: demo `demo-aldea-v6` | `230cc69` |
| Cierre | _(este commit)_ |

Rama `integrate-on-remote`. `main` y `legacy` intactas.

## 3. Modelos utilizados

- Orquestador: `opencode-go/deepseek-v4.1-flash` (modelo de la sesión principal).
- Subagentes de los cinco frentes y críticos independientes:
  **`opencode-go/hy4-flash`**, configurado explícitamente por sesión.
- Sin servicios nuevos ni gastos.

## 4. Organización

Cuatro frentes en worktrees separados (A, B, C, D) **más un frente dedicado al
libro de recetas (E)**: el libro es la funcionalidad obligatoria de la etapa y
toca a la vez fabricación (`game/crafting.js`) y tres vistas de la familia
visual, así que se aisló para no crear un cuello de botella entre B y D.

| Frente | Worktree | Dueño de |
|---|---|---|
| A | `v6a` | pruebas, arranque, carga de recursos, Firefox en CI |
| B | `v6b` | jugabilidad, progresión inicial, construcción y minería |
| C | `v6c` | arte, animaciones, criaturas, aldeas, mundo, audio |
| D | `v6d` | cámara y zoom, interfaces, ergonomía, Android |
| E | `v6e` | libro de recetas |
| Orquestador | `integrate-on-remote` | integración, §19 persistencia, benchmarks, documentación, evidencias, críticos |

## 5. Problemas detectados y corregidos

El detalle (ID, severidad, reproducción, evidencia, causa, corrección, prueba,
revisor, estado) está en `QUALITY_V6.md`. Resumen:

| ID | Sev | Hallazgo | Corrección |
|---|---|---|---|
| Q-V6-001 | P1 | `agriculture-probe` dejaba `player.position.x = NaN` | `mouseTile` valida finitos; llamadas correctas |
| Q-V6-002 | P1 | Escalera de 1 tesela: el techo bloquea al jugador | Escalera de 2, esperas de estado |
| Q-V6-003 | P1 | «Exportar»/«Importar» del menú no hacían nada | Descarga real + selector de archivo |
| Q-V6-004 | P1 | Importar en perfil limpio era imposible | Registro ausente = estado vacío |
| Q-V6-005 | P2 | Borrar un mundo dejaba 19 claves huérfanas | `purgeWorldData` |
| Q-V6-006 | P2 | Libro: ids crudos y botón desproporcionado | `labelFor` + botón «Recetas» |
| Q-V6-007 | P1 | El zoom guardado no se aplicaba al entrar en partida | `applyZoom()` tras `installShell` |
| Q-V6-010 | P1 | No había libro de recetas (fabricar a ciegas) | Libro 2×2 y 3×3 (frente E) |
| Q-V6-011 | P1 | Pinza táctil robaba el apuntado para siempre | El dedo restante recupera la mira |
| Q-V6-012 | P1 | `TextView` no re-parte el texto al redimensionar (V.5) | Corregido (D) |
| Q-V6-013 | P1 | Zoom vertical: personaje de 56 px | 81 px normal / 106 px cercano |
| Q-V6-014 | P1 | Aldea: composición improvisada | Plaza, pozo, calles, rampas (transitabilidad parcial) |
| Q-V6-015 | P1 | `PERFORMANCE.md`/`ENTREGA_V5.md` confundían FCP con frame jugable | Documento corregido + 5 fases medidas |
| Q-V6-016 | P2 | Benchmarks V.5 contaminados por carga | Benchmark en solitario |
| Q-V6-017 | **P0** | Disco al 98 % por 29 perfiles huérfanos | `tempProfile()` + barrido |
| Q-V6-018 | P2 | Rótulo «HOCCHILA» en la textura del inventario | «MOCHILA» regenerado |
| Q-V6-019 | P2 | Voces de audio podían sumar >1 sin limitador | `DynamicsCompressor` + techo, medido |
| Q-V6-020 | P2 | Brazos flotantes en ataque/daño del protagonista | Frames corregidos |
| Q-V6-021 | P2 | Criaturas y habitantes con una sola pose | 66 frames de actividad |
| Q-V6-022 | P2 | Indicador único para cinco situaciones | 5 estados excluyentes |

## 6. Pendientes (no se rebaja severidad para cerrar)

- **Q-V6-014 (aldea, P1 parcial)**: la calle principal es continua y transitable,
  pero `nav.findPath` aún no conecta **todas** las casas con la plaza en la
  colocación de demo. Vía siguiente: generar las rampas en el mismo bucle que
  coloca cada casa, con su `doorX` real y la superficie posterior a construir.
- **Q-V6-027 (subsuelo, P3)**: el muro de subsuelo se ancla a la primera tesela
  sólida visible; una columna sólida aislada deja un borde recto. Hay un parche
  propuesto en `INFORME-C.md §6` **no aplicado**: cambia el comportamiento
  verificado de V.5 («aire encerrado») y no hay medición que demuestre mejora.
- **Q-V6-028 (indicador, P3)**: el estado `out-of-reach` no es alcanzable con
  ratón porque `tileAt` recorta la selección a la caja de puntería (x±2, y+3)
  y el alcance es 2.5. Se conserva como defensa.
- **Hardware**: sin dispositivo Android real; táctil validado por emulación CDP.
  Sin salida de audio en la máquina: el audio se midió (Web Audio offline), no se
  escuchó.
- **Firefox**: el job de CI instala Firefox + geckodriver y ejecuta
  `tests/firefox-smoke.mjs`; en local no hay Firefox y la suite sale `SKIP`.
  No cubre audio real ni WebGL.

## 7. Comparativas visuales

`evidencias.html` → sección «Etapa V.6»:

- **Zoom vertical** 390×844: V.5 (56 px) frente a V.6 normal (81 px) y cercano
  (106 px), más exploración y construcción; 844×390, 1366×768 y 1920×1080.
- **Libro de recetas**: lista con nombres legibles, búsqueda, categorías,
  filtro, faltantes, patrón, autorrelleno correcto y rechazo con bolsa llena.
- **Pistas contextuales**: banda de una línea.
- **Indicadores de construcción**: seleccionable, válido, inválido,
  interactuable.
- **Criaturas y protagonista**: GIFs lentos (marcha, salto, ataque, minería,
  uso, escalada, criaturas pastando/andando).
- **Aldea V.6**: plaza, pozo, calles y casas.
- **Arte**: rótulo MOCHILA antes/después; sostenidos ampliados 4× en ambas
  orientaciones.

## 8. Pruebas ejecutadas

Batería integrada (`node tests/run-all.mjs`, **36 suites**, servidor propio):
ver §12 para el resultado de la corrida final. Suites nuevas de la etapa:
`persistence-v6` (16), `build-v6` (16), `recipebook-v6` (37),
`touch-zoom-v6` (153), `profile-leak` (5). `agriculture-probe` pasa de 46 a
49 asserts y `progression` de 54 a 56.

Repeticiones aisladas durante la integración (cada una con su salida pegada en
el informe del frente o en `QUALITY_V6.md`):

| Suite | Resultado |
|---|---|
| `agriculture-probe` | **49/49** (tras corregir NaN, escalera de 2, pilar sin paseo imposible y apoyo de las dos columnas del cuerpo) |
| `progression` | **56/56** (una corrida previa falló el total de bolsa tras recargar; ver Q-V6-025) |
| `v6-build-probe` | 16/16 ×3 |
| `v6-recipebook` | 37/37 ×3 |
| `v6-touch-zoom` | 153/153 |
| `persistence-v6` | 16/16 |
| `verify-c` (táctil V.5) | 30/30 (tras devolver el apuntado al dedo restante tras la pinza) |
| `animals-probe` | 34/34 (la sonda diurna ya no cuenta acechadores de la noche anterior) |
| `profile-leak-verify` | 5/5 (SIGKILL + barrido) |
| `mesa-probe` | PASS |
| `etapa5-world-probe` / `etapa5-npcs-probe` | 25/25 / 23/23 |

La primera corrida completa de la batería se hizo con los frentes aún
trabajando y falló por carga (3 asserts de tiempo en `progression`); la
segunda, en solitario, falló 4 suites (2 por esperas de estado del arnés ya
corregidas, `agriculture` y `progression`). La corrida final está en §12.

## 9. Benchmarks

Ver `PERFORMANCE.md` §«Etapa V.6». Resumen:

- **Arranque (máquina en solitario)**: FCP del splash ~32 ms en las tres
  versiones. Con la sonda común de 3 corridas frías: primer canvas V 241 ms ·
  V.5 243 ms · **V.6 305 ms**. Con `boot-phases` (5 corridas): V.6 primer canvas
  352.6 ms · mundo completo 352.7 ms · interactivo 398.2 ms (sonda de 3: 305 /
  299 / 338 ms). **No hay mejora de arranque por V.6**: suma ~60 ms por más
  módulos y 66 frames de actividad.
- **Frame pacing (9 escenas × 4 resoluciones)**: p50 = 16.7 ms en 107 de las 108
  celdas (la excepción: `menu` 1920×1080 en V.6, 33.3 ms); a 1920×1080 p95/p99 suben de 16.7 (V) a 33.4 ms (V.5/V.6) por el
  viewport a pantalla completa (render 9 → 19 ms, ~2× píxeles). Por debajo de
  1366×768 el render ronda 1 ms.
- **Subsuelo**: coste diferencial `render(cave) − render(idle)` = +1,2 ms a
  1920×1080 y ≈0 a 390×844; no se cachea porque la medición no lo justifica.
- **Memoria**: heap 8.4 (V) · 10.9 (V.5) · 14.9 MB (V.6).
- JSONs públicos: `evidencias/perf-v6-{v,v5,v6}.json` y
  `evidencias/boot-phases-v6.json`.

## 10. Revisiones independientes

- **Crítico ronda 1** (`hy4-flash`, sobre el commit de persistencia `ee92a65`):
  16 ataques, **0 CONFIRMADOS**, veredicto APROBAR. Dos observaciones P3
  aplicadas después: la suite ahora verifica que la descarga se dispara (nombre
  seguro + bytes) y el mensaje de estado no promete el portapapeles si también
  falló.
- **Crítico ronda 2** (`hy4-flash`, etapa integrada `4a2754e`): **APROBAR CON
  CONDICIONES**, 2 CONFIRMADOS y 1 incierto resuelto después:
  - C2-01 (P1): a 390×844 el libro de recetas se abría como panel lateral de
    126 px tapando 16 ranuras del inventario → ahora es una **hoja modal ancha**
    con su X dentro de pantalla; `v6-recipebook` gana un assert vertical
    (38/38).
  - C2-02 (P3): «p50 = 16.7 ms en las 108 celdas» era falso en una celda →
    rectificado a «107 de las 108» en `PERFORMANCE.md` y esta entrega.
  - C2-05: pista recortada a 390 px → `HintBanner` reduce la fuente hasta 11 px
    antes de recortar, y los textos se acortaron.
  - Descartó (verificado OK): precisión de apuntado en los 5 zooms (35/35),
    zoom guardado al recargar, `placedThisPress`.
- **Crítico ronda 3** (`hy4-flash`, `8ed0ca3`): **APROBAR CON CONDICIONES**, 3
  CONFIRMADOS menores, los tres corregidos:
  - C3-01 (P2): la primera pista decía «mochila (E)» y en táctil no hay tecla E
    → texto sin tecla.
  - C3-02 (P3): `Q-V6-024` duplicado con dos significados → renumerado
    (`Q-V6-027/028` para los pendientes de subsuelo e indicador).
  - C3-03 (P3): ternarios muertos en `hints.js` avisaban de «abrir horno/cofre»
    antes de colocarlos → solo cuando el bloque está colocado.
- **Firefox real en CI**: el job `firefox-smoke` instala Firefox desde el
  tarball oficial + geckodriver y ejecuta `tests/firefox-smoke.mjs` por
  WebDriver puro. Resultado en CI: **7/7** (arranque, canvas pintado,
  localStorage, teclado real, GUI E abre/cierra, sin errores JS). En local no
  hay Firefox: la suite sale `SKIP` con código 0, nunca PASS falso.

## 11. Limitaciones

- Sin dispositivo Android real: el táctil se valida por emulación CDP.
- Sin salida de audio en esta máquina: el audio se revisa midiendo la síntesis y
  la ganancia en `OfflineAudioContext`, no escuchándolo.
- Sin Firefox local: se prueba en CI por WebDriver (o `SKIP` honesto).
- La máquina tiene 7,2 GiB de RAM y 8 hilos; los tiempos absolutos de arranque
  en headless con raster software no extrapolan a un móvil.

## 12. Enlaces

- Juego: https://leonisaurov.github.io/minecraftsito-patatero/
- Evidencias: https://leonisaurov.github.io/minecraftsito-patatero/evidencias.html
- CI: _(al publicar)_

## 12. Cierre

- **Batería integrada (36 suites) en CI: PASS 36/36 · `RUN-ALL OK`** sobre
  `79fa960` (run `50719983676`: job `tests` en verde y `firefox-smoke` 7/7 en
  Firefox real). El commit de cierre de esta documentación dispara su propia
  corrida; no cambia código de juego.
- **Suites nuevas**: `persistence-v6` (16), `build-v6` (16), `recipebook-v6`
  (38, con el assert vertical del libro modal), `touch-zoom-v6` (153),
  `profile-leak` (5). `agriculture-probe` 49/49 y `progression` 56/56.
- **Firefox real en CI**: Firefox oficial (tarball de Mozilla) + geckodriver,
  WebDriver puro sin dependencias npm: arranque, canvas pintado, localStorage,
  teclado real (x 10 → 13,09 al pulsar `d`), GUI con `E`, sin errores JS → 7/7.
  En local no hay Firefox y la suite sale `SKIP` con código 0.
- **GitHub Pages**: publicado el commit `79fa960`
  (run `50719983671` de Pages en verde); `game.html` y `evidencias.html` responden
  200 desde `https://leonisaurov.github.io/minecraftsito-patatero/`.
- **Rondas de críticos**: 3 rondas independientes (`hy4-flash`): r1 persistencia
  (APROBAR, 0 confirmados), r2 etapa integrada (APROBAR CON CONDICIONES: 2
  confirmados, corregidos), r3 (APROBAR CON CONDICIONES: 3 confirmados menores,
  corregidos). Todo lo CONFIRMADO está corregido y re-probado; nada quedó
  aprobado «de palabra».
- **Registro**: `QUALITY_V6.md` reúne 60 entradas (orquestador, 5 frentes y
  críticos); descontando duplicados entre frentes (A-2 = Q-V6-001, A-5 =
  Q-V6-015, C-06 = Q-V6-018, …) son **46 defectos distintos corregidos y 3
  pendientes abiertos** (aldea P1 parcial, subsuelo P3, estado `out-of-reach`
  P3). Ningún pendiente se rebajó de severidad para cerrar.
- **main y legacy intactas**; todo el trabajo está en `integrate-on-remote`.
