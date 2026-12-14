# CHANGELOG

Entradas por consolidación. Los hashes son de la rama `integrate-on-remote`
(`git log` al documentar Etapa III: HEAD `c269489`; Etapa IV: HEAD `7c0c2ee`).

## Etapa V — Civilización, habitantes autónomos y exploración

Contrato entre frentes: `ETAPA5_CONTRACTS.md` (`d27546c`, con el andamiaje
de 12 registros nuevos en `mods/api.js`: profesiones, actividades,
habitantes, trueques, diálogos, estructuras, botín, encargos, lugares de
trabajo, reglas de asentamiento, necesidades y marcadores, todos con
rollback en `clearMod`). Checkpoint de la Etapa IV:
`checkpoint-stage4-862416c`. Tres frentes en worktrees, integrados y
verificados con `critico` (modo B, varias rondas). Docs:
`CIVILIZATION.md`, `NPCS.md`, `PROFESSIONS.md`, `STRUCTURES.md`,
`SAVE_FORMAT.md`.

### Frente A — Habitantes, IA y persistencia (`49a5ade`, cableado `0a66ace`)

- Entidades **suspendidas/huérfanas** en el host (sin `onDeath`, UID estable,
  tope 400 solo activas; `shell/entities.js` persiste `inactive` en el mismo
  payload v1). Desactivar un mod ya **no borra** sus entidades: quedan
  huérfanas recuperables y se rehidratan al reactivar (antes era pérdida
  silenciosa — corrección prioritaria §4.3 del encargo).
- `game/nav.js`: A* acotado (paso/subida/caída≤3/escalera) con caché por
  `terrainVersion` (incl. aviso `'hydrate'` de `map.deleteCord`, para que
  `/reset` no deje rutas obsoletas); seguimiento por `vx` + salto real,
  replan acotado ante bloqueos, nunca teletransporte.
- `shell/npcs.js` + `game/npcs.js`: especie `patatero` (frames por
  profesión/variante), rutinas por ciclo día/noche, necesidades amables
  (sin muerte por hambre), peligro→casa, suspensión regional (>64 se
  suspende, <48 vuelve con el mismo UID/inventario), cerebro degradante
  ante actividades que lanzan (una vez, sin bucle 4 Hz).

### Frente B — Profesiones, economía y asentamientos (`10b1bb9`, cableado `5be96c8`)

- 6 profesiones vanilla con `activityFn` por fases sobre el ctx de A:
  agricultor/minero/herrero **solo** actúan en su puesto asignado (protección
  verificada por crítico), comerciante con stock finito y reposición desde
  su cofre, transportista con `transferOnce`. Nada se crea de la nada.
- Comercio **atómico** (simulación previa + rollback real; el de `restock`
  multi-pila quedó atómico con neto y tránsito observables), moneda `ficha`
  sin receta de fabricación y sin ciclos de trueque rentables (probe de
  grafo), reservas de tarea en memoria, encargos de un solo cobro.
- Asentamientos persistidos (`mcp.world.settlements`), hogares por cama,
  `/hogar` y `/trabajo <tipo>`, `ui/TradeView.js` con ranuras reales.
- §16: drenaje de `transferTransit` (`drainTransferTransit` + metas con
  tope 512 y huérfanas diagnosticables `auto.transitOrphans()`) y fantasmas
  visuales re-resueltos en cofre/horno/mesa al cambiar registros.

### Frente C — Estructuras, exploración, arte y §16 (`3958ce9`, cableado `112b6e2`)

- 6 estructuras vanilla deterministas por región (`alea(seed|id|rx,ry|s1)`)
  sin tocar la generación de terreno ni `genVersion`: veto permanente ante
  ediciones del jugador, anti-solape, reanudación de colocaciones a medias
  (zombis), botín de una sola tirada con `lootPending` drenable al instalar.
  Persistencia `mcp.world.structures`.
- Exploración: marcadores por mundo con auto-descubrimiento, `/mapa` con
  muestreo real del terreno (129×129), diálogo social (`ui/DialogView.js`)
  con temas/encargo/comercio desde el estado real.
