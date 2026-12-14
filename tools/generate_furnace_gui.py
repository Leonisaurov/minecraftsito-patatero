#!/usr/bin/env python3
"""GUI de horno: 176x166 escalado x2, MISMA paleta que inventory.png (V.5 C).

Panel pergamino con marco de madera oscura, remaches y banda de título como
el inventario. Las coordenadas de las ranuras NO cambian: FurnaceView.js y
setRect() siguen apuntando a los mismos píxeles.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from generate_graphics import C, Grid, save  # noqa: E402

# Paleta exacta del inventario (tools/generate_graphics.py::inventory_gui).
BORDER = C('#3b2b22')
WOOD1 = C('#865b2f')
WOOD2 = C('#a2733c')
PARCHMENT = C('#e7d6ae')
FRAME = C('#f5e7c4')
INNER = C('#c2a97d')
STITCH = C('#cbb083')
NAIL = C('#d6a660')
SLOT_EDGE = C('#7a5f3d')
SLOT_FACE = C('#b9a37b')
SLOT_INNER = C('#cdbb92')
SLOT_FRAME = C('#9d845c')
SLOT_HI = C('#f5e7c4')
SLOT_SHADOW = C('#a88f68')
DARK = C('#2a2a2a')
FIRE = [C('#b83b12'), C('#ed7d1a'), C('#ffc84a')]
ARROW = C('#8c2f35')


def slot(g, x, y, size=18):
    g.rect(x - 1, y - 1, size + 2, size + 2, SLOT_EDGE)
    g.rect(x, y, size, size, SLOT_FACE)
    g.rect(x + 1, y + 1, size - 2, size - 2, SLOT_INNER)
    g.frame(x + 1, y + 1, size - 2, size - 2, SLOT_FRAME)
    g.rect(x + 2, y + 2, size - 4, 1, SLOT_HI)
    g.rect(x + 2, y + size - 3, size - 4, 1, SLOT_SHADOW)


def furnace_gui():
    g = Grid(176, 166)
    # Marco de madera y pergamino, calcado del inventario (proporciones 176/313).
    g.rect(0, 0, 176, 166, BORDER)
    g.rect(3, 3, 170, 160, WOOD1)
    g.rect(6, 6, 164, 154, WOOD2)
    g.rect(9, 9, 158, 148, PARCHMENT)
    g.frame(9, 9, 158, 148, FRAME)
    g.frame(11, 11, 154, 144, INNER)
    for x in range(16, 158, 7):
        g.set(x, 15, STITCH)
        g.set(x, 151, STITCH)
    for y in range(16, 150, 7):
        g.set(15, y, STITCH)
        g.set(160, y, STITCH)
    for cx, cy in ((15, 15), (160, 15), (15, 150), (160, 150)):
        g.rect(cx - 2, cy - 2, 5, 5, NAIL)
        g.set(cx, cy, BORDER)
    # Banda de título: el texto «Horno» lo dibuja FurnaceView.js encima.
    g.rect(30, 0, 116, 8, BORDER)
    g.rect(32, 1, 112, 6, WOOD1)
    g.frame(32, 1, 112, 6, NAIL)

    # Icono del horno (mantiene su sitio, ahora sobre pergamino).
    g.rect(9, 9, 20, 20, SLOT_EDGE)
    g.rect(11, 11, 16, 16, SLOT_FACE)
    g.rect(14, 17, 10, 8, DARK)
    g.rect(16, 19, 6, 5, FIRE[1])
    g.rect(17, 20, 4, 4, FIRE[2])

    # Ranuras: entrada, combustible y salida (coords intactas).
    slot(g, 56, 17)
    slot(g, 56, 53)
    slot(g, 116, 35)

    # Llama y flecha, ahora con la paleta cálida del pergamino.
    g.rect(55, 36, 16, 15, SLOT_EDGE)
    g.rect(56, 37, 14, 13, DARK)
    for x, y in [(61, 45), (62, 44), (63, 45), (64, 44), (65, 45),
                 (62, 42), (63, 41), (64, 42), (65, 40), (63, 39)]:
        g.set(x, y, FIRE[(x + y) % 3])
    for i in range(16):
        g.rect(78 + i, 40, 1, 6, ARROW)
    for i in range(7):
        g.rect(94 + i, 40 - i, 1, 6 + i * 2, ARROW)

    # Inventario 3x9 y hotbar de 9.
    for row in range(3):
        for col in range(9):
            slot(g, 8 + col * 18, 84 + row * 18)
    for col in range(9):
        slot(g, 8 + col * 18, 142)
    return g


if __name__ == '__main__':
    save('furnace-gui', furnace_gui(), 352, 332)
