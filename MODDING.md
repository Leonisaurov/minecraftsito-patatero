# MODDING — Cómo crear un mod

Guía práctica para escribir un mod de Minecraftsito Patatero contra el
código integrado actual. Las firmas exactas de cada método están en
`MOD_API.md`; aquí se explica la estructura, el ciclo de vida y se dan dos
ejemplos completos (uno mínimo, a partir del mod de prueba del repo, y uno
con máquina de fundición personalizada).

> Seguridad real, sin adornos: un mod es JavaScript que se importa y
> ejecuta **en el contexto principal de la página**, con los permisos del
> propio juego (acceso a `localStorage`, a los globales `__mods`/`__game` y
> al DOM). No hay sandbox, worker ni iframe. `ARCHITECTURE.md:64-65` lo
> dice igual: «No hay aislamiento de seguridad». Instala solo mods en los
> que confíes como código propio.

## Estructura de un mod

Un mod es un directorio `mods/<id>/` con dos archivos, más una entrada en
el catálogo (`assets/js/mods/loader.js:12-13,206-229`):

```
mods/
  mods.json                  <- catálogo
  mi-mod/
    mod.json                 <- manifiesto
    index.js                 <- entry point (se importa tal cual)
```

### `mods/mods.json` (catálogo)

```json
{
    "mods": [
        { "id": "test-mod", "path": "mods/test-mod/mod.json", "enabled": true }
    ]
}
```

Ejemplo real completo en el repo: `mods/mods.json:1-9`. Cada entrada exige
`id` (`[a-z0-9-]+`) y `path` que cumpla
`/?mods/<id>/(mod\.json|index\.js)` — relativo al documento, para funcionar
servido desde la raíz o bajo subdirectorio (GitHub Pages); el loader
rechaza entradas duplicadas o con ruta no permitida (`loader.js:15,257-267`).

### `mods/<id>/mod.json` (manifiesto)

Ejemplo real (`mods/test-mod/mod.json:1-9`):

```json
{
    "id": "test-mod",
    "name": "Mod de prueba",
    "version": "1.0.0",
    "apiVersion": "1.0.0",
    "description": "Cambia la textura de la piedra y añade un comando de saludo.",
    "depends": [],
    "loadAfter": []
}
```

Reglas que impone el loader al leerlo (`loadManifest`, `loader.js:206-229`):

- `id` válido y **coincidente** con el del catálogo.
- `apiVersion` compatible con `1.x`: debe cumplir `^1(\.\d+){1,2}$`
  (`majorVersion`, `loader.js:171-176`); cualquier otra cosa se rechaza.
- `depends` y `loadAfter`, si existen, deben ser listas de strings.
- **No hay campo de entry point**: `index.js` se deriva sustituyendo
  `mod.json` por `index.js` en la ruta (`loader.js:227`).

### `mods/<id>/index.js` (código)

Se importa con `import()` normal del navegador tras fijar el mod en curso
(`setCurrentMod(id)`, `loader.js:294-301`), así que todo lo que registres
al ejecutarse el módulo queda atribuido a tu mod. Importa la API con ruta
relativa (`../../assets/js/mods/api.js` desde `mods/<id>/`), como hace el
mod de prueba (`mods/test-mod/index.js:3-5`): las rutas del runtime son
relativas para funcionar bajo subdirectorio.

## Ciclo de vida

1. **Arranque**: `mods/boot.js` se importa antes que el juego desde
   `index.html`/`game.html`; publica `window.__mods` (`api`, `loader`,
   `ready`, `whenReady`, `errors`), marca
   `documentElement.dataset.modsBoot = 'pending'` y carga el loader
   (`boot.js:8-18`).
2. **Carga**: el loader lee el catálogo, lee **todos** los manifiestos
   (también los desactivados, para poder reactivar en caliente,
   `loader.js:259-269`), filtra los activados según preferencias, ordena
   por `depends` + `loadAfter` (un ciclo avisa y se degrada sin tumbar el
   resto, `loader.js:178-204,273-288`) e importa cada `index.js` en orden.
   Al terminar emite `commands:register` y `boot.js` marca
   `dataset.modsBoot = 'ready'` y notifica `game:boot` (`boot.js:20-25,37`).
