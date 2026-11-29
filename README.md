# Minecraftsito Patatero

Clon casero en Canvas 2D, en español, sin Java y sin dependencias de servidor. Dos pantallas: `index.html` (menú) y `game.html` (partida). La rama integrada junta el rewrite del usuario (entidades, mapa, cámara, gráficos y sistema de UI propio) con una capa portada encima: menú de mundos, mods, consola de comandos y controles táctiles.

## Cómo servir

No hay build: es JavaScript de módulos y archivos estáticos. Desde la raíz del repo:

```
python3 -m http.server 8765
```

Abre `http://127.0.0.1:8765/index.html` para el menú o `http://127.0.0.1:8765/game.html?world=<id>` para entrar directo a un mundo. `boot.js` debe resolverse antes que `game.js`/`main.js`; ambos HTML lo garantizan.

## Controles

- `WASD` / flechas — moverse
- `Espacio` / `Enter` — interactuar (saltar)
- `E` — abrir/cerrar inventario
- Clic — elegir un bloque; clic derecho — interactuar
- Backtick o `/` — abrir consola; `Esc` cierra; `Enter` ejecuta; `↑`/`↓` historial; `Tab` completa
- "Controles táctiles" en Opciones: `Auto` / `Siempre` / `Nunca`

El estado de entrada vive en `assets/js/inputs.js`: ratón en coordenadas relativas al canvas, teclas ignoradas mientras se escribe y todo soltado al perder el foco.

## Menú y mundos

El menú navega por hashes: `#main`, `#play`, `#create`, `#rename`, `#options`, `#controls`, `#mods`. En `#play` se listan los mundos por última partida con Jugar/Renombrar/Eliminar; `#create` pide un nombre (máx 24 caracteres) y genera id y semilla; `#rename` cambia solo el nombre, conservando id y semilla. `game.html?world=<id>` usa ese mundo; sin id se crea o se reanuda el último. Cada mundo guarda el snapshot de mods y generador.

## Generación del mundo

Cada mundo se genera de forma determinista a partir de su semilla (`new Map(seed, onSet)`): la semilla guardada en `mcp.worlds.v1` llega al `Map` (fallback `sample-world`) y la misma semilla produce siempre el mismo terreno. Se combinan 8 planos de ruido por capa (cont, alt, det, hum, temp, cueva, mena, dirt) para la altura `h(x)` y los biomas llano, bosque, seco y húmedo, con pasto, tierra y piedra, cuevas y menas (`empanadillas`), y árboles y flora deterministas por coordenada. El mapa usa chunk-LRU de 64 y cachés auxiliares LRU.

`spawnPoint()` elige un punto con corredor despejado. La capa `y<=0` es bedrock estructural e irrompible: `isBedrock()` depende sólo de la coordenada y ni `/set` ni `ATTACK` lo sobrescriben. `generatedEntries()` entrega las celdas generadas como baseline de `edits`, de modo que el terreno intacto —incluido el spawn— no cuenta como edición del jugador.

## Mods

Catálogo en `mods/mods.json`; cada mod lleva `mod.json` (id, versión, `apiVersion`, dependencias) e `index.js`. El de prueba (`mods/test-mod/`) cambia la textura de `trigo` a `flor` (antes `cobblestone`, que teñía toda la piedra), registra `bloque-patata`, los comandos `/saluda` y `/modsaludo` y el generador `test-mod-plano`. La API (`assets/js/mods/api.js`) permite registrar u overrides de bloques, items, texturas, biomas, generadores, recetas, comandos, vistas y hooks; ids y comandos del núcleo quedan reservados. Activar/desactivar se hace en `#mods` o con `/mod`; al desactivar se revierte lo aportado.

## Consola y comandos

