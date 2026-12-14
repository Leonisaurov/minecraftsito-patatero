# MOD_API — Referencia de `assets/js/mods/api.js`

Referencia método a método del registro central de mods. Todas las firmas y
comportamientos salen del código actual (`assets/js/mods/api.js`); las citas
`archivo:línea` son verificables en el árbol integrado. La guía práctica de
creación de mods está en `MODDING.md`.

El módulo exporta funciones sueltas y un objeto `api` con 27 métodos
(`api.js:1405-1437`; la Etapa III añade `registerBehavior`,
`registerParticleKind`, `registerLightBlock`, `registerCrop` y
`registerFood`). Los mods importan las funciones con ruta relativa
al documento (`../../assets/js/mods/api.js` desde `mods/<id>/`; ejemplo
real: `mods/test-mod/index.js:3-5`). El
loader importa además `warn`, `fail`, `onChange` y `setCurrentMod`
(`assets/js/mods/loader.js:3-8`), que **no** forman parte del objeto `api`.

## Reglas comunes

- **IDs**: todo id debe cumplir `/^[a-z0-9-]+$/` (`api.js:5`, `validId`
  `api.js:195-201`). Un id inválido produce un aviso en `warnings` y la
  operación devuelve `null`/`false` según el método; nunca lanza al loader.
- **Errores y avisos**: `warn()` (`api.js:113-121`) guarda `{mod, message}`
  en `state.warnings` (tope `MAX_ERRORS = 50`, `api.js:18`) y hace
  `console.warn`. `fail()` (`api.js:132-159`) guarda `{mod, scope, message,
  count}` en `state.errors` con el mismo tope; con `dedupe: true` agrupa
  fallos repetidos de un hook con contador.
- **Comandos reservados** (un mod no puede registrarlos): `help`, `confirm`,
  `mod`, `reset`, `save`, `give`, `set`, `tp`, `seed`, `world`, `inventory`,
  `clear`, `cancel`, `gamemode`, `setblock`, `fill`, `say`, `kill`,
  `gamerule`, `time`, `execute`, `summon`, `effect` (`api.js:8-13`; la misma
  lista vive en `assets/js/shell/commands.js:15-20`).
- **Vistas reservadas**: `frame`, `linear`, `text`, `button`, `image`,
  `input`, `scroll`, `slot` (`api.js:14-16`).
- **Dueño actual**: el loader fija el mod en curso con `setCurrentMod(id)`
  antes de importar su `index.js` y vuelve a `'core'` después
  (`loader.js:128-137`, `294-301`). Todo lo registrado durante esa ventana
  queda atribuido a ese mod y es lo que `clearMod` revierte al desactivar.
- **Notificación de cambios**: la mayoría de registros llaman a `emit()`
  (`api.js:185-193`), que invoca a los listeners de `onChange` como
  `listener(state, payload)`. Un listener que lanza se captura con `fail()`
  y no rompe al resto.

## Bloques y texturas

### `registerBlock(id, def = {})` — `api.js:218-231`

- Valida el id y que el bloque no exista ya en `blockBases`; si existe,
  avisa («usa overrideBlock») y devuelve `null`.
- La definición efectiva parte de `{id, texture: id, ...def}`: `def.texture`
  sustituye la textura por defecto (`id`).
- Devuelve la definición efectiva (`state.blocks[id]`) o `null`.
- Ejemplo real: `registerBlock('bloque-patata', { texture: 'pasto' })`
  (`mods/test-mod/index.js:11`).

### `overrideBlock(id, patch, options = {})` — `api.js:233-252`

- Exige que el bloque exista en `blockBases` y que `patch` sea un objeto;
  en caso contrario devuelve `false`.
- `options.priority` (defecto 100, solo si es finito) ordena los parches:
  `recomputeBlock` (`api.js:203-216`) aplica base + parches en orden
  `(priority, order)`. Al desactivar un mod solo salen sus parches y se
  recomputa el bloque (`api.js:622-630`).
- Devuelve `true` si aplicó el parche.

### `registerTexture(blockId, path)` — `api.js:254-260`

- Atajo de `overrideBlock(blockId, {texture: path})`: devuelve su booleano.
- `path` también debe cumplir el patrón de id (`[a-z0-9-]`): no admite
  barras ni extensión; la ruta física la resuelve el puente de assets.

## Items (incluye metadatos `tool` y `hand`)

### `registerItem(id, def = {})` — `api.js:292-317`

- Devuelve `null` si el id es inválido, ya existe en `state.items`, o `def`
  no es un objeto (no array).
- La definición parte de `{id, texture: id, ...def}` y se guarda en
  `state.items[id]` con dueño `state.itemOwners[id]`.
- **`def.tool`** se sanea en `sanitizeTool` (`api.js:262-280`): debe ser un
  objeto con `speed` finito `> 0`; `types` se filtra a ids válidos y puede
  quedar `[]` (con aviso) si no hay ninguno válido. Si `tool` es inválido se
  ignora por completo. Lo consume `toolSpeedFor` en
  `assets/js/game/blocks.js:80-91`: si `types` incluye el bloque (o `'*'`),
  el metadato del mod manda sobre la tabla core de herramientas.
- **`def.hand`** se sanea solo como objeto no-array
  (`sanitizeHand`, `api.js:282-290`); los rangos numéricos se acotan al
  dibujar en `assets/js/game/held.js:86-115` (ver `MODDING.md`).
- Devuelve el item guardado o `null`.

## Biomas y generadores

### `registerBiome(id, def = {})` — `api.js:463-483`

- Devuelve `null` si el id es inválido o el bioma ya existe.
- Defectos: `temperature 0.5`, `humidity 0.5`, `surface 'grass'`,
  `subSurface 'tierra'`, `cave 'cobblestone'`, `deep 'command'`,
  `trees 0.1`; cualquier campo de `def` los sobrescribe.
