# Auditoría R5 — minecraftsito-patatero (descubrimiento profundo, solo lectura)

**20 frentes nuevos** (R5-A..R5-T), sin solapar con R1-R4. Todos los hallazgos son confirmados/probables/inciertos con evidencia `archivo:línea`. Ningún archivo del repo modificado. Consolidado completo en los reportes de subagentes (sesiones R5). Este archivo es el resumen por frente.

## R5-A — World generation seed determinism (20)
R5A-01..11 OK (determinismo confirmado), R5A-12 reentrancia Media, R5A-13 API no determinista Baja, R5A-14 alea sin args Baja, R5A-15 fastFloor overflow Media, R5A-16 enmascara NaN Baja, R5A-17 orden no estable Baja, R5A-18 genCtx.seed stale Baja, R5A-19 verificación plataforma Baja, R5A-20 paridad Java incierta Alta.

## R5-B — Chunk eviction regeneration (6)
R5B-01 cords sobreviven eviction Info, R5B-02 regeneración idéntica Info, R5B-03 sticky-first-seen baseline Media-baja, R5B-04 baseline sin poda Baja, R5B-05 reentrancy #genCtx Media, R5B-06 baseline precargado Info.

## R5-C — Biome generation (8)
R5C-01..06 OK (determinismo, no chunks, ctx biome, round, setSeed, order), R5C-07 precedencia umbrales Baja diseño, R5C-08 mods no consumidos INCIERTO.

## R5-D — Height generation (5)
R5D-01 sin validación enmascara NaN Media, R5D-02 tope 32 inalcanzable Baja, R5D-03 redondeo no documentado Info, R5D-04 -0 alias Info, R5D-05 guarda undefined segura Info.

## R5-E — Tree generation (3)
R5E-1 determinismo OK, R5E-2 recursión izquierda sin cota Alta, R5E-3 dependencia de orden de lectura Media.

## R5-F — Deco generation (7)
R5F-01 determinismo OK, R5F-02 eviction OK, R5F-03 cache OK, R5F-04 pasabilidad OK, R5F-05 solo en h+1 OK, R5F-06 modulo negativo OK, R5F-07 árbol gana sobre deco Info.

## R5-G — Cave generation (4)
R5G-01 no existe caveAt Baja/Info, R5G-02 determinismo OK, R5G-03 rangos OK, R5G-04 NaN OK.

## R5-H — Ore generation (5)
R5H-1 determinismo OK, R5H-2 rango sin guarda inferior Baja, R5H-3 NaN no en ruta normal Info, R5H-4 fastFloor enmascara NaN Baja, R5H-5 degradación precisión en extremos Media.

## R5-I — Spawn point (5)
R5I-01 side-effect Media, R5I-02 cords dependencia Media, R5I-03 corridorClear pasables Media-Alta, R5I-04 desfase doc Baja, R5I-05 thrashing Baja.

## R5-J — Bedrock (4)
R5J-01 /set falso éxito Baja-Media, R5J-02 generate directo sobrescribe Baja latente, R5J-03 fallback hydrate Baja latente, R5J-04 state.edits stale Baja.

## R5-K — Generated entries (6)
R5K-01 solo residentes Media, R5K-02 baseline precargado Media, R5K-03 auto-curación Media residual, R5K-04 canonicidad claves Baja, R5K-05 save identidad Baja, R5K-06 reset sin reconstruir baseline Media.

## R5-L — Set map (4)
R5L-01 /set bedrock falso éxito Media, R5L-02 origin mod sin emisor Baja, R5L-03 draw_struct sin llamador Baja, R5L-04 generate no parseable Baja.

## R5-M — Get map (10)
R5M-01 get undefined para NaN Media-Alta, R5M-02 heightAt/biomeAt cachean NaN/Infinity Baja-Media, R5M-03 fastFloor aliasing en extremos Baja, R5M-04 contrato inconsistente Baja, R5M-05 chunkKey colapsa Infinity Baja, R5M-06 isBedrock false para NaN Baja, R5M-07 solid() reporta sólida Baja, R5M-08 selected_tile NaN ruta contaminación Media, R5M-09 redondeo mixto Baja, R5M-10 generatedEntries -0 normalización Info.

## R5-N — OnSet (8)
R5N-01 dispatch Info, R5N-02 bedrock guard Info, R5N-03 origin mod sin productor Media observación, R5N-04 encadenamiento Info, R5N-05 clasificación Info, R5N-06 doble encadenamiento Baja, R5N-07 coord forma Info, R5N-08 generated/edits separación Info.

## R5-O — Chunk key (6)
R5O-01 determinismo OK, R5O-02 LRU OK, R5O-03 regeneración OK, R5O-04 colisión latente Baja, R5O-05 this.chunks público Informativa, R5O-06 generatedEntries solo residentes Informativa/Incierta.

## R5-P — Cache aux (8)
R5P-01 sin stale OK, R5P-02 cross-invalidation Baja, R5P-03 undefined indistinguible Baja, R5P-04 clave inconsistente Baja, R5P-05 re-trabajo Baja, R5P-06 API asimétrica Info, R5P-07 edits precedencia Info, R5P-08 clear total Info.

## R5-Q — Generator (5)
R5Q-01 evento espurio provoca invalidez+respawn Alta, R5Q-02 sin cortocircuito Media, R5Q-03 sobinvalidación Baja, R5Q-04 doble invalidación arranque Baja, R5Q-05 ventana missed-event Info.

## R5-R — Seed (4)
R5-R-01 espacio 32 bits Baja, R5-R-02 seed deriva de id no nombre Baja/decisión, R5-R-03 setSeed conserva cords Baja/latente, R5-R-04 edits compara semilla Informativa.

## R5-S — Context (8)
R5C-01 reentrada Media-Alta, R5C-02 closure aliasing Media, R5C-03 seed obsoleto Baja, R5C-04 clearGenerated no resetea ctx Baja, R5C-05 NaN propagación Baja, R5C-06 height desfasado Baja, R5C-07 mutación generador Baja, R5C-08 ausencia #ctx Info.

## R5-T — Gen key (4)
GKD-01 generatorName inexistente en Map Media, GKD-02 mundo no restaura generador Alta, GKD-03 Map no rastrea genVersion Baja, GKD-04 APIs sin llamadores Media.

## Totales R5
~120 hallazgos adicionales. Concentración: (1) determinismo de generación verificado OK en múltiples frentes, (2) reentrancy de generate/context (R5-A/B/S), (3) NaN/Infinity en heightAt/get (R5-D/M), (4) baseline/state.baseline sin poda (R5-B/K), (5) generator identity no restaurada al cargar mundo (R5-T), (6) corridorClear pasables (R5-I), (7) recursión sin cota en árboles (R5-E).

Archivo consolidado completo: reportes de subagentes R5 (sesiones correspondientes). Sin modificaciones al repo.
EOF
echo done