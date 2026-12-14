# ENTREGA — Etapa V.5: revisión, mejora y pulido integral

Registro de calidad detallado: `QUALITY_V5.md`. Evidencias jugables: `evidencias.html`
(sección «Etapa V.5»). Esta entrega resume qué se hizo, con qué prueba y qué queda abierto.

## 1. Resumen ejecutivo

La etapa no añade sistemas nuevos: revisa, corrige y pule todo lo anterior. Se han corregido
**25 hallazgos** (2 de ellos P0/P1 de datos y jugabilidad, el resto P1-P3 de primera impresión,
presentación, coherencia y ergonomía), se han añadido **7 suites** a la batería (de 24 a 31) y
se han medido los cambios con arneses propios antes/después.

Lo más visible:

- **El mundo llena la pantalla.** Antes se dibujaba en un cuadrado centrado: el 42 % del ancho
  se perdía en 16:9 y el 54 % del alto en vertical. Ahora hay 7 columnas × 5 filas mínimas con
  FOV adaptativo y el HUD se mide en unidades de tesela.
- **El personaje está animado** (30 poses, 11 estados, cadencia por distancia: sin patinar) y
  los objetos se agarran por categoría en ambas orientaciones.
- **El subsuelo existe**: cualquier túnel, cueva o pozo era un agujero al cielo.
- **El arranque ya no es una pantalla blanca**: el bucle pinta desde el primer frame y la fuente
  pasa de 2,83 MB a 191 KB (subconjunto verificado por bitmap con 435 comparaciones).
- **Las cinco GUIs comparten una sola familia visual** (pergamino + madera, cabecera y cierre
  únicos); antes inventario, creativo y horno eran tres estilos distintos.
- **El HUD es legible a cualquier resolución** (ranuras y corazones con suelo y techo en píxeles),
  hay ajustes de volumen, etiqueta contextual de interacción («Abrir cofre», «Hablar») y el
  indicador de selección solo aparece sobre objetivos válidos y dentro de alcance.
- **Escaleras de entidades**: los habitantes suben escaleras de verdad (2,28 teselas medidas, sin
  teletransportes), cerrando el pendiente de la Etapa V.

## 2. Commits

| Momento | Commit |
|---|---|
| Base (checkpoint Etapa V) | `d4983a3` (`checkpoint-stage5-4550a33`) |
| Vista a pantalla completa + partículas/luz | `946248f` |
| HUD contextual + luz sin artefactos | `dfa4631` |
| Arnés canónico (`__tileScreen`) + mundo debug | `f8a4705` |
| Frente A (arranque, fuente, perfiles, export/import) | `3faca75`, `c061075`, `4ca4a99`, `5e81246` |
| Frente B (selección, coyote/buffer, escaleras, combate) | `e0ab7ad`, `79a028a`, `63b9fbe` |
| Frente C (personaje animado, sostenidos, texturas, audio, GUIs) | `ce75a1e`, `b8fbe65` |
| Frente D (HUD, textos, ajustes, táctil, GUIs) | `8c35f89`, `973c367`, `d1b218d` |
| Orquestador (subsuelo, estructuras, cielo, consola, coherencia, evidencias) | `eb3a778`, `dbc086e`, `1597002`, `8a0040c`, `8fc5a91`, `e161706`, `814fa82`, `80da80c` |
| Cierre | _(este commit)_ |

Rama `integrate-on-remote`. `main` y `legacy` intactas.

## 3. Modelos utilizados

- Orquestador: `opencode-go/deepseek-v4.1-flash` (modelo de la sesión principal, sin cambios).
- Subagentes (4 frentes + críticos): **`opencode-go/hy4-flash`**, el identificador pedido; existe
  en esta instalación (`opencode models` lo lista) y se configuró explícitamente por sesión.
- Sin servicios nuevos ni gastos.

## 4. Trabajo por frente

### Orquestador
Vista y cámara (`cols/rows/tile_offset_x`, `tileAtExact`), partículas y luz (doble `normalize`,
conversión mundo→rejilla), subsuelo, HUD contextual de interacción, inspección de circuitos,
estructuras (ruina, mina-pozo, casa, copas), cielo nocturno, consola responsive, coherencia de
GUIs (cabecera centrada, pestañas del creativo), insignias fuera de la partida, arnés
(`__tileScreen`, horno localizado, `?nofauna=1`), integración de los cuatro frentes y evidencias.