- Devuelve el bioma guardado o `null`.

### `registerGenerator(name, fn)` — `api.js:485-496`

- Exige nombre válido y `fn` función; si no, `false`.
- Si el nombre ya existe avisa y **sustituye** la función igualmente.
- Registrar no activa el generador: ver `useGenerator`. Devuelve `true`.

### `useGenerator(name)` — `api.js:498-509`

- `name` no-string o `'default'` selecciona el generador por defecto y
  devuelve `true`. Un nombre no registrado avisa y devuelve `false` sin
  cambiar la selección.
- Emite `{type: 'generation', ...}` para que el shell re-enlace el `Map`
  (`assets/js/shell/game-shell.js` vía `onChange`; el comentario de
  `api.js:512-515` lo documenta).
- Ejemplo: el mod de prueba registra `test-mod-plano` pero **no** llama a
  `useGenerator` (`mods/test-mod/index.js:22-28`): el generador queda
  disponible, no activo por sí solo.

### `getActiveGenerator()` — `api.js:516-523`

- Devuelve `{name, version, fn}` del generador efectivo; `fn` es `null`
  para `'default'` o si el registrado desapareció. `version` es
  `state.generation.genVersion` (defecto 1).

## Recetas y fundición

### `addRecipe(scheme, result)` — `api.js:525-538`

- Guarda `[scheme, result]` en `state.recipes` con el mod como propiedad
  **no enumerable** (`entry.mod`), para que los consumidores sigan viendo un
  array de dos elementos. Devuelve `false` si `result` no es un objeto.
- El crafting real sí consume estas recetas:
  `process_recipe` itera `[...RECIPES, ...modRecipes]`
  (`assets/js/game/crafting.js:111-112`). El `scheme` de mod debe seguir el
  mismo formato que las recetas core (objeto suelto para 1 celda, o matriz
  de filas con `null` = celda obligatoriamente vacía,
  `crafting.js:116-183`).

### `registerSmelt(def)` — `api.js:346-381`

Fundición del horno: `{input, inputCount = 1, output, count = 1, time}`.

- Devuelve `null` (nunca lanza) si: `def` no es objeto; `input`/`output`
  no son ids válidos o **no existen** como bloque/item core o ya registrado
  (`knownMaterialId`, `api.js:34-36`; el conjunto core conocido incluye
  `agua` y `stick` además de `DEFAULT_BLOCKS`, `api.js:32`);
  `inputCount`/`count` no son enteros estrictos en `1..64`
  (`strictInt`, `api.js:321-329`: `typeof number` exigido, sin coerción);
  o `time` no es un número finito en `(0, 3600]` (`strictPositive`,
  `api.js:331-337`; `time` es obligatorio, no tiene defecto).
- Sobrescribir apila: si ya había entrada para `input->output`, la nueva
  queda encima y la anterior permanece en `smeltStacks`
  (`api.js:368-378`). Al desactivar el mod que sobrescribió, `clearMod`
  restaura la entrada anterior si sigue en la pila (`api.js:722-745`).
- Devuelve la entrada guardada `{input, inputCount, output, count, time,
  mod}` o `null`. La consume `smeltFor` en
  `assets/js/game/furnace.js:77-95` (consulta `getRegistries().smelts` en
  cada uso, sin cachear; el registro de mods manda sobre la tabla core).

### `registerFuel(id, seconds)` — `api.js:384-403`

- `id` debe ser válido y conocido (`knownMaterialId`); `seconds` debe ser
  un número finito en `(0, 100000]` (validación estricta, sin coerción).
- Igual que en `registerSmelt`, sobrescribir apila en `fuelStacks` y
  `clearMod` restaura la anterior (`api.js:754-779`).
- Devuelve la entrada `{id, seconds, mod}` o `null`. Lo consume
  `fuelSeconds` en `assets/js/game/furnace.js:99-119` (el registro manda
  sobre `FUEL_SECONDS` core).

## Modos de juego y HUD

### `registerGamemode(def)` — `api.js:410-436`

- `def` = `{id, instantBreak = false, damage = true, hunger = true}`.
  Devuelve `null` si `def` no es objeto, el id es inválido o ya existe.
- Normalización: `instantBreak` solo es `true` si es exactamente `true`;
  `damage`/`hunger` solo son `false` si son exactamente `false`. Un flag
  no booleano avisa y se usa el defecto.
- Devuelve la entrada `{id, instantBreak, damage, hunger, mod}` o `null`.
- **Aplicación**: `Survival.modeDef()` lee el registro en cada consulta
  (`assets/js/game/survival.js:131-145`) y `setMode` acepta ids registrados
  (`survival.js:148-166`). `/gamemode <id>` usa `applyGamemode()` si la
  fachada lo expone y, si no, `setMode(id)`: el modo registrado SÍ se aplica
  por comando y sus flags gobiernan minería instantánea, daño y hambre.
- `Survival.registerFood(id, hunger)` (`survival.js:198-201`) no es de
  `api.js`: es un método de la fachada de supervivencia
  (`__game.shell.survival`) que añade comestibles al mapa de comidas.

### `registerHud(def)` — `api.js:443-461`

- `def` = `{id, create}` con `create` función obligatoria. Devuelve `null`
  si es inválido o el id ya existe.
- El registro **no monta nada**: `create()` debe devolver una vista de
  `ui/` con `draw()` o el shell la descarta con aviso
  (`assets/js/shell/game-shell.js:254-277`: monta en `camera.ui`, completa
  `resize`/`click` con no-ops si faltan, marca `view.modOwner`, y la retira
  con `dispose()` al desactivar el mod, `game-shell.js:285-299`).
- Devuelve `{id, create, mod}` o `null`.

