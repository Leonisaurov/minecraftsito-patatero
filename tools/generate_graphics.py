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
    "M": ("101", "111", "111", "101", "101"), "N": ("101", "111", "111", "111", "101"),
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
        x += (3 + spacing) * scale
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
    g = Grid(24, 24)
    rng = random.Random(37)
    g.noise(0, 0, 24, 24, [C(c) for c in STONE[:2]], rng)  # mortero
    for row, y in enumerate((3, 9, 15, 21)):
        for x in ((3, 9, 15, 21) if row % 2 == 0 else (0, 6, 12, 18)):
            r = rng.choice([3.0, 3.4, 3.8])
            g.ellipse(x, y, r, r * 0.85, C(STONE[1]))
            g.ellipse(x, y, r - 0.6, r * 0.85 - 0.5, C(rng.choice(STONE[2:5])))
            g.set(x - 1, y - 1, C(STONE[4]))
            g.set(x - 2, y, C(STONE[4]))
            g.set(x + 1, y + 1, C(STONE[1]))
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
    g = Grid(32, 32)
    rng = random.Random(53)
    g.rect(0, 0, 32, 32, C(WOOD[0]))
    for p in range(8):
        y = p * 4
        g.rect(0, y, 32, 4, C(WOOD[2]))
        g.rect(0, y, 32, 1, C(WOOD[3]))
        g.rect(0, y + 3, 32, 1, C(WOOD[1]))
        seam = (p * 9 + 3) % 32
        g.rect(seam, y, 1, 4, C(WOOD[0]))
        g.rect(seam + 1, y, 1, 4, C(WOOD[3]))
        for x in range(1, 31):
            if x in (seam, seam + 1):
                continue
            wobble = y + 1 + (1 if math.sin(x * 0.6 + p * 1.7) > 0.35 else 0)
            g.set(x, wobble, C(rng.choice([WOOD[1], WOOD[3]])))
        if p in (2, 5):
            kx = 9 if p == 2 else 23
            g.ellipse(kx, y + 2, 2.6, 1.2, C(WOOD[0]))
            g.ellipse(kx, y + 2, 1.6, 0.7, C(WOOD[3]))
            g.set(kx, y + 2, C(WOOD[1]))
        for nx in (3, 29):
            g.set(nx, y + 1, C("#6d5b42"))
            g.set(nx + 1, y + 1, C("#b6a483"))
    return g


def log_side():
    g = Grid(32, 32)
    rng = random.Random(59)
    g.noise(0, 0, 32, 32, [C(c) for c in BARK[1:]], rng)
    # crestas de corteza onduladas
    for x in range(0, 32, 3):
        for y in range(32):
            xx = x + int(1.2 * math.sin(y * 0.35 + x * 0.8))
            g.set(xx, y, C(BARK[0]))
            g.set(xx + 1, y, C(BARK[3]))
    for cx, cy in [(8, 9), (23, 22)]:
        g.ellipse(cx, cy, 5.0, 6.0, C("#2e1f12"))
        g.ellipse(cx, cy, 3.8, 4.6, C("#c08a45"))
        g.ellipse(cx, cy, 2.2, 3.0, C("#8a5a2c"))
        g.ellipse(cx, cy, 1.0, 1.6, C("#e3b95a"))
        g.set(cx - 1, cy - 1, C(WOOD[4]))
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
    g = Grid(24, 24)
    stem = C(LEAF[1])
    g.rect(12, 12, 2, 11, stem)
    g.rect(12, 12, 1, 11, C(LEAF[0]))
    g.poly([(12, 17), (8, 14), (4, 15), (7, 19), (12, 19)], C(LEAF[3]))
    g.poly([(14, 19), (18, 16), (22, 17), (19, 21), (14, 21)], C(LEAF[2]))
    g.line(7, 19, 12, 17, stem)
    g.line(18, 17, 14, 19, stem)
    for dx, dy in [(0, -5), (-5, -2), (5, -2), (-3, 3), (3, 3)]:
        px, py = 12 + dx, 8 + dy
        g.ellipse(px, py, 3.0, 3.0, C(CORAL[1]))
        g.ellipse(px - 0.5, py - 0.5, 2.2, 2.2, C(CORAL[2]))
        g.set(px - 1, py - 1, C(CORAL[3]))
    g.ellipse(12, 8, 3.2, 3.2, C("#a86f29"))
    g.ellipse(12, 8, 2.4, 2.4, C(GOLD[2]))
    g.set(11, 7, C(GOLD[4]))
    g.set(12, 7, C(GOLD[4]))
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
    g.poly([(21, 8), (25, 3), (27, 6), (23, 10)], C(LEAF[3]))
    g.line(21, 8, 26, 5, C(LEAF[2]))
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
    g = Grid(28, 48)
    g.rect(0, 0, 28, 48, C("#3b2b22"))
    g.rect(1, 1, 26, 46, C(WOOD[1]))
    g.rect(2, 2, 24, 44, C("#f6e6bf"))
    g.frame(2, 2, 24, 44, C("#cbb083"))
    for x, y in [(2, 2), (25, 2), (2, 45), (25, 45)]:
        g.set(x, y, C("#d6a660"))
    text(g, 3, 4, "EMPANA", C("#8c2f35"))
    text(g, 5, 10, "DILLA", C("#8c2f35"))
    # empanada con repulgue y carita
    g.ellipse(14, 29, 9.5, 6.5, C("#8a5c39"))
    g.ellipse(14, 28, 8.5, 5.5, C(GOLD[2]))
    for i in range(9):
        x = 5 + i * 2
        g.set(x, 24, C(GOLD[4]))
        g.set(x + 1, 25, C(GOLD[1]))
    g.set(12, 28, C("#3b2b22"))
    g.set(16, 28, C("#3b2b22"))
    g.set(12, 27, WHITE)
    g.set(16, 27, WHITE)
    g.line(13, 31, 15, 31, C("#8c2f35"))
    g.set(12, 30, C("#d77d75"))
    g.set(16, 30, C("#d77d75"))
    # papita coleccionable abajo
    g.ellipse(14, 41, 3.6, 2.6, C("#a57446"))
    g.set(13, 40, C(GOLD[3]))
    g.rect(14, 37, 1, 2, C(LEAF[3]))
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
    text(g, 143, 4, "MOCHILA", C("#f2d484"))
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
    """Fondo PROPIO del creativo: paleta 9x4, inventario 3x9, hotbar y placa."""
    g = Grid(360, 330)
    g.rect(0, 0, 360, 330, C("#17111f"))
    g.rect(3, 3, 354, 324, C("#4a3a63"))
    g.rect(6, 6, 348, 318, C("#2e2440"))
    g.frame(6, 6, 348, 318, C("#8a6bb0"))
    g.frame(9, 9, 342, 312, C("#5b4678"))
    # Cabecera y franja de pestañas (las pestañas reales son Botones ui/).
    g.rect(40, 0, 280, 14, C("#241a33"))
    g.rect(42, 2, 276, 10, C("#6b4f8f"))
    g.frame(42, 2, 276, 10, C("#c9a3e8"))
    text(g, 180, 4, "CREATIVO", C("#fff1bd"))
    g.rect(12, 16, 336, 18, C("#241a33"))
    g.frame(12, 16, 336, 18, C("#5b4678"))
    # Separador y placa del nombre del item señalado.
    g.rect(12, 176, 336, 3, C("#8a6bb0"))
    text(g, 14, 181, "MOCHILA", C("#c9a3e8"))
    g.rect(200, 176, 148, 15, C("#17111f"))
    g.frame(200, 176, 148, 15, C("#a886cf"))

    def slot(cx, cy):
        cx, cy = int(cx), int(cy)
        g.rect(cx - 1, cy - 1, 30, 30, C("#150f1e"))
        g.rect(cx, cy, 28, 28, C("#3d3052"))
        g.frame(cx + 1, cy + 1, 26, 26, C("#6d568e"))
        g.rect(cx + 2, cy + 2, 24, 1, C("#9c7ec2"))
        g.rect(cx + 2, cy + 25, 24, 1, C("#241a33"))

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
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Cabezal curvado: arco fino de dos puntas sobre el extremo del mango.
    head = [C(c) for c in head_tones]
    g.poly([(12, 6), (17, 2), (23, 2), (27, 5), (24, 6), (19, 4), (14, 7)], head[1])
    g.poly([(14, 7), (19, 4), (24, 6), (25, 7), (19, 6), (15, 8)], head[2])
    g.line(19, 4, 24, 6, head[3] if len(head) > 3 else head[2])
    g.set(15, 7, head[-1])
    return g