3. **Preferencias de activación** (`isEnabled`, `loader.js:78-90`):
   - Preferencias corruptas en `mcp.mods.v1` → todo desactivado por defecto.
   - Si hay un booleano guardado para el mod, manda.
   - Instalación nueva (sin clave): manda el `enabled` del catálogo.
   - Con preferencias ya guardadas, un mod sin entrada se considera apagado.
4. **Activar en caliente** (`/mod enable <id>` o la pantalla `#mods`):
   persiste primero y re-importa `index.js` con query distinta
   (`?enable=<ts>`) para saltar la caché de módulos; si el import falla,
   revierte el estado guardado a desactivado (`loader.js:110-142`). Por
   tanto, **el código top-level de `index.js` debe ser idempotente bajo
   reimportación**: se ejecuta otra vez en cada reactivación de la sesión.
5. **Desactivar**: persiste primero y llama a `clearMod(id)`
   (`loader.js:144-158`), que revierte todo lo registrado (bloques, items,
   comandos, hooks, fundiciones con restauración de pila, HUDs, vistas…;
   detalle en `MOD_API.md`). Si la escritura falla, el registro en vivo no
   se toca.
6. **Errores**: nunca lanzes hacia el loader esperando que se capture en
   silencio «todo»: un throw al importar se anota en
   `getRegistries().errors` (tope 50, `api.js:18`), el mod queda marcado
   como fallido y el juego sigue (`loader.js:294-301`). Las validaciones de
   la API devuelven `null`/`false` y dejan aviso en `warnings` en vez de
   lanzar (ver `MOD_API.md`).

## Qué puedes registrar

Resumen; firmas y validación exacta en `MOD_API.md`.

| Método | Qué aporta | Consumidor real |
|---|---|---|
| `registerBlock(id, def)` | Bloque nuevo (textura por defecto = id) | Registro + puente de assets |
| `overrideBlock(id, patch, {priority})` | Parche reversible sobre un bloque existente | `recomputeBlock` (`api.js:203-216`) |
| `registerTexture(blockId, path)` | Atajo para cambiar la textura de un bloque | Ídem |
| `registerItem(id, def)` | Item, con metadatos `tool` y `hand` opcionales | Bolsa, `toolSpeedFor`, `heldViewFor` |
| `registerBiome(id, def)` | Bioma para la generación | `game/map.js` vía registro |
| `registerGenerator(name, fn)` / `useGenerator(name)` | Generador de terreno alternativo | Shell re-enlaza el `Map` al cambiar (`api.js:512-515`) |
| `addRecipe(scheme, result)` | Receta de crafting (2×2 o 3×3) | `process_recipe` (`game/crafting.js:111-112`) |
| `registerSmelt(def)` | Fundición personalizada del horno | `smeltFor` (`game/furnace.js:77-95`) |
| `registerFuel(id, seconds)` | Combustible con duración propia | `fuelSeconds` (`game/furnace.js:99-119`) |
| `registerGamemode(def)` | Modo de juego (flags `instantBreak`/`damage`/`hunger`) | `Survival.modeDef()` (`game/survival.js:131-145`) — ver limitación abajo |
| `registerHud({id, create})` | Vista HUD montada en `camera.ui` | Montaje en `game-shell.js:254-299` |
| `addHook(name, fn, {priority})` | Reacción a eventos del juego (`frame`, `game:boot`, `survival:*`…) | `notify()` (`api.js:565-579`) |
| `registerEntity(def)` | Tipo de entidad vivo (frames/behavior/drops/natural/hostile/interact) | `EntityHost` (`game/entities.js`) vía `__game.shell.entities` |
| `registerBehavior(id, fn)` | IA reutilizable a 4 Hz para entidades | `EntityHost` (`entities.js:327-354`) |
| `registerCrop(def)` | Cultivo plantable con etapas y drops | Host de granjas (`shell/farms.js`) |
| `registerFood(id, hunger)` | Alimento con precedencia api > fachada > core | `Survival.tryEat` |
| `registerParticleKind(id, def)` / `registerLightBlock(id, radius)` | Kind de partícula / bloque emisor de luz | `game/particles.js` / `game/lighting.js` |
| `registerEffect(def)` | Efecto de estado con multiplicadores | `EffectHost` (`game/effects.js`) vía `__game.shell.effects` |
| `registerCommand(name, handler)` | Comando de consola (función u objeto con metadatos `usage`/`description`/`args` tipados) | Puente `bridgeApi` (`shell/commands.js:149-218`) |
| `registerView(tag, factory)` | Vista `ui/` nueva por tag | Registro de vistas |

