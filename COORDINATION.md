# COORDINATION — Consolidación 2026-12-11

Contrato entre orquestador y los tres agentes. Ningún agente edita fuera de su
lista; los seams de `game.js`/`camera.js`/`player.js:draw` los integra el
orquestador. Base: `a1e3eb5` (checkpoint local avanzado, rama
`checkpoint-local-20261211`); remoto `origin/main=38bd29c` está 11 commits
atrás y NO se ha hecho push en esta sesión hasta verificación final.

## Auditoría resumen (verificada en código)

- §4 resueltos: duplicado `Inventory.js` eliminado, `dt%0.1` fuera, generación
  determinista por coordenada (`game/map.js`), input bloqueado por UI modal
  (`game.js isUiBlocking` + `camera.uiAt`).
- §4 vivos: rotura instantánea en ambos modos (`game/player.js:150`), registros
  ligados a objetos gráficos (`mods/assets-bridge.js` muta `BLOCKS/ITEMS`),
  `cords` sin poda en memoria (límite solo al guardar en `shell/edits.js`).
- Física a preservar (no rediseñar): `SPEED=4.5`, `ACCEL=30` (τ≈0.15 s),
  `PLAYER_JUMP=8`, gravedad 22 → salto ≈1.45 teselas, ápice 0.36 s,
  cámara `α=1−e^(−dt/0.14)`, sub-steps 1/120 máx 6, `dt` clamp 0.05.
- Inexistentes: mesa 3×3 utilizable (`trabajo.png` huérfana), cofre, herramientas,
  fundición registrada, bloque de comandos funcional (`command` es el bedrock),
  comandos `/setblock /fill /summon /kill /effect /time /gamerule /say /execute`.
- Bugs vivos: `inventory.js` pierde el resto al tomar parcialmente el resultado
  de crafteo; `shell/furnace.js` purga contenido no entregado si la bolsa está
  llena; `player.do(ATTACK)` ignora `add_item=false` (bloque se pierde);
  objeto en mano = cuadrado 1/8 uniforme (`game/player.js:141-142`).

## Propiedad de archivos (worktrees separados desde a1e3eb5)

| Frente | Archivos propios | Prohibido |
|---|---|---|
| A Motor/mods/comandos | `assets/js/mods/api.js`, `assets/js/shell/commands.js`, `assets/js/shell/console.js`, `assets/js/shell/command-block.js` (nuevo), `assets/js/game/commandblock.js` (nuevo), `assets/js/shell/game-shell.js` (solo registro de instalaciones ajenas si se le asigna), entradas aditivas en `graphics/game_assets.js` (`bloque-comandos`) | `game.js`, `camera.js`, `player.js`, `survival.js`, `crafting.js`, `furnace.js`, `ui/*` (usa primitivas existentes) |
| B Supervivencia/contenido | `assets/js/game/mining.js` (nuevo), `game/blocks.js`, `game/crafting.js`, `game/furnace.js`, `game/survival.js`, `game/inventory.js`, `game/player.js` (solo `do()` ATTACK/INTERACT + campos swing), `game/chest.js` (nuevo), `ui/WorkbenchView.js` (nuevo), `ui/ChestView.js` (nuevo), `shell/workbench.js` (nuevo), `shell/chest.js` (nuevo), `shell/furnace.js`, `shell/debug-world.js`, entradas aditivas en `graphics/game_assets.js` (cofre/herramientas/carbón) | `game.js`, `camera.js`, `mods/api.js`, `shell/commands.js`, `shell/controls.js` |
| C UI/Android/arte | `assets/js/game/held.js` (nuevo), `assets/js/ui/CloseButton.js` (nuevo), `ui/InventoryView.js` (X + clic-fuera cierra), `ui/FurnaceView.js` (solo X), `shell/creative.js` (solo X), `assets/js/shell/controls.js`, `assets/js/inputs.js` (dueño de apuntado + `setVirtualButton`), `assets/styles/main.css`, `tools/generate_graphics.py` (texturas nuevas + crosshair reproducible; `close-button.png` huérfano se retira o se genera y se usa, decisión documentada), `index.html`/`game.html` (`<noscript>`/fallback, ayuda táctil sr-only) | `game.js`, `player.js`, `camera.js`, `mods/api.js`, `survival.js` |
| Orquestador (integración) | `assets/js/game.js`, `assets/js/game/camera.js`, `game/player.js:draw`, `shell/game-shell.js` (wiring `installMining/installWorkbench/installChest/installCommandBlock`), `graphics/game_assets.js` (resolución), docs raíz | — |

Conflicto previsto solo aditivo: `game_assets.js` (A y B añaden entradas
distintas). Se resuelve semánticamente al integrar, nunca con `--ours`.

## Contratos entre agentes

1. **Minería (B→orquestador)**: `game/mining.js` exporta
   `createMiningState()`, `updateMining(state, deps, dt)` y
   `drawCrack(state, camera)`; `HARDNESS`/`toolSpeedFor` en `game/blocks.js`.
   deps = `{player, map, tile, heldId, attackHeld, blocked, mode}` donde
   `mode` viene de `Survival.modeDef()` (ver 3). Al completar, B llama a la
   rotura real en `player.do(ATTACK, tile, {mined:true})` que respeta drops:
   si el drop no cabe, no rompe. Creativo = instantáneo vía `tryAttack` actual.
   Regla de cancelación: soltar, cambiar de tile, `blocked`, perder foco o
   salir de alcance (tile fuera de la caja de `tileAt`) resetea progreso a 0.
2. **Colocación (B)**: `player.do(INTERACT)` rechaza si la celda solapa el
   AABB del jugador y si es bedrock.
3. **Modos (B expone, A consume)**: `Survival.modeDef()` devuelve
   `{id:'survival'|'creative'|registrado, instantBreak, damage, hunger}`.
   `/gamemode` (A) acepta ids de `getRegistries().gamemodes` registrados por
   mods vía `api.registerGamemode(def)` (A); un modo registrado sin flags usa
   defaults de supervivencia y queda documentado. `Survival` expone además
   `listRules()/getRule(k)/setRule(k,v)` para `/gamerule` (A):
   `keepInventory`, `fallDamage`, `hungerDrain` (multiplicador ≥0).
4. **Fundición/combustible (A registra, B consume)**: `api.registerSmelt({input,
   inputCount, output, count, time})` y `api.registerFuel(id, seconds)`
   alimentan `getRegistries().smelts/.fuels`; `game/furnace.js` (B) trae
   defaults core (`trigo-4×2→empanadillas`, `tronco→carbón`; combustibles
   `tronco/wood 15s`, `stick 5s`, `carbón 80s`) y consulta el registro sin
   cachear referencias obsoletas tras `clearMod`.
5. **Herramientas (B)**: tabla en `game/blocks.js`: `toolSpeedFor(heldId,
   blockId)`; pico/pico-piedra ×3 piedra·horno·tierra, pala ×3 tierra·pasto,
   hacha ×3 tronco·wood·trabajo·cofre. Metadato de mod: si
   `getRegistries().items[id].tool = {speed, types[]}` existe, manda sobre la
   tabla core. Sin herramienta adecuada se mina a velocidad base (nunca
   imposible, para no bloquear la progresión).
