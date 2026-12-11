# Auditoría R2 — minecraftsito-patatero (descubrimiento profundo, solo lectura)

**22 frentes nuevos** (R2-A..R2-V), sin solapar con R1. Todos los hallazgos son confirmados/probables/inciertos con evidencia `archivo:línea`. Ningún archivo del repo modificado. Consolidado completo en los reportes de subagentes (sesiones R2). Este archivo es el resumen por frente.

## R2-A — Hit-test real de UI (9)
HT-01 coords canvas vs CSS (Alta), HT-02 horno clic derecho frame (Alta), HT-03 MenuButton hover client vs canvas (Media), HT-04 ScrollView CSS coords (Media), HT-05 LinearLayout huecos pasan clic (Media), HT-06 vista GONE conserva screen_rect (Media), HT-07 View.click frágil (Media robustez), HT-08 transform no axis-aligned (Baja), HT-09 screen_rect stale tras resize (Baja).

## R2-B — Persistencia atomicidad (10)
R2B-01 sin storage event (Alta), R2B-02 last-writer-wins (Alta), R2B-03 quota imprecisa (Media), R2B-04 sin rollback (Alta), R2B-05 RMW no atómico (Media), R2B-06 JSON corrupto (Baja), R2B-07 sin migración (Media), R2B-08 bfcache sin pageshow (Media), R2B-09 race debounce//save (Media), R2B-10 re-attach manual (Baja).

## R2-C — Mods hot-swap (12)
C-01 enable sin import si desactivado (Alta), C-02 disable revierte antes de persistir (Alta), C-03 state.mods no actualiza (Media), C-04 hookFailures stale (Media), C-05 enable sin await (Media), C-06 doble import (Media), C-07 listeners acumulados (Media), C-08 bloque colocado se pierde (Alta), C-09 modsChanged nunca llamado (Media), C-10 respawn sin confirm (Media), C-11 aliases stale (Baja), C-12 biomas stale (Media).

## R2-D — Furnace timer (8)
J-09 timer continúa al reabrir (Media), J-10 descarta progreso (Media), J-11 cocina sin capacidad (Media), J-12 output sin tope (Media), J-13 registro tardío (Media), J-14 clic derecho frame (Media), J-15 desync hand (Media), J-16 limpieza incompleta (Media).

## R2-E — Physics altura pico escalón (6)
R2E-01 gravedad congelada (Media), R2E-02 salto en cima bloqueado (Media), R2E-03 límite un escalón (Baja), R2E-04 pico salto incierto (Baja), R2E-05 altura extra (Media), R2E-06 /tp stale (Alta).

## R2-F — A11y contraste/focus (10)
R2F-01 buttonText/button 3.94:1 (Media), R2F-02 textSoft falla (Media), R2F-03 foco 2.82:1 (Alta), R2F-04 focus order vacío (Alta), R2F-05 input consola tab stop (Alta), R2F-06 Tab sin trap (Media), R2F-07 sin skip/live (Media), R2F-08 joystick aria (Baja), R2F-09 sin reduced-motion (Baja), R2F-10 hudButton incierto (Baja).

## R2-G — Performance/GC (11)
L-10 Cord por celda draw (Media), L-11 coordParts por get (Media), L-12 set_text cada frame (Media), L-13 Cord por colisión (Media), L-14 acceleration.copy (Baja), L-15 syncScreenRect objeto (Baja), L-16 toString cada vista (Baja), L-17 overlay invisible update (Baja), L-18 resize redundante (Baja), L-19 isUiBlocking arrow (Info), L-20 toCanvas alloc (Info).

## R2-H — Touch apuntado (7)
R2H-01 selected_tile solo mouse (Alta), R2H-02 crosshair en mouse (Alta), R2H-03 inputs sin touch (Alta), R2H-04 interact mueve cursor (Media), R2H-05 click no realimenta (Media), R2H-06 portrait stale (Baja), R2H-07 crosshair_assets muerto (Baja).

## R2-I — Consola parsing (12)
R2-I-01 ~N resuelto dos veces (Alta), R2-I-02 pending sobrescrito (Media), R2-I-03 sin timeout (Media), R2-I-04 cerrar no cancela (Media), R2-I-05 Tab ajeno comillas (Media), R2-I-06 espacio final (Baja-Media), R2-I-07 comilla sin cerrar (Baja), R2-I-08 corte 16 tokens (Baja), R2-I-09 escapes (Baja), R2-I-10 historial sin dedup (Baja), R2-I-11 pending.command muerto (Baja), R2-I-12 incierto async (Baja).

## R2-J — Globals lifecycle (8)
Q-09 dispose no idempotente (Media), Q-10 clearGlobals EXTERNAL borra persistentes (Media), Q-11 syncAlias side effects (Baja-Media), Q-12 owner dividido (Media), Q-13 __game.shell pendiente (Baja), Q-14 exception-safety (Media), Q-15 doble dispose (Baja-Media), Q-16 owners stale (Baja).

