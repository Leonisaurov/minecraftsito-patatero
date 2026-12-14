# MACHINES — Horno automático, fábrica, segadora y máquinas de mods

Guía práctica de las máquinas que transforman ítems (Etapa IV). El
transporte que las alimenta está en `TRANSPORT.md`; las señales que las
paran o leen, en `CIRCUITS.md`. La API de registro para mods, en
`MOD_API.md` § Ingeniería.

## Cómo se abre una máquina

Clic derecho sobre el bloque, como el horno de siempre. El panel usa el
mismo sistema de ranuras que el inventario (`ui/` + `InventoryGrid`):
ranuras reales con iconos, no botones de texto. Receta de `Contexto`:
`AGENTS.md` § Reglas de diseño de menús. El host publica cada máquina en
`__game.shell.machines` y en `__game.shell.auto`
(`shell/machines.js:588-615`; `shell/auto.js:600-607`).

Regla común a todas: **consume solo al completar, y solo si el resultado
cabe**. Si la salida está llena, el progreso se reinicia y no se pierde
ni un ítem (ver el `process` de la prensa, § Máquinas de mods).

## Horno automático

No es un bloque nuevo: es el horno vanilla con su adaptador en la red de
transporte (`game/containers.js:384`, `FurnaceAdapter`).

- Acepta alimentación por tolva/conducto igual que un cofre, con las
  mismas reglas de fundición exactas del horno manual: recetas core
  (`trigo-4`×2 → empanadilla, `tronco` → carbón, `cobre-crudo` →
  `lingote-cobre`) más las de mods vía `registerSmelt`/`registerFuel`.
- **Puerta `outOk` en `insert`**: solo acepta entrada si el horno puede
  fundirla y la salida es compatible con la receta en curso
  (`containers.js:427-428,448-451`). Un ítem que no se puede fundir, o
  cuyo producto no coincide con el que ya está saliendo, no entra: no
  atasca el horno ni contamina la salida.
- La demo `?world=demo-fundicion` (`shell/demo-worlds.js:141`) muestra
  tolva → horno → cofre sin tocar nada a mano.

## Fábrica

Máquina con rejilla de entrada de **3×3** y salida de 4 ranuras
(`shell/machines.js:185-193`; receta en `game/crafting.js:137-141`):
8 `cobblestone` alrededor de 1 `cable`.

- El matcher es **puro y compartido con la mesa** (`matchRecipe`,
  `crafting.js:176`; usado por la fábrica en `machines.js:132`): la misma
  disposición que fabrica en la mesa de trabajo fabrica aquí, sin reglas
  paralelas que mantener.
- **Consume solo al completar con hueco**: primero comprueba que el
  resultado cabe entero en `out`; al terminar el tiempo, extrae 1 unidad
  por celda de la receta y entrega el resultado, con rollback si algo
  falla a mitad (`machines.js:145-182`).
- **Selector de receta por iconos**: el panel enseña los resultados
  posibles como iconos reales de bloques/items (nunca el id como texto) y
  la receta elegida queda fijada por coordenada (`recipeKey`,
  `machines.js:138-141,453-482`): si la entrada deja de coincidir con la
  receta fijada, el progreso se reinicia en vez de fabricar otra cosa.
- Tiempo de proceso por defecto: 2 s por unidad (`machines.js:190`).

## Segadora

- Cosecha en un área de **5×5** (su tesela y las 4 vecinas reportadas en
  el host; conteo de la demo en `shell/auto.js:11-14`), a razón de
  **1 cosecha cada 2 s** (`SEGDORA_SECONDS = 2`, `auto.js:45,561-562`), vía
  los núcleos compartidos `farms.harvestInto` / `farms.plantInto` de
  `shell/farms.js` (los mismos que usa el jugador a mano).
- Lo cosechado va a su propio buffer (9 ranuras, `auto.js:39`), del que
  una tolva o conducto adyacente lo retira.
