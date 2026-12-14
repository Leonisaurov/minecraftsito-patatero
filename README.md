# Minecraftsito Patatero

Clon casero en Canvas 2D, en español, sin Java y sin dependencias de servidor. Dos pantallas: `index.html` (menú) y `game.html` (partida). La rama integrada junta el rewrite del usuario (entidades, mapa, cámara, gráficos y sistema de UI propio) con una capa portada encima: menú de mundos, mods, consola de comandos y controles táctiles.

## Cómo servir

No hay build: es JavaScript de módulos y archivos estáticos. Desde la raíz del repo:

```
python3 -m http.server 8765
```

Abre `http://127.0.0.1:8765/index.html` para el menú o `http://127.0.0.1:8765/game.html?world=<id>` para entrar directo a un mundo. `boot.js` debe resolverse antes que `game.js`/`main.js`; ambos HTML lo garantizan. Para probar lo último integrado (horno, inventario, texturas) usa **`game.html?world=debug`**: mundo efímero con suelo plano, un horno junto al spawn (a la izquierda, en `(9,8)`), muestras de bloques y `trigo-4`, tronco y empanadillas en el inventario.

Versión web de pruebas (rama `integrate-on-remote`, publicada por GitHub Pages con la insignia «Versión de pruebas» en el menú): **https://leonisaurov.github.io/minecraftsito-patatero/**. Es solo de pruebas: no toca `main` ni el despliegue histórico de surge.sh.

## Controles

- `WASD` / flechas — moverse
- `Espacio` / `Enter` — interactuar (saltar)
- `E` — abrir/cerrar inventario
- `H` — comer (en supervivencia); `G` — alternar supervivencia/creativo
- Clic izquierdo mantenido — minar el bloque apuntado (en supervivencia progresa con grieta según dureza/herramienta; en creativo rompe al instante); clic derecho — colocar, o abrir horno/mesa/cofre/bloque de comandos (o comer si tienes comida en la mano)
- Backtick o `/` — abrir consola; `Esc` cierra; `Enter` ejecuta; `↑`/`↓` historial; `Tab` completa
- "Controles táctiles" en Opciones: `Auto` / `Siempre` / `Nunca`; además, ajustes de joystick (zona muerta del stick, pasos de 0.05) y de apuntado táctil (`Absoluto`/`Relativo`), persistidos en `mcp.settings.v1` — detalle en `ANDROID_CONTROLS.md`

El estado de entrada vive en `assets/js/inputs.js`: ratón en coordenadas relativas al canvas, teclas ignoradas mientras se escribe y todo soltado al perder el foco.

## Menú y mundos

El menú navega por hashes: `#main`, `#play`, `#create`, `#rename`, `#options`, `#controls`, `#mods`. En `#play` se listan los mundos por última partida con Jugar/Renombrar/Eliminar; `#create` pide un nombre (máx 24 caracteres) y genera id y semilla; `#rename` cambia solo el nombre, conservando id y semilla. `game.html?world=<id>` usa ese mundo; sin id se crea o se reanuda el último. Cada mundo guarda el snapshot de mods y generador.

## Generación del mundo

Cada mundo se genera de forma determinista a partir de su semilla (`new Map(seed, onSet)`): la semilla guardada en `mcp.worlds.v1` llega al `Map` (fallback `sample-world`) y la misma semilla produce siempre el mismo terreno. Se combinan 8 planos de ruido por capa (cont, alt, det, hum, temp, cueva, mena, dirt) para la altura `h(x)` y los biomas llano, bosque, seco y húmedo, con pasto, tierra y piedra, cuevas y menas (`empanadillas`), y árboles y flora deterministas por coordenada. El mapa usa chunk-LRU de 64 y cachés auxiliares LRU.

`spawnPoint()` elige un punto con corredor despejado y **nunca bajo el nivel del agua**. La capa `y<=0` es bedrock estructural e irrompible: `isBedrock()` depende sólo de la coordenada y ni `/set` ni `ATTACK` lo sobrescriben. Los valles bajos se inundan con `agua` (bloque pasable, transparente) y la supervivencia muestra burbujas de oxígeno al sumergirse. Bocas de cueva y menas se generan en la franja que la cámara muestra bajo la superficie (`y ∈ [h-4,h-1]`; el viewport garantiza 5 filas visibles y crece con el alto de la ventana). Las flores bajo una copa se desplazan a un vecino llano. `generatedEntries()` entrega las celdas generadas como baseline de `edits`, de modo que el terreno intacto —incluido el spawn— no cuenta como edición del jugador.