- Arte original por generador (`tools/generate_npcs.py`): 54 frames de
  patatero (6 oficios × idle/andando × 3 variantes con accesorio propio),
  `cama`, `ficha`, más el mod demo `civilizacion-demo` (apicultor patatero
  solo con APIs públicas).
- §16: pistón con sprite rotado por facing y brazo al extenderse (solo
  dibujo, contrato físico intacto) y plataforma vaivén autónoma configurable
  (modo/potencia, rango, velocidad, pausa; default histórico). La fuente
  completa sigue sin subconjunto (sin `fontTools`; no se sacrifica glifo).

### Integración y correcciones de crítico (todas las rondas, `112b6e2`…`785aad5`)

- `puerta-abierta` entra en `PASSABLE` (la puerta abierta era sólida en
  física: nadie podía cruzarla) y la cama es atravesable.
- Fixes CONFIRMADO verificados con sondas repetidas: agricultor sin granja
  no cosecha (ni con target residual lejano), `settlements.dispose` no
  amputa handlers `onSet` ajenos, `restock` atómico sin duplicar,
  huérfanas de tránsito observables, actividad/profesión que lanza degrada
  una vez, caché de rutas invalidada tras `deleteCord`, `spawn`/
  `spawnInhabitant({uid})` heredan data de la inactiva, huella de aldea
  48 (veto cubre x+46), zombis reanudados, solape también en `buildAt`,
  veto de origen `mod` coherente en vivo y al recargar, plataforma
  `min==max` camina al off degenerado, guarda de idempotencia de
  `installStructures` (sin host paralelo).
- Demos jugables nuevas: `demo-aldea`, `demo-agricultor`, `demo-comercio`,
  `demo-herreria`, `demo-navegacion`, `demo-expedicion` (sin contaminar
  partidas; las 8 de Etapa IV intactas).
- Android físico sigue **no** verificado: tacto por emulación CDP
  (diálogo/comercio/mapa) — declarado.

## Etapa IV — Ingeniería, circuitos y automatización

Contrato entre frentes: `f20e708`. Integración en `integrate-on-remote`
hasta `7c0c2ee` (evidencia pública). Esta etapa cierra además dos
pendientes §24 de cons2: el fantasma visual de bolsa de mod queda
**resuelto** (el ítem se re-resuelve al reactivar el mod sin mover el
stack, verificado E2E) y la fuente Caskaydia lleva ya su **licencia OFL
distribuible** en el repo (`assets/fonts/LICENSE-Caskaydia.txt`, datos
de la tabla `name` IDS 0/7/8/9/13/14; el subset sigue pendiente por
ausencia de `fontTools`). Android real sigue **no** verificado (solo CDP).

### Frente A — Señales, sensores y bloques de comandos programables

- `game/signals.js`: motor de señales 0..15, tick lógico 100 ms con
  presupuesto 1500/tick (aplicado por `shell/circuits.js`), radio
  activo ≤64, tope 20000 nodos; 26 defs core (cables con canales
  `h`/`v` aislados en `cable-x`, temporizador 2..16, repetidor 1..4 +
  diodo, botón 10 ticks, detector de flanco 1 tick, comparador
  front≥side, contador mod 16, memoria SR) y 7 sensores con
  `pollEvery ≥2` y lectura 0 honesta sin proveedor. `powerAt`/`powerInto`/
  `levelAt(x,y,canal)`/`roseSince` por fachada; correcciones de
  `levelAt` por canal y pulsos `signal-edge` no perdidos (`a961e50`,
  `ffdecda`, `04d299a`).
- Cmdblocks v2 `{facing, trigger, conditional}` con migración v1,
  cadena por facing depth<8 con presupuesto global 8/tick, salida de
  señal 15 un tick tras éxito y `conditional` inicial documentado
  (`game/commandblock.js:287`).
- Comandos `/scoreboard` (persistido), `/tag`, `/testfor` y `/execute`
  `if|unless …`/`as`/`at|positioned` encadenable (profundidad ≤8).
  API: `registerSignalComponent`, `registerMachine`,
  `registerContainerAdapter`, `registerBlockMobility`.
