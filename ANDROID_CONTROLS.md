# ANDROID_CONTROLS — Controles táctiles y multitáctil

Documentación del cluster táctil integrado tal como está en código:
`assets/js/shell/controls.js` (instalación, joystick y botones),
`assets/js/inputs.js` (estado de entrada y dueño del apuntado) y
`assets/styles/main.css` (presentación). Verificado en esta consolidación
con emulación CDP (3 punteros sintéticos), **sin dispositivo físico**: las
limitaciones están al final, declaradas.

## Modos de activación

El ajuste guardado es `touch: 'auto' | 'on' | 'off'`
(`assets/js/shell/worlds.js:14,285-304`, elegible en Opciones) y el
parámetro de URL manda sobre ese ajuste (`shell/game-shell.js:241-245`).
La segunda consolidación añadió al mismo objeto `mcp.settings.v1` dos
ajustes más, también en `#options`: `touchAimMode`
(`absolute` por defecto, o `relative`) y `stickDeadzone` (zona muerta del
stick, defecto `0.18`, rango `[0.05, 0.4]`)
(`shell/worlds.js:17-22,43-47`; UI en `assets/js/main.js:258-269`).

| Origen | Valor |
|---|---|
| `?touch=1` | fuerza activado (`on`) |
| `?touch=0` | fuerza desactivado (`off`) |
| Sin parámetro | ajuste guardado (defecto `auto`) |

Y `installTouchControls` solo crea el cluster si el modo es `on`, o si es
`auto` y el dispositivo se detecta táctil (`navigator.maxTouchPoints > 0`
o `(pointer: coarse)`) (`controls.js:128-149`). Con `off` no hay raíz en
el DOM: no se crea nada que pintar (`main.css:37-38`).

## Joystick analógico: UNA curva (segunda consolidación)

El stick de la izquierda usa **una sola transformación** para magnitud,
eje y salida digital — sin la doble zona muerta de la primera
consolidación (`controls.js:43-83`):

```
m       = magnitud cruda del pulgar en [0, 1] (distancia al centro / radio, recortada)
shaped  = clamp((m − dz) / (1 − dz), 0, 1)      con dz = stickDeadzone (defecto 0.18)
salida  = shaped ^ 1.6                           (signo del componente)
```

- **`axisX()`/`axisY()`** (`controls.js:72-92,321-334`): el vector crudo no
  sufre ningún corte previo; la única zona muerta es la de la curva, y por
  debajo de `dz` la salida es **0 exacto** (sin deriva). `dz` se lee del
  ajuste persistido al empezar cada gesto (`controls.js:99-113`), nunca
  por frame. `game.js` escala la aceleración horizontal con `axisX()`
  cuando el cluster está activo (`game.js:180-192`); el teclado físico
  sigue siendo digital todo/nada.
- **Digitales de la misma salida**: las teclas `a`/`d`/`s` mantenidas y el
  tap de salto al empujar arriba derivan de la salida ya moldeada con un
  único umbral `±0.55` (`STICK_DIGITAL_THRESHOLD`, `controls.js:64,337-348`).
  No hay segundo umbral sobre el valor crudo.
- **Valores de la curva** (dz = 0.18 por defecto):

  | Recorrido del stick | Salida | Digital |
  |---|---:|---|
  | 10 % | 0 (bajo la zona muerta) | — |
  | 50 % | **0.2219** | No (≤ 0.55) |
  | 80 % | ≈ 0.64 | Sí (> 0.55) |
  | 100 % | 1 | Sí |

  Limitación declarada y por diseño: a mitad de recorrido la salida es
  pequeña (0.2219); el stick es fino en el centro y gana precisión, a
  cambio de exigir más dedo para el digital completo.
- El pulgar se desplaza con variables CSS `--stick-x`/`--stick-y` en
  píxeles recortadas al aro (`controls.js:335` y `setThumb`); sin estilo
  inline de formas: la decide `main.css`.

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

## Apuntado con dueño por `pointerId`: absoluto (defecto) o relativo

El resto del canvas apunta como el ratón, pero con propiedad exclusiva
(`inputs.js:146-176,241-294`). El ajuste `touchAimMode` se lee **al empezar
cada gesto**, no por frame:

- El primer dedo táctil que toca el canvas se convierte en dueño
  (`aimPointerId`); los `pointermove` de **otros** dedos se ignoran hasta
  que el dueño suelta (`pointerup`/`pointercancel`/`lostpointercapture`
  lo libera y la mira se queda donde estaba). Mientras hay dueño, el ratón
  de escritorio no pisa la mira (`inputs.js:231-239`), y `clearKeys()`
  también libera el dueño y el ancla.
- **Absoluto** (`absolute`, defecto): la mira va al dedo,
  `mouse.x/y = posición del puntero` en el canvas.
- **Relativo** (`relative`): al bajar el dedo se ancla la posición del
  puntero y la de la mira, y esta se mueve desde ahí:
  `mira = anclaMira + (puntero − anclaPuntero) × 1.6`
  (`AIM_RELATIVE_SENSITIVITY = 1.6`, `inputs.js:156,265-275`), con clamp a
  los límites internos del canvas. Bajar el dedo **no** hace saltar la
  mira; soltar y volver a tocar **reancla** en la posición actual de la
  mira (no hay arrastre acumulado entre gestos).
- Apuntar nunca mina ni coloca en ningún modo: estos eventos solo fijan
  posición; la acción va por los botones del cluster.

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

## Construcción táctil de circuitos (Etapa IV)

La ingeniería nueva reutiliza las vías táctiles ya verificadas, sin
controles específicos nuevos:

- **Apuntar para colocar cables/componentes**: el apuntado absoluto o
  relativo (`inputs.js:146-176`, modo `touchAimMode`) fija la mira; los
  botones del cluster hacen colocar (virtual right) y minar/atacar (tecla
  `f` mantenida) como siempre (`controls.js:371-430`). Colocar un
  `cable-h`/`cable-v`/`cable-x` es colocar cualquier bloque apuntando a su
  tesela.
- **Llave**: con la llave en la mano, el interact táctil/ratón rota el
  facing o cicla `cable→cable-h→cable-v→cable-x` en vez de abrir menús
  (`shell/mechanisms.js:38,671-676,812-819`). En táctil, el camino es el
  mismo botón COLOCAR con la llave equipada en la hotbar.
- **Interfaces** (paneles de tolva/clasificador/fábrica/scoreboard):
  son vistas `ui/` sobre `camera.overlay`; con un menú bloqueante abierto
  el cluster se oculta y deja de emitir (`controls.js:238-268`), y el
  panel dibuja su propia hotbar. Interactuar con un componente
  configurable (repetidor, temporizador, sensores) abre su panel; con la
  llave en mano no abre: rota/cicla en su lugar.

> **Limitación declarada**: **no hay suite táctil específica nueva de la
> Etapa IV**. La construcción de circuitos se verifica por las sondas CDP
> de escritorio (`circuits-probe.mjs`, `automation-probe.mjs`,
> `mechanisms-probe.mjs`, esta última con clics sintéticos equivalentes
> al interact táctil), no con dedos sobre el cluster en hardware. Por
> eso esto se documenta como reutilización de vías verificadas, no como
> cobertura táctil nueva — igual que ya constaba para la Etapa III.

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
- **Curva suave en el centro**: con la zona muerta por defecto (0.18), al
  50 % del recorrido la salida es 0.2219 y el digital no salta hasta
  superar 0.55 (≈ 75 % del recorrido). Es el comportamiento diseñado de la
  curva `^1.6`, no un fallo; quien lo prefiera puede bajar `stickDeadzone`
  en Opciones (mínimo 0.05).
- **Verificación Etapa III**: sin cambios de controles en esta etapa.
  Alimentar/atacar animales y labrar/sembrar/cosechar reutilizan las
  mismas vías ya verificadas (botón de ataque `f`, clic derecho virtual
  para interactuar y apuntado absoluto/relativo), pero **no consta** una
  suite táctil específica de animales/agricultura en `verify-c` (sin
  referencias a animales o granjas en ese arnés): la interacción se
  verifica por CDP en `animals-probe.mjs`/`agriculture-probe.mjs`, no con
  dedos sobre el cluster. Declarado como limitación, no como cobertura.
- **Verificación Etapa IV**: sin cluster nuevo; ver § Construcción táctil
  de circuitos (llave, apuntado e interfaces reutilizan las vías
  anteriores; la sonda de mecanismos ejerce los clics por CDP).
