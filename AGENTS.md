# AGENTS.md — minecraftsito-patatero

Rama de trabajo: `integrate-on-remote`. Base = rewrite del usuario (`game/`, `graphics/`, `ui/`, `inputs.js`); encima se portó el shell (menú, mundos, mods, consola, táctil). Sin tests ni CI en el repo.

## Arranque

- `index.html` y `game.html` cargan `assets/js/inputs.js` como módulo y un único entry inline: `await import('/assets/js/mods/boot.js')` y después `main.js` (índice) o `game.js` (partida).
- `mods/boot.js` se importa ANTES de graphics/game: publica `window.__mods` con `whenReady`, marca `document.documentElement.dataset.modsBoot` (`pending`/`ready`/`error`) y avisa `game:boot`.
- `game.js` construye `Map`/`Player`/`World`/`Camera`, crea el hook `__game` (`snapshot`, `solid`, `place`, `setSolid`, `debug`, slot `.shell`), lo publica con `publishGlobals` y llama `await installShell(...)` ANTES de `await setUpdate(update)`.
- `main.js` monta el menú de 7 hashes: `#main`, `#play`, `#create`, `#rename`, `#options`, `#controls`, `#mods`; expone `__uiPort`. `#play` ofrece Jugar/Renombrar/Eliminar por mundo.

## Arquitectura por carpetas

- `assets/js/game/` — entidades, mapa, mundo, cámara, física, crafting, ruido. Dueño de la simulación.
- `game/map.js` — mundo determinista por semilla (`new Map(seed, onSet)`; la semilla de `mcp.worlds.v1` llega al `Map`, fallback `sample-world`): 8 planos de ruido por capa, biomas, cuevas, menas (`empanadillas`) y árboles por coordenada, chunk-LRU 64, `spawnPoint()` con corredor despejado, `generatedEntries()` como baseline de `edits` e `isBedrock()` estructural e irrompible (`y<=0`; `/set` y `ATTACK` no lo sobrescriben).
- `assets/js/graphics/` — assets, fuentes, imagen, dibujo. Dueño de texturas y fuentes.
- `assets/js/ui/` — `View`, `ViewRoot`, `LinearLayout`, `RelativeLayout`, `TextView`, `Button`, `ImageView`, `ScrollView`, `InputView`, `Color`, `measures/`. Dueño exclusivo de la UI; `game.js`/`shell` solo crean estas vistas.
- `assets/js/inputs.js` — único dueño de teclado/ratón (`keys`, `mouse` relativas al canvas, `keyDown`/`keyUp`, `clearKeys`).
- `assets/js/shell/` — `worlds`, `edits`, `commands`, `console`, `controls`, `game-shell`, `globals`, `mods`. Capa portada; `game-shell.js` instala todo y `globals.js` centraliza los aliases.
- `assets/js/mods/` — `api` (registro), `loader` (catálogo), `boot` (entry), `assets-bridge`. Catálogo en `mods/mods.json` con `mods/test-mod/`.

## Persistencia (localStorage)

- `mcp.worlds.v1` (mundos + último mundo), `mcp.settings.v1` (`touch`: auto/on/off), `mcp.mods.v1` (estado por mod), `mcp.console.v1` (historial, máx 50), `mcp.world.edits.<id>` (delta del jugador).
- `edits.attach(map, worldId, meta)` hidrata y observa `map.onSet` encadenando el handler anterior (sin monkey-patching de `get`/`set_map`). Orígenes: `generate`, `hydrate`, `mod` y jugador. Guarda con debounce de 1500 ms, flush en `pagehide`/`visibilitychange`; `/reset` cancela el debounce.
- `map.cords` es la fuente de verdad; el terreno generado intacto no se serializa. Límites: 10000 ediciones / 1500000 chars.

## Registros y comandos

- `mods/api.js` centraliza bloques/items/texturas/biomas/generadores/recetas/comandos/vistas/hooks. IDs `[a-z0-9-]+`; comandos y vistas del núcleo reservados.
- `loader.js` lee `/mods/mods.json`, exige `apiVersion` 1.x, ordena por `depends`/`loadAfter`; `enable`/`disable` revierte en caliente con `clearMod`. Fallos en `getRegistries().errors`.
- Consola: backtick o `/` abre, `Esc` cierra, `Enter` ejecuta, `↑`/`↓` historial, `Tab` completa. Base: `/help ?`, `/give`, `/set`, `/tp`, `/seed`, `/world`, `/inventory i`, `/mod`, `/clear`, `/save`, `/reset`, `/confirm`, `/cancel`. `~N` = relativo; `set`/`tp`/`reset` piden `/confirm`.

## Reglas de diseño

- Dueños: `ui/` para UI, `inputs.js` para teclado/ratón, `shell/globals.js` para globales (`publishGlobals`/`lookup`/`clearGlobals`: `__world`, `__worlds`, `__settings`, `__edits`, `__mods`, `__commands`, `__uiPort` y la facade en `__game.shell`; `boot.js` y `console.js` escriben a través de sus accessors), `map.onSet` para ediciones.
- Física: lerp exponencial en `game/camera.js` (`α = 1 - e^(-dt/τ)`, τ=0.14); colisión por ejes con sub-steps en `game/world.js`; `dt = Math.min(rawDt, 0.05)` en `canvas.js`.
- Sin Firebase, sin sistema `view/` anterior, sin depender del `ui.js` legacy, sin monkey-patching de `map.get`/`set_map`, sin `tryImport` de rutas fantasma, sin `dt % 0.1`, sin worktrees sin integrar.
- Arte generado: `python3 tools/generate_graphics.py` y `python3 tools/generate_variants.py` (sin dependencias).

## Verificación

- Arnés FUERA del repo: `/data/home/Develop/.tmp/menu-verify/` y `/data/home/Develop/.tmp/cam-col-verify/` (física/puntero). Servidor estático en la raíz, Chromium headless sobre `127.0.0.1`.
- Gates sobre servidor: `integration-verify.mjs` (:8765, PASS=47), `ui-port-verify.mjs` (:8768, PASS=38), `ui-layer-verify.mjs` (:8770, PASS=13), `input-design-verify.mjs` (:8771, 17/17). `persist-design-verify.mjs` apunta a una ruta `file://` configurada dentro del arnés. Salidas: `resultados-*.txt`.
- Deploy: surge.sh sigue sirviendo la versión legacy; en el repo no hay herramienta de deploy.