- Cableado del integrador: `installCircuits` con env de sensores real
  (`c116500`).

### Frente B — Transporte, máquinas y cobre

- `game/containers.js`: adaptadores (bolsa/cofre/horno/buffers/máquina),
  stack `{id,amount,durability,meta}` y `transferOnce` atómico con
  rollback fiel (`restore`; `transferTransit` como último recurso
  documentado). Tolva (5 ranuras, 400 ms, parada por señal vía
  `powerInto`), conducto (TTL 64 saltos, se detiene visible),
  clasificador (filtro 9, match→facing, resto→derecha), horno
  automático sobre reglas vanilla (puerta `outOk`), fábrica (matcher
  compartido con la mesa, consume solo al completar, selector por
  iconos), segadora (núcleos de `farms.js`; replanta solo con semilla).
- Cobre: mena determinista en franja media (roba celdas que serían
  hierro en 5–14), `cobre-crudo`→`lingote-cobre`, cable ×3 por 2
  lingotes, componentes ≤2 cobre/≤1 hierro. Persistencia
  `mcp.world.auto`/`mcp.world.machines`.
- Correcciones: rollback fiel en `MachineAdapter` y puerta `outOk`
  (`680a368`); cableado auto/machines y seam de rotura en `player.js`
  (`a789d35`).

### Frente C — Mecanismos físicos y mundos demo

- Puerta/`puerta-abierta` (swap por host, manual o señal, no cierra con
  ocupante), pistón/adhesivo (empuje ≤4 con contrato de movilidad;
  inmóvil ⇒ no mueve nada), plataforma lanzadera ±3 teselas a
  1/0.45 s solo en su eje, llave (rota facing / cicla cables; con la
  llave los menús no abren) e inspección (`/inspect` en consola).
  Persistencia
  `mcp.world.mech.<id>` (`46df764`, `eefc6c1`).
- 8 mundos demo efímeros `?world=demo-*` (puerta, lógica, almacén,
  fundición, granja, programable, mod, contador) en
  `shell/demo-worlds.js`; cableado del integrador (`d671764`).

### Integraciones y cierre

- `powerInto` en auto, guarda `furnaceAt`, precedencia sensor-horno,
  medida por total de ranuras (`2812948`); suites
  circuits/automation/mechanisms en `run-all` (`d2a67a3`); texturas
  demo, licencia OFL y refresco de fantasmas de bolsa al reactivar mods
  (`4699931`); seam de fantasma solo contra gráficos reales (`2a8717a`);
  demos tras circuits/auto/machines por la hidratación vía `onSet`
  (`85cbde9`); evidencia pública `evidencias.html` + `evidencias/`
  (`7c0c2ee`).
- Rendimiento: p50 16.7 ms en III y en IV, sin regresión sobre ruido
  headless (varianza entre tandas declarada, sin afirmar mejora);
  estrés en `tests/perf-etapa4.mjs` (`f6348e1`). Tests: circuits 50,
  automation 38 (fuzz 600 transfers semilla 12345), mechanisms 34.
- Documentación de la etapa: `AUTOMATION.md`, `CIRCUITS.md`,
  `TRANSPORT.md`, `MACHINES.md` + actualización de `MOD_API.md`,
  `MODDING.md`, `COMMANDS.md`, `ANDROID_CONTROLS.md`, `PERFORMANCE.md`,
  `TESTING.md`, `ARCHITECTURE.md`, `README.md` y `ASSET_PROVENANCE.md`.

## Etapa III — Mundo Vivo (entidades vivas, agricultura, luz y audio)

Contrato entre frentes: `e760e32`. Cierre de dos pendientes de cons2: el
fantasma de bolsa conserva el id (limitación restante solo visual hasta
mover/reactivar el stack) y `/reset` sigue sin vaciar la bolsa persistida
(documentado en `MODDING.md`).

### Frente A — Entidades vivas, comportamiento, spawner, combate y audio

