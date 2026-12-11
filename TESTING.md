# TESTING — Cómo servir, ejecutar arneses y qué cubren

No hay tests ni CI dentro del repo: la verificación vive en arneses
externos con Chromium headless sobre un servidor estático local. Este
documento dice cómo ejecutarlos y qué resultados dio la consolidación
2026-12-11 (los conteos PASS/FAIL de la tabla son los reportados por el
orquestador desde sus worktrees; los arneses sobre el árbol integrado se
ejecutan apuntando al servidor de este repo).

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

## Arneses de la consolidación

Directorio: `/data/home/Develop/.tmp/consolidacion-20261211-O2pL0h/`
(helper común `cdp.mjs`; cada arnés imprime PASS/FAIL y sale con código
distinto de cero si falla). Patrón de uso:

```
node /data/home/Develop/.tmp/consolidacion-20261211-O2pL0h/a/verify-a.mjs http://127.0.0.1:8765/
```

| Arnés | Ruta | Qué cubre |
|---|---|---|
| A — motor/mods/comandos | `a/verify-a.mjs` | Registro de mods (pilas smelts/fuels con rollback, gamemodes, HUDs, validación estricta), comandos nuevos (`setblock`, `fill` ≤4096, `say`, `kill`, `gamerule`, `time`, `execute run\|at`), bloque de comandos (modos, cadena, presupuesto 8/tick) y errores honestos de `/summon`/`/effect` |
| A2 — comandos, segunda pasada | `a/verify-a2.mjs` | Repaso de comandos y bloque sobre la integración (`a2` vive dentro de `a/`, no en un directorio `a2/`) |
| B — supervivencia/contenido | `b/verify-b.mjs` (+ `b/verify-b2.mjs`) | Minería temporizada y grieta, herramientas y durezas, mesa 3×3, cofre de 27 ranuras, fundición dinámica (`tronco→carbon`), gamerules y progresión de recetas |
| B integrado | `b/verify-b-integrated.mjs` | Lo mismo, ejecutado contra el árbol ya integrado (es el que da 47/48, ver notas de obsolescencia) |
| C — UI/Android/arte | `c/verify.mjs` (+ `c/verify-integrated.mjs`) | `CloseButton` único y estados, X en inventario/horno/creativo, objeto en mano por tipo y swing, multitáctil con 3 punteros CDP, cluster oculto bajo menús con pulsaciones suprimidas hasta soltar, texturas nuevas y crosshair |
| Sonda de fuga §15 | `fuga-probe.mjs` (raíz del dir. de consolidación) y `c/fuga-explore.mjs` | Fuga de input: pulsación retenida que se reanuda al cerrar un menú sin soltar, y mira bajo menú (`COORDINATION.md` §10) |
| Sonda de mesa real | `mesa-probe.mjs` (raíz del dir. de consolidación) | La mesa 3×3 sobre el juego real integrado (cubre lo que el assert obsoleto de `verify-b` ya no refleja) |
| Física/puntero | `/data/home/Develop/.tmp/cam-col-verify/physics-verify.mjs` (+ `pointer-verify.mjs`) | Contrato de movimiento preservado (velocidad, sub-steps, salto) y selección de tile/puntero, fuera de la consolidación pero re-ejecutados como regresión |
| Rendimiento | `perf.mjs` | Benchmark de frames idle/moving en `debug` (ver `PERFORMANCE.md`; no es PASS/FAIL) |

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

## Notas

- Los resultados históricos de arneses anteriores a la consolidación
  (integration, worldgen, ui-port, etc.) siguen registrados en
  `README.md` §Verificación; no se re-ejecutaron como parte de esta tabla.
- `perf.mjs` no aprueba ni suspende: produce un JSON comparable (ver
  `PERFORMANCE.md`). La fila «después» ya está medida (p50 idéntico
  16.7 ms antes/después; ver allí el detalle y su sesgo headless).
- Ningún arnés forma parte del deploy: el repo no tiene herramienta de
  publicación (surge.sh sigue sirviendo la versión legacy, sin cambios en
  esta consolidación).
