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
| Detectado / Reproducido | 12 |
| En corrección | 0 |
| Corregido | 0 |
| Verificado | 0 |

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
  cámara, fondo a pantalla completa, y `tile_offset_x` separado del vertical.
- **Pruebas**: capturas en 1920×1080 / 1366×768 / 844×390 / 390×844 / 768×1024 + física intacta.
- **Estado**: Reproducido. **Responsable**: orquestador. **Revisor**: —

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
- **Causa**: falta la conversión mundo→rejilla en el dibujo.
- **Solución**: pendiente (orquestador, junto con Q-V5-002).
- **Estado**: Reproducido. **Responsable**: orquestador. **Revisor**: —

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
