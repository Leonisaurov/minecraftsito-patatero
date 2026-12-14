# CIVILIZATION — Mundo habitado (Etapa V)

Etapa V convierte el sandbox en un mundo con vida más allá del jugador:
**aldeas** con casas, granjas y puestos; **habitantes** con nombre, oficio,
casa, rutinas y memoria básica (`NPCS.md`); **economía** de trueque con
ficha (`PROFESSIONS.md`); **estructuras explorables** con botín
(`STRUCTURES.md`); y un **mapa** con marcadores de lo descubierto.

## Cómo se juega

- **Hablar**: clic derecho (o toque) sobre un habitante cercano. El diálogo
  muestra su nombre, profesión y qué está haciendo *de verdad*, un tema de
  conversación, su encargo si lo tiene y el botón de comerciar.
- **Comerciar**: desde el diálogo (o la facada `economy.openTrade`). Los
  precios buenos cambian: compra lo que le sobra y vende lo que produce.
- **Encargos**: acepta entregando materiales y cobra la recompensa una sola
  vez, sin seguir ninguna línea argumental.
- **Mapa**: comando `/mapa` (también botón en táctil vía la consola): mapa
  real del terreno explorado con marcadores de aldeas y estructuras
  descubiertas. Los marcadores se guardan por mundo.
- **Tu propia aldea**: coloca una `cama` y usa `/hogar`; registra un
  `horno`/`cofre`/`trabajo` con `/trabajo <tipo>` y asigna habitantes con
  casa y puesto. Tus construcciones están protegidas: nadie cosecha ni pica
  fuera de las zonas que registres como granja/mina/taller.
- **Demos jugables** (no contaminan partidas): `demo-aldea`,
  `demo-agricultor`, `demo-comercio`, `demo-herreria`, `demo-navegacion`,
  `demo-expedicion` (+ las ocho de ingeniería de la Etapa IV).

## Qué simula y qué no (honesto)

- Lejos de ti, los habitantes se **suspenden** (no gastan CPU ni producen
  en tu ausencia): al volver, están donde los dejaste, con su inventario y
  sus relaciones. No hay producción offline ni colapsos por abandono.
- El hambre y el sueño son necesidades amables: sin comida no mueren.
- Las profesiones **no inventan objetos**: todo sale de un bloque roto, una
  receta, un contenedor o un trueque definido. El comercio es atómico y sin
  bucles infinitos (verificado por sondas de conservación).
- Las aldeas **no aparecen dentro de tus construcciones**: cualquier región
  con ediciones tuyas queda vetada para siempre (con un margen de seguridad
  conservador sobre la huella real).

## Para desarrolladores de mods

Registros nuevos en `mods/api.js` (con rollback al desactivar el mod):
`registerProfession`, `registerActivity`, `registerInhabitantType`,
`registerTrade`, `registerDialogue`, `registerStructure`,
`registerLootTable`, `registerQuest`, `registerWorkplace`,
`registerSettlementRule`, `registerNeed`, `registerMarkerKind`.
El mod `mods/civilizacion-demo/` demuestra una profesión completa
(apicultor patatero: actividad, trueque, diálogo y estructura) usando solo
APIs públicas. Las firmas exactas y el ctx de actividades están en
`ETAPA5_CONTRACTS.md` y en las cabeceras de `game/professions.js`,
`shell/npcs.js`, `shell/economy.js` y `shell/structures.js`.

## Limitaciones conocidas

- Sin dispositivo Android físico en esta máquina: el tacto se verificó por
  emulación CDP (diálogo, comercio y mapa), no en hardware real.
- La navegación planifica escaleras pero la física de entidades no trepa
  por ellas (usa peldaños).
- La fuente del juego sigue siendo la completa (el subconjunto reproducible
  quedó pendiente: sin `fontTools` en el entorno y sin sacrificar glifos).
- No hay exportación/importación de mundos como UI en esta etapa: el
  formato por claves por mundo está auditado en `SAVE_FORMAT.md`.
