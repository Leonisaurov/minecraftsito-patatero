# TESTING — Cómo servir, ejecutar arneses y qué cubren

La batería vive **dentro del repo** desde `3725123`: `tests/run-all.mjs`
levanta su propio servidor estático (puerto `MCP_TEST_PORT`, defecto 8977),
ejecuta las suites en secuencia y guarda los logs por suite en
`tests/results/logs/` (`tests/run-all.mjs:1-31,44-50`). Es también lo que
corre la CI de GitHub (`.github/workflows/ci.yml`). Este documento dice
cómo ejecutarla y qué resultados dieron las dos consolidaciones (los
conteos se citan tal como los reportó el orquestador).

```
node tests/run-all.mjs            # batería completa (assets-check + navegador)
node tests/assets-check.mjs       # solo sintaxis JS y integridad de recursos
node tests/perf-cons2.mjs         # rendimiento cons2 (no es PASS/FAIL)
node tests/perf-etapa4.mjs        # estrés Etapa IV (no es PASS/FAIL; produce JSON)
```

## Servir el juego

Desde la raíz del repo, sin build (JavaScript de módulos + estáticos):

```
python3 -m http.server 8765
```

- Menú: `http://127.0.0.1:8765/index.html`
- Partida directa: `http://127.0.0.1:8765/game.html?world=<id>`
- Mundo de pruebas: `game.html?world=debug` (plano, horno colocado,
  materiales de prueba; efímero, no persiste).
- Forzar táctil en escritorio: `?touch=1`; quitarlo: `?touch=0`.
- Versión web de pruebas: GitHub Pages desde `integrate-on-remote`
  (workflow `pages.yml`; ver `README.md`).

## Arneses de la consolidación

Directorio: `/data/home/Develop/.tmp/consolidacion-20261211-O2pL0h/`
(helper común `cdp.mjs`; cada arnés imprime PASS/FAIL y sale con código
distinto de cero si falla). Patrón de uso:

```
node /data/home/Develop/.tmp/consolidacion-20261211-O2pL0h/a/verify-a.mjs http://127.0.0.1:8765/
```

