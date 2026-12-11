#!/usr/bin/env python3
"""Genera la textura del horno del mod, con el mismo estilo pixel-art que el resto."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from generate_graphics import C, Grid, save, STONE, WOOD, GOLD  # noqa: E402

S = [C(h) for h in STONE]
W = [C(h) for h in WOOD]
G = [C(h) for h in GOLD]
DARK = C('#1b1410')
FIRE = [C('#b83b12'), C('#ed7d1a'), C('#ffc84a')]


def furnace():
    g = Grid(16, 16)
    # Cuerpo de piedra con marcos
    for y in range(1, 16):
        for x in range(1, 15):
            g.set(x, y, S[(x * 3 + y * 5) % len(S)])
    for x in range(1, 15):
        g.set(x, 1, S[4]); g.set(x, 15, S[1])
    for y in range(1, 16):
        g.set(1, y, S[3]); g.set(14, y, S[2])
    # Boca del horno
    for y in range(6, 13):
        for x in range(4, 12):
            g.set(x, y, DARK)
    for x in range(4, 12):
        g.set(x, 6, S[0]); g.set(x, 12, S[3])
    for y in range(6, 13):
        g.set(4, y, S[2]); g.set(11, y, S[1])
    # Fuego
    for x in range(6, 10):
        for y in range(9, 12):
            g.set(x, y, FIRE[(x + y) % len(FIRE)])
    g.set(7, 8, FIRE[2]); g.set(8, 7, FIRE[1])
    # Chimenea y vetas de madera
    for x in range(5, 11):
        g.set(x, 0, W[1])
    for x in (2, 13):
        g.set(x, 3, W[2]); g.set(x, 4, W[3])
    g.set(7, 2, G[2]); g.set(8, 2, G[3])
    return g


if __name__ == '__main__':
    save('horno', furnace(), 400)