6b. **Arranque (B)**: sin `tronco×10` inicial en partida normal (la progresión
    empieza explorando y minando el primer árbol a puño); `?world=debug`
    sigue repartiendo materiales vía `shell/debug-world.js`. `hand` empieza
    como la entrada del slot seleccionado, no como un stack regalado.
6. **Slots/inventario (B)**: `add_item(type, amount=1)` devuelve unidades
   realmente añadidas; nuevo `canFit(type, amount)`. Crafteo: tomar el
   resultado consume y, si no cabe, no consume; la toma parcial no pierde
   resto (el resultado es derivado: se recalcula consumiendo solo al entregar
   completo). `shell/furnace.js` no purga lo no entregado.
7. **Mesa/cofre (B)**: patrón `shell/furnace.js` clonado. Mesa: grid 3×3 propio
   no persistente + `InventoryGrid` de la bolsa; consume −1/celda solo al
   fabricar con sitio. Cofre: 27 ranuras, persistencia
   `mcp.world.chests.<worldId>` vía `shell/storage.js`; romperlo exige que el
   contenido quepa en la bolsa (si no, no se rompe). Apertura con clic
   derecho consumido, sin colocar bloque.
8. **Bloque de comandos (A)**: id `bloque-comandos` (textura nueva de C,
   `command.png` sigue siendo bedrock). Lógica pura en
   `game/commandblock.js`: `createCommandBlocks()`, estado por coordenada
   `{text, mode:'impulse'|'repeat'|'chain', lastResult, lastError}`,
   `executeAt(state, coord, runCommand, budget)` con presupuesto global
   8 comandos/tick e índice de cadena máx 8. Persistencia
   `mcp.world.cmdblocks.<worldId>`. Shell instala UI con primitivas `ui/`
   existentes (InputView + autocompletado del registro de comandos A) y abre
   con clic derecho sin colocar. `/execute run <comando…>` se ejecuta contra
   el registro central con `ctx.source` propagado. `/summon` y `/effect` NO
   se fingen: error informativo «no soportado en 2D» (sin entidades/efectos).
9. **Reloj (A→orquestador)**: `/time` mantiene `worldTime` en el registro de
   comandos y lo expone en `__game.shell.time` (getter); el orquestador lo
   usa para teñir el cielo en `draw()`. Si no se cablea, `/time` no se anuncia.
10. **Ocupación de input (C + orquestador)**: toda vista modal marca
    `blocksWorld=true`. Fugas verificadas en código (auditoría C) a cerrar:
    (a) pulsación retenida que se reanuda al cerrar sin soltar — `game.js`
    (orquestador) detecta el flanco a bloqueado y exige soltar todo
    (ratón/F/movimiento) antes de rearmar ataque/colocación; (b) mira y
    `look_left` bajo el menú — `Camera.update` (orquestador) congela
    `tileAt` si `isUiBlocking()`; (c) cluster táctil vivo sobre menús —
    `controls.guard()` (C) incluye `isUiBlocking()`, oculta el cluster y
    suelta las teclas sintéticas retenidas al bloquearse; (d) el botón
    táctil COLOCAR no debe tocar `mouse.x/y`: C añade en `inputs.js` una API
    `setVirtualButton('right', down)` que solo fija el estado del botón y
    la usa el cluster en vez del mousedown sintético con coordenadas.
11. **Mano (C→orquestador)**: `game/held.js` exporta
    `heldViewFor(typeOrId)` →
    `{kind:'block'|'long'|'small', gripX, gripY, length, width, angleDeg, offsetX, offsetY}`
    con override por metadato `type.hand`/`ITEMS[id].hand` (mods). El
    orquestador dibuja desde `player.draw()` usando el contexto ya espejado
    si `look_left`; B marca `player.lastSwingAt=performance.now()` en
    ATTACK/INTERACT reales para el barrido.
12. **X de cierre (C)**: `ui/CloseButton.js` único, estados normal/hover/
    presionado dibujados, área táctil ≥28 CSS px; se aplica en inventario,
    horno, mesa, cofre, creativo y consola (donde C toque).
13. **Multitáctil (C)**: punteros con `pointerId` propio: joystick (mover) +
    apuntado absoluto en el resto del canvas (fija `mouse` SOLO si ese
    `pointerId` es el dueño actual del apuntado; `pointerup/cancel` lo
    libera; apuntar nunca mina) + botones MINAR/COLOCAR/SALTAR simultáneos.
    Joystick analógico real: `controls.js` expone `axisX()` (−1..1, zona
    muerta 0.22 configurable `STICK_DEADZONE`) y `game.js` (orquestador)
    escala la aceleración por ese eje cuando el cluster está activo;
    teclado sigue siendo digital. `pointercancel` y `blur` liberan todo;
    controles ocultos si `isUiBlocking()`. Mínimo verificable: mover +
    apuntar + acción a la vez con 3 punteros sintéticos CDP, y que mover el
    dedo de apuntado con un menú abierto no cambia `selected_tile`.
14. **Arte (C)**: texturas nuevas originales vía `tools/generate_graphics.py`:
    `cofre`, `bloque-comandos`, `pico`, `pico-piedra`, `pala`, `hacha`,
    `carbón` (ids de `BLOCKS/ITEMS` en minúsculas español salvo `pico-piedra`).
    Ejecutar el generador y commitear los PNG resultantes.

## Verificación por agente (Done)

Cada agente entrega en su worktree: `node --check` limpio en sus archivos,
arness CDP propio en `~/Develop/.tmp/consolidacion-20261211-O2pL0h/<frente>/`
con PASS/FAIL impreso, y capturas `antes/despues` si toca UI. El cierre exige
ronda `critico` (modo B) con 0 CONFIRMADO tras integrar.

---

# Segunda consolidación (2026-12-11, desde d696aa0)

Checkpoint: `checkpoint-cons1-d696aa0`. Los arneses viven ahora en
`tests/` del repo (`node tests/run-all.mjs` levanta su propio servidor;
CI en `.github/workflows/ci.yml`). Rutas relativas para Pages/subdirectorio
supuesto: HTML y `dry()` sin `/` inicial (C), catálogo de mods y rutas de
loader sin `/` inicial (A). La versión pública de pruebas va por Pages
desde `integrate-on-remote` (workflow `pages.yml`, identidad visible en
el HTML); `main` intacta.

## A — Entidades, efectos, comandos metadata, rendimiento
Archivos: `mods/api.js`, `mods/loader.js`, `shell/commands.js`,
`shell/console.js`, `game/commandblock.js`, `shell/command-block.js`,
`game/effects.js` (nuevo), `game/entities.js` (nuevo),
`shell/entities.js` (nuevo), `game/world.js` (gancho de gravedad),
hunks de instrumentación en `game.js` (solo temporización sim/render/UI en
`__game.debug().perf`), `mods/test-mod/*`, `tests/perf-cons2.mjs` (nuevo),
`tests/browser/consolidation/entities-probe.mjs` (nuevo). Prohibido tocar
`player.js`, `mining.js`, `survival.js`, `ui/*`, `inputs.js`, `controls.js`.

- `registerEntity({id, texture, width, height, health, gravity, speed,
  collide, persistent, onSpawn, onUpdate, onDamage, onDeath})` →
  `getRegistries().entities[id]` con rollback en `clearMod`. Textura =
  nombre de fichero plano validado (mismo patrón que texturas de bloque).
