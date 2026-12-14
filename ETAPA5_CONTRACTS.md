# Contratos Etapa V — Civilización (orquestador)

Base: `862416c` (+ andamiaje de registros en `mods/api.js`, commit de contratos).
Checkpoint Etapa IV: `checkpoint-stage4-862416c`. Rama: `integrate-on-remote`.

## Propiedad de archivos (estricta)

| Frente | Archivos |
|---|---|
| A — Habitantes/IA/persistencia | `game/entities.js`, `shell/entities.js`, `game/nav.js` (nuevo), `game/npcs.js` (nuevo), `shell/npcs.js` (nuevo), `tests/browser/consolidation/etapa5-npcs-probe.mjs` |
| B — Profesiones/economía/asentamientos | `game/professions.js` (nuevo), `shell/economy.js` (nuevo), `shell/settlements.js` (nuevo), `ui/TradeView.js` (nuevo), §16: `game/containers.js` (drenaje), `shell/auto.js` (tick de drenaje), fantasmas en `shell/chest.js`/`workbench.js`/`furnace.js`, `tests/…/etapa5-economy-probe.mjs` |
| C — Mundo/exploración/arte/UI social | `game/structures.js` (nuevo), `shell/structures.js` (nuevo), `shell/exploration.js` (nuevo), `ui/DialogView.js`, `ui/MapView.js` (nuevos), §16: `shell/mechanisms.js` (plataforma vaivén) + sprite pistón en `game/camera.js` (rama mínima), `tools/generate_npcs.py` (nuevo), `graphics/game_assets.js` (entradas cama/ficha/frames), imágenes `assets/images/{patatero-*,cama,ficha,pez-patatero?}`, `mods/civilizacion-demo/` (nuevo), `tests/…/etapa5-world-probe.mjs` |
| Orquestador (integración) | `shell/game-shell.js`, `tests/run-all.mjs`, demos en `shell/demo-worlds.js`, docs, evidencias, benchmarks |

Nadie edita `game-shell.js`, `run-all.mjs` ni archivos ajenos. Lo que falte se
expone como función/facade exportada y el orquestador lo cablea.

## 1. Entidades: categorías y API del host (A)

Categorías: **activa** (`byUid`, límite 400 solo activas), **suspendida**
(registro serializable, sin cuerpo en `world.entities`), **huérfana** (tipo
ausente: mod desactivado/no cargado; recuperable), **efímera**
(`persistent:false`, nunca serializa), **natural no persistente** (las de
hoy: el spawner las retira; sin cambio).

API nueva en `EntityHost` (`game/entities.js`), aditiva:

- `recordOf(inst)` → registro plano (uid,typeId,x,y,vx,vy,w,h,health,data) reusable por serialize/restore.
- `suspend(uid)` → mueve activa a suspendidas SIN `onDeath`; devuelve registro o null. Si `persistent===false`, equivale a despawn sin onDeath? No: devuelve null y no toca (las efímeras no se suspenden).
- `activate(uid)` → spawnea desde suspendida conservando uid; si el tipo falta o hay 400 activas, queda suspendida y devuelve null.
- `suspendOrphan(uid)`/`orphanize(uid)` → mueve activa a huérfanas sin onDeath (mod desactivado). Nombre final: `orphanize`.
- `rehydrateOrphans()` → las huérfanas cuyo tipo ya existe vuelven activas (uid conservado, respeta el tope); devuelve nº restauradas. Las suspendidas con tipo ausente pasan a huérfanas al llamarlo.
- `inactiveLists()` → `{suspended:[records], orphans:[records]}`; `restoreInactive({suspended, orphans})` → suspendidas a la cola de suspendidas (NO spawnea), huérfanas con tipo presente spawnean activas, el resto quedan huérfanas.
- `spawn()` con uid que exista en suspendidas/huérfanas: retira de la inactiva (sin duplicados).
- `update()`: instancia cuyo tipo desapareció → `orphanize` (nunca borrado silencioso).
- `frameTexture`: si `def.framesFor?.(inst)` devuelve frames, úsalos (profesión/variante por instancia); si no, `def.frames` como hoy.

Persistencia (`shell/entities.js`): sigue v1 (compatible hacia atrás y hacia
adelante en claves viejas) con clave extra opcional:
`{entities, meta, inactive:{suspended, orphans}}`. `mod-disabled` →
`orphanize` + guardar (nunca `despawn`). Cualquier otro evento de registro →
`rehydrateOrphans()` (throttle simple). Las claves viejas siguen cargando.

