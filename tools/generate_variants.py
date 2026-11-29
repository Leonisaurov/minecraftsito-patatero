#!/usr/bin/env python3
"""
Guarda TODAS las versiones del personaje que se fueron descartando, para
poder alternar entre ellas más adelante.

Uso:  python3 tools/generate_variants.py
Salida: assets/images/variants/*.png

Para cambiar el retrato en el juego, en graphics.js:
    steve: dry('variants/steve-fanart-v3')   (por ejemplo)
Si se deja 'steve', se usa la versión clásica actual.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import generate_graphics as G

OUT = os.path.join(G.IMAGES, "variants")

# --------------------------------------------------------------------------- #
# Paletas de cada iteración
# --------------------------------------------------------------------------- #

P_FANART = {
    "T": None,
    "H": G.C("#4a2e12"), "h": G.C("#7f603f"),
    "S": G.C("#f8bd93"), "s": G.C("#cc8d69"),
    "d": G.C("#9a5637"), "m": G.C("#b97f56"),
    "W": G.C("#fffaf2"), "E": G.C("#5b4ec4"),
    "B": G.C("#024747"), "b": G.C("#009696"), "C": G.C("#16d2cf"),
    "L": G.C("#1689b9"), "l": G.C("#024466"),
    "P": G.C("#26393a"), "p": G.C("#8fa3a4"),
}

P_COHERENTE = {
    "T": None,
    "H": G.C("#4b3320"), "h": G.C("#7d5732"),
    "S": G.C("#e8b184"), "s": G.C("#c08a60"),
    "d": G.C("#8a5c39"), "m": G.C("#b97f56"),
    "W": G.C("#fbf1d8"), "E": G.C("#2d7d78"),
    "B": G.C("#22615e"), "b": G.C("#2d7d78"), "C": G.C("#4a9b93"),
    "L": G.C("#3a7a8c"), "l": G.C("#274f63"),
    "P": G.C("#3d3a34"), "p": G.C("#6b6257"),
    "G": G.C("#d6a660"),
}

ROWS_BASE = [
    "hHHHHHHHHHHHH",
    "Hhhhhhhhhhhhh",
    "HhhhhhhHHHHHH",
    "HhhhHSSSSSSSS",
    "HhhHhSSWESWES",
    "HhHShSSWESWES",
    "HHHssSSsssHSS",
    "HssssSSddSSSS",
    "THHbbbbbbbBHT",
    "HssbbbbbbbbBs",
    "HdsLlCCCCCCld",
    "THHlllllllllH",
    "TTPppPppPppPT",
]


def fanart(palette, rows, detail=None):
    """Construye una versión de 13x13 y opcionalmente la amplía a 26x26."""
    g = G.Grid(13, 13)
    for y, row in enumerate(rows):
        for x, code in enumerate(row):
            g.set(x, y, palette[code])
    if detail is None:
        return g
    hi = G.Grid(26, 26)
    for y in range(13):
        for x in range(13):
            color = g.get(x, y)
            for dy in (0, 1):
                for dx in (0, 1):
                    hi.set(2 * x + dx, 2 * y + dy, color)
    detail(hi, palette)
    return hi


def mouth_curved(hi, palette):
    for x in (16, 20):
        hi.set(x, 14, palette["d"])
    for x in (17, 18, 19):
        hi.set(x, 14, palette["m"])
        hi.set(x, 15, palette["d"])


def mouth_curved_soft(hi, palette):
    for x in (16, 20):
        hi.set(x, 14, palette["d"])
    for x in (17, 18, 19):
        hi.set(x, 14, palette["s"])
        hi.set(x, 15, palette["d"])


def accessories(hi, palette):
    for x in range(6, 20):
        hi.set(x, 22, palette["G"])
    hi.set(12, 22, palette["d"])
    hi.set(13, 22, palette["d"])
    hi.ellipse(13, 18, 2.0, 1.4, palette["G"])
    hi.set(12, 18, palette["d"])


# --------------------------------------------------------------------------- #
# Versiones
# --------------------------------------------------------------------------- #

def patatin():
    """El personaje inventado al principio (brotes, túnica y emblema)."""
    g = G.Grid(24, 24)
    hair, hair2 = G.C("#4a3223"), G.C("#63452f")
    skin, skin2 = G.C("#d9a273"), G.C("#b77f55")
    cheek = G.C("#c97163")
    teal, teal2 = G.C("#2d7d78"), G.C("#22615e")
    collar, belt, boot = G.C("#efe2c0"), G.C("#5b3b26"), G.C("#3d2a1e")
    g.rect(6, 2, 12, 10, skin)
    g.rect(6, 2, 12, 4, hair)
    g.rect(5, 3, 2, 4, hair)
    g.rect(17, 3, 2, 3, hair)
    g.rect(6, 6, 2, 3, hair)
    g.rect(16, 6, 2, 2, hair)
    g.rect(9, 3, 5, 1, hair2)
    g.set(14, 4, hair2)
    g.set(17, 1, G.C("#2d7046"))
    g.rect(18, 0, 2, 1, G.C("#3e8c55"))
    g.set(19, 1, G.C("#79c17d"))
    g.rect(8, 6, 3, 1, hair)
    g.rect(14, 6, 3, 1, hair)
    g.rect(8, 7, 3, 2, G.C("#fdf6e6"))
    g.rect(14, 7, 3, 2, G.C("#fdf6e6"))
    g.rect(9, 7, 1, 2, G.C("#2b3b46"))
    g.rect(15, 7, 1, 2, G.C("#2b3b46"))
    g.set(9, 7, G.WHITE)
    g.set(15, 7, G.WHITE)
    g.rect(7, 9, 2, 1, cheek)
    g.rect(16, 9, 2, 1, cheek)
    g.rect(11, 8, 2, 2, skin2)
    g.rect(10, 10, 4, 1, G.C("#7a4a3a"))
    g.set(11, 10, skin2)
    g.set(12, 10, skin2)
    g.rect(10, 12, 4, 1, skin2)
    g.rect(7, 13, 10, 6, teal)
    g.rect(7, 13, 10, 1, collar)
    g.rect(7, 14, 1, 5, teal2)
    g.rect(16, 14, 1, 5, teal2)
    g.rect(7, 18, 10, 1, belt)
    g.rect(11, 18, 2, 1, G.C("#d6a660"))
    g.rect(11, 15, 2, 2, G.C("#e3b95a"))
    g.set(11, 15, G.C("#fff1bd"))
    g.rect(4, 14, 3, 4, skin)
    g.rect(17, 14, 3, 4, skin)
    g.rect(4, 17, 3, 1, skin2)
    g.rect(17, 17, 3, 1, skin2)
    g.rect(8, 19, 3, 5, G.C("#4b4038"))
    g.rect(13, 19, 3, 5, G.C("#4b4038"))
    g.rect(8, 22, 3, 2, boot)
    g.rect(13, 22, 3, 2, boot)
    return g


def v1():
    """Primera recreación del fanart (ojos violetas, cian, boca oscura)."""
    return fanart(P_FANART, ROWS_BASE)


def v2():
    """Boca suave y dos filas de pantalón."""
    rows = list(ROWS_BASE)
    rows[6] = "HHHssSSssssSS"
    rows[7] = "HssssSSmmSSSS"
    rows[11] = "THHPpppppppHT"
    return fanart(P_FANART, rows)


def v3():
    """Boca curva dibujada a 26x26."""
    rows = list(ROWS_BASE)
    rows[6] = "HHHssSSssssSS"
    rows[7] = "HssssSSssssSS"
    return fanart(P_FANART, rows, mouth_curved)


def v4():
    """Paleta unificada con el juego: latón, emblema de papa, pupilas teal."""
    rows = list(ROWS_BASE)
    rows[6] = "HHHssSSssssSS"
    rows[7] = "HssssSSssssSS"
    def extra(hi, palette):
        mouth_curved_soft(hi, palette)
        accessories(hi, palette)
    return fanart(P_COHERENTE, rows, extra)


VARIANTS = {
    "patatin": patatin,
    "steve-fanart-v1": v1,
    "steve-fanart-v2": v2,
    "steve-fanart-v3": v3,
    "steve-patatero": v4,
    "steve-clasico": G.steve_classic,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    print("Guardando variantes en", OUT)
    for name, fn in VARIANTS.items():
        grid = fn()
        out = grid.scale(233 / grid.w, 231 / grid.h)
        path = os.path.join(OUT, name + ".png")
        out.save(path)
        print("  %-20s %4dx%-4d -> %s" % (name + ".png", grid.w, grid.h, path))


if __name__ == "__main__":
    main()