- `game/entities.js`: `EntityHost` con `spawn/despawn/list/get/update`.
  Instancia `{uid, typeId, x, y, vx, vy, w, h, health, data, age}`; `data`
  es el estado persistente JSON del mod. Física: gravedad del tipo,
  `onUpdate(ctx, dt)` puede escribir `vx/vy`; colisión con `isSolidAt` si
  `collide`. Dibujo en el bucle de entidades de `camera.js` (la instancia
  implementa `draw(tileSize)` en coordenadas de tesela como `Player.draw`).
- `shell/entities.js`: `installEntities({map, world, camera, worldId})`
  publica `__game.shell.entities {host, spawn, despawn, list, get}`;
  persiste instancias (`mcp.world.entities.<worldId>`, schema v1,
  debounce como el horno; debug efímero); al cargar, tipos no registrados
  se saltan con aviso. Al desactivar un mod desaparecen sus entidades.
- `game/effects.js` + `registerEffect({id, name, duration, modifiers:
  {speed, mining, gravity, damageTaken}})` (multiplicadores). Host por
  objetivo (`'player'` o uid de entidad): `apply/clear/list/tick`;
  multiplicador efectivo = producto de `mult^level`. Limpia los efectos
  del jugador al morir vía hook `survival:death`.
- Cableado de efectos (seams): velocidad en `game.js` (A, hunk mínimo),
  gravedad en `world.js` (A), minería en `mining.js` (B: `needed /= 
  miningOf('player')`), daño recibido en `survival.js` (B: multiplicar en
  el punto único de daño). Sin efectos activos el coste es una lectura.
- Comandos: `registerCommand(name, handler | {run, aliases, usage,
  description, args: [{name, type, required?, values?}]})` en api.js;
  tipos con autocompletado: `block`, `item`, `entity`, `gamemode`,
  `number`, `selector`, `string`. `/summon <entityId> [x] [y]` (imprime
  `id#uid`) y `/effect <id> [jugador|#uid] [duración] [nivel]` sobre los
  sistemas reales. Consola y bloques comparten registro (ya comparten
  `execute`); el autocompletado usa los metadatos.
- Rendimiento: `tests/perf-cons2.mjs` con 10 corridas frías + 10 calientes
  por versión-base, fases separadas (sim/render/UI vía `debug().perf`),
  coste de hooks (0 vs mod contador), coste de guardado, exploración
  prolongada (chunks/generación/memoria), escena con 50 hornos + 20
  bloques de comandos, mods on/off, y coste de simulación aislado del
  throttling (bucle síncrono de update en página). Optimizar solo lo que
  la medición señale culpable; sin tocar la sensación de movimiento.
- Demo en `test-mod`: entidad `patata-corredora` (camina y gira en paredes,
  vida 6) + un efecto (`viento` velocidad) registrados por el mod.

## B — Persistencia de mesa, ciclo de vida horno/cofre, progresión
Archivos: `game/mining.js`, `game/blocks.js`, `game/crafting.js`,
`game/furnace.js`, `game/chest.js`, `game/survival.js`, `game/inventory.js`,
`game/player.js` (solo `do()`), `shell/workbench.js`, `shell/chest.js`,
`shell/furnace.js`, `shell/debug-world.js`, `ui/WorkbenchView.js` y
`ui/ChestView.js` (solo lógica restore/cierre; el fondo lo pulimenta C —
integra el orquestador si hay conflicto), `tests/browser/consolidation/progression.mjs` (nuevo).

- Stash de mesa persistente POR MUNDO: clave `mcp.world.workbench.<id>`
  (schema v1) con celdas por coordenada `{x,y,cells}`. Al cerrar/dispose/
  pagehide, lo no devuelto se guarda bajo su coordenada; al abrir una mesa
  en esa coordenada se restaura. Si el bloque dejó de ser `trabajo`, la
  siguiente apertura en esa coordenada sigue restaurando (semántica
  documentada) y un purge como el de horno intenta entregarlo al abrir el
  inventario del mundo… decide e implementa UNA regla clara y documéntala
  en el código: nunca mezclar mundos (la clave lleva worldId; `debug`
  efímero sin persistir, solo stash de sesión como hasta ahora).
- `purgeBroken` de horno sin `new Cord` por frame (getXY/idOf por
  coordenada), como el bucle de update ya hace.
- Minería: `needed /= efectos.miningOf('player')` si la fachada existe
  (lectura defensiva). Daño: multiplicador en el punto único de
  `Survival` si existe `effects.damageTakenOf('player')`.
- Progresión: partida desde cero en mundo real nuevo (sin debug ni
  comandos de dar): árbol→wood→stick→trabajo→pico→cobble→horno→carbón→
  cofre, con asserts por paso y capturas en cada hito; ajustar tiempos/
  recetas solo si la prueba muestra tedio (documentar el cambio).
- Ciclo de vida: desactivar un mod con ingredientes dentro (mesa/cofre/
  horno guardados) no pierde ítems al recargar (los tipos quedan como
  datos; al volver el mod, vuelven a ser utilizables; romper el bloque
  entrega por id aunque el mod esté off — verifica qué hace hoy
  `blockForId`/dropFor con ids de mod desactivados y corrige pérdidas).

## C — Arte de herramientas, joystick, apuntado relativo, interfaces, fuente
Archivos: `tools/generate_graphics.py`, `assets/images/*.png` generadas,
`assets/js/game/held.js`, `assets/js/ui/*` (pulido visual; la lógica de
restore de B en Workbench/Chest no se toca), `shell/creative.js` (visual),
`shell/controls.js`, `inputs.js`, `assets/js/main.js` (ajustes),
`index.html`, `game.html`, `assets/styles/main.css`,
`assets/js/graphics/game_assets.js` (solo el prefijo de `dry()`),
`tools/subset_font.py` (nuevo, solo si fontTools está disponible).

- Pico/pala: rehacer cabezas legibles a 512 y a tamaño de tesela en mano;
  comparativas antes/después ampliadas en ambas orientaciones (capturas
  reales del juego, no renders aislados como única evidencia).
- Joystick: UNA curva. `axisX` = salida de la curva (zona muerta única
  `stickDeadzone` de ajustes, defecto 0.18, rango [0.05, 0.4];
  `shaped = clamp((m−dz)/(1−dz))`, salida `shaped^1.6` con signo). Las
  teclas digitales derivan de ESA salida (umbral ±0.55), sin segunda zona
  muerta sobre el raw. Sin deriva: |raw|≤dz ⇒ 0 exacto.
- Apuntado: ajuste `touchAimMode: 'absolute'|'relative'` (defecto absolute,
  persistido en `mcp.settings.v1` vía la fachada `__settings`). Relativo:
  el dedo dueño captura el offset inicial y mueve la mira con sensibilidad
  1.6 (constante exportada), dedos cortos sin tapar el objetivo. Se lee el
  ajuste al empezar cada gesto (sin coste por frame).
- Interfaces: tour visual completo (inventario, creativo, mesa, horno,
  cofre, consola, bloque de comandos, menú principal, ajustes, mundos,
  mods) a 1280×720, 800×400 y 420×800 vertical; corregir inconsistencias
  (la mesa/cofre planos pasan al estilo pergamino de inventario/horno
  reutilizando recursos existentes, sin cambiar geometría de handlers).
  Insignia visible «versión de pruebas» en index/game (div discreto).
