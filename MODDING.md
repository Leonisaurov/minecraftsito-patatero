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
        { "id": "test-mod", "path": "/mods/test-mod/mod.json", "enabled": true }
    ]
}
```

Ejemplo real completo en el repo: `mods/mods.json:1-9`. Cada entrada exige
`id` (`[a-z0-9-]+`) y `path` que cumpla
`/mods/<id>/(mod\.json|index\.js)`; el loader rechaza entradas duplicadas o
con ruta no permitida (`loader.js:247-257`, `validPath` `loader.js:160-162`).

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
al ejecutarse el módulo queda atribuido a tu mod. Importa la API desde la
ruta absoluta `/assets/js/mods/api.js`, como hace el mod de prueba
(`mods/test-mod/index.js:3-5`).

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
| `registerCommand(name, handler)` | Comando de consola nuevo | Puente `bridgeApi` (`shell/commands.js:149-218`) |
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
import {readVersioned, writeVersioned, registerSchema} from '/assets/js/shell/storage.js'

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

## Ejemplo mínimo completo

A partir del mod de prueba real (`mods/test-mod/`). `mod.json` (ya citado
arriba) y este `index.js` equivalente reducido a lo esencial:

```js
"use strict"

import {
    registerBlock, registerCommand, registerGenerator,
} from '/assets/js/mods/api.js'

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
import {registerItem, registerSmelt, registerFuel} from '/assets/js/mods/api.js'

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

## Comprobación rápida de tu mod

Sirve el repo (`python3 -m http.server 8765`), abre el juego, usa
`/mod list` en consola y revisa que no haya entradas nuevas en
`getRegistries().errors`/`warnings` desde la consola del navegador. La
pantalla `#mods` muestra id, versión y estado (`loader.details`,
`loader.js:98-108`). Para la batería de arneses del repo, ver `TESTING.md`.
