# PERFORMANCE — Método de medición, optimizaciones y resultados

## Método de medición

El arnés es `perf.mjs` (fuera del repo, en
`/data/home/Develop/.tmp/consolidacion-20261211-O2pL0h/perf.mjs`), sobre el
helper CDP `cdp.mjs` del mismo directorio:

```
node perf.mjs http://127.0.0.1:8765/ <tag>   # escribe perf-<tag>.json
```

Qué hace, paso a paso (`perf.mjs:1-60` aprox.):

1. Lanza Chromium headless a 1280×720 y navega a `game.html?world=debug`
   (mundo efímero plano, sin variar semilla entre corridas).
2. Espera `window.__game.snapshot` (hasta 20 s) y deja asentar 600 ms.
3. **Idle**: mide deltas entre frames de `requestAnimationFrame` durante
   3 s (descarta el primer intervalo) y calcula media, p50, p95, p99, máx,
   fps equivalente y memoria JS si está disponible.
4. **Moving**: mantiene `ArrowRight` pulsada 3 s con el mismo muestreo.
5. Guarda el JSON con `tag`, `base`, `load_ms` y ambas series.

Condiciones y sesgo conocido (declarado, no maquillado): en Chromium
headless, `requestAnimationFrame` sufre **throttling**, así que la media
sale muy sesgada al alza por frames espaciados artificialmente. Por eso
en esta medición el valor representativo es el **p50** (intervalo típico
entre frames), no la media ni el fps derivado de ella. Comparar «antes»
y «después» solo tiene sentido con el mismo arnés, la misma ventana
(1280×720), el mismo mundo (`debug`) y el mismo criterio (p50).

## Optimizaciones ya presentes en el código

No son promesas: están en el árbol integrado y se miden con el arnés de
arriba.

- **Chunk LRU de 64 y cachés auxiliares acotadas** (`game/map.js:15-16`):
  los chunks de 16×16 viven en una LRU con tope `MAX_CHUNKS = 64`; las
  cachés auxiliares (`heightAt`, nivel de agua…) usan otra LRU de 64
  (`map.js:16,236` aprox.). Nada crece sin límite al explorar.
- **`getXY`/`generateXY` sin asignar `Cord` por frame** (`map.js:535,572`):
  el bucle de terreno y la física consultan por coordenadas numéricas;
  `isSolidAt` (`game/blocks.js:38-45`) hace lo mismo en el hot path de
  colisión con caída a `get({x,y})` solo en stubs sin `getXY`.
- **Overlay offscreen con dirty + bbox recortado**
  (`ui/ViewRoot.js:26-29,53-55,108-176`): el overlay se pinta a un canvas
  fuera de pantalla; `tick()` solo repinta si `_dirty` y blitea recortado
  al bbox de las vistas visibles (`#visibleBounds`); sin vistas visibles
  no hay blit. `invalidatePaint()` marca repintado **sin** re-layout.
- **HUD de supervivencia rasterizado** (`ui/SurvivalHud.js:44-45,51-81`):
  los iconos se rasterizan una vez en canvas offscreen (20 `drawImage`
  por frame en vez de ~950 `fillRect`); además `Survival` rellena siempre
  el mismo objeto `#hudValues` en vez de asignar uno nuevo por frame
  (`survival.js:214-224`).
- **Sin blit de aire** (`game/camera.js:122-126`): el bucle de terreno
  salta la celda `air` comparando por `idOf(block) !== 'air'` (no por
  identidad de objeto).
- **Costes de menús acotados**: la mesa consume solo al fabricar con sitio
  y el resultado es derivado (no se copia a la bolsa hasta entregar,
  `ui/WorkbenchView.js:234-256`); el presupuesto del bloque de comandos es
  de 8 ejecuciones/tick como máximo (`game/commandblock.js:11`).

## Resultados medidos

Línea base «antes» (medida por el orquestador en esta consolidación,
conservada en `perf-antes.json` del arnés): mundo `debug`, 3 s idle,
Chromium headless 1280×720.