| Comando | Uso |
|---|---|
| `/help` (`/?`) | lista comandos |
| `/give <bloque> [n]` | añade al hotbar |
| `/set <bloque> [x] [y]` | coloca bloque, pide `/confirm` |
| `/tp <x> <y>` | teletransporta, pide `/confirm` |
| `/seed`, `/world` | semilla y delta guardado |
| `/inventory` (`/i`) | abre/cierra inventario |
| `/mod <list|enable|disable> [id]` | gestiona mods |
| `/save` | guarda el delta del mundo |
| `/reset` | borra ediciones, pide `/confirm` |
| `/confirm`, `/cancel`, `/clear` | confirmar, cancelar, limpiar log |

`~N` es relativo a la selección/jugador. Los comandos de mods también entran aquí. El historial se guarda en `mcp.console.v1`.

## Persistencia

Todo en `localStorage`: `mcp.worlds.v1`, `mcp.settings.v1`, `mcp.mods.v1`, `mcp.console.v1` y `mcp.world.edits.<id>`. El delta se escribe observando `map.onSet` (sin envolver `get`/`set_map`), con debounce de 1,5 s y flush al ocultar o cerrar la pestaña. Solo se guardan las celdas tocadas por el jugador: el terreno generado sin tocar se omite. `map.cords` es la fuente de verdad.

## Arte

Generadores Python sin dependencias en `tools/`:

```
python3 tools/generate_graphics.py
python3 tools/generate_variants.py
```

Salida en `assets/images/` (y `favicon.ico`) y en `assets/images/variants/`. Es pixel-art original: no se usó arte de Minecraft píxel a píxel; el tema "patatero" (papas, brotes, "PUM") es el sello propio.

## Verificación

No hay tests ni CI dentro del repo. Los arneses están fuera, en `/data/home/Develop/.tmp/menu-verify/` y `/data/home/Develop/.tmp/cam-col-verify/`, con Chromium headless:

```
python3 -m http.server 8765
node /data/home/Develop/.tmp/menu-verify/integration-verify.mjs http://127.0.0.1:8765/
node /data/home/Develop/.tmp/menu-verify/worldgen-verify.mjs http://127.0.0.1:8765/
node /data/home/Develop/.tmp/menu-verify/ui-port-verify.mjs http://127.0.0.1:8768/
node /data/home/Develop/.tmp/menu-verify/ui-layer-verify.mjs http://127.0.0.1:8770/
node /data/home/Develop/.tmp/menu-verify/input-design-verify.mjs http://127.0.0.1:8771/
node /data/home/Develop/.tmp/menu-verify/globals-verify.mjs http://127.0.0.1:8765/
node /data/home/Develop/.tmp/cam-col-verify/pointer-verify.mjs http://127.0.0.1:8765/
node /data/home/Develop/.tmp/cam-col-verify/physics-verify.mjs http://127.0.0.1:8765/
```

Últimos resultados registrados: `integration` 47/47, `worldgen` 16/16, `worldgen-core` 15/15, `ui-port` 38/38, `ui-layer` 13/13, `input-design` 17/17, `globals` 12/12, `pointer` 14/14, `physics` 5/5, `persist-design` 16/16. El arnés `worldgen` mide la variedad agregando 40 columnas (`x=0..40`, `y=0..40`): una sola columna no basta, semillas distintas dan perfiles distintos y `max_flores_por_columna=1`. `worldgen-core` y `persist-design` apuntan a rutas `file://` configuradas dentro de sus arneses. Capturas y `resultados-*.txt` viven fuera del repo.

## Limitaciones conocidas

- El terreno generado no se guarda: solo el delta del jugador; al recargar se regenera con la semilla.
- Varias pestañas: gana el último que escribe (last-writer-wins); no hay bloqueo entre pestañas.
- `/save` usa singular para un bloque (`Guardado 1 bloque`) y plural para varios.
- El antiguo `assets/js/ui.js` se eliminó: la UI real está en `assets/js/ui/`.
- Los arneses de verificación están fuera del repo y no forman parte del deploy.
- surge.sh sigue sirviendo la versión legacy; aquí no hay herramienta de deploy.
