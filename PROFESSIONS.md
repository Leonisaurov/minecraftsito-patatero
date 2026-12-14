# PROFESSIONS — Oficios, comercio y asentamientos (Etapa V)

## Registro de profesiones

`registerProfession({id, name?, workplaceKind?, activities?, activityFn?,
tools?, trades?, accessory?, texture?})` (andamiaje en `mods/api.js`).
Las seis vanilla se registran igual que las de un mod
(`registerVanillaProfessions()`, `game/professions.js`):

| Profesión | Puesto | Qué hace (con fuentes reales) |
|---|---|---|
| `vecino` | — | Vive en su casa, pasea y socializa; da encargos |
| `agricultor` | `granja` | Cosecha `trigo-4` **solo** en su granja asignada, replanta con semillas reales de su bolsa, deposita en el cofre del puesto |
| `minero` | `mina` | Pica mena/piedra **solo** en su zona registrada, con progreso por tesela |
| `herrero` | `taller` | Funde en el horno asignado (mineral+combustible reales) y fabrica con recetas reales (`pico-piedra`) |
| `comerciante` | `puesto` | Vende/compran con stock finito; repone desde su cofre |
| `transportista` | `almacen` | Mueve recursos entre contenedores asignados con `transferOnce` |

Regla de protección (verificada por crítico): sin puesto asignado de su
tipo, el habitante **no toca nada** — ni cosecha trigo del jugador, ni pica
su piedra. Las reservas de tarea (`task:<kind>:<x>,<y>`) impiden que dos
habitantes reclamen la misma tesela/recurso; reservar no consume.

## Comercio (`shell/economy.js`, `ui/TradeView.js`)

Trueque **atómico** por ofertas `{give, take, stock, maxStock}`: se simula
ambos lados antes de mover, se mueve con `transferOnce` y se revierte en
orden inverso si algo falla; el stock solo baja tras el éxito. Sin
materiales no se consume nada; sin stock no se entrega nada; con la bolsa
llena no se pierde la operación. La interfaz usa ranuras con iconos reales
y la bolsa del jugador enlazada a `inventory.revision` (ratón y táctil).

**La ficha** es la moneda-token patatera: solo existe vía trueque o los
almacenes generados (sin receta de fabricación). Precios vanilla (sin
ningún ciclo ida+vuelta rentable; lo verifica el probe por grafo):

- Venden los habitantes: `trigo-4×8 → ficha×1` (agricultor/comerciante),
  `papa×6 → ficha×1`, `empanadilla×1 → ficha×2`, `carbon-mineral×3 → ficha×1`,
  `cobre-crudo×2 → ficha×1`, `cobre-mineral×2 → ficha×1` (herrero).
- Compran al habitante: `ficha×4 → empanadillas`, `ficha×2 → trigo-4×4`,
  `ficha×1 → papa×3`, `ficha×3 → antorcha×2`, `ficha×5 → pico-piedra`.

Las existencias viven en `data.npc.tradeStock` + la bolsa física del NPC:
un trueque exige tener las pilas `take` encima; `restock` las retira del
cofre asignado (puesto/almacén/taller). Si el rollback de un `restock`
falla a medias, lo no devuelto va al buffer de tránsito observable
(`auto.transit()/transitOrphans()`), nunca se duplica en silencio.

## Encargos

Un encargo activo por habitante (`registerQuest`): aceptar desde el
diálogo, entregar materiales = trueque atómico `deliver → reward`, cobrable
**una sola vez** (estado `active→done`, cooldown en `data.npc.quest`).

## Asentamientos y viviendas (`shell/settlements.js`)

Cada asentamiento registra hogares (ancla + cama opcional; capacidad = nº
de camas o 1), lugares de trabajo por tipo (`granja, mina, taller, puesto,
almacen` — `registerWorkplace`) y sus habitantes. Puedes crearlos tú:

- Coloca una **cama**: se registra como hogar potencial (en el asentamiento
  a <48 teselas o «sin asignar»).
- `/hogar` — registra la cama apuntada en el asentamiento más cercano
  (o crea «Hogar independiente»).
- `/trabajo <tipo>` — registra el bloque apuntado (mesa/horno/cofre/
  fábrica/granja…) como lugar de trabajo de ese tipo.

Las aldeas generadas (`STRUCTURES.md`) nacen con hogares, puestos y
habitantes ya asignados. Persistencia: `mcp.world.settlements.<id>` v1
(`debug`/`demo-*` efímeros). Los habitantes solo modifican bloques dentro
de sus zonas autorizadas — tus construcciones están protegidas.

## Integración con automatización (Etapa IV)

Los mismos adaptadores de contenedores sirven para el comercio, el
transporte y las profesiones: un agricultor deposita en un cofre conectado
a una tolva/clasificador; un herrero consume de un almacén automático; las
`puerta`/`puerta-abierta` se atraviesan (y la abierta ya es atravesable en
física); el sensor de criaturas cuenta también habitantes. Los mods pueden
registrar profesiones, actividades, trueques y encargos con las mismas
APIs públicas — ver el mod `civilizacion-demo` (apicultor patatero).