## Entidades y efectos (segunda consolidación)

### `registerEntity(def)` — `api.js:617-692`

- `def` = `{id, texture, width=1, height=1, health=10, gravity=22, speed=2,
  collide=true, persistent=true, onSpawn, onUpdate, onDamage, onDeath,
  interact?, frames?, behavior?, behaviorParams?, drops?, natural?,
  hostile?}`. Devuelve la entrada guardada o `null` tras avisar (nunca lanza).
- Validación: objeto no-array; id válido y no duplicado; `texture` (o el
  primer frame de `frames.idle` si falta; en última instancia el id) debe ser
  un nombre de fichero plano `[A-Za-z0-9-]+`; `width`/`height` en
  `[0.05, 8]`, `health` en `[0.01, 100000]`, `gravity` en `[0, 200]`,
  `speed` en `[0, 50]` (`boundedNumber`); los handlers presentes
  (`onSpawn/onUpdate/onDamage/onDeath/interact`) deben ser funciones.
  `collide`/`persistent` solo son `false` si son exactamente `false`.
- **`frames`**: `{idle:[tex…], walk:[tex…], hurt?:tex}` saneado por
  `sanitizeFrames`. Sin frames se dibuja `texture`; con frames, hurt
  (0.35 s) manda, `walk` alterna por distancia recorrida si se mueve e
  `idle` en reposo (`entities.js:153-165`).
- **`behavior`**: id de `registerBehavior` (`[a-z0-9-]+`) o una función
  `fn(ctx, dt)`; `behaviorParams` (alias `params`/`behaviorOptions`) objeto
  por especie. Se ejecuta escalonado a 4 Hz con `ctx.ia`
  (`entities.js:327-354,648-669`); sin behavior la entidad no hereda
  inercia zombie: el host le pone `vx = 0` al perderlo.
- **`drops`**: `[{item|id, amount=1, chance=1}]` saneado
  (`api.js:519-547`: ids válidos, amount entero `1..64`, chance `[0,1]`).
  La tirada se cachea una vez por instancia y la muerte **solo ocurre si
  todos los drops caben enteros** en la bolsa (simulación secuencial):
  si no caben, la entidad queda a 1 HP, se emite `entity:drop-blocked` una
  vez y el golpe letal posterior, con sitio, mata y entrega lo tirado
  (`entities.js:461-547,580-595`).
- **`natural`**: `{biomes?, weight=1, maxNearby, hours?}` — apto para el
  spawner natural de `shell/spawn.js` (bioma por `map.biomeAt`, hora
  `day|night|[from,to]` en 0..24000 sobre `shell.time`, peso de elección;
  saneado en `api.js:549-588`).
- **`hostile`**: `{damage=1, range=8, cooldownMs=1000}` — daño por
  contacto al jugador con cooldown propio (`entities.js:734-758`; saneado
  en `api.js:590-603`).
- **Rollback**: `clearMod` retira el tipo (`api.js:1341-1347` y ss.) y la
  fachada despawnea sus instancias vivas al recibir `mod-disabled`
  (`shell/entities.js:88-105`).

#### `EntityHost` (`assets/js/game/entities.js`)

- Instancia: objeto plano con `uid`, `typeId`, `health`, `data` (JSON
  clonado, persistible), `position`/`velocity`/`size` (`Cord`) y accesores
  `x/y/vx/vy/w/h` (`entities.js:72-130`). **No** implementa `update()`: su
  física es propia del host (`entities.js:268-354`).
- Física: gravedad del tipo × `effects.gravityOf(uid)`; colisión por ejes
  con `isSolidAt` si `collide !== false`; sub-steps por **distancia**
  recorrida (paso ≤ 0.25 teselas) con suelo temporal de 1/120 y tope de
  240 pasos; `w/h` siempre acotados a `[0.05, 8]` en spawn, setters y
  restore; velocidad X con cap absoluto `min(150, max(4, speed*3))` y Y en
  `[-30, 30]`; máximo **400 instancias** por defecto (`entities.js:30,207`).
- Dibujo (Etapa III): frame por estado — `hurt` 0.35 s tras recibir daño,
  `walk` alternando por distancia recorrida (sin deslizamiento) e `idle`
  en reposo; flip horizontal con **histéresis** (`FACE_HYSTERESIS = 0.15`:
  no voltea con velocidades mínimas) y tinte rojo con hurt
  (`entities.js:31-33,153-200,728-733`).
- IA escalonada: el `behavior` corre a 4 Hz (`IA_INTERVAL = 0.25`) con
  `ctx.ia` (utilidades de distancia al jugador, aleatoriedad sembrada…) y
  `ctx.state` no persistido; `onUpdate` corre cada frame
  (`entities.js:327-354,648-669`). Sin behavior tras perder el tipo, el
  host fuerza `vx = 0` (sin inercia zombie).
- Handlers: el ctx es `{entity, host, data, map, dt?, damage(n, src),
  despawn(reason?), player?, heldId?}`; `onUpdate` puede fijar
  `entity.vx/vy` y leer `entity.hitWall`/`on_ground`. En `damage()`,
  `onDamage` puede vetar con `ctx.cancelled = true` y el daño se
  multiplica por `effects.damageTakenOf(uid)`. Si el tipo desaparece (mod
  off), la instancia sale sin `onDeath`. Hostiles (`def.hostile`): daño por
  contacto al jugador con cooldown propio por instancia
  (`entities.js:734-758`); la muerte respeta `dropsFit` (ver `drops` en
  `registerEntity`).
- Interact: `host.interact(uid, extra)` llama a `def.interact` (o al
  `interact` del behavior) y devuelve su valor; el clic derecho sobre una
  entidad lo ejecuta **antes** que colocar (`entities.js:553-574`,
  `game.js:294-303,385-386`).
