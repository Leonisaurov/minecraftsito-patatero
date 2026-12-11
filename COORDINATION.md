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