### Metadato de herramienta en items (`tool`)

Si tu item lleva `tool = {speed, types[]}`, manda sobre la tabla core de
`toolSpeedFor` cuando `types` incluye el bloque destino (o `'*'`):
`game/blocks.js:80-91`. Sin herramienta adecuada se mina a velocidad base
(nunca imposible). Ejemplo:

```js
registerItem('pico-de-prueba', {
    tool: {speed: 5, types: ['cobblestone', 'horno']},
})
```

Saneamiento estricto al registrar: `speed` debe ser finito `> 0`; si `tool` es
inválido se ignora entero; `types` se filtra a ids válidos (`api.js:262-280`).

### Metadato de mano (`hand`)

`registerItem(id, {hand: {...}})` declara cómo se dibuja el objeto en la
mano del jugador. `heldViewFor` (`game/held.js:96-120`) parte de una base
por categoría (`block`/`long`/`small`, `held.js:32-59`) y aplica tu
override campo a campo: `kind` válido reelige la base, y los campos
numéricos (`gripX`, `gripY`, `length`, `width`, `angleDeg`, `liftX`,
`liftY`, más los alias `offsetX`/`offsetY`) se acotan a rangos duros
(`held.js:86-94`) para que un override hostil no tape la pantalla.
Ejemplo:

```js
registerItem('pala-larga', {hand: {kind: 'long', angleDeg: -90}})
```

### Entidades de mod (`registerEntity`)

Un tipo de entidad es un registro; las instancias las lleva el
`EntityHost` (`game/entities.js`), que aplica su propia física (gravedad
del tipo × efecto `gravity`, colisión por ejes con `isSolidAt` si
`collide`, sub-steps por distancia ≤ 0.25 con cap 240, tamaños acotados a
`[0.05, 8]` y velocidad X con cap absoluto ≤ 150; detalle en `MOD_API.md`).
Tus handlers reciben `{entity, host, data, map, dt?, damage, despawn}`;
`entity.data` es cualquier JSON persistible y `entity.vx/vy` (o
`velocity`) es tu entrada de movimiento. Ejemplo mínimo, reducido desde la
demo real `patata-corredora` (`mods/test-mod/index.js:39-63`):

```js
registerEntity({
    id: 'mi-bicho', texture: 'flor', width: 0.8, height: 0.8,
    health: 6, gravity: 22, speed: 2, collide: true, persistent: true,
    onSpawn(ctx) {
        if (ctx.data.dir !== 1 && ctx.data.dir !== -1) ctx.data.dir = 1
        ctx.entity.vx = ctx.data.dir * 2
    },
    onUpdate(ctx) {
        const e = ctx.entity
        if (e.hitWall) ctx.data.dir = ctx.data.dir === 1 ? -1 : 1
        e.vx = ctx.data.dir * 2
    },
    onDamage(ctx) { ctx.data.hits = (ctx.data.hits ?? 0) + 1 },
})
```

- Se invoca con `/summon mi-bicho [x] [y]` (imprime `mi-bicho#<uid>`) o por
  código con `__game.shell.entities.spawn(...)`. Máximo 400 instancias.