- Persistencia: `serialize()` solo incluye tipos con
  `persistent !== false` (uid, posición, velocidad, tamaño, salud y
  `data` clonado); `restore()` salta con aviso los tipos no registrados.
- Fachada de juego: `__game.shell.entities` (`spawn`, `despawn`, `list`,
  `get`, `damage`, `interact`, `save`, `dispose` + `host`), instalada por
  `shell/entities.js` con persistencia por mundo en
  `mcp.world.entities.<worldId>` (debounce 700 ms + flush; `debug`
  efímero). Ejemplo real: la demo `patata-corredora` con el behavior
  `patata-marco` (`mods/test-mod/index.js:37-72`).

#### Spawner natural y animales vanilla (core, no API de mods)

- `shell/spawn.js` (`installSpawner`): tick cada 2 s con presupuesto de
  **4 intentos**; solo tipos con `natural`, filtrados por bioma
  (`map.biomeAt`), hora (`shell.time`), superficie válida, distancia al
  jugador **9–24** y tope `maxNearby` en radio 24 (elección ponderada por
  `weight`); los hostiles exigen además la regla `hostiles ≠ false`. Retira
  a los naturales a >48 teselas; **jamás** retira `tamed`/`named`/
  `persistent`/`baby` (`spawn.js:14-23,95-110`).
- `game/vanilla-animals.js` registra como owner `core` las 6 especies
  (`gallina`, `cerdo`, `vaca`, `oveja`, `papaseta`, `acechador` hostil
  nocturno) con los 5 behaviors core (`wander/graze/flee/follow/idle`),
  alimentación y cría acotada (cooldown por pareja **y** por especie
  persistido en la meta del host), leche con cubo, huevo periódico de la
  gallina y lana de la oveja (`vanilla-animals.js:12-27,38-39,363-440`).
- Combate del jugador (`game.js:153-303`): con ataque mantenido, golpea a
  la entidad viva a ≤2.5 teselas del lado de la mira **en vez de minar**,
  con LOS muestreada (un muro niega el golpe y no resetea la minería),
  cooldown compartido de 350 ms, daño `toolDamageFor` de `blocks.js` con
  fallback (metadato del registro → tabla corta → 1 a puño) y knockback
  `vx += facing*3` si sobrevive.

### `registerEffect(def)` — `api.js:532-575`

- `def` = `{id, name=id, duration=30, maxLevel=4,
  modifiers:{speed, mining, gravity, damageTaken}}`. Devuelve la entrada o
  `null` tras avisar.
- Validación: objeto no-array; id válido y no duplicado; `duration` en
  `(0, 3600]`; `maxLevel` entero estricto `1..10`; cada modificador presente
  debe ser número finito en `[0.01, 10]` (las claves fuera de
  `EFFECT_MODIFIERS` se ignoran, `api.js:524,559-566`); `name` se recorta a
  64 caracteres o cae al id.
- **Rollback**: `clearMod` retira el tipo (`api.js:1000-1006`); las
  instancias vivas de un efecto retirado dejan de multiplicar (su
  definición ya no existe, `game/effects.js:6-9`).

#### `EffectHost` (`game/effects.js`) y consumo

- Estado por objetivo (`'player'` o uid de entidad como string):
  `apply(id, target, {duration, level})` refresca o aplica y devuelve copia
  o `null` si el efecto no está registrado; `clear`, `list`, `has`, `tick`
  y `clearAll` (`effects.js:42-139`).
- Multiplicador efectivo de una clave = `∏ mult^level` compuesto en
  espacio logarítmico con clamp final `[0.01, 100]`
  (`effects.js:112-131`); helpers `speedOf`, `miningOf`, `gravityOf`,
  `damageTakenOf` (`effects.js:133-136`). Sin host o sin efectos: `1`.
- Instalación: `installEffects()` publica `__game.shell.effects`, avanza
  los relojes en el hook `frame` (fase `after`) y limpia los efectos del
  jugador al morir vía el hook `survival:death`
  (`effects.js:159-194`).
- **Dónde se consume** (lecturas defensivas, coste cero sin fachada):
  - Velocidad del jugador: `speedOf('player')` multiplica la aceleración
    horizontal (`game.js:184-192`).
  - Gravedad: `gravityOf(target)` también en el host de entidades
    (`world.js:133-156`, `entities.js:292-298`).
  - Minería: `miningOf('player')` divide el tiempo necesario
    (`mining.js:89-101`).
  - Daño recibido: `damageTakenOf('player')` en `Survival.damage`;
    un multiplicador `0` es inmunidad y retorna **antes** de sellar la
    invulnerabilidad (`survival.js:262-276`).
- Ejemplo real: `viento` (`speed: 1.5`, 30 s, hasta nivel 4) en
  `mods/test-mod/index.js:65-72`. Se aplica por comando con
  `/effect viento` (ver `COMMANDS.md`).

### `registerBehavior(id, fn)` — `api.js:819-838`

- Comportamiento reutilizable de entidad: `fn(ctx, dt)` puede escribir
  `ctx.entity.vx/vy` y mutar `ctx.state` (memoria no persistida salvo que
  lo copie a `ctx.data`). También se admite forma objeto
  `{fn|behavior|update|onUpdate}`. Se ejecuta a 4 Hz desde `EntityHost`
  si el tipo lo referencia por id o como función directa.
- Devuelve la entrada o `null` (id inválido, duplicado o sin función).
  Rollback por `clearMod` como el resto de registros.
- Behaviors core registrados por las especies vanilla:
  `wander/graze/flee/follow/idle` (`vanilla-animals.js:455-459`). Ejemplo:
  `patata-marco` en `mods/test-mod/index.js:41-58`.

### `registerParticleKind(id, def = {})` — `api.js:845-884`

