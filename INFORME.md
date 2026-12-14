# INFORME — Frente C (arte, animaciones, criaturas, aldeas y mundo), Etapa V.6

Worktree: `/data/home/.local/share/opencode/worktree/53c8b1/v6c` · Puerto 8803 · Base `7a2125b`.

## 1. Resumen

Se revisaron los cuatro bloques priorizados con capturas reales del pipeline de dibujo (CDP sobre
Chromium en el worktree, **después** de corregir el puerto: estaba usurpado por un servidor viejo de
`v5-c-arte`, así que las primeras capturas se descartaron). Se añadieron seis estados propios del
protagonista, se corrigieron brazos flotantes, se hicieron animaciones de actividad para animales y
habitantes, se amplió la aldea con plaza/pozo/antorchas y camino nivelado, se instaló un limitador
de audio medido, se corrigió el rótulo «MOCHILA» y se crearon las dos herramientas de evidencia
(`tools/gif.py`, `tools/capture-anim.mjs`) exigidas por el brief.

Commits locales (sin push): `7e18374`, `587c37c`.

## 2. Tabla de hallazgos

| ID | Sev. | Reproducción | Evidencia (comando + salida) | Causa | Corrección | Prueba | Estado |
|---|---|---|---|---|---|---|---|
| C-01 | P2 | `state-attack-001.png` / `state-hurt-000.png` a 3× | `read` de ambas capturas: el antebrazo aparece separado del torso | `tools/generate_player.py` usaba `arm_r_x=14` y `arm_l_x=0`; el torso ocupa x=3..12 | `arm_r_x=13`, `arm_l_x=1` en esas poses; `RIGHT_HAND` de `player-anim.js` ajustado a `[13,…]` | `contact-v6-all.png`: brazos unidos en ataque y daño | Corregido |
| C-02 | P2 | Santiago/arranque, freno, giro, escalada, uso y construcción no existían como estados | `check-states.mjs` antes: `FRAME_COUNTS` con 11 claves | Se improvisaban con `walk`/`interact` | 16 frames nuevos en `generate_player.py` + 6 estados en `player-anim.js` con disparadores por flanco de velocidad, `stepTargetY` y tipo de objeto | `check-states.mjs`, `contact-v6-all.png` | Corregido |
| C-03 | P2 | El agricultor parecía caminar en círculos | `anim-wiring-probe.mjs` | `framesForNpc` ignoraba `behaviorState.profPhase` y la variante | 36 frames `-work-*` + `framesForNpc` con fase `work` y sufijo de variante | `anim-wiring-probe.mjs`: `npcWork` devuelve `patatero-agricultor-work-0/1`; 5 materiales con `hasImg:true` | Corregido |
| C-04 | P2 | Animales con una sola pose de reposo/marcha | `contact-pastar.png` | No había frames de pastar/huir/saltar | 30 frames nuevos + `framesForAnimal` leyendo `behaviorState.mode`; se extiende `ENTITY_GRAPHICS` desde el módulo propio (sin tocar `game_assets.js`) | `anim-wiring-probe.mjs`: `graze`/`flee` devuelven listas, imágenes resueltas | Corregido |
| C-05 | P1 (parcial) | Plaza → granja/casas con `nav.findPath` | `village-probe.mjs`: `paths.ok=false` en la colocación de demo (las rutas de la 2ª colocación sí pasan) | Desnivel del terreno y cultivos/hojas bloqueaban el corredor; el ancla de plaza caía dentro del pozo | Plaza con pozo y antorchas, camino nivelado a cota común, rampas en puertas y ancla movida a la calle | `village-probe.mjs`: calle conectada de x17→x30; **no todas las casas conectan aún** | Abierto (entregado a medias) |
| C-06 | P1 | `inventory.png` leía «HOCCHILA» | `python3` bitmap + captura `mochila-cabecera.png` | La M de 3 columnas se confundía con H | M de 5 columnas + `text()` con ancho variable | `mochila-cabecera.png` (1× y 4×) lee MOCHILA | Corregido |
| C-07 | P2 | Tres voces podían sumar >1 antes del destino | `audio-limiter-probe.mjs` | `master` y `musicBus` iban directos a `destination` | `DynamicsCompressorNode` (−6 dB, knee 30, ratio 20, ataque 3 ms) + `WaveShaper` de techo 0.95 | Ver §5 | Corregido |
| C-08 | P2 | Subsuelo con borde recto al ver una columna aislada / pozo abierto | `mundo-02-cueva.png`, `mundo-03-expedicion.png` | `camera.js` inicia el muro en la primera tesela sólida visible | **Parche propuesto en §6** (no aplicado: `camera.js` es del frente D) | Diagnóstico visual | Entregado a D |

