# Auditoría R3 — minecraftsito-patatero (descubrimiento profundo, solo lectura)

**20 frentes nuevos** (R3-A..R3-S), sin solapar con R1/R2. Todos los hallazgos son confirmados/probables/inciertos con evidencia `archivo:línea`. Ningún archivo del repo modificado. Consolidado completo en los reportes de subagentes (sesiones R3). Este archivo es el resumen por frente.

## R3-A — Flujo end-to-end place-save-reload (12)
R3A-01 tap derecho corto (Media-Alta), R3A-02 bedrock consume item (Media), R3A-03 /set falso éxito (Media), R3A-04 flush silencioso (Alta), R3A-05 dispose sin flush (Media), R3A-06 identidad (Media), R3A-07 mundo ausente (Media), R3A-08 hydrate y≤0 (Baja), R3A-09 sin persistencia (Alta), R3A-10 inventario no persiste (Media), R3A-11 hueco pre-attach (Media), R3A-12 claves robustas (negativo).

## R3-B — Estado inicial mundo nuevo (10)
R3B-01 secuencia coherente (Info), R3B-02 resolveWorld doble (Baja), R3B-03 escrituras redundantes (Baja), R3B-04 spawn coherente (Info), R3B-05 inventario inicial no vacío (Media), R3B-06 baseline precargado tras clearGenerated (Media), R3B-07 mundo nuevo sin delta (Info), R3B-08 Player camera null inicial (Baja incierto), R3B-09 primer frame (Info), R3B-10 wrap tardío (Info).

## R3-C — Creativo vs survival (8)
R3C-01 ausencia modo survival (Alta), R3C-02 ausencia salud/hambre (Alta), R3C-03 ausencia daño/muerte (Media), R3C-04 respawn por muerte ausente (Baja), R3C-05 inventario creativo único (Media), R3C-06 alimento sin consumo (Media), R3C-07 hooks supervivencia ausentes (Baja), R3C-08 alcance no documentado (Baja).

## R3-D — Consola historial persistencia (14)
H3D-01 global compartido (Info diseño), H3D-02 sin versionado (Media), H3D-03 saneamiento laxo (Baja-Media), H3D-04 límite solo cantidad (Baja), H3D-05 corrupción silenciosa (Baja-Media), H3D-06 cuota stale (Media), H3D-07 sin dedup (Baja), H3D-08 charset sin validar (Baja), H3D-09 doble instancia (Media), H3D-10 sin storage event (Media), H3D-11 comandos fallidos en historial (Info), H3D-12 índice desfasado (Baja), H3D-13 incierto localStorage (Baja), H3D-14 sin limpieza al borrar mundo (Info).

## R3-E — Settings touch persistencia (6)
R3E-01 esquema auto/on/off (Baja), R3E-02 corrupción/parcial (Media), R3E-03 override URL no persiste (Media), R3E-04 compartido entre mundos (Info), R3E-05 error silencioso UI (Baja), R3E-06 normalización en escritura (Baja).

## R3-F — Worlds storage schema (9)
R3F-01 setSeed no cleanWorld (Media), R3F-02 campos desconocidos perdidos (Media), R3F-03 exists vs get (Media), R3F-04 sin dedup (Baja-Media), R3F-05 createdAt inestable (Baja), R3F-06 corrupción sin aviso (Media), R3F-07 finite acepta 0/negativos (Baja), R3F-08 migración silenciosa (Baja), R3F-09 charset sin validar (Baja).

## R3-G — Edits storage schema (10)
R3G-01 sin migración (Media), R3G-02 límites no en lectura (Media-Alta), R3G-03 meta laxa (Baja-Media), R3G-04 mods sin aviso (Baja), R3G-05 count duplica claves (Media), R3G-06 corrupto sin clear (Baja), R3G-07 sin proveniencia (Baja-Media), R3G-08 meta opcional (Baja), R3G-09 stats diverge (Baja), R3G-10 savedAt no validado (Baja).

## R3-H — Mod state storage schema (6)
R3H-01 sin versionado (Media), R3H-02 validación mínima (Media), R3H-03 corrupción global (Alta), R3H-04 global no por mundo (Alta), R3H-05 sin migración (Media), R3H-06 cache por página (Media).

## R3-I — Asset generation tools (8)
R3I-01 crosshair no generado (Media), R3I-02 close-button huérfano (Baja), R3I-03 assets untracked (Alta), R3I-04 furnace-gui 9 cols (Media), R3I-05 solapamiento (Baja), R3I-06 graphics.js muerto (Baja), R3I-07 doc equivocada (Baja), R3I-08 favicon sin link (Info).

