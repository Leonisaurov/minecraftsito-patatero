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
| después | debug-idle | — | pendiente de medición final | — | — | — |
| después | debug-moving-right | — | pendiente de medición final | — | — | — |

\* El fps se deriva de la media sesgada por el throttling headless; se
incluye solo por fidelidad al JSON del arnés. El dato comparable es el p50.

La fila «después» queda **pendiente de medición final**: debe rellenarla
el orquestador ejecutando el mismo `perf.mjs` sobre el árbol integrado,
sin tocar el método, y pegar media/p50/p95/load del JSON resultante. Hasta
entonces no se afirma mejora numérica alguna: las optimizaciones de arriba
están verificadas en código, no cronometradas como delta.