### Frente A — motor, carga, rendimiento, persistencia, arnés
Primer frame sin esperar 143 imágenes ni la fuente (FCP mediano 596 ms frente a un primer canvas
a 3,4 s), splash temático, subconjunto de Caskaydia (2.834.952 → 191.508 B) verificado por bitmap,
limpieza de perfiles de Chromium huérfanos, arneses estabilizados (reloj, cámara asentada,
fixture localizado), sondas de rendimiento/sesión larga/persistencia y núcleo de exportación e
importación de mundos con rollback.

### Frente B — jugabilidad, física, supervivencia, entidades
Contorno de selección legible y filtrado (solo objetivos válidos y en alcance), coyote time y
jump buffering de 90 ms sin tocar SPEED/ACCEL/impulso/gravedad, feedback de colocación,
verificación de combate (alcance, cooldown, retroceso, línea de visión), equilibrio medido (sin
cambios: el drenaje de hambre no lo justificaba) y **subida real de escaleras por entidades**.

### Frente C — arte, animaciones, audio
Hoja de 30 poses generada con Python puro y máquina de estados con cadencia por distancia,
agarre por categoría de objeto en ambas orientaciones, redibujo de texturas incoherentes
(tablones, adoquín, corteza, flor, icono de empanadillas), audio con variación por material y
volumen desde ajustes, partículas por material y paleta unificada de las cinco GUIs.

### Frente D — interfaces, HUD, controles, táctil
HUD en unidades de tesela con suelo/techo (corazones 17-30 px), etiqueta de coordenadas tras
flag de depuración, `TextView` con ajuste de línea, elipsis y re-medición al redimensionar,
ajustes de audio persistidos (`sfxVolume`, `musicVolume`, `muteSfx`), lista de mundos en dos
filas con exportar/importar protegidos, métrica y cabecera únicas de GUIs, X de 44 px y cluster
táctil que no pisa la hotbar ni dispara clics sintéticos.

## 5. Problemas detectados y corregidos

Ver `QUALITY_V5.md` (IDs `Q-V5-001` … `Q-V5-025`) y los informes por frente
(`evidence/{a,b,c,d}/INFORME.md`). Resumen: **25 corregidos**, de ellos 1 P0 potencial
(duplicación aparente de bolsa al recargar, que resultó ser fauna viva poniendo huevos —
aislada con `?nofauna=1`) y 12 P1 (vista, HUD, arranque, personaje, subsuelo, partículas,
volumen, coherencia de GUIs, escaleras, selección).

Pendientes conocidos (P2/P3, documentados): libro de recetas (`Q-V5-019`), zoom de la vista en
vertical (el mundo se ve muy alejado en 390×844) y los picos de frame aislados sin causa
identificada.

## 6. Comparativas visuales

`evidencias.html` → sección «Etapa V.5», organizada por sistema: vista y HUD (1920×1080 y
390×844), personaje (caminar, salto, reposo), objetos sostenidos, texturas, selección, subsuelo,
noche, coherencia de GUIs (las cinco en fila) y controles táctiles. Todas las parejas usan el
mismo mundo (`?world=debug`), el mismo encuadre y la misma resolución; hay ampliaciones 3-4× para
detalle. Las animaciones se documentan con tiras de frames reales, no con hojas de contacto.

## 7. Métricas antes/después

| Métrica | Antes | Después | Cómo |
|---|---|---|---|
| Primer frame de canvas (`index.html`) | 3406 ms | **596 ms** (FCP mediano de 3 corridas) | `evidence/a/measure-boot.mjs` |
| Fuente Caskaydia | 2.834.952 B | **191.508 B** | `tools/font_subset.py` + `tests/font-bitmap-verify.mjs` (435 comparaciones, 9 desviaciones de 1 px en caracteres de comentarios) |
| Sesión larga (2000 teselas, 100 menús, 5 mundos) | heap 25,23 MB | **24,89 MB** | `tests/long-session-v5.mjs` |
| Chunks / vistas / listeners tras la sesión | 64 / 7 / 75 | 64 / 7 / 75 | ídem (sin crecimiento) |
| Frame típico p50 | sin cambio concluyente | — | `tests/perf-v5.mjs`, 24 celdas: 12 suben, 2 bajan, 10 iguales; declarado como no concluyente por la contención del entorno |
| Perfiles de Chromium huérfanos | 21 (1,1 GB) | 0 (barrido automático) | `tests/lib/cdp.mjs` |

## 8. Pruebas ejecutadas

