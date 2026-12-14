# STRUCTURES — Estructuras, generación y exploración (Etapa V)

## Compatibilidad de generación (no rompe mundos viejos)

La **generación de terreno no cambia**: `map.js` intacto, `genVersion`
intacto, semillas y ediciones existentes seguras. Las estructuras son una
capa posterior: colocaciones deterministas que **solo añaden** bloques
(origen `'mod'`, persistidos en el delta de ediciones) donde la plantilla
escribe, adaptadas al suelo real por columna. Una región ya explorada sin
ediciones del jugador *puede* recibir su estructura la primera vez que el
escaneo la alcanza tras actualizar — nunca sobre una construcción tuya
(ver veto abajo), porque solo escribe sobre aire/vegetación/nivelación.

## Colocaciones deterministas

- Regiones de 48×48 teselas. Para cada región y estructura registrada,
  `candidateFor` tira `alea(semillaMundo|structId|rx,ry|s1)`: frecuencia,
  desplazamiento y bioma (`map.biomeAt`) salen solo de esa semilla — mismo
  resultado exploremos la región en el orden que sea.
- El escaneo (1/s, máx. 1 materialización) solo mira las regiones alrededor
  del jugador. Al materializar: **veto permanente** si hay cualquier
  edición fuera del baseline generado dentro de la huella expandida
  (huella de aldea = 48 + márgenes; la aldea máxima escribe hasta x+46).
  El veto se siembra al instalar desde `map.cords` y en vivo desde
  `map.onSet` (orígenes `player`, `undefined` y `mod` ajeno — coherente en
  ambos caminos; lo que escribe el propio host durante su build no cuenta).
- **Anti-solape**: lo ya construido tiene su bbox real; nada nuevo ni manual
  (`buildAt`) lo pisa (queda `skipped/solape-estructura`).
- La colocación se **registra antes de construir**; si el proceso muere a
  mitad, al recargar la colocación `built:false` se **reanuda** en vez de
  quedar zombi. Si su definición ya no existe (mod apagado), queda con
  `error` registrado y el arranque sigue intacto.
- Persistencia: `mcp.world.structures.<id>` v1
  `{placements:[{id,structId,rx,ry,x,y,seedStr,built,skipped,bbox,…}]}`.
  Los bloques `mod` fuerzan el guardado del delta de ediciones tras
  construir (sin eso desaparecerían al recargar).

## Estructuras vanilla (`game/structures.js`)

Con `registerStructure({id, biomes?, frequency?, build(ctx)})` (+ tablas
`registerLootTable`): `aldea-llanura` y `aldea-bosque` (casas con cama y
cofre, almacén/taller, granja de trigo maduro, puesto de mercado y
habitantes asignados a hogar/puesto), `ruina`, `cabana`, `mina-vieja`
(galería con menas registradas) y `santuario-patatero`. El ctx de
construcción ofrece `set/local`, foto de superficies y nivelación por
columna, `chest(x,y,tabla)`, `settlement/home/workplace` y
`spawnNpc({profession, role:'home'|'work'})`.

## Botín

Una sola tirada por cofre y colocación, con semilla
`seedStr|loot|coord`: llenar el cofre al construir y marcarlo en la
colocación. Si al construir no había facade de cofre, la tirada queda en
`lootPending` y se **drena al instalar** con la facade presente (entrega
exacta, idempotente, deduplicada por coordenada). Romper y recolocar el
bloque cofre NO re-tira: nace vacío.

## Exploración y mapa (`shell/exploration.js`, `ui/MapView.js`)

Marcadores persistidos por mundo (`mcp.world.markers.<id>`, kinds
`aldea/estructura/hogar/manual`): las colocaciones y asentamientos se
descubren solos a <20 teselas. `/mapa` abre un mapa **real**: muestrea
`map.getXY` cada 2 teselas en una caja de 129×129 alrededor del jugador
(con caché), dibuja el terreno por tipo de bloque, los marcadores y tu
flecha. No genera chunks nuevos para «pintar el mundo»: solo lee lo que la
generación ya produjo en esa caja.