## 2. Habitante (`data.npc`)

Instancia de entidad (`patatero` vanilla registrada por A como core, o tipo
de mod con `registerInhabitantType`) con:

```js
data.npc = {
  species, profession, name, variant,
  home: {x,y} | null, workplace: {kind,x,y} | null, settlementId: string | null,
  needs: {hunger: 0..1, sleep: 0..1, safety: 0..1},
  inventory: [{id, amount, durability?}],       // economía B (adapter)
  tradeStock: {tradeKey: n},                    // economía B
  quest: null | {id, state:'offered'|'active'|'done', giverUid},
  relations: {player: 0..1}, knownUids: [uids],
  routineSeed: int,
}
```

`facade.npcs.spawnInhabitant({species, profession, name?, variant?, x, y,
home?, workplace?, settlementId?, inventory?})` genera nombre local
(conjuntos propios en `game/npcs.js`, determinista por semilla+uid cuando se
pida) y devuelve la instancia. Sin teletransporte: aparece en (x,y) dados.

## 3. Navegación (`game/nav.js`, A)

Puro sobre `map` (lee con `getXY` si existe, si no `get({x,y})`; sólido vía
`isSolidAt`). Celda = tesela de pies `(x,y)`: libres `(x,y)` y `(x,y+1)`,
apoyo sólido en `(x,y-1)` o escalera en `(x,y)`. Aristas: paso lateral mismo
nivel, subida de 1 (salto), caída de hasta `maxDrop` (def. 3) a celda
apoyable, vertical por escalera. `findPath(from, to, {maxNodes=4096,
maxDrop=3})` A* acotado → lista de celdas o null. `standable(x,y)`,
`groundBelow(x,y)`. El host cachea por `(desde>hacia@terrainVersion)` LRU 256;
`terrainVersion` se incrementa encadenando `map.onSet` UNA vez en
`shell/npcs.js` (patrón mechanisms: guardar previo, restaurar en dispose).

Seguimiento (en `shell/npcs.js`): waypoint actual → `vx` hacia su centro;
si el siguiente waypoint está 1 arriba y `on_ground`, impulso `vy=8` (salto
real del runtime de entidades). Atascado (progreso ≈0 durante 2.5 s con
objetivo): replanifica (máx 2), luego actividad `failed` → reacción coherente
(esperar / volver a casa), nunca caminar contra la pared para siempre.

## 4. Actividades y rutinas (A+B)

`registerActivity` (api, ya andamiaje). ctx que construye `shell/npcs.js`:

```js
{entity, data, npc, state, map, dt, ia, def,
 nav: {goto(x,y)->'moving'|'arrived'|'blocked'|'failed', stop(), target()},
 inv: {count(id), add(id,n)->n, take(id,n)->bool, stacks()},       // B
 containers: {adapterAt(x,y), transferTo(adapter,id,n), withdrawFrom(adapter,id,n)}, // B sobre game/containers.js
 economy, settlements,                                             // B facades
 time: {isNight(), phase()}, playerPos(), distToPlayer(),
 home(), workplace(), say(k,vars), setActivity(name)}
```

La decisión (IA 4 Hz escalonada del host) corre en el comportamiento
`habitante`: peligro (hostil a <6 o daño reciente) → huir a casa;
noche/avanzado sueño → ir a casa y `sleep`; hambre >0.75 con comida en
inventario → comer (consume 1, hambre→0) sin interrumpir si lleva comida;
si no, actividad de profesión (`def.activityFn` o actividades por id
registradas en la profesión); sin profesión → vagar/socializar cerca de casa.
Sin producción offline: fuera del radio activo (≈64 teselas del jugador,
política documentada) el habitante se **suspende** (chequeo 1×/s escalonado);
al acercarse el jugador a <48 teselas del punto suspendido en su región, se
reactiva con el mismo uid. Necesidades solo decaen en activas; sin comida no
muere (hambre queda alta, busca comerciante/granja vía actividad si puede).

Actividades core (A): `esperar`, `vagar`, `irAE`, `dormir`, `comer`,
`socializar`. Profesiones (B, en `game/professions.js` vía
`registerProfession` core): `vecino`, `agricultor`, `minero`, `herrero`,
`comerciante`, `transportista` con `activityFn(ctx)` escalonada por fases
(usando `ctx.nav/inv/containers`, reservas de economía). **Sin inventar**:
todo ítem añadido sale de un bloque roto/cosechado real, una receta real, un
contenedor real o una tabla de trueque definida.

