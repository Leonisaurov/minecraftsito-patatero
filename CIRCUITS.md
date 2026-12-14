# CIRCUITS — Señales, lógica y bloques de comandos

Guía de jugador de la ingeniería eléctrica de Minecraftsito Patatero
(Etapa IV). La referencia corta de comandos está en `COMMANDS.md`; la API
para mods, en `MOD_API.md` (§ Ingeniería); la visión general y las
combinaciones con transporte y máquinas, en `AUTOMATION.md`.

Puedes practicar sin riesgo en los mundos efímeros `game.html?world=demo-puerta`,
`demo-logica`, `demo-contador` y `demo-programable` (no se guardan).

## La idea en una frase

Las señales son números enteros de **0 a 15**. Una palanca encendida da 15,
un cable la lleva perdiendo 1 por cada tesela de cable, y los componentes
leen y producen esos niveles. Todo se evalúa en un **tick lógico de
100 ms** (`assets/js/game/signals.js:31-34`, aplicado por el host en
`assets/js/shell/circuits.js:5-6,789`).

Límites duros (declarados, no orientativos):

- **Presupuesto: 1500 evaluaciones por tick.** Lo que no cabe se difiere
  al tick siguiente, en orden determinista (`circuits.js:789`).
- **Radio activo ≤ 64 teselas** (Chebyshev) desde el jugador: fuera de ese
  radio un nodo está suspendido y **no hay producción offline nueva** para
  circuitos (`circuits.js:17,268`). Al acercarte, vuelve a evaluar.
- **Tope de 20000 nodos** por mundo; al alcanzarlo se avisa una vez y no se
  crean más (`circuits.js:20,454-457`).

La combinación de entradas de un mismo puerto es el **máximo** de lo que
llega (`signals.js:12`). Las puertas analógicas conservan las tablas
booleanas: AND = mínimo, OR = máximo, XOR = distinto ⇒ máximo si no 0,
NOT = 15 − entrada (`signals.js:27-28`).

## Facing y puertos

Los componentes orientables tienen un frente. El facing numérico es
**0 este, 1 sur, 2 oeste, 3 norte** (`signals.js:18-21,37-38`; ojo: en este
mundo `+y` es hacia arriba, así que sur = `(0,-1)` y norte = `(0,+1)`).
Los puertos se definen con facing este —`front (+1,0)`, `back (−1,0)`,
`left (0,+1)`, `right (0,-1)`— y se rotan con el facing
(`signals.js:19-21,58-70`).

Salidas simétricas documentadas (salen por los cuatro lados): palanca,
botón, placa, fuente de señal y todos los sensores (`signals.js:22-25`).
El comparador es la excepción: entra por `front`/`side` y **sale por
back** (`signals.js:591-598`). El bloque de comandos usa un puerto virtual
trasero (ver § Bloques de comandos).

Con la **llave** en la mano, el clic interactúa para rotar/configurar en
vez de abrir menús: rota el facing y cicla los cables
`cable → cable-h → cable-v → cable-x` (`shell/mechanisms.js:38,655-676,812-819`).
Sin llave, el clic sobre ciertos bloques abre su panel como siempre.

## Cables y el truco de `cable-x`

| Bloque | Qué hace |
|---|---|
| `cable` | Canal único `all` a los 4 lados (`signals.js:380-383`). |
| `cable-h` | Solo este–oeste, canal `h` (`signals.js:385-388`). |
| `cable-v` | Solo norte–sur, canal `v` (`signals.js:390-393`). |
| `cable-x` | **Dos canales aislados (`h` y `v`) en la misma tesela**: los nodos son `(x,y,'h')` y `(x,y,'v')` (`signals.js:395-402`). |

Atenuación: un cable que recibe de **otro cable del mismo canal** vale el
máximo de sus vecinos menos 1 (mínimo 0); entrar en un cable **desde una
fuente no atenúa**. En cadena de cables pierdes 1 por tesela
(`signals.js:13-15`).

Lecturas para quien programe o depure (fachada `__game.shell.circuits`,
`circuits.js:1346-1362`):