- `game/entities.js` ampliado: frames idle/walk/hurt por distancia con
  flip por histéresis, IA de behavior a 4 Hz escalonada con `ctx.ia`,
  daño por contacto hostil, `dropsFit` acumulativo (muerte bloqueada a
  1 HP con bolsa llena, sin pérdida), `vx = 0` sin behavior y clamps
  existentes. `api.registerBehavior` con rollback (`828692f`).
- `shell/spawn.js`: spawner natural (tick 2 s, 4 intentos, bioma/hora,
  distancia 9–24, `maxNearby`, retirada >48 tiles; jamás
  tamed/named/persistent/baby). `game/vanilla-animals.js`: 6 especies
  core con behaviors (wander/graze/flee/follow/idle), alimentación y cría
  acotada (cooldown por pareja y por especie persistido en la meta del
  host), leche con cubo, huevo periódico y lana de oveja. Cableado en el
  integrador (`dc7500b`).
- Combate en `game.js`: LOS muestreada, cooldown de 350 ms, knockback y
  daño por `toolDamageFor` con fallback; interact derecho sobre entidad
  antes que colocar. Audio sintetizado sin ficheros (`game/audio.js`:
  15 recetas de sonido, throttle 30 ms, tope 24 voces, `sfxVolume` defecto 0.7,
  contexto tras el primer gesto; sin música).
- Correcciones: crítico III-A (LOS, cría persistida, `vx` zombie, drops;
  `16caa4e`) y residual acumulativo de drops + cooldown de especie
  persistido (`5007baa`).

### Frente B — Agricultura, alimentos, durabilidad y minerales

- `game/crops.js` + `api.registerCrop` con rollback (espejado en
  `getRegistries().crops`); `shell/farms.js`: reloj agrícola con crédito
  offline ≤ 8 h, tick de 1 Hz con presupuesto de 32 materializaciones/s y
  congelación real de cultivos de mod desactivado. Bloques
  `labrada`/`labrada-humeda` (agua adyacente ×2); azada (labrar por
  INTERACT, sembrar/cosechar; cosecha por ATTACK). Tiempos: trigo
  210 s/105 s, papa 110/55, zanahoria 100/50 (`e051fce`).
- Tabla `FOODS` core + `api.registerFood` con precedencia
  api > fachada > core y rollback; durabilidad por entrada (fusión por
  (id, durabilidad), espejada en bolsa/cofre/stash con clamp
  [0, 100000]; a 0 no resucita); menas `carbon-mineral` somero e
  `hierro-mineral` profundo deterministas; fundición de papa/huevo
  cocidos y lingote de hierro; recetas de azada, pico de hierro, espadas
  y cubo. Reglas nuevas `dayLength` y `hostiles`. Crítico B:
  durabilidad en cofre/stash y congelación off (`64b1e8d`), más
  `registerFood` con rollback consultado primero por supervivencia
  (commits de cierre entre ambos).
- Costuras del integrador: delegación del registro de crops con rollback
  en `clearMod`, cableado de farms, bloques decorativos pasables con drop
  de `papa-silvestre` y azada como objeto largo en mano (`85a14b7`).

### Frente C — Biomas, ciclo día/noche, luz, partículas, parallax y arte

- Biomas `montana` (`heightAt ≥ 18`, superficie de piedra/nieve) y
  `patatero` (solo sobre lo que era `llano`, parches con `papa-silvestre`),
  con solape documentado en `map.js`; vegetación nueva pasable (arbusto,
  flores, piedra suelta, papa-silvestre con drop de papa).
- `shell/time.js`: ciclo día/noche persistente en
  `mcp.world.time.<id>` (`dayLength` defecto 600, clamp [120, 3600]);
  `/time set` y `shell.time` flushean la persistencia al instante vía
  `dayCycle` (`55404f4`). Iluminación `game/lighting.js` (offscreen
  invalidada por `onSet`/hora/resize, ambiente nocturno ≥ 0.45, emisores
  por registro + antorcha radio 4) y partículas `game/particles.js`
  (pool 300 swap-remove; sin dust fantasma tras teleporte, `d87ba73`).
  Parallax en `camera.js` con capas pre-renderizadas de 2048 px.
  Cierre del frente C cableado por el integrador (`29bba95`).