## 5. Economía (B)

- `shell/economy.js`: `installEconomy(deps)` → `__game.shell.economy`:
  `{offersFor(inst)->[offer], executeTrade(uid, offerKey, payer)->result,
   invAdapter(inst), reserve(key,uid)->bool, release(key,uid), reservedBy(key),
   questFor(inst), acceptQuest(inst), turnInQuest(inst)->result,
   initStock(inst), restock(inst)}`.
  `offer = {key, tradeId, give:[], take:[], stockLeft, infinite, available, reason}`.
  Comercio atómico: simular cantidades en ambos inventarios ANTES de mover;
  mover con `transferOnce`-equivalente sobre adaptadores
  (`game/containers.js`); si el segundo movimiento falla, rollback fiel al
  origen (patrón `restoreToSource`); stock solo baja tras éxito. Sin éxito →
  nada consumido.
- Inventario de habitante: adaptador sobre `data.npc.inventory` (pilas 64)
  implementado en B reutilizando `BufferAdapter` + sincronización a `data`.
- Tareas reservables en memoria (`task:<kind>:<x>,<y>:<id>`); se liberan al
  perderse la actividad, suspender, morir o `release`. Reservar ≠ consumir.
- `shell/settlements.js`: `installSettlements(deps)` →
  `__game.shell.settlements`: `{create({name,x,y}), get(id), list(),
  addHome(id,{x,y,bed,capacity}), addWorkplace(id,{kind,x,y,radius}),
  assignHome(uid,homeId), assignWorkplace(uid,wpId), npcsOf(id),
  settlementAt(x,y), homesOf(id), workplacesOf(id), setHomeOf(uid)}`,
  persistido `mcp.world.settlements.<id>` v1 `{settlements:[…]}` (debug/demo
  efímeros). Hogar = ancla de pie + cama opcional; capacidad = nº camas o 1.
  Comandos consola vía `registerCommand` (patrón del repo): `/hogar` registra
  la cama apuntada como vivienda del asentamiento más cercano (o crea
  «Hogar independiente») y `/trabajo <tipo>` registra el bloque apuntado.
  Protección: las actividades solo modifican bloques en zonas autorizadas
  (granja/taller/mina registrados del asentamiento o del propio habitante);
  nunca rompen construcciones del jugador fuera de ahí.

### Profesiones y trueques vanilla (B; tasas sin bucle rentable)

Moneda: `ficha` (ítem de C; solo existe vía trueque/almacenes generados,
sin receta de fabricación). Precios (jugador→habitante = `give`, habitante
entrega = `take`):

- agricultor vende: `trigo-4×8 → ficha×1`; compra `trigo×3 → papa×1`.
- comerciante: compra `papa×6 → ficha×1`, `trigo-4×8 → ficha×1`,
  `empanadilla×1 → ficha×2`; vende `ficha×4 → empanadilla×1`,
  `ficha×2 → trigo-4×4`, `ficha×1 → papa×3`.
- minero: compra `carbon-mineral×3 → ficha×1`, `cobre-crudo×2 → ficha×1`;
  vende `ficha×3 → antorcha×2`.
- herrero: vende `ficha×5 → <herramienta de receta real pico-*>×1` (la que
  exista en `crafting.js`); compra `cobre-mineral×2 → ficha×1`.
- transportista/vecino: sin trueque (encargos/diálogo).

Ningún ciclo ida+vuelta es rentable (verificado por test de grafo en B).
Stocks finitos por habitante (`tradeStock`), reposición solo retirando del
cofre asignado (actividad) o del almacén del asentamiento.

Actividades productivas mínimas funcionales:
- agricultor: cosecha `trigo-4` maduro en radio de su granja asignada
  (rompe el bloque → `trigo-4` al inventario; replanta `trigo` si tiene
  semillas en inventario/contenedor), deposita en cofre asignado.
- minero/recolector: mina tiles de mena/piedra SOLO en zona registrada
  (mina del asentamiento/demo), con progreso por tile; botín = mapa de drops
  existente de minería (si no hay, tabla explícita mínima documentada).
- herrero: usa horno asignado (adapter de `game/containers.js` + estado de
  `shell/furnace`): mete mineral+combustible, espera, retira lingote; fabrica
  con recetas reales de `crafting.js`; deposita en cofre.
