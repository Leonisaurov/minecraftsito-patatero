#!/usr/bin/env python3
"""
Genera TODO el arte del juego desde cero, en pixel-art original.

No se usa ninguna imagen de Minecraft (ni de otros juegos) como referencia
pixel a pixel: solo se conserva la *idea* general (bloques cuadriculados,
paletas tierra/verde/madera, personaje de bloques, ranuras de inventario)
para que el juego se reconozca como del mismo género sin ser un calcado.

El tema propio del juego ("patatero") se usa como sello distintivo:
papas, brotes,emoji de "PUM", etc.

Uso:  python3 tools/generate_graphics.py
Salida: assets/images/*.png  y  favicon.ico
Sin dependencias externas.
"""

import math
import os
import random
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")


# --------------------------------------------------------------------------- #
# Utilidades de color y raster
# --------------------------------------------------------------------------- #

def C(hex_color, alpha=255):
    s = hex_color.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)


def mix(c, other, t):
    return tuple(round(c[i] * (1 - t) + other[i] * t) if i < 3 else c[3]
                 for i in range(4))


class Grid:
    """Lienzo de píxeles. None = transparente."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [[None] * w for _ in range(h)]

    def set(self, x, y, color):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = color

    def get(self, x, y):
        if 0 <= x < self.w and 0 <= y < self.h:
            return self.px[y][x]
        return None

    def rect(self, x, y, w, h, color):
        x0, y0 = int(round(x)), int(round(y))
        x1, y1 = int(round(x + w)), int(round(y + h))
        for yy in range(y0, y1):
            for xx in range(x0, x1):
                self.set(xx, yy, color)

    def frame(self, x, y, w, h, color, t=1):
        self.rect(x, y, w, t, color)
        self.rect(x, y + h - t, w, t, color)
        self.rect(x, y, t, h, color)
        self.rect(x + w - t, y, t, h, color)

    def line(self, x0, y0, x1, y1, color):
        x0, y0, x1, y1 = map(lambda v: int(round(v)), (x0, y0, x1, y1))
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx - dy
        while True:
            self.set(x0, y0, color)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 > -dy:
                err -= dy
                x0 += sx
            if e2 < dx:
                err += dx
                y0 += sy

    def ellipse(self, cx, cy, rx, ry, color, fill=True):
        x0, x1 = int(cx - rx - 1), int(cx + rx + 1)
        y0, y1 = int(cy - ry - 1), int(cy + ry + 1)
        for yy in range(y0, y1 + 1):
            for xx in range(x0, x1 + 1):
                d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
                if d <= 1.0 if fill else 0.80 <= d <= 1.20:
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

    def noise(self, x, y, w, h, palette, rng):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self.set(xx, yy, rng.choice(palette))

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
            raw.append(0)  # filtro "none"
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


# Pequeña fuente 3x5 para los pocos textos que aparecen en el arte.
FONT = {
    "A": ("010", "101", "111", "101", "101"), "B": ("110", "101", "110", "101", "110"),
    "C": ("011", "100", "100", "100", "011"), "D": ("110", "101", "101", "101", "110"),
    "E": ("111", "100", "110", "100", "111"), "F": ("111", "100", "110", "100", "100"),
    "G": ("011", "100", "101", "101", "011"), "H": ("101", "101", "111", "101", "101"),
    "I": ("111", "010", "010", "010", "111"), "L": ("100", "100", "100", "100", "111"),
    # V6-C: la M de 3 columnas (101/111/111/101/101) se leía como H con el
    # relleno central a tamaño real. M de 5 columnas, claramente distinta.
    "M": ("10001", "11011", "10101", "10001", "10001"),
    "N": ("101", "111", "111", "111", "101"),
    "O": ("010", "101", "101", "101", "010"), "P": ("110", "101", "110", "100", "100"),
    "R": ("110", "101", "110", "101", "101"),
    "S": ("011", "100", "010", "001", "110"), "T": ("111", "010", "010", "010", "010"),
    "U": ("101", "101", "101", "101", "111"), "V": ("101", "101", "101", "101", "010"),
    "!": ("010", "010", "010", "000", "010"), " ": ("000", "000", "000", "000", "000"),
}


def text(g, x, y, word, color, scale=1, spacing=1):
    for ch in word.upper():
        rows = FONT.get(ch, FONT[" "])
        for ry, row in enumerate(rows):
            for rx, bit in enumerate(row):
                if bit == "1":
                    g.rect(x + rx * scale, y + ry * scale, scale, scale, color)
        x += (len(rows[0]) + spacing) * scale
    return x


def save(name, grid, w, h=None):
    """Escala con vecino más cercano al tamaño que espera el juego."""
    out = grid.scale(w / grid.w, (h or w) / grid.h)
    out.save(os.path.join(IMAGES, name + ".png"))
    print("  %-18s %4dx%-4d -> %4dx%-4d" % (name + ".png", grid.w, grid.h, out.w, out.h))


# --------------------------------------------------------------------------- #
# Paletas propias (parecidas en "familia", distintas en valores y patrón)
# --------------------------------------------------------------------------- #

GRASS = ["#24533e", "#2e6b50", "#3c855e", "#55a271", "#75bd80"]
DIRT = ["#553723", "#70492d", "#8a5c39", "#a57446", "#bd8c56", "#d0a26d"]
STONE = ["#4c5450", "#626b66", "#7b847d", "#969e95", "#b3b9af"]
LEAF = ["#1e5437", "#2c7046", "#3e8c55", "#57a967", "#79c17d"]
WOOD = ["#6d4826", "#865b2f", "#a2733c", "#bd8c4b", "#d6a660"]
BARK = ["#4b3320", "#644528", "#7d5732", "#9a6c3e"]
GOLD = ["#a36b29", "#c6923c", "#e3b95a", "#f2d484", "#fff1bd"]
CORAL = ["#8c2f35", "#b8413f", "#d75a4a", "#ed7d62"]

WHITE = C("#fbf1d8")
CREAM = C("#f2dfb4")
SHADOW = C("#3a2718")


# --------------------------------------------------------------------------- #
# Bloques
# --------------------------------------------------------------------------- #

def grass_block():
    g = Grid(24, 24)
    rng = random.Random(11)
    for x in range(24):
        border = 12 + int(round(1.8 * math.sin(x * 0.55))) + rng.choice([-1, 0, 0, 1])
        for y in range(24):
            if y < border:
                g.set(x, y, C(rng.choice(GRASS)))
            elif y == border:
                g.set(x, y, C(rng.choice([GRASS[1], GRASS[2], DIRT[4]])))
            else:
                g.set(x, y, C(rng.choice(DIRT)))
    for x, y in [(2, 7), (5, 6), (9, 8), (13, 5), (17, 7), (21, 6)]:
        for k in range(3):
            g.set(x + (k // 2), y - k, C(GRASS[3 if k < 2 else 4]))
    for x, y in [(4, 3), (11, 4), (19, 2)]:
        g.set(x, y, C("#fff4c9"))
        g.set(x + 1, y, C("#f0d98e"))
    for x, y in [(3, 17), (12, 16), (19, 18)]:
        g.ellipse(x + 1, y + 1, 2.2, 1.4, C("#c7945e"))
        g.set(x + 1, y, C("#e6bb82"))
        g.set(x + 2, y + 2, C("#9d6c42"))
    return g


def dirt_block():
    g = Grid(24, 24)
    rng = random.Random(23)
    g.noise(0, 0, 24, 24, [C(c) for c in DIRT[:3]], rng)
    for cy in range(2, 24, 5):
        for cx in range(2, 24, 5):
            x = (cx + (cy // 5) % 2) % 24
            g.ellipse(x, cy, 2.8, 2.1, C(DIRT[0]))
            g.ellipse(x, cy - 0.3, 2.2, 1.6, C(rng.choice(DIRT[3:6])))
            g.set(x - 1, cy - 1, C(DIRT[5]))
            g.set(x + 1, cy + 1, C(DIRT[1]))
    for _ in range(16):
        g.set(rng.randrange(24), rng.randrange(24), C("#d8ad78"))
    return g


def cobblestone_block():
    """Etapa V.5 (C): adoquines angulosos con mortero visible.

    La versión histórica usaba óvalos sobre un fondo apenas más oscuro y
    leía como piedra lisa. Bloques rectangulares escalonados, con luz arriba
    y sombra abajo, mantienen el contorno grueso y regular.
    """
    g = Grid(24, 24)
    rng = random.Random(37)
    g.rect(0, 0, 24, 24, C(STONE[0]))  # mortero
    for row, y in enumerate((1, 8, 15)):
        xs = (2, 9, 16) if row % 2 == 0 else (-2, 5, 12, 19)
        for x in xs:
            w, h = 6 + rng.randrange(0, 2), 6 + rng.randrange(0, 2)
            g.rect(x, y, w, h, C(STONE[1]))
            g.rect(x + 1, y + 1, w - 2, h - 2, C(rng.choice(STONE[2:5])))
            g.rect(x + 1, y + 1, w - 2, 1, C(STONE[4]))
            g.rect(x, y + h - 1, w, 1, C(STONE[0]))
            g.set(x + 1, y + 3, C(STONE[4]))
            g.set(x + w - 2, y + 2, C(STONE[0]))
    for x, y in [(6, 6), (20, 13), (10, 20)]:
        g.set(x, y, C("#5d7d5a"))
    return g


def command_block():
    g = Grid(24, 24)
    rng = random.Random(41)
    g.rect(0, 0, 24, 24, C("#3b2b22"))
    g.rect(2, 2, 20, 20, C("#6b6257"))
    g.noise(3, 3, 18, 18, [C(c) for c in STONE[1:4]], rng)
    g.frame(2, 2, 20, 20, C("#c8b78d"))
    for x, y in [(2, 2), (20, 2), (2, 20), (20, 20)]:
        g.rect(x, y, 2, 2, C("#d6a660"))
    # runa: papa luminosa con brote
    g.ellipse(12, 13, 6, 5, C("#1d6f68"))
    g.ellipse(12, 13, 4.6, 3.8, C("#43b8a6"))
    g.set(10, 12, C("#bff5dd"))
    g.set(14, 13, C("#bff5dd"))
    g.rect(11, 6, 2, 3, C("#3e8c55"))
    g.set(13, 5, C("#79c17d"))
    return g


def wood_planks():
    """Etapa V.5 (C): tablones horizontales, no ladrillos.

    La textura histórica repetía un remate oscuro cada 4 píxeles que leía
    como aparejo de ladrillo. Ahora son 4 tablas de 8 píxeles con surco
    horizontal, veta de bajo contraste y una única unión vertical por tabla.
    """
    g = Grid(32, 32)
    rng = random.Random(53)
    g.rect(0, 0, 32, 32, C(WOOD[2]))
    for p in range(4):
        y = p * 8
        g.rect(0, y, 32, 8, C(WOOD[2]))
        g.rect(0, y, 32, 1, C(WOOD[0]))
        g.rect(0, y + 1, 32, 1, C(WOOD[3]))
        # Una sola unión, discretísima, en lugar de dos remates por fila.
        joint = (p * 11 + 5) % 28 + 2
        g.rect(joint, y + 1, 1, 7, C(WOOD[1]))
        g.set(joint + 1, y + 2, C(WOOD[3]))
        for _ in range(7):
            gx = rng.randrange(1, 30)
            gy = y + 2 + rng.randrange(0, 6)
            g.rect(gx, gy, rng.randrange(2, 6), 1,
                C(rng.choice([WOOD[1], WOOD[3]])))
        if p == 1:
            g.ellipse(21, y + 5, 2.6, 1.4, C(WOOD[1]))
            g.ellipse(21, y + 5, 1.5, 0.8, C(WOOD[3]))
            g.set(21, y + 5, C(WOOD[0]))
    return g


def log_side():
    """Etapa V.5 (C): corteza con surcos verticales, no tablero/barril."""
    g = Grid(32, 32)
    rng = random.Random(59)
    g.noise(0, 0, 32, 32, [C(c) for c in BARK[1:]], rng)
    # Surcos verticales continuos con ondulación suave y contraste alto.
    for base in range(1, 32, 4):
        for y in range(32):
            xx = base + (1 if math.sin(y * 0.28 + base * 0.7) > 0.4 else 0)
            g.set(xx, y, C("#33200f"))
            g.set(xx + 1, y, C(BARK[0]))
            g.set(xx + 2, y, C("#a97b45"))
    for cx, cy in [(8, 9), (23, 22)]:
        g.ellipse(cx, cy, 4.4, 5.6, C("#241609"))
        g.ellipse(cx, cy, 3.2, 4.3, C("#8a5a2c"))
        g.ellipse(cx, cy, 1.9, 2.8, C("#c08a45"))
        g.set(cx, cy, C("#e3b95a"))
    return g


def leaves():
    g = Grid(24, 24)
    rng = random.Random(61)
    g.noise(0, 0, 24, 24, [C(c) for c in LEAF[:3]], rng)
    for cx, cy in [(6, 6), (18, 5), (7, 17), (18, 18), (12, 12)]:
        for dx, dy in ((-2, -2), (2, -2), (-2, 2), (2, 2)):
            g.ellipse(cx + dx, cy + dy, 2.6, 2.6, C(rng.choice(LEAF[2:5])))
        g.ellipse(cx, cy, 1.6, 1.6, C(LEAF[4]))
    for _ in range(14):
        g.set(rng.randrange(24), rng.randrange(24), None)  # huecos
    return g


def flower():
    """Etapa V.5 (C): flor más pequeña dentro de la tesela.

    La flor histórica ocupaba casi la tesela completa y parecía más alta que
    el propio jugador. Se dejan márgenes transparentes (x=6..18, y=5..23)
    para que la planta lea ~0.7 teselas sin tocar la generación del terreno.
    """
    g = Grid(24, 24)
    stem = C(LEAF[1])
    g.rect(11, 11, 2, 12, stem)
    g.rect(11, 11, 1, 12, C(LEAF[0]))
    g.poly([(11, 17), (8, 14), (6, 15), (8, 18), (11, 18)], C(LEAF[3]))
    g.poly([(14, 19), (17, 16), (19, 17), (17, 20), (14, 20)], C(LEAF[2]))
    g.line(8, 18, 11, 17, stem)
    g.line(17, 17, 14, 19, stem)
    for dx, dy in [(0, -4), (-4, -1), (4, -1), (-2, 3), (2, 3)]:
        px, py = 12 + dx, 10 + dy
        g.ellipse(px, py, 2.6, 2.6, C(CORAL[1]))
        g.ellipse(px - 0.5, py - 0.5, 1.9, 1.9, C(CORAL[2]))
        g.set(px - 1, py - 1, C(CORAL[3]))
    g.ellipse(12, 10, 2.8, 2.8, C("#a86f29"))
    g.ellipse(12, 10, 2.1, 2.1, C(GOLD[2]))
    g.set(12, 9, C(GOLD[4]))
    return g


def ladder():
    g = Grid(20, 24)
    for x in (2, 16):
        for y in range(24):
            g.set(x, y, C(BARK[2] if y % 4 else BARK[0]))
            g.set(x + 1, y, C(BARK[3] if y % 3 else BARK[1]))
            if y % 4 == 2:
                g.set(x - 1, y, C(BARK[0]))
    for y in (5, 11, 17):
        g.rect(3, y, 14, 3, C(WOOD[2]))
        g.rect(3, y, 14, 1, C(WOOD[4]))
        g.rect(3, y + 3, 14, 1, C(WOOD[0]))
        for x in (2, 16):
            g.rect(x, y, 2, 3, C("#6b4a2c"))
            g.set(x, y, C(WOOD[4]))
    return g


def wheat(stage):
    g = Grid(24, 22)
    top = [17, 12, 8, 5][stage]
    stalk = C("#96703a")
    g.rect(12, top, 2, 21 - top, stalk)
    g.rect(12, top, 1, 21 - top, C("#b98a4a"))
    g.poly([(12, 19), (8, 16), (4, 17), (8, 21), (12, 21)], C(LEAF[2]))
    g.poly([(14, 17), (18, 14), (22, 15), (18, 19), (14, 19)], C(LEAF[3]))
    if stage == 0:
        g.poly([(12, 15), (9, 12), (6, 13), (9, 16)], C(LEAF[3]))
        return g
    g.poly([(12, 13), (8, 10), (5, 11), (9, 14)], C(LEAF[1]))
    if stage >= 2:
        g.poly([(14, 10), (18, 7), (21, 8), (18, 11)], C(LEAF[2]))
    if stage == 1:
        g.ellipse(13, top, 2, 3, C(LEAF[3]))
        return g
    grain = GOLD[2] if stage == 3 else LEAF[3]
    grain_hi = GOLD[4] if stage == 3 else LEAF[4]
    grain_lo = GOLD[1] if stage == 3 else LEAF[1]
    for i in range(5):
        y = top + i * 2
        g.rect(10, y, 5, 2, C(grain))
        g.set(9, y + 1, C(grain_hi))
        g.set(15, y + 1, C(grain_lo))
        g.set(11, y, C(grain_hi))
        g.set(13, y + 1, C(grain_hi))
    g.rect(11, top - 2, 3, 2, C(grain_hi))
    g.line(12, top - 2, 12, top - 4, C(grain_lo))
    if stage == 3:
        g.rect(9, top + 1, 1, 1, C("#2d7d78"))
        g.rect(15, top + 1, 1, 1, C("#2d7d78"))
    return g


def stick():
    g = Grid(28, 28)
    for i in range(21):
        x, y = 3 + i, 25 - i
        g.rect(x, y, 3, 3, C(BARK[1]))
        g.rect(x, y + 2, 3, 1, C(BARK[0]))
        g.rect(x, y, 3, 1, C(BARK[3]))
    for x, y in [(9, 19), (16, 12), (22, 6)]:
        g.rect(x, y, 2, 2, C(BARK[2]))
    # Punta sin hoja verde (cons2): la hoja leía como brote en la mano;
    # queda una punta biselada oscura en la misma diagonal.
    g.rect(23, 5, 3, 3, C(BARK[0]))
    g.rect(24, 4, 2, 2, C(BARK[3]))
    return g


def shop():
    g = Grid(20, 18)
    # puesto:
    g.rect(1, 12, 18, 5, C(WOOD[2]))
    g.rect(1, 12, 18, 1, C(WOOD[4]))
    g.rect(1, 16, 18, 2, C(BARK[1]))
    for x in range(2, 19, 3):
        g.rect(x, 13, 1, 3, C(WOOD[0]))
    g.rect(3, 8, 14, 4, C(WOOD[1]))            # frontal del puesto
    g.rect(3, 8, 14, 1, C(WOOD[3]))
    for x in (5, 10, 15):
        g.rect(x, 9, 1, 3, C(WOOD[0]))
    g.rect(1, 5, 2, 8, C(BARK[2]))
    g.rect(17, 5, 2, 8, C(BARK[2]))
    for x in range(1, 19):
        g.set(x, 5, C(CORAL[1]) if (x // 2) % 2 else CREAM)
        g.set(x, 6, C(CORAL[2]) if (x // 2) % 2 else C("#fff4d8"))
        g.set(x, 7, C(CORAL[0]) if (x // 2) % 2 else C("#d9c9a8"))
    # letrero de papa
    g.rect(5, 1, 10, 4, C("#4b3320"))
    g.rect(6, 2, 8, 2, C("#e3b95a"))
    g.set(8, 2, C("#7d5732"))
    g.set(11, 3, C("#7d5732"))
    g.rect(9, 0, 2, 1, C(LEAF[3]))
    return g


def workbench():
    g = Grid(24, 24)
    rng = random.Random(67)
    g.rect(0, 0, 24, 24, C("#4b3320"))
    g.rect(2, 2, 20, 20, C(WOOD[2]))
    g.rect(2, 2, 20, 1, C(WOOD[4]))
    g.rect(2, 21, 20, 1, C(WOOD[0]))
    for x in range(3, 21):
        g.set(x, 20, C(WOOD[1] if x % 3 else WOOD[3]))
    # sierra
    g.line(5, 18, 17, 6, C("#8fa3a4"))
    g.line(6, 18, 18, 6, C("#d9ded7"))
    g.rect(16, 4, 5, 3, C("#7d5732"))
    g.set(17, 5, C(WOOD[4]))
    # martillo
    g.line(4, 5, 16, 17, C("#8a5a2c"))
    g.rect(16, 16, 6, 3, C("#9aa19d"))
    g.rect(17, 16, 1, 3, C("#c6ccc6"))
    # sello de papa
    g.ellipse(9, 13, 3.4, 2.6, C("#a36b29"))
    g.ellipse(9, 13, 2.6, 1.9, C(GOLD[2]))
    g.set(8, 12, C(GOLD[4]))
    for x, y in ((2, 2), (21, 2), (2, 21), (21, 21)):
        g.set(x, y, C("#d6a660"))
    return g


def bomb(state):
    g = Grid(16, 16)
    rng = random.Random(71 + state)
    body = [C(GOLD[2]), C(GOLD[3]), C("#6f6a63")][state]
    edge = [C("#7a4a20"), C("#9a6a22"), C("#3f3b37")][state]
    hi = [C(GOLD[4]), C("#fff6d0"), C("#8e8980")][state]
    g.ellipse(8, 10, 6.2, 5.2, edge)
    g.ellipse(8, 10, 5.2, 4.3, body)
    g.set(6, 8, hi)
    g.set(7, 7, hi)
    # mecha
    g.line(8, 5, 11, 2, C("#4b3320"))
    if state < 2:
        spark = C("#fff1bd") if state == 1 else C("#d75a4a")
        g.set(11, 1, spark)
        g.set(12, 2, C(GOLD[3] if state == 0 else GOLD[4]))
    else:
        g.line(5, 9, 9, 12, C("#3f3b37"))
        g.set(13, 2, C("#9aa19d"))
        g.set(14, 1, C("#c6ccc6"))
    # faja con "PUM"
    g.rect(2, 8, 12, 7, C("#4b3320") if state != 2 else C("#2e2b28"))
    g.rect(3, 9, 10, 5, CREAM if state != 2 else C("#55514c"))
    mark = C("#b8413f") if state != 2 else C("#2e2b28")
    g.rect(7, 9, 2, 3, mark)
    g.rect(7, 13, 2, 1, mark)
    g.set(4, 11, C("#d75a4a") if state != 2 else C("#55514c"))
    g.set(12, 11, C("#d75a4a") if state != 2 else C("#55514c"))
    return g


def cat_flower():
    g = Grid(40, 40)
    fur = C("#f2c99f")
    edge = C("#b97f56")
    inner = C("#d77d75")
    light = C("#fbe4c6")
    for pts in ([(7, 18), (9, 5), (18, 14)], [(22, 14), (31, 5), (33, 18)]):
        g.poly(pts, edge)
    for pts in ([(9, 16), (11, 7), (16, 13)], [(24, 13), (29, 7), (31, 16)]):
        g.poly(pts, fur)
    for pts in ([(10, 14), (11, 9), (15, 13)], [(25, 13), (29, 9), (30, 14)]):
        g.poly(pts, inner)
    g.ellipse(20, 24, 14, 13, edge)
    g.ellipse(20, 23, 13, 12, fur)
    g.ellipse(20, 27, 10, 7, light)
    for ex in (15, 26):
        g.ellipse(ex, 22, 4.2, 4.6, edge)
        g.ellipse(ex, 22, 3.4, 3.8, WHITE)
        g.ellipse(ex, 23, 2.2, 2.6, C("#2d7d78"))
        g.ellipse(ex, 23, 1.2, 1.6, C("#202b2c"))
        g.set(ex - 1, 20, WHITE)
    g.poly([(18, 28), (23, 28), (20.5, 31)], C("#c97163"))
    g.line(20, 31, 18, 33, edge)
    g.line(21, 31, 23, 33, edge)
    for y in (27, 30):
        g.line(5, y, 12, y, edge)
        g.line(28, y, 35, y, edge)
    for dx, dy in ((-3, 0), (3, 0), (0, -3), (0, 3)):
        g.ellipse(32 + dx, 7 + dy, 2.6, 2.6, C("#b79bd8"))
        g.set(32 + dx, 7 + dy, C("#e0d0f2"))
    g.ellipse(32, 7, 2.0, 2.0, C(GOLD[3]))
    g.set(32, 7, C(GOLD[4]))
    return g


def empanadilla_card():
    """Etapa V.5 (C): ítem pixel-art transparente, sin cartel ni texto.

    El icono histórico era un reclamo publicitario con marco y fondo beige;
    aquí es una empanadilla de media luna con repulgue y papa asomando, como
    el resto de ítems del juego. Fondo transparente y cuadrado para que la
    hotbar no lo deforme.
    """
    g = Grid(24, 24)
    # Cuerpo: media luna tostada con cara plana arriba.
    g.ellipse(12, 15, 10, 7, C("#7a4d24"))
    g.ellipse(12, 14, 9, 6, C(GOLD[1]))
    g.ellipse(12, 12, 8, 4, C(GOLD[2]))
    g.rect(4, 17, 16, 1, C("#a36b29"))
    # Costura oscura y repulgue con muescas alternas: se lee incluso a 32 px.
    g.rect(4, 10, 16, 2, C("#6d4020"))
    for i in range(6):
        x = 5 + i * 3
        g.rect(x, 9, 2, 3, C("#8a5c39"))
        g.set(x, 9, C(GOLD[4]))
        g.set(x + 1, 10, C(GOLD[3]))
    # Papa asomando por la unión.
    g.rect(9, 8, 3, 2, C("#d8b06b"))
    g.rect(14, 8, 2, 2, C("#f0d89a"))
    g.set(10, 8, C("#fff1bd"))
    # Brillo y brote verde: sello "patatero".
    g.set(7, 14, C(GOLD[4]))
    g.set(8, 15, C("#fff1bd"))
    g.rect(11, 22, 1, 2, C(LEAF[2]))
    g.set(12, 21, C(LEAF[3]))
    return g


def steve_classic():
    """Steve dibujado a mano, de frente y con expresión neutra."""
    g = Grid(16, 16)
    hair = C("#3f2a17")
    hair2 = C("#5c3f24")
    skin = C("#e0a476")
    skin2 = C("#c58a5e")
    nose = C("#a96f49")
    white = C("#fffaf0")
    pupil = C("#3659b8")
    shirt = C("#0aa3a3")
    shirt2 = C("#007d7d")
    light = C("#25c5c2")
    pants = C("#2f3336")
    pants2 = C("#6f7375")

    # pelo: gorro plano con mechón a los lados
    g.rect(2, 0, 12, 4, hair)
    g.rect(3, 1, 10, 3, hair2)
    g.rect(2, 3, 2, 4, hair)
    g.rect(12, 3, 2, 4, hair)

    # cara
    g.rect(4, 3, 8, 8, skin)
    g.rect(4, 3, 8, 1, skin2)
    g.rect(4, 10, 8, 1, skin2)

    # cejas (clave para que no parezca alarmado)
    g.rect(5, 4, 3, 1, hair)
    g.rect(9, 4, 3, 1, hair)
    # ojos: blanco 3x2 con pupila azul de 1x2, mirada al frente
    g.rect(5, 5, 3, 2, white)
    g.rect(9, 5, 3, 2, white)
    g.rect(6, 5, 1, 2, pupil)
    g.rect(10, 5, 1, 2, pupil)
    # nariz y boca recta
    g.rect(7, 7, 2, 1, nose)
    g.rect(6, 8, 4, 1, skin2)
    g.set(7, 8, nose)
    g.set(8, 8, nose)

    # camisa y brazos
    g.rect(3, 11, 10, 2, shirt)
    g.rect(3, 11, 10, 1, light)
    g.rect(3, 12, 10, 1, shirt2)
    g.rect(1, 11, 2, 2, skin)
    g.rect(13, 11, 2, 2, skin)

    # pantalón
    g.rect(3, 13, 10, 3, pants)
    g.rect(4, 14, 2, 1, pants2)
    g.rect(9, 14, 2, 1, pants2)
    return g


# --------------------------------------------------------------------------- #
# Interfaz
# --------------------------------------------------------------------------- #

def inventory_gui():
    """Re-eskin del inventario respetando las coordenadas de inventory.js."""
    g = Grid(313, 294)
    rng = random.Random(83)
    g.rect(0, 0, 313, 294, C("#3b2b22"))
    g.rect(3, 3, 307, 288, C(WOOD[1]))
    g.rect(6, 6, 301, 282, C(WOOD[2]))
    g.rect(9, 9, 295, 276, C("#e7d6ae"))     # pergamino
    g.frame(9, 9, 295, 276, C("#f5e7c4"))
    g.frame(11, 11, 291, 272, C("#c2a97d"))
    # costura punteada y remates en las esquinas
    for x in range(17, 297, 6):
        g.set(x, 15, C("#cbb083"))
        g.set(x, 279, C("#cbb083"))
    for y in range(17, 278, 6):
        g.set(15, y, C("#cbb083"))
        g.set(298, y, C("#cbb083"))
    for cx, cy in ((15, 15), (298, 15), (15, 279), (298, 279)):
        g.rect(cx - 2, cy - 2, 5, 5, C("#d6a660"))
        g.set(cx, cy, C("#4b3320"))
    for _ in range(90):
        x, y = rng.randrange(13, 300), rng.randrange(13, 281)
        g.set(x, y, C(rng.choice(["#d9c69b", "#efe0bd"])))
    # pestaña superior
    g.rect(60, 0, 193, 14, C("#4b3320"))
    g.rect(62, 2, 189, 10, C("#865b2f"))
    g.frame(62, 2, 189, 10, C("#d6a660"))
    text(g, 142, 4, "MOCHILA", C("#f2d484"))
    # marco del retrato (inventory.js dibuja al personaje en 67,85 de 50x50)
    g.rect(62, 80, 62, 62, C("#8a6b45"))
    g.rect(64, 82, 58, 58, C("#d9c69b"))
    g.frame(64, 82, 58, 58, C("#f5e7c4"))
    # flecha de crafteo
    g.rect(226, 68, 22, 4, C("#8a6b45"))
    g.rect(228, 69, 18, 2, C("#d6a660"))
    g.poly([(245, 63), (252, 70), (245, 77)], C("#8a6b45"))
    g.poly([(246, 66), (249, 70), (246, 74)], C("#f2d484"))
    text(g, 156, 30, "CRAFT", C("#7a4a3a"))

    def slot(cx, cy):
        cx, cy = int(cx), int(cy)
        g.rect(cx - 1, cy - 1, 30, 30, C("#7a5f3d"))
        g.rect(cx, cy, 28, 28, C("#b9a37b"))
        g.rect(cx + 1, cy + 1, 26, 26, C("#cdbb92"))
        g.frame(cx + 1, cy + 1, 26, 26, C("#9d845c"))
        g.rect(cx + 2, cy + 2, 24, 1, C("#f5e7c4"))
        g.rect(cx + 2, cy + 25, 24, 1, C("#a88f68"))

    for y in range(3):
        for x in range(9):
            slot(14.25 + 31.75 * x, 148.5 + 31.75 * y)
    for x in range(9):
        slot(14.25 + 31.75 * x, 251.25)
    for y in range(2):
        for x in range(2):
            slot(156 + 31.75 * x, 46 + 31.75 * y)
    slot(254.5, 63.4)
    return g


def creative_gui():
    """Fondo del creativo (Etapa V.5 C): MISMA familia que inventory.png.

    Antes era un panel morado ajeno al resto. Ahora marco de madera,
    pergamino, ranuras y banda de título calcados del inventario, con el teal
    del juego como acento. Las coordenadas de las 4x9 + 3x9 + hotbar NO cambian.
    """
    g = Grid(360, 330)
    rng = random.Random(97)
    g.rect(0, 0, 360, 330, C("#3b2b22"))
    g.rect(3, 3, 354, 324, C(WOOD[1]))
    g.rect(6, 6, 348, 318, C(WOOD[2]))
    g.rect(9, 9, 342, 312, C("#e7d6ae"))
    g.frame(9, 9, 342, 312, C("#f5e7c4"))
    g.frame(11, 11, 338, 308, C("#c2a97d"))
    for _ in range(120):
        g.set(rng.randrange(13, 347), rng.randrange(13, 317),
            C(rng.choice(["#d9c69b", "#efe0bd"])))
    for x in range(17, 343, 6):
        g.set(x, 15, C("#cbb083"))
    for y in range(17, 316, 6):
        g.set(15, y, C("#cbb083"))
        g.set(344, y, C("#cbb083"))
    for cx, cy in ((15, 15), (344, 15), (15, 315), (344, 315)):
        g.rect(cx - 2, cy - 2, 5, 5, C("#d6a660"))
        g.set(cx, cy, C("#4b3320"))
    # Banda de título: mismas altura y rotulación que «MOCHILA».
    g.rect(88, 0, 184, 14, C("#4b3320"))
    g.rect(90, 2, 180, 10, C(WOOD[1]))
    g.frame(90, 2, 180, 10, C("#d6a660"))
    text(g, 166, 4, "CREATIVO", C("#f2d484"))
    # Franja de pestañas (los Botones reales los dibuja shell/creative.js).
    g.rect(12, 16, 336, 18, C("#e0cba1"))
    g.frame(12, 16, 336, 18, C("#c2a97d"))
    g.rect(13, 32, 334, 1, C("#2d7d78"))
    # Separador y placa del nombre del item señalado.
    g.rect(12, 176, 336, 3, C("#2d7d78"))
    text(g, 14, 181, "MOCHILA", C("#7a4a3a"))
    g.rect(200, 176, 148, 15, C("#e7d6ae"))
    g.frame(200, 176, 148, 15, C("#25a5a2"))

    def slot(cx, cy):
        cx, cy = int(cx), int(cy)
        g.rect(cx - 1, cy - 1, 30, 30, C("#7a5f3d"))
        g.rect(cx, cy, 28, 28, C("#b9a37b"))
        g.rect(cx + 1, cy + 1, 26, 26, C("#cdbb92"))
        g.frame(cx + 1, cy + 1, 26, 26, C("#9d845c"))
        g.rect(cx + 2, cy + 2, 24, 1, C("#f5e7c4"))
        g.rect(cx + 2, cy + 25, 24, 1, C("#a88f68"))

    # Paleta: 9x4. Inventario del jugador: 3x9 + hotbar.
    for y in range(4):
        for x in range(9):
            slot(12 + 38 * x, 38 + 34 * y)
    for y in range(3):
        for x in range(9):
            slot(12 + 38 * x, 192 + 34 * y)
    for x in range(9):
        slot(12 + 38 * x, 294)
    return g


def arrow_button():
    g = Grid(18, 18)
    g.rect(0, 0, 18, 18, C("#3b2b22"))
    g.rect(1, 1, 16, 16, C("#d6a660"))
    g.rect(2, 2, 14, 14, C("#2d7d78"))
    g.rect(3, 3, 12, 1, C("#22615e"))
    # chevron apuntando a la IZQUIERDA (rotate=0 en camera.js)
    for ox in (0, 1):
        g.line(11 + ox, 4, 6 + ox, 9, CREAM)
        g.line(6 + ox, 9, 11 + ox, 14, CREAM)
    return g


def action_button():
    g = Grid(18, 18)
    g.rect(0, 0, 18, 18, C("#3b2b22"))
    g.rect(1, 1, 16, 16, C("#d6a660"))
    g.rect(2, 2, 14, 14, C("#b8413f"))
    g.rect(3, 3, 12, 1, C("#8c2f35"))
    # chispa de 4 puntas
    g.rect(8, 5, 2, 8, C("#fff1bd"))
    g.rect(5, 8, 8, 2, C("#fff1bd"))
    g.set(7, 7, C("#e3b95a"))
    g.set(10, 10, C("#e3b95a"))
    g.set(4, 5, C("#f2d484"))
    g.set(13, 12, C("#f2d484"))
    return g


def gui_button():
    g = Grid(112, 31)
    g.rect(0, 0, 112, 31, C("#2a1d14"))
    g.rect(1, 1, 110, 29, C("#d6a660"))
    g.rect(2, 2, 108, 27, C("#2d7d78"))
    g.ellipse(15, 15, 7, 7, C("#22615e"))
    g.ellipse(15, 15, 4, 4, C("#79c17d"))
    g.set(15, 15, C("#f5e7c4"))
    text(g, 42, 8, "UI", CREAM, scale=4, spacing=1)
    return g


def inventory_button():
    g = Grid(40, 27)
    g.rect(0, 0, 40, 27, C("#2a1d14"))
    g.rect(1, 1, 38, 25, C("#d6a660"))
    g.rect(2, 2, 36, 23, C("#7d5732"))
    # morral con solapa y broche
    g.rect(11, 8, 18, 13, C("#a2733c"))
    g.rect(11, 8, 18, 5, C("#bd8c4b"))
    g.rect(18, 5, 4, 4, C("#8a5c39"))
    g.rect(18, 12, 4, 4, C("#e3b95a"))
    g.set(19, 13, C("#5b3b26"))
    g.frame(11, 8, 18, 13, C("#4b3320"))
    return g


def favicon_grid():
    g = Grid(16, 16)
    g.ellipse(8, 9, 6, 5, C("#8a5c39"))
    g.ellipse(8, 9, 5, 4, C("#e3b95a"))
    g.set(6, 8, C("#fff1bd"))
    g.set(10, 9, C("#a36b29"))
    g.rect(7, 2, 2, 3, C(LEAF[2]))
    g.ellipse(10, 2, 2.4, 1.8, C(LEAF[3]))
    return g


# --------------------------------------------------------------------------- #
# Entrada
# --------------------------------------------------------------------------- #

def water_block():
    """Agua 2D: azul con vetas claras y oscuras, sin transparencia."""
    g = Grid(16, 16)
    base = C("#2e6fb7")
    light = C("#4a94d6")
    dark = C("#1f4f8a")
    g.rect(0, 0, 16, 16, base)
    for y in range(16):
        for x in range(16):
            if (x * 3 + y * 5) % 13 == 0:
                g.set(x, y, light)
            elif (x + y * 2) % 17 == 0:
                g.set(x, y, dark)
    return g


def chest():
    """Cofre: caja de madera con tapa abombada, herrajes y cierre dorado."""
    g = Grid(24, 24)
    rng = random.Random(71)
    g.rect(0, 0, 24, 24, C("#2e1f12"))
    # Cuerpo y tapa con tablones horizontales.
    for y in range(2, 22):
        lid = y < 10
        base = WOOD[2] if lid else WOOD[1]
        for x in range(2, 22):
            tone = rng.choice([base, WOOD[3] if (x + y) % 5 else base])
            if y < 4:
                tone = WOOD[3] if x % 4 else WOOD[2]
            g.set(x, y, C(tone))
    g.rect(2, 2, 20, 2, C(WOOD[4]))
    g.rect(2, 9, 20, 1, C(WOOD[0]))
    g.rect(2, 20, 20, 2, C(WOOD[0]))
    # Herrajes laterales oscuros.
    for x in (2, 3, 20, 21):
        g.rect(x, 2, 2, 20, C("#3a2c1c"))
    g.rect(4, 2, 1, 20, C("#57432c"))
    g.rect(19, 2, 1, 20, C("#57432c"))
    # Cierre central dorado con cerradura.
    g.rect(10, 8, 4, 6, C("#8a6420"))
    g.rect(11, 9, 2, 4, C(GOLD[2]))
    g.set(11, 11, C("#3a2c1c"))
    g.set(12, 11, C("#3a2c1c"))
    g.set(11, 12, C(GOLD[4]))
    return g


def command_block_new():
    """Bloque de comandos: panel oscuro con glifos >_ y acentos teal/oro.

    Distinto del `command_block()` (bedrock) que sigue siendo la base."""
    g = Grid(24, 24)
    rng = random.Random(83)
    g.rect(0, 0, 24, 24, C("#14181c"))
    g.rect(2, 2, 20, 20, C("#232b31"))
    g.noise(3, 3, 18, 18, [C("#232b31"), C("#2b353d"), C("#1d242a")], rng)
    g.frame(2, 2, 20, 20, C("#3d4a52"))
    g.frame(3, 3, 18, 18, C("#10151a"))
    for x, y in [(2, 2), (20, 2), (2, 20), (20, 20)]:
        g.rect(x, y, 2, 2, C("#2d7d78"))
    teal = C("#63e6d5")
    gold = C(GOLD[3])
    # Glifo ">": dos diagonales cortas.
    g.line(6, 9, 10, 12, teal)
    g.line(10, 12, 6, 15, teal)
    # Glifo "_": guión bajo.
    g.rect(12, 15, 6, 1, gold)
    g.rect(12, 16, 6, 1, C(GOLD[1]))
    # Cursor parpadeante (bloque) y puntos de acento.
    g.rect(18, 12, 2, 3, teal)
    g.set(7, 6, gold)
    g.set(16, 6, gold)
    g.set(7, 18, C("#2d7d78"))
    g.set(18, 18, C("#2d7d78"))
    return g


def _handle(g, tone_hi, tone_lo):
    """Mango diagonal de abajo-izquierda (empuñadura) a arriba-derecha."""
    for i in range(15):
        x, y = 3 + i, 24 - i
        g.rect(x, y, 3, 3, C(tone_hi))
        g.rect(x, y + 2, 3, 1, C(tone_lo))
        g.rect(x, y, 3, 1, C(tone_lo))


def pickaxe(head_tones):
    """Pico (cons2): cabezal en arco GRUESO y conectado al mango.

    El arco anterior flotaba despegado de la punta del mango (se veía el
    cielo entre ambos en la captura en mano) y se recortaba en el borde
    derecho (x=27). Ahora la banda mide ~3 px, las puntas bajan a ambos
    lados sin tocar el borde (x≤26, y≥1) y un ojo oscuro une arco y mango.
    """
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    head = [C(c) for c in head_tones]
    dark = head[0]
    mid = head[1] if len(head) > 1 else head[0]
    light = head[2] if len(head) > 2 else head[-1]
    hi = head[3] if len(head) > 3 else head[-1]
    # Banda exterior del arco.
    g.poly([(5, 9), (8, 4), (13, 2), (19, 1), (24, 3), (26, 7),
            (23, 8), (19, 4), (14, 4), (10, 6), (8, 10)], mid)
    # Banda interior clara (espesor legible a tamaño de tesela).
    g.poly([(9, 8), (12, 5), (16, 4), (21, 5), (24, 7),
            (21, 7), (17, 6), (13, 6), (11, 9)], light)
    # Brillo superior y puntas afiladas hacia abajo a ambos extremos.
    g.line(11, 4, 21, 3, hi)
    g.line(12, 5, 20, 4, hi)
    g.poly([(5, 9), (8, 6), (9, 10), (7, 11)], dark)
    g.poly([(23, 8), (26, 5), (25, 9)], dark)
    # Ojo: bloque que suelda el arco con el extremo del mango (17..19, 10..12).
    g.rect(16, 7, 4, 5, dark)
    g.rect(17, 8, 2, 3, C(BARK[0]))
    return g


def shovel():
    """Pala (cons2): hoja ANCHA de pala (9 px) con nervio central.

    La anterior era una bola redonda pequeña sobre el mango (lollipop en la
    captura). La nueva tiene punta arriba, hombros anchos a media altura y
    se estrecha hacia el casquillo que abraza el mango."""
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Hoja ALARGADA en el eje del mango (38°): la versión vertical casi
    # cuadrada colapsaba a una bola a tamaño de mano. Punta arriba-derecha,
    # hombros a media hoja y estrechamiento al casquillo.
    g.poly([(17, 7), (20, 2), (24, 1), (26, 4), (22, 10), (19, 12), (17, 10)], C("#7d8580"))
    # Cara interior clara, misma silueta reducida.
    g.poly([(18, 7), (20, 4), (23, 3), (24, 5), (21, 9), (19, 10)], C("#aeb6ae"))
    # Nervio central siguiendo el eje y brillo de filo.
    g.line(18, 9, 23, 4, C("#e8ede4"))
    g.line(19, 9, 23, 5, C("#c6ccc6"))
    g.set(21, 3, C("#eef2ea"))
    # Casquillo: abraza la unión hoja-mango.
    g.rect(16, 9, 5, 3, C(BARK[1]))
    g.rect(16, 9, 5, 1, C(BARK[3]))
    return g


def axe():
    """Hacha (cons2): cuña más ancha con ojo soldado al mango y filo claro."""
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Cuña exterior oscura.
    g.poly([(15, 4), (19, 2), (25, 3), (26, 8), (22, 11), (16, 10), (14, 7)], C("#7d8580"))
    # Cara clara hacia el filo (borde derecho), más pequeña y menos blanca.
    g.poly([(21, 4), (25, 3), (26, 8), (22, 9), (21, 6)], C("#aeb6ae"))
    g.line(25, 4, 25, 7, C("#eef2ea"))
    g.set(21, 4, C("#eef2ea"))
    # Ojo marrón sobre la unión con el mango.
    g.rect(15, 6, 4, 3, C(BARK[1]))
    g.rect(16, 9, 4, 3, C(BARK[0]))
    return g


def coal():
    """Carbón: trozos negros brillantes sobre fondo transparente."""
    g = Grid(24, 24)
    rng = random.Random(97)
    for cx, cy, r in [(8, 14, 5), (15, 10, 4), (16, 17, 4), (10, 8, 3)]:
        g.ellipse(cx, cy, r, r * 0.8, C("#17181c"))
        g.ellipse(cx, cy, r - 0.8, r * 0.8 - 0.6, C("#26282e"))
        for _ in range(3):
            g.set(cx + rng.randrange(-r + 2, r - 1), cy + rng.randrange(-2, 3), C("#3c3f46"))
        g.set(cx - 1, cy - 1, C("#d8dde2"))
        g.set(cx, cy - 2, C("#8f979e"))
    return g


def sword(blade=None):
    """Espada (cons2): empuñadura y guarda SOLDADAS a la hoja.

    Antes el mango (6 pasos) quedaba corto y la guarda flotaba separada de
    la hoja en la mano. Ahora el mango llega a la guarda (8 pasos + pomo),
    la guarda es gruesa (2 trazos) y la hoja nace de ella.
    `blade=(mid, light, edge, hi)` (etapa III): sin argumento, los tonos
    históricos de acero (espada.png no cambia)."""
    blade_mid, blade_light, blade_edge, blade_hi = blade or (
        "#9aa19d", "#dde3da", "#8a9290", "#eef2ea")
    g = Grid(28, 28)
    # Empuñadura (abajo-izquierda) hasta tocar la guarda.
    for i in range(8):
        x, y = 3 + i, 24 - i
        g.rect(x, y, 3, 3, C(BARK[1]))
        g.rect(x, y + 2, 3, 1, C(BARK[0]))
        g.rect(x, y, 3, 1, C(BARK[3]))
    g.rect(2, 24, 4, 4, C(BARK[0]))  # pomo
    # Guarda dorada gruesa perpendicular a la hoja (pendiente +1).
    g.line(9, 19, 16, 12, C(GOLD[1]))
    g.line(10, 20, 17, 13, C(GOLD[3]))
    g.line(9, 20, 16, 13, C(GOLD[2]))
    g.set(9, 19, C(GOLD[4]))
    g.set(16, 12, C(GOLD[4]))
    # Hoja ancha naciendo de la guarda: dos filos convergentes a la punta.
    g.poly([(14, 11), (22, 3), (26, 4), (26, 6), (18, 15), (15, 14)], C(blade_mid))
    g.poly([(15, 12), (22, 5), (24, 5), (17, 14)], C(blade_light))
    g.line(15, 13, 24, 5, C(blade_edge))
    g.line(16, 13, 24, 6, C(blade_hi))
    return g


def crosshair():
    """Mira 25×25 (el tamaño al que camera.js la dibuja): 4 brazos y punto.

    Sustituye al PNG huérfano sin generador (748×786) por uno reproducible
    píxel a píxel al tamaño de dibujo."""
    g = Grid(25, 25)
    white = C("#f5f5f5")
    dark = C("#1c1c1c")
    cx = cy = 12
    # Sombra oscura desplazada 1px para que se lea sobre cielo y hierba.
    for dx, dy in [(1, 0), (0, 1)]:
        for y in range(0, 8):
            g.set(cx + dx, y + dy, dark)
            g.set(cx + dx, 24 - y + dy, dark)
        for x in range(0, 8):
            g.set(x + dx, cy + dy, dark)
            g.set(24 - x + dx, cy + dy, dark)
    for y in range(0, 8):
        g.set(cx, y, white)
        g.set(cx, 24 - y, white)
    for x in range(0, 8):
        g.set(x, cy, white)
        g.set(24 - x, cy, white)
    g.set(cx, cy, white)
    return g


def _parchment_panel(w_units, h_units, slot_units, rng_seed):
    """Panel pergamino 2 px/unidad con ranuras hundidas en las coords de UI.

    Misma familia que `inventory_gui` (marco marrón, pergamino crema, ranura
    con borde oscuro y brillo superior). `slot_units` son rects (ux, uy, u)
    en unidades lógicas del panel (176×176 mesa, 176×166 cofre): las
    ranuras horneadas coinciden EXACTO con los ItemSlot de la vista, así el
    fondo no inventa geometría nueva."""
    S = 2
    W, H = w_units * S, h_units * S
    g = Grid(W, H)
    rng = random.Random(rng_seed)
    g.rect(0, 0, W, H, C("#3b2b22"))
    g.rect(3 * S, 3 * S, W - 6 * S, H - 6 * S, C(WOOD[1]))
    g.rect(6 * S, 6 * S, W - 12 * S, H - 12 * S, C(WOOD[2]))
    g.rect(9, 9, W - 18, H - 18, C("#e7d6ae"))     # pergamino (como inventario)
    g.frame(9, 9, W - 18, H - 18, C("#f5e7c4"))
    g.frame(11, 11, W - 22, H - 22, C("#c2a97d"))
    for _ in range(140):
        x, y = rng.randrange(13, W - 13), rng.randrange(13, H - 13)
        g.set(x, y, C(rng.choice(["#d9c69b", "#efe0bd"])))
    # Costura y banda de título: el texto lo dibuja la vista, aquí sólo el
    # bisel de madera, para que mesa/cofre e inventario hablen el mismo idioma.
    for x in range(16, W - 15, 6):
        g.set(x, 15, C("#cbb083"))
        g.set(x, H - 15, C("#cbb083"))
    for y in range(16, H - 15, 6):
        g.set(15, y, C("#cbb083"))
        g.set(W - 15, y, C("#cbb083"))
    bx = int(W * 0.14)
    g.rect(bx, 0, W - bx * 2, 10, C("#4b3320"))
    g.rect(bx + 2, 2, W - bx * 2 - 4, 6, C(WOOD[1]))
    g.frame(bx + 2, 2, W - bx * 2 - 4, 6, C("#d6a660"))
    for cx, cy in ((15, 15), (W - 15, 15), (15, H - 15), (W - 15, H - 15)):
        g.rect(cx - 2, cy - 2, 5, 5, C("#d6a660"))
        g.set(cx, cy, C("#4b3320"))

    def slot(ux, uy, u):
        cx, cy = ux * S, uy * S
        w = u * S
        g.rect(cx - 1, cy - 1, w + 2, w + 2, C("#7a5f3d"))
        g.rect(cx, cy, w, w, C("#b9a37b"))
        g.rect(cx + 1, cy + 1, w - 2, w - 2, C("#cdbb92"))
        g.frame(cx + 1, cy + 1, w - 2, w - 2, C("#9d845c"))
        g.rect(cx + 2, cy + 2, w - 4, 1, C("#f5e7c4"))
        g.rect(cx + 2, cy + w - 3, w - 4, 1, C("#a88f68"))

    for (ux, uy, u) in slot_units:
        slot(ux, uy, u)
    return g


def workbench_gui():
    """Fondo de la mesa: rejilla 3×3 (16..), resultado (104,40) y bolsa+hotbar."""
    slots = [(16 + c * 18, 22 + r * 18, 18) for r in range(3) for c in range(3)]
    slots.append((104, 40, 18))
    slots += [(8 + c * 18, 92 + r * 18, 18) for r in range(3) for c in range(9)]
    slots += [(8 + c * 18, 150, 18) for c in range(9)]
    return _parchment_panel(176, 176, slots, 101)


def chest_gui():
    """Fondo del cofre: 27 ranuras (8.., 20..) y bolsa+hotbar."""
    slots = [(8 + (i % 9) * 18, 20 + (i // 9) * 18, 18) for i in range(27)]
    slots += [(8 + c * 18, 84 + r * 18, 18) for r in range(3) for c in range(9)]
    slots += [(8 + c * 18, 142, 18) for c in range(9)]
    return _parchment_panel(176, 166, slots, 103)


# --------------------------------------------------------------------------- #
# Etapa III (C): animales, cultivos, bloques nuevos e ítems. Todo pixel-art
# original de este generador (rejillas pequeñas escaladas con vecino más
# cercano, como el resto del arte). Los ids son el contrato con A/B:
# animales gallina/cerdo/vaca/oveja/papaseta/acechador (frames -0/-1),
# cultivos papa-1..3 y zanahoria-1..3, bloques labrada(-humeda), antorcha,
# carbon-mineral, hierro-mineral, nieve, arbusto, flor-azul/amarilla,
# piedra-suelta, papa-silvestre; ítems azada, pico-hierro, espada-piedra,
# espada-hierro, lingote-hierro, hierro-crudo, semilla-trigo, semilla-papa,
# papa, papa-cocida, zanahoria, huevo, huevo-cocido, leche, cubo, lana.
# --------------------------------------------------------------------------- #

def _legs(g, phase, xs, y0, y1, color, wdt=2):
    """Dos patas en dos poses: fase 0/1 desplazan los apoyos (marcha);
    fase 2 (Etapa IV-C) = paso intermedio neutro (apoyos centrados)."""
    for i, x in enumerate(xs):
        dx = 0 if phase == 2 else ((phase + i) % 2) * 2 - 1
        g.rect(x + dx, y0, wdt, y1 - y0, color)
        g.rect(x + dx, y1 - 1, wdt + 1, 1, color)


def animal(kind, phase):
    """Silueta lateral original por especie; fase 0/1 = patas (idle/walk)."""
    g = Grid(32, 24)
    if kind == "gallina":
        white, shade = C("#f4efe2"), C("#d9d2bd")
        g.ellipse(14, 13, 8, 5, white)
        g.ellipse(13, 12, 6, 3, shade)
        for i in range(3):  # cola hacia arriba a la izquierda
            g.line(7, 11 - i, 3, 6 - i * 2, shade)
        g.ellipse(22, 8, 3.4, 3.2, white)  # cabeza
        g.poly([(25, 7), (29, 8), (25, 10)], C("#e8930c"))  # pico
        g.set(23, 7, C("#c62f31")); g.set(24, 6, C("#c62f31")); g.set(22, 6, C("#c62f31"))
        g.rect(24, 11, 2, 2, C("#c62f31"))  # barbilla
        g.set(23, 8, C("#1c1c1c"))
        _legs(g, phase, [11, 17], 17, 23, C("#e8930c"), 1)
        return g
    if kind == "cerdo":
        pink, dark = C("#e8a0a8"), C("#c97e8c")
        g.ellipse(15, 12, 9, 5, pink)
        g.ellipse(14, 10, 6, 2, C("#f2bcc2"))
        g.rect(8, 15, 3, 3, dark)
        g.poly([(6, 9), (8, 6), (10, 9)], dark)  # oreja
        g.rect(24, 9, 4, 5, C("#f2bcc2"))  # hocico
        g.set(25, 11, dark); g.set(27, 11, dark)
        g.set(24, 8, C("#1c1c1c"))
        for dx, dy in [(0, 0), (1, 1), (0, 2), (-1, 1)]:  # cola rizada
            g.set(5 + dx, 9 + dy, dark)
        _legs(g, phase, [9, 20], 16, 22, dark, 3)
        return g
    if kind == "vaca":
        brown, patch = C("#8a5c39"), C("#efe6d4")
        g.ellipse(15, 12, 10, 5.5, brown)
        g.rect(10, 10, 6, 4, patch); g.rect(19, 13, 5, 4, patch)
        g.rect(25, 9, 5, 6, brown)  # cabeza larga hacia la derecha
        g.rect(28, 14, 3, 2, C("#d9a0a8"))
        g.set(27, 11, C("#1c1c1c"))
        g.poly([(24, 8), (28, 6), (28, 9)], C("#e8dcc0"))  # cuerno
        g.poly([(25, 13), (22, 15), (25, 16)], patch)  # oreja
        g.rect(9, 16, 4, 3, C("#d9a0a8"))  # ubre
        for yy in range(9, 17):  # cola con mechón
            g.set(6, yy, brown)
        g.ellipse(6, 18, 1.6, 2.2, C("#4b3320"))
        _legs(g, phase, [9, 21], 16, 23, C("#6d4826"), 3)
        return g
    if kind == "oveja":
        wool, face = C("#e9e2cf"), C("#5a5148")
        for cx, cy, r in [(10, 11, 4), (15, 9, 5), (20, 11, 4), (13, 14, 4), (18, 14, 4)]:
            g.ellipse(cx, cy, r, r * 0.8, wool)
        g.ellipse(15, 11, 8, 4, wool)
        g.rect(24, 9, 5, 5, face)
        g.set(27, 11, C("#f4efe2"))
        g.ellipse(26, 8, 3, 2.4, wool)  # lana de la cabeza
        g.poly([(25, 12), (22, 13), (25, 14)], face)
        _legs(g, phase, [10, 20], 16, 22, face, 2)
        return g
    if kind == "papaseta":
        tan, dark = C("#bd8c56"), C("#8a5c39")
        g.ellipse(15, 13, 9, 6, tan)
        g.ellipse(13, 11, 5, 3, C("#d0a26d"))
        for x, y in [(11, 12), (18, 14), (15, 16)]:
            g.set(x, y, dark); g.set(x + 1, y, dark)  # ojos de la patata
        g.line(15, 7, 16, 4, C(LEAF[2]))  # brote superior
        g.poly([(16, 4), (20, 2), (19, 5)], C(LEAF[3]))
        g.poly([(16, 4), (13, 2), (13, 5)], C(LEAF[1]))
        g.set(22, 12, C("#1c1c1c"))
        _legs(g, phase, [10, 20], 17, 22, dark, 3)
        return g
    # acechador: silueta alta y oscura, cuello largo, ojos pálidos
    ink, deep = C("#33303e"), C("#211f2b")
    g.ellipse(14, 11, 8, 4.5, ink)
    g.rect(21, 5, 3, 7, ink)  # cuello
    g.ellipse(24, 4, 3.6, 2.6, deep)
    g.set(24, 4, C("#e8e4da")); g.set(26, 4, C("#e8e4da"))
    g.poly([(21, 2), (23, 0), (24, 2)], ink)  # cresta
    for x in (20, 24):  # patas delanteras largas (postura de acecho)
        g.rect(x, 13, 2, 10, deep)
    _legs(g, phase, [7, 12], 14, 23, deep, 2)
    g.line(6, 10, 2, 15, deep); g.set(2, 15, deep)  # cola larga y fina
    return g


def _crop_grid(kind, stage):
    g = Grid(24, 22)
    _crop_leaves(g, stage, kind)
    return g


def _crop_leaves(g, stage, kind):
    top = 16 - stage * 4
    g.rect(12, top, 2, 22 - top, C(LEAF[1]))
    g.poly([(12, 18), (7, 15), (5, 17), (9, 20)], C(LEAF[2]))
    g.poly([(14, 17), (19, 14), (21, 16), (16, 20)], C(LEAF[3]))
    if stage >= 1:
        g.poly([(12, 13), (8, 10), (11, 13)], C(LEAF[3]))
    if stage >= 2:
        g.poly([(14, 11), (19, 8), (21, 11)], C(LEAF[2]))
        g.ellipse(13, top + 2, 2.4, 2.0, C(LEAF[4]))
    if kind == "zanahoria" and stage >= 2:
        for cx in (8, 13, 17):
            g.poly([(cx - 1, 19), (cx + 1, 19), (cx, 22)], C("#e07b2a"))
    if kind == "papa" and stage >= 2:
        for cx, cy in [(7, 20), (12, 21), (17, 20)]:
            g.ellipse(cx, cy, 2.0, 1.6, C("#bd8c56"))


def tilled_soil(wet):
    g = Grid(24, 24)
    rng = random.Random(31 if wet else 30)
    base = ["#3d2c1e", "#4b3626", "#5a4230"] if wet else DIRT
    for x in range(24):
        for y in range(24):
            g.set(x, y, C(rng.choice(base)))
    row = "#241708" if wet else "#3a2718"
    for y in (4, 10, 16, 21):
        g.rect(0, y, 24, 2, C(row))
        g.rect(0, y - 1, 24, 1, C("#8a6a48" if not wet else "#6d5238"))
    return g


def snow_block():
    g = Grid(24, 24)
    rng = random.Random(41)
    for x in range(24):
        for y in range(24):
            g.set(x, y, C(rng.choice(["#f2f6f8", "#e2ecf2", "#ffffff", "#d4e4ee"])))
    for x in range(0, 24, 5):
        g.set(x, 12 + (x % 3), C("#b9d2e4"))
    return g


def mineral_block(ore_main, ore_second, spots):
    g = Grid(24, 24)
    rng = random.Random(51)
    for x in range(24):
        for y in range(24):
            g.set(x, y, C(rng.choice(STONE)))
    for cx, cy, r in spots:
        g.ellipse(cx, cy, r, r * 0.85, C(ore_main))
        g.ellipse(cx, cy - 1, r * 0.6, r * 0.5, C(ore_second))
        g.set(cx - 1, cy - 1, C("#e8ede4"))
    return g


def torch_block():
    g = Grid(24, 24)
    for i in range(9):
        x, y = 9 + i, 20 - i
        g.rect(x, y, 3, 3, C(BARK[1] if i % 2 else BARK[2]))
    g.ellipse(19, 7, 3.2, 4.2, C("#e07b2a"))
    g.ellipse(19, 8, 2.0, 2.8, C("#f2b04a"))
    g.ellipse(19, 9, 1.0, 1.6, C("#fff1bd"))
    g.set(19, 3, C("#f2d484")); g.set(17, 5, C("#e07b2a"))
    return g


def colored_flower(petal, center):
    g = Grid(24, 24)
    stem = C(LEAF[1])
    g.rect(12, 12, 2, 11, stem)
    g.rect(12, 12, 1, 11, C(LEAF[0]))
    g.poly([(12, 17), (8, 14), (4, 15), (7, 19), (12, 19)], C(LEAF[3]))
    g.poly([(14, 19), (18, 16), (22, 17), (19, 21), (14, 21)], C(LEAF[2]))
    for dx, dy in [(0, -5), (-5, -2), (5, -2), (-3, 3), (3, 3)]:
        g.ellipse(12 + dx, 8 + dy, 3.0, 3.0, C(petal))
    g.ellipse(12, 8, 3.0, 3.0, C(center))
    return g


def bush():
    g = Grid(24, 24)
    rng = random.Random(61)
    for cx, cy, r in [(8, 15, 5), (15, 12, 6), (18, 17, 4), (11, 18, 5)]:
        for yy in range(cy - r, cy + r + 1):
            for xx in range(cx - r, cx + r + 1):
                if (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r:
                    g.set(xx, yy, C(rng.choice(LEAF)))
    for x, y in [(9, 12), (15, 9), (18, 15), (12, 17)]:
        g.set(x, y, C("#c62f31")); g.set(x + 1, y, C("#e35a4a"))
    g.rect(11, 20, 2, 3, C(BARK[0]))
    return g


def loose_stone():
    g = Grid(24, 24)
    for cx, cy, r in [(7, 18, 4), (14, 16, 5), (20, 19, 3)]:
        g.ellipse(cx, cy, r, r * 0.7, C("#7b847d"))
        g.ellipse(cx, cy - 1, r * 0.6, r * 0.45, C("#969e95"))
    return g


def wild_potato_plant():
    g = Grid(24, 24)
    _crop_leaves(g, 2, "papa")
    return g


def hoe():
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Hoja en L al final del mango: brazo horizontal y pala hacia abajo.
    g.rect(13, 8, 11, 3, C("#7d8580"))
    g.rect(13, 8, 11, 1, C("#aeb6ae"))
    g.poly([(19, 11), (24, 11), (23, 17), (20, 17)], C("#9aa19d"))
    g.line(21, 12, 21, 16, C("#dde3da"))
    g.rect(16, 7, 4, 4, C(BARK[1]))
    return g


def bucket(filled=False):
    g = Grid(28, 28)
    g.poly([(6, 8), (22, 8), (20, 24), (8, 24)], C("#9aa19d"))
    g.poly([(8, 11), (20, 11), (19, 22), (9, 22)], C("#c6ccc6"))
    g.rect(5, 6, 18, 3, C("#7d8580"))
    g.line(6, 7, 9, 2, C("#6d7276")); g.line(22, 7, 19, 2, C("#6d7276"))
    g.line(9, 2, 19, 2, C("#8a9290"))
    if filled:
        g.rect(7, 9, 14, 2, C("#fbf7ee"))
    g.rect(10, 14, 3, 8, C("#eef2ea"))
    return g


def potato_item(cooked):
    g = Grid(24, 24)
    body = "#bd8c56" if not cooked else "#9a6a38"
    hi = "#d0a26d" if not cooked else "#bd8c56"
    g.ellipse(12, 13, 8, 6, C(body))
    g.ellipse(10, 11, 5, 3, C(hi))
    for x, y in [(9, 12), (15, 15), (13, 10), (17, 12)]:
        g.set(x, y, C("#8a5c39" if not cooked else "#6d4826"))
    if cooked:
        g.set(11, 9, C("#f2d484")); g.set(16, 13, C("#f2d484"))
    return g


def seed_potato():
    """Patata de siembra: tubérculo pequeño con brote (distinto de `papa`)."""
    g = Grid(24, 24)
    g.ellipse(12, 15, 5, 4, C("#bd8c56"))
    g.ellipse(11, 13, 3, 2, C("#d0a26d"))
    g.set(10, 14, C("#8a5c39")); g.set(14, 16, C("#8a5c39"))
    g.line(12, 11, 13, 7, C(LEAF[2]))
    g.poly([(13, 7), (17, 5), (16, 8)], C(LEAF[3]))
    return g


def carrot_item():
    g = Grid(24, 24)
    g.poly([(8, 4), (10, 1), (11, 4)], C(LEAF[2]))
    g.poly([(12, 4), (16, 2), (15, 5), (12, 6)], C(LEAF[3]))
    g.poly([(9, 5), (15, 5), (13, 21), (11, 21)], C("#e07b2a"))
    g.line(12, 6, 12, 19, C("#f29a44"))
    for y in (9, 13, 17):
        g.set(11, y, C("#b45a18")); g.set(13, y + 1, C("#b45a18"))
    return g


def egg_item(boiled):
    g = Grid(24, 24)
    if not boiled:
        g.ellipse(12, 13, 7, 9, C("#f4efe2"))
        g.ellipse(10, 10, 3.4, 4.4, C("#ffffff"))
        g.set(14, 16, C("#d9d2bd"))
        return g
    g.ellipse(12, 14, 8, 7, C("#fbf7ee"))  # mitad cocida vista de frente
    g.ellipse(12, 14, 4.6, 4.2, C("#f2b04a"))
    g.set(11, 12, C("#fff1bd"))
    g.rect(6, 18, 12, 3, C("#d9d2bd"))
    return g


def ingot():
    g = Grid(28, 28)
    g.poly([(4, 18), (8, 10), (20, 10), (24, 18)], C("#9aa19d"))
    g.poly([(6, 17), (9, 12), (19, 12), (22, 17)], C("#c6ccc6"))
    g.rect(4, 18, 20, 4, C("#7d8580"))
    g.rect(8, 12, 12, 2, C("#eef2ea"))
    return g


def raw_iron():
    g = Grid(24, 24)
    rng = random.Random(71)
    for cx, cy, r in [(8, 15, 5), (15, 11, 4), (16, 17, 4)]:
        g.ellipse(cx, cy, r, r * 0.85, C("#b08a68"))
        g.ellipse(cx, cy - 1, r * 0.6, r * 0.5, C("#c9a27e"))
        for _ in range(2):
            g.set(cx + rng.randrange(-2, 3), cy + rng.randrange(-2, 3), C("#8a6a48"))
    return g


def wheat_seeds():
    g = Grid(24, 24)
    rng = random.Random(81)
    for i in range(9):
        x, y = 7 + rng.randrange(10), 8 + rng.randrange(9)
        g.ellipse(x, y, 1.8, 1.2, C(GOLD[2] if i % 2 else GOLD[3]))
        g.set(x, y - 1, C(GOLD[4]))
    g.poly([(6, 19), (12, 15), (18, 19), (15, 21), (9, 21)], C("#8a5c39"))
    return g


def wool_item():
    g = Grid(24, 24)
    for cx, cy, r in [(9, 13, 5), (15, 11, 6), (16, 17, 5), (10, 18, 5)]:
        g.ellipse(cx, cy, r, r * 0.85, C("#f4efe2"))
        g.ellipse(cx - 1, cy - 1, r * 0.6, r * 0.5, C("#ffffff"))
    g.rect(8, 19, 10, 2, C("#d9d2bd"))
    return g


# --------------------------------------------------------------------------- #
# Etapa IV (C): señales, automatización, mecanismos físicos y demos. Paneles
# de piedra/madera de la misma familia que el resto; glifos legibles a tamaño
# de tesela (mundo 0..15: el cable se ilumina en camera por nivel, aquí la
# base es cobre apagado). Ids = contrato de COORDINATION Etapa IV.
# --------------------------------------------------------------------------- #

COPPER = ["#6e3f1d", "#8a5a2c", "#b56a32", "#d98a4a", "#f0a35e"]
TEALW = ["#175e57", "#2d9d8f", "#63e6d5"]


def _mech_panel(seed, tones=STONE, edge="#3a332a"):
    g = Grid(24, 24)
    rng = random.Random(seed)
    g.rect(0, 0, 24, 24, C(edge))
    g.rect(2, 2, 20, 20, C(tones[1]))
    g.noise(3, 3, 18, 18, [C(t) for t in tones[1:4]], rng)
    g.frame(2, 2, 20, 20, C(tones[4] if len(tones) > 4 else tones[3]))
    g.frame(3, 3, 18, 18, C(edge))
    for x, y in [(2, 2), (20, 2), (2, 20), (20, 20)]:
        g.rect(x, y, 2, 2, C("#c8a878"))
        g.set(x, y, C("#f2d484"))
    return g


def _chev(g, cx, cy, color, s=3, dx=1):
    g.line(cx - s, cy - s, cx, cy, color)
    g.line(cx, cy, cx - s, cy + s, color)
    if dx > 0:
        g.set(cx - s + 1, cy - s + 1, color)
        g.set(cx - s + 1, cy + s - 1, color)


def cable_art(kind):
    """Cable de cobre sobre fondo transparente: el canal visible manda.

    cable: cruz completa cobre; cable-h: solo E/O; cable-v: solo N/S;
    cable-x: dos canales aislados (h cobre, v teal) con centro oscurecido
    para que a tamaño de tesela se lea que NO se unen."""
    g = Grid(24, 24)
    cu, cu_d, cu_l = C(COPPER[2]), C(COPPER[0]), C(COPPER[4])
    te, te_d = C(TEALW[1]), C(TEALW[0])
    h_half = kind in ("cable", "cable-h", "cable-x")
    v_half = kind in ("cable", "cable-v", "cable-x")
    if h_half:
        col = te if kind == "cable-x" else cu
        dark = te_d if kind == "cable-x" else cu_d
        g.rect(0, 10, 24, 4, col)
        g.rect(0, 10, 24, 1, dark)
        g.rect(0, 13, 24, 1, dark)
        g.rect(2, 11, 4, 2, cu_l if kind != "cable-x" else C("#bff5dd"))
    if v_half:
        col = te if kind == "cable-x" else cu
        dark = te_d if kind == "cable-x" else cu_d
        g.rect(10, 0, 4, 24, col)
        g.rect(10, 0, 1, 24, dark)
        g.rect(13, 0, 1, 24, dark)
        g.rect(11, 2, 2, 4, cu_l if kind != "cable-x" else C("#bff5dd"))
    if kind == "cable-x":
        g.rect(10, 10, 4, 4, C("#10151a"))  # aislador central: no se unen
        g.set(11, 11, te); g.set(12, 12, te)
    return g


def _mech_glyph(g, kind):
    """Refuerzo central por componente (sobre _mech_panel)."""
    gold, teal, red = C(GOLD[2]), C("#63e6d5"), C("#e35a4a")
    ink = C("#f2d484")
    if kind == "compuerta-xor":
        # IV-C/7: aspa grande legible (antes "XOR" en 3px se leía como OR).
        for (x0, y0, x1, y1) in [(7, 6, 17, 18), (17, 6, 7, 18)]:
            g.line(x0, y0, x1, y1, gold)
            g.line(x0, y0 + 1, x1, y1 + 1, gold)
            g.line(x0 + 1, y0, x1 + 1, y1, C("#fff1bd"))
        g.rect(2, 8, 4, 1, teal); g.rect(2, 12, 4, 1, teal); g.rect(2, 16, 4, 1, teal)
        g.rect(18, 11, 4, 2, gold)
        return
    if kind in ("compuerta-and", "compuerta-or", "memoria-sr"):
        word = {"compuerta-and": "AND", "compuerta-or": "OR",
                "memoria-sr": "SR"}[kind]
        text(g, 12 - 2 * len(word), 9, word, ink)
        g.rect(3, 11, 3, 1, teal); g.rect(3, 15, 3, 1, teal)
        g.rect(18, 13, 4, 1, gold)
        if kind.startswith("compuerta-xor"):
            g.rect(3, 13, 3, 1, teal)
        if kind == "memoria-sr":
            g.frame(5, 6, 14, 13, C("#2d7d78"))
        return
    if kind == "inversor":
        g.poly([(7, 6), (7, 18), (16, 12)], teal)
        g.line(8, 8, 8, 16, C("#bff5dd"))
        g.ellipse(18, 12, 2.2, 2.2, gold)
        g.rect(3, 11, 4, 2, C(WOOD[3])); g.rect(19, 11, 3, 2, gold)
        return
    if kind == "repetidor":
        g.poly([(7, 7), (7, 17), (15, 12)], C("#9aa19d"))
        g.line(8, 9, 8, 15, C("#dde3da"))
        g.rect(3, 11, 4, 2, C(WOOD[3])); g.rect(15, 11, 4, 2, gold)
        for i in range(3):
            g.set(9 + i * 3, 19, gold)
        return
    if kind == "comparador":
        g.line(6, 6, 13, 12, gold); g.line(13, 12, 6, 18, gold)
        g.line(7, 7, 12, 12, ink); g.line(12, 12, 7, 17, ink)
        g.rect(4, 8, 2, 4, teal); g.rect(4, 14, 2, 4, C("#7d5732"))
        g.rect(18, 11, 3, 2, red)
        return
    if kind == "contador":
        for i, h in enumerate((3, 5, 8, 11)):
            g.rect(5 + i * 4, 19 - h, 2, h, teal if i < 3 else gold)
        g.line(4, 5, 18, 5, ink); g.set(18, 5, ink); g.set(19, 4, ink); g.set(19, 6, ink)
        return
    if kind == "temporizador":
        g.ellipse(12, 12, 6, 6, C("#14181c"))
        g.ellipse(12, 12, 5, 5, gold)
        g.line(12, 12, 12, 8, C("#14181c")); g.line(12, 12, 15, 13, C("#14181c"))
        g.set(12, 6, red)
        return
    if kind == "detector-flanco":
        g.poly([(4, 16), (9, 16), (11, 7), (14, 17), (19, 17)], gold)
        g.line(5, 15, 9, 15, ink); g.line(11, 9, 12, 9, ink)
        g.set(11, 6, red)
        return
    if kind == "fuente-senal":
        g.rect(8, 6, 8, 12, C("#14181c"))
        g.rect(9, 7, 6, 10, gold)
        text(g, 11, 9, "I", C("#14181c"))
        g.rect(11, 16, 2, 3, teal)
        return
    if kind == "sensor-jugador":
        g.ellipse(12, 12, 6, 4, C("#fbf7ee"))
        g.ellipse(12, 12, 2.4, 2.4, C("#2d7d78"))
        g.set(12, 12, C("#10151a"))
        g.line(6, 8, 4, 6, teal); g.line(18, 8, 20, 6, teal)
        return
    if kind == "sensor-criatura":
        g.ellipse(12, 14, 4.4, 3.4, C("#bd8c56"))
        for dx, dy in [(-5, -4), (-2, -6), (2, -6), (5, -4)]:
            g.ellipse(12 + dx, 12 + dy, 1.8, 2.2, C("#bd8c56"))
        g.set(12, 13, C(GOLD[3]))
        return
    if kind == "sensor-luz":
        g.ellipse(12, 12, 4, 4, C("#f2b04a"))
        for dx, dy in [(0, -7), (0, 7), (-7, 0), (7, 0), (-5, -5), (5, -5), (-5, 5), (5, 5)]:
            g.line(12, 12, 12 + dx, 12 + dy, gold)
        g.ellipse(12, 12, 2.2, 2.2, C("#fff1bd"))
        return
    if kind == "sensor-hora":
        g.ellipse(12, 12, 7, 7, C("#14181c"))
        g.rect(12, 5, 7, 14, C("#e8e4da"))  # mitad noche / mitad día
        g.ellipse(12, 12, 5.4, 5.4, gold)
        g.line(12, 12, 12, 8, C("#14181c")); g.line(12, 12, 15, 12, C("#14181c"))
        return
    if kind == "sensor-cultivo":
        g.rect(11, 12, 2, 8, C(LEAF[1]))
        g.poly([(12, 13), (7, 9), (5, 12), (10, 15)], C(LEAF[3]))
        g.poly([(12, 11), (17, 7), (19, 10), (14, 13)], C(LEAF[2]))
        g.ellipse(12, 7, 2, 1.6, C(GOLD[3]))
        return
    if kind == "sensor-inventario":
        for cx, cy in [(8, 8), (15, 8), (8, 15), (15, 15)]:
            g.frame(cx - 2, cy - 2, 5, 5, gold)
        g.set(8, 8, C("#63e6d5")); g.set(15, 15, C("#63e6d5"))
        return
    if kind == "sensor-horno":
        g.poly([(12, 4), (16, 11), (14, 17), (12, 19), (9, 16), (10, 10)], C("#e07b2a"))
        g.poly([(12, 9), (14, 13), (12, 16), (10, 13)], C("#f2b04a"))
        g.set(11, 21, C("#3a2718")); g.set(12, 21, C("#3a2718")); g.set(13, 21, C("#3a2718"))
        return


def signal_block(kind):
    """Bloques de señal/lógica/sensores Etapa IV sobre panel de piedra."""
    if kind == "palanca":
        g = _mech_panel(211)
        g.rect(9, 17, 6, 3, C("#14181c")); g.rect(9, 17, 6, 1, gold_hi(g))
        g.line(11, 17, 16, 8, C(WOOD[3])); g.line(12, 17, 17, 8, C(WOOD[4]))
        g.ellipse(17, 7, 2.2, 2.2, C("#e35a4a"))
        g.set(16, 6, C("#ffb3a0"))
        _chev(g, 8, 7, gold_hi(g), 2)
        return g
    if kind == "boton":
        g = _mech_panel(223)
        g.rect(7, 9, 10, 6, C("#14181c"))
        g.ellipse(12, 12, 4, 2.6, C("#e35a4a"))
        g.ellipse(12, 11, 3, 1.8, C("#ff8a70"))
        g.set(11, 10, C("#ffe0b8"))
        return g
    if kind == "placa-presion":
        g = Grid(24, 24)
        rng = random.Random(227)
        g.rect(0, 0, 24, 24, C("#5a5648"))
        g.rect(0, 15, 24, 9, C(STONE[2]))
        g.noise(0, 15, 24, 9, [C(t) for t in STONE[1:4]], rng)
        g.rect(2, 15, 20, 2, C(STONE[4]))
        g.rect(5, 18, 14, 4, C("#7d8478"))
        g.frame(5, 18, 14, 4, C("#22251f"))
        g.rect(8, 19, 8, 1, C("#c6ccc6"))
        _chev(g, 12, 10, C(GOLD[2]), 3)
        return g
    if kind == "lampara-senal":
        g = _mech_panel(229)
        g.ellipse(12, 12, 6, 6, C("#14181c"))
        g.ellipse(12, 12, 4.4, 4.4, C("#6f6a63"))
        g.ellipse(12, 12, 2.6, 2.6, C("#9aa19d"))
        g.set(11, 10, C("#e8ede4"))
        return g
    # Panel genérico + glifo.
    seed = 230 + (len(kind) * 7) % 13
    g = _mech_panel(240 + seed)
    _mech_glyph(g, kind)
    return g


def gold_hi(g):
    return C(GOLD[3])


def lamp_on():
    g = _mech_panel(233)
    g.ellipse(12, 12, 7, 7, C("#8a6420"))
    g.ellipse(12, 12, 5.4, 5.4, C("#f2b04a"))
    g.ellipse(12, 12, 3.4, 3.4, C("#ffe9a8"))
    g.set(11, 10, C("#fffdf2"))
    for dx, dy in [(0, -9), (0, 9), (-9, 0), (9, 0)]:
        g.line(12, 12, 12 + dx, 12 + dy, C("#f2d484"))
    return g


def door_block(open_):
    """Puerta de tablones: cerrada llena la celda; abierta = hoja abatida al
    borde izquierdo + marco visible (se lee abierta sin colisionar)."""
    g = Grid(24, 24)
    rng = random.Random(241 if open_ else 239)
    if open_:
        # Abierta: fondo TRANSPARENTE (se ve el mundo a través); quedan la
        # hoja abatida al borde izquierdo y las jambas superior/derecha.
        g.frame(0, 0, 24, 24, C("#2e1f12"))  # IV-C/7: marco oscuro de contraste
        g.rect(1, 1, 3, 22, C(WOOD[3]))
        g.rect(1, 1, 3, 2, C(WOOD[4]))
        for y in (5, 11, 17):
            g.rect(1, y, 4, 2, C(WOOD[2]))
        g.rect(21, 1, 2, 22, C(WOOD[2]))  # jamba derecha
        g.rect(1, 0, 22, 2, C(WOOD[2]))   # dintel
        g.rect(1, 22, 22, 1, C(WOOD[2]))  # umbral
        g.ellipse(4, 12, 1.2, 1.2, C(GOLD[2])); g.set(4, 12, C("#3a2718"))
        return g
    g.rect(0, 0, 24, 24, C("#2e1f12"))
    for x in range(2, 22):
        tone = WOOD[2] if (x // 5) % 2 else WOOD[1]
        for y in range(2, 22):
            g.set(x, y, C(tone if (x + y) % 7 else WOOD[3]))
    g.rect(2, 5, 20, 2, C("#4b3320")); g.rect(2, 16, 20, 2, C("#4b3320"))
    g.rect(2, 5, 20, 1, C("#9aa19d")); g.rect(2, 16, 20, 1, C("#9aa19d"))
    for x in (4, 19):
        for y in (6, 17):
            g.set(x, y, C("#e8ede4"))
    g.ellipse(18, 12, 1.8, 1.8, C(GOLD[2])); g.set(18, 12, C("#3a2718"))
    return g


def piston_block(sticky):
    """Pistón: cuerpo de piedra, cabeza de tablón de madera a la derecha y
    chevrón de empuje; el adhesivo lleva baba verde en la cara de empuje."""
    g = _mech_panel(251 if sticky else 257, tones=["#3a332a", "#626b66", "#7b847d", "#969e95", "#b3b9af"])
    g.rect(13, 7, 9, 10, C(WOOD[2]))
    g.rect(13, 7, 9, 2, C(WOOD[4])); g.rect(13, 15, 9, 2, C(WOOD[0]))
    for y in range(9, 15):
        g.set(17, y, C(WOOD[1]))
    _chev(g, 17, 12, C("#3a2718"), 3)
    g.rect(4, 10, 5, 4, C("#4b3320")); g.rect(4, 10, 5, 1, C(GOLD[2]))
    if sticky:
        g.ellipse(21, 12, 2.2, 4, C("#57a967"))
        g.ellipse(20, 10, 1.6, 2, C("#79c17d"))
        g.set(21, 9, C("#c8f0c9")); g.set(22, 14, C("#79c17d"))
    return g


def platform_block():
    """Plataforma móvil: losa metálica con remaches y chaveta central."""
    g = Grid(24, 24)
    rng = random.Random(263)
    g.rect(0, 0, 24, 24, C("#24211c"))
    g.rect(1, 13, 22, 9, C("#7d8580"))
    g.noise(1, 15, 22, 6, [C("#8a9290"), C("#6f7672"), C("#9aa19d")], rng)
    g.rect(1, 13, 22, 2, C("#c6ccc6")); g.rect(1, 20, 22, 2, C("#454a46"))
    for x, y in [(3, 16), (20, 16), (3, 19), (20, 19)]:
        g.ellipse(x, y, 1.2, 1.2, C("#3a332a")); g.set(x - 0.6, y - 0.6, C("#e8ede4"))
    g.rect(10, 16, 4, 3, C(COPPER[2])); g.set(11, 17, C(COPPER[4]))
    _chev(g, 12, 8, C("#63e6d5"), 3)
    return g


def hopper_block():
    """Tolva: embudo ancho arriba que estrecha a un tubo corto abajo."""
    g = Grid(24, 24)
    rng = random.Random(271)
    g.rect(0, 0, 24, 24, C("#2e2b28"))
    g.rect(3, 3, 18, 3, C("#6f7672")); g.rect(3, 3, 18, 1, C("#c6ccc6"))
    g.poly([(4, 6), (20, 6), (15, 15), (9, 15)], C("#8a9290"))
    g.poly([(7, 8), (17, 8), (14, 13), (10, 13)], C("#6f7672"))
    g.rect(10, 15, 4, 6, C("#9aa19d")); g.rect(10, 15, 4, 1, C("#dde3da"))
    g.ellipse(12, 10, 3, 1.8, C("#14181c"))
    g.ellipse(12, 10, 1.6, 1, C("#3a332a"))
    for _ in range(10):
        g.set(rng.randrange(6, 18), rng.randrange(7, 14), C("#7d5732"))
    return g


def conduit_block(sorter=False):
    """Conducto: tubo horizontal con canal oscuro y chevrones de flujo;
    el clasificador añade tolva corta y patrón de damero de filtro."""
    g = Grid(24, 24)
    g.rect(0, 0, 24, 24, C("#2e2b28"))
    g.rect(0, 8, 24, 8, C(COPPER[0]))
    g.rect(0, 9, 24, 6, C(COPPER[2]))
    g.rect(0, 11, 24, 2, C("#241708"))
    for cx in (5, 12, 19):
        _chev(g, cx, 12, C(COPPER[4]), 3)
    g.rect(0, 8, 24, 1, C(COPPER[4])); g.rect(0, 15, 24, 1, C(COPPER[1]))
    if sorter:
        g.poly([(8, 2), (16, 2), (14, 8), (10, 8)], C("#9aa19d"))
        for i, x in enumerate((4, 9, 14, 19)):
            g.set(x, 19, C(TEALW[1] if i % 2 else GOLD[2]))
            g.set(x + 2, 20, C(GOLD[2] if i % 2 else TEALW[1]))
    return g


def factory_block():
    """Fábrica: nave con chimenea, puerta de horno y engranaje grabado."""
    g = Grid(24, 24)
    rng = random.Random(277)
    g.rect(0, 0, 24, 24, C("#33291f"))
    g.rect(3, 9, 18, 13, C("#7d5732"))
    g.noise(4, 15, 16, 6, [C(WOOD[1]), C(WOOD[2])], rng)
    g.rect(3, 9, 18, 2, C("#4b3320")); g.rect(3, 9, 18, 1, C(WOOD[4]))
    g.rect(17, 2, 4, 8, C("#8a5c39")); g.rect(17, 2, 4, 1, C("#4b3320"))
    g.rect(18, 3, 2, 3, C("#241708"))
    g.ellipse(9, 14, 3.4, 3.4, C("#3a3f3d"))
    g.ellipse(9, 14, 2.2, 2.2, C("#9aa19d"))
    g.rect(8, 13, 2, 2, C("#14181c"))
    g.rect(15, 16, 4, 6, C("#241708")); g.rect(15, 16, 4, 1, C(COPPER[3]))
    return g


def reaper_block():
    """Segadora: cuerpo con ruedas, barra de corte delantera y mango."""
    g = Grid(24, 24)
    g.rect(4, 12, 13, 6, C("#b8413f")); g.rect(4, 12, 13, 2, C("#e35a4a"))
    g.rect(4, 17, 13, 1, C("#8c2f35"))
    g.ellipse(7, 20, 2.6, 2.4, C("#14181c")); g.ellipse(15, 20, 2.6, 2.4, C("#14181c"))
    g.set(7, 20, C("#9aa19d")); g.set(15, 20, C("#9aa19d"))
    g.rect(16, 9, 7, 3, C("#9aa19d")); g.line(17, 10, 22, 10, C("#dde3da"))
    for x in range(13, 23):
        g.set(x, 18, C("#e8ede4"))
    g.poly([(18, 8), (23, 3), (21, 9)], C("#79c17d"))
    return g


def potato_press_block():
    """Prensa-patata (máquina demo del mod de prueba, Etapa IV-B):
    bastidor de madera, husillo y placa de hierro sobre una papa."""
    g = Grid(24, 24)
    rng = random.Random(281)
    g.rect(0, 0, 24, 24, C("#33291f"))
    g.noise(3, 3, 18, 18, [C(WOOD[1]), C(WOOD[2])], rng)
    g.rect(3, 3, 3, 18, C(WOOD[2])); g.rect(18, 3, 3, 18, C(WOOD[2]))
    g.rect(3, 3, 18, 3, C(WOOD[3])); g.rect(3, 3, 18, 1, C(WOOD[4]))
    g.rect(11, 6, 2, 5, C("#9aa19d")); g.rect(11, 6, 2, 1, C("#dde3da"))
    g.rect(7, 10, 10, 3, C("#5a615e")); g.rect(7, 10, 10, 1, C("#c6ccc6"))
    g.ellipse(12, 16, 4.6, 3.4, C("#c9a06a"))
    g.ellipse(12, 16, 3.2, 2.2, C("#a87f4e"))
    g.set(10, 15, C("#8a6535")); g.set(14, 17, C("#8a6535"))
    g.rect(5, 20, 14, 2, C(WOOD[2])); g.rect(5, 20, 14, 1, C(WOOD[4]))
    return g


def sensor_sack_block():
    """Sensor-bulto (sensor demo del mod de prueba): panel de señal con
    una papa y puntos de conteo ascendentes."""
    g = _mech_panel(283)
    g.ellipse(10, 11, 4, 3, C("#c9a06a"))
    g.ellipse(10, 11, 2.6, 1.8, C("#a87f4e"))
    g.set(9, 10, C("#8a6535"))
    for i, x in enumerate((15, 18, 21)):
        g.set(x, 8 + i, C(GOLD[2])); g.set(x, 9 + i, C(GOLD[3]))
    _chev(g, 12, 19, gold_hi(g), 3)
    return g


def wrench_item():
    """Llave inglesa: aro con boca arriba-derecha, mango diagonal y dientes."""
    g = Grid(28, 28)
    for i in range(13):
        x, y = 4 + i, 24 - i
        g.rect(x, y, 3, 3, C("#8a9290"))
        g.rect(x, y + 2, 3, 1, C("#5a615e"))
        g.rect(x, y, 3, 1, C("#c6ccc6"))
    g.ellipse(20, 8, 6, 6, C("#9aa19d"))
    g.ellipse(20, 8, 3.4, 3.4, None)
    g.poly([(21, 2), (27, 4), (23, 8), (20, 5)], C("#9aa19d"))
    g.set(22, 5, C("#eef2ea")); g.set(24, 4, C("#eef2ea"))
    g.rect(5, 22, 5, 4, C("#5a615e"))
    return g


def copper_raw():
    g = Grid(24, 24)
    rng = random.Random(281)
    for cx, cy, r in [(8, 15, 5), (15, 11, 4), (16, 17, 4)]:
        g.ellipse(cx, cy, r, r * 0.85, C("#8a5a2c"))
        g.ellipse(cx, cy - 1, r * 0.6, r * 0.5, C("#d98a4a"))
        for _ in range(3):
            g.set(cx + rng.randrange(-2, 3), cy + rng.randrange(-2, 3), C(COPPER[0]))
        g.set(cx - 1, cy - 1, C("#f0a35e"))
    return g


def copper_ingot():
    g = Grid(28, 28)
    g.poly([(4, 18), (8, 10), (20, 10), (24, 18)], C("#8a5a2c"))
    g.poly([(6, 17), (9, 12), (19, 12), (22, 17)], C("#d98a4a"))
    g.rect(4, 18, 20, 4, C("#6e3f1d"))
    g.rect(8, 12, 12, 2, C("#f0a35e"))
    return g


def pure_potato():
    """Puré de papa (demo test-mod): cuenco con remolino cremoso."""
    g = Grid(24, 24)
    g.poly([(5, 12), (19, 12), (16, 21), (8, 21)], C("#8a5c39"))
    g.poly([(7, 13), (17, 13), (15, 19), (9, 19)], C("#c08a45"))
    g.ellipse(12, 11, 6.4, 3, C("#fbf7ee"))
    g.ellipse(11, 10, 3.4, 1.8, C("#ffffff"))
    g.set(13, 11, C("#efe0bd")); g.set(10, 11, C("#efe0bd"))
    g.rect(11, 6, 2, 3, C(LEAF[3]))
    return g


def main():
    os.makedirs(IMAGES, exist_ok=True)
    print("Generando arte original en", IMAGES)

    save("pasto", grass_block(), 400)
    save("tierra", dirt_block(), 400)
    save("cobblestone", cobblestone_block(), 400)
    save("command", command_block(), 554)
    save("wood", wood_planks(), 1600)
    save("tronco", log_side(), 512)
    save("hojas", leaves(), 512)
    save("flor", flower(), 554, 516)
    save("agua", water_block(), 400)
    save("ladder", ladder(), 346, 400)
    save("trigo", wheat(0), 520, 458)
    save("trigo-2", wheat(1), 520, 441)
    save("trigo-3", wheat(2), 520, 458)
    save("trigo-4", wheat(3), 502, 447)
    save("stick", stick(), 256, 256)  # cons2: 860×900 era ~6,5 KB para un icono de ~30 px
    save("tienda", shop(), 578, 530)
    save("trabajo", workbench(), 419, 421)
    save("tnt", bomb(0), 320)
    save("tnt-1", bomb(1), 320)
    save("tnt-2", bomb(2), 320)
    save("cat-flower", cat_flower(), 512)
    save("Empanadillas", empanadilla_card(), 384, 384)
    save("steve", steve_classic(), 233, 231)
    save("air", Grid(1, 1), 233, 231)
    save("inventory", inventory_gui(), 800, 750)
    save("creative-gui", creative_gui(), 720, 660)
    save("btn", arrow_button(), 54)
    save("action-btn", action_button(), 54)
    save("gui-btn", gui_button(), 112, 31)
    save("inventoryBtn", inventory_button(), 40, 27)
    # Texturas nuevas (consolidación C): cofre, bloque de comandos,
    # herramientas, carbón, espada y mira reproducible.
    save("cofre", chest(), 512)
    save("bloque-comandos", command_block_new(), 512)
    # cons2: herramientas a 256 (misma rejilla 28×28; en mano/inventario se
    # dibujan a ≤40 px, indistinguible de 512 y ~2 KB menos por textura).
    save("pico", pickaxe(["#6b7276", "#8a9290", "#c6ccc6", "#eef2ea"]), 256)
    save("pico-piedra", pickaxe(STONE), 256)
    save("pala", shovel(), 256)
    save("hacha", axe(), 256)
    save("carbon", coal(), 256)
    save("espada", sword(), 256)
    save("crosshair", crosshair(), 25, 25)
    # Fondos pergamino mesa/cofre (cons2 C): geometría 1:1 con las vistas.
    save("workbench-gui", workbench_gui(), 352, 352)
    save("chest-gui", chest_gui(), 352, 332)

    # Etapa III (C): animales (2 frames), cultivos, bloques e ítems nuevos.
    # Contratos de ids con A (entidades/animales) y B (cultivos/tools/blocks):
    # ver el bloque de funciones sobre main().
    for _kind in ("gallina", "cerdo", "vaca", "oveja", "papaseta", "acechador"):
        for _phase in (0, 1):
            save(f"{_kind}-{_phase}", animal(_kind, _phase), 256, 192)
    for _stage in range(3):
        save(f"papa-{_stage + 1}", _crop_grid("papa", _stage), 256, 234)
        save(f"zanahoria-{_stage + 1}", _crop_grid("zanahoria", _stage), 256, 234)
    save("labrada", tilled_soil(False), 256)
    save("labrada-humeda", tilled_soil(True), 256)
    save("antorcha", torch_block(), 256)
    save("carbon-mineral", mineral_block("#17181c", "#26282e",
         [(7, 8, 3), (16, 6, 2), (12, 14, 3), (18, 17, 2), (6, 18, 2)]), 256)
    save("hierro-mineral", mineral_block("#c9a27e", "#e3b95a",
         [(8, 9, 3), (17, 7, 2), (13, 15, 3), (7, 19, 2), (19, 18, 2)]), 256)
    save("nieve", snow_block(), 256)
    save("arbusto", bush(), 256)
    save("flor-azul", colored_flower("#5a7fd6", "#f2d484"), 256)
    save("flor-amarilla", colored_flower("#f2d484", "#e07b2a"), 256)
    save("piedra-suelta", loose_stone(), 256)
    save("papa-silvestre", wild_potato_plant(), 256)
    save("azada", hoe(), 256)
    save("pico-hierro", pickaxe(["#8a9290", "#aeb6ae", "#dde3da", "#ffffff"]), 256)
    save("espada-piedra", sword(blade=("#7b847d", "#b3b9af", "#626b66", "#d8ddd4")), 256)
    save("espada-hierro", sword(blade=("#aeb6ae", "#eef2ea", "#8a9290", "#ffffff")), 256)
    save("lingote-hierro", ingot(), 256)
    save("hierro-crudo", raw_iron(), 256)
    save("semilla-trigo", wheat_seeds(), 256)
    save("semilla-papa", seed_potato(), 256)
    save("papa", potato_item(False), 256)
    save("papa-cocida", potato_item(True), 256)
    save("zanahoria", carrot_item(), 256)
    save("huevo", egg_item(False), 256)
    save("huevo-cocido", egg_item(True), 256)
    save("leche", bucket(True), 256)
    save("cubo", bucket(False), 256)
    save("lana", wool_item(), 256)

    # Etapa IV (C): señales, automatización, mecanismos y cobre. Ids del
    # contrato; la metadata (sólido/pasable/drop/movilidad) es de B en
    # blocks.js y la lógica de A/B en circuits/auto.
    for _kind in ("cable", "cable-h", "cable-v", "cable-x"):
        save(_kind, cable_art(_kind), 256)
    for _kind in ("palanca", "boton", "placa-presion", "fuente-senal",
                  "lampara-senal", "repetidor", "inversor", "compuerta-and",
                  "compuerta-or", "compuerta-xor", "memoria-sr", "contador",
                  "comparador", "temporizador", "detector-flanco",
                  "sensor-jugador", "sensor-criatura", "sensor-luz",
                  "sensor-hora", "sensor-cultivo", "sensor-inventario",
                  "sensor-horno"):
        save(_kind, signal_block(_kind), 256)
    save("lampara-senal-encendida", lamp_on(), 256)
    save("tolva", hopper_block(), 256)
    save("conducto", conduit_block(False), 256)
    save("clasificador", conduit_block(True), 256)
    save("fabrica", factory_block(), 256)
    save("segadora", reaper_block(), 256)
    save("puerta", door_block(False), 256)
    save("puerta-abierta", door_block(True), 256)
    save("piston", piston_block(False), 256)
    save("piston-adhesivo", piston_block(True), 256)
    save("plataforma", platform_block(), 256)
    save("cobre-mineral", mineral_block("#d98a4a", "#f0a35e",
         [(8, 9, 3), (17, 7, 2), (12, 14, 3), (7, 18, 2), (19, 18, 2)]), 256)
    save("cobre-crudo", copper_raw(), 256)
    save("lingote-cobre", copper_ingot(), 256)
    save("llave", wrench_item(), 256)
    save("pure-papa", pure_potato(), 256)
    # Bloques del mod demo de la Etapa IV-B (test-mod): sin estas texturas
    # el loader pedía PNGs inexistentes (404 en cada arranque).
    save("prensa-patata", potato_press_block(), 256)
    save("sensor-bulto", sensor_sack_block(), 256)
    # Tercer frame de marcha (intermedio neutro) gallina/cerdo/vaca/oveja.
    for _kind in ("gallina", "cerdo", "vaca", "oveja"):
        save(f"{_kind}-2", animal(_kind, 2), 256, 192)

    # ICO con un único icono PNG de 256x256
    icon = favicon_grid().scale(16, 16)
    png = icon.png()
    ico = (struct.pack("<HHH", 0, 1, 1) +
           struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 22) + png)
    with open(os.path.join(ROOT, "favicon.ico"), "wb") as fh:
        fh.write(ico)
    print("  favicon.ico                256x256")


if __name__ == "__main__":
    main()
