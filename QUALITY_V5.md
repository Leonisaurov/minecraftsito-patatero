# QUALITY_V5 — Registro de calidad de la Etapa V.5

Registro vivo de hallazgos y correcciones del pulido integral. Estados:
`Detectado` → `Reproducido` → `En corrección` → `Corregido` → `Pendiente de revisión` → `Verificado`
(`Reabierto` si un crítico lo tumba).

Severidad: **P0** pérdida de datos / bloqueo / corrupción · **P1** defecto grave de jugabilidad,
funcionalidad o primera impresión · **P2** calidad, ergonomía o presentación evidentes · **P3** refinamiento menor.

Base de la etapa: `d4983a3` (checkpoint `checkpoint-stage5-4550a33`).
Arnés de inspección: `/data/home/Develop/.tmp/pulido-V5/` (`insp.mjs`, guiones `g*.mjs`, capturas en `results/`).

---

## Resumen por estado

| Estado | Nº |
|---|---|
| Corregido y verificado con prueba | 19 |
| Corregido, pendiente de revisión independiente | 6 |
| Detectado / pendiente | 3 |

Los IDs van de `Q-V5-001` a `Q-V5-025`; las correcciones de cada frente están
además en su informe (`evidence/<frente>/INFORME.md`) y las de esta tabla se
refieren al registro común.

| Correctores | Hallazgos propios |
|---|---|
| Orquestador | Q-V5-002, 004, 013, 014, 015, 016, 017, 018, 020, 025 |
| Frente A (motor) | Q-V5-001, 010, 012, 022 |
| Frente B (jugabilidad) | Q-V5-009, 019, 026, 027 |
| Frente C (arte) | Q-V5-008, 011, 012, 028 |
| Frente D (interfaces) | Q-V5-003, 005, 006, 007, 011bis, 021, 023, 024 |

---

## Correcciones de esta etapa (orquestador)

### Q-V5-013 — El subsuelo era un agujero al cielo (P1, §16/§5)
- **Reproducido**: excavar 5×4 teselas en `?world=debug` y mirar: el hueco mostraba
  las montañas del fondo y el cielo (`results/70-cave.png`, `71-cave-surface.png`).
  Cualquier túnel, pozo o cueva dejaba de leerse como interior.
- **Causa**: la cámara no dibujaba pared de fondo; solo teselas y parallax.
- **Solución**: pasada por columna que localiza la primera tesela sólida (o la línea de
  superficie generada) y pinta una pared de subsuelo con la textura de tierra oscurecida
  (patrón cacheado con `setTransform` a 1 tesela). Las teselas sólidas se dibujan encima.
- **Prueba**: `71-cave-surface.png` (antes paisaje, después pared texturizada);
  `etapa5-world-probe` 25/25; `circuits-probe` 50/50 (los sensores de luz no cambian).

### Q-V5-014 — Partículas y luz dibujadas con doble transformación (P1, §17)
- `particles.draw()` y `lighting.draw()` aplican su propio `normalize(offset, tile)`. Se
  llamaban desde dentro del espacio de teselas de `Camera.draw`, así que la escala se
  aplicaba dos veces: las partículas salían fuera de pantalla (`30-particles-above.png`,
  sin nada visible) y la luz caía sobre otra zona. Ahora se dibujan con la transformación
  deshecha, y las partículas convierten mundo→rejilla (`gx = x − rx + tile_offset_x`).
  Verificado: `40-hearts-live.png` (corazones sobre el jugador), `circuits-probe`.

### Q-V5-015 — Rejilla oscura de la luz sobre el cielo (P2)
- El offscreen de luz se pintaba a 144 px por celda con `cell+1` de solape: cada borde de
  tesela acumulaba alfa y dejaba una cuadrícula visible sobre el cielo
  (`41-mining-crack.png`). Ahora es 1 px por celda y el blit interpola.
  Además el aire abierto no se oscurece (dejaba una banda diagonal), sin cambiar el nivel
  calculado para los sensores.

### Q-V5-016 — Etiqueta de coordenadas y falta de pistas de interacción (P2, §23)
- `camera.position_ui` mostraba «(−1.00, 13.00)» siempre en plena partida (pinta a
  herramienta de depuración): pendiente de retirar por el Frente D.
- Añadida etiqueta contextual bajo la mira («Abrir horno», «Hablar»…) con throttle de
  120 ms y desvanecido: `50-hint-horno.png`.

### Q-V5-017 — Estructuras que no se leían como construcciones (P2, §16)
- La ruina tenía un muro escalonado con bloques flotantes; la mina era una galería
  horizontal que solo funcionaba en ladera (en llano parecía un muro) y arrastraba un
  relleno de tierra enorme; la casa compartía textura de pared y techo y medía 7 teselas
  (no cabía en el viewport). Ver `60-struct-*.png`, `61-ruina-b.png`, `62-mina-vieja-0.png`.