- comerciante: permanece en su puesto, repone stock desde su cofre.
- transportista: `transferOnce` entre dos contenedores asignados del
  asentamiento (con reserva de la tarea), sin duplicar.

## 6. Asentamientos y estructuras (B+C)

`registerStructure` ya andamiaje. `shell/structures.js` (C):
`installStructures(deps)` → `__game.shell.structures`:
`{buildAt(structId, x, y, seedStr)->placement|null, placementAt(x,y),
list(), dispose}`. Regiones de 48×48 teselas; hash determinista
`alea(seed|structId|rx,ry)` decide candidato por frecuencia/bioma (B exige:
bioma leído del `Map` vía la clase existente de biomas — inspeccionar
`game/map.js`). Al materializar: se registra la colocación ANTES de
construir; se omite para siempre si hay ediciones de jugador
(`origin==='player'` en `map.cords`/edits) dentro del bbox expandido.
Construir = `ctx.set(x,y,id)` con origen `'mod'` (persiste como delta),
`ctx.chest(x,y,lootTableId)` (tira UNA vez, seed por colocación, llena el
cofre vía su facade/adapter; no regenera al recargar),
`ctx.spawnNpc(opts)` (npcs facade; el asentamiento lo crea la estructura con
`ctx.settlement({name})`→ settlements facade y luego `ctx.home/workplace`).
Persiste `mcp.world.structures.<id>` `{placements:[{id,structId,rx,ry,x,y}]}`.
**No se toca la generación de terreno** (`genVersion` intacto = mundos viejos
seguros); las aldeas solo añaden bloques donde la plantilla escribe sobre
aire/vegetación, adaptadas al suelo local (buscar superficie por columna).

Estructuras vanilla (C, 2-3 estilos + POIs): `aldea-llanura` (2-3 casas con
cama, granja, almacén con cofre, puesto), `aldea-bosque` (casas de tronco/
hojas, camino), `ruina` (muros rotos + cofre botín), `cabana` (refugio +
cofre), `mina-vieja` (entrada + menas registradas + cofre), `santuario-
patatero` (monumento + cofre decorativo útil). Terreno: casas = suelo firme
de tabla/tronco/hojas existentes + `cama`; caminos de `tierra`/`gravilla` si
existe (si no, `tierra`). Nada flotante: cada X de plantilla se apoya.

## 7. Exploración, diálogo, encargos (C+B)

- `shell/exploration.js` (C): `__game.shell.exploration` =
  `{add({kind,name,x,y,auto}), list(), remove(id), nearestDiscovery(x,y)}`,
  persistido `mcp.world.markers.<id>`. Descubrimiento: colocación nueva a
  <20 teselas del jugador o asentamiento visitado → marcador auto.
  Comando `/mapa` (registerCommand) abre `ui/MapView.js`.
- `ui/MapView.js` (C): RelativeLayout con canvas propio muestreando
  `map.getXY` cada 2 teselas en caja ≤129×129 alrededor del jugador (caché
  por terrainVersion), colores por id de bloque (agua/hojas/…). Marcadores
  como rombos; jugador como flecha. Cierre con `CloseButton` (`blocksWorld`).
- `ui/DialogView.js` (C): nombre/profesión/actividad real, línea de diálogo
  (registro `registerDialogue` por profesión/especie o fallback contextual
  del estado real), botones: Hablar tema (si hay), Encargo (aceptar/entregar,
  vía `economy`), Comerciar (si tiene ofertas → TradeView de B), Cerrar.
  Apertura: clic derecho con NPC a <3.5 teselas y cursor sobre su tesela
  (hook en `shell/npcs.js`: `entities.interact(uid,{via:'dialogue'})` →
  abre DialogView; respeta `isUiBlocking`, consume el clic, no coloca).
- `ui/TradeView.js` (B): ranuras con iconos reales (ImageView + cantidad),
  jugador (inventario real con `InventoryGrid`enlazado) y comerciante
  (su inventario), botón de intercambio por oferta, existencias y motivos de
  no disponibilidad. Táctil: mismo hit-test `ui/` (sin handlers nuevos).
- Encargos (`economy`): un activo por habitante; entregar = trueque atómico
  `deliver`→`reward`, estado `active→done`, sin doble cobro; al completar,
  cooldown antes de ofrecer otro (timestamp en `data.npc.quest`).

## 8. Arte (C)