- Arte: 45 texturas nuevas vía `tools/generate_graphics.py` (animales de
  2 frames y frames resueltos por especie, cultivos y bloques/ítems de la
  etapa) (`988da5c`, `94a1f37`).

### Verificación Etapa III

- `animals-probe` 34, `agriculture-probe` 46, `world-probe` y
  `progression` 54 en la batería integrada; CI sobre `c269489` **en
  curso** al documentar (las dos corridas previas de la rama figuran en
  `failure` por ajustes de probes). Detalle en `TESTING.md`.

## Segunda consolidación — Entidades, efectos, persistencias y publicación

### Frente A — Entidades, efectos y comandos con metadatos

- `registerEntity`/`registerEffect` en `mods/api.js` con validación y
  rollback en `clearMod`; hosts `EntityHost` (física propia: colisión
  `isSolidAt`, sub-steps por distancia ≤ 0.25 con cap 240, clamp `w/h`
  [0.05, 8], cap absoluto de velocidad X ≤ 150) y `EffectHost`
  (`∏ mult^level` en espacio logarítmico con clamp final [0.01, 100],
  limpieza al morir vía `survival:death`); instalación shell con
  persistencia `mcp.world.entities.<id>` (debug efímero, tipos off
  saltados con aviso) y fachadas `__game.shell.entities`/`effects` (`66e3149`,
  cableado `82e7b62`).
- Correcciones del crítico A: tunneling por distancia, clamp de
  multiplicadores de efecto y alias fantasma (`a8d80d2`); cap absoluto de
  `vx` 150 y clamp de tamaño Symbol-safe (`b6ce4f0`).
- Comandos: `registerCommand` acepta función o forma objeto
  `{run, aliases, usage, description, args}` con tipos de argumento
  (`block/item/entity/effect/gamemode/number/selector`); autocompletado por
  tipo y `/help` con usage+description de los comandos de mods. `/summon`
  y `/effect` pasan a ser comandos reales (antes: error «no soportado en
  2D»); consola y bloques de comandos comparten el mismo registro sin
  cambios semánticos de presupuesto.
- Rendimiento medido (`tests/perf-cons2.mjs`, sin optimizaciones aplicadas
  a partir de la medición): conclusión rebajada «sin regresión detectada
  sobre el ruido del entorno headless». Detalle en `PERFORMANCE.md`.
- Rutas relativas en todo el runtime (catálogo, imports de mods, fuente)
  para servir desde subdirectorio; la fuente se carga como
  `assets/fonts/Caskaydia.ttf` relativa (`66e3149`, `a404869`).

### Frente B — Persistencias y ciclo de vida mod-off

- Stash de mesa persistente por coordenada
  (`mcp.world.workbench.<worldId>`): se conserva el huérfano y se restaura
  si reaparece una mesa en la coordenada; en `debug`, solo sesión.
- Bolsa persistente por mundo (`mcp.world.inventory.<worldId>`, dueño
  `attachInventoryPersistence`): serializa `data` por id y selección, clamp
  de cantidad [1, 64] al restaurar, fantasma por id si el mod está off; la
  rejilla 2×2 nunca persiste. `/reset` NO vacía la bolsa persistida.
- Horno/cofre con mod off: el restore conserva por id sin transmutar; una
  receta retirada en caliente congela la cocción; guards
  `status !== 'future'` en los restores de horno, cofre, mesa y bloque de
  comandos (`3384dc7` para este último). Cierre del crítico en dos rondas:
  bolsa persistente y guards (`61e2efa`), clamp de cantidad en restore,
  camino fantasma tras recarga y payload hostil en progression (`464b6b1`).

### Frente C — Táctil, arte y publicación