- Fuente: documenta la licencia real de CaskaydiaCove desde la propia
  TTF (tabla name/OS-2 o strings) en `ASSET_PROVENANCE.md`; si fontTools
  está disponible, genera subconjunto con el charset usado por la UI
  (validar contra `assets-check` y capturas de texto) y mide el ahorro;
  si no, deja el estudio documentado sin sustituir la fuente.

## Orquestador (seams e integración)
`game.js` (salvo hunks acotados de A), `camera.js` (solo si A no lo cubre),
`shell/game-shell.js` (instala entities/effects), `player.js:draw`
(held solo si C lo necesita), `tests/run-all.mjs`, `tests/assets-check.mjs`,
`.github/workflows/*`, docs. Orden de integración: tests/CI (ya) → B
(persistencia/progresión no dependen de A/C) → A (entidades/efectos) →
C (visual/táctil/rutas/fuente) → verificación Pages. Cada frente pasa por
`critico` (modo B) antes de cerrar y re-verificación tras integrar.

---

# Etapa III — Mundo Vivo (desde be594b1, checkpoint-cons2-974101a)

Base: batería completa verde en CI y en local sobre 974101a (+ commit de
limpieza de perfiles CDP). Sin reconstruir sistemas: animales/cultivos/biomas
son contenido vanilla registrado por las MISMAS APIs de mods.

## Contratos compartidos (firmas que los tres frentes consumen)
- **Entidades** (`api.registerEntity` ampliado): `frames:{idle:[tex],walk:[texA,texB],hurt?:tex}`,
  `behavior:'wander'` (id de registro), `drops:[{item,amount,chance}]`,
  `natural:{biomes:[ids], weight, maxNearby, hours:[from,to]|'day'|'night'}`,
  `hostile:{damage, range, cooldownMs}` opcional, `persistent` (todo),
  `interact?(ctx)` vía comportamiento. `api.registerBehavior(id, fn)` con
  `fn(ctx, dt)` pudiendo escribir `ctx.entity.vx` y `ctx.state`.
  `api.registerParticleKind(id, def)` y `api.registerLightBlock(id, radius)`
  (registros nuevos, rollback por clearMod).
- **Spawning** (`shell/spawn.js`, A): tick cada 2 s con presupuesto (máx 4
  intentos/tick), solo tipos con `natural`, superficie válida (sólido
  debajo + aire encima, luz>0 para pasivos), distancia al jugador 9–24
  tiles, tope por tipo `maxNearby` en radio 24; naturales no persistentes
  desaparecen a >48 tiles del jugador; `data.tamed|named` ⇒ persistente
  siempre. Hostiles solo si la regla `hostiles` (bool, def. true) está
  activa y de noche. Vanilla se registra en `game/vanilla-animals.js`
  (owner `core`, nunca se desregistra) ANTES de que el orquestador instale
  entidades.
- **Combate** (seam en `game.js`, A): con ataque mantenido o pulsado, si
  hay una entidad viva a ≤2.5 tiles en el lado de la mira/lado del jugador,
  se ataca a la entidad (daño por metadato de herramienta en mano o 1 a
  puño, cooldown 350 ms, retroceso `vx += facing*3`, swing) EN VEZ de
  minar ese frame; si no, minería como hasta ahora. Interactuar (clic
  derecho / botón COLOCAR) sobre una entidad ejecuta su `interact`
  (alimentar/obtener) antes que colocar bloque.
- **Cultivos** (`api.registerCrop`, B en `game/crops.js`):
  `{id, seedItem, stages:[blockId...], growSeconds:[...per stage], drops}`,
  creciendo por marcas de tiempo de un reloj agrícola persistido
  (sin tick por bloque: la etapa se calcula al consultar/persistir).
  Host en `shell/farms.js`: clave `mcp.world.farms.<id>`
  `{clock, farms:{'x,y':{crop, plantedAt, stageClaimed}}}`; la labrada y la
  hidratada son BLOQUES (`labrada`, `labrada-humeda` con adyacencia a
  `agua`); plantar = INTERACT con la semilla en mano sobre labrada;
  azada = INTERACT con azada sobre pasto/tierra → labrada. Trigo conserva
  sus bloques/fases y su horno; cosechar trigo-4 da trigo-4 + semilla con
  probabilidad. Papa y zanahoria: 3 etapas cada una.
- **Alimentos**: tabla `FOODS` en `game/blocks.js` (B) por id
  `{hunger}` consultada por survival (registerFood de mods sigue mandando).
  Nuevos: papa cruda, papa cocida (horno), zanahoria, huevo, huevo cocido
  (horno), leche (interact vaca con cubo). Drenaje de hambre: sin cambios
  de ritmo salvo que la progresión medida lo justifique (documentar).
- **Durabilidad**: `entry.durability` (usos restantes) solo en herramientas;
  `stackLimitFor(id)=1` para herramientas en `blocks.js`; mismo tipo solo
  fusiona si igual durabilidad. Consumo: 1 por bloque roto, 1 por labrar,
  1 por golpe a entidad. Al llegar a 0 el stack se rompe. Persiste en bolsa
  (serialize), cofres y stash (serialización espejo con clamp [0,100000]).
- **Minerales** (B, en `map.js` solo menas): `carbon-mineral` (franja
  somera bajo superficie) e `hierro-mineral` (profundo) deterministas por
  coordenada como las menas actuales; drops: carbon / hierro crudo
  (`hierro-crudo` fundible a `lingote-hierro`). Cobre: NO (sin utilidad).
- **Biomas** (C, en `map.js` solo biomas/vegetación): `montana` (altura
  alta, piedra aflorando, árboles escasos) y `patatero` (colinas suaves con
  parches de papa silvestre) como ids nuevos en `biomeAt` con transiciones
  por la misma función continua (sin cortes: los umbrales se suavizan con
  el ruido ya existente). NO romper determinismo de mundos existentes:
  los biomas previos conservan su función; los nuevos se añaden por encima
  de altura/humedad sin cambiar la salida para coordenadas de los antiguos
  salvo solape documentado.
- **Día/noche** (C, `shell/time.js`): el tiempo avanza solo
  (`dayLength` regla de supervivencia en segundos, defecto 600, clamp
  [120, 3600] vía B en survival rules), persiste en
  `mcp.world.time.<id>`, `/time` sigue mandando (setWorldTime compartido).
  Noche nunca negra: el suelo mínimo de luz ambiental lo fija C.
- **Iluminación** (C, `game/lighting.js`): canvas offscreen de luz
  recomputado SOLO al invalidarse (cambio de bloque vía map.onSet, cambio
  de franja horaria, resize); nivel por tesela = ambiente(hora, profundidad
  bajo superficie) + emisores registrados (`api.registerLightBlock`,
  radio en tiles, caída lineal). Se dibuja tras el terreno y antes de la
  UI con composite multiply oscuro. Sin luz cacheada por frame.
- **Partículas** (C, `game/particles.js`): pool con presupuesto (máx 300),
  `burst(x,y,kind,n)`; kinds por defecto chip/sparkle/dust/heart/hit;
  mods registran kinds por `registerParticleKind`. Escucha hooks
  `block:break:after`/`block:place:after`/`survival:damage` y aterrizaje
  por hook de frame (sin tocar game.js salvo el seam de aterrizaje si hace
  falta: prefiere hook de frame leyendo vy→suelo).
