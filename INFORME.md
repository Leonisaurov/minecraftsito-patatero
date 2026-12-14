# INFORME — Frente A (V.6): rendimiento, arranque, estabilidad y pruebas

Worktree: `/data/home/.local/share/opencode/worktree/53c8b1/v6a` (detached HEAD sobre
`integrate-on-remote`, base `7a2125b`). Puerto 8801. Sin push.

## 1. Resumen

Prioridad absoluta: estabilizar `agriculture-probe.mjs` y `progression.mjs`.
La causa raíz del NaN ya estaba diagnosticada por el orquestador; la porté a este
worktree (el worktree estaba limpio en `7a2125b`, sin los cambios sin commitear
del árbol principal) y añadí la corrección de fondo que faltaba: excavación de
escalera de 2 alto efectivo con esperas de estado, asserts de posición finita /
suelo sólido / recurso recogido, y despeje proactivo del techo en el regreso.
Después dejé listos el arnés de arranque por fases, el humo de Firefox por
WebDriver puro con job de CI y el benchmark `perf-v6.mjs`.

## 2. Tabla de hallazgos

| ID | severidad | reproducción | evidencia (comando + salida) | causa | corrección | prueba | estado |
|---|---|---|---|---|---|---|---|
| A-1 | alta | `agriculture-probe` llegaba a 39/46 con `DIAG escalera: rendido` en el paso 5 | `grep -E 'DIAG escalera\|FAIL' agri-2.log` (árbol principal): cobble=7, hierro=1, 7 FAIL en cascada | escalera de 1 tesela efectiva; jugador ~1.8 teselas, el techo (py+1) bloquea el avance horizontal; `walkToX`+`clearAhead` de un solo intento | reexcavar filas py-1/py/py+1 de la columna de avance, bucle de reintentos con espera de estado "sobre suelo sólido en x-1", sin rendirse hasta agotar 5 estancamientos con diagnóstico | `agriculture-probe` (3 corridas) | ver §5 |
| A-2 | alta | NaN en `player.position` al pasar `{tx,ty}` a `mouseTile` | diff del orquestador portado: `mouseTile` valida finitos, `dx` no finito se ignora, llamadas pasan `{x,y}` | coordenadas `NaN` → `__tileScreen(NaN)` → corrección de alcance corrompía al jugador | portar los 3 cambios del orquestador | `node --check` + corridas | ver §5 |
| A-3 | media | segundo pilar `placed="timeout"` en el regreso | log del orquestador: `DIAG pilar 1/2: placed="timeout"` | techo sobre la cabeza impide el ápice `groundY+1.05`; el despeje sólo se hacía tras 2 timeouts | despejar proactivamente dos filas sobre la cabeza en la columna de subida y la contigua, antes de cada salto | `agriculture-probe` | ver §5 |
| A-4 | media | asserts ausentes tras secuencias largas | — | una posición no finita o una caída pasaban desapercibidas | asserts de `Number.isFinite`, `on_ground`+tile sólido debajo, y recurso en bolsa en ambas suites | `agriculture-probe`, `progression` | ver §5 |
| A-5 | baja | FCP 596 ms no era primer frame jugable | `PERFORMANCE.md:214-224` | splash tapaba un canvas que pintaba a ~3.8 s | marcas separadas en HTML + arnés `boot-phases.mjs` | corrida de humo | ver §5 |
| A-6 | crítica | disco al 98 % y sesión hermana muerta con `No space left on device`; 29 perfiles huérfanos (2,5 GB) | `df -h /data` antes 89–98 %; `find ~/Develop/.tmp -name '*profile*'` | `sweepOrphanProfiles` sólo miraba `OUT`; suites con `mkdtempSync` propio dejaban perfiles sin `.pid` al morir por SIGKILL/timeout | `tempProfile()` gestionado + `.pid`, `sweepOrphanProfiles()` ampliado a `~/Develop/.tmp/*profile*`, migración de 7 suites | `node tests/profile-leak-verify.mjs` 5/5 PASS | ver §5 |

### Detalle A-6 (fuga de perfiles)

- `tests/lib/cdp.mjs`: nuevo `tempProfile(prefix)` crea el perfil dentro de `OUT`
  (fallback `~/Develop/.tmp/`), escribe `.pid` y lo registra; `cleanupSync()`
  borra TODOS los registrados (no sólo `currentProfile`);
  `sweepOrphanProfiles()` barre `OUT` **y** `~/Develop/.tmp/*profile*`: borra
  si `.pid` no vive, o si es legado sin `.pid` con >2 h de antigüedad
  (así no se toca el perfil de una suite en marcha).
- Migradas: `agriculture-probe`, `progression`, `boot-phases`, `entities-probe`,
  `animals-probe`, `etapa5-npcs-probe`, `mechanisms-probe`, `etapa5-world-probe`.
- Verificación (salida real): «PASS .pid escrito … / PASS perfil existe mientras
  el hijo vive / PASS perfil sigue tras SIGKILL / PASS barrido ejecutado: 1
  perfiles eliminados / PASS perfil huérfano eliminado …», EXIT=0.

## 3. Archivos tocados

- `tests/browser/consolidation/agriculture-probe.mjs` — corrección NaN, escalera 2 alto + esperas de estado, asserts, despeje de techo en pilar, assert final duro.
- `tests/browser/consolidation/progression.mjs` — corrección NaN, mismo patrón de escalera y asserts.
- `game.html`, `index.html` — marcas `__bootMarks` (paint, clearRect, mundo, interactivo) con `performance.mark`, coste despreciable.
- `tests/boot-phases.mjs` (nuevo) — 5 fases, N≥5 corridas frías, JSON + tabla.
- `tests/firefox-smoke.mjs` (nuevo) — WebDriver puro por HTTP, SKIP honesto sin geckodriver.
- `tests/perf-v6.mjs` (nuevo) — `--tag`, p50/p95/p99, heap, fases, 9 escenas × 4 resoluciones, coste diferencial de pared de subsuelo.
- `.github/workflows/ci.yml` — job `firefox-smoke` separado, sin tocar el job Chrome.

Contratos que cambian: ninguno de juego. Sólo se añaden marcas de observación y
se corrigen arneses; las invariantes de física, persistencia y UI quedan intactas.

## 4. Cableado pendiente para el orquestador

Ninguno. Los arneses son autocontenidos y se ejecutan contra un servidor estático
en la raíz del worktree. Si se quiere `boot-phases` en CI, añadir un step:
`node tests/boot-phases.mjs http://127.0.0.1:8801/ v6` (no es PASS/FAIL).

## 5. Resultados de suites (comandos reales y salidas)

_(se rellenan al terminar las corridas)_

## 6. Riesgos, dudas y lo NO hecho

- No ejecuté la campaña de medición completa de benchmarks: el brief la reserva
  al orquestador en solitario. `perf-v6.mjs` queda preparado.
- No ejecuté la batería completa (`run-all.mjs`) salvo petición expresa del
  orquestador; las 3 repeticiones pedidas son aisladas.
- `luz`/`partículas`/`generación` no están instrumentadas por separado en
  `__game.debug().perf` (editar `game.js` es de otro frente): sus costes quedan
  dentro de `render`/`sim`. El coste de la pared de subsuelo es una estimación
  diferencial (render cueva − render idle), no un cronómetro por llamada.
- Firefox headless NO cubre audio real, WebGL (ausente) ni táctil.
- Contención durante las mediciones: otros frentes y procesos de Chromium
  huérfanos de corridas anteriores. Se reportan las cifras con ese matiz.

## 7. Arte generado

Ninguno. No se regeneraron texturas ni fuentes.