## 3. Archivos tocados y contrato

- `tools/gif.py` (nuevo): PNG→GIF89a en Python puro (paleta por corte mediano + LZW), `--fps/--delay/--loop/--dither/--resize`.
- `tools/capture-anim.mjs` (nuevo): escenas CDP con `setup`/`step`/`clipExpr`, configurable por JSON.
- `tools/generate_activity_frames.py` (nuevo): 30 frames de actividad de animales + 36 de trabajo de habitantes, con alfa conservado.
- `tools/generate_player.py`: 46 frames (antes 30), M fija en `generate_graphics.py`.
- `assets/images/**`: hoja del jugador regenerada, 66 frames de actividad, `inventory.png` y `creative-gui.png` regenerados.
- `assets/js/game/player-anim.js`: 17 estados, `framesFor` no aplica; nueva lógica de flancos.
- `assets/js/game/held.js`: sin cambios (revisado, contrato verificado).
- `assets/js/game/vanilla-animals.js`, `game/npcs.js`: `framesFor` por actividad.
- `assets/js/game/structures.js`, `shell/structures.js`: plaza, camino nivelado, rampas; footprint de aldea 48→56.
- `assets/js/game/villages.js` + `shell/villages.js` (nuevos): verificación pura con `game/nav.js` e instalador de demo.
- `assets/js/game/audio.js`: limitador + `limiter()`/`softClip()` para sondas.
- `QUALITY_V5.md` / docs de raíz: sin cambios.

## 4. Cableado pendiente (orchestrador)

- `assets/js/shell/demo-worlds.js`: añadir `'demo-aldea-v6'` a `DEMO_IDS`/`DEMO_LABELS` y, dentro de
  `installDemoWorlds`, el caso:
  ```js
  case 'demo-aldea-v6': {
    const demo = installVillageDemo({ map, player, structures })
    if (demo) spawnOverride = { x: demo.placement.x + 1, y: demo.placement.y + 1 }
    break
  }
  ```
  con `import { installVillageDemo } from './villages.js'` (documentado también en ese archivo).
- Sin otros cableos: los `framesFor` se injantan solos al registrar las especies, igual que `framesForNpc`.

## 5. Verificación (comandos reales)

```
node --check <9 JS tocados>  → SYNTAX_OK
python3 -m py_compile tools/gif.py tools/generate_player.py tools/generate_graphics.py tools/generate_activity_frames.py → SYNTAX_OK
MCP_TEST_OUT=… tcr node tests/browser/consolidation/verify-c.mjs http://127.0.0.1:8803
  → RESUMEN 30/30 PASS ×3 (tres ejecuciones seguidas)
MCP_TEST_OUT=… tcr node tests/browser/consolidation/etapa5-world-probe.mjs http://127.0.0.1:8803
  → RESULTADO etapa5-world-probe: PASS=25 FAIL=0
MCP_TEST_OUT=… tcr node tests/browser/consolidation/etapa5-npcs-probe.mjs http://127.0.0.1:8803
  → RESULTADO etapa5-npcs-probe: PASS=23 FAIL=0
node anim-wiring-probe.mjs → framesFor y materiales resueltos, 0 excepciones
node village-probe.mjs → 0 excepciones; rutas parciales (ver C-05)
```

**Audio (`audio-limiter-probe.mjs`, `OfflineAudioContext`, volumen real de la cadena):**

| caso | pico sin limitar | pico con limitador | ΔdB |
|---|---|---|---|
| `breakBlock` solo @0.7 | 0.0464288 | 0.0473985 | **+0.18 dB** (<1 dB) |
| 3 voces @0.7 | 0.1072569 | 0.1094971 | +0.18 dB |
| 3 voces @1.0 | 0.1532241 | 0.1563006 | +0.17 dB |
| 6 voces @1.0 | 0.3079150 | 0.3093021 | +0.04 dB |
| suma sintética 3×0.5 | 1.3714149 | **0.9084136** | −3.58 dB (sin recorte) |

Nota: las recetas reales no alcanzan −6 dB ni sumando seis; el limitador es transparente ahí. El
caso sintético demuestra que el techo funciona cuando la suma sí excede el umbral. **Limitación:
esta máquina no tiene salida de audio; los sonidos no se han escuchado, sólo medido en Web Audio
sin conexión a dispositivo.**

