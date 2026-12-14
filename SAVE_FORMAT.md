# SAVE_FORMAT — Persistencia de Etapa V (auditoría)

Todo el estado vive en `localStorage` por claves versionadas
(`shell/storage.js`: clave ausente = v0, versión futura nunca se
sobrescribe, corrupción se respalda antes de escribir). Mundos `debug` y
`demo-*` son efímeros en todas las claves nuevas. No se introdujo
IndexedDB: el volumen de Etapa V (habitantes suspendidos, colocaciones,
marcadores, asentamientos) cabe en las claves por mundo existentes con
debounce + flush en `pagehide`/`visibilitychange`, y migrar el almacén
entero sin necesidad medida arriesgaba partidas antiguas.

## Claves nuevas de Etapa V

| Clave | Dueño | Forma |
|---|---|---|
| `mcp.world.entities.<id>` (v1, extendida) | `shell/entities.js` | `{entities, meta, inactive:{suspended, orphans}}` — las claves v1 viejas sin `inactive` cargan igual; las suspendidas/huérfanas conservan UID, posición, salud e inventario (`data` JSON) |
| `mcp.world.settlements.<id>` (v1) | `shell/settlements.js` | `{settlements:[{id,name,x,y,homes:[{x,y,bed,capacity,occupantUids}],workplaces:[{id,kind,x,y,radius,uid}],members}]}` |
| `mcp.world.structures.<id>` (v1) | `shell/structures.js` | `{placements:[{id,structId,rx,ry,x,y,seedStr,built,skipped,error,bbox,chests,lootPending,spawned,settlementId,name}]}` — incluye zombis a medias (se reanudan) y vetos permanentes |
| `mcp.world.markers.<id>` (v1) | `shell/exploration.js` | `{markers:[{id,kind,name,x,y,auto,sourceId}]}` |

El estado del habitante (profesión, hogar, puesto, inventario, `tradeStock`,
encargo, relaciones, necesidades) viaja dentro de `data.npc` en los
registros de entidades — una sola fuente de verdad por habitante, suspendido
o activo. Las reservas de tarea son **volátiles por diseño** (memoria; se
liberan al suspender, morir o cancelar) y no se serializan: reservar nunca
equivale a consumir.

## Garantías verificadas (sondas de Etapa V)

- UID estable al suspender/reactivar y al recuperar huérfanas de un mod
  desactivado (incluso tras guardar con el mod apagado y recargar).
- Desactivar un mod **nunca destruye** sus entidades: quedan huérfanas
  recuperables; reactivarlas no duplica.
- Colocaciones y botín idénticos tras recargar (sin re-tirar); los bloques
  de estructura persisten vía el delta de ediciones (origen `'mod'` + flush
  forzado tras construir).
- El terreno intacto sigue sin serializarse: solo el delta.

## Límites y pendiente honesto

- No hay cuota nueva medida en dispositivo: el crecimiento dominante son
  registros de habitante (pequeños) y el delta de bloques de aldeas.
- **Exportar/importar partidas como UI no se implementó en esta etapa**:
  la separación por mundo (`mcp.world.*.<id>` + `mcp.worlds.v1`) deja el
  camino preparado (un exportador futuro puede empaquetar esas claves con
  sus versiones), pero hoy no existe botón ni comando de exportación, y no
  se declara como hecho.
- La meta de tránsito de transferencias (`transferTransitMeta`, en memoria)
  se acota a 512 entradas; las pilas sin meta quedan observables vía
  `auto.transitOrphans()` (nunca se pierden en silencio, pero tampoco se
  entregan solas: su destino se olvidó al acotar).