## R2-K — Canvas HiDPI/resize (7)
R2K-01 sin devicePixelRatio (Media), R2K-02 sin debounce/ResizeObserver (Baja), R2K-03 hooks acotados (Info), R2K-04 desync coords (Media latente), R2K-05 ScrollView CSS coords (Media latente), R2K-06 layout sin DPR (Baja), R2K-07 window_size stale (Baja).

## R2-L — Worlds list UI (10)
R2L-01 borrado sin confirm (Alta), R2L-02 error silencioso crear (Media-Alta), R2L-03 ignora retorno remove (Media), R2L-04 mensaje incorrecto rename (Media), R2L-05 sin unicidad nombre (Media), R2L-06 navega mundo inexistente (Media), R2L-07 estado inconsistente borrado (Media), R2L-08 maxLength desync (Baja), R2L-09 orden oculto (Baja), R2L-10 renameTarget global (Baja).

## R2-M — Inventory swap/drag (10)
M-01 dos selecciones paralelas (Media/Alta), M-02 syncHand stale (Media), M-03 swap deja hand null (Media), M-04 selectSlot sin límites (Baja/Media), M-05 overflow stacking (Baja), M-06 consumeCrafting no escala (Media), M-07 sin drag ghost (Baja), M-08 hotbar creativo fila crafting (Media/Alta), M-09 horno hotbar fila crafting (Media), M-10 takeOutput overflow (Media).

## R2-N — Camera lerp/dt (9)
R2N-01 lerp frame-indep (Info), R2N-02 snap 0.02 tiles (Baja), R2N-03 cadena dt (Baja), R2N-04 primer frame (Info), R2N-05 resize sin salto (Info), R2N-06 sub-píxel shimmer (Media), R2N-07 lerp-escalón (Info), R2N-08 cambio mundo recarga (Info), R2N-09 teleports (Baja).

## R2-O — Colisión corner (5)
R2O-C-06 rama bajar inalcanzable (Media), R2O-C-07 zona muerta MIN_STEP (Baja), R2O-C-08 snap sin check lado (Media incierto), R2O-C-09 scan ascendente (Baja incierto), R2O-C-10 snap sin soporte real (Baja).

## R2-P — Map chunk LRU (8)
P-01 edits.snapshot generator roto (Media), P-02 baseline incompleto eviction (Media), P-03 eviction chunk (Baja), P-04 caches aux (Baja/Info), P-05 cache trashing (Baja), P-06 setGenerator no actualiza baseline (Media), P-07 cords sin límite en memoria (Baja), P-08 inner chunk acotado (Info).

## R2-Q — Noise overflow/NaN (4)
R2Q-01 fastFloor overflow (Media), R2Q-02 NaN enmascarado (Media), R2Q-03 coordParts fallback bedrock (Media-baja), R2Q-04 altura base plana (Baja-media).

## R2-R — Mod API collisions (6)
R2-R-01 def.id override (Media-Alta), R2-R-02 registerTexture restrictivo (Media), R2-R-03 colisión cross-mod (Alta), R2-R-04 validación asimétrica (Media), R2-R-05 addHook sin validar (Media-Baja), R2-R-06 RESERVED duplicado (Baja).

## R2-S — Console security (8)
H-07 pending sin expiración (Media), H-08 id crudo (Baja), H-09 Number.parseInt laxo (Baja), H-10 registerCommand sin charset (Baja), H-11 alias sin reserved (Baja), H-12 blockForId contaminación (Baja), H-13 stale context (Media), H-14 pending sobrescrito (Baja).

## R2-T — Canvas click dispatch (9)
T-01 orden hooks (Media), T-02 overlay prioridad (Media), T-03 consumo UI no normalizado (Alta), T-04 hitTest sombrea (Alta), T-05 consumo divergente (Media), T-06 doble dispatch (Alta), T-07 clic sobre camera.ui ataca (Alta), T-08 race timing (Media), T-09 defensa capas (Baja).

## R2-U — Touch multitouch (3)
R2U-01 pointerleave inefectivo (Media), R2U-02 sin liberación visibilitychange (Media), R2U-03 releaseAll sin capture (Baja).

## R2-V — Assets loading order (8)
K-07 gate solo una vez (Media), K-08 caché sin invalidación (Media), K-09 no re-awaitable (Baja-Media), K-10 fuentes sin dedupe (Baja), K-11 applyAssets duplicado (Baja), K-12 texturas tardías (Media), K-13 emit antes de puente (Baja), K-14 snapshot/revert (Baja).

## Totales R2
~160 hallazgos adicionales. Concentración de riesgo: (1) consumo de clic UI vs mundo (R2-T, R2-A), (2) mods hot-swap (R2-C, R2-R), (3) persistencia multi-pestaña (R2-B), (4) touch apuntado (R2-H), (5) performance GC (R2-G).

Archivo consolidado completo: reportes de subagentes R2 (sesiones correspondientes). Sin modificaciones al repo.
EOF
echo done