- **Sonidos** (A, `game/audio.js`): Web Audio sintetizado (sin ficheros):
  osciladores/ruido con envolventes para minar-romper, colocar, salto,
  aterrizaje, daño, comer, fabricar, abrir cofre/menús, cosechar, golpe a
  criatura y graznidos ocasionales de animales. Fachada
  `__game.shell.audio {play(name), setSfxVolume, ctx()}`; contexto creado
  tras el primer gesto (política autoplay); volúmenes `sfxVolume` en
  settings (defecto 0.7). Instalación en game-shell por el orquestador
  desde `installAudio({settings})` (firma de A). Sin música.
- **Texturas C obligatorias**: animales `gallina-0/1, cerdo-0/1, vaca-0/1,
  oveja-0/1, papaseta-0/1, acechador-0/1`; cultivos `papa-1..3,
  zanahoria-1..3`; `labrada, labrada-humeda`; `antorcha, carbon-mineral,
  hierro-mineral`; ítems `azada, pico-hierro, espada, espada-piedra,
  espada-hierro, lingote-hierro, hierro-crudo, semilla-trigo, semilla-papa,
  papa, papa-cocida, zanahoria, huevo, huevo-cocido, leche, cubo, lana`;
  vegetación `arbusto`, flores nuevas y `piedra-suelta` si el diseño de C
  las usa en generación. Todo por `tools/generate_graphics.py`.

## Reparto de archivos
- A: `mods/api.js`, `game/entities.js`, `game/effects.js` (solo si hace
  falta), `shell/entities.js`, `shell/spawn.js`, `game/vanilla-animals.js`,
  `game/audio.js`, hunks de combate/interact en `game.js`, `world.js` solo
  si el host lo exige, `mods/test-mod/*` (demo de comportamiento/efecto de
  partícula no: demo de comportamiento personalizado), `tests/browser/consolidation/animals-probe.mjs`.
- B: `game/crops.js`, `shell/farms.js`, `game/blocks.js`, `game/crafting.js`,
  `game/furnace.js`, `game/inventory.js`, `game/player.js` (do(): labrar,
  plantar/cosechar vía INTERACT/ATTACK con reglas de cultivos),
  `game/survival.js` (FOODS + regla dayLength/hostiles + daño ya cableado),
  `shell/workbench.js` (sin cambios cons2 salvo que el stash lo exija),
  `game/map.js` (SOLO menas), `assets/js/graphics/game_assets.js` (entradas
  aditivas), `tests/browser/consolidation/agriculture-probe.mjs` y extensión
  de `progression.mjs` solo si el recorrido cambia (lo decide B y lo
  documenta).
- C: `game/camera.js` (fondos tras el terreno + capa de luz), `game/lighting.js`,
  `shell/time.js`, `game/particles.js`, `game/map.js` (SOLO biomas/vegetación),
  `tools/generate_graphics.py`, `assets/images/*`, `game/held.js` (solo
  ajustes con captura), `ui/*` (pulido de ajustes nuevos), `shell/controls.js`
  e `inputs.js` SOLO si la selección de criaturas exige ajuste (verificar
  antes), `index.html`/`game.html` (nada salvo insignia ya presente).
- Orquestador: `shell/game-shell.js` (instala farms/spawn/audio/time/
  lighting/particles + registra vanilla-animals/crops antes de cargar
  entidades/farms), `game.js` seams no cedidos, `tests/run-all.mjs`,
  docs y skill. Orden: B (cultivos/minerales base para C/A) y A pueden
  solapar trabajo; C integra texturas que A/B consumen por contrato.

---

# Etapa IV — Ingeniería, circuitos y automatización (desde f6d68d8)

Checkpoint Mundo Vivo: `checkpoint-stage3-f6d68d8` (local + remoto).
Base verificada: HEAD `f6d68d8` local = remoto, `origin/main=38bd29c`
intacta. Sin reconstruir entidades/agricultura/luz/inventario/comandos/
mods: se amplían sus contratos. Nada de assets de Minecraft; todo el
arte es original vía `tools/generate_graphics.py`.

## Decisiones cerradas del orquestador (no renegociar sin evidencia)

1. **Señal 0..15** entera por puerto. Combinación de entradas = máximo.
   Cable atenúa 1 por tesela recorrida (un nodo cable = máx de vecinos
   menos 1 si el vecino que aporta es cable del mismo canal, mínimo 0).
   Semántica documentada en `docs` (CIRCUITS.md lo escribe documentador;
   A deja la definición ejecutable en `game/signals.js`).
2. **Tick lógico 100 ms** (10 Hz), independiente del render, por hook
   `frame/after` con acumulador (patrón `shell/farms.js:240`). Cola de
   sucios con **presupuesto 1500 evaluaciones/tick**; el resto pasa al
   tick siguiente (nunca recursión ilimitada, nunca congelar). Orden
   determinista (y, x, puerto). Los osciladores usan `wakeAt` en estado,
   no bucles dentro del tick. Un ciclo realimentado quema su presupuesto
   y difiere: el juego sigue.
3. **Componentes por definición**, no por casos especiales por bloque:
   `api.registerSignalComponent(def)` (mod). Def:
   `{id, kind:'wire'|'source'|'gate'|'sensor'|'actuator', orientable?,
   portsIn:[{name,dx,dy}], portsOut:[{name,dx,dy}], init?(st),
   eval?(st,inVals,ctx)->{port:level}, onInteract?(st,ctx)->bool,
   pollEvery? (ticks, sensores), solid?/passable? vía blocks.js}`.
   `ctx={x,y,facing,env,tick,services}`. Facing rota puertos
   (0=este,1=sur,2=oeste,3=norte). Estado por coordenada JSON pequeño,
   persistido (clave circuits). Vanilla se registra con owner `core`
   por las mismas APIs antes de instalar el host.
4. **Cruces sin unir**: `cable` (todo), `cable-h` (E/O), `cable-v`
   (N/S), `cable-x` (dos canales aislados: h E/O y v N/S en la misma
   tesela; nodos (x,y,'h') y (x,y,'v')). Un puerto conecta con el cable
   vecino si el canal del cable mira hacia el puerto. Cables se
   conectan entre sí solo si ambos canales permiten la dirección.
5. **Radio activa**: circuitos/automatización/máquinas solo tickean a
   ≤64 teselas del jugador; fuera quedan suspendidos (estado persiste,
   reanudación = recomputar sucios al entrar). **Sin producción
   offline nueva**: nada de ítems creados por tiempo ausente (el reloj
   agrícola de Etapa III conserva su crédito existente, intacto).
   Topes duros con aviso: nodos de señal, transfers/tick de transporte,
   pasos de máquina/tick (valores en cada host, documentados).
6. **Bloques de comandos**: estado nuevo `{facing:'east'|'south'|
   'west'|'north', trigger:'auto'|'manual'|'signal-edge'|
   'signal-level', conditional:bool}`. Valores ausentes (mundos viejos)
   = `facing:'east'`, trigger auto si modo repeat / manual si no,
   conditional false → comportamiento anterior exacto. La cadena sigue
   `facing` (no solo +X); condicional = el predecesor debe tener
   `lastResult.ok`. Salida de señal: el bloque expone potencia 15 un
   tick tras ejecutar con éxito (puerto virtual leído por circuits).
   Presupuesto global 8 comandos/tick se mantiene (compartido).