## R3-J — README accuracy (8)
R3J-01 Enter no interactúa (Media), R3J-02 clic "elige" impreciso (Baja-Media), R3J-03 omisión furnace-mod (Media), R3J-04 omisión F/Ctrl+E (Baja), R3J-05 og:image typo (Baja), R3J-06 incierto histórico (Baja), R3J-07 depends vs dependencias (Baja), R3J-08 addRecipe/addHook no nombrados (Baja).

## R3-K — AGENTS.md rules compliance (5)
R3K-01 /inventory comando (Media), R3K-02 teclado dueño fragmentado (Media), R3K-03 globals fuera de accessors (Baja), R3K-04 lecturas directas (Baja), R3K-05 consumo clic horno incierto (Baja).

## R3-L — HTML structure (8)
R3L-01 og:image rota (Media), R3L-02 favicon no referenciado (Baja), R3L-03 viewport zoom (Media), R3L-04 lang en (Baja), R3L-05 canvas sin fallback (Media), R3L-06 overflow:hide (Baja-Media), R3L-07 meta incompletos (Baja), R3L-08 noscript incierto (Baja).

## R3-M — CSS styles (14)
R3M-01 overflow:hide (Media), R3M-02 touch-action global (Media-baja), R3M-03 pseudo touch-action (Baja), R3M-04 scrollbar (Baja), R3M-05 safe-area (Media), R3M-06 zoom (Baja), R3M-07 z-index (Baja), R3M-08 body overflow (Baja-media), R3M-09 breakpoint (Baja), R3M-10 box-sizing (Baja), R3M-11 IE (Baja), R3M-12 meta (Baja), R3M-13 focus ring (Baja), R3M-14 will-change (Baja).

## R3-N — mods.json schema (9)
R3N-01 catálogo válido (Info), R3N-02 mods existen (Info), R3N-03 apiVersion compatible (Info), R3N-04 depends/loadAfter partido (Baja), R3N-05 enabled default coherente (Info), R3N-06 ruta laxa (Baja), R3N-07 enabled sin validar tipo (Media), R3N-08 depends sin validar tipo (Media), R3N-09 GUI ubicación (Baja).

## R3-O — test-mod (7)
R3O-01 generador roto (Media), R3O-02 inalcanzable (Media), R3O-03 descripción obsoleta (Baja), R3O-04 alias terminológico (Info), R3O-05 apiVersion (Info), R3O-06 bloque modsaludo inexistente (Info), R3O-07 re-enable ruidoso (Baja).

## R3-P — furnace-mod (8)
R3P-01 hotbar fila crafting (Alta), R3P-02 highlight (Media), R3P-03 9 vs 8 cols (Media), R3P-04 cleanup incompleto (Media), R3P-05 takeOutput pierde items (Media), R3P-06 timer reabrir (Baja), R3P-07 cook sin ingredientes (Baja), R3P-08 apertura sin distancia (Baja).

## R3-Q — tools scripts (4)
TQ-01 docs incompletas (Media), TQ-02 makedirs inconsistente (Baja), TQ-03 doc drift (Baja), TQ-04 pycache untracked (Baja).

## R3-R — assets images inventory (7)
R3R-01 close-button huérfano (Baja), R3R-02 gui-btn sin uso (Baja), R3R-03 variantes sin consumidor (Baja), R3R-04 og:image rota (Media), R3R-05 graphics.js legacy (Baja-Media), R3R-06 doc equivocada (Baja), R3R-07 crosshair no reproducible (Baja).

## R3-S — favicon/og:image (5)
R3S-01 og:image rota por typo accets (Alta), R3S-02 favicon no referenciado (Media), R3S-03 subdimensionada (Baja), R3S-04 meta incompletos (Baja), R3S-05 sin apple-touch-icon (Info).

## Totales R3
~160 hallazgos adicionales. Concentración: (1) storage schemas sin versionado/migración (R3-F/G/H), (2) asset generation no reproducible (R3-I/Q/R/S), (3) README/HTML/CSS (R3-J/K/L/M), (4) furnace-mod bugs (R3-P), (5) test-mod generador roto (R3-O), (6) flujo end-to-end pérdidas (R3-A), (7) estado inicial (R3-B), (8) creativo vs survival (R3-C), (9) consola historial (R3-D), (10) settings touch (R3-E), (11) mods.json schema (R3-N).

Archivo consolidado completo: reportes de subagentes R3 (sesiones correspondientes). Sin modificaciones al repo.
EOF
echo done