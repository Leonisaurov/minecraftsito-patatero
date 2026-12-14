# NPCS — Habitantes autónomos (Etapa V)

Los **patateros** son habitantes persistentes del mundo: caminan, trabajan,
comen, duermen en su casa, comercian y recuerdan su hogar, su oficio y al
jugador. No son decoración: se mueven con la física real del `EntityHost`,
producen solo desde bloques/contenedores reales y su inventario persiste.

## Categorías de entidad

El host (`game/entities.js`, `shell/entities.js`) distingue:

| Categoría | Dónde vive | Se serializa |
|---|---|---|
| **Activa** | `byUid` (tope 400 solo activas) | Sí, si `persistent !== false` |
| **Suspendida** | cola inactiva del host (región lejana) | Sí, en `inactive.suspended` |
| **Huérfana** | cola inactiva (tipo ausente: mod off) | Sí, en `inactive.orphans` |
| **Efímera** | activa con `persistent:false` | Nunca |
| **Natural** | activa, la retira el spawner a >48 tiles | Como efímera de facto |

API aditiva del host: `recordOf`, `suspend(uid)`, `activate(uid)`,
`orphanize(uid)`, `rehydrateOrphans()`, `inactiveLists()`,
`restoreInactive({suspended, orphans})`. Suspender/huerfanizar **no**
ejecuta `onDeath`. El UID numérico se conserva al suspender/reactivar y al
recuperar huérfanas; un `spawn` explícito con ese UID sin `data` hereda la
data (e inventario) de la inactiva — nunca se pisa, nunca se duplica.

Al desactivar un mod, sus entidades pasan a **huérfanas** (antes se
borraban): `shell/entities.js` las conserva, guarda, y al reactivar el mod
las rehidrata. Las claves viejas (v1 sin `inactive`) siguen cargando.

## El habitante (`data.npc`)

```js
{ species, profession, name, variant,
  home: {x,y}|null, workplace: {kind,x,y}|null, settlementId,
  needs: {hunger, sleep, safety} // 0..1, solo decaen en activas
  inventory: [{id, amount, durability?}],
  tradeStock: {tradeKey: n}, quest: null|{...},
  relations: {player: 0..1}, knownUids: [], routineSeed }
```

`__game.shell.npcs.spawnInhabitant({species, profession, name?, variant?,
x, y, home?, workplace?, settlementId?, inventory?, seed?, uid?})` crea la
instancia (nombre local determinista si no se da). Nota de contrato: los
campos de habitante van **arriba** (`profession`, `inventory`…);
`opts.data.npc` no se respeta tal cual (se regenera con `makeNpcData`).

## Navegación (`game/nav.js`)

A* acotado sobre celdas de pies (libres pies+cabeza, apoyo debajo o
escalera): paso lateral, subida de 1, caída ≤3, vertical por escalera.
`findPath(map, from, to, {maxNodes=4096, maxDrop=3})` → celdas o `null`.
El host cachea por `(desde>hacia@terrainVersion)` (LRU 256);
`terrainVersion` sube con cada `map.onSet`, incluido el aviso `'hydrate'`
de `deleteCord` (así `/reset` no deja rutas cacheadas viejas). El
seguimiento escribe `vx` hacia el waypoint y salta (`vy=8`) en subidas;
atascado 2,5 s → replanifica (máx. 2) → la actividad falla de forma
coherente (esperar/volver), nunca camina contra la pared para siempre y
**nunca teletransporta**.

Limitación honesta: la escalera se planifica pero la física de entidades
no trepa (el descenso/subida real usa peldaños); las puertas se planifican
según su estado (`puerta-abierta` es atravesable desde Etapa V).

## Rutinas, necesidades y cerebro

Decisión a 4 Hz escalonada por uid (mismo reloj que los animales). Orden:
peligro (hostil a <6 o daño reciente) → huir a casa · noche o sueño >0,85
→ dormir en casa · hambre >0,75 con comida → comer (consume 1 ítem real) ·
actividad de su profesión · por defecto vagar/socializar entre casa y
puesto. Cada habitante tiene desfase propio (`routineSeed`).

Las necesidades son **abstractas y amables**: el hambre no mata ni colapsa
la aldea si el jugador se aleja; sin comida el habitante sigue (busca vía
su profesión si puede). Una actividad o profesión que lanza excepción se
**degrada una vez** (queda marcada, cae a `esperar`/vecino) en vez de
relanzarse a 4 Hz. Fuera del radio activo el habitante se **suspende**
(>64 teselas y fuera de pantalla; vuelve a <48 con el mismo UID e
inventario). Sin producción offline.

Actividades core registradas: `esperar`, `vagar`, `ira`, `dormir`,
`comer`, `socializar` (`registerActivity`). Las profesiones eligen
`activityFn(ctx)` o una lista de actividades (`PROFESSIONS.md`).

## Diálogo

Clic derecho con el habitante a <3,5 teselas y el cursor sobre su tesela
abre el diálogo (`ui/DialogView.js`), sin consumir el clic para otro
bloque ni fugar input al mundo. El gancho es `npcs.onDialogRequest`
(asignable); las líneas salen de `registerDialogue` (una por profesión en
`shell/exploration.js`) o de un fallback con su estado real (nombre,
profesión, actividad, noche, hogar, encargo). Ver `CIVILIZATION.md`.
