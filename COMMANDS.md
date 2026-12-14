# COMMANDS — Comandos de consola (tabla real)

Tabla construida desde el registro base de `assets/js/shell/commands.js`
(`registerBaseline`) y el puente con mods (`bridgeApi`). Si un comando no
está aquí ni lo registra un mod, no existe: la consola responde «Comando
desconocido».

La consola se abre con backtick o `/`, `Esc` cierra, `Enter` ejecuta,
`↑`/`↓` recorren el historial (guardado en `mcp.console.v1`, máx. 50) y
`Tab` completa (`completeInfo`). El parseo admite comillas dobles/simples
con escapes y un máximo de 16 tokens (`parseArgs`).

## Coordenadas: enteros y `~N` relativos

- Toda coordenada es un entero; `~N` es relativo a una **base** y `~` solo
  equivale a `~0`. Límite absoluto: `|coord| <= 1_000_000`
  (`COORD_LIMIT`, `commands.js:14`; `parseCoord`, `commands.js:94-104`).
- La base de `~N` se resuelve en este orden (`coordsFor`,
  `commands.js:106-124`): primero `ctx.source`/`ctx.fromBlock` (un bloque
  de comandos o un `/execute at`), luego la posición del jugador, y solo si
  falta todo, el tile seleccionado. Es decir, los `~N` de un bloque de
  comandos parten **del bloque**, no del jugador.
- La ejecución anidada (`/execute`, bloque de comandos) propaga
  `source`/`fromBlock` y suma profundidad; profundidad mayor que 8 se
  rechaza (`commands.js:491-510,519-521`).

## Comandos del núcleo

