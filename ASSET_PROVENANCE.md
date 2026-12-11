# ASSET_PROVENANCE — Origen de cada clase de recurso

Qué genera cada archivo del juego y de dónde sale, verificado en el repo:
no se declara propio lo que no lo es, y lo que no se puede verificar desde
el repo se dice tal cual.

## Pixel-art: generado por scripts Python sin dependencias

Todo el arte raster del juego (bloques, items, GUI, personaje, favicon) es
pixel-art original producido por los generadores de `tools/`:

```
python3 tools/generate_graphics.py      # texturas y GUI principales
python3 tools/generate_variants.py      # variantes en assets/images/variants/
python3 tools/generate_furnace.py       # bloque horno.png
python3 tools/generate_furnace_gui.py   # panel furnace-gui.png
```

- `tools/generate_graphics.py` dibuja con una rejilla propia (`Grid`,
  líneas 45-161) y guarda PNG sin librerías externas. `main()` (línea 991)
  emite las texturas clásicas (pasto, tierra, tronco, trigo por fases,
  steve, GUI de inventario y creativo, botones, agua…) y, desde la
  consolidación, las nuevas (líneas 1025-1035):

  | Salida (`assets/images/`) | Función generadora | Tamaño |
  |---|---|---|
  | `cofre.png` | `chest()` (l. 827) | 512×512 |
  | `bloque-comandos.png` | `command_block_new()` (l. 858) | 512×512 |
  | `pico.png` / `pico-piedra.png` | `pickaxe(tonees)` (l. 897) | 512×512 |
  | `pala.png` | `shovel()` (l. 909) | 512×512 |
  | `hacha.png` | `axe()` (l. 920) | 512×512 |
  | `carbon.png` | `coal()` (l. 931) | 512×512 |
  | `espada.png` | `sword()` (l. 945) | 512×512 |
  | `crosshair.png` | `crosshair()` (l. 964) | **25×25** (el tamaño al que la dibuja `camera.js:167`) |

  Verificado en disco: `crosshair.png` es PNG 25×25 y `cofre.png` 512×512.
  Las entradas correspondientes viven en `assets/js/graphics/game_assets.js`
  (`bloque-comandos` l. 17, `cofre` l. 37, `pico`/`pico-piedra`/`pala`/
  `hacha`/`carbon` l. 45-49, `crosshair` l. 63).
- `tools/generate_furnace.py:49` guarda `horno.png` (400) y
  `tools/generate_furnace_gui.py:69` guarda `furnace-gui.png` (352×332).
- `tools/generate_variants.py` (`main()`, l. 210) escribe las variantes en
  `assets/images/variants/`.
- El favicon se genera desde el mismo script (`generate_graphics.py:1037-1044`).

Afirmación de autoría, con su alcance exacto (`ARCHITECTURE.md:71-72`):
«Todo el arte del juego es pixel-art original generado por estos scripts
salvo la fuente». No se usaron assets de Minecraft píxel a píxel; el tema
propio (papas, brotes, empanadillas) es el sello del proyecto
(`README.md:80`). Si un PNG no tiene función generadora en `tools/`, no
debe darse por reproducible: el caso real fue `close-button.png` (abajo).

## Botón de cierre: sin imagen, dibujado por código

`assets/images/close-button.png` **no existe** en el árbol integrado y
ningún generador lo produce: era un huérfano sin función generadora y se
retiró en la consolidación. La X actual la dibuja `ui/CloseButton.js` con
dos trazos gruesos (nunca texto ni imagen), con estados
normal/hover/presionado (`CloseButton.js:41-78`); tamaño por defecto
34×34 unidades de canvas y el llamador garantiza el área táctil al
colocarlo (`CloseButton.js:11-12`). Es el único botón de cierre: lo usan
inventario, horno, mesa, cofre y creativo.

## Fuente Caskaydia: licencia NO verificable desde el repo

- Único archivo de fuente: `assets/fonts/Caskaydia.ttf` (2,8 MB), cargada
  como FontFace local `url(/assets/fonts/${path}.ttf)` por
  `assets/js/graphics/fonts.js:3-4` y activada con
  `loadFont('Caskaydia')` en `game.js:22` y `main.js:19`.
- **No hay fichero de licencia, `COPYING` ni `NOTICE` en el repo**
  (búsqueda sin resultados fuera de `.git`). Por tanto, desde este
  repositorio la licencia de la fuente es **no verificable**: no se afirma
  que sea propia, libre ni de ningún titular concreto. Si se publica el
  juego, conviene añadir el texto de licencia del autor de Caskaydia junto
  al TTF antes de distribuir.
- Es la única clase de recurso no generada por los scripts de `tools/`
  (ver la salvedad de `ARCHITECTURE.md:71-72` arriba).

## Resumen por clase

| Clase | Origen | Reproducible |
|---|---|---|
| Texturas de bloques/items (clásicas y nuevas) | `generate_graphics.py` | Sí, sin dependencias |
| `horno.png`, `furnace-gui.png` | `generate_furnace*.py` | Sí |
| Variantes | `generate_variants.py` | Sí |
| `favicon.ico` | `generate_graphics.py` | Sí |
| X de cierre | Código (`ui/CloseButton.js`), sin PNG | N/A (no es imagen) |
| Fuente Caskaydia (`assets/fonts/`) | TTF local, autor externo | **Licencia no verificable desde el repo** |