- **Replanta solo si tiene semilla en su buffer**: si no queda semilla,
  la celda queda vacía. Nunca inventa semillas (`auto.js:13-14,424-429`);
  entra en el radio activo ≤64 teselas como el resto de hosts.
- Receta: `wood/stick/wood + cable` (`crafting.js:143-146`).
- La demo `?world=demo-granja` (`demo-worlds.js:152`) trae granja +
  segadora + conducto montados.

## Máquinas de mods: el host genérico

Un mod registra una máquina con `registerMachine(def)` en
`assets/js/mods/api.js:1080-1128`; el host de `shell/machines.js` la
ejecuta. La ficha completa (validación, rollback, ctx) está en
`MOD_API.md`. Esquema:

```js
import { registerMachine } from '../../assets/js/mods/api.js'

registerMachine({
  id: 'mi-maquina', blockId: 'mi-maquina',
  inSlots: 2, outSlots: 2, processSeconds: 3,
  process(ctx) { /* ver abajo */ },
})
```

- `ctx = {x, y, def, state, in, out, inputs, outputs, dt, progress,
  processSeconds, complete(stack?), resetProgress(), consumeIn(f, n),
  pushOut(stack)}` (`shell/machines.js:6-15`).
- Salvo `manualProgress:true`, el host acumula `state.progress`
  (segundos) antes de llamar a `process`; si `process` devuelve `true` o
  llama a `complete()`, el progreso vuelve a 0 (mismo comentario).
- **Rollback al desactivar el mod**: la máquina deja de procesar (la def
  desaparece del registro) pero sus **buffers se conservan** como datos
  persistidos (`machines.js:13-15`; `api.js:1077-1078`). Al reactivar,
  vuelve a procesar con lo que tenía dentro.
- Persistencia por mundo en `mcp.world.machines.<id>` (debounce 700 ms +
  flush; `debug`/`demo-*` efímeros) y radio activo ≤64 teselas
  (`machines.js:23-24,40,213`).
- Presupuesto del host: 200 máquinas procesadas por tick como máximo
  (`MAX_MACHINES_PER_TICK`, `machines.js:39`).

### Demo guiada: prensa-patata del mod de prueba

`mods/test-mod/index.js:96-168` trae el ejemplo completo, jugable:

1. `registerBlock('prensa-patata')` + `registerItem('pure-papa')` +
   `registerFood('pure-papa', 5)` — el puré se come y alimenta 5
   (`index.js:100-103`).
2. `registerMachineDemo` llama a `registerMachine` si la API la expone
   (y si no, deja la def en el registro central de forma defensiva:
   el host la lee en vivo cada tick, `index.js:105-117`;
   `machines.js:17-21`).
3. `process(ctx)`: espera `processSeconds = 3`; al completarse exige
   `papa ×2` en `in` **y** hueco en `out` antes de tocar nada; extrae,
   inserta el `pure-papa`, y si la inserción falla devuelve lo extraído
   e reinicia el progreso (`index.js:140-167`).
4. `sensor-bulto` (mismo mod): sensor de señal que cuenta las `papa` del
   contenedor adyacente vía `adapterAt`/`totalOfAt` y sale analógico
   0..15 (`index.js:170-212`) — la lectura es 0 honesto si no hay
   adaptador en las vecinas.
5. `/patatometro`: cuenta las papas de entrada de la prensa más cercana
   (`index.js:214-242`), usando la fachada `shell.machines.list()`.
6. pruébalo en `?world=demo-mod` (`shell/demo-worlds.js:187`): prensa,
   sensor y puré ya colocados.

Un adaptador de almacenamiento propio para un bloque de mod se registra
con `registerContainerAdapter` (`api.js:1135-1155`), y la movilidad ante
pistones con `registerBlockMobility(id, movable)` (`api.js:1162-1175`):
ambos con rollback en `clearMod`, documentados en `MOD_API.md`.