| Serie | Etiqueta | mean (ms) | p50 (ms) | p95 (ms) | fps* | load_ms |
|---|---|---:|---:|---:|---:|---:|
| antes | debug-idle | 36.343 | **16.7** | 83.3 | 27.5 | 3104 |
| antes | debug-moving-right | 35.247 | **16.7** | 83.3 | 28.4 | 3104 |
| después | debug-idle | 45.453 | **16.7** | 83.4 | 22.0 | 5115 |
| después | debug-moving-right | 35.292 | **16.7** | 83.4 | 28.3 | 5115 |

\* El fps se deriva de la media sesgada por el throttling headless; se
incluye solo por fidelidad al JSON del arnés. El dato comparable es el p50.

La fila «después» se midió con el mismo `perf.mjs` sobre el árbol
integrado final (`perf-despues.json`), sin agentes en paralelo:

- **p50 idéntico (16.7 ms)** en idle y en movimiento: el intervalo típico
  entre frames no cambió tras la consolidación (sigue en el tope de
  60 fps del rAF headless). Sin regresión medible en el frame típico.
- La media idle sube (36.3 → 45.5 ms) por un único frame de 183 ms
  (p99): varianza del throttling headless, no una tendencia (en
  movimiento la media es prácticamente la misma: 35.25 → 35.29 ms).
- `load_ms` sube (3104 → 5115 ms, una muestra por tanda): la
  consolidación añade módulos (minería, mesa, cofre, bloque de comandos,
  held, CloseButton) y texturas nuevas que cargar en el primer arranque.
  Es una sola muestra con varianza alta de headless; no se afirma más
  precisión que «arranca en ~3-5 s en este entorno».

Las optimizaciones de arriba están verificadas en código; el delta
cronometrado honesto es: **frame típico sin cambio, coste de arranque
mayor por contenido nuevo**. En dispositivo Android real no se midió
nada en esta sesión (solo emulación), y no se extrapolan estos números.

## Segunda consolidación: medición de A y conclusión rebajada

Arnés propio en el repo: `tests/perf-cons2.mjs` (cabecera líneas 1-18),
que escribe `tests/results/perf-cons2-<tag>.json`. Método:

- **10 corridas frías** (perfil de Chromium nuevo) + **10 calientes**
  (mismo perfil recargando), idle+moving de 5 s con mean/p50/p95/p99/máx y
  tiempo de carga.
- **Fases** sim/render/UI desde `__game.debug().perf` y un **bucle
  síncrono sin rAF** (N actualizaciones de mundo a dt fijo) para separar
  el coste real del throttling headless.
- Coste de hooks `notify` con/sin listener, guardados
  (edits/supervivencia), **exploración de 60 s** caminando (chunks, heap,
  cords), **escena pesada** (50 hornos + 20 bloques de comandos, 5 en
  `repeat`) y mods on/off (test-mod).

Resultados reportados por el frente A sobre el árbol integrado (los JSON
de esa corrida viven en su worktree, no en este árbol; no se copian
números que no estén aquí):

| Medida | Resultado (moving salvo nota) |
|---|---|
| Carga fría (mediana de 10) | 5222 ms [4103–6111] |
| Carga caliente (mediana de 10) | 2297 ms |
| Fase sim | ≈ 0.78 ms/frame |
| Fase render | ≈ 1.71 ms/frame |
| Fase UI | ≈ 0.11 ms/frame |
| Bucle síncrono sin rAF | 0.187 ms/iteración |

Conclusión oficial, literal y rebajada: **«sin regresión detectada sobre
el ruido del entorno headless»**. No se afirma «sin culpable»: el suelo
de ruido (rAF con throttling, raster software, servidor estático local)
impide aislar culpables concretos, y las cargas bajo servidor local no
representan un despliegue con CDN/HTTP2.

**No se aplicaron optimizaciones a partir de esta medición**: A midió y
concluyó; no hubo cambios de rendimiento derivados de estos números. La
única reducción de peso de cons2 vino del frente C por otra vía —las
texturas de herramientas/stick/carbon bajaron a 256 px, p. ej. `pico.png`
1141 B y `stick.png` 884 B en disco (`tools/generate_graphics.py:1135-1142`)—,
que llega como contenido, no como optimización medida.

## Etapa III (Mundo Vivo): presupuestos nuevos y qué se midió

La frase honesta de cons2 sigue intacta —«sin regresión detectada sobre
el ruido del entorno headless»— y era sobre cons2, **sin optimizaciones
aplicadas** a partir de aquella medición. En Etapa III no se rehizo el
benchmark global: solo se midieron luz y partículas dentro de
`world-probe`, y el resto son **presupuestos duros en código**, no
cronómetros nuevos:

| Sistema | Presupuesto (en código) |
|---|---|
| Entidades vivas | 400 instancias máx. en el host (`entities.js:30`); IA de behavior a 4 Hz escalonada (`entities.js:31,649`) en vez de por frame |
| Spawner natural | Tick de 2 s con **4 intentos** (`spawn.js:28-29`); retirada de naturales >48 tiles en el mismo tick |
| Granjas | Reloj aplicado 1 vez/s; **32 materializaciones/s** como máximo (`farms.js:49-50`), solo cultivos en pantalla o con etapa lista |
| Luz | Offscreen invalidada por `onSet`/hora/resize; coste por frame ≈ 0 sin cambios y recompute reportado por C en **<0.5 ms** (`lighting.js:6-10`) |
| Partículas | Pool de **300** vivas con swap-remove (`particles.js:6,25`) |
| Audio | Throttle mínimo de 30 ms por sonido y tope de **24 voces** (`audio.js:46-58`) |

No se inventan cifras nuevas: los JSON de benchmarks de cons2 se
conservan fuera del repo (`.tmp`, worktree world-a
`tests/results/perf-cons2-*.json`) y no están en este árbol; los números
válidos siguen siendo los de la sección cons2 de arriba.

## Etapa IV (Ingeniería): comparativo honesto y presupuestos nuevos

Mismo arnés que cons2 (`tests/perf-cons2.mjs`, JSONs públicos en
`evidencias/perf-cons2-etapa3base.json` y
`evidencias/perf-cons2-etapa4base.json`) más el arnés de estrés nuevo
`tests/perf-etapa4.mjs` (JSON en `evidencias/perf-etapa4-etapa4.json` y
copia en `tests/results/perf-etapa4-etapa4.json`).

**Comparativo III → IV**: p50 de frame **16.7 ms en ambas** etapas
(cons2 Etapa III base y Etapa IV base, mismo criterio p50 headless).
Conclusión literal y rebajada, igual que en cons2: **sin regresión
detectada sobre ruido headless**. Hay varianza de carga entre tandas
declarada (el throttling de rAF y el raster software no aíslan
culpables) y **no se afirma mejora alguna**. Los presupuestos de la
Etapa IV son duros por código, no cronómetros del frame típico:

| Sistema | Presupuesto (en código) |
|---|---|
| Señales | Tick lógico 100 ms; **1500 evaluaciones/tick** con diferido al siguiente (`signals.js:31-32`; `circuits.js:789`); tope **20000 nodos** (`signals.js:33`); radio activo **≤64** (`signals.js:34`); orden determinista |
| Transporte | Paso de **400 ms** propio (`TRANSPORT_SECONDS`, `auto.js:44`); TTL de conducto 64 saltos (`auto.js:47`) |
| Máquinas | **200 máquinas/tick** en el host (`machines.js:39`); radio activo ≤64 (`machines.js:40`) |
| Bloques de comandos | **8 ejecuciones/tick** global compartido; cadena depth < 8 (`commandblock.js:18-19`) |

**Estrés medido** (`evidencias/perf-etapa4-etapa4.json`, headless):

- Circuitos de 100/1000/5000 nodos: el de 5000 asienta en **4 ticks**
  (~6617 evaluaciones en total) y en régimen estable reporta ≈ **0 ms**
  por paso.
- Oscilador en anillo quemando presupuesto: **1500 evaluaciones** por
  tick (acotado por diseño) a **0.7 ms/tick** (p50 del arnés).
- Transporte con 500 conductos: entrega la pila completa; máx.
  **0.5 ms/step** (con radio activo: la fase 2 se acerca al jugador
  antes de entregar, no es búsqueda global).
- 200 fábricas: **0.4 ms/tick p50**.

Son techos de los presupuestos duros, no promesas de dispositivo: en
Android real no se midió nada en esta etapa (solo CDP/emulación), y no
se extrapolan.

## Etapa V.5 (frente A): arranque, p50 por resolución y sesión larga