| Arnés | Ruta | Qué cubre |
|---|---|---|
| A — motor/mods/comandos | `a/verify-a.mjs` | Registro de mods (pilas smelts/fuels con rollback, gamemodes, HUDs, validación estricta), comandos nuevos (`setblock`, `fill` ≤4096, `say`, `kill`, `gamerule`, `time`, `execute run\|at`), bloque de comandos (modos, cadena, presupuesto 8/tick); en cons2, `/summon` y `/effect` reales con errores claros para ids desconocidos |
| A2 — comandos, segunda pasada | `a/verify-a2.mjs` | Repaso de comandos y bloque sobre la integración (`a2` vive dentro de `a/`, no en un directorio `a2/`) |
| B — supervivencia/contenido | `b/verify-b.mjs` (+ `b/verify-b2.mjs`) | Minería temporizada y grieta, herramientas y durezas, mesa 3×3, cofre de 27 ranuras, fundición dinámica (`tronco→carbon`), gamerules y progresión de recetas |
| B integrado | `b/verify-b-integrated.mjs` | Lo mismo, ejecutado contra el árbol ya integrado (es el que da 47/48, ver notas de obsolescencia) |
| C — UI/Android/arte | `c/verify.mjs` (+ `c/verify-integrated.mjs`) | `CloseButton` único y estados, X en inventario/horno/creativo, objeto en mano por tipo y swing, multitáctil con 3 punteros CDP, cluster oculto bajo menús con pulsaciones suprimidas hasta soltar, texturas nuevas y crosshair |
| Sonda de fuga §15 | `fuga-probe.mjs` (raíz del dir. de consolidación) y `c/fuga-explore.mjs` | Fuga de input: pulsación retenida que se reanuda al cerrar un menú sin soltar, y mira bajo menú (`COORDINATION.md` §10) |
| Sonda de mesa real | `mesa-probe.mjs` (raíz del dir. de consolidación) | La mesa 3×3 sobre el juego real integrado (cubre lo que el assert obsoleto de `verify-b` ya no refleja) |
| Física/puntero | `/data/home/Develop/.tmp/cam-col-verify/physics-verify.mjs` (+ `pointer-verify.mjs`) | Contrato de movimiento preservado (velocidad, sub-steps, salto) y selección de tile/puntero, fuera de la consolidación pero re-ejecutados como regresión |
| Rendimiento | `perf.mjs` | Benchmark de frames idle/moving en `debug` (ver `PERFORMANCE.md`; no es PASS/FAIL) |
| **Cons2 — batería en el repo** | `tests/run-all.mjs` | Suites: `assets-check`, physics, pointer, consolidation a/a2/b/b2/b3/c, probes (fuga, mesa, c1, hooks), **entities** y **progression** (`tests/run-all.mjs:15-31`). Las mismas suites viven ahora en `tests/browser/consolidation/` |
| Entidades | `tests/browser/consolidation/entities-probe.mjs` | Host de entidades: spawn/física/colisión, persistencia, mod-off, `/summon` y efectos sobre entidades |
| Progresión | `tests/browser/consolidation/progression.mjs` | Recorrido completo del juego: minería→herramientas→mesa/cofre/horno, persistencia de bolsa y stash de mesa, ciclo de vida mod-off (fantasma por id, guards de versión futura) |
| Rendimiento cons2 | `tests/perf-cons2.mjs` | Frías/calientes, fases, bucle síncrono, escena pesada (ver `PERFORMANCE.md`; **no es PASS/FAIL**, produce JSON) |
| **Etapa III — animales** | `tests/browser/consolidation/animals-probe.mjs` | Especies vanilla, behaviors, combate con LOS, interact/alimentar/criar, drops con bolsa llena (1 HP + `drop-blocked`), rollback de behavior/entidad/kind/luz |
| **Etapa III — mundo** | `tests/browser/consolidation/world-probe.mjs` | Biomas montana/patatero, ciclo día/noche y persistencia de hora, luz (recompute <0.5 ms reportado), partículas y parallax |
| **Etapa III — agricultura** | `tests/browser/consolidation/agriculture-probe.mjs` | Labrar/sembrar/cosechar, tiempos seco/húmedo, crédito offline, congelación de cultivos de mod desactivado y persistencia por mundo |
| **Etapa IV — circuitos** | `tests/browser/consolidation/circuits-probe.mjs` | Tablas AND/OR/XOR/NOT, temporizador/repetidor/detector, contador, comparador, memoria SR, `cable-x` por canales, presupuesto 1500/diferido, cmdblocks v2 (cadena por facing, conditional inicial, `signal-edge` sin fantasma) y `/scoreboard`/`/execute` |
| **Etapa IV — automatización** | `tests/browser/consolidation/automation-probe.mjs` | Adaptadores (bolsa/cofre/horno/buffers) con durabilidad/meta, `transferOnce` atómico y **fuzz de conservación 600 transfers semilla 12345**, tolva/conducto/clasificador, fábrica y segadora |
| **Etapa IV — mecanismos** | `tests/browser/consolidation/mechanisms-probe.mjs` | Puerta por señal, pistón ≤4 y atascos, plataforma lanzadera, llave (rota facing / cicla cables), inspección por fachada (`circuits.inspect()`, `glidesAt`) y demos `demo-*`. Ejercita los clics por CDP: es la vía de verificación de la construcción táctil de circuitos (sin suite táctil específica nueva, ver `ANDROID_CONTROLS.md`) |
| **Etapa IV — rendimiento** | `tests/perf-etapa4.mjs` | Estrés circuitos (100/1000/5000), oscilador quemando presupuesto, transporte (10/100/500 conductos) y 200 fábricas; produce JSON, no PASS/FAIL (ver `PERFORMANCE.md` § Etapa IV) |

Capturas `antes/despues` de cada frente quedaron en los mismos
directorios (`a/`, `b/`, `c/`) junto a los arneses; no forman parte del
repo ni del deploy.

## Resultados de la consolidación (2026-12-11)