def shovel():
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Pala: hoja larga y puntiaguda en el extremo superior.
    g.poly([(16, 3), (20, 2), (23, 6), (21, 13), (18, 12), (15, 6)], C("#9aa19d"))
    g.poly([(17, 4), (20, 3), (22, 6), (20, 11), (18, 10), (16, 6)], C("#c6ccc6"))
    g.line(18, 5, 20, 11, C(STONE[0]))
    g.set(19, 6, C("#eef2ea"))
    return g


def axe():
    g = Grid(28, 28)
    _handle(g, BARK[2], BARK[0])
    # Hacha: cuña de acero en el extremo, con filo claro a la derecha.
    g.poly([(16, 3), (24, 2), (25, 9), (17, 10), (15, 6)], C("#8a9290"))
    g.poly([(20, 3), (24, 2), (25, 9), (21, 9), (20, 6)], C("#c6ccc6"))
    g.line(23, 3, 24, 8, C("#eef2ea"))
    g.rect(16, 6, 4, 2, C(BARK[1]))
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


def sword():
    """Espada: hoja diagonal con guarda dorada y empuñadura marrón."""
    g = Grid(28, 28)
    # Empuñadura (abajo-izquierda).
    for i in range(6):
        x, y = 3 + i, 24 - i
        g.rect(x, y, 3, 3, C(BARK[1]))
        g.rect(x, y + 2, 3, 1, C(BARK[0]))
    # Guarda dorada perpendicular a la hoja.
    g.line(9, 15, 14, 20, C(GOLD[1]))
    g.line(10, 15, 15, 20, C(GOLD[3]))
    g.set(9, 15, C(GOLD[4]))
    # Hoja: dos filos que convergen en la punta (arriba-derecha).
    g.poly([(13, 13), (24, 3), (26, 4), (16, 15)], C("#c6ccc6"))
    g.poly([(14, 13), (23, 5), (24, 4), (17, 15)], C("#eef2ea"))
    g.line(14, 14, 24, 4, C("#8a9290"))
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
    save("stick", stick(), 860, 900)
    save("tienda", shop(), 578, 530)
    save("trabajo", workbench(), 419, 421)
    save("tnt", bomb(0), 320)
    save("tnt-1", bomb(1), 320)
    save("tnt-2", bomb(2), 320)
    save("cat-flower", cat_flower(), 512)
    save("Empanadillas", empanadilla_card(), 606, 1280)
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
    save("pico", pickaxe(["#6b7276", "#8a9290", "#c6ccc6", "#eef2ea"]), 512)
    save("pico-piedra", pickaxe(STONE), 512)
    save("pala", shovel(), 512)
    save("hacha", axe(), 512)
    save("carbon", coal(), 512)
    save("espada", sword(), 512)
    save("crosshair", crosshair(), 25, 25)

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
