# MOD_API — Referencia de `assets/js/mods/api.js`

Referencia método a método del registro central de mods. Todas las firmas y
comportamientos salen del código actual (`assets/js/mods/api.js`); las citas
`archivo:línea` son verificables en el árbol integrado. La guía práctica de
creación de mods está en `MODDING.md`.

El módulo exporta funciones sueltas y un objeto `api` con 22 métodos
(`api.js:1028-1051`, incluidos `registerEntity`/`registerEffect` de la
segunda consolidación). Los mods importan las funciones con ruta relativa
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

### `registerEntity(def)` — `api.js:480-522`

- `def` = `{id, texture=id, width=1, height=1, health=10, gravity=22,
  speed=2, collide=true, persistent=true, onSpawn, onUpdate, onDamage,
  onDeath}`. Devuelve la entrada guardada o `null` tras avisar (nunca lanza).
- Validación: objeto no-array; id válido y no duplicado; `texture` debe ser
  un nombre de fichero plano `[A-Za-z0-9-]+` (sin barras ni extensión);
  `width`/`height` en `[0.05, 8]`, `health` en `[0.01, 100000]`,
  `gravity` en `[0, 200]`, `speed` en `[0, 50]` (números estrictos acotados,
  `boundedNumber`); los handlers presentes deben ser funciones.
  `collide`/`persistent` solo son `false` si son exactamente `false`.
- **Rollback**: `clearMod` retira el tipo (`api.js:991-998`) y la fachada
  despawnea sus instancias vivas al recibir `mod-disabled`
  (`shell/entities.js:88-105`).

#### `EntityHost` (`assets/js/game/entities.js`)

- Instancia: objeto plano con `uid`, `typeId`, `health`, `data` (JSON
  clonado, persistible), `position`/`velocity`/`size` (`Cord`) y accesores
  `x/y/vx/vy/w/h` (`entities.js:72-130`). **No** implementa `update()`: su
  física es propia del host (`entities.js:268-354`).
- Física: gravedad del tipo × `effects.gravityOf(uid)`; colisión por ejes
  con `isSolidAt` si `collide !== false`; sub-steps por **distancia**
  recorrida (paso ≤ 0.25 teselas) con suelo temporal de 1/120 y tope de
  240 pasos (`entities.js:308-345`); `w/h` siempre acotados a `[0.05, 8]`
  en spawn, setters y restore (`entities.js:35-45`); velocidad X con cap
  absoluto `min(150, max(4, speed*3))` y Y en `[-30, 30]`
  (`entities.js:302-307`); máximo 200 instancias (`entities.js:28,190-191`).
- Handlers: el ctx es `{entity, host, data, map, dt?, damage(n, src),
  despawn(reason?)}` (`entities.js:158-168`); `onUpdate` puede fijar
  `entity.vx/vy` y leer `entity.hitWall`/`on_ground`. En `damage()`,
  `onDamage` puede vetar con `ctx.cancelled = true`
  (`entities.js:246-260`) y el daño se multiplica por
  `effects.damageTakenOf(uid)`. Si el tipo desaparece (mod off), la
  instancia sale sin `onDeath` (`entities.js:277-288`).
- Persistencia: `serialize()` solo incluye tipos con
  `persistent !== false` (`entities.js:356-372`); `restore()` salta con
  aviso los tipos no registrados (`entities.js:374-399`).
- Fachada de juego: `__game.shell.entities` (`spawn`, `despawn`, `list`,
  `get`, `damage`, `save`, `dispose` + `host`), instalada por
  `shell/entities.js:33-153` con persistencia por mundo en
  `mcp.world.entities.<worldId>` (debounce 700 ms + flush; `debug`
  efímero). Ejemplo real: la demo `patata-corredora`
  (`mods/test-mod/index.js:39-63`).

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

## Estado global y desactivación

### `getRegistries()` — `api.js:105-107`

- Devuelve el objeto `state` **vivo** (no una copia): `blocks`,
  `blockBases`, `items`, `textures`, `biomes`, `generators`, `recipes`,
  `smelts` (+ `smeltStacks`), `fuels` (+ `fuelStacks`), `gamemodes`,
  `huds`, `entities`, `effects`, `commands`, `views`, `hooks`, `mods`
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
  `gamemodes`, `huds`, `entities`, `effects` y los listeners registrados
  vía `onChange` (`api.js:991-1018`).
- Emite `{type: 'mod-disabled', mod, blocks, items, overrides, hooks,
  commands, commandRuns, generators, biomes, recipes, views, smelts,
  fuels, gamemodes, huds, entities, effects}` (`api.js:1020-1024`).
- El loader lo invoca tras persistir la desactivación en
  `mcp.mods.v1` (`loader.js:144-158`): si la escritura falla, el registro
  en vivo no se revierte.