## Mods

Catálogo en `mods/mods.json`; cada mod lleva `mod.json` (id, versión, `apiVersion`, dependencias) e `index.js`. El de prueba (`mods/test-mod/`) registra `bloque-patata` (con textura `pasto`; el trigo conserva la suya a propósito), los comandos `/saluda` y `/modsaludo` y el generador `test-mod-plano`. La API (`assets/js/mods/api.js`) permite registrar u overrides de bloques, items (con metadatos `tool`/`hand`), texturas, biomas, generadores, recetas, fundiciones y combustibles (`registerSmelt`/`registerFuel`), comandos (con metadatos `usage`/`description`/`args` tipados), vistas, HUDs y gamemodes (`registerGamemode`), entidades y efectos (`registerEntity`/`registerEffect`: el test-mod trae la demo `patata-corredora` y el efecto `viento`), además de hooks — incluidos los cancelables `block:break:before` y `block:place:before`; ids y comandos del núcleo quedan reservados. Activar/desactivar se hace en `#mods` o con `/mod`; al desactivar se revierte lo aportado. Para un menú con inventario propio, `assets/js/ui/InventoryGrid.js` construye las filas y la hotbar enlazadas a `inventory.revision`: se sincronizan solas y se ocultan/conservan como el inventario real. Guía completa en `MODDING.md` y referencia en `MOD_API.md`.

## Consola y comandos

| Comando | Uso |
|---|---|
| `/help` (`/?`) | lista comandos |
| `/give <bloque> [n]` | añade al hotbar |
| `/set` / `/setblock <bloque> [x] [y]` | coloca bloque, pide `/confirm` |
| `/fill <x1> <y1> <x2> <y2> <bloque>` | rellena un volumen (máx. 4096 celdas; bedrock exige confirmación y nunca se sobrescribe) |
| `/tp <x> <y>` | teletransporta, pide `/confirm` |
| `/seed`, `/world` | semilla y delta guardado |
| `/gamerule <keepInventory\|fallDamage\|hungerDrain> [valor]` | consulta o fija reglas de supervivencia |
| `/time [day\|night\|set <n>\|query]` | fija/consulta la hora del mundo (0=día, 13000=noche; tiñe el cielo, no avanza sola) |
| `/say <texto…>` | imprime una línea en la consola |
| `/kill` | mata al jugador y lo reaparece en el spawn |
| `/execute [if\|unless …] [as <t>] [at\|positioned <x> <y>] run <comando…>` | ejecuta otro comando con condiciones (`block`/`entity`/`score … matches`) y contexto para `~N` (Etapa IV) |
| `/scoreboard objectives\|players …`, `/tag …`, `/testfor <target>` | marcador por mundo, etiquetas y prueba de existencia (Etapa IV; detalle en `COMMANDS.md`) |
| `/gamemode [survival\|creative\|<registrado>]` | cambia de modo (sin argumento alterna); los modos de mods se aplican vía `Survival.setMode` |
| `/inventory` (`/i`) | explica cómo abrir el inventario (tecla `E`) |
| `/mod <list|enable|disable> [id]` | gestiona mods |
| `/save` | guarda el delta del mundo |
| `/reset` | borra ediciones, pide `/confirm` |
| `/confirm`, `/cancel`, `/clear` | confirmar, cancelar, limpiar log |
| `/summon <entidad> [x] [y]` | invoca una entidad registrada por un mod (imprime `<entidad>#<uid>`); id desconocido enumera las registradas |
| `/effect <efecto> [jugador\|@p\|#uid] [duración] [nivel]` | aplica un efecto registrado al jugador o a una entidad |

`~N` es relativo a la fuente (jugador, bloque de comandos o `/execute at`). Los comandos de mods también entran aquí. El historial se guarda en `mcp.console.v1`. Autocompletado contextual con `Tab` por tipos de argumento (bloque, item, entidad, efecto, modo, selector, número…) además de comandos, reglas y hora. Detalle y límites en `COMMANDS.md`.

## Supervivencia

Por defecto la partida arranca en **supervivencia**: 10 corazones (salud 20) y 10 muslos (hambre 20) dibujados en `ui/SurvivalHud.js` sobre `camera.ui`, antes del overlay del shell. El hambre drena despacio; a 0 quita 1 corazón cada 4 s. Caer más de 3 teselas quita daño según la altura. Al llegar a 0 el jugador respawnea conservando el inventario (no hay sistema de drops) y vuelve a llenar salud y hambre. Comer `empanadillas` (+8) con clic derecho o `H` consume una unidad de la mano; el trigo no se come (sólo se cocina en el horno). También se puede usar `Survival.registerFood(id, valor)` desde un mod.