- **Etapa III — campos vivos**: `frames:{idle:[],walk:[],hurt?}` (el host
  alterna walk por distancia, muestra hurt 0.35 s y voltea con histéresis),
  `behavior` (id de `registerBehavior` o función `fn(ctx, dt)`, ejecutado a
  **4 Hz** con `ctx.ia` y `ctx.state`; con `behaviorParams` por especie),
  `drops:[{item,amount,chance}]` (la muerte solo ocurre si todo cabe en la
  bolsa —si no, queda a 1 HP y emite `entity:drop-blocked`—),
  `natural:{biomes,weight,maxNearby,hours}` (spawner natural) y
  `hostile:{damage,range,cooldownMs}` (daño por contacto). Ejemplo con
  behavior registrado: la demo `patata-corredora` usa `patata-marco`
  (`mods/test-mod/index.js:37-72`). El clic derecho sobre una entidad
  ejecuta su `interact` **antes** que colocar; el combate del jugador usa
  LOS muestreada y cooldown de 350 ms (`game.js:153-303`).
- **Spawns y reglas**: el spawner (`shell/spawn.js`) intenta aparecer tus
  tipos `natural` cada 2 s (4 intentos/tick, distancia 9–24 al jugador,
  tope `maxNearby`, bioma y hora de `shell.time`) y retira los naturales a
  >48 teselas —jamás `tamed`/`named`/`persistent`/`baby`—. Los hostiles
  exigen además la gamerule `hostiles` (defecto `true`); `dayLength`
  gobierna el ciclo (defecto 600 s, clamp [120, 3600]).
- Las instancias de tipos `persistent !== false` se guardan **por mundo**
  en `mcp.world.entities.<worldId>` (dueño: `shell/entities.js`;
  `debug` efímero). Al recargar, los tipos no registrados (mod off) se
  saltan con aviso. Al desactivar tu mod, tus instancias vivas
  desaparecen (sin `onDeath`: ya no hay código tuyo que las atienda).
- Las 6 especies vanilla (`gallina…acechador`, `game/vanilla-animals.js`)
  son contenido core registrado con esta misma API: son el ejemplo vivo de
  behaviors/drops/natural/hostile/interact (alimentar y criar con cooldown
  por pareja y especie persistido, leche con cubo, huevo periódico, lana).

### Cultivos de mods (`registerCrop`), partículas y luz

```js
registerCrop({
    id: 'mi-planta', seedItem: 'semilla-trigo',
    stages: ['mi-planta-0', 'mi-planta-1', 'mi-planta-2'],
    growSeconds: [40, 60],            // por transición; húmeda = ×2
    drops: [{item: 'mi-fruto', amount: 1, chance: 1},
            {item: 'semilla-trigo', amount: 1, chance: 0.5}],
})
registerParticleKind('mi-chispa', {color: '#ffd777', size: 0.12, gravity: 2, life: 0.6})
registerLightBlock('mi-lampara', 5)   // o {radius: 5}; core: antorcha radio 4
```

- El host de granjas (`shell/farms.js`, dueño de
  `mcp.world.farms.<worldId>`) materializa etapas por presupuesto (tick
  1 Hz, 32 materializaciones/s, crédito offline con tope de 8 h). Si
  desactivas el mod de un cultivo ya plantado, el registro se **congela**:
  se conserva como dato, no crece ni transmuta, y su reloj se re-basa en
  cada avance para que el tiempo off no madure la planta; al reactivar,
  sigue donde estaba. Cosecharlo a mano lo rompe como bloque normal.
- Tus kinds de partículas se mezclan con los core (`chip/sparkle/dust/
  heart/hit/puff`, pool de 300) y tus bloques emisores con `antorcha` en el
  mapa de luz recomputado solo al invalidarse. Firmas y validación en
  `MOD_API.md`.

### Audio: sin API de sonidos para mods

No hay `registerSound` ni registro de sonidos: el audio es Web Audio
sintetizado sin ficheros (`game/audio.js`, 15 recetas de sonido con throttle de
30 ms y tope de 24 voces; volumen `sfxVolume` defecto 0.7; contexto tras
el primer gesto; **sin música**). Lo único que un mod puede tocar es la
fachada ya publicada, `__game.shell.audio.play(nombre, opts)` con los
nombres existentes — no declarar esto como API de registro.

### Efectos de estado (`registerEffect`)

Un efecto declara multiplicadores por clave (`speed`, `mining`, `gravity`,
`damageTaken`); el host compone `∏ mult^level` con clamp final
`[0.01, 100]`. Se consume en velocidad del jugador, gravedad, minería y
daño recibido (con `0` = inmunidad que no consume la invulnerabilidad;
detalle y puntos exactos en `MOD_API.md`).