- Joystick de una sola curva: zona muerta ajustable `stickDeadzone`
  (defecto 0.18, rango [0.05, 0.4]), salida `^1.6`, digitales desde la
  misma salida con umbral 0.55; al 50 % la salida es 0.2219 por diseño.
  Apuntado relativo opcional (`touchAimMode`, sensibilidad 1.6) junto al
  absoluto. Ambos ajustes viven en `#options`, persistidos en
  `mcp.settings.v1` (`2cabc80`).
- Arte: cabezas de pico/pala rehechas; herramientas, stick y carbon a
  256 px (pico 1141 B, stick 884 B…); GUI pergamino `workbench-gui.png` /
  `chest-gui.png` en mesa y cofre (`1ed8efe`).
- Publicación: GitHub Pages desde `integrate-on-remote` (workflow
  `pages.yml`, insignia «Versión de pruebas» visible en `index.html`),
  CI con la batería completa (`.github/workflows/ci.yml`) y arneses
  incorporados al repo con runner central (`3725123`); font relativa y
  assert de `axisX` alineados en el integrador (`a404869`).

### Verificación cons2

- Batería local `tests/run-all.mjs`: RUN-ALL OK (integrado); `progression`
  54/54; `entities-probe` 25/25; `perf-cons2` sin veredicto (medición).
  Detalle en `TESTING.md`.

## 2026-12-11 — Consolidación de los frentes A/B/C

Base: `a1e3eb5` (checkpoint local avanzado). Contrato entre frentes en
`COORDINATION.md`; arquitectura verificada en `ARCHITECTURE.md`.

### Frente A — Motor, mods y comandos

- `mods/api.js`: `registerSmelt`/`registerFuel` con validación estricta
  (enteros `typeof number`, cotas duras) y **pilas con rollback** —
  sobrescribir apila y `clearMod` restaura la entrada anterior
  (`d4440e1`).
- `registerGamemode` y `registerHud`, y metadatos `tool`/`hand` saneados en
  items (`d4440e1`). Limitación actual: `/gamemode <registrado>` no se
  aplica (no existe `applyGamemode()` en la fachada); el comando lo dice.
- Comandos nuevos en `shell/commands.js`: `setblock`, `fill` (tope 4096
  celdas, bedrock intacto), `say`, `kill`, `gamerule`, `time` y
  `execute run|at` con propagación de `source` (`bee3d57`). `/summon` y
  `/effect` quedan reservados y responden error honesto «no soportado en
  2D» sin aparecer en `/help` (`499e3af`).
- Bloque de comandos: lógica pura (`game/commandblock.js`, modos
  `impulse`/`repeat`/`chain`, cadena en `+x` solo con `getBlockId`,
  `853e8d6`), shell con UI y persistencia
  `mcp.world.cmdblocks.<id>` (`a078728`), presupuesto único de 8/tick
  compartido y `dispose` en vuelo (`723e2e9`).
- Reloj: `/time` mantiene `worldTime` en el registro y lo expone en
  `__game.shell.time`; el integrador tiñe el cielo desde ahí (`8057b16`).
- Correcciones de crítico (A): validación estricta y pilas de
  smelts/fuels (`2a1d7d5`), cadena sin vecino fantasma (`853e8d6`),
  HUD mínimo solo-draw y reserva de `summon`/`effect` (`499e3af`).

### Frente B — Supervivencia y contenido

- Minería temporizada con grieta (`game/mining.js` + `HARDNESS`,
  `toolSpeedFor`, `dropFor` en `game/blocks.js`); en supervivencia solo
  rompe la rotura completada por minería, y si el botín no cabe no rompe
  (`029fd30`). Colocación rechazada si solapa al jugador o es bedrock.
- Modos y reglas: `Survival.modeDef()` (`survival|creative|registrado`)
  con defaults de supervivencia para modos de mod sin flags, y
  `listRules/getRule/setRule` para `keepInventory`, `fallDamage` y
  `hungerDrain` (`029fd30`).
- Mesa de trabajo 3×3 (`ui/WorkbenchView.js` + `shell/workbench.js`):
  rejilla propia no persistente, consume solo al fabricar con sitio.
  Recetas: trabajo 2×2 y en mesa los anillos de cofre y horno,
  pico/pala/hacha y pico-piedra (`game/crafting.js`), progresión a puño
  desde el primer árbol (sin regalo inicial de troncos).