- `powerAt(x,y)` = nivel del nodo **en esa tesela** (0 si no hay nodo).
- `levelAt(x,y[,canal])` = igual; con canal concreto, el nivel de ese
  canal (`circuits.js:840-870`).
- `powerInto(x,y)` = lo que las teselas vecinas **entregan hacia** ésta,
  respetando puertos y canales (`circuits.js:845-852,873-889`). Es la
  lectura correcta para «¿llega señal a esta puerta?» cuando la puerta no
  es un nodo de señal (p. ej. una tolva parada por señal).
- `roseSince(x,y,tick)` = true si algún nodo registró un flanco ascendente
  0→>0 (`riseTick`) después de ese tick lógico (`circuits.js:852-855,890-898`).
  Existe para que el disparo `signal-edge` no pierda pulsos de 1 tick entre
  dos relojes distintos (el de circuits y el de la shell del bloque).

## Componentes core

Definidos en `assets/js/game/signals.js:378-607` (26 defs: 19 componentes +
7 sensores), registrados vía `api.registerSignalComponent`
(`signals.js:612-619`; `mods/api.js:1002-1073`).

| Componente | Tipo | Comportamiento (verificado) |
|---|---|---|
| `palanca` | fuente | Interactuar alterna. 15 o 0 por los 4 lados (`signals.js:404-409`). |
| `fuente-senal` | fuente | Siempre 15 (`signals.js:444-447`). |
| `boton` | fuente | Pulso de **10 ticks** al interactuar: activo en tick+1…tick+10 y se apaga solo con `wakeAt` (`signals.js:411-424`). |
| `placa-presion` | sensor | 15 si jugador/entidad sobre su tesela (`signals.js:426-442`). |
| `lampara-senal` | actuador | Refleja en su estado la potencia recibida (máx. de las 4 entradas); no produce salida (`signals.js:452-461`). |
| `temporizador` | puerta | **Onda cuadrada**, periodo 2..16 ticks (interactuar cicla; defecto 4). ON durante `ceil(periodo/2)` ticks de cada periodo; se reevalúa cada tick (`signals.js:496-516`). |
| `repetidor` | puerta | Retardo **1..4 ticks** (interactuar cicla; defecto 1) + **diodo**: solo lee su puerto trasero, nunca de frente (`signals.js:463-489`). |
| `detector-flanco` | puerta | Pulso de **1 tick** ante flanco ascendente 0→>0 (`signals.js:518-533`). |
| `compuerta-and` | puerta | `out = min(a, b)` (`signals.js:535-538`). Entradas `a` trasera, `b` izquierda en el marco este (`portsIn`). |
| `compuerta-or` | puerta | `out = max(a, b)` (`signals.js:540-543`). |
| `compuerta-xor` | puerta | `out = a≠b ? max(a,b) : 0` (`signals.js:545-552`). |
| `inversor` | puerta | `out = 15 − a`; lee solo el puerto trasero (`signals.js:491-494`). |
| `memoria-sr` | puerta | Set (trasero) tiene prioridad sobre reset (izquierdo) si ambos llegan el mismo tick; salida 15/0 (`signals.js:554-565`). |
| `contador` | puerta | Cada flanco ascendente de `clk` suma 1; `out = valor mod 16`; `rst>0` pone a 0 y tiene prioridad sobre el flanco de ese tick. Interactuar resetea (`signals.js:567-589`). |
| `comparador` | puerta | `out = front>=side ? front : 0`, con salida por **back** (`signals.js:591-599`). |

Las puertas AND/OR/XOR/NOT/repetidor/detector leen puertos orientados:
en el marco este (los demás facing rotan todo) AND/OR/XOR toman `a` por
detrás `(−1,0)` y `b` por la izquierda `(0,+1)`; `front` de salida es
`(+1,0)` (`signals.js:535-552`).

### Taller práctico 1: puerta automática

