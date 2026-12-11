# Auditoría R4 — minecraftsito-patatero (descubrimiento profundo, solo lectura)

**17 frentes nuevos** (R4-A..R4-Q), sin solapar con R1/R2/R3. Todos los hallazgos son confirmados/probables/inciertos con evidencia `archivo:línea`. Ningún archivo del repo modificado. Consolidado completo en los reportes de subagentes (sesiones R4). Este archivo es el resumen por frente.

## R4-A — Variant generation (9)
R4A-01 variantes sin consumidor (Baja), R4A-02 README desactualizado (Baja), R4A-03 rompe supuestos jugador (Media), R4A-04 duplicado byte-idéntico (Baja), R4A-05 sin validación dimensiones (Baja), R4A-06 escalado anisotrópico (Baja), R4A-07 sin limpieza obsoletos (Baja), R4A-08 sin selector runtime (Baja), R4A-09 __pycache__ untracked (Baja).

## R4-B — Furnace gui generation (3)
F-R4B-01 9 vs 8 hotbar slots (Media), F-R4B-02 inventario 9 cols (Media), F-R4B-03 solapamiento status/hotbar (Baja).

## R4-C — Furnace generation (3)
R4C-01 borde transparente 15,62% (Media-Alta), R4C-02 densidad 1,5× (Baja-Media), R4C-03 no reproducible (Media).

## R4-D — Fonts Caskaydia (10)
FNT-01 familia real vs alias (Info), FNT-02 carga OK, FNT-03 render antes de await fuentes (Media), FNT-04 no dedupe (Baja), FNT-05 inconsistencia familias (Info/Baja), FNT-06 ascent como alto (Baja), FNT-07 measureText OK, FNT-08 solo Regular (Info), FNT-09 caret mismatch (Baja), FNT-10 fillText extra (Info).

## R4-E — .gitignore (4)
R4E-01 no existe .gitignore (Media), R4E-02 sin reglas activas (Media), R4E-03 __pycache__ untracked (Baja), R4E-04 furnace assets no deberían ignorarse (Info).

## R4-F — package.json (8)
R4F-01 no existe package.json (N/A diseño), R4F-02 sin lockfiles (N/A), R4F-03 sin node_modules (N/A), R4F-04 cero dependencias externas (N/A), R4F-05 js-cookie vendored (Baja), R4F-06 nunca existió (N/A), R4F-07 tools stdlib (N/A), R4F-08 node solo arneses (N/A).

## R4-G — variants README (10)
R4G-01 ruta inexistente (Media), R4G-02 graphics.js muerto (Baja-Media), R4G-03 consumidor mal nombrado (Baja), R4G-04 consumidor omitido (Baja), R4G-05 default ImageView (Info), R4G-06 regeneración coherente (Negativo), R4G-07 nombres coinciden (Negativo), R4G-08 dimensiones uniformes (Negativo), R4G-09 byte-idéntico (Negativo), R4G-10 descripciones alineadas (Negativo).

## R4-H — favicon (4)
R4H-01 ICO válido (Info), R4H-02 generación reproduce (Info), R4H-03 sin referencia HTML (Baja), R4H-04 og:image rota por directorio+subruta (Media).

## R4-I — og:image deep (7)
R4I-01 falso positivo 200 (Media-Alta), R4I-02 contenido distinto (Media), R4I-03 regresión histórica (Media), R4I-04 aritmética dimensiones (Baja-Media), R4I-05 game.html 404 (Baja), R4I-06 URL absoluta (Info), R4I-07 hints faltantes (Baja).

## R4-J — viewport (15)
R4J-01 user-scalable (Media), R4J-02 viewport-fit (Media), R4J-03 safe-area canvas (Media), R4J-04 visualViewport (Media-Alta), R4J-05 orientationchange (Baja-Media), R4J-06/07 referencias, R4J-08 meta PWA (Baja-Media), R4J-09 overflow:hide (Baja-Media), R4J-10 touch-action (Media-baja), R4J-11 toCanvas (Baja-Media), R4J-12 InputView (Baja), R4J-13 fullscreen (Baja), R4J-14 overscroll (Baja), R4J-15 bfcache (Baja-Media).

## R4-K — lang (3)
R4K-01 lang en con contenido español (Alta), R4K-02 sin señal alternativa (Media), R4K-03 UI en español (Informativo).

## R4-L — canvas fallback (8)
R4-L-01 canvas sin fallback (Alta), R4-L-02 sin ARIA (Media-Alta), R4-L-03 sin guardia null (Media), R4-L-04 querySelector primer canvas (Baja), R4-L-05 coords latente (Baja), R4-L-06 aria-label en tab stop negativo (Media), R4-L-07 lang en (Media-Baja), R4-L-08 noscript (Media-Baja).

## R4-M — overflow hide (5)
R4M-01 inválido (Baja-Media), R4M-02 sin scroll (Informativo), R4M-03 touch fixed (Informativo), R4M-04 redundante (Baja), R4M-05 único uso (Informativo).

## R4-N — safe-area (5)
R4N-01 viewport-fit cover ausente (Alta), R4N-02 sin constant() (Media-baja), R4N-03 canvas sin safe-area (Media), R4N-04 sin unidades viewport dinámicas (Baja-media), R4N-05 incierto iOS (Media).

## R4-O — zoom (7)
R4O-01 user-scalable (Alta), R4O-02 touch-action global (Media-Alta), R4O-03 touch-action controles (Media), R4O-04 ausencia JS (Informativo), R4O-05 preventDefault acotado (Bajo), R4O-06 visualViewport (Media), R4O-07 negativo (Informativo).

## R4-P — z-index (9)
R4P-01 escala z-index (Baja), R4P-02 capa táctil sobre HUD (Media), R4P-03 botones solapan menús (Media), R4P-04 guard no bloquea inventario/creativo (Media), R4P-05 inputs.js no contempla menús (Media-Baja), R4P-06 InputView bajo touch (Baja), R4P-07 controles no se ocultan (Media), R4P-08 orden instalación (Info), R4P-09 thumb stacking (Info).

## R4-Q — body overflow (6)
R4Q-01 overflow:hide inválido (Media), R4Q-02 scrollbar sin contención (Media-baja), R4Q-03 canvas dimensionado (Info), R4Q-04 overlay fixed (Info), R4Q-05 scroll interno (Info), R4Q-06 input oculto (Info).

## Totales R4
~110 hallazgos adicionales. Concentración: (1) viewport/safe-area/zoom/accesibilidad (R4-J/K/L/M/N/O/P/Q), (2) asset generation (R4-A/B/C/G/H/I), (3) fonts (R4-D), (4) .gitignore/package.json (R4-E/F).

Archivo consolidado completo: reportes de subagentes R4 (sesiones correspondientes). Sin modificaciones al repo.
EOF
echo done