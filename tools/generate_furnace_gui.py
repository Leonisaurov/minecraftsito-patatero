#!/usr/bin/env python3
"""GUI de horno estilo Minecraft: 176x166 escalado x2, con ranuras reales."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from generate_graphics import C, Grid, save  # noqa: E402

BORDER = C('#4b4b4b')
FACE = C('#c6c6c6')
LIGHT = C('#ffffff')
SHADE = C('#8b8b8b')
DARK = C('#373737')
INSIDE = C('#5b5b5b')
FIRE = [C('#b83b12'), C('#ed7d1a'), C('#ffc84a')]
ARROW = C('#8b8b8b')


def slot(g, x, y, size=18):
    g.rect(x - 1, y - 1, size + 2, size + 2, DARK)
    g.rect(x, y, size, size, INSIDE)
    g.rect(x + 1, y + 1, size - 2, size - 2, SHADE)


def furnace_gui():
    g = Grid(176, 166)
    g.rect(0, 0, 176, 166, BORDER)
    g.rect(4, 4, 168, 158, FACE)
    g.rect(4, 4, 168, 2, LIGHT)
    g.rect(4, 4, 2, 158, LIGHT)
    g.rect(4, 160, 168, 2, SHADE)
    g.rect(170, 4, 2, 158, SHADE)

    # Icono del horno
    g.rect(9, 9, 20, 20, DARK)
    g.rect(11, 11, 16, 16, SHADE)
    g.rect(14, 17, 10, 8, C('#2a2a2a'))
    g.rect(16, 19, 6, 5, FIRE[1])
    g.rect(17, 20, 4, 4, FIRE[2])

    # Ranuras: entrada, combustible y salida
    slot(g, 56, 17)
    slot(g, 56, 53)
    slot(g, 116, 35)

    # Llama (indicador de combustible)
    g.rect(55, 36, 16, 15, DARK)
    g.rect(56, 37, 14, 13, C('#2a2a2a'))
    for x, y in [(61, 45), (62, 44), (63, 45), (64, 44), (65, 45),
                 (62, 42), (63, 41), (64, 42), (65, 40), (63, 39)]:
        g.set(x, y, FIRE[(x + y) % 3])

    # Flecha de progreso
    for i in range(16):
        g.rect(78 + i, 40, 1, 6, ARROW)
    for i in range(7):
        g.rect(94 + i, 40 - i, 1, 6 + i * 2, ARROW)

    # Inventario 3x9 y hotbar de 9 (INVENTORY_SIZE = Cord(9, 4))
    for row in range(3):
        for col in range(9):
            slot(g, 8 + col * 18, 84 + row * 18)
    for col in range(9):
        slot(g, 8 + col * 18, 142)
    return g


if __name__ == '__main__':
    save('furnace-gui', furnace_gui(), 352, 332)