```js
registerEffect({id: 'viento', name: 'Viento', duration: 30, maxLevel: 4,
                modifiers: {speed: 1.5}})
```

El jugador lo recibe con `/effect viento [jugador|@p|#uid] [duración]
[nivel]`; por código, `__game.shell.effects.apply('viento', 'player')`.
Los efectos del jugador se limpian al morir (hook `survival:death`).

### Comandos con metadatos y `/summon`/`/effect` de usuario

`registerCommand` acepta la forma función clásica o un objeto
`{run, aliases, usage, description, args}` cuyos `args` tipados
(`block|item|entity|effect|gamemode|number|selector|string`) alimentan el
autocompletado y `/help` enseña tu `usage`+`description`
(`MOD_API.md` §registerCommand). Como usuario de consola tienes además:

- `/summon <entidad> [x] [y]` — invoca una entidad registrada; responde
  `Invocado <id>#<uid> en (x, y)` y enumera las registradas si el id no
  existe (`shell/commands.js:910-937`).
- `/effect <efecto> [jugador|@p|#uid] [duración] [nivel]` — aplica un
  efecto al jugador, al jugador más cercano o a la entidad `#uid`; errores
  claros por id desconocido, objetivo inválido o duración/nivel inválidos
  (`shell/commands.js:939-1003`).

### Hooks cancelables de rotura y colocación

`Player.do` emite hooks de mods en la rotura y la colocación reales
(`assets/js/game/player.js`):

- `block:break:before` — ctx `{cancelled, x, y, blockId, player, map}`.
  Poner `ctx.cancelled = true` veta la rotura (sin entregar drops ni
  consumir el bloque). Se emite tras superar las guardas de supervivencia,
  antes de entregar el drop o tocar el cofre.
- `block:break:after` — observacional, tras poner el tile a aire (trae el
  `drop` entregado, si lo hubo).
- `block:place:before` — ctx `{cancelled, x, y, type, blockId, player,
  map}`; vetar impide colocar y no consume el ítem.
- `block:place:after` — observacional, tras colocar y consumir.

El resto de hooks del juego (`frame`, `game:boot`, `commands:register`,
`world:generate`, `survival:mode|rule|damage`) son observacionales: mutar
el ctx no cancela nada salvo en los dos `*:before` de arriba.

### Gamemodes registrados: aplicables

`registerGamemode` registra los flags y `/gamemode <id>` aplica el modo
con `Survival.setMode()` si no existe un `applyGamemode()` propio
(`shell/commands.js`). `Survival.modeDef()` lee los flags del registro en
cada consulta (minería instantánea, daño y hambre), así que un modo de mod
con `{instantBreak: true}` rompe al instante igual que el creativo.
Verificado con sonda integrada: modo registrado `prueba-x` se aplica y
`modeDef()` refleja sus defaults de supervivencia.

## Persistencia de datos de tu mod (`storage.js`)

Dueño único del `localStorage` versionado: `assets/js/shell/storage.js`.
Contrato (`storage.js:6-13`):

- Clave sin campo `v` = v0; las migraciones se encadenan `v0→v1→…`.
- Una versión futura **nunca** se sobrescribe: se avisa y se conserva.
- Corrupción o validación fallida **nunca borra** la clave.
- Leer nunca escribe (la migración se persiste en el primer `writeVersioned`).

Patrón de uso (el mismo que usan cofre y bloque de comandos,
`shell/chest.js:40-49`, `shell/command-block.js:91-100`):

```js
import {readVersioned, writeVersioned, registerSchema} from '../../assets/js/shell/storage.js'

const KEY = 'mcp.mymod.v1'
registerSchema(KEY, {
    version: 1,
    migrations: {0: data => ({contador: Number(data?.contador) || 0})},
    validate: v => (v && typeof v === 'object') ? null : new Error('estado inválido'),
})
const {value, status} = readVersioned(KEY)   // status: ok|absent|migrated|future|corrupt
writeVersioned(KEY, 1, {contador: 3})
```