| Comando | Sintaxis | Semántica 2D y notas | Confirmación |
|---|---|---|---|
| `/help` (alias `/?`) | `/help` | Lista comandos y alias registrados; los comandos **de mods** se listan además con su `usage` y `description` si los declararon (`commands.js:664-675`). Los alias del núcleo `?` e `i` no puede secuestrarlos un mod (`commands.js:37-38`). | No |
| `/give` | `/give <bloque> [n]` | Añade `n` unidades al hotbar (defecto 1), con la cantidad acotada a `1..64` y entregada una a una vía `add_item` (`commands.js:564-581`). Resuelve bloques core y registrados por mods (`resolveBlock`, `commands.js:71-92`). | No |
| `/set` | `/set <bloque> [x] [y]` | Coloca un bloque en la coordenada (defecto: `~` del jugador/fuente). Rechaza bedrock `y<=0` antes de colocar (`commands.js:583-624`). | **Sí, siempre** |
| `/setblock` | `/setblock <bloque> [x] [y]` | Alias semántico de `/set`: misma función (`commands.js:620-624`). | **Sí, siempre** |
| `/fill` | `/fill <x1> <y1> <x2> <y2> <bloque>` | Rellena el rectángulo entre ambas esquinas. Volumen máximo **4096** celdas (`MAX_FILL_VOLUME`, `commands.js:21,641-645`). Las celdas bedrock se saltan y se cuentan como intactas (`commands.js:651-660`). | **Sí, solo si toca bedrock** (`commands.js:662-664`) |
| `/tp` | `/tp <x> <y>` | Teletransporta al jugador (esquina inferior-izquierda del cuerpo), pone velocidad a 0, resetea el estado de escalón y avisa a supervivencia para no contar la caída (`commands.js:783-817`). | **Sí, siempre** |
| `/seed` | `/seed` | Muestra la semilla del mundo (`commands.js:819-823`). | No |
| `/world` | `/world` | Muestra mundo actual, semilla y tamaño del delta guardado (`commands.js:825-835`). El autocompletado sugiere ids de mundos, pero la ejecución ignora argumentos y siempre informa del mundo actual. | No |
| `/gamemode` | `/gamemode [survival\|creative\|<registrado>]` | Sin argumento alterna survival/creativo; con argumento fija el modo. Un modo registrado por un mod se aplica vía `Survival.setMode()` (o `applyGamemode()` si la fachada lo expone) y sus flags gobiernan minería/daño/hambre. | No |
| `/inventory` (alias `/i`) | `/inventory` | Solo explica que el inventario se abre con `E` o el botón táctil: la consola, modal, no abre menús encima (`commands.js:864-869`). | No |
| `/mod` | `/mod <list\|enable\|disable> [id]` | Lista mods del loader o activa/desactiva uno (`commands.js:871-906`). Sin loader disponible lo dice y no cambia nada. | **Sí, para enable/disable** (`commands.js:898-904`) |
| `/clear` | `/clear` | Limpia el registro visible de la consola (`commands.js:908-912`). | No |
| `/save` | `/save` | Guarda el delta de ediciones del mundo actual y reporta bloque(s)/chars o el motivo del fracaso (cuota, límites) (`commands.js:914-937`). | No |
| `/reset` | `/reset` | Borra las ediciones del mundo y reinicia salud/hambre vía la fachada. **No vacía la bolsa persistida** (`mcp.world.inventory.<id>` sobrevive al reset; solo se borra con `keepInventory=false` al morir o vaciando a mano). | **Sí, siempre** |
| `/confirm` | `/confirm` | Ejecuta la acción pendiente (una sola; una nueva petición reemplaza a la anterior) (`commands.js:460-469,956-970`). | — |
| `/cancel` | `/cancel` | Descarta la acción pendiente (`commands.js:471-476,972-976`). | — |
| `/say` | `/say <texto…>` | Escribe el texto como línea del registro de la consola (`commands.js:669-679`). | No |
| `/kill` | `/kill` | Mata y reaparece al jugador vía la fachada de supervivencia (`die()` o `damage(9999)`). Sin fachada útil, error honesto (`commands.js:681-698`). | No |
| `/gamerule` | `/gamerule <regla> [valor]` | Sin valor consulta; con valor fija vía `listRules/getRule/setRule`. Reglas core: `keepInventory` (bool, `true`), `fallDamage` (bool, `true`), `hungerDrain` (número `>=0`, `1`) (`survival.js:13-17,168-196`). Sin fachada instalada, error explícito (`commands.js:700-731`). | No |
| `/time` | `/time [query\|day\|night\|set <n>]` | Hora del mundo en ticks: `0` = día, `13000` = noche, rango `0..24000` (`WORLD_TIME_*`, `commands.js:22-36,733-752`). Se expone en `__game.shell.time` para teñir el cielo (`game-shell.js:301-308,327`). | No |
| `/execute` | `/execute [if\|unless block\|entity\|score …] [as <t>] [at\|positioned <x> <y>] run <comando…>` | Ejecuta otro comando por el registro central, encadenable en cualquier orden hasta `run` (Etapa IV: `at`/`positioned` fijan la base de `~N` y llega al comando anidado; `as` valida el ejecutor; `if/unless` condicionan). Profundidad de anidación > 8 ⇒ rechazo (`commands.js:773-774`). Detalle en § Etapa IV. | No (salvo la del comando interno) |
| `/scoreboard` | `/scoreboard objectives add\|remove\|list [objetivo]` · `/scoreboard players set\|add\|remove\|get\|list <target> <objetivo> [n]` | Marcador por mundo (`mcp.world.scoreboard`, `shell/scoreboard.js`): objetivos (máx. 256, nombres `[A-Za-z0-9_.-]{1,32}`) y puntuaciones int32 por target. `commands.js:1026-1107`. | No |
| `/tag` | `/tag <target> add\|remove\|list [etiqueta]` | Etiquetas por target (máx. 64 por target), mismo alfabeto de nombre. `commands.js:1109-1146`. | No |
| `/testfor` | `/testfor <target>` | Comprueba existencia: `jugador` siempre; `#uid` solo si la entidad vive; un nombre falso válido **no** existe para testfor. `commands.js:1148-1165`. | No |
| `/summon` | `/summon <entidad> [x] [y]` | Invoca una entidad registrada por un mod en la coordenada (`~N` como cualquier comando) e imprime `Invocado <entidad>#<uid> en (x, y)` (`commands.js:917-944`). Id desconocido: error que enumera las registradas; sin sistema de entidades instalado, error explícito. Verificado sin cambios en Etapa III. | No |
| `/effect` | `/effect <efecto> [jugador\|@p\|#uid] [duración] [nivel]` | Aplica un efecto registrado al jugador (defecto, también `jugador`/`@p`/`@s`), al jugador más cercano (`@p`) o a la entidad `#uid`. Duración en segundos y nivel enteros opcionales; responde con los segundos restantes y el nivel aplicados (`commands.js:946-1010`). Id desconocido u objetivo inexistente: error claro. Sin cambios en Etapa III. | No |

