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
  | `pico.png` / `pico-piedra.png` | `pickaxe(tonees)` | 256×256 (cons2: antes 512; ~1,1 KB) |
  | `pala.png` | `shovel()` | 256×256 (cons2) |
  | `hacha.png` | `axe()` | 256×256 (cons2) |
  | `carbon.png` | `coal()` | 256×256 (cons2) |
  | `espada.png` | `sword()` | 256×256 (cons2) |
  | `stick.png` | `stick()` | 256×256 (cons2: antes 860×900) |
  | `crosshair.png` | `crosshair()` (l. 964) | **25×25** (el tamaño al que la dibuja `camera.js:167`) |
  | `workbench-gui.png` / `chest-gui.png` | `_parchment_panel()` + `workbench_gui()`/`chest_gui()` (cons2) | 352×352 / 352×332, ranuras a 2 px/unidad en las coords de las vistas |

  Verificación cons2 de las herramientas (capturas en el juego, ambas
  orientaciones, antes/después en la entrega de C): la versión cons1 del
  pico flotaba despegada del mango y recortada en x=27; la pala era una
  bola. Las cabezas nuevas son arcos/cuellos soldados al mango con margen
  ≥1 px al borde. Bajar de 512 a 256 ahorra ~2 KB por textura (medido:
  pico 3349→1141 B en el generador) y a tamaño de tesela (≤40 px) es
  indistinguible: se adoptó 256 para pico/pico-piedra/pala/hacha/espada/
  carbón y stick.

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

## Fuente Caskaydia: licencia real leída de la propia TTF (cons2)

- Único archivo de fuente: `assets/fonts/Caskaydia.ttf` (**2 834 952 bytes**),
  cargada como FontFace local `url(assets/fonts/${path}.ttf)` — ruta
  **relativa** desde cons2 (`assets/js/graphics/fonts.js:3-4`, commit
  `a404869`), para que funcione bajo subdirectorio (GitHub Pages) — y
  activada con `loadFont('Caskaydia')` en `game.js:22` y `main.js:19`.
- **Tabla `name` de la TTF** (parseada con `struct` en cons2, registros
  plataforma 3,1 y 1,0 idénticos): familia `CaskaydiaMono NFM`, subfamilia
  `Regular`, nombre completo `CaskaydiaMono NFM Regular`, PostScript
  `CaskaydiaMonoNFM-Regular`; ID 0 (copyright): «© 2021 Microsoft
  Corporation. All Rights Reserved.»; ID 9 (diseñador): `Aaron Bell`;
  ID 11 (URL del fabricante): `http://sajatypeworks.com`; ID 13 (texto de
  licencia): «Microsoft supplied font. You may use this font to create,
  display, and print content as permitted by the license terms or terms of
  use, of the Microsoft product, service, or content in which this font…»;
  ID 14 (URL de licencia): `https://scripts.sil.org/OFL`.
- **Tabla `OS/2`**: versión 4, `fsType = 0` (incrustación instalable),
  peso 400, vendor ID bytes `` ` \x00\x01\xff `` (ilegible tal cual).
  `maxp.numGlyphs = 14724` (`loca` 58 900 B, formato largo).
  Tablas grandes: `glyf` 2 391 140 B, `post` 255 517 B,
  `hmtx` 29 456 B, `cmap` 12 404 B, `name` 10 422 B.
- **Licencia identificable y distribuible (Etapa IV)**: es
  **CaskaydiaMono NFM** (variante Nerd Font de Cascadia Mono de Microsoft,
  rediseño de Aaron Bell / Saja Typeworks) y declara la **SIL Open Font
  License** (ID 14 apunta a `scripts.sil.org/OFL`, el texto canónico de la
  OFL 1.1). Desde la Etapa IV el repo incluye el fichero de licencia junto
  a la TTF: **`assets/fonts/LICENSE-Caskaydia.txt`**, compuesto a partir
  de los datos de la tabla `name` (IDs 0/7/8/9/13/14) leídos de la propia
  TTF; el texto canónico de la OFL vive en `scripts.sil.org/OFL` (no se
  descargó en la sandbox por falta de red: la ficha local lo identifica).
  Ya no es «licencia desconocida» ni falta el fichero: la ficha presente
  identifica la fuente y su licencia OFL declarada (sin reproducir el
  texto canónico completo, que vive en la URL oficial de arriba). No es
  fuente propia del proyecto.
- **Coste de carga medido** (arnés cons2, `PerformanceResourceTiming`,
  servidor local): `decodedBodySize = 2 834 952` B en una sola petición;
  `duration`/`transferSize` ≈ 0 en localhost (no representativo de red:
  el dato útil para A es el peso, 2,8 MB por arranque en frío).
- **Subconjunto (estudio, sin sustituir)**: `fontTools` **no está
  disponible** en este entorno (`import fontTools` → `ModuleNotFoundError`),
  así que por contrato no se crea `tools/subset_font.py` ni se sustituye la
  fuente. El charset realmente usado por la UI (auditoría de literales en
  `assets/js/**` + HTML de cons2) es: ASCII imprimible usado (95 distintos,
  subconjunto del total) + `áéíóúÁÉÍÓÚñ¡¿` + `×·—…` + flechas
  `←↑↓→↔` + `◆▸` + `«»°²º±§−` (estos dos últimos sobre todo en comentarios;
  `●`/`♥` **no** aparecen como texto: el HUD dibuja formas). Con ese
  subconjunto la fuente bajaría previsiblemente a decenas de KB (estimación
  **no medida**: falta fontTools para verificarla y para la captura de
  texto indistinguible que exige el contrato antes de cambiarla).

## Resumen por clase

| Clase | Origen | Reproducible |
|---|---|---|
| Texturas de bloques/items (clásicas y nuevas) | `generate_graphics.py` | Sí, sin dependencias |
| `horno.png`, `furnace-gui.png` | `generate_furnace*.py` | Sí |
| Variantes | `generate_variants.py` | Sí |
| `favicon.ico` | `generate_graphics.py` | Sí |
| X de cierre | Código (`ui/CloseButton.js`), sin PNG | N/A (no es imagen) |
| Fuente Caskaydia (`assets/fonts/`) | TTF local, autor externo (Aaron Bell/Microsoft) | **SIL OFL declarada en la tabla `name` (ID 14) y fichero `LICENSE-Caskaydia.txt` incluido desde la Etapa IV**; subset sin hacer (fontTools ausente) |