Elige claves con tu propio prefijo (`mcp.<mod>.<cosa>.<worldId>` si es
por mundo, como `mcp.world.chests.<id>`; el mundo `debug` es efímero y los
bloques con persistencia lo excluyen de forma explícita).

### Qué clave guarda cada sistema (y quién es su dueño)

| Clave | Dueño | Qué guarda |
|---|---|---|
| `mcp.world.inventory.<worldId>` | `attachInventoryPersistence` en `game/inventory.js:550-614` (lo cablea `Survival`) | Bolsa por mundo: `data` por id + selección. La rejilla 2×2 es volátil y **nunca** persiste; cantidades con clamp `[1, 64]` al restaurar (`inventory.js:482-541`). **`/reset` NO vacía la bolsa persistida** (solo borra ediciones y reinicia salud/hambre): al recargar, la bolsa vuelve tal cual |
| `mcp.world.workbench.<worldId>` | `shell/workbench.js:86-179` | Stash 3×3 por coordenada. Huérfano = se conserva y se restaura si reaparece una mesa en esa coordenada (sin pisar celdas ocupadas); en `debug`, solo stash de sesión en memoria |
| `mcp.world.entities.<worldId>` | `shell/entities.js:42-72` | Instancias persistentes (`persistent !== false`), con su `data` |
| `mcp.world.furnaces.<id>` / `mcp.world.chests.<id>` | `shell/furnace.js`, `shell/chest.js` | Estado por coordenada; con el mod de un ítem desactivado se conserva **por id sin transmutar** (fantasma de `blockForId`, `shell/edits.js:163-179`) y una receta retirada en caliente congela la cocción hasta que el horno se rompa (`shell/furnace.js:237-249`) |
| `mcp.world.cmdblocks.<id>` | `shell/command-block.js` | Texto/modo/último resultado por coordenada; v2 añade `{facing, trigger, conditional}` (migración: `east`/`auto` si repeat si no `manual`) |
| `mcp.world.circuits.<id>` | `shell/circuits.js` | Nodos de señal `{type,facing,state}` por coordenada + flag de inspección (Etapa IV) |
| `mcp.world.scoreboard.<id>` | `shell/scoreboard.js` | Objetivos, puntuaciones y tags del marcador (Etapa IV; `debug` efímero) |
| `mcp.world.auto.<id>` | `shell/auto.js` | Buffers/facing/procedencia de tolva, conducto, clasificador y segadora (Etapa IV) |
| `mcp.world.machines.<id>` | `shell/machines.js` | Estado y buffers de máquinas por coordenada (Etapa IV; `debug`/`demo-*` efímeros) |
| `mcp.world.mech.<id>` | `shell/mechanisms.js` | Puerta/pistón/plataforma/llave por coordenada (Etapa IV; `debug`/`demo-*` efímeros) |
| `mcp.world.farms.<worldId>` | `shell/farms.js:65-126` | Reloj agrícola + cultivos plantados por coordenada (crédito offline ≤ 8 h); cultivos de mod desactivado congelados (se re-basan, no maduran off) |
| `mcp.world.time.<id>` | `shell/time.js:53-90` | Hora del mundo del ciclo día/noche (`dayLength` defecto 600 s); `/time set` flushea al instante vía `dayCycle.save()` |

Todos los restores de estos sistemas tratan una versión futura como vacía
sin sobrescribirla jamás (`status !== 'future'`, p. ej.
`shell/furnace.js:55`, `shell/chest.js:55`, `shell/workbench.js:111`,
`shell/command-block.js:105`).

**Limitación restante del fantasma**: un ítem cuyo mod está desactivado se
conserva por id, pero su gráfico es el de la base que reconstruye
`blockForId` — visualmente puede no ser su textura real hasta que el mod
vuelve o hasta **mover/reactivar** el stack (momento en el que se resuelve
contra su definición). El dato nunca se descarta ni se transmuta a otro
tipo; es una limitación visual, no de datos.

## Ejemplo mínimo completo

A partir del mod de prueba real (`mods/test-mod/`). `mod.json` (ya citado
arriba) y este `index.js` equivalente reducido a lo esencial:

```js
"use strict"

import {
    registerBlock, registerCommand, registerGenerator,
} from '../../assets/js/mods/api.js'

// Bloque nuevo con la textura de 'pasto' (mods/test-mod/index.js:11).
registerBlock('bloque-patata', {texture: 'pasto'})

const saluda = () => 'Hola desde el mod de prueba'
registerCommand('saluda', saluda)      // comando del registro de mods
registerCommand('modsaludo', saluda)   // nombre que usa la consola del juego

// Generador disponible (no activo hasta useGenerator o config de mundo).
registerGenerator('test-mod-plano', context => {
    if (context.y === context.height)
        return context.registry.blocks.grass
    if (context.y < context.height)
        return context.registry.blocks.tierra
    return context.registry.blocks.air
})
```

Para activarlo: entrada habilitada en `mods/mods.json` (o activación en
`#mods` / `/mod enable test-mod`). Al desactivarlo, `clearMod` retira el
bloque, los comandos y el generador, y revierte cualquier override.

## Ejemplo con máquina: fundición personalizada

El horno vanilla ya funde con tabla dinámica: recetas core
(`trigo-4`×2 → `empanadillas`, `tronco` → `carbon`, `game/furnace.js:45-48`)
más lo que registren los mods vía `registerSmelt`, consultado en cada uso
(sin caché tras `clearMod`). Un mod puede fundir su propio material:

```js
import {registerItem, registerSmelt, registerFuel} from '../../assets/js/mods/api.js'

// 1) El material de salida debe existir ANTES de registerSmelt:
//    knownMaterialId acepta ids core o ya registrados (api.js:34-36).
registerItem('brote-cocido', {texture: 'carbon'})

// 2) Receta de máquina: 3 hojas -> 1 brote-cocido en 3 s.
//    `hojas` es un id core conocido; las cantidades admitidas son
//    enteros estrictos 1..64 y time un número en (0, 3600].
registerSmelt({
    input: 'hojas', inputCount: 3,
    output: 'brote-cocido', count: 1, time: 3,
})

// 3) Y ese producto puede arder como combustible (30 s por unidad).
registerFuel('brote-cocido', 30)
```

Notas que se derivan del código:

- Si otro mod (o este) sobrescribe la misma receta `input->output`, la
  entrada se apila y al desactivar el que iba encima se restaura la
  anterior (`api.js:366-381`, `722-745`). Ídem con combustibles por id.
- El horno solo enciende combustible cuando hay receta viable con la
  entrada actual, y la salida no se mezcla con productos de otra receta
  (`game/furnace.js:156-174,266-274`).
- Combustibles core de referencia: `tronco`/`wood` 15 s, `stick` 5 s,
  `ladder` 5 s, `hojas` 2 s, `carbon`/`carbón` 80 s
  (`game/furnace.js:24-32`), salvo que el registro diga otra cosa.

## Ingeniería (Etapa IV): componentes, sensores, máquinas y movilidad

Cuatro registros nuevos para construir ingeniería desde un mod. La ficha
precisa de cada uno (validación, ctx y rollback) está en `MOD_API.md`
§ Ingeniería; la guía de jugador, en `CIRCUITS.md`, `TRANSPORT.md`,
`MACHINES.md` y `AUTOMATION.md`.

### Componente de señal: `registerSignalComponent(def)`

```js
import { registerSignalComponent } from '../../assets/js/mods/api.js'

registerSignalComponent({
    id: 'mi-sensor', kind: 'sensor', blockId: 'mi-sensor', pollEvery: 2,
    portsIn: [], portsOut: [{ name: 'out', dx: 1, dy: 0 }],
    eval(st, inVals, ctx) { return { out: 7 } },
})
```

- `kind` ∈ `wire|source|gate|sensor|actuator`; `eval` devuelve
  `{puerto: nivel}` o un número (primer puerto de salida), con `ctx =
  {x, y, facing, facingNum, env, tick, services}`. `pollEvery` se clampea
  a ≥2 ticks (un sensor sin él recibe 4).