- Kind de partícula para `game/particles.js`: campos numéricos conocidos
  `size/gravity/life/speed/count/spread` saneados a `[-1000, 1000]`,
  `color` string ≤ 32, `texture` nombre plano. Un kind desconocido al
  emitir cae al core más parecido (`chip`) salvo esos campos.
- Kinds core: `chip/sparkle/dust/heart/hit/puff` (`particles.js:25-33`);
  pool máximo 300 con swap-remove. Devuelve la entrada o `null`. Rollback
  por `clearMod`.

### `registerLightBlock(id, def = 4)` — `api.js:890-907`

- Bloque emisor para `game/lighting.js`: acepta radio directo o
  `{radius}`, en teselas, en `[0, 32]` (defecto 4). Core: `antorcha`
  radio 4 (`lighting.js:31`); la luz se recomputa solo al invalidarse
  (bloque vía `onSet`, hora o resize) sobre un offscreen del viewport.
- Devuelve la entrada o `null`. Rollback por `clearMod`.

### `registerCrop(def)` — `api.js:775-811` (espejo core en `game/crops.js`)

- `def` = `{id, seedItem, seedAlternatives?, stages, growSeconds, drops}`:
  id válido no duplicado, `seedItem` id válido, `stages` array no vacío de
  nombres de bloque, `growSeconds` (un tiempo por transición; el registro
  core lo normaliza a 30 s por defecto, `crops.js:94-102`), `drops` saneado.
  Devuelve la entrada o `null`.
- El registro core vive en `game/crops.js` (`registerCrop:68-119`) y se
  espeja en `getRegistries().crops`; `shell/farms.js` lee siempre la
  definición viva. Al desactivar el mod dueño, `clearMod` retira el cultivo
  (`api.js:1350-1356`) y el host de granjas **congela** los plantados:
  conserva el registro como dato, no crece, no transmuta y no crashea;
  re-basa `plantedAt` en cada avance del reloj (incluido el crédito
  offline) para que el tiempo off no madure el cultivo (`farms.js:24-32,116-124,150-157`).
- Cultivos core y tiempos por transición (seco; húmedo = ×2 con agua
  adyacente): trigo `[60,70,80]` = 210 s / 105 s, papa `[50,60]` = 110/55,
  zanahoria `[45,55]` = 100/50 (`crops.js:16-20,211-243`). Suelos
  `labrada`/`labrada-humeda`; la planta va sobre el suelo y se materializa
  con presupuesto (tick 1 Hz, 32 materializaciones/s; crédito offline con
  tope de 8 h) en `mcp.world.farms.<worldId>` (`farms.js:7-22,48-50`).

### `registerFood(id, hunger)` — `api.js:759-773`

- Alimento de mod: `hunger` número finito en `(0, 20]`. Devuelve la
  entrada `{id, hunger, mod}` o `null`. Rollback por `clearMod`.
- **Precedencia** al comer (`survival.tryEat`): registro de la API >
  `Survival.registerFood` (fachada) > tabla core `FOODS` de
  `game/blocks.js:223-231` (`empanadillas` 8, `papa` 3, `papa-cocida` 7,
  `zanahoria` 4, `huevo` 2, `huevo-cocido` 5, `leche` 2 —la leche limpia
  efectos si la fachada de efectos existe—). El trigo en grano no se come.

### Durabilidad de herramientas (consumo, no registro nuevo)

- Una entrada de bolsa/cofre/stash lleva `durability` opcional: sin campo
  es una herramienta nueva con los usos plenos del tipo
  (`TOOL_DURABILITY` core o `meta.tool.durability|uses` de un mod,
  `blocks.js:179-193`). Las herramientas y el cubo tienen `stackLimit 1`
  (`blocks.js:209-215`); la fusión es por **(id, durabilidad)** y lo
  serializado se clampea a `[0, 100000]` espejado en bolsa, cofre y stash
  (`inventory.js:39-59`, `chest.js:30-41`). A 0 la herramienta se rompe y
  **no resucita** al restaurar (`inventory.js:609-611`, `chest.js:153-155`).
  El daño de combate sale de `toolDamageFor` con la misma precedencia de
  fallback que describe `game.js:183-202`.

## Hooks

### `addHook(name, fn, options = {})` — `api.js:540-550`

- Exige `name` string y `fn` función; si no, `false`. `options.priority`
  (defecto 100) ordena la lista por `(priority, order)` de registro.
- Los nombres de hook los define quien notifica, no el registro. Hooks que
  el código actual emite de verdad:
  - `frame` — cada frame del juego (`game.js` vía `api.notify`, y los
    shells de horno/mesa/cofre/bloque de comandos se enganchan ahí:
    `assets/js/shell/furnace.js:238`, `workbench.js:56`, `chest.js:162`,
    `command-block.js:343`).
  - `game:boot` — al terminar la carga de mods (`assets/js/mods/boot.js:37`).
  - `commands:register` — tras cargar/activar mods (`loader.js:139,306`).
  - `world:generate` — generación de mundo (`game-shell.js:159`).
  - `survival:mode`, `survival:rule`, `survival:damage`, `survival:death` —
    `survival.js` (vía `__mods.api.notify`, `survival.js:45-47`); efectos
    escucha `survival:death` para limpiar al jugador (`effects.js:170-172`).

### `removeHook(name, fn)` — `api.js:552-563`

- Quita la primera entrada con esa función; devuelve si quitó algo.

### `notify(name, context = {})` — `api.js:565-579`

- Ejecuta los hooks de `name` en orden pasando el **mismo** objeto
  `context`; un retorno distinto de `undefined` se guarda en
  `context.result`. Una excepción en un hook se captura (`fail` con
  `dedupe`) y no detiene a los demás. Devuelve `context`.
