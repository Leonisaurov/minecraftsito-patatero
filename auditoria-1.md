# Auditoría R1 — minecraftsito-patatero (descubrimiento completo, solo lectura)

**20 frentes cubiertos** (A–T), ~160 hallazgos confirmados/probables/inciertos. Ningún archivo del repo modificado. Modelos usados: `beam-free`, `iceman-contributor-free`, `deepseek-v4.1-flash`. Consolidado completo en `~/Develop/.tmp/minecraftsito-audit/R1.md`.

## Hallazgos por frente (ID · gravedad · evidencia clave)

**A Render/UI** — 23: UI-01 `Color.TRANSPARENT` alpha 255 (Alta); UI-04 `draw_image` h/w invertidos (Media); UI-05/06 LinearLayout bugs (Media); UI-07 ItemSlot cantidad 0; UI-08 padding inconsistente; UI-09 ScrollView sin rueda si touch:false; resto Baja.

**B Inputs** — 8: B-01 INTERACT sin flanco (Media); B-02 mouse pegado (Media latent); B-03 InputView secuestra teclado (Media); B-08 horno depende de precondición air (Media diseño).

**C Física** — 5: C-01 `/tp` no limpia estado escalón (Media); C-02 doc muerta; C-03 cooldown global; C-04/C-05 inciertos.

**D Mapa** — 3 obs (bajas): D-11 ground check pasables; D-12 `__game.solid` pasables; D-13 `/set` bedrock reporta éxito. Núcleo verde (15/15 arnés).

**E Crafting** — 6: E-01 ancho receta NaN (Alta); E-02 desfase horno 3×9 vs 8×4 (Alta); E-03 empanadilla sin tronco (Media); E-04 pérdida resto (Media).

**F Persistencia** — 15: F-01/F-02 pérdida silenciosa al desactivar mod (Alta); F-07 flush ignora save (Alta); resto Media/Baja.

**G Mods** — 17: G-01 registerGenerator side-effect (Media); G-05/G-06 inconsistencia enable/disable (Media); resto Baja/Info.

**H Consola** — 6: H-01 leak keyup (Media); H-02 alias secuestra reservados (Alta); H-03 `/set` éxito en bedrock (Media); H-04 confirm único (Media).

**I Creative** — 7: CRE-01 pestaña TypeError + clic filtra al mundo (Alta); CRE-03 desync hotbar (Alta); CRE-04 layout desborda móvil (Alta).

**J Furnace** — 8: J-01 rejilla no coincide (Alta); J-03 estado no persiste (Alta); J-02/J-04/J-05/J-06 (Media).

**K Assets** — 6: K-01 fallback muerto (Media); K-02 imagen rota rompe draw (Media); K-03 precarga snapshot (Baja).

**L Canvas** — 9: L-01 medida/layout cada frame (Media); L-03 sin try/catch rAF (Media); resto Baja/Info.

**M Touch** — 10: M-01 apuntado táctil inexistente (Alta); M-02 creativo inaccesible touch (Media); M-03 consola solapada (Media); M-04 tap ataca stale (Media); M-08 pointerleave (Media).

**N A11y** — 12: A11Y-02 bloqueo zoom/touch (Alta); A11Y-03/04 UI canvas inaccesible (Alta); resto Media/Baja/Info; sin audio.

**O Matemática** — 6: O-01 paridad Java↔web no verificable (Alta/incierta, no hay .java en repo); O-02 float64 sin float32 (Media); resto Baja.

**P Menús** — 2: P-04 `/inventory` desde consola viola regla (Alta); P-09 mod blocks no en creativo (Baja).

**Q Globals** — 8: Q-06 fuga owner `__commands` (Media); resto Baja/Info.

**R Edits hydration** — 7: R1 `generatedPairs` array como Map (Alta); R2 detach descarta pendiente (Media); R3 doble attach dos mundos (Media).

**S Worlds** — 9: S-01 remove borra delta antes de persistir (Alta); S-02 lastWorldId null (Alta); S-03 sin recuperación (Media); S-04 exists vs get (Media).

**T Shell install** — 5: T-01 console dispose ReferenceError (Alta); T-02 delete sin resync (Media); T-03 orden keydown (Media).

## Muestras negativas destacadas (lo que está bien)
- Generación determinista, LRU 64, biomas/cuevas/menas/árboles, bedrock estructural, spawn corredor (D).
- Física: sub-steps, EPS solo en floor, colisión por ejes, cámara lerp τ=0.14, dt cap 0.05 (C).
- Colisión/hit-test coinciden en ItemSlot, InventoryView, ViewRoot (A/E).
- Mods: validId, reservados, clearMod, orden topológico, fallback boot (G).
- Consola: sin eval, historial 50, bedrock protegido en mapa, consumo teclado (H).
- Menús creativo/inventario/furnace cumplen cuadrícula iconos reales; solo P-04 viola (P).
- Edits: hidratación no ensucia delta, orígenes, debounce token, flush pagehide/visibility (F/R).
- Touch: multitouch, joystick clamp, preventDefault, 0 excepciones (M).
- Assets: todas las rutas `dry()` presentes, cache dedupe, fuente presente (K).

## Estado del producto
Núcleo de simulación/generación sólido y con arneses verdes. Concentración de riesgo en: (1) pérdida silenciosa de ediciones (F/R), (2) UI canvas inaccesible + touch sin apuntado (N/M), (3) horno incompleto/desfasado (J/E), (4) menús rotos en móvil/pestañas (I), (5) paridad Java↔web no verificable por falta de fuente Java (O-01).

Archivo consolidado completo: `~/Develop/.tmp/minecraftsito-audit/R1.md`.
EOF
echo done