7. **Comandos nuevos reales** (nada decorativo): `/scoreboard`,
   `/tag`, `/testfor`, `/execute if|unless|as|positioned … run …`
   sobre el registro tipado existente, sin eval, profundidad ≤8.
8. **Interfaz universal de almacenamiento** (`game/containers.js`, B):
   adaptadores sobre bolsa/cofre/horno/máquinas/buffers con
   `slots(), canInsert(stack)->n, insert(stack)->moved,
   extract(filter,amount)->stack|null, canExtract(filter,amount),
   totalOf(id), measure()->0..15, revision`. Stack normalizado
   `{id, amount, durability?, meta?}` (meta opaco JSON si la entrada lo
   trae; id = string). Transferencia atómica `transferOnce(src,dst,
   filter,amount)`: simula destino ANTES de extraer; nunca pierde ni
   duplica. Fusionar solo misma (id, durabilidad efectiva, meta igual).
9. **Máquinas por registro**: `api.registerMachine(def)` (mod);
   host genérico de B. Def: `{id, blockId, inSlots, outSlots,
   processSeconds, process?(ctx)->bool completo, recipeId?}`.
   `fabrica` vanilla usa el matcher puro de crafteo compartido
   (extraer sin romper la UI de la mesa). El horno NO se rehace: la
   automatización usa sus reglas exactas vía adaptador.
10. **Movilidad**: metadata por id en `game/blocks.js`
    (`movableFor(id)`), más chequeo dinámico: todo bloque con estado
    por coordenada (horno, cofre, cmdblock, cultivos/labrada, máquinas,
    tolvas/conductos, puertas, pistones, circuitos, plataformas) es
    inmóvil SIEMPRE. Pistón que no puede empujar todo ≠ empuja nada
    (sin pérdidas). `api.registerBlockMobility(id, movable)` para mods.
11. **Puerta**: dos ids `puerta` (sólida) / `puerta-abierta` (pasable);
    el host intercambia vía `set_map` origen `mod`. Abierta si
    `manualOpen || power>0`. Cerrar con jugador/entidad solapando la
    tesela ⇒ no cierra (sin atrapar). Drop de ambas = ítem `puerta`.
12. **Cobre** con utilidad real: mena `cobre-mineral` determinista
    (franja media, offset de ruido propio, patrón carbón/hierro),
    drop `cobre-crudo`, fundición → `lingote-cobre`, cables y
    componentes lo consumen. Recetas acotadas: ningún componente
    básico cuesta >2 lingotes de cobre ni >1 de hierro.

## API de mods — nombres finales (los implementa A en `mods/api.js`)

- `registerSignalComponent(def)` — def del punto 3; sensores = defs
  `kind:'sensor'` con `pollEvery` y lectura de `ctx.env`. Rollback:
  al `clearMod`, sus nodos dejan de evaluar (nivel 0), su estado
  persistido se conserva ignorado (patrón freezeUnknown) y vuelve al
  reactivar.
- `registerMachine(def)` — punto 9. Rollback: la máquina deja de
  procesar; buffers persisten; interfaces se desmontan.
- `registerContainerAdapter(blockId, factory)` — factory(ctx) ->
  adapter del punto 8 para bloques de mod con almacenamiento.
- `registerBlockMobility(id, movable)` — punto 10.
- Sin registries nuevos redundantes: transport nodes (tolva/conducto)
  son bloques cuyas conexiones salen de adaptadores + movilidad;
  reglas de transporte de mods = una máquina con `process` propio o
  un componente sensor/actuator. `getRegistries()` gana
  `signalComponents`, `machines`, `containerAdapters`, con owners y
  rollback en el orden de `clearMod` existente.
- `__game.shell.circuits {host, powerAt(x,y), levelAt, inspect(on?),
  at(x,y), setInspect}` y `__game.shell.scoreboard {get,set,add,
  objectives,list,tags}` son las fachadas públicas para mods/jugador.

## Contratos por frente

### A — Señales, lógica, sensores, comandos programables
Archivos: `game/signals.js` (nuevo: registro core de defs puras +
planificador), `shell/circuits.js` (nuevo: host, persistencia clave
`mcp.world.circuits.<id>` v1, tick 10 Hz por hook, env de sensores),
`game/commandblock.js`, `shell/command-block.js` (facing/trigger/
conditional + selectores mínimos en su panel con primitivas ui/),
`shell/commands.js`, `shell/console.js` (solo autocompletado nuevo),
`shell/scoreboard.js` (nuevo; clave `mcp.world.scoreboard.<id>`),
`mods/api.js`, `tests/browser/consolidation/circuits-probe.mjs`.
Prohibido: `game.js`, `camera.js`, `ui/*`, `game/blocks.js`,
`game/containers.js`, `shell/auto.js`, `shell/mechanisms.js`.

- Componentes core (ids): `cable, cable-h, cable-v, cable-x, palanca,
  boton, placa-presion, fuente-senal, lampara-senal, repetidor,
  inversor, temporizador, detector-flanco, compuerta-and,
  compuerta-or, compuerta-xor, memoria-sr, contador, comparador,
  sensor-jugador, sensor-criatura, sensor-luz, sensor-hora,
  sensor-cultivo, sensor-inventario, sensor-horno`. Puertos orientados
  por `facing` (salida al frente salvo drivers simétricos documentados
  en la def). Botón: pulso 10 ticks al interactuar. Placa: 15 si
  jugador o entidad ocupa su tesela (lectura local, sin escanear el
  mundo). Temporizador: onda cuadrada periodo configurable 2..16
  ticks (interact cicla). Repetidor: retardo 1..4 ticks (interact
  cicla) y diodo (solo lee su puerto trasero). Contador: flanco
  ascendente suma; salida analógica = valor mod 16; reset con señal
  en su puerto `rst`. Comparador: si front>=side sale front, si no 0.
  Memoria SR: set/reset por pulsos, conserva estado.
- Sensores por `env` (pollEveryTicks ≥2, presupuesto por tick):
  jugador (0 si nadie en radio r configurable 1..5; analógico por
  cercanía), criatura (entidades vivas en radio), luz (nivel de
  `lighting.lightAt` si existe; si no, hora+profundidad aprox
  documentada), hora (fase del ciclo día/noche 0..15), cultivo
  (maduro adyacente o en su tesela vía farms), inventario
  (`env.measureAt(x,y)` de B; 0 si no hay adaptador), horno (lit=15?
  no: burning>0 ⇒ 15, cocinando⇒progreso*15, done⇒7 — tabla fija en
  la def, documentada). Eventos: `onSet` marca sensores de cultivo/
  inventario sucios. Ningún escaneo global por frame.
- Scheduler: nodos = componentes + canales de cable. Sucios iniciales
  por cambios de bloque (map.onSet), polls de sensores e interacciones.
  `powerAt` lee la última saliniveles computada (0 si nodo ausente).
  Tope de nodos 20000 (aviso `warnings` del host, sin throw).