| Arnés | Entorno | Resultado |
|---|---|---|
| physics (`cam-col-verify`) | Árbol integrado (regresión) | **5/5 PASS** |
| A (`a/verify-a.mjs`) | Worktree del frente A | **31/31 PASS** |
| A2 (`a/verify-a2.mjs`) | Worktree del frente A | **18/18 PASS** |
| B (`b/verify-b.mjs`) | Worktree del frente B | **48/48 PASS** |
| B (`b/verify-b-integrated.mjs`) | Árbol integrado | **47/48** — el fallo restante es el artefacto de la nota siguiente, no un fallo del juego (lo cubre `mesa-probe.mjs`) |
| B2/B3 (`b/verify-b2.mjs`, `b/verify-b3.mjs`) | Worktree B y árbol integrado | **13/13** y **9/9** (C1 fit secuencial/takeAll parcial, C2 huérfanos, C3 stash de mesa, horno huérfano congelado, fantasma N1). Sobre el árbol integrado, `verify-b2` choca con el artefacto de doble instalación (instala su propio cofre `chestB2` además del real): la sonda equivalente contra la facade real es `c1-probe.mjs` (PASS) |
| C (`c/verify.mjs`) | Worktree del frente C | **30/30 PASS** |
| Sonda de fuga §15 | Árbol integrado | Sin fugas reproducibles tras las correcciones del crítico |
| Sonda de mesa real (`mesa-probe.mjs`) | Árbol integrado | Mesa utilizable verificada en el juego real |

## Expectativas obsoletas al ejecutar arneses de frente sobre el árbol integrado

Estos tres puntos los constató el orquestador al correr los arneses de
frente (sin adaptar) sobre el código ya integrado. No son fallos del
juego: son aserciones escritas contra estados intermedios.

1. **Asserts de `/gamerule` y `/gamemode` de mod «sin fachada»**: escritos
   contra el worktree del frente A (sin la fachada de supervivencia de B),
   esperaban el error claro «sin fachada / modo no aplicado». Sobre el
   árbol integrado esas rutas ya funcionan (`/gamerule` delega en
   `survival.listRules/setRule`; `/gamemode <registrado>` aplica vía
   `setMode`), así que `verify-a.mjs` da **29/31** en integrado con esos
   dos asserts invertidos — mejora, no regresión. `verify-a2.mjs` sí pasa
   18/18 en integrado.
2. **Assert del objeto en mano `width/angle 0.1/-52`**: las bases reales
   de `heldViewFor` son otras (`block`: 0.34×0.34, ángulo 0;
   `game/held.js:32-36`, swing pico −75°). El assert antiguo quedó
   obsoleto contra el contrato final; el frente C verifica contra las
   bases y cotas actuales (`held.js:86-115`).
3. **Doble instalación de la mesa en `verify-b`**: al ejecutar `verify-b`
   sobre el árbol integrado, el arnés instala su propia mesa además de la
   que instala el shell, y ese doble montaje es el único «fallo» del
   47/48 integrado. La sonda `mesa-probe.mjs` sobre el juego real es la
   evidencia válida para la mesa integrada.

## Resultados de la segunda consolidación (integrado, HEAD `464b6b1`)

| Prueba | Resultado |
|---|---|
| Batería local `tests/run-all.mjs` | **RUN-ALL OK** (incluye entities y progression; logs en `tests/results/logs/`) |
| `progression.mjs` | **54/54 PASS** |
| `entities-probe.mjs` | **25/25 PASS** |
| `perf-cons2.mjs` | Sin veredicto PASS/FAIL: medición (frías/calientes, fases, escena pesada); ver `PERFORMANCE.md` |

La misma batería corre en GitHub Actions (`.github/workflows/ci.yml`:
`tests/assets-check.mjs` + `tests/run-all.mjs` con Chrome headless) en
push a `integrate-on-remote`/`main` y en pull requests.

## Resultados de la Etapa III (integrado, HEAD `c269489`)

| Prueba | Resultado |
|---|---|
| `animals-probe.mjs` | **34 PASS** (reportado) |
| `agriculture-probe.mjs` | **46 PASS** (reportado) |
| `progression.mjs` | **54 PASS** (reportado; sin cambios de conteo desde cons2) |
| Batería completa en CI (`gh run list`) | **En curso al documentar** el 2026-12-13 (run sobre `c269489`); las dos corridas anteriores en la rama figuran como `failure` (commits de ajuste de probes). No se afirma CI verde hasta que esa corrida cierre en `success` |

## Resultados de la Etapa IV (integrado, HEAD `7c0c2ee`)