## Mundo vivo (Etapa III)

Seis especies core (`gallina`, `cerdo`, `vaca`, `oveja`, `papaseta` y el hostil nocturno `acechador`) aparecen de forma natural según bioma y hora, con comportamientos (vagar, pastar, huir, seguir), alimentación y cría, leche con cubo, huevos y lana. Del mismo modo hay agricultura: la azada labra (`labrada`/`labrada-humeda`), se siembra y se cosecha trigo, papa y zanahoria con tiempos distintos en seco y con agua adyacente. El ciclo día/noche avanza solo (regla `dayLength`; `/time` lo fija y persiste al instante), con iluminación por profundidad y antorcha, partículas y audio sintetizado sin ficheros. Combate e interact con animales usan las mismas vías de siempre (clic izquierdo ataca, clic derecho interactúa antes que colocar).

## Ingeniería y automatización (Etapa IV)

Circuito completo de señales 0..15 (cables —incluido `cable-x` con dos canales aislados en una tesela—, puertas lógicas, temporizador, contador, comparador, sensores y bloques de comandos programables en cadena), transporte automático (tolva, conducto con TTL de 64 saltos y clasificador) y máquinas que transforman (horno automático, fábrica 3×3, segadora y máquinas registradas por mods vía `registerMachine`), más puerta/pistón/plataforma físicos y el cobre como material nuevo. Todo con presupuestos duros: tick de señal de 100 ms con 1500 evaluaciones, radio activo ≤64 teselas y persistencia por mundo en `mcp.world.circuits/auto/machines/mech/scoreboard/cmdblocks.<id>`. Para practicar sin guardar nada: `game.html?world=demo-puerta` (y `demo-logica`, `demo-almacen`, `demo-fundicion`, `demo-granja`, `demo-programable`, `demo-mod`, `demo-contador`). Guía: `AUTOMATION.md` (visión general), `CIRCUITS.md`, `TRANSPORT.md`, `MACHINES.md`; comandos nuevos (`/scoreboard`, `/tag`, `/testfor`, `/execute if…`) en `COMMANDS.md`. Evidencia pública de la etapa (capturas reales y JSONs de rendimiento): **`evidencias.html`**.

## Horno

El horno es **parte del juego, no un mod**: hay un estado por bloque, así que dos hornos no comparten contenido. Se abre con clic derecho sobre el bloque `horno`. Funde por tabla de recetas (`game/furnace.js`, ampliable con `registerSmelt`/`registerFuel` de mods): `trigo-4` ×2 → empanadilla y `tronco` → `carbon`. Acepta un combustible por ranura, hasta **64** unidades; la duración depende del material (`carbon` 80 s, `tronco`/`wood` 15 s, `stick`/`ladder` 5 s, `hojas` 2 s). La llama del menú se llena al encender y baja mientras queda mecha; la flecha se rellena con la cocción. Sigue cocinando con el menú cerrado y su estado se guarda por mundo en `mcp.world.furnaces.<id>` (el mundo `debug` es efímero); si la bolsa está llena, lo no entregado se conserva en el horno (también tras recargar). Si rompes el bloque, el contenido vuelve a la bolsa. Código: `assets/js/game/furnace.js` (estado, tabla de fundición y tiempos), `assets/js/ui/FurnaceView.js` (menú y animación) y `assets/js/shell/furnace.js` (instalación, apertura y persistencia). En creativo no hay daño ni drenaje y el HUD se oculta. `/reset` reinicia también salud y hambre. La fuente de verdad es `assets/js/game/survival.js`; el estado se guarda por mundo en `mcp.world.survival.<id>`.

## Mesa de trabajo, cofre y minería

La mesa (`trabajo`) se fabrica con 4 `wood` en el crafteo personal (2×2) y se abre con clic derecho: rejilla 3×3 propia con resultado derivado que solo consume al fabricar (si el resultado no cabe en la bolsa, no consume). En la mesa se fabrican el `cofre` y el `horno` (anillos de 8 con el centro vacío) y las herramientas: pico, pico-piedra, pala y hacha (palo + madera/piedra). El cofre guarda 27 ranuras por coordenada en `mcp.world.chests.<id>`; solo se rompe si todo el contenido más el propio cofre cabe en la bolsa. En supervivencia los bloques se minan manteniendo el ataque (progreso con grieta visible según dureza y herramienta: pico/pala/hacha aceleran en sus materiales); en creativo la rotura es instantánea. La progresión completa: árbol → `wood` → `stick` → mesa → pico → piedra (`cobblestone`) → horno → `carbon` → herramientas de piedra. El mundo `?world=debug` reparte muestras (mesa, cofre, herramientas, horno) para probar sin progresar.