> **Corrección de V.6 (Q-V6-015).** La tabla siguiente se publicó como
> «primer frame de canvas 3406 → 596 ms». **Es falso**: los 596 ms son el
> **FCP de la pantalla de carga** (splash temático), no el primer fotograma
> jugable. El propio arnés medía el primer `clearRect` del canvas en **3800 ms
> después**, es decir *peor* que los 3406 ms de la base. No hay ninguna mejora
> demostrada del arranque jugable en V.5; lo que mejoró fue la *percepción*
> (documento con contenido temático en <800 ms) y el peso de la fuente. Los
> números originales se conservan abajo sin retocar para que la corrección sea
> auditable. La medición correcta, con las cinco fases separadas, está en la
> sección «Etapa V.6» de este documento.

### Fases del arranque: qué se mide y qué significa

A partir de V.6 el arranque se mide **por fases separadas**, porque agregarlas
en un solo número es lo que permitió la confusión anterior:

| # | Fase | Marca | Qué significa |
|---|---|---|---|
| 1 | Documento | `responseStart`/`domContentLoaded` | el HTML llegó y se parseó |
| 2 | Pantalla de carga | FCP + `__bootMarks.splash` | hay algo pintado (splash temático) |
| 3 | Primer frame de canvas | primer `clearRect` | el canvas ya pinta, aunque el mundo no esté |
| 4 | Primer frame de mundo completo | `__bootMarks.worldReady` | terreno + entidades + HUD dibujados |
| 5 | Primer momento interactuable | `__bootMarks.interactive` | `setUpdate` activo, splash retirado y `isUiBlocking()` falso |

La fase 2 es **presentación**; las fases 3-5 son **jugabilidad**. Sólo las
fases 4 y 5 sirven para afirmar que el arranque jugable mejoró.

Arnés: `/data/home/Develop/.tmp/pulido-V5/evidence/a/measure-boot.mjs`
(con `PerformanceObserver` de paint y un `*Rect` interceptado en el contexto
del canvas). Mismo Chromium headless, caché fría (perfil nuevo por corrida),
1280×720, `game.html?world=debug`, 3 corridas. Capturas en
`/data/home/Develop/.tmp/pulido-V5/evidence/a/`.

| Versión | FCP mediano | primer frame canvas mediano | fuente en disco |
|---|---:|---:|---:|
| antes (`946248f`) | 416 ms* | 3406 ms (primer `clearRect`, 3 muestras: 3188/3406/3488) | 2.834.952 B |
| después | **596 ms** (408/700/688) | 3800 ms (3188→3510/3800/4804; ruido alto) | 191.508 B |

\* En la base el "contenido" del FCP era la insignia de prueba sobre un
`<body>` blanco: el canvas no pintaba hasta ~3,4 s. Después, el FCP es el
splash temático del documento (fondo turquesa + texto), que tapa el canvas
hasta el primer frame real. **Objetivo <800 ms cumplido en las 3 corridas
con caché fría local**; el tiempo hasta el frame jugable sigue dominado por
las ~143 texturas y el throttling headless, no por la fuente.

`tools/font_subset.py` genera el subconjunto sin dependencias (índices de
glifo conservados para no invalidar GPOS/GSUB). `tests/font-bitmap-verify.mjs`
compara 435 pares carácter×tamano (píxeles + ancho de avance): 426 idénticos;
9 desviaciones de 1 px en `ª`, `²`, `º` — caracteres que sólo aparecen en
comentarios del código. La misma desviación la produce `pyftsubset` de
fontTools (evidencia `font-*.log` en la ruta de arriba), así que se documenta
como limitación conocida del subconjunto y no como cambio de texto jugable.

### p50/p95/p99 por resolución y escena

Arnés en el repo: `tests/perf-v5.mjs` (sin dependencias, emite JSON con
p50/p95/p99, frame más largo, heap y estado). Mismo arnés ANTES (snapshot
`git archive 946248f`, servido en :8811) y DESPUÉS (worktree integrado,
:8801), **3 repeticiones** de 800 ms por escena (4 resoluciones × 6 escenas),
con los otros frentes activos. JSONs: `perf-{antes,despues}-{1,2,3}b.json`.

Mediana de las 3 corridas, p50 en ms:

| Resolución | idle | moving | minando | 20 entidades | circuito | menú |
|---|---:|---:|---:|---:|---:|---:|
| 1920×1080 antes / después | 100 / 100 | 100.1 / 100 | 116.7 / 100 | 100 / 100.1 | 116.7 / 116.7 | 100 / 133.3 |
| 1366×768 antes / después | 83.3 / 99.9 | 66.7 / 83.3 | 16.7 / 83.4 | 66.6 / 83.3 | 16.7 / 83.3 | 83.3 / 83.4 |
| 844×390 antes / después | 16.7 / 83.3 | 16.7 / 66.6 | 66.6 / 83.3 | 16.7 / 16.7 | 16.7 / 16.8 | 66.7 / 16.7 |
| 390×844 antes / después | 16.7 / 16.7 | 16.7 / 83.3 | 33.4 / 83.3 | 16.7 / 16.7 | 16.7 / 16.7 | 16.7 / 83.3 |

**Conclusión honesta: NO se puede afirmar «sin regresión de p50».** De 24
celdas, 12 suben, 2 bajan y 10 quedan iguales; el comparativo incluye los
commits `dfa4631` y `f8a4705` que se integraron en medio (HUD contextual,
luz, geometría de cámara), además de 5 `run-all` simultáneos (load average
16 sobre 8 hilos) durante las mediciones. El criterio válido en este entorno
sigue siendo p50, no la media ni el fps: el rAF headless salta entre 16.7 y
200 ms por throttling, y el frame más largo observado fue 500,1 ms. No se
atribuye ninguna subida a `canvas.js` (su cambio no añade trabajo por frame).
Vía siguiente: repetir el mismo arnés con la máquina en solitario y separar
el efecto de los commits de cámara/luz antes de aceptar o descartar la subida.

### Sesión larga

Arnés: `tests/long-session-v5.mjs` (GC forzado, `Runtime.getHeapUsage`).
2000 teselas, 100 aperturas/cierres de creativo y 5 mundos nuevos.

| Fase | heap ANTES | heap DESPUÉS | chunks (antes/después) | vistas | listeners vivos |
|---|---:|---:|---|---:|---:|
| inicio | 4,52 MB | 4,47 MB | 11 / 10 | 7 / 7 | 75 / 75 |
| 2000 teselas | 4,74 MB | 4,68 MB | 64 / 64 (tope) | 7 / 7 | 75 / 75 |
| 100 menús | 5,08 MB | 4,92 MB | 64 / 64 | 7 / 7 | 75 / 75 |
| mundo 5 | 25,23 MB | 24,89 MB | 28 / 8 | 7 / 7 | 77 / 77 |

Chunks, entidades, vistas, listeners y temporizadores se mantienen acotados;
el crecimiento de heap y de claves `localStorage` al cambiar de mundo es
estado persistido nuevo (idéntico antes y después), no fuga.

## Etapa V.6 — arranque por fases y benchmark controlado (máquina en solitario)

Todo lo de esta sección se midió **sin otros trabajos en la máquina** (5 frentes
cerrados, 0 Chromium ajenos, servidor estático local), que es justo lo que
faltó en V.5. Arneses: `tests/boot-phases.mjs` (5 corridas frías) y
`tests/perf-v6.mjs` (9 escenas × 4 resoluciones, 1 s por celda). JSONs:
`evidencias/perf-v6-{v,v5,v6}.json` y `evidencias/boot-phases-v6.json`.

### Arranque: V (`d4983a3`) · V.5 (`7a2125b`) · V.6, mismo sonda y 3 corridas frías

| Fase | V | V.5 | V.6 (5 corridas, `boot-phases`) |
|---|---:|---:|---:|
| `responseStart` | 2.4 | 2.4 | **2.4 ms** |
| `domContentLoaded` | 12.9 | 12.3 | **29.8 ms** |
| FCP (pantalla de carga) | 32 | 32 | **32.0 ms** |
| Primer frame de canvas | 241 | 243 | **352.6 ms** |
| Mundo completo | — | — | **352.7 ms** |
| Interactivo | — | — | **398.2 ms** |

Lectura honesta:

- **Las cifras de V.5 «FCP 596 ms / canvas 3800 ms» no se reproducen en
  solitario**: con la máquina libre, las tres versiones pintan el primer
  canvas en 241–353 ms. Aquellas cifras se tomaron con cinco frentes y decenas
  de Chromium en paralelo; sirven para explicar la percepción del splash, no
  para afirmar una mejora del arranque jugable.