- Cofre de 27 ranuras (`game/chest.js` + `shell/chest.js`, persistencia
  `mcp.world.chests.<id>`): romperlo exige que todo el contenido más el
  propio cofre quepan en la bolsa (regla del contrato §7,
  `COORDINATION.md`). Endurecido tras la revisión del crítico (`ea238c3`):
  `chestFitsInInventory` simula la entrega secuencial real (huecos y stacks
  consumidos, sin reutilizar un hueco para dos tipos) y `takeAll` descuenta
  por ranura lo entregado, conservando en su ranura lo que no quepa y
  borrando el estado solo si el cofre queda vacío. El mismo commit
  restaura al recargar el estado huérfano de horno/cofre (lo entrega
  `purgeBroken` sin descartarlo) y hace que el `dispose()` de la mesa
  devuelva la rejilla best-effort antes de ocultarse.
- Horno con fundición dinámica: recetas core `trigo-4`×2 → empanadillas y
  `tronco` → carbón, más `registerSmelt`/`registerFuel` de mods consultados
  sin caché (`game/furnace.js`); el horno deja de ser un mod.
- Cableado del integrador: tick de minería, instalaciones de mesa/cofre,
  rearmado de input y mira congelada bajo menús (`94caf63`).

### Frente C — UI, Android y arte

- Botón de cierre único `ui/CloseButton.js` (X dibujada, estados
  normal/hover/presionado), aplicado en inventario (con X y clic-fuera),
  horno, mesa, cofre y creativo; sobre `InventoryGrid` compartida
  (`28d357b`).
- Objeto en mano por tipo (`game/held.js`: `block`/`long`/`small`, override
  `.hand` acotado de mods, swing de 260 ms) cableado en `player.draw`
  junto al eje analógico del joystick (`dbc56a1`); agarre sobre la mano
  visible del sprite verificado contra capturas, y `CloseButton`
  unificado también en mesa y cofre (`cc875a5`).
- Multitáctil con dueño por `pointerId`: joystick analógico (`axisX`,
  zona muerta 0.22, teclas digitales mantenidas), apuntado absoluto en el
  resto del canvas, `setVirtualButton` para COLOCAR sin tocar la mira y
  cluster oculto bajo menús (`28d357b`). Correcciones de crítico (C):
  pulsación iniciada dentro de un menú suprimida hasta soltar, overrides
  de mano de mods acotados y re-base por `kind`, mira táctil inmune al
  ratón de escritorio (`6e3c009`).
- Arte procedural nuevo (`0df4b87`): texturas de cofre, bloque-comandos,
  pico, pico-piedra, pala, hacha, carbón y espada, y crosshair reproducible
  de 25×25 vía `tools/generate_graphics.py`. `close-button.png` eliminado
  por huérfano (sin generador): la X se dibuja en código.

### Documentación de la consolidación

- `ARCHITECTURE.md` (base `75c24c7`/`a1e3eb5`, `7f57555`) y esta carpeta de
  documentos de raíz: `MODDING.md`, `MOD_API.md`, `COMMANDS.md`,
  `ANDROID_CONTROLS.md`, `ASSET_PROVENANCE.md`, `PERFORMANCE.md`,
  `TESTING.md` y este `CHANGELOG.md`, contra el código integrado y con las
  discrepancias declaradas (`ctx.cancelled` no implementado, gamemodes de
  mod registrados pero no aplicables por comando, licencia de la fuente no
  verificable desde el repo, fila «después» de rendimiento pendiente de
  medición final).

### Verificación de la consolidación

- physics 5/5 (regresión integrada), A 31/31 y A2 18/18 en su worktree,
  B 48/48 en su worktree (47/48 integrado, artefacto de doble instalación
  de mesa explicado en `TESTING.md`), C 30/30 en su worktree, sonda de
  fuga §15 y sonda de mesa real sobre el árbol integrado. Detalle y
  expectativas obsoletas en `TESTING.md`.