La demo `demo-puerta` ya lo trae montado (`shell/demo-worlds.js:94`). Para
hacerlo tú: `placa-presion` → (cables) puerta a dos teselas. La placa da
15 al pisarla; la puerta está abierta si `manualOpen || potencia>0`
(`shell/mechanisms.js:19,400`), y no cierra con un ocupante encima
(§18 del contrato; `mechanisms.js:390-395`). Sin ocupante y sin señal,
vuelve a `puerta`.

### Taller práctico 2: reloj con temporizador

Un `temporizador` con periodo 2 parpadea 15/0/15/0 cada tick: es el reloj
más simple. Con periodo 16 tienes 8 ticks encendido y 8 apagado
(`signals.js:511-514`). Súmale un `contador` (flanco ↑ suma) y un
`comparador` para decir «cuando la cuenta llegue a N»: compara `front`
(contador) con `side` (un cable de fuente atenuado o una palanca·…) y
reacciona solo si `front >= side`.

### Taller práctico 3: AND + persistencia (memoria SR)

Dos placas en dos puertas distintas no deberían abrir la misma compuerta
hasta pisar ambas: entra una placa por `a` y la otra por `b` de una
`compuerta-and` orientada hacia tu puerta. Si quieres que la puerta
permanezca abierta tras soltar, usa `memoria-sr`: set con la primera
placa, reset con la segunda (o con un botón que dé el pulso de reset).
Recuerda la prioridad: si set y reset llegan el mismo tick, **gana set**
(`signals.js:557-563`).

## Sensores

Todos salen por los 4 lados, leen el entorno de forma defensiva (si el
proveedor falta o lanza, la lectura es **0 honesto**, `signals.js:122-130`)
y tienen `pollEvery ≥ 2` ticks: jugador/criatura/luz/hora cada 2;
cultivo/inventario/horno cada 4 (`signals.js:202,223,252,264,276,309,333`).
Los sensores de mods declaran también `pollEvery`, clampeado a ≥2, o 4 por
defecto si omiten el campo (`mods/api.js:1044-1054`).

| Sensor | Salida | Notas |
|---|---|---|
| `sensor-jugador` | 15·(r+1−d)/(r+1) redondeado, d = distancia Chebyshev | Radio 1..5 (interactuar cicla; defecto 3). Sin posición ⇒ 0 (`signals.js:198-217`). |
| `sensor-criatura` | Recuento de criaturas vivas en el radio, capado a 15 | Radio 1..5, defecto 3 (`signals.js:219-246`). |
| `sensor-luz` | Nivel de luz 0..15 | Desde `lightAt`/`levelAt` del entorno; sin proveedor estima por la hora del ciclo (`signals.js:248-258,175-182`). |
| `sensor-hora` | `floor(fase·16)` (0..15) | La fase es fracción del ciclo diario (`timePhase` 0..1 o ticks 0..24000) (`signals.js:260-270,154-165`). |
| `sensor-cultivo` | 15 si algún cultivo maduro es vecino (incluida su tesela) | Etapas finales del registro de cultivos (`signals.js:272-303`). |
| `sensor-inventario` | Nivel `measureAt` de su tesela o del mejor vecino | **Sin `measureAt` ⇒ 0** (`signals.js:305-327`). La medida de un contenedor es su llenado sobre el total de ranuras (§ Integración IV). |
| `sensor-horno` | Cocinando ⇒ `round(progreso·15)` (mín. 1); si no, ardiendo ⇒ 15; si no, producto listo ⇒ 7; si no, 0 | Tabla fija prioritaria: cocinar va primero aunque también arda (`signals.js:329-373`). |

## Bloques de comandos v2 y cadenas

Estado por coordenada: `{facing, trigger:'auto'|'manual'|'signal-edge'|'signal-level', conditional}`
(+ `mode`, `text`, `lastResult`, `runCount`) (`game/commandblock.js:9-14,44-59`).
Persistencia en `mcp.world.cmdblocks.<id>` v2 (`shell/command-block.js:9,137`).

- **Migración v1**: un estado viejo sin esos campos equivale a facing
  `east`, trigger `auto` si `mode=repeat` y `manual` si no, `conditional`
  false — comportamiento previo exacto, cadena en `+x`
  (`commandblock.js:11-13,34-38`).
