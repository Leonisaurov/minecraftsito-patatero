# ARCHITECTURE — Minecraftsito Patatero

Estado: rama `integrate-on-remote`, con checkpoint recuperable
`checkpoint-local-20261211` (`a1e3eb5`) previo a la consolidación
2026-12-11. Este documento describe el sistema tal como está verificado
en código; el detalle de la consolidación está en `COORDINATION.md` y
`CHANGELOG.md`.

## Capas y dueños

- `assets/js/game/` — simulación: `map.js` (mundo determinista por semilla,
  chunks 16×16 LRU 64, `cords` como fuente de verdad de ediciones),
  `entity.js`/`world.js` (física por ejes con sub-steps 1/120, máx. 6),
  `player.js` (cuerpo = rectángulo opaco de `steve.png`, inventario),
  `camera.js` (seguimiento `α=1−e^(−dt/0.14)`, selección de tile),
  `inventory.js`, `crafting.js`, `survival.js`, `furnace.js`, `blocks.js`.
- `assets/js/graphics/` — texturas/fuentes; `game_assets.js` define
  `BLOCKS`/`ITEMS`/`UI_GRAPHICS` como objetos `{name, img}` cargados desde
  `/assets/images/*.png`. La identidad usable es `idOf()` (`game/blocks.js`).
- `assets/js/ui/` — sistema de interfaces propio (`View`, layouts, views).
  Dueño exclusivo de la UI; el juego crea vistas, no dibuja paneles a mano.
- `assets/js/inputs.js` — único dueño de teclado/ratón y del apuntado táctil.
- `assets/js/shell/` — capa portada: mundos, ediciones persistidas sobre
  `map.onSet`, consola y registro de comandos, controles táctiles, horno,
  creativo, almacenamiento versionado (`storage.js`) y globales (`globals.js`).
- `assets/js/mods/` — `boot.js` (publica `window.__mods` antes que el juego),
  `loader.js` (catálogo, dependencias, `apiVersion` 1.x), `api.js` (registro
  central de contenido), `assets-bridge.js` (aplica/revierte texturas).
- **Mundo Vivo (Etapa III)** — `game/entities.js` (host de entidades vivas:
  frames, IA a 4 Hz, drops que no caben bloquean la muerte) con las especies
  core en `game/vanilla-animals.js` y el spawner natural en `shell/spawn.js`
  (tick 2 s, presupuesto de intentos, retirada >48 tiles); agricultura en
  `game/crops.js` + `shell/farms.js` (reloj persistido, materialización por
  presupuesto, cultivos congelados si su mod está off); ciclo día/noche en
  `shell/time.js` (único dueño del setter vía `shell/commands.js`), luz en
  `game/lighting.js` (offscreen invalidada por `onSet`/hora/resize) y
  partículas en `game/particles.js` (pool 300 con swap-remove); audio
  sintetizado sin ficheros en `game/audio.js` (fachada `shell.audio.play`,
  sin API de registro para mods). El combate y el interact con entidades
  viven en `game.js` (LOS muestreada, cooldown 350 ms) reutilizando las
  mismas vías de ataque e interact de siempre.
- **Ingeniería y automatización (Etapa IV)** — `game/signals.js` (defs
  puras de componentes core y reglas de planificación: niveles 0..15,
  atenuación en cables, facing 0–3); `game/containers.js` (contrato de
  adaptadores y `transferOnce` atómico); `shell/circuits.js` (host de
  señales: tick 100 ms, presupuesto 1500/tick, radio ≤64, tope 20000),
  `shell/auto.js` (tolva/conducto/clasificador/segadora),
  `shell/machines.js` (host de máquinas de mods + fábrica vanilla),
  `shell/mechanisms.js` (puerta/pistón/plataforma/llave),
  `shell/scoreboard.js` (marcador), `shell/command-block.js` + 
  `game/commandblock.js` (cmdblocks v2 con cadena por facing) y
  `shell/demo-worlds.js` (mundos `demo-*` efímeros, instalados tras los
  hosts porque estos se suscriben a `map.onSet` sin hidratar previos).
  Fachadas públicas en `__game.shell.{circuits,scoreboard,auto,machines}`.
  Detalle de jugador en `AUTOMATION.md`/`CIRCUITS.md`/`TRANSPORT.md`/`MACHINES.md`.

## Entrada y bucle

`game.html` importa `mods/boot.js` y después `game.js`. `game.js` construye
`Map`/`Player`/`World`/`Camera`/`Survival`, publica el hook `__game`, instala
el shell (`installShell`) y por último `setUpdate(update)`. El bucle recibe
`dt = min(rawDt, 0.05)` desde `canvas.js`; la física subdivide a 1/120 s.

Movimiento (contrato que no se rediseña): velocidad 4.5 u/s, `ACCEL=30`
(τ≈0.15 s), salto impulso `vy=8` con gravedad 22 (≈1.45 tiles, ápice 0.36 s),
independiente de FPS gracias a sub-steps y a que el salto es impulso en el
flanco de la tecla, no aceleración por frame.

## Modalidad de entrada

`game.js:isUiBlocking()` es la única regla: consola abierta, inventario del
jugador abierto o cualquier vista del overlay con `blocksWorld=true` visible
(horno, creativo, consola). Bloqueado: sin movimiento, ataque, colocación,
salto ni `E`; la hotbar del mundo se oculta y cada GUI dibuja la suya.
Hit-test: una hoja sin `on_click` no consume; un handler ejecutado consume
salvo `false` explícito; `Button` hace su propio bounds-check.

## Persistencia

Todo en `localStorage` vía `shell/storage.js` (v0→v1, versión futura nunca
sobrescrita, corrupción nunca borrada): `mcp.worlds.v1`, `mcp.settings.v1`,
`mcp.mods.v1`, `mcp.console.v1`, `mcp.world.edits.<id>` (delta del jugador,
debounce 1.5 s + flush en `pagehide`), `mcp.world.survival.<id>`,
`mcp.world.furnaces.<id>`, y en Etapa IV `mcp.world.circuits.<id>`,
`mcp.world.scoreboard.<id>`, `mcp.world.auto.<id>`,
`mcp.world.machines.<id>`, `mcp.world.mech.<id>` y
`mcp.world.cmdblocks.<id>` (v2). El terreno intacto no se serializa: se regenera
desde la semilla del mundo.

## Mods

Un mod es un directorio en `mods/<id>/` con `mod.json` y `index.js`, listado
en `mods/mods.json`. La API permite registrar/overridar bloques, items,
texturas, biomas, generadores, recetas, comandos, vistas y hooks; al
desactivar, `clearMod` revierte todo lo registrado y retira los listeners del
mod antes de emitir `mod-disabled`. No hay aislamiento de seguridad: el mod
ejecuta JavaScript en el contexto del juego con sus permisos reales.

## Generación reproducible de arte

Sin dependencias: `python3 tools/generate_graphics.py` (+ `generate_variants.py`,
`generate_furnace.py`, `generate_furnace_gui.py`) escriben los PNG en
`assets/images/`. Todo el arte del juego es pixel-art original generado por
estos scripts salvo la fuente (ver `ASSET_PROVENANCE.md`).