Comandos de mods: entran por el puente `bridgeApi`
(`commands.js:149-218`) y se quitan del registry de la consola al
desactivar el mod si siguen apuntando a su `run` (`commands.js:195-218`).
Ejemplo: `/saluda` y `/modsaludo` del mod de prueba
(`mods/test-mod/index.js:13-18`).

## Lo que NO está soportado (y por qué)

Desde la segunda consolidación `/summon` y `/effect` **sí existen** como
comandos del núcleo (entidades y efectos de mods, ver filas de la tabla).
Siguen reservados en el registro de mods —ningún mod puede reemplazarlos
(`api.js:8-13`, `commands.js:15-20`)— y el antiguo error «no soportado en
2D» desapareció con ellos.

Lo que sigue sin existir:

- **Subcomandos de `/execute` no implementados**: en Etapa IV existen
  `if`, `unless`, `as`, `at`, `positioned` y `run` (ver § Etapa IV). Siguen
  **sin existir** `rotated`, `store`, `align`, `facing`, etc.: cualquier
  otro subcomando devuelve el mensaje de uso (`commands.js:1269,1274`).
- **`/inspect [on|off]`**: activa/desactiva la inspección visual de
  circuitos (sin argumento alterna). Delega en la fachada
  `__game.shell.circuits.setInspect` (`shell/commands.js`,
  `registerCommand('inspect', …)`); sin circuits instalado devuelve
  error honesto. El flag persiste en `mcp.world.circuits.<id>`.
- **Cualquier otro nombre** no registrado: «Comando desconocido: /x. Usa
  /help.». No hay lista oculta de comandos a medias.
- `/gamerule` sin la fachada de supervivencia instalada: error, no silencio.
- `/summon`/`/effect` sin las fachadas de entidades/efectos instaladas, o
  con ids no registrados: error explícito que enumera lo registrado (ver
  tabla), nunca un fallo silencioso.
- El resto de la tabla conserva intacta su semántica de la primera
  consolidación (confirmaciones incluidas; verificado comando a comando
  contra `registerBaseline`).

## Autocompletado

`completeInfo` sugiere, según el argumento que se escribe
(`argumentCandidates` + `candidatesFromMeta`,
`shell/commands.js:430-522`). Primero mandan los **metadatos tipados** del
comando (`args[i].type`, con `values` explícitos por delante de todo):

- `block`: ids de bloque registrados (sin `air`); `item`: ids de `ITEMS` y
  del registro de items; `entity`: tipos de entidad registrados;
  `effect`: efectos registrados; `gamemode`: `creative`, `survival` y los
  registrados; `selector`: `jugador`, `@p` y `#<uid>` de cada entidad viva
  (con su tipo como etiqueta); `number`/`string`: sin candidatos propios.

Sin metadato útil para ese argumento, manda el mapa fijo por comando:

- Nombres de comando y alias por prefijo.
- `/set`, `/give`, `/setblock`: ids de bloque (sin `air`) en el argumento 0.
- `/fill`: ids de bloque en el argumento 4 (el último).
- `/gamemode`: `creative`, `survival` y los modos registrados.
- `/gamerule`: nombres de regla y, para el valor, `true/false/0/1`.
- `/time`: `day/night/set/query` y ticks de ejemplo (`0/1000/6000/13000`).
- `/execute`: `run`, `at`, `if`, `unless`, `as`, `positioned` y, tras `if|unless`, `block`/`entity`/`score` (Etapa IV, `commands.js:635-647`).
- `/scoreboard`, `/tag`, `/testfor`: mapas especiales por posición (objetivos registrados, `objectives|players`, selectores) (`commands.js:597-634`).
- `/mod`: `list/enable/disable` y los ids del loader.
- `/world`: ids de mundos guardados (aunque la ejecución informa del actual).
- `/summon` y `/effect` completan por sus propios metadatos (`entity` en el
  argumento 0; `effect` y `selector` en `/effect`).

## Etapa IV: marcador, etiquetas, prueba y ejecución condicional

Verificado contra `registerBaseline` en `assets/js/shell/commands.js`
y `assets/js/shell/scoreboard.js`. Sin `eval` en ningún punto: todo se
ejecuta por el registro central.

### `/scoreboard` (`commands.js:1026-1107`)

```
/scoreboard objectives add <objetivo> [nombre visible…]
/scoreboard objectives remove <objetivo>
/scoreboard objectives list
/scoreboard players set|add|remove|get <target> <objetivo> [entero]
/scoreboard players list [target]
```

- Nombres de objetivo/etiqueta/target: `[A-Za-z0-9_.-]{1,32}`
  (`scoreboard.js:24`); un objetivo debe existir antes de usarlo en
  `players` («créalo con … add»). Valores: enteros int32
  (`parseStrictInt`, tope ±2147483647 en `commands.js:458-462`).
- Topes del almacén por mundo: 256 objetivos, 4096 targets, 64 tags por
  target (`scoreboard.js:27-29`). Persistencia: `mcp.world.scoreboard.<id>`
  v1, debounce 700 ms (`scoreboard.js:6,52`); el mundo `debug` trabaja en
  sesión sin persistir.
- Targets admitidos: `jugador`/`@p`/`@s` ⇒ `jugador`; `#<uid>` solo si la
  entidad vive; un **nombre falso válido sirve como clave** (p. ej.
  `#prueba` como marcador libre) — eso vale para scoreboard/tags, **no**
  para `/testfor` (abajo).

### `/tag` y `/testfor` (`commands.js:1109-1165`)

- `/tag <target> add|remove|list [etiqueta]`: añade/quita/lista las
  etiquetas del target en el marcador.
- `/testfor <target>`: éxito solo si el target **existe**: el jugador
  siempre; `#uid` solo con la entidad viva.`commands.js:1161-1163`
  rechaza además un nombre suelto que no sea el jugador: «Prueba fallida:
  … no encontrado». Es la diferencia deliberada con scoreboard: en
  `/testfor`, un nombre falso que nadie verificó no «existe».

### `/execute` encadenable (`commands.js:1167-1281`)

Sintaxis real (el parser recorre los subcomandos en orden hasta `run`):

```
/execute [if bloque <x> <y> <id>|if entity <t>|if score <t> <obj> matches <rango>]
         [unless …mismo…] [as <t>] [at <x> <y>|positioned <x> <y>] run <comando…>
```

- `if/unless block <x> <y> <id>`: compara el id del bloque en la
  coordenada (resolviendo ids de registro, `commands.js:1216-1239`).
- `if/unless entity <t>`: válido si es el jugador o un `#uid` vivo
  (`commands.js:1240-1245`).
- `if/unless score <t> <obj> matches <rango>`: rangos `n`, `n..`, `..n`,
  `n..m` (`parseMatchesRange`, `commands.js:464-483`); objetivo
  desconocido ⇒ error claro. Varias condiciones se combinan en AND: si
  alguna falla (tras aplicar `unless`), el comando interno se omite con
  «Condición no cumplida» (`commands.js:1273-1274`).
- `as <t>`: fija el ejecutor del comando interno; objetivo inválido ⇒
  error (`commands.js:1204-1210`).
