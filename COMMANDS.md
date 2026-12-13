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
| `/execute` | `/execute run <comando…>` · `/execute at <x> <y> run <comando…>` | Ejecuta otro comando por el registro central; con `at`, los `~N` del comando interno parten de esa coordenada (`commands.js:754-781`). | No (salvo la del comando interno) |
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

- **Subcomandos extra de `/execute`** (`as`, `positioned`, `rotated`,
  `if`/`unless`, `store`, etc.): la implementación solo acepta `run` y
  `at … run`; cualquier otra cosa devuelve el mensaje de uso.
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
- `/execute`: `run` y `at`.
- `/mod`: `list/enable/disable` y los ids del loader.
- `/world`: ids de mundos guardados (aunque la ejecución informa del actual).
- `/summon` y `/effect` completan por sus propios metadatos (`entity` en el
  argumento 0; `effect` y `selector` en `/effect`).

## Bloques de comandos (ejecución sin jugador)

El bloque `bloque-comandos` (lógica pura en `assets/js/game/commandblock.js`,
UI+persistencia en `assets/js/shell/command-block.js`) ejecuta su texto por
el mismo registro central con `ctx.source` = su propia coordenada, así que
los `~N` parten del bloque:

- Modos: `impulse` (al ejecutarlo), `repeat` (cada 2000 ms,
  `commandblock.js:13,265-270`) y `chain` (entra en cadena).
- Cadena: el siguiente bloque en `+x` solo se encadena si hay `getBlockId`
  y sigue siendo un `bloque-comandos` en modo `chain` con texto; sin
  `getBlockId` no hay cadena inventada (`commandblock.js:243-259`).
- **Presupuesto global: 8 comandos por tick** (`MAX_COMMANDS_PER_TICK`,
  `commandblock.js:11`; índice de cadena máximo 8, `commandblock.js:12`).
  Al agotarse, el bloque guarda el error en su estado en vez de ejecutar.
- El texto se recorta a 256 caracteres al configurar (`commandblock.js:73-83`)
  y al cargar (`command-block.js:111`).
- Persistencia por mundo en `mcp.world.cmdblocks.<id>` (v1 vía
  `storage.js`; el mundo `debug` es efímero), y el estado se purga si el
  bloque deja de ser `bloque-comandos` (`command-block.js:3-12,87-119`).
- Abrir su UI consume el clic derecho sin colocar un bloque
  (`command-block.js:5-7`).

## Confirmaciones: resumen exacto

Piden `/confirm` (o se descartan con `/cancel`): `/set`, `/setblock`,
`/tp` y `/reset` siempre; `/fill` solo cuando el volumen toca bedrock;
`/mod enable|disable`. Todo lo demás se ejecuta al momento. La petición
queda en una única ranura: emitir otra orden con confirmación reemplaza a
la pendiente avisando (`commands.js:460-469`).