| Prueba | Resultado |
|---|---|
| `circuitos-probe.mjs` (`circuits`) | **50 PASS** (`tests/results/logs/18-circuits.log`) |
| `automation-probe.mjs` (`automation`) | **38 PASS** (`19-automation.log`; incluye fuzz de conservación 600 transfers, semilla 12345) |
| `mechanisms-probe.mjs` (`mechanisms`) | **34 PASS** (`20-mechanisms.log`) |
| `perf-etapa4.mjs` | Sin veredicto: JSON de estrés en `evidencias/perf-etapa4-etapa4.json` (ver `PERFORMANCE.md` § Etapa IV) |
| Batería completa `tests/run-all.mjs` | Verde salvo el *flake* histórico de pointer, ya corregido (las 404 de texturas demo que lo causaban quedaron generadas en esta etapa) |

Las tres suites nuevas corren dentro de `run-all` desde el commit
`d2a67a3` (`tests/run-all.mjs:34-36`). Evidencia pública con capturas
reales y JSONs: `evidencias.html` + `evidencias/` en el repo.

## Notas

- Los resultados históricos de arneses anteriores a la consolidación
  (integration, worldgen, ui-port, etc.) ya no viven en el repo; no se
  afirma su resultado en esta tabla.
- `perf.mjs` y `tests/perf-cons2.mjs` no aprueban ni suspenden: producen
  JSON comparable (ver `PERFORMANCE.md`).
- Los arneses **no** forman parte del artefacto de Pages: el workflow publica
  `index.html`, `game.html`, `evidencias.html`, `favicon.ico` y las carpetas
  `assets/`, `mods/` y `evidencias/` (las capturas de la página de evidencias
  se sirven desde ahí). surge.sh sigue sirviendo la versión legacy, sin cambios.

## Arnés de la Etapa V.5 (frente A)

Todos corren sobre un servidor estático propio, sin dependencias nuevas:

```
node tests/font-bitmap-verify.mjs http://127.0.0.1:8801/   # 435 pares, PASS
node tests/persistence-v5.mjs     http://127.0.0.1:8801/   # 8/8 PASS
node tests/perf-v5.mjs            http://127.0.0.1:8801/ v5  # JSON p50/p95/p99
node tests/long-session-v5.mjs    http://127.0.0.1:8801/ v5  # JSON heap/sesion
```

`tests/lib/cdp.mjs` limpia el perfil de Chromium en `exit`,
`uncaughtException` y `unhandledRejection`, y `tests/run-all.mjs` barre los
perfiles huérfanos al arrancar (en la última corrida eliminó 1). Ya no
quedan perfiles de 100 MB por suite matada por timeout.

Resultados sueltos verificados en este worktree: `consolidation-a` 31/31,
`consolidation-b` 48/48, `consolidation-b3` 9/9, `mesa-probe` PASS,
`fuga-probe` PASS, `font-bitmap-verify` PASS (9 desviaciones documentadas de
caracteres sólo en comentarios), `persistence-v5` 8/8.

Las corridas lanzadas dentro del worktree de un frente (10 y 5 suites en fallo)
coincidieron con varias baterías en paralelo — hasta 91 procesos de Chromium y
load average 16 sobre 8 hilos —: `progression`, `agriculture`, `animals`,
`circuits` y `physics` fallaban por contención (timeouts de 600 s y reloj de
juego avanzando a destiempo), no por regresiones. **Lección operativa: una sola
batería a la vez**; con el resto de frentes parados, las mismas suites pasan.

## Suites de la Etapa V.5 en `run-all.mjs`

La batería integrada pasa de 24 a **31 suites**: se añaden `font-bitmap`
(subconjunto de la fuente verificado por bitmap), `persistence` (export/import,
JSON corrupto, versión futura, cuota llena, `pagehide`, tránsito huérfano),
`touch` (multitáctil CDP, tamaños de objetivo, punteros retenidos), `feel`
(apuntado exacto, coyote/buffer, contorno filtrado), `stairs` (subida real de
escaleras por entidades), `combat` (alcance, cooldown, retroceso, LOS) y
`survival-feel` (drenaje de hambre medido). `perf-v5.mjs` y `long-session-v5.mjs`
siguen siendo benchmarks (JSON, no PASS/FAIL) y se corren a mano.

El detalle de cada sonda nueva está en el informe de su frente
(`evidence/<a|b|c|d>/INFORME.md`) y en `QUALITY_V5.md`.