`tools/generate_npcs.py` (sin dependencias, semillas por pieza) genera:
frames `patatero-<profesion>-0/1/2.png` (idle/andando ×2) para `vecino`,
`agricultor`, `minero`, `herrero`, `comerciante`, `transportista` con
silueta propia (cuerpo redondeado, rasgos y accesorio por oficio: azada,
pico, martillo, gorra de puesto, morral), + `cama.png`, `ficha.png`.
Entradas en `graphics/game_assets.js`: `BLOCKS.cama`, `ITEMS.ficha` y
`ENTITY_GRAPHICS['patatero-<...>' ]`. `def.framesFor(inst)` en A lee
`data.npc.profession/variant`. Variantes: paleta de ropa/piel por semilla de
variante (3, baked en frames por profesión×variante si el tamaño lo permite;
si no, variante = accesorio/color de sombrero dibujado en los mismos frames
— documentar lo hecho, sin recoloreados indistinguibles: cambian gorro,
delantal/herramienta y tono).

## 9. §16 asignado

- **B**: drenaje `transferTransit` — `game/containers.js`: registrar en el
  buffer de tránsito el destino/origen intentado (`transferTransitMeta`) y
  exportar `drainTransferTransit()` que reintenta insertar en destino (o
  devolver al origen) lo que quepa; `shell/auto.js` lo intenta en su tick y
  expone `auto.transit()` (conteo) + `auto.drainTransit()`. Test con adaptador
  que falla tras inserción parcial.
- **B**: fantasmas visuales — al cambiar registros, re-resolver `entry.type`
  a gráfico real en cofre/horno/mesa (patrón `unlinkGhostRefresh` de
  game-shell) sin mover pilas a mano.
- **C**: pistón — rotar el sprite según facing (E/O/N/S) y brazo/cabeza al
  extenderse en el dibujo (camera consulta
  `__game.shell.mechanisms.at(x,y)`; no tocar el contrato físico). Arte =
  reutilizar textura del bloque rotada en canvas + glides existentes.
- **C**: plataforma vaivén autónoma configurable — config persistida
  `{mode:'power'|'auto', minOff, maxOff, speed (s/tile), pauseS}` en
  `shell/mechanisms.js`; default = comportamiento
  actual (power, 0..3, 0.45 s/tile). Panel en `ComponentView` descriptor de
  plataforma. Colisiones/pasajeros como hoy.
- **C (si sobra tiempo)**: subconjunto reproducible de la fuente
  (charset real del juego; solo con verificación de glifos, si no se deja
  la fuente actual documentándolo).

## 10. Demos (las cablea el orquestador)

Worlds efímeros nuevos en `demo-worlds.js` usando builders exportados:
`demo-aldea` (C `buildAt('aldea-llanura'` + B asigna), `demo-agricultor`,
`demo-comercio`, `demo-herreria`, `demo-navegacion` (A: escalera, puerta,
escalones, ruta bloqueada), `demo-expedicion` (C: ruina/cueva/mine),
`demo-profesion` (mod `civilizacion-demo` de C). Cada builder: función
`installDemoX(ctx)` exportada desde el módulo dueño; el orquestador la
registra. Las 8 demos de Etapa IV intactas.

## 11. Pruebas (cada frente su probe; orquestador añade a run-all)

- A: uid estable al suspender/reactivar, huérfanas mod-off→guardar→recargar
  →reactivar sin duplicar/pérdida, navegación (escalón/puerta/escalera/
  caída/ruta bloqueada), rutina día/noche, suspensión regional.
- B: comercio atómico (sin materiales no consume; sin stock no entrega;
  inventario lleno), conservación (suma de ítems antes/después),
  anti-bucle de precios, reservas (doble reclamo vetado, liberación),
  tareas reales (granja/herrería/transporte), drenaje de tránsito, fantasmas.
- C: determinismo de colocación (misma semilla/región → misma aldea),
  seguridad con ediciones de jugador (no aparece dentro), botín estable al
  recargar región, marcadores/mapa, táctil (diálogo/comercio/mapa abrir y
  cerrar por CDP touch), plataforma auto, sprite pistón por facing.
- Orquestador: `tests/perf-etapa5.mjs` (10/50/100 habitantes, medir
  activación/suspensión y memoria de stores), critico B, inspección visual.

## Done por frente

Commit en su worktree con: batería completa verde en su worktree
(`tcr node tests/run-all.mjs` — ojo: su probe aún no está en run-all; correrlo
a mano) + su probe PASS, y resumen de API/facades entregadas para integrar.
Sin push (el orquestador integra y publica).