- Al desactivar el mod, la def desaparece: los nodos de ese mod dejan de
  evaluar (nivel 0) y su estado persistido se conserva ignorado hasta
  reactivar.
- Demo real: `sensor-bulto` del test-mod (`mods/test-mod/index.js:201-212`)
  cuenta `papa` adyacente vía `adapterAt`/`totalOfAt` y sale 0..15.

### Máquina: `registerMachine(def)` (host en `shell/machines.js`)

```js
import { registerMachine } from '../../assets/js/mods/api.js'

registerMachine({
    id: 'mi-prensa', blockId: 'mi-prensa', inSlots: 2, outSlots: 2,
    processSeconds: 3,
    process(ctx) {
        if ((ctx.progress ?? 0) < (ctx.processSeconds ?? 3)) return false
        if (ctx.in.totalOf('papa') < 2) { ctx.resetProgress?.(); return false }
        const out = { id: 'pure-papa', amount: 1 }
        if (ctx.out.canInsert(out) < 1) { ctx.resetProgress?.(); return false }
        /* extrae, inserta, y si falla devuelve (patrón completo en la demo) */
        ctx.complete?.()
        return true
    },
})
```

- El host llama a `process(ctx)` tras acumular `progress` en segundos
  (salvo `manualProgress:true`); si devuelves `true` o llamas a
  `complete()`, el progreso vuelve a 0. `ctx` trae `in`/`out` (adaptadores
  con `totalOf/canInsert/insert/extract`), `consumeIn` y `pushOut`.
- Regla de oro (la de la demo): **consume solo al completar y solo si la
  salida tiene hueco**; si la inserción falla, devuelve lo extraído.
  Demo completa: `prensa-patata` (`mods/test-mod/index.js:132-168`) más
  el comando `/patatometro` (`index.js:214-242`).
- Al desactivar el mod, la máquina deja de procesar pero **sus buffers
  se conservan**. Presupuesto del host: 200 máquinas/tick, radio activo
  ≤64 teselas.

### Adaptador de contenedor: `registerContainerAdapter(blockId, factory)`

Para que tolvas/conductos/las máquinas sepan usar tu bloque como
contenedor: `factory(ctx)` devuelve un adaptador con el contrato de
stack `{id, amount, durability, meta}` de `game/containers.js`
(`slots/canInsert/insert/extract/totalOf`). Un adaptador por bloque;
si ya existe uno, el registro avisa y devuelve `null`. Rollback en
desactivación, como todo lo demás.

### Movilidad ante pistones: `registerBlockMobility(id, movable)`

`movable` boolean exacto. El pistón (`shell/mechanisms.js`) empuja ≤4
movibles: ante cualquier inmóvil (por metadato o por estado en esa
coordenada) **no mueve nada**. Las declaraciones de mods vía
`registerBlockMobility` sí surten efecto en `movableFor` y en el pistón
(detalle en `MOD_API.md`).

### Fachadas para leer el mundo de ingeniería

Desde cualquier mod (o la consola del navegador):
`__game.shell.circuits` (`powerAt`, `levelAt`, `powerInto`, `roseSince`,
`inspect/setInspect`; en juego también con el comando `/inspect`),
`__game.shell.scoreboard`, `__game.shell.auto` (`adapterAt`, `measureAt`)
y `__game.shell.machines` (`adapterAt`, `adaptersAt`, `list`). Firmas en
`MOD_API.md` § Fachadas.

Persistencia nueva por mundo: `mcp.world.circuits.<id>`,
`mcp.world.scoreboard.<id>`, `mcp.world.auto.<id>`,
`mcp.world.machines.<id>`, `mcp.world.mech.<id>` y
`mcp.world.cmdblocks.<id>` (v2, con `{facing, trigger, conditional}`).

## Comprobación rápida de tu mod

Sirve el repo (`python3 -m http.server 8765`), abre el juego, usa
`/mod list` en consola y revisa que no haya entradas nuevas en
`getRegistries().errors`/`warnings` desde la consola del navegador. La
pantalla `#mods` muestra id, versión y estado (`loader.details`,
`loader.js:98-108`). Para la batería de arneses del repo, ver `TESTING.md`.
