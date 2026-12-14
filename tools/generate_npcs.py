#!/usr/bin/env python3
"""
Genera el arte de Etapa V-C: habitantes patateros por profesión, cama,
ficha (moneda) y piezas del mod demo civilizacion-demo (miel/colmenar).

Pixel-art 100% original, sin dependencias (mismo Grid/PNG que
tools/generate_graphics.py). Semilla por pieza: cada profesión×variante
tiene su propio patrón de moteado; las variantes cambian tono de piel,
túnica y color del accesorio (gorra/sombrero/delantal), nunca solo un
tinte global.

Uso:  python3 tools/generate_npcs.py
Salida:
  assets/images/patatero-<prof>-<frame>.png        (variante 0, frames 0/1/2)
  assets/images/patatero-<prof>-v<1|2>-<frame>.png (variantes 1 y 2)
  assets/images/cama.png, ficha.png
  assets/images/miel-patatero.png, colmenar.png     (texturas del mod demo;
    el puente de mods busca assets/images/<texture>.png)
  mods/civilizacion-demo/miel-patatero.png          (copia junto al mod)
Sin dependencias externas.
"""

import hashlib
import os
import random
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")
MOD_DIR = os.path.join(ROOT, "mods", "civilizacion-demo")


def C(hex_color, alpha=255):
    s = hex_color.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)


def mix(c, other, t):
    return tuple(round(c[i] * (1 - t) + other[i] * t) if i < 3 else c[3]
                 for i in range(4))


