# ANDROID_CONTROLS — Controles táctiles y multitáctil

Documentación del cluster táctil integrado tal como está en código:
`assets/js/shell/controls.js` (instalación, joystick y botones),
`assets/js/inputs.js` (estado de entrada y dueño del apuntado) y
`assets/styles/main.css` (presentación). Verificado en esta consolidación
con emulación CDP (3 punteros sintéticos), **sin dispositivo físico**: las
limitaciones están al final, declaradas.

## Modos de activación

El ajuste guardado es `touch: 'auto' | 'on' | 'off'`
(`assets/js/shell/worlds.js:16-29,270-278`, elegible en Opciones) y el
parámetro de URL manda sobre el ajuste (`shell/game-shell.js:237-243`):

| Origen | Valor |
|---|---|
| `?touch=1` | fuerza activado (`on`) |
| `?touch=0` | fuerza desactivado (`off`) |
| Sin parámetro | ajuste guardado (defecto `auto`) |

Y `installTouchControls` solo crea el cluster si el modo es `on`, o si es
`auto` y el dispositivo se detecta táctil (`navigator.maxTouchPoints > 0`
o `(pointer: coarse)`) (`controls.js:128-149`). Con `off` no hay raíz en
el DOM: no se crea nada que pintar (`main.css:37-38`).

## Joystick analógico (historia en dos capas)

El stick de la izquierda es analógico de verdad para el eje X, y mantiene
además la salida digital clásica por compatibilidad:

- **`axisX()`** (`controls.js:49-62`): lectura en `[-1, 1]` con zona muerta
  `STICK_DEADZONE = 0.22`. Dentro de la zona muerta devuelve `0`; fuera,
  renormaliza linealmente a `[0, 1]` en magnitud:
  `sign(v) * min(1, (|v| - 0.22) / (1 - 0.22))`.
  - Ojo a las dos zonas muertas: el cálculo geométrico del dedo ya aplica
    un corte previo de `0.22 * radius` (`controls.js:276`), y `analogAxis`
    vuelve a aplicar la misma constante sobre el valor normalizado.
- **`axisY()`** existe con la misma función (`controls.js:52-55,280`), pero
  el cableado de juego usa el eje X: `game.js` lee `axisX()` y escala la
  aceleración horizontal con esa magnitud cuando el cluster está activo
  (`controls.js:44-47` lo documenta; `game.js:157` consume el analógico y
  lo pone a 0 si hay menú bloqueante o pulsación suprimida).
- **Salida digital mantenida**: además del eje analógico, el stick sigue
  manteniendo las teclas `a`/`d`/`s` (y emite el tap de salto con `w`/
  espacio al empujar arriba) según umbrales `±0.38` sobre el componente
  normalizado (`controls.js:283-317`). Teclado físico = digital; stick =
  analógico en magnitud + digital en estado.
- El pulgar se desplaza con variables CSS `--stick-x`/`--stick-y` en
  píxeles recortadas al aro (`controls.js:174-189`); sin estilo inline de
  formas: la decide `main.css`.

## Botones de acción y simultaneidad

A la derecha van cuatro botones (`controls.js:371-430`), cada uno con su
`pointerId` dueño registrado en `active` (`zona -> pointerId`,
`controls.js:167-172`): soltar un dedo solo libera **su** zona
(`releaseZone`, `controls.js:206-224`), nunca la de otro dedo.

| `data-action` | En el encargo | Efecto real | `aria-label` |
|---|---|---|---|
| `attack` | MINAR | Mantiene la tecla `f` (`ATTACK_KEY`) pulsada mientras dura el dedo (`controls.js:400-402`) | `Tecla f` |
| `interact` | COLOCAR | `setVirtualButton('right', down)`: fija el botón derecho **sin tocar** `mouse.x/y` ni emitir mousedown sintético (`controls.js:398-399`; `inputs.js:136-138`) | `Ratón derecho` |
| `jump` | SALTAR | Tap de borde de la tecla espacio (dos frames, para no rebotar en bucle) (`controls.js:191-204,403-404`) | `Tecla espacio` |
| `inventory` | — | Tap de la tecla `e` (`controls.js:405-406`) | `Tecla e` |