## Persistencia

Todo en `localStorage`, versionado por `assets/js/shell/storage.js`: `mcp.worlds.v1`, `mcp.settings.v1` (incluye ajustes táctiles), `mcp.mods.v1`, `mcp.console.v1`, `mcp.world.edits.<id>`, `mcp.world.survival.<id>`, `mcp.world.inventory.<id>` (bolsa por mundo; `/reset` no la vacía), `mcp.world.workbench.<id>` (stash de mesa por coordenada), `mcp.world.entities.<id>` (entidades persistentes), `mcp.world.farms.<id>` (reloj agrícola y cultivos plantados), `mcp.world.time.<id>` (hora del ciclo día/noche), `mcp.world.furnaces.<id>`, `mcp.world.chests.<id>`, `mcp.world.cmdblocks.<id>` (configuración v2 y último resultado de cada bloque de comandos), `mcp.world.circuits.<id>` (nodos de señal), `mcp.world.scoreboard.<id>` (marcador), `mcp.world.auto.<id>` (buffers de tolva/conducto/clasificador/segadora), `mcp.world.machines.<id>` (máquinas por coordenada) y `mcp.world.mech.<id>` (puerta/pistón/plataforma/llave). Los formatos anteriores sin campo `v` se tratan como v0 y se migran a v1; una versión futura nunca se sobrescribe y un JSON corrupto nunca se borra en lectura (al escribir encima se conserva antes una copia `<clave>.corrupt.<ts>`). El delta de terreno se escribe observando `map.onSet` (sin envolver `get`/`set_map`), con debounce de 1,5 s y flush al ocultar o cerrar la pestaña. Solo se guardan las celdas tocadas por el jugador: el terreno generado sin tocar se omite. `map.cords` es la fuente de verdad.

## Arte

Generadores Python sin dependencias en `tools/`:

```
python3 tools/generate_graphics.py
python3 tools/generate_variants.py
```

Salida en `assets/images/` (y `favicon.ico`) y en `assets/images/variants/`. Es pixel-art original: no se usó arte de Minecraft píxel a píxel; el tema "patatero" (papas, brotes, "PUM") es el sello propio.

## Verificación

La batería vive dentro del repo (`tests/run-all.mjs`, con servidor propio
y logs por suite) y corre también en CI (`.github/workflows/ci.yml`).
Cómo ejecutarla, qué cubre cada suite y qué resultados dieron ambas
consolidaciones está en `TESTING.md`. Resumen cons1:
física 5/5, frente A 31/31 (+18/18 adversativos), frente B 48/48
(+13/13 y 9/9 adversativos), frente C 30/30, más sondas integradas de
mesa real, fuga de input §15, hooks cancelables y rendimiento
(`PERFORMANCE.md`). En cons2 la batería integrada da RUN-ALL OK
(`progression` 54/54, `entities-probe` 25/25) y `tests/perf-cons2.mjs`
mide rendimiento sin veredicto. Los arneses históricos citados en
revisiones anteriores (`integration`, `worldgen`, `ui-port`, …) ya no
están en disco; no se afirma su resultado en esta consolidación.

## Limitaciones conocidas

- El terreno generado no se guarda: solo el delta del jugador; al recargar se regenera con la semilla.
- El agua inunda los valles bajos y la supervivencia consume oxígeno al sumergirse (ver §Supervivencia y `agua.png`), pero no hay natación dirigida: la flotación es la de la física de bloques pasables.
- Varias pestañas: gana el último que escribe (last-writer-wins); no hay bloqueo entre pestañas.
- Un mod ejecuta JavaScript con confianza plena en el contexto de la página (sin sandbox): instalar un mod es ejecutar su código. Ver `MODDING.md`.
- `/save` usa singular para un bloque (`Guardado 1 bloque`) y plural para varios.
- El antiguo `assets/js/ui.js` se eliminó: la UI real está en `assets/js/ui/`.
- Los arneses de verificación viven en `tests/` y no forman parte del artefacto de Pages (solo runtime del juego).
- surge.sh sigue sirviendo la versión legacy; la versión de pruebas actual se publica en GitHub Pages desde `integrate-on-remote` (enlace arriba).