- **Cancelables**: `block:break:before` y `block:place:before` se emiten
  desde `Player.do` con `ctx.cancelled = false`; ponerlo a `true` veta la
  acción sin efectos (sin drops, sin consumir el ítem). Sus pares
  `block:break:after`/`block:place:after` son observacionales. Todos los
  demás hooks del juego son observacionales (mutar el ctx no cancela).

## Comandos y vistas

### `registerCommand(name, handler)` — `api.js:753-787`

- Quita las `/` iniciales de `name` y exige el patrón de id. Devuelve
  `false` si es inválido o si el nombre está en `RESERVED_COMMANDS` (ver
  arriba; `summon` y `effect` están reservados porque son comandos core).
- **Forma función** (compatibilidad): `registerCommand(name, fn)` guarda la
  función tal cual en `state.commands`.
- **Forma objeto**: `registerCommand(name, {run|handler, aliases, usage,
  description, args})` se normaliza a `{run, aliases, usage, description,
  args}` (`api.js:774-781`): `aliases` se filtra a strings no vacíos (máx.
  8), `usage` por defecto es `/<name>`, `description` por defecto `''`.
  Sin `run`/`handler` función devuelve `false`.
- **`args` tipados** (`sanitizeCommandArgs`, `api.js:715-745`): array de
  `{name, type, required, values}`; `type` por defecto `'string'` y debe
  estar en `COMMAND_ARG_TYPES = block|item|entity|effect|gamemode|number|
  selector|string` (una entrada inválida se descarta con aviso y el comando
  se registra con el resto); `values` se filtra a strings (máx. 64) y manda
  sobre el `type` al completar. Estos metadatos alimentan `/help` (los
  comandos de mod enseñan usage+description; los del núcleo no se listan
  con detalle, `shell/commands.js:362-364,664-675`) y el autocompletado por
  tipo (`shell/commands.js:430-473`: `block`/`item`/`entity`/`effect`/
  `gamemode` leen sus registros, `selector` ofrece `jugador`, `@p` y `#uid`
  de las entidades vivas, `number`/`string` sin candidatos propios).
- El puente con la consola (`bridgeApi`,
  `assets/js/shell/commands.js:149-218`) copia los comandos del registro al
  registry de la consola, donde se aplican prioridades y alias
  (`commands.js:336-394`; los alias del núcleo `?` e `i` están reservados
  por propietario, `commands.js:37-38`).
- Ejemplo real con ambas formas: `registerCommand('saluda', {run: saluda,
  usage: '/saluda', description: '…', args: []})` y
  `registerCommand('modsaludo', saluda)` (`mods/test-mod/index.js:18-24`).
- Devuelve `true`/`false`.

### `registerView(tag, factory)` — `api.js:597-610`

- `tag` debe ser id válido y `factory` función; las vistas reservadas
  (arriba) devuelven `false`. Devuelve `true`/`false`.
- Una vista de mod que viva en `camera.overlay` debe marcarse
  `view.modOwner = '<id>'`: el shell (core) es quien retira y libera esas
  vistas al desactivar, porque `clearMod` retira antes los listeners del
  mod (ver `AGENTS.md`, §Registros y comandos).

## Ingeniería (Etapa IV): señales, máquinas, adaptadores y movilidad

Nuevas en `api.js:992-1175`; espejadas en `getRegistries()` como
`signalComponents`/`signalComponentOwners`, `machines`/`machineOwners`,
`containerAdapters`/`containerAdapterOwners` y
`blockMobilities`/`blockMobilityOwners` (`api.js:83-89`). `clearMod`
retira las cuatro familias del mod dueño y las anuncia en el payload
`mod-disabled` (`api.js:1654-1709`). La guía de jugador está en
`CIRCUITS.md`, `TRANSPORT.md`, `MACHINES.md` y `AUTOMATION.md`.

### `registerSignalComponent(def)` — `api.js:1002-1073`

- Def: `{id, kind:'wire'|'source'|'gate'|'sensor'|'actuator', blockId?,
  orientable?, portsIn:[{name,dx,dy}], portsOut, channels?,
  init?(st), eval?(st,inVals,ctx), onInteract?(st,ctx), pollEvery?}`
  (`api.js:994-996`). `eval` devuelve `{puerto: nivel}` o un número (primer
  puerto de salida). `ctx = {x, y, facing, facingNum, env, tick, services}`
  (`game/signals.js:9`).
- Valida id válido y no duplicado, `kind` en el conjunto cerrado, `blockId`
  (defecto el propio `id`) sin colisión con otro componente, handlers
  función y puertos saneados; cualquier fallo avisa y devuelve `null`
  sin lanzar (`api.js:1004-1043`). `orientable` por defecto: `true` salvo
  `wire` (`api.js:1059`).
- `pollEvery`: si se declara se clampea a **≥2 ticks** (con aviso si se
  clampea); un `sensor` sin `pollEvery` recibe 4 (`api.js:1044-1054`).
- Rollback: al desactivar el mod la def desaparece; los nodos de ese mod
  dejan de evaluar (nivel 0) y su estado persistido se conserva ignorado
  hasta reactivar (`api.js:998-1000`).
- Ejemplo real: `sensor-bulto` del test-mod
  (`mods/test-mod/index.js:201-212`), sensor con `pollEvery:2`,
  `portsOut:[{name:'out',dx:1,dy:0}]` y `eval` que cuenta adyacentes vía
  `adapterAt`/`totalOfAt` (0 honesto sin adaptador, `index.js:173-200`).
  Las 26 defs core viven en `game/signals.js:378-607`.

### `registerMachine(def)` — `api.js:1080-1128`

- Def: `{id, blockId?, inSlots=0, outSlots=0, processSeconds=1 (0..3600),
  process?(ctx), recipeId?}` (`api.js:1075-1078`). `inSlots`/`outSlots`
  deben ser enteros `0..64`; `process`, si viene, función; `recipeId`, si
  viene, id válido. Fallo ⇒ aviso + `null` (`api.js:1097-1118`).
