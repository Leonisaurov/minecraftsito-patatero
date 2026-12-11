# Auditoría R6 — minecraftsito-patatero (descubrimiento profundo, solo lectura)

**20 frentes nuevos** (R6-A..R6-T), sin solapar con R1-R5. Todos los hallazgos son confirmados/probables/inciertos con evidencia `archivo:línea`. Ningún archivo del repo modificado. Consolidado completo en los reportes de subagentes (sesiones R6). Este archivo es el resumen por frente.

## R6-A — Entity applyForce/friction (17)
R6A-01 salto bloqueado al coronar (Media), R6A-02 horizontal anulado (Media), R6A-03 /tp stale (Media), R6A-04 stepUsed persiste (Media-Baja), R6A-05 ref null desactiva límite (Media-Baja), R6A-06 escaneo row-major (Baja-Media), R6A-07 ceil dt (Baja), R6A-08 snap vertical (Baja), R6A-09 fricción aire (Baja diseño), R6A-10 clamp antes fricción (Baja), R6A-11 applyForce sin validar (Baja), R6A-12 dt negativo (Baja), R6A-13 delta=0 (Info/Baja), R6A-14 jumpStartY desfase (Baja), R6A-15 aceleración persiste (Baja/Incierto), R6A-16 terminal vs SPEED (Info), R6A-17 Entity base no apta (Info).

## R6-B — World respawn/flatSpawn (7)
R6B-1 limpieza completa (OK), R6B-2 cámara no snap inicial compensado, R6B-3 flatSpawn solo planitud (Baja), R6B-4 spawnPoint fallback mínimo (Baja), R6B-5 /tp no limpia estado (Alta), R6B-6 /reset no respawnea (Media), R6B-7 guardia solo vertical (Media).

## R6-C — Camera follow/draw (7)
R6C-01 marcos mixtos (Media), R6C-02 ataque frame anterior (Media-baja), R6C-03 dt clamp asimétrico (Baja), R6C-04 respawn snap inerte (Baja), R6C-05 fracción cámara negativa (Baja), R6C-06 map stale (INCIERTO Baja), R6C-07 selected_tile inicial (Baja).

## R6-D — Player hand/inventory (14)
R6D-01 hand init indirecta (Baja-Media), R6D-02 selectSlot sin validar rango (Baja-Media), R6D-03 syncHand stale tras swap (Media), R6D-04 no actualiza #selected_slot para crafting (Media), R6D-05 re-engancha sin pick/drop (Media), R6D-06 rama pick/drop muerta (Media), R6D-07 selectSlot sin syncHand (Media), R6D-08 creativo diverge (Media), R6D-09 furnace columna 9 (Media), R6D-10 takeOutput pierde items (Media), R6D-11 ATTACK no comprueba retorno (Media), R6D-12 repr_amount no refresca (Baja-Media), R6D-13 amount sin acotar (Baja), R6D-14 insertInput extrae de crafting (Media).

## R6-E — Map generation (4)
R6E-01 generatorName vs generatorKey (Media), R6E-02 ctx.registry inconsistente (Alta), R6E-03 generate acepta cualquier valor (Baja), R6E-04 cambio caliente riesgo (Baja).

## R6-F — Alea PRNG (9)
ALEA-01..07 OK, ALEA-08 acoplamiento latente (Baja), ALEA-09 APIs no usadas (Baja).

## R6-G — Simplex noise (10)
SN-01 canónico (Info), SN-02 perm table OK (Info), SN-03 float64 paridad (Media), SN-04 fastFloor latente (Baja), SN-05 default Math.random (Baja), SN-06 3D/4D muerto (Info), SN-07 anisótropo cuevas/menas (Baja), SN-08 estratos horizontales (Info), SN-09 redondeo negativo (Baja), SN-10 fastFloor negativos OK (Info).

## R6-H — Cord/structs (6)
R6-H-01 claves no parseables (Media), R6-H-02 duplicación lógica (Media), R6-H-03 bedrock no parseable (Baja), R6-H-04 draw_struct muerto (Baja), R6-H-05 Cord dual (Baja), R6-H-06 índices separados (Info).

## R6-I — Blocks passable (4)
R6I-01 primitivos no sólidos (Med), R6I-02 PASSABLE privado (Med), R6I-03 colocación vs pasabilidad (Baja), R6I-04 override refutado (—).

## R6-J — Crafting process_recipe (10)
R6J-01 ancho receta NaN (Media-Alta), R6J-02 huecos no soportados (Baja), R6J-03 tabla sin validar (Baja), R6J-04 resultado por name (Media), R6J-05 recetas core precedencia (Baja), R6J-06 addRecipe sin validar (Baja), R6J-07 mod block undefined (Media), R6J-08 consumeCrafting no escala (Baja), R6J-09 refresh sobrescribe (Baja), R6J-10 rama single fragile (Baja).