class Grid:
    """Lienzo de píxeles. None = transparente (copia mínima del generador
    principal del repo para que este script sea autónomo)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [[None] * w for _ in range(h)]

    def set(self, x, y, color):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = color

    def get(self, x, y):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            return self.px[y][x]
        return None

    def rect(self, x, y, w, h, color):
        x0, y0 = int(round(x)), int(round(y))
        for yy in range(y0, y0 + int(round(h))):
            for xx in range(x0, x0 + int(round(w))):
                self.set(xx, yy, color)

    def line(self, x0, y0, x1, y1, color, thick=1):
        x0, y0, x1, y1 = map(lambda v: int(round(v)), (x0, y0, x1, y1))
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx - dy
        while True:
            for o in range(thick):
                self.set(x0 + o, y0, color)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 > -dy:
                err -= dy
                x0 += sx
            if e2 < dx:
                err += dx
                y0 += sy

    def ellipse(self, cx, cy, rx, ry, color):
        for yy in range(int(cy - ry - 1), int(cy + ry + 2)):
            for xx in range(int(cx - rx - 1), int(cx + rx + 2)):
                if ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1.0:
                    self.set(xx, yy, color)

    def poly(self, points, color):
        ys = [p[1] for p in points]
        for yy in range(int(min(ys)), int(max(ys)) + 1):
            xs = []
            for i in range(len(points)):
                x0, y0 = points[i]
                x1, y1 = points[(i + 1) % len(points)]
                if (y0 <= yy < y1) or (y1 <= yy < y0):
                    xs.append(x0 + (yy - y0) * (x1 - x0) / (y1 - y0))
            xs.sort()
            for i in range(0, len(xs) - 1, 2):
                for xx in range(int(round(xs[i])), int(round(xs[i + 1])) + 1):
                    self.set(xx, yy, color)

    def scale(self, sx, sy):
        out = Grid(max(1, int(round(self.w * sx))), max(1, int(round(self.h * sy))))
        for yy in range(out.h):
            src_y = min(self.h - 1, int(yy * self.h / out.h))
            for xx in range(out.w):
                src_x = min(self.w - 1, int(xx * self.w / out.w))
                out.set(xx, yy, self.px[src_y][src_x])
        return out

    def png(self):
        raw = bytearray()
        for row in self.px:
            raw.append(0)
            for c in row:
                if c is None:
                    raw.extend((0, 0, 0, 0))
                else:
                    raw.extend(c[:4])

        def chunk(tag, data):
            return (struct.pack(">I", len(data)) + tag + data +
                    struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

        ihdr = struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0)
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
                chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))

    def save(self, path):
        with open(path, "wb") as fh:
            fh.write(self.png())


def save(name, grid, w, h=None, directory=IMAGES):
    out = grid.scale(w / grid.w, (h or w) / grid.h)
    out.save(os.path.join(directory, name + ".png"))
    print("  %-34s %dx%d" % (name + ".png", out.w, out.h))


def seeded_rng(*parts):
    digest = hashlib.md5("|".join(str(p) for p in parts).encode()).hexdigest()
    return random.Random(int(digest[:8], 16))


# --------------------------------------------------------------------------- #
# Paletas por variante: piel de patata, túnica y acento del accesorio.
# profesión -> (túnica base, accesorio) por variante 0/1/2.
# --------------------------------------------------------------------------- #

SKINS = [
    ("#dcb078", "#c99a5c", "#a87c44"),   # clara moteada
    ("#c99a5c", "#b07f4a", "#8a5c39"),   # media
    ("#ecd3a0", "#dcb078", "#bd8c56"),   # dorada clara
]

PROFESSIONS = {
    # nombre: (túnicas por variante, color de accesorio por variante)
    "vecino": (["#5d7d3a", "#7a4a2e", "#3a6b7d"], ["#b8413f", "#d78a2e", "#8a5c39"]),
    "agricultor": (["#8a6b2e", "#5d7d3a", "#7d3a2e"], ["#e3b95a", "#c99a5c", "#d78a2e"]),
    "minero": (["#5a5a66", "#6b4a2e", "#445566"], ["#e8a51c", "#d75a4a", "#7db3c9"]),
    "herrero": (["#7a3b2e", "#4a4a55", "#5d4a2e"], ["#b8413f", "#2e6b7d", "#3a3a3a"]),
    "comerciante": (["#3a6b7d", "#7d2e4a", "#5d7d3a"], ["#b8413f", "#e8a51c", "#3a6b7d"]),
    "transportista": (["#6b5a3a", "#445566", "#7a4a2e"], ["#d78a2e", "#5d7d3a", "#b8413f"]),
}

DARK = C("#2e2015")
EYE = C("#241a10")
WOOD = C("#8a5c39")
WOOD_DARK = C("#5d3b22")
METAL = C("#9aa39e")
METAL_DARK = C("#626b66")
LEAF = C("#55a271")
LEAF_DARK = C("#2e6b50")


def patatero(profession, variant, frame):
    """Habitante patatero de frente (3/4): cuerpo-oveja... cuerpo de patata
    redondeado con cara, brazos cortos y piernas; el frame mueve piernas y
    balancea el cuerpo (0 idle, 1 paso A, 2 paso B). El ACCESORIO cambia la
    silueta por oficio, no solo el color."""
    prof_tunics, prof_accents = PROFESSIONS[profession]
    tunic = C(prof_tunics[variant])
    accent = C(prof_accents[variant])
    skin, skin_shade, skin_dark = (C(s) for s in SKINS[variant])
    bob = 1 if frame == 1 else 0
    g = Grid(24, 32)

    # Mochila del transportista DETRÁS de los hombros: asoma por los lados
    # y el rollo va sobre la cabeza (silueta inconfundible trasera).
    if profession == "transportista":
        pack = mix(tunic, WOOD_DARK, 0.35)
        g.rect(1, 12 - bob, 4, 11, pack)
        g.rect(19, 12 - bob, 4, 11, pack)
        g.rect(2, 14 - bob, 2, 3, WOOD)
        g.rect(20, 14 - bob, 2, 3, WOOD)
        g.rect(4, 3 - bob, 16, 4, C("#b08d5a"))       # rollo de mantas
        g.rect(4, 5 - bob, 16, 1, WOOD_DARK)
        g.rect(10, 3 - bob, 3, 4, WOOD_DARK)

    # Piernas (frame 0 juntas; 1 izquierda adelantada; 2 derecha).
    leg_y = 26 - bob
    if frame == 0:
        g.rect(8, leg_y, 3, 5, skin_dark)
        g.rect(13, leg_y, 3, 5, skin_dark)
        g.rect(8, leg_y + 5, 4, 1, DARK)
        g.rect(13, leg_y + 5, 4, 1, DARK)
    elif frame == 1:
        g.rect(7, leg_y, 3, 4, skin_dark)
        g.rect(7, leg_y + 4, 4, 1, DARK)
        g.rect(13, leg_y - 1, 3, 6, skin_dark)
        g.rect(12, leg_y + 5, 4, 1, DARK)
    else:
        g.rect(8, leg_y - 1, 3, 6, skin_dark)
        g.rect(8, leg_y + 5, 4, 1, DARK)
        g.rect(14, leg_y, 3, 4, skin_dark)
        g.rect(14, leg_y + 4, 4, 1, DARK)

    # Cuerpo de patata: óvalo vertical con sombreado lateral.
    g.ellipse(12, 16 - bob, 8.5, 10.5, skin)
    g.ellipse(9, 14 - bob, 4.5, 6.5, mix(skin, C("#ffffff"), 0.18))
    g.ellipse(17, 19 - bob, 3.5, 5.5, skin_shade)

    # Moteado de patata: semilla por profesión+variante (idéntico en los 3
    # frames: los píxeles se precomputan y el orden de dibujo no varía).
    rng = seeded_rng("patatero", profession, variant)
    spots = []
    for _ in range(26):
        spots.append((rng.randint(6, 18), rng.randint(8, 24)))
    for (sx, sy) in spots:
        if g.get(sx, sy - bob) == skin or g.get(sx, sy - bob) == mix(skin, C("#ffffff"), 0.18):
            g.set(sx, sy - bob, skin_shade)
            if rng.random() < 0.4:
                g.set(sx + 1, sy - bob, skin_dark)

    # Túnica: banda inferior del cuerpo + cinturón.
    g.rect(6, 21 - bob, 12, 5, tunic)
    g.rect(6, 21 - bob, 12, 1, mix(tunic, DARK, 0.25))
    g.rect(6, 20 - bob, 12, 1, WOOD_DARK)
    g.rect(11, 20 - bob, 2, 1, METAL)
    # Delantal de cuero del herrero SOBRE la túnica (panel frontal oscuro).
    if profession == "herrero":
        g.rect(8, 16 - bob, 8, 9, C("#4a3220"))
        g.rect(8, 16 - bob, 8, 1, C("#6b4a2e"))
        g.rect(9, 19 - bob, 6, 1, C("#6b4a2e"))
        g.set(11, 21 - bob, METAL); g.set(12, 21 - bob, METAL)

    # Cara (frente, hacia la derecha en los animales del repo; aquí 3/4).
    ey = 12 - bob
    g.rect(9, ey, 2, 2, EYE)
    g.rect(14, ey, 2, 2, EYE)
    g.set(9, ey, C("#ffffff")); g.set(14, ey, C("#ffffff"))
    g.rect(11, ey + 3, 3, 1, mix(skin_dark, EYE, 0.4))     # sonrisa leve
    g.set(17, ey + 2, mix(skin, C("#e08a7a"), 0.35))       # mejilla

    # Brazos cortos a los lados; el derecho baja hacia la herramienta.
    g.ellipse(4, 17 - bob, 2.2, 4, skin_shade)
    g.ellipse(20, 17 - bob, 2.2, 4, skin_shade)
    g.set(3, 20 - bob, skin_dark)
    hand = (21, 20 - bob)

    # --- Accesorio y sombrero por oficio (silueta propia) ---
    if profession == "vecino":
        # Brote de dos hojas + pañuelo al cuello (sin herramienta).
        g.line(12, 5 - bob, 12, 2 - bob, LEAF_DARK, 1)
        g.poly([(12, 3 - bob), (8, 1 - bob), (9, 5 - bob)], LEAF)
        g.poly([(12, 3 - bob), (16, 1 - bob), (15, 5 - bob)], LEAF)
        g.poly([(9, 15 - bob), (15, 15 - bob), (12, 19 - bob)], accent)
    elif profession == "agricultor":
        # Sombrero de paja de ala ancha + azada en la mano derecha.
        g.rect(3, 6 - bob, 18, 2, accent)
        g.rect(7, 4 - bob, 10, 3, accent)
        g.rect(7, 6 - bob, 10, 1, WOOD_DARK)
        hx, hy = hand
        g.line(hx, hy, hx + 1, hy + 7, WOOD, 2)
        g.poly([(hx - 1, hy + 6), (hx + 2, hy + 7), (hx + 1, hy + 10), (hx - 2, hy + 9)], METAL_DARK)
        g.set(hx, hy + 7, METAL)
    elif profession == "minero":
        # Casco con lámpara frontal + pico curvado.
        g.ellipse(12, 6 - bob, 7, 3.6, accent)
        g.rect(5, 7 - bob, 14, 1, mix(accent, DARK, 0.3))
        g.rect(10, 4 - bob, 4, 3, C("#ffe9a8"))
        g.rect(11, 5 - bob, 2, 2, C("#fff6d8"))
        hx, hy = hand
        g.line(hx, hy, hx + 1, hy - 6, WOOD, 2)
        g.poly([(hx - 1, hy - 8), (hx + 2, hy - 9), (hx + 3, hy - 6), (hx, hy - 5)], METAL)
        g.poly([(hx - 1, hy - 8), (hx - 3, hy - 5), (hx - 1, hy - 4), (hx, hy - 6)], METAL_DARK)
    elif profession == "herrero":
        # Cinta en la cabeza + martillo alzado (mano derecha arriba).
        g.rect(5, 7 - bob, 14, 2, accent)
        g.rect(5, 8 - bob, 14, 1, mix(accent, DARK, 0.35))
        hx, hy = 20, 12 - bob
        g.line(hx, hy + 4, hx, hy - 4, WOOD, 2)
        g.rect(hx - 2, hy - 7, 4, 4, METAL)
        g.rect(hx - 2, hy - 7, 4, 1, METAL_DARK)
        g.rect(hx + 1, hy - 6, 1, 2, METAL_DARK)
    elif profession == "comerciante":
        # Gorra con visera hacia la derecha + bolsa de fichas en el cinto
        # + ficha dorada en la mano.
        g.ellipse(11, 6 - bob, 6.5, 3.2, accent)
        g.rect(13, 7 - bob, 8, 2, mix(accent, DARK, 0.25))
        g.rect(5, 20 - bob, 4, 4, C("#e8c25a"))          # bolsa
        g.rect(6, 19 - bob, 2, 1, WOOD_DARK)
        g.set(7, 21 - bob, C("#fff1bd"))
        hx, hy = hand
        g.ellipse(hx + 1, hy + 1, 1.8, 1.8, C("#e8c25a"))
        g.set(hx + 1, hy + 1, C("#fff1bd"))
    elif profession == "transportista":
        # Gorra invertida (visera atrás) + morral al hombro y cuerda.
        g.ellipse(12, 6 - bob, 6.5, 3.2, accent)
        g.rect(3, 7 - bob, 5, 2, mix(accent, DARK, 0.25))
        g.rect(5, 14 - bob, 4, 5, C("#a87c4a"))          # morral lateral
        g.rect(5, 14 - bob, 4, 1, WOOD_DARK)
        g.line(7, 13 - bob, 8, 16 - bob, WOOD_DARK, 1)
        g.rect(6, 20 - bob, 12, 1, C("#b08d5a"))         # cuerda en la cintura
        g.set(12, 20 - bob, WOOD_DARK)

    # Contorno suave inferior (apoyo visual sin caja dura).
    for xx in range(7, 17):
        if g.get(xx, 26 - bob) is None:
            g.set(xx, 25 - bob, skin_shade)
    return g


def cama():
    """Cama lateral de 1 tesela: cabecero, colchón, manta roja y almohada.
    La mitad superior queda transparente (bloque atravesable y decorativo:
    se lee como mueble bajo, no como pared)."""
    g = Grid(24, 24)
    wood, dark = C("#8a5c39"), C("#5d3b22")
    g.rect(2, 10, 2, 13, wood)                  # cabecero
    g.rect(2, 10, 2, 1, dark)
    g.rect(2, 18, 20, 3, wood)                  # estructura
    g.rect(2, 20, 3, 3, dark)                   # patas
    g.rect(19, 20, 3, 3, dark)
    g.rect(3, 15, 19, 3, C("#f0e8d8"))          # colchón
    g.rect(3, 17, 19, 1, C("#d9ceb8"))
    g.rect(10, 15, 12, 3, C("#b8413f"))         # manta
    g.rect(10, 17, 12, 1, C("#8c2f35"))
    g.rect(4, 13, 6, 3, C("#fdfaf2"))           # almohada
    g.rect(4, 15, 6, 1, C("#cfd8dc"))
    g.rect(2, 18, 20, 1, mix(wood, dark, 0.4))
    rng = seeded_rng("cama")
    for _ in range(10):
        g.set(rng.randint(3, 21), rng.randint(15, 17), C("#e3d9c4"))
    return g


def ficha():
    """Ficha-moneda: disco dorado con brote de patata en relieve."""
    g = Grid(16, 16)
    gold, deep, lite = C("#e8c25a"), C("#a36b29"), C("#fff1bd")
    g.ellipse(8, 8, 7, 7, deep)
    g.ellipse(8, 8, 6, 6, gold)
    g.ellipse(8, 8, 4.4, 4.4, mix(gold, deep, 0.25))
    for yy in range(2, 14):
        for xx in range(2, 14):
            if (xx - 8) ** 2 + (yy - 8) ** 2 <= 49 and (xx - 8) ** 2 + (yy - 8) ** 2 > 36:
                if (xx + yy) % 2 == 0:
                    g.set(xx, yy, deep)
    g.line(8, 11, 8, 7, LEAF_DARK)
    g.poly([(8, 8), (5, 5), (7, 4)], LEAF)
    g.poly([(8, 8), (11, 5), (9, 4)], LEAF)
    g.set(5, 4, lite); g.set(4, 5, lite)
    return g


def miel():
    """Tarro de miel del apicultor (ítem del mod demo)."""
    g = Grid(16, 16)
    honey, deep, lite = C("#e8a51c"), C("#a36b29"), C("#ffd75e")
    g.rect(4, 6, 8, 8, honey)
    g.rect(4, 6, 8, 2, lite)
    g.rect(3, 4, 10, 3, C("#8a5c39"))           # tapa de madera
    g.rect(3, 4, 10, 1, C("#5d3b22"))
    g.rect(5, 9, 2, 4, lite)                    # brillo
    g.rect(4, 13, 8, 1, deep)
    g.poly([(10, 6), (13, 6), (12, 9), (11, 9)], honey)  # gota en el borde
    g.set(8, 8, C("#fff1bd"))
    return g


def colmenar():
    """Colmena de madera apilada (bloque del mod demo): cajas con listones,
    piquera oscura y dos abejas puntuales."""
    g = Grid(24, 24)
    wood, dark, honey = C("#c99a5c"), C("#6b4a2e"), C("#e8a51c")
    for row, y in enumerate((3, 9, 15)):
        g.rect(3, y, 18, 6, wood if row != 1 else mix(wood, honey, 0.3))
        g.rect(3, y, 18, 1, dark)
        g.rect(3, y + 5, 18, 1, dark)
        g.rect(6, y + 1, 2, 4, mix(wood, dark, 0.3))
        g.rect(16, y + 1, 2, 4, mix(wood, dark, 0.3))
    g.rect(10, 19, 4, 2, C("#241a10"))          # piquera
    g.rect(2, 2, 20, 2, dark)                   # tejadillo
    g.rect(2, 2, 20, 1, C("#3a2c1c"))
    for (bx, by) in ((19, 6), (5, 13), (20, 17)):
        g.set(bx, by, C("#241a10")); g.set(bx + 1, by, C("#ffd75e"))
        g.set(bx, by - 1, C("#ffffff")); g.set(bx + 1, by - 1, C("#ffffff"))
    return g


def main():
    os.makedirs(IMAGES, exist_ok=True)
    for profession in PROFESSIONS:
        for variant in (0, 1, 2):
            for frame in (0, 1, 2):
                name = (f"patatero-{profession}-{frame}" if variant == 0
                        else f"patatero-{profession}-v{variant}-{frame}")
                save(name, patatero(profession, variant, frame), 192, 256)
    save("cama", cama(), 256)
    save("ficha", ficha(), 128)
    save("miel-patatero", miel(), 128)
    save("colmenar", colmenar(), 256)
    # Copia junto al mod demo (el puente en vivo usa assets/images/, pero el
    # mod queda autosuficiente y legible como paquete).
    os.makedirs(MOD_DIR, exist_ok=True)
    save("miel-patatero", miel(), 128, directory=MOD_DIR)
    save("colmenar", colmenar(), 256, directory=MOD_DIR)
    print("generate_npcs: OK")


if __name__ == "__main__":
    main()