- La ejecuta el host de `shell/machines.js`: `ctx = {x, y, def, state, in,
  out, inputs, outputs, dt, progress, processSeconds, complete(stack?),
  resetProgress(), consumeIn(f,n), pushOut(stack)}`; salvo
  `manualProgress:true`, el host acumula `state.progress` antes de llamar
  y lo pone a 0 si `process` devuelve `true` o llama a `complete()`
  (`machines.js:6-15`). El host lee las defs **en vivo** del registro
  central (`machines.js:17-21,97-113`), así que no hay que tocar el host.
- Rollback: la máquina deja de procesar, pero sus buffers persisten como
  datos (`api.js:1077-1078`; `machines.js:13-15`). Presupuesto del host:
  200 máquinas/tick (`machines.js:39`); radio activo ≤64 (`machines.js:24,40`).
- Ejemplo real: `prensa-patata` (`mods/test-mod/index.js:134-168`):
  `inSlots/outSlots 2`, `processSeconds 3`, consume solo al completar y
  solo con hueco en `out`, con devolución si algo falla.

### `registerContainerAdapter(blockId, factory)` — `api.js:1135-1155`

- `factory(ctx)` devuelve el adaptador del bloque (mismo contrato de
  stack `{id, amount, durability, meta}` que `game/containers.js`).
  Acepta también la forma objeto `{blockId|id, factory|create}`
  (`api.js:1137-1139`).
- Un adaptador por bloque: si el `blockId` ya tiene uno, avisa y devuelve
  `null`. `factory` no-función ⇒ `null` (`api.js:1140-1149`). Rollback en
  `clearMod` (un adaptador desaparece al desactivar su mod).
- El transporte consume adaptadores vía `adapterAt(x,y)` de la fachada
  `shell.auto` (`shell/auto.js:203,594`) y de `shell.machines`
  (`machines.js:601-603`); `transferOnce` es atómico con rollback fiel al
  origen (`game/containers.js:723,753-763`; detalle en `TRANSPORT.md`).

### `registerBlockMobility(id, movable)` — `api.js:1162-1175`

- `movable` debe ser `boolean` exacto; si no, aviso + `null`. La intención
  declarada (`api.js:1157-1160`) es que `movableFor(id)` de
  `game/blocks.js` lea este registro por encima de su tabla core.
- La lectura es real: `movableFor` (`game/blocks.js`) y el fallback de
  `shell/mechanisms.js` aceptan la clave plural `blockMobilities` con
  entradas `{movable}` (además de las singulares); verificado en
  `automation-probe.mjs` («movilidad registrada por API surte efecto en
  movableFor»). Las tablas core de inmóviles mandan sobre la declaración.
- Lo consume el pistón de `shell/mechanisms.js` vía `movableForId`
  (tablas propias + `movableFor` importado, `mechanisms.js:89-108`):
  empuja ≤4 movibles y, ante cualquier inmóvil (metadato o estado por
  coordenada), no mueve nada (`mechanisms.js:20-21`). Rollback en `clearMod`.

### Fachadas públicas de ingeniería (`__game.shell.*`)

Instaladas por `shell/game-shell.js` tras los hosts. Firmas verificadas:

- **`circuits`** (`shell/circuits.js:1346-1374`): `{host, tick, powerAt,
  levelAt, powerInto, roseSince, inspect, setInspect, at, list, placeAt,
  removeAt, rotateAt, interactAt, noteCommandSuccess, step/tickNow,
  setAutoTick, stats, warnings, save, dispose}`.
  - `powerAt(x,y)`: nivel del nodo en la tesela (`circuits.js:830,840`).
  - `levelAt(x,y[,port/canal])`: fluida en `circuits.js:841-870`.
  - `powerInto(x,y)`: entrega desde vecinas respetando puertos/canales
    (`circuits.js:845,873`).
  - `roseSince(x,y,sinceTick)`: flanco ascendente registrado tras ese tick
    (`circuits.js:852,890`); invalido/seguro devuelve `false`.
  - `inspect([bool])`/`setInspect(bool)`: flag de inspección de dibujo
    (`circuits.js:1094-1103,1361-1362`). **No hay comando de consola
    `/inspect` registrado** en `shell/commands.js` (verificado: la lista
    de `registerCommand` no lo incluye); se activa solo por fachada.
  - `noteCommandSuccess(x,y)`: marca la salida de señal del bloque de
    comandos para el tick siguiente (`circuits.js:1078`).
- **`scoreboard`** (`shell/scoreboard.js:16-18,358-371`): `{get, set, add,
  removeScore, objectives, list, tags, addTag, removeTag, listTags,
  hasTag, save, dispose, key}`; nombres `[A-Za-z0-9_.-]{1,32}`, valores en
  rango int32, topes 256 objetivos / 4096 targets / 64 tags por target
  (`scoreboard.js:24-32`). Clave `mcp.world.scoreboard.<id>` (el mundo
  `debug` es efímero, `scoreboard.js:6-9,52`).
- **`auto`** (`shell/auto.js:594-607`): `{adapterAt, bufferAt, measureAt,
  canBreak, takeAll, open, close, isOpen, save, dispose}` (tolva/conducto/
  clasificador/segadora; tipos en `auto.js:38`).
- **`machines`** (`shell/machines.js:588-615`): `{states, registerMachine,
  getDef, defs, tick(dt), ensureAt, at, stateAt, adaptersAt, adapterAt,
  setRecipeAt, measureAt, canBreak, takeAll, open, close, isOpen, viewFor,
  list, save, dispose}`.
