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