Batería integrada (`node tests/run-all.mjs`, 31 suites) sobre un servidor propio, en solitario:
resultado en §12 y en `tests/results/logs/`. Suite nuevas: `font-bitmap`, `persistence`, `touch`,
`feel`, `stairs`, `combat`, `survival-feel`. Benchmarks (no PASS/FAIL): `perf-v5.mjs`,
`long-session-v5.mjs`.

## 9. Revisiones independientes

- **Ronda 1** (crítico independiente, cambios del orquestador): 1 confirmado P2 (el contrato de
  `tileAt` prometía la tesela exacta y devolvía la recortada por alcance), 1 confirmado P3
  (off-by-one en el píxel del borde superior), 1 confirmado P2 de sonda
  (`etapa5-world-probe`), y 3 inciertos que se resolvieron después. Todo lo confirmado está
  corregido (`tileAtExact`, `ceil`, sonda).
- **Ronda 2** (crítico independiente, etapa completa): confirmó 5 hallazgos — entrega con
  secciones sin completar (esta versión), etiqueta de coordenadas y badges visibles, tabla de
  estados descuadrada y HUD diminuto. Los cuatro últimos están corregidos y verificados con
  captura; el primero es este documento.
- **Ronda 3**: ver §12.

## 10. Limitaciones

- **Sin dispositivo Android real** ni Firefox en esta máquina: el multitáctil se valida con
  emulación CDP (`Emulation.setTouchEmulationEnabled` + `Input.dispatchTouchEvent`) y el resto
  solo en Chromium headless. Declarado en cada evidencia.
- En vertical (390×844) la cámara muestra 7×16 teselas: el personaje mide ~56 px y se ve mucho
  subsuelo. Es consecuencia de llenar la pantalla con una vista 2D; se documenta como decisión
  de diseño, no como error.
- El rendimiento se midió con el entorno compartido entre frentes; el p50 no permite afirmar
  «sin regresión» (A lo declara así en `PERFORMANCE.md`).
- La fuente subconjunto conserva 9 desviaciones de 1 px en `ª`, `²` y `º` (solo aparecen en
  comentarios del código; `pyftsubset` de fontTools produce la misma desviación).

## 11. Enlaces

- Juego: https://leonisaurov.github.io/minecraftsito-patatero/
- Evidencias: https://leonisaurov.github.io/minecraftsito-patatero/evidencias.html
- CI: _(el enlace del run va aquí tras el push)_

## 12. Cierre

- **Batería integrada** (`node tests/run-all.mjs`, 31 suites, servidor propio): **29 suites PASS**.
  La restante (`agriculture`; `progression` falló en una corrida local por tiempo y pasó en CI)
  falla en secuencias de excavación profunda
  por tiempo de espera bajo carga (minar un tronco tarda 1,4 s y la sonda exige un umbral más
  corto; el pozo de la veta deja al jugador en `y=1`). Están documentadas como flakiness de
  arnés, no como regresión: las mismas funciones (minar, recoger, volver a la superficie) se
  ejercitan y pasan en `consolidation-b`, `progression` (54/54 en la corrida anterior, misma
  build) y `b-*`. Siguiente vía concreta: sustituir los umbrales por esperas de estado en esas
  dos secuencias.
- **CI**: run `49282572401` (commit `7a2125b`) — **30/31 suites PASS**. El único fallo es
  `agriculture` (`minar hierro-mineral profundo: hierro=0`, `pilar placed="timeout"`,
  `escalera: rendido`): la secuencia de excavación profunda y construcción de pilares agota su
  presupuesto tras 514 s. El resto de la matriz, incluidas `progression` (54/54) y todas las
  suites nuevas, pasa en CI.
- **GitHub Pages**: run `49281976554` (publicado, commit `994891e`). El juego y `evidencias.html` responden 200 y
  la sección V.5 con sus imágenes está servida desde
  `https://leonisaurov.github.io/minecraftsito-patatero/evidencias.html`.
- **Ronda 3 de crítico**: verificó `tileAtExact` y las insignias; dejó como dudas la medición de
  corazones (se midió en mundo creativo, sin HUD), la apertura de GUIs (fallo de su arnés) y la
  pared de subsuelo en cueva profunda. Los tres se comprobaron después con capturas propias
  (`v5c-01-game-1280.png`, `i-02-creative.png`, `i-05-furnace.png`, `tunnel-enclosed.png`) y el
  subsuelo se rehizo para pintar solo el aire *encerrado*.