- **`mechanisms`** (`shell/mechanisms.js:849-937` aprox.): `at(x,y)`,
  `powerAt`, `inspect/setInspect`, `glidesAt` — consumida defensivamente
  por `camera.js:307` para la inspección.

### Persistencia nueva (Etapa IV)

| Clave | Dueño | Contenido |
|---|---|---|
| `mcp.world.circuits.<id>` (v1) | `shell/circuits.js:11,273` | Nodos `{type,facing,state}` por `x,y` + flag `inspect` |
| `mcp.world.scoreboard.<id>` (v1) | `shell/scoreboard.js:6,52` | Objetivos, puntuaciones y tags por mundo |
| `mcp.world.auto.<id>` (v1) | `shell/auto.js:19,75` | Buffers/facing/hops de tolva, conducto, clasificador, segadora |
| `mcp.world.machines.<id>` (v1) | `shell/machines.js:23,213` | Estado y buffers de máquinas por coordenada |
| `mcp.world.mech.<id>` (v1) | `shell/mechanisms.js:7,127` | Puerta/pistón/plataforma/llave por coordenada; `debug`/`demo-*` efímeros |
| `mcp.world.cmdblocks.<id>` (v2) | `shell/command-block.js:9,137` | Estado v2 `{facing,trigger,conditional,...}` por coordenada |

## Etapa V — Civilización (registros nuevos en `mods/api.js`)

Doce registros con el patrón habitual (validación que avisa sin romper la
carga, dueño = mod actual, rollback en `clearMod`). Definiciones en las
cabeceras de sus funciones (`registerProfession` ~`api.js:1260`):

- `registerProfession({id, name?, workplaceKind?, activities?: [ids],
  activityFn?, tools?, trades?, accessory?, texture?})` — las profesiones
  vanilla (`vecino, agricultor, minero, herrero, comerciante,
  transportista`) usan el mismo registro (`game/professions.js`).
- `registerActivity(id, fn(ctx,dt))` o `({id, run})` — actividades
  reutilizables; el ctx lo construye `shell/npcs.js` (ver
  `ETAPA5_CONTRACTS.md` §4: `nav/inv/containers/economy/settlements/time`).
- `registerInhabitantType({id, entityType, professions?, names?})` —
  metadatos de especie; la entidad se registra con `registerEntity` y el
  spawn con `__game.shell.npcs.spawnInhabitant`.
- `registerTrade({id, give:[{id,amount}], take:[...], stock?, maxStock?,
  infinite?, profession?, condition?})` — trueque atómico (ver
  `PROFESSIONS.md`); `registerQuest({id, deliver, reward, profession?})`.
- `registerDialogue({id, profession?|species?, lines})` — líneas por
  función del estado real o strings fijos.
- `registerStructure({id, biomes?, frequency?, build(ctx) | template})` y
  `registerLootTable({id, rolls:[{id,amount?,chance?,weight?}]})`.
- `registerWorkplace({id, blocks:[...]})`, `registerSettlementRule({id,
  apply(ctx)})`, `registerNeed({id, decayPerSecond?, foods?})`,
  `registerMarkerKind({id, name?, color?})`.

Ejemplo completo solo-API: el mod `mods/civilizacion-demo/` (profesión
`apicultor-patatero`, actividad `apicultor-paseo`, trueque a `ficha`,
diálogo y estructura `colmenar`). Las entidades de tipos de mod
desactivado ya **no se borran**: quedan huérfanas recuperables (§1 de
`ETAPA5_CONTRACTS.md`, `NPCS.md`).

## Estado global y desactivación

### `getRegistries()` — `api.js:105-107`

- Devuelve el objeto `state` **vivo** (no una copia): `blocks`,
  `blockBases`, `items`, `textures`, `biomes`, `generators`, `recipes`,
  `smelts` (+ `smeltStacks`), `fuels` (+ `fuelStacks`), `gamemodes`,
  `huds`, `entities`, `effects`, `behaviors`, `particleKinds`,
  `lightBlocks`, `crops`, `foods`, `signalComponents`, `machines`,
  `containerAdapters`, `blockMobilities`, `commands`, `views`, `hooks`, `mods`
  (detalle del loader), `warnings`, `errors`, `generation`, `listeners`
  (`api.js:45-79`).
- Mutar ese objeto fuera de los métodos de registro rompe los invariantes
  (pilas de fundición, dueños, overrides); los consumidores del juego lo
  leen en cada uso precisamente para ver el estado tras `clearMod`.

### `clearMod(modId)` — `api.js:617-816`

- Devuelve `false` si `modId` no es string, está vacío, es `'core'`, o si
  no quita nada. Devuelve `true` si quitó algo.
- Quita, solo del mod dueño: parches de bloques (recomputando), bloques,
  items, hooks, comandos (anunciando los `run` en `commandRuns` del payload
  para que la consola pode su copia), generadores (si era el activo, vuelve
  a `'default'` y emite `generation`), biomas, vistas, recetas, y entradas
  de `smelts`/`fuels` restaurando el top anterior de la pila si queda; más
  `gamemodes`, `huds`, `entities`, `effects`, `behaviors`,
  `particleKinds`, `lightBlocks`, `crops`, `foods`, `signalComponents`,
  `machines`, `containerAdapters` y `blockMobilities` (Etapa IV) y los
  listeners registrados vía `onChange` (`api.js:1654-1709`).
- Emite `{type: 'mod-disabled', mod, blocks, items, overrides, hooks,
  commands, commandRuns, generators, biomes, recipes, views, smelts,
  fuels, gamemodes, huds, entities, effects, behaviors, particleKinds,
  lightBlocks, crops, foods}`.
- El loader lo invoca tras persistir la desactivación en
  `mcp.mods.v1` (`loader.js:144-158`): si la escritura falla, el registro
  en vivo no se revierte.