- `at`/`positioned <x> <y>`: fijan la base de `~N`; **llega al comando
  anidado** porque se propagan como `source`/`fromBlock`
  (`commands.js:1275-1279`) — un `/execute at … run /execute at … run …`
  anidado compone bases (profundidad total ≤ 8, `commands.js:773-774`:
  `depth > 8` se rechaza).
- Sin `run` o sin comando tras `run` ⇒ error de uso. `rotated`, `store`,
  `align`, `facing` y similares **no existen**: devuelven el uso.

## Bloques de comandos (ejecución sin jugador)

El bloque `bloque-comandos` (lógica pura en `assets/js/game/commandblock.js`,
UI+persistencia en `assets/js/shell/command-block.js`) ejecuta su texto por
el mismo registro central con `ctx.source` = su propia coordenada, así que
los `~N` parten del bloque. Estado **v2** (Etapa IV, `commandblock.js:9-14`):
`{facing:'east'|'south'|'west'|'north', trigger:'auto'|'manual'|'signal-edge'|'signal-level', conditional:bool}` además de `mode/text/lastResult/runCount`.

- Modos: `impulse` (al ejecutarlo), `repeat` (cada 2000 ms si el trigger
  derivado es `auto`, `commandblock.js:373-382`) y `chain` (entra en cadena).
- **Migración v1**: sin campos nuevos ⇒ `facing:east`, trigger `auto` si
  `mode=repeat` / `manual` si no, `conditional:false` — cadena en `+x`
  como antes (`commandblock.js:11-13,34-38`).
- Cadena: el siguiente bloque en la dirección de **`facing`** del actual
  solo se encadena si hay `getBlockId`, sigue siendo `bloque-comandos` en
  modo `chain` con texto, y `depth < 8` (`commandblock.js:19,352-366`); sin
  `getBlockId` no hay cadena inventada.
- **Presupuesto global: 8 comandos por tick compartido** por todas las
  cadenas (`MAX_COMMANDS_PER_TICK = 8`, `commandblock.js:18,192-195`).
  Al agotarse, el bloque guarda el error en su estado en vez de ejecutar.
- **Conditional**: solo se salta con un predecesor que falló
  (`prevOk === false` explícito). Un bloque inicial (depth 0, sin
  predecesor) ejecuta aunque sea conditional: es el eslabón inicial,
  fijado y documentado en `commandblock.js:287-296`.
- **Triggers por señal**: `signal-level` (mientras haya potencia
  adyacente > 0) y `signal-edge` (flanco ascendente, leído con
  `circuits.roseSince` para no perder pulsos de 1 tick entre relojes;
  `shell/command-block.js:512-565`). Un bloque recién armado con
  `signal-edge` no se dispara por un flanco histórico ya pasado.
- **Salida de señal**: tras un éxito, la shell avisa a
  `circuits.noteCommandSuccess` y el bloque entrega **15 durante un tick**
  por su puerto virtual trasero (`commandblock.js:339-341`;
  `shell/circuits.js:1078`). Un bloque no puede armar la confirmación
  global del jugador (`blockOrigin:true`, `commandblock.js:317-320`).
- El texto se recorta a 256 caracteres al configurar (`commandblock.js:49,137-138`)
  y al cargar.
- Persistencia por mundo en `mcp.world.cmdblocks.<id>` (v2 vía
  `storage.js`; el mundo `debug` es efímero), y el estado se purga si el
  bloque deja de ser `bloque-comandos` (`shell/command-block.js:9,137`).
- Abrir su UI (con selectores en su propio panel) consume el clic derecho
  sin colocar un bloque.

## Confirmaciones: resumen exacto

Piden `/confirm` (o se descartan con `/cancel`): `/set`, `/setblock`,
`/tp` y `/reset` siempre; `/fill` solo cuando el volumen toca bedrock;
`/mod enable|disable`. Todo lo demás se ejecuta al momento. La petición
queda en una única ranura: emitir otra orden con confirmación reemplaza a
la pendiente avisando (`commands.js:460-469`).