**Rótulo MOCHILA:** antes `inventory.png` 12475 bytes / sha256 `4feb1c8ad47ad33…`; después 12484
bytes / `99d77d360546743d…`. Regenerado con `python3 tools/generate_graphics.py`. Bitmap verificado
carácter a carácter y captura `~/Develop/.tmp/v6/c/mochila-cabecera.png` a 1× y 4×.

## 6. Diagnóstico del mundo y parche propuesto para `camera.js` (NO aplicado)

Biomas muestreados en `demo-expedicion`: `bosque (x=-4) → patatero (x=4) → húmedo (x=8..16)`;
transiciones y paletas coherentes, sin texturas incompatible. El patrón de subsuelo es uniforme y
no parpadea al panear en superficie (`camera.js:333-384`). Defecto observado: el muro se origina en
la **primera tesela sólida visible**, de modo que un pozo abierto sigue mostrando cielo y una columna
aislada (`mundo-03-expedicion.png`) deja un rectángulo de muro con borde duro.

Parche propuesto (en `Camera.draw`, sustituyendo el cálculo de `start` en `camera.js:377-380`):

```js
if (firstRow < 0 || lastRow <= firstRow)
    continue
// V6-C (D): anclar el muro a la línea de superficie GENERADA, no a la
// primera tesela sólida visible: evita que cuevas/pozos cambien de fondo
// al desplazarse la cámara y el borde duro de las columnas aisladas.
const surf = this.map?.heightAt?.(bx)
let start = firstRow
if (Number.isFinite(surf)) {
    const surfRow = ry - Math.floor(surf) + this.tile_offset
    if (surfRow > 0 && surfRow <= rows + 1)
        start = Math.min(start, surfRow + 1)
}
if (start < 0) start = firstRow
const endRow = Math.max(lastRow, rows)
if (wall) { ctx.fillStyle = wall; ctx.fillRect(x, start, 1, endRow - start + 1) }
```

No modificado por C: `camera.js` pertenece al frente D.

## 7. GIFs y reproducción de arte

Ubicación: `/data/home/Develop/.tmp/v6/c/gifs/`.
Capturas: `tools/capture-anim.mjs --config <config.json> /data/home/Develop/.tmp/v6/c`
(configs generados por `gen-held-config.py`, `gen-states-config.py`, `gen-states-v6-config.py`,
`gen-creatures-config.py` en la misma carpeta; `ready` espera `window.__playerAnimDebug` cuando
se fijan estados). Codificación: `python3 tools/gif.py --delay 17 --resize 2 --out <gif> <frames>`.
Arte: `python3 tools/generate_player.py`, `python3 tools/generate_graphics.py`,
`python3 tools/generate_activity_frames.py` (todos deterministas, sin dependencias).
Semillas: `generate_graphics.py` usa `random.Random(83)` para la GUI, `generate_activity_frames.py`
no usa azar (transformaciones fijas), `generate_npcs.py` siembra por profesión+variante.

GIFs entregados: estados V.5 (`estado-idle/walk/run/jump/fall/land/mine/attack/eat/hurt/interact`)
y V.6 (`v6-hurt/attack/start/brake/turn/climb/use/build`), criaturas
(`criaturas-pastar`, `criaturas-andar`, `agricultor-trabaja`).
Capturas ampliadas de sostenidos: `~/Develop/.tmp/v6/c/*-R-000.png` y `*-L-000.png` (66 archivos, 4×).
Capturas de mundo: `mundo-01-superficie.png`, `mundo-02-cueva.png`, `mundo-03-expedicion.png`.

## 8. Lo que NO se completó

- **Transitabilidad total de la aldea (C-05)**: la calle es continua entre x17 y x30, pero
  `nav.findPath` todavía no conecta todas las casas con la plaza en la colocación de demo. El veto
  de ediciones del jugador, el anti-solape y el determinismo por región sí están intactos. Siguiente
  vía: generar las rampas en el mismo bucle que coloca cada casa (usando su `doorX` real y la
  superficie **después** de construir), no con la foto `surfaces[x]` anterior.
- Demo `?world=demo-aldea-v6` queda como cableado documentado en §4; la evidencia se tomó con
  `?world=demo-aldea` (ya incluye la plaza nueva).
- No se añadieron sonidos nuevos; sólo el limitador. Sin escucha real (§5).
- No se ejecutó la batería completa (la lanza el orquestador).
