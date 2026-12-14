#!/usr/bin/env python3
"""Frames de ACTIVIDAD para criaturas y habitantes (Etapa V.6, Frente C).

Arte ORIGINAL derivado de los sprites generados por generate_graphics.py y
generate_npcs.py: se desplazan bandas de píxeles (cabeza al pastar, patas al
huir/saltar, brazo/herramienta al trabajar) con desplazamientos enteros, sin
interpolación ni IA. Determinista: mismos PNG de entrada → mismos PNG de salida.

Uso:  python3 tools/generate_activity_frames.py
Salida:
    assets/images/<animal>-graze-0/1.png, -flee-0/1.png, -jump-0.png
    assets/images/patatero-<prof>[-vN]-work-0/1.png

No depende de PIL: reutiliza el lector/escritor PNG de tools/gif.py.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gif  # noqa: E402  (lector/escritor PNG en Python puro)

ROOT = os.path.dirname(HERE)
IMAGES = os.path.join(ROOT, 'assets', 'images')

ANIMALS = ['gallina', 'cerdo', 'vaca', 'oveja', 'papaseta', 'acechador']
PROFESSIONS = ['vecino', 'agricultor', 'minero', 'herrero', 'comerciante', 'transportista']
VARIANTS = ['', '-v1', '-v2']


def read(name):
    return gif._read_png(os.path.join(IMAGES, name + '.png'), rgba=True)


def save(name, w, h, px):
    gif.write_png(os.path.join(IMAGES, name + '.png'), w, h, px)
    print('  ' + name + '.png')


def move_band(px, w, h, x0, x1, y0, y1, dx, dy):
    """Mueve una banda rectangular; el origen queda transparente."""
    src = [(x, y, px[y * w + x]) for y in range(max(0, y0), min(h, y1))
           for x in range(max(0, x0), min(w, x1))
           if px[y * w + x][3] != 0]
    for x, y, _ in src:
        px[y * w + x] = (0, 0, 0, 0)
    for x, y, c in src:
        nx, ny = x + dx, y + dy
        if 0 <= nx < w and 0 <= ny < h:
            px[ny * w + nx] = c


def animal_frames():
    for name in ANIMALS:
        w0, h0, base = read(name + '-0')
        w1, h1, alt = read(name + '-1')
        assert (w0, h0) == (w1, h1), name

        # Pastar: la cabeza (tercio superior) baja; el cuerpo no se mueve.
        # 8 px = una celda lógica: la cabeza asoma un paso más abajo sin
        # dejar un hueco grande donde estaba.
        for frame, src, dy in ((0, base, 8), (1, alt, 6)):
            px = list(src)
            move_band(px, w0, h0, int(w0 * 0.20), int(w0 * 0.92), 0, int(h0 * 0.42), 0, dy)
            save(f'{name}-graze-{frame}', w0, h0, px)

        # Huida: las patas (tercio inferior) se desplazan hacia atrás.
        for frame, src, dx in ((0, base, 20), (1, alt, -20)):
            px = list(src)
            move_band(px, w0, h0, int(w0 * 0.18), int(w0 * 0.86),
                      int(h0 * 0.62), h0, dx, 4)
            save(f'{name}-flee-{frame}', w0, h0, px)

        # Salto: todo el cuerpo sube y la franja inferior se estira.
        px = list(base)
        move_band(px, w0, h0, 0, w0, 0, h0, 0, -14)
        move_band(px, w0, h0, int(w0 * 0.25), int(w0 * 0.75),
                  int(h0 * 0.78), h0, 0, 12)
        save(f'{name}-jump-0', w0, h0, px)


def npc_frames():
    for prof in PROFESSIONS:
        for variant in VARIANTS:
            stem = f'patatero-{prof}{variant}'
            w, h, walk = read(stem + '-1')
            # El accesorio de oficio vive en el lado derecho del sprite: se
            # balancea arriba/abajo para que el trabajo se lea como gesto.
            for frame, dy in ((0, 14), (1, -12)):
                px = list(walk)
                move_band(px, w, h, int(w * 0.62), w, int(h * 0.28),
                          int(h * 0.76), 0, dy)
                save(f'{stem}-work-{frame}', w, h, px)


def main():
    print('animales:', ', '.join(ANIMALS))
    animal_frames()
    print('habitantes:', ', '.join(PROFESSIONS))
    npc_frames()
    print('listo')


if __name__ == '__main__':
    main()
