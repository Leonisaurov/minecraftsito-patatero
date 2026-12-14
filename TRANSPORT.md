# TRANSPORT — Contenedores, tolvas y transporte de ítems

Guía de jugador del transporte automático de la Etapa IV. Para máquinas
que transforman (horno automático, fábrica, segadora, máquinas de mods),
ver `MACHINES.md`. Para señales que paran tolvas o leen llenados, ver
`CIRCUITS.md`.

## El contrato de contenedores (en breve)

Todo lo que guarda ítems —bolsa, cofre, horno, buffers internos de
tolva/conducto, buffers de máquina— se expone con la misma ficha: un
**stack** `{id, amount, durability, meta}` (`game/containers.js:62-87`)
y operaciones `slots/canInsert/insert/extract/totalOf` con el mismo
significado en todos sitios. Implementaciones reales:
`InventoryAdapter`, `ChestAdapter`, `FurnaceAdapter`, `BufferAdapter` y
`MachineAdapter` (`containers.js:202,333,384,507,641`).

La primitiva de movimiento es `transferOnce(src, dst, filter, amount)` y
es **atómica** (`containers.js:723`):

1. Simula el destino con `canInsert` **antes** de extraer; si no cabe lo
   pedido, no toca nada.
2. Extrae exactamente lo aceptado y lo inserta.
3. Si aun así faltara una parte, hay **rollback fiel al origen**: el
   resto vuelve al buffer del que salió vía `restore` (en una máquina,
   a su salida, no a su entrada) o `insert` (`containers.js:709-718,753-763`).
4. Como último recurso documentado, lo que ni así cupiera queda en
   `transferTransit`, un buffer observable, **nunca destruido**
   (`containers.js:700-706`). Con la simulación previa honesta ese camino
   es excepcional.

Un mod puede dar un adaptador a su propio bloque con
`registerContainerAdapter(blockId, factory)` (`mods/api.js:1135-1155`);
ver `MOD_API.md` § Ingeniería.

## Tolva

- Buffer interno de **5 ranuras** (`shell/auto.js:39`).
- Paso propio de **400 ms** (`TRANSPORT_SECONDS = 0.4`, `auto.js:44,555-558`):
  en cada paso extrae 1 ítem del contenedor **encima** de ella y empuja 1
  al contenedor de su `facing`.
- **Señal > 0 la para**: la lectura es `powerInto` de la tesela (lo que las
  vecinas entregan hacia ella, respetando puertos/canales), con fallback a
  `powerAt` (`auto.js:238-244,316-318`). Útil: una tolva bloqueada por una
  palanca deja de alimentarse sin tener que romperla.
- `facing` por defecto `south`; se rota con la llave o desde su panel
  (`auto.js:40,497-510`).
- Si el bloque se rompe, el contenido vuelve a la bolsa cuando cabe
  (rompe-seguro vía la costura de `player.js`; ver `MACHINES.md`).

## Conducto

- Tránsito de **1 stack** (1 ranura): mueve 1 ítem por paso hacia su
  `facing` (`auto.js:39,338-388`). No busca enemigos ni rutas globales:
  solo entrega a la tesela de enfrente.
- **TTL de 64 saltos**: la procedencia se cuenta salto a salto
  (`hops`, `auto.js:47,110,355`); al llegar a 64 el ítem **se detiene,
  visible**, en el conducto donde está. No se destruye ni se teletransporta:
  lo ves parado y puedes recogerlo.
- Anti-bucle: un conducto no devuelve el ítem a la tesela de la que acaba
  de llegar en el mismo facing de entrada (`lastFromKey`, `auto.js:354`).

## Clasificador

- Como el conducto (1 ranura de tránsito), con **filtro por id de hasta
  9** ids, fijado desde su panel (`auto.js:39,497-503`: `filterCount: 9`).
- Si el ítem en tránsito **está en el filtro**, sale por su `facing`.
- Si **no coincide**, sale por la **derecha de su facing**
  (`auto.js:349-351`): así separas en dos líneas sin bloques extra.

## Tutorial: almacén ordenado

La demo `?world=demo-almacen` (`shell/demo-worlds.js:128`) trae el montaje.
Para construir el tuyo:

1. Cofre destino alimentado por una **tolva** encima: la tolva sube 1 ítem
   cada 400 ms desde el contenedor superior (tu cofre de entrada, p. ej.)
   sin que toques nada.
2. Línea de **conductos** en fila hacia otro cofre: cada paso mueve 1 ítem
   a la siguiente tesela. Deja un espacio con aire al final: es donde el
   TTL de 64 te avisaría si hicieras un bucle cerrado.
3. Un **clasificador** antes del segundo cofre, con filtro `trigo-4`: el
   trigo entra en el cofre destino; el resto (semillas, herramientas) se
   desvía a su derecha, a una tolva que lo baje a un tercer cofre.
4. Prueba de parada: palanca + cable junto a la tolva de entrada ⇒ al
   superar 0 de señal (vía `powerInto`) la tolva se detiene y la línea
   deja de recibir. Quita la señal y el flujo se reanuda solo.

## Cobre: el material de la Etapa IV

- **Mena de cobre determinista** en franja media: 5–14 teselas bajo la
  superficie, capa propia de ruido (`game/map.js:157,525-533`). Solape
  declarado: si el ruido de cobre casa antes, **roba celdas que habrían
  sido hierro en profundidad 5–14** (`map.js:529`).
- Al minar `cobre-mineral` sueltas 1 `cobre-crudo` (`game/blocks.js:300-302`),
  fundible a **`lingote-cobre`** con la misma tabla core del horno, sin
  reglas nuevas (`game/furnace.js:52-53`).
- Recetas (tope del contrato: ningún componente básico cuesta más de
  2 lingotes de cobre ni más de 1 de hierro, `game/crafting.js:115-118`):
  - `cable` ×3 ← 2 `lingote-cobre` (`crafting.js:119-122`)
  - `tolva` ← `wood + lingote-hierro + wood` (`crafting.js:124-126`)
  - `conducto` ×2 ← 2 `cable` (`crafting.js:128-130`)
  - `clasificador` ← `lingote-cobre + cable` (`crafting.js:132-135`)

## Persistencia

Buffers y facing de tolvas/conductos/clasificadores/segadoras en
`mcp.world.auto.<id>` v1 (`auto.js:19,75`); máquinas en
`mcp.world.machines.<id>` (`machines.js:23,213`). El radio activo es
≤64 teselas del jugador, igual que en circuitos (`auto.js`/`machines.js:24,40`):
una fábrica a 100 teselas está suspendida, no trabajando a escondidas.
