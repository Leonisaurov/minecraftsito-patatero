# QUALITY_V6 — Registro de calidad de la Etapa V.6

Registro vivo de hallazgos y correcciones de la etapa de consolidación.
Estados: `Detectado` → `Reproducido` → `En corrección` → `Corregido` →
`Pendiente de revisión` → `Verificado` (`Reabierto` si un crítico lo tumba).

Severidad: **P0** pérdida de datos / bloqueo / corrupción · **P1** defecto grave
de jugabilidad, funcionalidad o primera impresión · **P2** calidad, ergonomía o
presentación evidentes · **P3** refinamiento menor.

Base de la etapa: `7a2125b` (checkpoint `checkpoint-v5-7a2125b`).
Registro de la etapa anterior: `QUALITY_V5.md` (se conserva; sus pendientes se
arrastran aquí con ID nuevo y referencia cruzada).

---

## Resumen por estado

_(se completa al cierre)_

| Estado | Nº |
|---|---|
| Corregido y verificado con prueba | — |
| Corregido, pendiente de revisión independiente | — |
| Detectado / pendiente | — |

---

## Correcciones del orquestador

### Q-V6-001 — `agriculture-probe` corrompía al jugador y ocultaba fallos reales (P1, §3)
- **Síntoma**: en CI la suite fallaba en cascada (`minar hierro-mineral profundo`,
  `horno: hierro-crudo → lingote`, `mesa: pico-hierro`, `durabilidad`, `recarga`)
  y la entrega V.5 lo atribuyó a «flakiness de arnés por tiempo de espera».
- **Reproducido** (local, 1 ejecución): `DIAG objetivo undefined,undefined fuera de
  alcance: jugador acercado a null` seguido de `DIAG escalera: rendido` y
  `DIAG pilar N: placed="timeout"`.
- **Causa**: el bucle de escalera llamaba `mineTile(bodyTile)` con `bodyTile =
  {tx, ty, id}` (sin `x`/`y`). `__tileScreen(NaN, NaN)` devolvía `{NaN, NaN}` y la
  corrección de alcance del arnés hacía `player.position.x = NaN`: el personaje
  quedaba corrupto y todo lo posterior fallaba por arrastre. `progression.mjs`
  tenía el mismo patrón (ahí sólo lanzaba una excepción capturada, por eso pasaba
  casi siempre).
- **Corrección**: `mouseTile` valida coordenadas finitas y falla con mensaje claro;
  la corrección de alcance ignora `dx` no finito; las dos llamadas pasan
  `{x, y}`. El resto de la cadena (escalera de 1 tesela, pilares) se aborda en
  Q-V6-002.
- **Prueba**: `tests/browser/consolidation/agriculture-probe.mjs` (ver §3 del
  informe de cierre para las repeticiones).
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: frente A.

### Q-V6-002 — Escalera de excavación de 1 tesela: el techo bloquea al jugador (P1, §3)
- **Síntoma**: tras corregir Q-V6-001, la sonda seguía sin llegar a 3 de hierro.
- **Reproducido**: la escalera baja 5 pasos y en el sexto el jugador no avanza
  (`DIAG escalera: rendido`): el túnel deja 1 tesela de alto y el cuerpo mide ~1.8.
- **Causa**: el arnés excavaba una escalera de 1 de alto y sólo limpiaba el hueco
  una vez. Un jugador real cava 2 de alto.
- **Corrección**: (frente A) escalera de 2 teselas, avance verificado por estado y
  bucle que no se rinde mientras queden menas alcanzables.
- **Estado**: En corrección. **Responsable**: frente A.

### Q-V6-003 — «Exportar» e «Importar» del menú no hacían nada (P1, §19)
- **Reproducido**: `main.js` llamaba `shell.exportWorld(id)` y **descartaba** la
  cadena JSON devuelta (sin descarga, sin portapapeles, sin aviso), e
  `shell.importWorld('')` en cada fila de mundo, que siempre devuelve
  `{ok:false, error:'JSON inválido'}`. La funcionalidad existía sólo en el núcleo.
- **Corrección**: exportación real (descarga de `<nombre>.mcpworld.json` +
  portapapeles como respaldo + línea de estado) e importación por selector de
  archivo con resultado visible; el botón de importar es único, no uno por mundo.
- **Prueba**: `tests/persistence-v6.mjs` (15/15).
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

### Q-V6-004 — Importar un mundo en un perfil limpio era imposible (P1, §19)
- **Reproducido**: en un navegador sin mundos, `importWorld` devolvía
  `{ok:false, error:'registro de mundos no legible'}` porque la clave
  `mcp.worlds.v1` aún no existe. Es decir: **no se podía restaurar una copia en un
  navegador nuevo**, que es justo el caso de uso de la exportación.
- **Corrección**: registro ausente o vacío ⇒ estado vacío; registro corrupto o en
  versión futura sigue rechazándose sin sobrescribir.
- **Prueba**: `tests/persistence-v6.mjs` → «perfil limpio» + «import por interfaz».
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

### Q-V6-005 — Eliminar un mundo dejaba huérfanos todos sus datos (P2, §19)
- **Reproducido**: `worlds.remove()` sólo llamaba a `edits.clear(id)`; el resto de
  claves `mcp.world.<subsistema>.<id>` (supervivencia, inventario, hornos, cofres,
  mesas, circuitos, máquinas, entidades, habitantes, granjas, marcadores,
  asentamientos) quedaban para siempre. En la prueba: 19 claves tras borrar.
- **Corrección**: `purgeWorldData(id)` en `world-store.js`, invocado tras persistir
  el registro (si la escritura falla, no se borra nada).
- **Prueba**: `tests/persistence-v6.mjs` → «eliminar mundo: purga de TODOS sus datos».
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 1.

---

## Deudas arrastradas de V.5 (reabiertas con ID propio)

| V.5 | Descripción | Estado en V.6 |
|---|---|---|
| Q-V5-019 | No hay libro de recetas: fabricar es a ciegas | Q-V6-010 (frente E) |
| Q-V5-021 | `TextView` no re-parte el texto al redimensionar | Q-V6-011 (frente D) |
| Q-V5-022 | Flakiness residual del arnés | Q-V6-001/002 (frente A) |
| Q-V5-023 | Corazones y hambre diminutos en vertical | Q-V6-012 (frente D) |
| — | Zoom vertical: el mundo se veía muy alejado (documentado como «decisión de diseño» en V.5) | Q-V6-013 (frente D) |
| — | Composición de aldeas pendiente (`QUALITY_V5.md`, Q-V5-017) | Q-V6-014 (frente C) |
| — | `PERFORMANCE.md`/`ENTREGA_V5.md`: 596 ms era el FCP del splash, no el primer frame jugable | Q-V6-015 (orquestador) |
| — | Benchmarks de V.5 medidos con 5 frentes en paralelo: no concluyentes | Q-V6-016 (orquestador) |

_(IDs de los frentes A–E se añaden al integrar sus informes.)_
