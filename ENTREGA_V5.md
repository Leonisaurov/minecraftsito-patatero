# ENTREGA — Etapa V.5: revisión, mejora y pulido integral

Documento de entrega (se completa al cerrar la etapa). El registro de calidad vivo está en
`QUALITY_V5.md`; este documento resume qué se hizo, con qué evidencia y qué queda pendiente.

## 1. Resumen ejecutivo

_(se completa al cierre)_

## 2. Commits

| Momento | Commit |
|---|---|
| Base de la etapa (checkpoint Etapa V) | `d4983a3` (`checkpoint-stage5-4550a33`) |
| Vista a pantalla completa + partículas/luz | `946248f` |
| HUD contextual + luz sin artefactos | `dfa4631` |
| Arnés canónico + mundo debug | `f8a4705` |
| Subsuelo, estructuras, registro | `eb3a778` |
| Consola | `8fc5a91` |
| Frentes A/B/C/D | _(se completa)_ |
| Cierre de la etapa | _(se completa)_ |

## 3. Modelos utilizados

- Orquestador (esta sesión): `opencode-go/deepseek-v4.1-flash`.
- Subagentes (frentes A-D y críticos): `opencode-go/hy4-flash` (el identificador pedido
  `opencode-go/hy4-flash` existe en esta instalación; verificado con `opencode models`).
- No se ha contratado ni pagado ningún servicio nuevo.

## 4. Trabajo por frente

### Orquestador
- Vista a pantalla completa (7×5 teselas mínimo), `tile_offset_x`, fondo parallax a pantalla
  completa, crosshair escalado.
- Partículas y luz: doble `normalize` corregido; partículas con conversión mundo→rejilla.
- Luz: offscreen de 1 px por celda (sin rejilla visible), aire abierto sin oscurecer, sensores
  intactos.
- Fondo de subsuelo (túneles, cuevas y pozos dejan de ser agujeros al cielo).
- HUD contextual de interacción («Abrir cofre», «Hablar»…).
- Inspección de circuitos legible (placa por tesela).
- Estructuras: ruina, mina (pozo con escalera), casa (cimiento/postes/techo de hojas),
  copas despejadas.
- Arnés: `__tileScreen`, mundo `debug` sin paneo, horno fuera del jugador.
- Consola responsive (wrap y título), registro de calidad.

### Frente A — motor, carga, rendimiento, persistencia, arnés
_(se completa con su informe)_

### Frente B — jugabilidad, física, supervivencia, entidades, equilibrio
_(se completa)_

### Frente C — arte, animaciones, audio
_(se completa)_

### Frente D — interfaces, HUD, controles, táctil
_(se completa)_

## 5. Problemas detectados y corregidos

Ver `QUALITY_V5.md` (IDs Q-V5-001 … Q-V5-0NN). Resumen por severidad: _(se completa)_.

## 6. Comparativas visuales

Directorio público: `evidencias/v5/` y sección «Etapa V.5» de `evidencias.html`.
Pares antes/después con el mismo encuadre, escala y resolución; ampliaciones 4× para detalle;
tiras de frames reales para animaciones.

## 7. Métricas antes/después

_(se completa con las tablas de `PERFORMANCE.md`: primer frame, p50/p95/p99, memoria,
tamaño de fuente, arranque de `game.html` y `index.html`)_

## 8. Pruebas ejecutadas

_(se completa: `node tests/run-all.mjs` y suites nuevas, con PASS/FAIL y duración)_

## 9. Revisiones independientes

_(se completa: rondas de críticos, hallazgos y resolución)_

## 10. Limitaciones

- Sin dispositivo Android real ni Firefox en esta máquina: el multitáctil se valida por
  emulación CDP (declarado en cada evidencia).
- _(se completa)_

## 11. Enlaces

- Juego: https://leonisaurov.github.io/minecraftsito-patatero/
- Evidencias: https://leonisaurov.github.io/minecraftsito-patatero/evidencias.html
- CI: _(se completa)_