- Cmdblocks: migración defensiva de estado v1→v2 al leer; cadena por
  facing con `depth<8` y mismo budget; destrucción del predecesor
  corta la cadena; ciclos de cadena se cortan por depth. Señal:
  `powerAt` adyacente >0; edge = flanco ascendente por tick lógico;
  level = ejecuta mientras haya potencia (sujeto al budget 8).
- Comandos: `/scoreboard objectives add|remove|list`, `players
  set|add|remove|get <target> <obj> [n]` (target: `jugador`, `#uid`,
  o nombre falso); `/tag <target> add|remove|list`; `/testfor
  <target>` (jugador siempre; #uid si existe); `/execute` con
  subcomandos encadenables `if|unless block <x> <y> <id>`,
  `if|unless entity <target>`, `if|unless score <t> <obj> matches
  <rango>`, `as <target>`, `positioned <x> <y>`, `run <cmd…>` —
  parser en el handler, contexto con `at` para coordenadas `~`.
  Todo valor NaN/fuera de rango ⇒ error honesto, sin estado corrupto.
- Done: probe propio verde + mesa de verdad en el log; sin tocar
  la sensación de movimiento ni el bucle de `game.js`.

### B — Transporte, máquinas, cobre, agricultura automática
Archivos: `game/containers.js` (nuevo), `shell/auto.js` (nuevo:
tolva/conducto/clasificador hosts + tick + persistencia clave
`mcp.world.auto.<id>`), `shell/machines.js` (nuevo: host genérico),
`game/blocks.js` (metadatos: cobre, componentes, transporte,
`movableFor`, pasos en PASSABLE/HARDNESS/dropFor/toolDamage n/a),
`game/map.js` (SOLO rama de mena de cobre), `game/crafting.js`
(recetas nuevas + matcher puro exportado reutilizable por mesa y
fábrica), `game/chest.js` (exportar fusión + `extractSlot(filter,
amount)`), `game/furnace.js` (solo accesores aditivos si el
adaptador los necesita), `shell/farms.js` (seams `harvestInto`/
`plantInto` sin duplicar reglas; `harvestAt`/`plantAt` públicos
conservan comportamiento), `ui/AutoViews.js` (nuevo), `mods/test-mod/*`
(demo §17), `tests/browser/consolidation/automation-probe.mjs`.
Prohibido: `mods/api.js`, `game/signals.js`, `shell/circuits.js`,
`shell/mechanisms.js`, `game/camera.js`, `tools/generate_*.py`.

- IDs: `tolva, conducto, clasificador, fabrica, segadora` (bloques),
  `cobre-mineral` (bloque), `cobre-crudo, lingote-cobre` (ítems).
  Su sólido/pasable/drop lo fija B en blocks.js según contrato §11-12
  (tolva+conductos+clasificador+fábrica+segadora sólidos; conducto
  tiene contenedor interno 1 stack de tránsito por tesela).
- Tolva: buffer 5 slots; cada intervalo (def. 4 ticks lógicos de A si
  existe circuits, si no acumulador propio 400 ms — decide B y lo
  documenta; prohibido depender de dos relojes): extrae 1 ítem del
  adaptador del bloque superior y empuja 1 al de su `facing` (defecto
  sur/abajo). Señal >0 ⇒ parada. Facing por `llave` de C (seam:
  `auto.rotateAt(x,y)`) o al colocar. Al romperse: el contenido se
  entrega a la bolsa o el bloque no se rompe (regla cofre).
- Conducto: recibe ítems en su tránsito entrante; cada paso mueve 1
  ítem a la tesela de su facing si es conducto (con hueco), contenedor
  o máquina aceptante; si no, queda (clog visible). Ítem con
  procedencia: no vuelve a la tesela anterior salvo cambio de facing;
  TTL 64 saltos ⇒ se detiene. Orden determinista (y,x). Presupuesto
  200 transfers/tick lógico.
- Clasificador: como conducto + filtro (hasta 9 ids en su UI): si el
  ítem casa ⇒ facing; si no ⇒ derecha del facing (rotación fija).
  Sin filtro = todo a facing. Nada desaparece: sin salida válida,
  el ítem espera en el clasificador.
- Horno automático = adaptador sobre Furnace existente: inserción
  por tipo (fundible→input, combustible→fuel; ambos⇒input primero),
  extracción solo de output. Sensores de estado los lee A vía env.
- Fábrica: inSlots 9 (rejilla 3×3 espejo), outSlots 4; UI con bolsa;
  selector de receta = cuadrícula de iconos-resultado de recetas
  registradas compatibles (regla de menús Minecraft del repo: nada
  de listas de texto con ids). Procesa en `processSeconds` con
  progreso; consume solo al completar y si hay hueco (patrón mesa).
- Segadora: escanea caja 5×5 (tick 1 Hz con presupuesto 1 cosecha/2 s):
  cultivo maduro (farms) ⇒ `harvestInto` a su buffer (9 slots);
  replanta si hay semilla en buffer (`plantInto`). Sin suelo labrado
  no planta. Ahorra: nunca inventa semillas.
- Máquinas de mod: host llama `def.process(ctx)` por tick de proceso;
  ctx expone adaptadores in/out y `complete()`; si el mod está off,
  host salta sus máquinas (datos conservados). Demo test-mod:
  máquina `prensa-patata` (bloque, UI con InventoryGrid de la bolsa +
  in/out; papa×2 → `pure-papa` en 3 s; salida de señal al terminar
  vía componente `actuator` simple si A lo cablea — si no, evento
  documentado), sensor `sensor-bulto` (cuenta `papa` en el contenedor
  adyacente ⇒ analógico), ítem `pure-papa` con `registerFood` (5),
  comando `/patatometro` (cuenta papas en la prensa más cercana).
  La demo vive SOLO en `mods/test-mod/` con APIs públicas.
- Cobre: `cobre-mineral` entre carbón y hierro en profundidad (rama
  nueva determinista, sin tocar salidas de menas existentes salvo la
  celda ocupada por la nueva mena — documentar solape en CHANGELOG
  vía documentador). Drop `cobre-crudo`; smelt core
  cobre-crudo→lingote-cobre. Recetas cable y componentes según tope
  del punto 12 (nombres exactos de ids en la lista de C).
- Conservación: fuzz en su probe (semilla fija, ops aleatorias
  insert/extract/transfer entre adaptadores: el total por
  (id,durabilidad,meta) se conserva salvo consumo legítimo del horno/
  fábrica contado explícitamente).

### C — Mecanismos físicos, arte, interfaces, demos, inspección
Archivos: `tools/generate_graphics.py`, `assets/images/*` (nuevos),
`assets/js/graphics/game_assets.js` (entradas de TODOS los ids nuevos),
`game/camera.js` (solo: pasada de dibujo tras terreno para brillo de
cables/lámparas, glides de pistón, ítems en tránsito, overlay de
inspección, sombra de contacto; sin tocar física ni cámara),
`shell/mechanisms.js` (nuevo: puertas/pistones/plataformas; clave
`mcp.world.mech.<id>`), `shell/demo-worlds.js` (nuevo),
`ui/ComponentView.js` (nuevo: config de temporizador/repetidor/
sensor-radio/facing con slots y pasos cuadrados), `game/vanilla-
animals.js` (solo tercer frame de marcha donde mejore de verdad +
consumo), `game/held.js` (llave en mano si hace falta),
`shell/controls.js` + `inputs.js` SOLO si la tecla de inspección lo
exige (verificar antes; defecto: comando `/inspect` de A + ajuste).
Prohibido: `mods/api.js`, `shell/circuits.js`, `shell/auto.js`,
`shell/commands.js`, `game/blocks.js`, `game/map.js`.

- IDs físicos: `puerta, puerta-abierta, piston, piston-adhesivo,
  plataforma` (bloques), `llave` (ítem). Plataforma solo horizontal
  o vertical según facing (sin diagonales), velocidad 1 tesela/0.45 s,
  recorrido ±3 desde origen, transporta lo apoyado; si el destino
  aplastaría (celda sólida para el AABB afectado) no se mueve.
- Pistón: empuja ≤4 bloques movibles (§10 del contrato); destino
  debe ser aire o vegetación pasable (la vegetación se reemplaza sin
  drop, documentado). Animación 150 ms (glide visual; la lógica salta
  al destino tras validar). Entidades apoyadas sobre bloques
  empujados se desplazan con ellos; entidad en destino que no puede
  moverse ⇒ no empuja. Adhesivo: al retraer tira 1 bloque pegado si
  es movible y hay hueco.
- `llave`: INTERACT con llave en mano rota facing (pistón, tolva,
  conducto, puerta, plataforma, cmdblock si A expone seam, máquina);
  con llave sobre un cable cicla tipo cable→h→v→x; sin llave, el
  interact propio (palanca etc.). Debe coexistir con la apertura de
  menús: clic derecho sobre bloque con menú sigue abriendo su menú
  salvo que se sostenga la llave (entonces rota; documentar).
- Inspección: `/inspect on|off` (setting persistido en circuits) →
  el overlay dibuja nivel (número/pips), flechas de flujo en
  conductos y «atascado» en pistones fallidos solo en teselas
  visibles. Apagado = coste cero (salida temprana).
- ComponentView: panel estilo inventario (slots con iconos reales)
  para: repetidor (retardo 1-4), temporizador (periodo), sensores
  (radio), facing (rotar), y borrado de configuración. Se abre con
  clic derecho sin colocar (patrón horno). Los ciclos por interact
  sin UI siguen funcionando (Android sin menús obligatorios).
- Arte obligatorio (generador, PNGs commiteados): bloques cable×4,
  palanca, boton, placa-presion, fuente-senal, lampara-senal(+encendida),
  repetidor, inversor, compuerta-and/or/xor, memoria-sr, contador,
  comparador, temporizador, detector-flanco, sensor-jugador,
  sensor-criatura, sensor-luz, sensor-hora, sensor-cultivo,
  sensor-inventario, sensor-horno, tolva, conducto, clasificador,
  fabrica, segadora, puerta, puerta-abierta, piston, piston-adhesivo,
  plataforma, cobre-mineral; ítems cobre-crudo, lingote-cobre, llave,
  pure-papa (demo). Estados activo/inactivo legibles a tamaño tesela.
- Demos `?world=demo-*` (efímeros, patrón debug-world): `demo-puerta`
  (placa→puerta, sin atrapar), `demo-logica` (AND/OR/NOT/XOR +
  memoria + temporizador), `demo-almacen` (tolva+conductos+
  clasificador entre cofres), `demo-fundicion` (tolva→horno→cofre),
  `demo-granja` (segadora con labrada/trigo maduro y semillas),
  `demo-programable` (cadena cmdblock en L con condicional + señal),
  `demo-mod` (prensa del test-mod si está activo; si no, marcador
  de lámpara y nota en evidencia), `demo-contador` (contador binario
  4 bits con lámparas + memoria). Layouts por código con las APIs de
  A/B (sin estados mágicos fuera de registro). Cada demo deja
  capturas en `~/Develop/.tmp/etapa4-evidence/`.
- Mundo vivo: tercer frame de marcha en gallina/cerdo/vaca/oveja
  (papaseta y acechador intactos si no mejora) y sombra de contacto
  bajo entidades en camera. Sin cambiar especies ni IA.

## Persistencia nueva (todas vía `shell/storage.js`, patrón existente)

| Clave | Dueño | Contenido |
|---|---|---|
| `mcp.world.circuits.<id>` | A | por coordenada: `{type, facing, state}` + setting inspect |
| `mcp.world.scoreboard.<id>` | A | objetivos, puntuaciones, etiquetas |
| `mcp.world.cmdblocks.<id>` (v2) | A | lo anterior + facing/trigger/conditional (migra v1) |
| `mcp.world.auto.<id>` | B | tolva/conducto/clasificador: buffer, facing, filtro, cooldown |
| `mcp.world.machines.<id>` | B | máquinas: buffers, receta, progreso |
| `mcp.world.mech.<id>` | C | puerta manualOpen/facing, pistón/plataforma facing+origen |

Derivado NO persistido: niveles de señal, colas, glides, atascos.
Flush en pagehide/visibilitychange + debounce 700 ms (patrón horno).
El mundo `debug` y los `demo-*` nunca persisten (efímeros).

## Reparto de archivos (resumen duro)

- A: `game/signals.js`, `shell/circuits.js`, `game/commandblock.js`,
  `shell/command-block.js`, `shell/commands.js`, `shell/console.js`,
  `shell/scoreboard.js`, `mods/api.js`, probe circuits.
- B: `game/containers.js`, `shell/auto.js`, `shell/machines.js`,
  `game/blocks.js`, `game/map.js` (solo cobre), `game/crafting.js`,
  `game/chest.js`, `game/furnace.js` (aditivo), `shell/farms.js`
  (seams), `ui/AutoViews.js`, `mods/test-mod/*`, probe automation.
- C: `tools/generate_graphics.py`, `assets/images/*`,
  `graphics/game_assets.js`, `game/camera.js` (dibujo),
  `shell/mechanisms.js`, `shell/demo-worlds.js`, `ui/ComponentView.js`,
  `game/vanilla-animals.js` (frames), probe mechanisms. Assets de
  fuentes: si `fontTools` no está, solo documentar (pendiente III).
- Orquestador: `shell/game-shell.js` (instala circuits/auto/machines/
  mechanisms/demo-worlds y cablea env/powerAt), `game.js` (solo hunks
  que A/B/C propongan y se aprueben), `tests/run-all.mjs`,
  workflows CI/Pages (artefactos + página de evidencias copiada),
  `evidencias.html` (la construye C capturando; el orquestador la
  publica), docs raíz y skill.
- Orden de integración: contratos → A → B → C (paralelo en worktrees;
  C pinta por ids de contrato sin esperar a A/B). Cada frente con
  `critico` (modo B) 0 CONFIRMADO antes de integrar el siguiente.

## Verificación por frente (Done)

Cada agente: `node --check` en sus archivos tocados, su probe en
`tests/browser/consolidation/` verde con PASS/FAIL impreso, y
capturas reales del juego (no renders aislados como única evidencia)
en `~/Develop/.tmp/etapa4-evidence/`. El orquestador corre la batería
completa tras cada integración y el benchmark comparativo al final
(`tests/perf-cons2.mjs` con tags `etapa3`/`etapa4` + escenarios de
circuitos/transporte 100/1000/5000 nodos).