- Ahora: ruina con perfil de derrumbe, cascotes y vegetación; mina como pozo vertical con
  escalera, marco de tronco, forro de piedra, vetas y cofre; casa con cimiento de piedra,
  postes de tronco, techo de hojas y antorcha en el suelo; copas despejadas.
- Pendiente: composición de la aldea (calles, plazas, silueta) — se revisará con el
  frente de ingeniería/estructuras.

### Q-V5-018 — Herramienta de apuntado obsoleta en el arnés (P2, §29)
- Las sondas repetían `+2`/`+3` de la vista cuadrada; con la vista nueva apuntaban a otra
  tesela y fallaban 8 suites (clics de mesa/bloque de comandos, minería, mecanismos).
  `tests/lib/cdp.mjs` inyecta ahora `__tileScreen(bx, by)` y el mundo `debug` clava la
  cámara en el jugador al cargar (el paneo desde x=0 rompía el apuntado inicial).

---

## Q-V5-001 — Pantalla en blanco durante ~2,4 s al arrancar

- **Sistema**: arranque / carga de recursos.
- **Severidad**: P1 (primera impresión; en red real es peor).
- **Reproducción**: abrir `index.html` con la caché fría y cronometrar el primer pintado del canvas.
- **Evidencia anterior**: `g0-firstpaint.mjs` → primer `clearRect` a **2403 ms**; `DOMContentLoaded` 387 ms;
  `Caskaydia.ttf` 2.835.252 bytes, descarga 580 ms que empieza a 906 ms. `AreImagesLoaded()` +
  `AreFontsLoaded()` bloquean `setUpdate()` (`assets/js/canvas.js`), así que **no hay ningún frame**
  hasta que terminan las ~70 texturas y la fuente. El `<body>` es blanco puro.
- **Causa**: primer frame condicionado a la carga completa de assets + fuente de 2,8 MB.
- **Solución**: pendiente (front A).
- **Pruebas**: pendiente.
- **Estado**: Reproducido. **Responsable**: A. **Revisor**: —

## Q-V5-002 — El mundo se dibuja en un cuadrado central con letterbox

- **Sistema**: cámara / render.
- **Severidad**: P1 (42 % del ancho desaprovechado en 16:9; 54 % de la altura en vertical).
- **Evidencia anterior**: `res-1920x1080.png`, `res-390x844.png`, `20-spawn.png`.
  `Camera.resize()` hace `size = Math.min(canvas.width, canvas.height)` (`camera.js:576`), dibuja y
  recorta a ese cuadrado y el fondo parallax solo se pinta dentro. En 1280×720 quedan 280 px
  muertos a cada lado; en 390×844 (vertical) el mundo ocupa 390×390 **arriba** y 454 px abajo vacíos.
- **Causa**: viewport cuadrado heredado del diseño original.
- **Solución**: viewport que llena la pantalla (mínimo 7 columnas × 5 filas), `cols`/`rows` en la
  cámara, fondo a pantalla completa, y `tile_offset_x` separado del vertical. Hecho en `946248f`.
- **Pruebas**: `res-*.png` a cinco resoluciones; `physics-verify` y `pointer-verify` PASS;
  `world-probe`, `animals-probe`, `etapa5-world` PASS.
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: pendiente crítico.

## Q-V5-003 — HUD escalado por porcentaje de pantalla, no por tesela

- **Sistema**: HUD / hotbar / corazones.
- **Severidad**: P1 (inutilizable en móvil: ranuras de 17 px en 390×844; monstruoso en 1920: 200 px).
- **Evidencia anterior**: `res-1920x1080.png` (hotbar 190→1740 px, ranuras de ~200 px),
  `res-390x844.png` (hotbar ~200 px de ancho total, iconos ilegibles), `20-spawn.png`.
  `inventory.js` crea la hotbar con `C_PERCENTAGE(80)`; `SurvivalHud` usa píxeles fijos.
- **Causa**: geometría del HUD atada al ancho del canvas.
- **Solución**: pendiente (front D), dimensionar en unidades de `camera.tile_size` con topes.
- **Estado**: Reproducido. **Responsable**: D. **Revisor**: —

## Q-V5-004 — Partículas dibujadas en coordenadas de mundo dentro de un espacio local

- **Sistema**: efectos visuales.
- **Severidad**: P1 (§17: los efectos deben nacer en la posición correcta).
- **Evidencia anterior**: `30-particles-above.png` — `particles.burst(player.x, player.y+1.5, 'heart', 6)`
  no aparece en pantalla. `particles.js:draw()` hace `normalize(offset, tile)` + traslación fraccionaria,
  pero `drawOne` usa `p.x/p.y` (coordenadas de mundo) sin restar la cámara ni sumar `tile_offset`.