## R6-K — Inventory add_item/give (6)
R6K-01 prioridad add_item (Media), R6K-02 give no usado (Media), R6K-03 pérdidas silenciosas (Alta), R6K-04 identidad sin fallback (Baja), R6K-05 solo 1 unidad (Baja), R6K-06 crafting aislado (Info).

## R6-L — Worlds create/rename/remove (8)
R6L-01 borrado sin confirm (Media), R6L-02 elimina delta antes de persistir (Media), R6L-03 URL stale crea mundo huérfano (Media), R6L-04 error silencioso crear (Baja), R6L-05 normaliza silenciosamente (Media), R6L-06 maxLength literal (Baja), R6L-07 doble escritura (Baja), R6L-08 doble envío incierto (Baja).

## R6-M — Edits attach/detach (7)
R6-M-01 generatedPairs clasifica array como Map (Media-Alta), R6-M-02 re-attach sobrescribe (Media), R6-M-03 logLine singleton (Baja), R6-M-04 detach contrato inconsistente (Baja), R6-M-05 /save no valida mundo (Baja), R6-M-06 reset no desmonta (Baja), R6-M-07 hydrate bedrock (Baja).

## R6-N — Commands parseCoord/resolveBlock (8)
R6N-01 parseCoord límites (Media), R6N-02 coordsFor base (Baja), R6N-03 resolveBlock no excluye air (Media), R6N-04 requireConfirm redundante (Media), R6N-05 slot único (Media), R6N-06 excepción pierde origen (Media), R6N-07 dos parseCoord (Baja), R6N-08 autocompletado vs resolución (Info).

## R6-O — Console open/close (5)
R6-O-01 ciclo Tab inalcanzable (Media), R6-O-02 IME composición (Media), R6-O-03 target ajeno (Baja), R6-O-04 doble recomputación (Baja), R6-O-05 estado residual (Baja).

## R6-P — Globals publish/lookup (10)
R6P-01 ownership acumulativo (Media), R6P-02 clearGlobals default EXTERNAL (Media), R6P-03 console delete stale (Media), R6P-04 __game.shell pendiente inalcanzable (Baja), R6P-05 publish no transaccional (Baja-Media), R6P-06 defineAlias captura accessor (Baja), R6P-07 EXTERNAL co-dueño permanente (Media), R6P-08 syncAlias side effects (Baja-Media), R6P-09 lecturas directas (Baja), R6P-10 clearGlobals owner desconocido (Baja).

## R6-Q — Mods api register/clear (4)
R6Q-01 clearMod emite generation a mitad (Media), R6Q-02 enable persiste antes de import (Media), R6Q-03 contrato comandos (Baja), R6Q-04 fail dedupe atribución (Baja).

## R6-R — Loader sortByDependencies (7)
R6-R-01 throw no capturado (Alta), R6-R-02 string split (Media), R6-R-03 dependencia ausente no bloquea (Media), R6-R-04 avisos atribuidos a core (Baja-Media), R6-R-05 majorVersion rechaza numéricos (Baja), R6-R-06 enable devuelve true sin import (Baja-Media), R6-R-07 ciclo carga orden inválido (Baja).

## R6-S — Assets bridge apply/revert (12)
R6S-01 fallback muerto (Media), R6S-02 colisión heredadas (Media), R6S-03 snapshot por referencia (Media), R6S-04 record incondicional (Baja-Media), R6S-05 initialTexture estático (Baja), R6S-06 decorate muta core (Baja), R6S-07 revert no tolera no configurables (Baja-Media), R6S-08 emit dispara revert+apply completo (Baja-Media), R6S-09 fallback stale (Baja), R6S-10 compartir gráfico (Info-Baja), R6S-11 revert no-op (Baja), R6S-12 applyAssets duplicado (Baja).

## R6-T — Image loadImage/cache (7)
R6T-01 gate solo una vez (Media), R6T-02 mod en caliente no esperado (Media), R6T-03 errores no rechazan (Baja), R6T-04 warning inalcanzable (Baja), R6T-05 cache sin limpieza (Baja), R6T-06 applyAssets duplicado (Info), R6T-07 ImageView tamaño 0 (Baja).

## Totales R6
~140 hallazgos adicionales. Concentración: (1) Entity/cámara/player (R6-A/C/D), (2) map generation deep (R6-E/F/G/H/I/J/K/L/M/N/O/P/Q/R/S/T), (3) inventory/crafting (R6-J/K), (4) worlds/edits/commands/console/globals (R6-L/M/N/O/P), (5) mods/api/loader/assets (R6-Q/R/S/T).

Archivo consolidado completo: reportes de subagentes R6 (sesiones correspondientes). Sin modificaciones al repo.
EOF
echo done