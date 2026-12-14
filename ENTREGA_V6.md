# ENTREGA — Etapa V.6: consolidación del pulido y experiencia del jugador

Registro de calidad: `QUALITY_V6.md` (y `QUALITY_V5.md`, conservado).
Evidencias jugables: `evidencias.html` → sección «Etapa V.6».
Método y números de rendimiento: `PERFORMANCE.md`.

## 1. Resumen ejecutivo

_(se completa al cierre)_

## 2. Commits

| Momento | Commit |
|---|---|
| Base (checkpoint Etapa V.5) | `7a2125b` (rama `checkpoint-v5-7a2125b`) |
| Orquestador: export/import reales, purga sin huérfanos, arnés sin NaN | `ee92a65` |
| Orquestador: registro de calidad y generador de evidencias V.6 | `4faacbb` |
| Frente A (rendimiento, arranque, estabilidad, pruebas) | — |
| Frente B (jugabilidad, progresión, construcción) | — |
| Frente C (arte, animaciones, criaturas, aldeas) | — |
| Frente D (cámara y zoom, interfaces, Android) | — |
| Frente E (libro de recetas) | — |
| Cierre | — |

Rama `integrate-on-remote`. `main` y `legacy` intactas.

## 3. Modelos utilizados

- Orquestador: `opencode-go/deepseek-v4.1-flash` (modelo de la sesión principal).
- Subagentes de los cinco frentes y críticos independientes:
  **`opencode-go/hy4-flash`**, configurado explícitamente por sesión.
- Sin servicios nuevos ni gastos.

## 4. Organización

Cuatro frentes en worktrees separados (A, B, C, D) **más un frente dedicado al
libro de recetas (E)**: el libro es la funcionalidad obligatoria de la etapa y
toca a la vez fabricación (`game/crafting.js`) y tres vistas de la familia
visual, así que se aisló para no crear un cuello de botella entre B y D.

| Frente | Worktree | Dueño de |
|---|---|---|
| A | `v6a` | pruebas, arranque, carga de recursos, Firefox en CI |
| B | `v6b` | jugabilidad, progresión inicial, construcción y minería |
| C | `v6c` | arte, animaciones, criaturas, aldeas, mundo |
| D | `v6d` | cámara y zoom, interfaces, ergonomía, Android |
| E | `v6e` | libro de recetas |
| Orquestador | `integrate-on-remote` | integración, §19 persistencia, benchmarks, documentación, evidencias, críticos |

## 5. Problemas detectados y corregidos

_(tabla final desde QUALITY_V6.md)_

## 6. Pendientes

_(se completa al cierre; nada se rebaja de severidad para cerrar)_

## 7. Comparativas visuales

_(se completa al cierre)_

## 8. Pruebas ejecutadas

_(se completa al cierre)_

## 9. Benchmarks

_(se completa al cierre; máquina en solitario)_

## 10. Revisiones independientes

_(se completa al cierre)_

## 11. Limitaciones

- Sin dispositivo Android real: el táctil se valida por emulación CDP.
- Sin salida de audio en esta máquina: el audio se revisa por análisis de la
  síntesis y de la ganancia, no escuchándolo.
- _(otras que aparezcan)_

## 12. Enlaces

- Juego: https://leonisaurov.github.io/minecraftsito-patatero/
- Evidencias: https://leonisaurov.github.io/minecraftsito-patatero/evidencias.html
- CI: _(al publicar)_
