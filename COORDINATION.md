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