- **Cadena**: el bloque actual encadena al vecino `bloque-comandos` en
  modo `chain` situado en su `facing`, con `depth < 8`
  (`commandblock.js:19,352-366`). El presupuesto es **global**: 8 comandos
  por tick compartido entre todas las cadenas (`commandblock.js:18,192-195,302-308`).
- **Conditional**: solo bloquea con `prevOk === false` explícito (hubo
  predecesor y falló). Un bloque **inicial** (depth 0, sin predecesor)
  ejecuta aunque sea conditional: es el eslabón inicial, documentado en
  el propio código (`commandblock.js:266-269,287-296`).
- **Modos**: `impulse` (al ejecutarlo desde su panel/signa), `repeat`
  (cada 2000 ms si el trigger derivado es `auto`, `commandblock.js:373-382`),
  `chain` (solo entra como eslabón siguiente).
- **Salida de señal**: puerto virtual trasero. Tras una ejecución con
  éxito, la shell avisa a `circuits.noteCommandSuccess` y el nodo virtual
  entrega **15 durante un tick** (`commandblock.js:339-341`;
  `shell/command-block.js:19,131`; `shell/circuits.js:28-31,1078-1093`).
  Es una señal de «esto acaba de salir bien», ideal para encadenar una
  lámpara o un pistón de aviso.
- **Disparo por señal** (`signal-level` / `signal-edge`): la shell lee la
  potencia adyacente (`powerAt` de las vecinas, `command-block.js:512-518`)
  y, para el flanco, `roseSince` con su último tick visto — así un pulso
  de 1 tick no se pierde aunque los dos relojes no coincidan
  (`command-block.js:20-21,555-565`). Al armar un bloque `signal-edge` no
  se ejecuta por un flanco histórico («sin ejecución fantasma»,
  `commandblock.js` vía corrección `04d299a`; sonda en
  `tests/browser/consolidation/circuits-probe.mjs:632-647`).
- **Selectores**: el panel del bloque ofrece selectores en su propia UI
  (campo de texto del comando, igual que la consola). Sin `eval` en ningún
  punto: el texto se ejecuta solo por el registro central de comandos
  (`commandblock.js:7,312-320`, con `blockOrigin:true` para que un bloque
  no pueda armar la confirmación global del jugador).
- Texto recortado a 256 caracteres (`commandblock.js:49,137-138`).

Comandos que hacen útil lo anterior: `/scoreboard`, `/tag`, `/testfor` y
`/execute if|unless …` — sintaxis y límites reales en `COMMANDS.md`
§ Etapa IV. La demo completa está en `?world=demo-programable`
(`demo-worlds.js:169`).

## Inspección (depurar circuitos)

La inspección dibuja, cuando está activa, los niveles de señal, flechas de
dirección y atascos sobre el mundo, y **apagada cuesta cero**
(`game/camera.js:298-310` solo entra en la rama si el flag está activo;
`shell/circuits.js:1094-1103,1119`).

> La inspección se activa en juego con el comando **`/inspect on|off`**
> (`shell/commands.js`, toggle sin argumento) o por la fachada pública
> `__game.shell.circuits.setInspect(true)`; el flag persiste en la clave
> de circuitos. La sonda la ejercita por el comando
> (`circuits-probe.mjs`, caso «comando /inspect»).

## Persistencia de circuitos

`mcp.world.circuits.<id>` v1 (`{nodes:{'x,y':{type,facing,state}}, inspect}`,
`circuits.js:11-12,273,300`), más las claves asociadas de la Etapa IV:
`mcp.world.scoreboard.<id>`, `mcp.world.auto.<id>`,
`mcp.world.machines.<id>`, `mcp.world.mech.<id>` y
`mcp.world.cmdblocks.<id>` (v2). Los mundos `debug` y `demo-*` son
efímeros y no persisten.

Los hosts se suscriben a `map.onSet` al instalarse y **no hidratan bloques
previos**: por eso las demos se instalan al final, tras
circuits/auto/machines (`shell/game-shell.js:352-355`).