- **V.6 no es más rápida que V.5 en el primer canvas**: suma ~60 ms (243 → 305
  ms en la sonda de 3 corridas) por más módulos (pistas, zoom, libro de
  recetas, aldea) y 66 frames de actividad de criaturas. El mundo está listo en
  el mismo fotograma que el canvas y el jugador puede interactuar ~50 ms
  después.
- La pantalla de carga (FCP ~32 ms) es presentación; no se usa como métrica de
  arranque.

### Frame pacing y fases (mediana de 1 s por celda, máquina en solitario)

p50 del intervalo entre frames rAF y `render` medio de `__game.debug().perf`:

| Resolución | Escena | V p50 / p95 / p99 / render | V.5 | V.6 |
|---|---|---|---|---|
| 1920×1080 | idle | 16.7 / 16.7 / 16.8 / 9.13 ms | 16.7 / 33.3 / 33.4 / 18.16 | 16.7 / 33.4 / 33.4 / 19.27 |
| 1920×1080 | cave | 16.7 / 16.8 / 16.8 / 8.53 | 16.7 / 33.3 / 33.4 / 17.80 | 16.7 / 33.4 / 33.4 / 20.49 |
| 1366×768 | idle | 16.7 / 16.7 / 16.7 / 1.87 | 16.7 / 16.7 / 16.8 / 0.66 | 16.7 / 16.8 / 33.3 / 1.30 |
| 844×390 | idle | 16.7 / 16.7 / 16.7 / 0.79 | 16.7 / 16.8 / 16.8 / 0.66 | 16.7 / 16.7 / 16.8 / 1.20 |
| 390×844 | idle | 16.7 / 16.8 / 16.8 / 0.61 | 16.7 / 16.7 / 16.8 / 0.74 | 16.7 / 16.7 / 16.8 / 1.50 |
| 390×844 | cave | 16.7 / 16.8 / 16.8 / 0.76 | 16.7 / 16.7 / 16.8 / 0.90 | 16.7 / 16.7 / 16.7 / 1.16 |

- **p50 = 16.7 ms en 107 de las 108 celdas** (36 por versión; la excepción es la
  celda `menu` a 1920×1080 de V.6, 33.3 ms, un solo tramo de 1 s): el intervalo
  típico no cambia. p95/p99 a 1920×1080 pasan de 16.7 a 33.4 ms entre V y V.5/V.6: es el
  coste real del **viewport a pantalla completa** (V dibujaba un cuadrado de
  1080 px; V.5/V.6 llenan 1920×1080 → ~2× píxeles y ~2× `render`, 9 → 19 ms).
  Por debajo de 1366×768 el render ronda 1 ms.
- **Coste del subsuelo**: `render(cave) − render(idle)` en V.6 es **+1,2 ms a
  1920×1080** y **−0,3 ms a 390×844** (ruido). La pared se pinta por columna
  recorriendo la columna visible (`~cols+3` columnas, ≤ 21 en 1920×1080): no es
  el cuello de botella. No se cachea porque la medición no lo justifica.
- **Fases**: `sim` 0.15–0.22 ms/frame, `ui` ~0.5 ms/frame; luz, partículas y
  generación no están instrumentadas por separado en `debug().perf` (quedan
  dentro de `render`/`sim`; el arnés lo declara en `limitations`).
- **Memoria** (heap JS, 1920×1080): V 8.4 MB · V.5 10.9 MB · V.6 14.9 MB. El
  crecimiento es contenido nuevo (módulos, 66 frames de actividad, libro de
  recetas) y queda acotado: `tests/long-session-v5.mjs` ya verificó que chunks,
  vistas y listeners no crecen.
- Celdas de 1366×768 de V.6 con `render` alternando ~1 y ~13 ms: una sola
  muestra de 1 s por celda y ruido de arranque de escena; no se atribuye a
  código.

### Qué NO se afirma

- No se afirma mejora de rendimiento por V.6: el frame típico es igual y el
  arranque jugable es ~60 ms más lento que V.5 por contenido.
- No se extrapola a Android real (sin dispositivo) ni a GPU real (Chromium
  headless con raster software).
- No se aisló el coste de luz/HUD por separado del render.
