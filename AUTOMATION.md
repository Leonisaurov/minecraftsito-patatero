# AUTOMATION — Ingeniería, circuitos y automatización (visión general)

La Etapa IV junta tres sistemas que se componen entre sí:

- **Señales** (`CIRCUITS.md`): niveles 0..15 por cables y componentes. Un
  tick lógico de 100 ms, presupuesto de 1500 evaluaciones, radio activo
  ≤64 teselas. Responde a «¿qué está pasando?».
- **Transporte** (`TRANSPORT.md`): tolvas, conductos y clasificadores que
  mueven ítems de contenedor en contenedor con transferencias atómicas
  (sin pérdidas). Responde a «¿a dónde va esto?».
- **Máquinas** (`MACHINES.md`): horno automático, fábrica, segadora y
  máquinas de mods que transforman. Responde a «¿qué se convierte en qué?».

Los **mecanismos físicos** (puerta que se abre con señal, pistón que
empuja ≤4 bloques, plataforma lanzadera) viven en `shell/mechanisms.js`
y se alimentan de las señales de `CIRCUITS.md`; su contrato completo
está en `CIRCUITS.md` § Facing/con la llave y en `MOD_API.md`
§ Ingeniería (`registerBlockMobility`).

## Cómo combinarlos: tres recetas

### 1. Granja automática completa

1. Planta tus cultivos. Una `segadora` cosecha en su área de 5×5 cada
   2 s y guarda la cosecha en su buffer (`MACHINES.md` § Segadora);
   solo replanta si le queda semilla en ese mismo buffer.
2. Una `tolva` bajo la segadora retira la cosecha hacia un `conducto`.
3. El conducto entrega en un `cofre`. Si quieres separar: un
   `clasificador` con filtro deja pasar el trigo al cofre y desvía el
   resto a la derecha de su facing.
4. Opcional, con señal: un `sensor-cultivo` junto a la granja da 15
   cuando hay algo maduro vecino (`signals.js:290-301`). Conéctalo a una
   lámpara-señal para ver el estado sin acercarte, o a la entrada de un
   bloque de comandos `signal-level` que avise por consola.

La demo `?world=demo-granja` trae este circuito montado.

### 2. Circuito con scoreboard y bloques de comandos

1. Un `contador` alimentado por un `temporizador` (o por una placa) suma
   pulsos; su salida es el valor mod 16 (`CIRCUITS.md` § Componentes).
2. Guardas el valor con `/scoreboard players set …` desde un bloque de
   comandos, o comparas con `/execute if score <t> <obj> matches <rango>
   run …` (sintaxis real en `COMMANDS.md` § Etapa IV: rangos `n`, `n..`,
   `..n`, `n..m`, encadenable hasta profundidad 8).
3. El bloque de comandos en cadena (modo `chain`, hasta profundidad 8,
   presupuesto global 8/tick) reacciona, y al tener éxito emite **15
   durante un tick** por su puerto virtual trasero: enciende una
   lámpara-aviso o mueve un pistón una sola vez.
4. Si el eslabón debe reaccionar solo si el anterior salió bien, márcalo
   `conditional`: ojo, un bloque inicial (sin predecesor) ejecuta igualmente
   — es el eslabón inicial documentado (`game/commandblock.js:287-296`).

La demo `?world=demo-programable` muestra la cadena completa.

### 3. Almacén ordenado por señal

1. Tolva → conducto → clasificador como en `TRANSPORT.md` § Tutorial.
2. Añade un `sensor-inventario` junto al cofre: su salida es el llenado
   (sobre el total de ranuras). Cuando el cofre se llena, el sensor sube;
   un `comparador` contra un cable atenuado fija el umbral.
3. El comparador alimenta la tolva de entrada vía `powerInto`: señal > 0
   para la tolva automáticamente cuando el destino está casi lleno. El
   almacén se autolimita sin que tengas que vigilarlo.

Idea alternativa: el llenado se vuelca también al marcador con
`/scoreboard` desde un bloque `signal-level` sobre el sensor, para
consultarlo con `/execute if score …` en otros bloques.

## Mundos demo de la Etapa IV

Ocho recorridos efímeros (no se guardan), lanzados con
`game.html?world=demo-<nombre>` (`shell/demo-worlds.js:26-37`):

| Mundo | Qué enseña |
|---|---|
| `demo-puerta` | Placa → cable → puerta automática |
| `demo-logica` | AND/OR/XOR/NOT con palancas |
| `demo-almacen` | Tolva + conductos + clasificador |
| `demo-fundicion` | Horno automático alimentado |
| `demo-granja` | Segadora + transporte |
| `demo-programable` | Cadena de bloques de comandos por facing |
| `demo-mod` | Prensa y sensor del mod de prueba |
| `demo-contador` | Contador mod 16 con reset |

Nota técnica (verificada): las demos se colocan **después** de instalar
circuits/auto/machines, porque esos hosts se suscriben a `map.onSet` sin
hidratar bloques previos (`shell/game-shell.js:352-355`).

## Límites que comparten los tres sistemas

- Radio activo ≤64 teselas del jugador en circuitos, transporte y
  máquinas: lo que queda lejos está suspendido, no «funcionando offline»
  (`shell/circuits.js:17,268`; `shell/machines.js:24,40`).
- Presupuestos por tick: 1500 evaluaciones de señal, 8 comandos de
  bloque, 200 máquinas procesadas en el host de máquinas.
- Nada se pierde en silencio: el transporte es atómico con rollback al
  origen (`TRANSPORT.md` § Contrato); las máquinas consumen solo al
  completar con hueco (`MACHINES.md`); un conducto que alcanza su TTL de
  64 saltos se detiene **visible**.

## Lectura recomendada

`CIRCUITS.md` (señales y lógica) → `TRANSPORT.md` (mover) →
`MACHINES.md` (transformar) → `COMMANDS.md` § Etapa IV (scoreboard,
execute, cmdblocks) → `MOD_API.md` § Ingeniería (registrar componentes,
máquinas, adaptadores y movilidad desde un mod).