Los botones no reciben foco (`tabIndex = -1`, `controls.js:385-388`) para
que un tap no robe el foco del canvas y espacio «pulse» el botón en vez de
saltar. `pointercancel`, `pointerleave`, `lostpointercapture` y `blur`
liberan todo lo retenido (`controls.js:342-367,416-422,226-236`;
`inputs.js:256`).

**Simultaneidad verificada (emulación)**: mover con el stick + apuntar con
otro dedo + acción con un tercero funcionan a la vez, porque cada dedo es
dueño de su zona y de su puntero (arnés C, ver `TESTING.md`). Esto se
probó con punteros sintéticos CDP; no con hardware.

## Apuntado absoluto con dueño por `pointerId`

El resto del canvas apunta como el ratón, pero con propiedad exclusiva
(`inputs.js:145-148,212-240`):

- El primer dedo táctil que toca el canvas se convierte en dueño
  (`aimPointerId`) y fija `mouse.x/y` en coordenadas del canvas.
- Los `pointermove` de **otros** dedos se ignoran hasta que el dueño
  suelta (`pointerup`/`pointercancel`/`lostpointercapture` lo libera y la
  mira se queda donde estaba).
- Mientras hay dueño táctil, el ratón de escritorio no pisa la mira
  (`inputs.js:202-210`).
- Apuntar nunca mina ni coloca: estos eventos solo fijan posición; la
  acción va por los botones del cluster.
- `clearKeys()` también libera el dueño (`inputs.js:124-130`).

## Comportamiento bajo menús

Si `isUiBlocking()` es cierto (consola, inventario, horno, mesa, cofre,
creativo o cualquier vista modal), el cluster se oculta y deja de emitir
(`controls.js:238-268`):

- `syncBlocked()` alterna la clase `mcp-touch-blocked` (CSS la oculta y la
  hace inerte, `main.css:74-82`) y pone `aria-hidden`.
- En la transición a bloqueado suelta todas las zonas retenidas
  (`releaseAll` + `clearKeys` + `clearVirtualButtons`): al cerrar el menú
  **nada se rearma solo**; hace falta un nuevo `pointerdown`.
- `guard()` se evalúa en cada evento táctil: con menú abierto libera todo
  y devuelve falso, así que un dedo que se mueve con el menú abierto no
  actúa sobre el mundo. En `game.js`, una pulsación iniciada dentro de un
  menú queda además suprimida hasta soltar (`suppressHeld` consumido en
  `game.js:138,157,211`), corrección del crítico en `6e3c009`.

## Safe-area y viewport

- Ambas páginas declaran
  `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
  (`index.html:6`, `game.html:6`).
- El cluster aplica padding con los insets seguros de la pantalla:
  `max(16px, env(safe-area-inset-*))` en escritorio/grande y
  `max(12px/10px, env(...))` en pantallas pequeñas
  (`main.css:54-57,247-250`).
- `touch-action: none` en el cluster, el stick y los botones para que el
  navegador no se quede los gestos (`main.css:62,107,140,174`).

## Limitaciones honestas

- **Sin dispositivo real**: la verificación multitáctil de esta sesión es
  emulación CDP con 3 punteros sintéticos (ver `TESTING.md`). El
  comportamiento con hardware, en particular la entrega de eventos
  `pointercancel` de cada fabricante/OEM, queda pendiente de prueba en
  dispositivo físico.
- La detección `auto` depende de `maxTouchPoints`/`pointer: coarse`: un
  portátil con pantalla táctil puede activar el cluster en `auto` aunque
  se juegue con ratón; para eso están `?touch=0` y el ajuste `Nunca`.
- El eje Y analógico se calcula y se expone (`axisY()`), pero el
  movimiento vertical del juego sigue siendo digital (arriba = salto por
  tap, abajo = tecla `s` mantenida).