- **Causa**: falta la conversión mundo→rejilla en el dibujo, y el host se invocaba dentro de la
  transformación de teselas (doble `normalize`).
- **Solución**: hecha en `946248f` + `dfa4631` (ver Q-V5-014).
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: pendiente crítico.

## Q-V5-005 — Etiqueta de coordenadas del jugador siempre visible

- **Sistema**: HUD.
- **Severidad**: P2 (parece herramienta de depuración; tapa mundo).
- **Evidencia anterior**: `20-spawn.png` → «(-1.00, 13.00)» en caja negra sobre el terreno, en todas las capturas.
- **Causa**: `camera.position_ui` se crea y dibuja siempre (`camera.js:170-182`).
- **Solución**: pendiente (front D).
- **Estado**: Reproducido. **Responsable**: D. **Revisor**: —

## Q-V5-006 — Textos que desbordan el panel (Controles, Mods)

- **Sistema**: menús.
- **Severidad**: P2.
- **Evidencia anterior**: `04-controls.png` — la línea «Clic izq. – romper bloque · mover ratón – selecciona:»
  se corta por ambos lados del panel; `05-mods.png` — «Civilización demo (apicultor patat» truncado sin elipsis.
- **Causa**: `TextView` sin ajuste de línea ni elipsis; anchos fijos.
- **Solución**: pendiente (front D).
- **Estado**: Reproducido. **Responsable**: D. **Revisor**: —

## Q-V5-007 — Opciones sin volumen ni categorías de sonido

- **Sistema**: ajustes / audio.
- **Severidad**: P1 (§18 exige control de volumen y desactivar categorías).
- **Evidencia anterior**: `03-options.png` solo ofrece táctil (auto/siempre/nunca), apuntado y zona muerta.
  `audio.js:readSettingsVolume()` lee `sfxVolume`, pero `settings` (`shell/worlds.js:44`) no tiene ese
  campo ni la UI lo escribe.
- **Solución**: pendiente (front D + A).
- **Estado**: Reproducido. **Responsable**: D. **Revisor**: —

## Q-V5-008 — Personaje sin animación

- **Sistema**: personaje.
- **Severidad**: P1 (§13: identidad y animaciones del protagonista).
- **Evidencia anterior**: `assets/images/steve.png` es un único sprite; `player.draw()` solo lo pinta
  con espejo horizontal y rota el objeto en mano. No hay reposo, caminar, correr, salto, caída,
  aterrizaje, minado, ataque, comer ni daño. Comparar capturas `20-spawn` y `21-walk` (idénticas de pose).
- **Solución**: pendiente (front C).
- **Estado**: Reproducido. **Responsable**: C. **Revisor**: —

## Q-V5-009 — Indicador de selección de tile casi invisible y sobre aire

- **Sistema**: minería / construcción.
- **Severidad**: P2.
- **Evidencia anterior**: `res-1920x1080.png` — contorno `firebrick` de 0.03 teselas, se ve como una
  línea roja de 2 px en el borde superior cuando el puntero está en el aire o fuera del viewport.
- **Solución**: pendiente (front B).
- **Estado**: Reproducido. **Responsable**: B. **Revisor**: —

## Q-V5-010 — El arnés de pruebas deja perfiles de Chromium huérfanos

- **Sistema**: tests / CI.
- **Severidad**: P2 (consumió 1,1 GB de disco: 21 perfiles × 109 MB).
- **Evidencia anterior**: `tests/results/chrome-profile-*` con PIDs muertos; `cdp.close()` limpia solo
  si la suite termina; al matar por timeout (600 s) o con excepción no capturada el perfil queda.
- **Solución**: pendiente (front A).
- **Estado**: Reproducido. **Responsable**: A. **Revisor**: —

## Q-V5-011 — Fila de mundo apiñada en la lista de Mundos

- **Sistema**: menús.
- **Severidad**: P2.
- **Evidencia anterior**: `11-after-create.png` — nombre, fecha y tres botones en una fila; la fecha
  baja de línea y los botones pisan el borde del recuadro.
- **Solución**: pendiente (front D).
- **Estado**: Reproducido. **Responsable**: D. **Revisor**: —

## Q-V5-012 — Sin navegador alternativo ni dispositivo Android real

- **Sistema**: matriz de pruebas.
- **Severidad**: Limitación de entorno (documentar, no corregible aquí).
- **Evidencia**: solo `/usr/bin/chromium` disponible; no hay `firefox`/`firefox-esr` ni dispositivo
  Android conectado (`adb devices` vacío). El multitáctil se valida por emulación CDP
  (`Input.dispatchTouchEvent`), nunca en hardware.
- **Estado**: Detectado (limitación). **Responsable**: orquestador. **Revisor**: —

## Hallazgos abiertos (auditoría del orquestador, 2ª pasada)

### Q-V5-019 — No hay libro de recetas: fabricar es a ciegas (P1, §20/§23)
- **Reproducido**: `game/crafting.js` registra ~20 recetas (`tronco→4 tablones`, `2×2→mesa`,
  cofre/horno/picos/espadas…), pero **ninguna UI las muestra**. `ui/WorkbenchView.js` solo
  expone la rejilla 3×3 y el resultado. Un jugador nuevo no tiene forma de descubrir el
  patrón del pico ni del horno sin salir del juego.
- **Solución propuesta**: botón «Recetas» en mesa 3×3 y en la rejilla 2×2 del inventario, con
  cuadrícula de iconos-resultado (solo recetas fabricables con lo que hay) y autorrelleno de
  la rejilla al elegir. Mismo sistema `ui/` (ItemSlot/InventoryGrid), X única.
- **Estado**: Detectado. **Responsable**: orquestador (tras integrar D). **Revisor**: —

### Q-V5-020 — Las insignias de versión y evidencias tapan el juego (P2, §21)
- **Reproducido**: `96-console-390.png`, `97-console-390.png`, `res-390x844.png`: el badge
  «Versión de pruebas — integrate-on-remote» y el enlace «Evidencias» se superponen a la
  consola, al HUD y al mundo en pantallas estrechas (y a la etiqueta de coordenadas).
- **Solución propuesta**: mostrarlos solo en el menú (`index.html`) y, en partida, dejar un
  acceso discreto fuera del área de juego (o retirarlos del canvas). El enlace de evidencias
  ya existe en el menú.
- **Estado**: Detectado. **Responsable**: D (CSS/menú). **Revisor**: —

### Q-V5-021 — TextView no re-parte el texto al cambiar de tamaño (P2, §21)
- **Reproducido**: abrir la consola en 1280×720, redimensionar a 390×844: el registro sigue
  partido al ancho viejo (`95-console-1280.png` con líneas de 250 px dentro de un panel de
  760). Lo mismo puede afectar a cualquier TextView con ajuste de línea.
- **Solución propuesta**: invalidar y recalcular el wrap en `resize()` (D, `ui/TextView.js`).
- **Estado**: Detectado. **Responsable**: D. **Revisor**: —

### Q-V5-023 — Corazones y hambre diminutos en vertical (P2, §21)
- **Reproducido** (crítico ronda 2 + captura propia `h-390.png` 4×): a 390×844 cada corazón mide
  ~12 px porque el HUD escala con `tile_size` y en vertical la cámara se aleja (tile 55,7 px).
- **Solución**: suelo y techo en píxeles además del factor de tesela (`clamp(tile*0.30, 16, 30)`).
- **Estado**: En corrección (D). **Responsable**: D. **Revisor**: orquestador.

### Q-V5-024 — Insignias de versión y evidencias sobre el juego (P2, §21)
- **Reproducido**: en 390×844 tapaban corazones, consola y mundo (`c2-res-390x844.png`,
  `h-390.png`). En el menú el enlace decía «Etapa IV» con la etapa V en curso.
- **Solución**: retiradas de `game.html` (sólo menú); el enlace del menú dice «Evidencias Etapa V.5».
- **Prueba**: captura tras el cambio (`h-390.png` sin insignia); `h-1920.png` igual.
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 3.

### Q-V5-025 — `tileAt` devolvía la fila de arriba en el borde exacto (P3, §7.4)
- **Reproducido** (crítico ronda 1, `critico1/probe2.mjs` bloque `EDGE`): con la cámara en
  `fy` fraccionaria, el píxel del borde superior de una tesela se asignaba a la de encima.
- **Solución**: `ceil` en vez de `floor(+1)` y `tileAtExact` separado de `tileAt` (que conserva el
  recorte de alcance como asistencia de puntería).
- **Prueba**: sonda propia `g20-edge.mjs` → los 4 bordes devuelven la tesela dibujada.
- **Estado**: Corregido. **Responsable**: orquestador. **Revisor**: crítico ronda 2.

### Q-V5-022 — Flakiness residual del arnés (P2, §29)
- `etapa5-world-probe` falló una vez (24/25) y pasó a la siguiente (25/25) sin cambios de
  código; `consolidation-a` depende del reloj real. Hay que estabilizar las esperas y
  documentar el criterio (A).
- **Estado**: Detectado. **Responsable**: A. **Revisor**: —
