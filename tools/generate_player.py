#!/usr/bin/env python3
"""
Hoja de sprites del personaje (Etapa V.5, Frente C), pixel-art ORIGINAL.

No usa ninguna imagen de Minecraft ni de terceros: redibuja al personaje
histórico de `generate_graphics.py::steve_classic` (misma paleta, misma
rejilla 16x16, mismas proporciones de cuerpo) con poses nouvelles. La semilla
es fija (de hecho no hay azar), así que `python3 tools/generate_player.py`
siempre produce el mismo PNG.

Cada frame mide 16x16 píxeles lógicos y se escala x5 (vecino más cercano) a
80x80 en la hoja. La zona opaca ocupa x=1..14 de 16 (=87.5% del frame), igual
que el steve.png histórico (204/233 = 87.55%), de modo que `player.js` pueda
seguir usando el mismo AABB de colisión (BODY_W).

Orden de estados en la hoja (8 columnas, 4 filas, 30 frames):

    idle(3) walk(6) run(4) jump(2) fall(2) land(2)
    mine(3) attack(3) eat(2) hurt(2) interact(1)

Uso:  python3 tools/generate_player.py
Salida: assets/images/player-sheet.png
Sin dependencias externas.
"""

import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")
CELL = 16
SCALE = 5
FRAME = CELL * SCALE
COLS = 8

# Orden canónico: player-anim.js reproduce esta tabla en el mismo orden.
STATE_FRAMES = [
    ("idle", 3), ("walk", 6), ("run", 4), ("jump", 2), ("fall", 2),
    ("land", 2), ("mine", 3), ("attack", 3), ("eat", 2), ("hurt", 2),
    ("interact", 1),
    # Etapa V.6 (C): estados que antes se improvisaban con walk/interact.
    ("start", 3), ("brake", 2), ("turn", 2), ("climb", 4),
    ("use", 3), ("build", 2),
]


def C(h, a=255):
    s = h.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), a)


class Grid:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = [[None] * w for _ in range(h)]

    def set(self, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = c

    def rect(self, x, y, w, h, c):
        for yy in range(int(y), int(y + h)):
            for xx in range(int(x), int(x + w)):
                self.set(xx, yy, c)

    def scale(self, factor):
        out = Grid(self.w * factor, self.h * factor)
        for yy in range(out.h):
            for xx in range(out.w):
                out.set(xx, yy, self.px[yy // factor][xx // factor])
        return out

    def save(self, path):
        raw = bytearray()
        for row in self.px:
            raw.append(0)
            for c in row:
                raw.extend(c[:4] if c is not None else (0, 0, 0, 0))

        def chunk(tag, data):
            return (struct.pack(">I", len(data)) + tag + data +
                    struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

        ihdr = struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0)
        with open(path, "wb") as fh:
            fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
                     chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


HAIR = C("#3f2a17")
HAIR2 = C("#5c3f24")
SKIN = C("#e0a476")
SKIN2 = C("#c58a5e")
NOSE = C("#a96f49")
WHITE = C("#fffaf0")
PUPIL = C("#3659b8")
SHIRT = C("#0aa3a3")
SHIRT2 = C("#007d7d")
LIGHT = C("#25c5c2")
PANTS = C("#2f3336")
PANTS2 = C("#6f7375")
SHOE = C("#1c1f21")
MOUTH = C("#7a4a35")
TONGUE = C("#d97575")
BLUSH = C("#d98a72")


def face(g, dy, mood):
    """Ojos, cejas y boca. `dy` desplaza la cabeza (respiración/agacharse)."""
    if mood == 'blink':
        g.rect(5, dy + 5, 3, 1, HAIR)
        g.rect(9, dy + 5, 3, 1, HAIR)
    elif mood == 'hurt':
        for ex in (5, 9):
            g.set(ex, dy + 5, HAIR); g.set(ex + 2, dy + 5, HAIR)
            g.set(ex + 1, dy + 6, HAIR)
            g.set(ex, dy + 7, HAIR); g.set(ex + 2, dy + 7, HAIR)
    elif mood in ('surprised', 'excited'):
        g.rect(5, dy + 5, 3, 3, WHITE)
        g.rect(9, dy + 5, 3, 3, WHITE)
        g.rect(6, dy + 6, 1, 2, PUPIL)
        g.rect(10, dy + 6, 1, 2, PUPIL)
    else:
        g.rect(5, dy + 5, 3, 2, WHITE)
        g.rect(9, dy + 5, 3, 2, WHITE)
        g.rect(6, dy + 5, 1, 2, PUPIL)
        g.rect(10, dy + 5, 1, 2, PUPIL)
        if mood in ('determined', 'angry', 'focus'):
            g.rect(5, dy + 4, 3, 1, HAIR)
            g.set(9, dy + 4, HAIR); g.set(11, dy + 4, HAIR)
        elif mood == 'excited':
            g.rect(5, dy + 4, 3, 1, HAIR)
            g.rect(9, dy + 4, 3, 1, HAIR)

    g.rect(7, dy + 7, 2, 1, NOSE)
    if mood in ('surprised', 'excited'):
        g.rect(6, dy + 8, 4, 2, MOUTH)
        g.rect(7, dy + 8, 2, 1, TONGUE)
    elif mood == 'angry':
        g.rect(6, dy + 8, 4, 1, MOUTH)
        g.set(6, dy + 9, MOUTH); g.set(9, dy + 9, MOUTH)
    elif mood == 'chew':
        g.rect(6, dy + 8, 4, 1, MOUTH)
        g.set(7, dy + 9, C("#f2d484")); g.set(8, dy + 9, MOUTH)
    elif mood == 'smile':
        g.rect(6, dy + 8, 4, 1, MOUTH)
        g.set(5, dy + 7, MOUTH); g.set(10, dy + 7, MOUTH)
    elif mood == 'focus':
        g.rect(6, dy + 9, 4, 1, MOUTH)
    elif mood == 'hurt':
        g.rect(6, dy + 8, 4, 2, MOUTH)
    else:
        g.rect(6, dy + 8, 4, 1, SKIN2)
        g.set(7, dy + 8, NOSE); g.set(8, dy + 8, NOSE)

    if mood in ('chew', 'smile'):
        g.rect(4, dy + 7, 1, 2, BLUSH)
        g.rect(11, dy + 7, 1, 2, BLUSH)


def pose(**kw):
    p = dict(
        head_dy=0, torso_dy=0, arm_l_x=1, arm_l_y=11,
        arm_r_x=13, arm_r_y=11, leg_split=False,
        leg_l_dx=0, leg_l_dy=0, leg_r_dx=0, leg_r_dy=0,
        mood='neutral',
    )
    p.update(kw)
    return p


def draw(g, p):
    """Dibuja una pose en una rejilla 16x16 (x=1..14 = zona opaca)."""
    dy = p['head_dy']
    # Cuello: tapa el hueco cuando la cabeza sube por la respiración/salto.
    g.rect(6, min(10, dy + 10), 4, 2, SKIN)

    # Cabeza (misma geometría que steve_classic).
    g.rect(2, dy + 0, 12, 4, HAIR)
    g.rect(3, dy + 1, 10, 3, HAIR2)
    g.rect(2, dy + 3, 2, 4, HAIR)
    g.rect(12, dy + 3, 2, 4, HAIR)
    g.rect(4, dy + 3, 8, 8, SKIN)
    g.rect(4, dy + 3, 8, 1, SKIN2)
    g.rect(4, dy + 10, 8, 1, SKIN2)
    face(g, dy, p['mood'])

    # Torso.
    ty = 11 + p['torso_dy']
    g.rect(3, ty, 10, 2, SHIRT)
    g.rect(3, ty, 10, 1, LIGHT)
    g.rect(3, ty + 1, 10, 1, SHIRT2)

    # Brazos: la mano derecha es la que agarra el objeto en pantalla. Cuando
    # el brazo sube (minar/atacar/salto/comer) se dibuja el antebrazo COMPLETO
    # hasta el hombro, para que el gesto se lea a 1x y no parezca un mechón.
    for side in ('l', 'r'):
        ax, ay = p['arm_' + side + '_x'], p['arm_' + side + '_y']
        if ay < 11:
            g.rect(ax, ay, 2, 12 - ay, SKIN)
            g.rect(ax, ay, 1, 12 - ay, SKIN2)
        else:
            g.rect(ax, ay, 2, 2, SKIN)
            g.rect(ax, ay, 2, 1, SKIN2)

    # Piernas: siempre al menos un zapato en y=15 (contacto con el suelo).
    if p['leg_split']:
        for side, base in (('l', 3), ('r', 9)):
            lx = base + p['leg_' + side + '_dx']
            ly = 13 + p['leg_' + side + '_dy']
            g.rect(lx, ly, 4, 3, PANTS)
            g.rect(lx + 1, ly + 1, 2, 1, PANTS2)
            g.rect(lx, ly + 2, 4, 1, SHOE)
    else:
        g.rect(3, 13, 10, 3, PANTS)
        g.rect(4, 14, 2, 1, PANTS2)
        g.rect(9, 14, 2, 1, PANTS2)
        g.rect(3, 15, 4, 1, SHOE)
        g.rect(9, 15, 4, 1, SHOE)


# Cada lista tiene exactamente tantas poses como cells el estado en
# STATE_FRAMES. Las variantes de marcha alternan pierna de apoyo (dy=0).
POSES = {
    'idle': [
        pose(), pose(head_dy=-1), pose(),
    ],
    'walk': [
        pose(leg_split=True, leg_l_dx=-1, leg_l_dy=0, leg_r_dx=1, leg_r_dy=-1,
             arm_l_y=12, arm_r_y=10),
        pose(head_dy=-1, leg_split=True, leg_l_dx=0, leg_l_dy=-1,
             leg_r_dx=0, leg_r_dy=0),
        pose(leg_split=True, leg_l_dx=1, leg_l_dy=-1, leg_r_dx=-1, leg_r_dy=0,
             arm_l_y=10, arm_r_y=12),
        pose(head_dy=-1, leg_split=True, leg_l_dx=0, leg_l_dy=0,
             leg_r_dx=0, leg_r_dy=-1),
        pose(leg_split=True, leg_l_dx=-1, leg_l_dy=-1, leg_r_dx=1, leg_r_dy=0,
             arm_l_y=12, arm_r_y=10),
        pose(leg_split=True, leg_l_dx=0, leg_l_dy=0, leg_r_dx=0, leg_r_dy=0),
    ],
    'run': [
        pose(head_dy=0, mood='determined', leg_split=True, leg_l_dx=-1,
             leg_l_dy=-1, leg_r_dx=1, leg_r_dy=0, arm_l_y=12, arm_r_y=9),
        pose(head_dy=-1, mood='determined', leg_split=True, leg_l_dx=0,
             leg_l_dy=0, leg_r_dx=0, leg_r_dy=-1, arm_l_y=11, arm_r_y=10),
        pose(head_dy=0, mood='determined', leg_split=True, leg_l_dx=1,
             leg_l_dy=0, leg_r_dx=-1, leg_r_dy=-1, arm_l_y=9, arm_r_y=12),
        pose(head_dy=-1, mood='determined', leg_split=True, leg_l_dx=0,
             leg_l_dy=-1, leg_r_dx=0, leg_r_dy=0, arm_l_y=10, arm_r_y=11),
    ],
    'jump': [
        pose(head_dy=-1, mood='excited', leg_split=True, leg_l_dx=-1,
             leg_l_dy=-1, leg_r_dx=1, leg_r_dy=-1, arm_l_y=9, arm_r_y=9),
        pose(head_dy=-1, mood='surprised', leg_split=True, leg_l_dx=-1,
             leg_l_dy=-2, leg_r_dx=1, leg_r_dy=-2, arm_l_y=8, arm_r_y=8),
    ],
    'fall': [
        pose(mood='surprised', leg_split=True, leg_l_dx=-1, leg_l_dy=-1,
             leg_r_dx=1, leg_r_dy=-1, arm_l_y=8, arm_r_y=9),
        pose(head_dy=-1, mood='surprised', leg_split=True, leg_l_dx=-1,
             leg_l_dy=-1, leg_r_dx=1, leg_r_dy=0, arm_l_y=9, arm_r_y=8),
    ],
    'land': [
        pose(head_dy=1, torso_dy=1, mood='focus', arm_l_y=12, arm_r_y=12),
        pose(head_dy=0, torso_dy=0, mood='neutral', arm_l_y=11, arm_r_y=11),
    ],
    'mine': [
        pose(mood='focus', arm_r_x=13, arm_r_y=8,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
        pose(mood='focus', arm_r_x=13, arm_r_y=10,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
        pose(mood='focus', arm_r_x=13, arm_r_y=12,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
    ],
    'attack': [
        pose(mood='angry', arm_r_x=13, arm_r_y=8,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
        # V6-C: x=13 para que el antebrazo toque el hombro (en x=14 flotaba).
        pose(mood='angry', arm_r_x=13, arm_r_y=10,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
        pose(mood='angry', arm_r_x=13, arm_r_y=12,
             leg_split=True, leg_l_dx=-1, leg_r_dx=1),
    ],
    'eat': [
        pose(mood='chew', arm_r_x=12, arm_r_y=9),
        pose(mood='chew', arm_r_x=12, arm_r_y=9, head_dy=-1),
    ],
    'hurt': [
        # V6-C: brazos en x=1/13 (no 0/14): en x=0/14 flotaban separados del
        # torso (x=3..12) y se veían como dos manos sueltas.
        pose(head_dy=-1, mood='hurt', arm_l_x=1, arm_l_y=9,
             arm_r_x=13, arm_r_y=9),
        pose(mood='hurt', arm_l_x=1, arm_l_y=10,
             arm_r_x=13, arm_r_y=10),
    ],
    'interact': [
        pose(mood='smile', arm_r_x=13, arm_r_y=11),
    ],
    'start': [
        pose(head_dy=-1, mood='determined', leg_split=True, leg_l_dx=-1,
             leg_l_dy=0, leg_r_dx=1, leg_r_dy=-1, arm_l_y=12, arm_r_y=10),
        pose(mood='determined', leg_split=True, leg_l_dx=-1, leg_l_dy=-1,
             leg_r_dx=1, leg_r_dy=0, arm_l_y=10, arm_r_y=12),
        pose(mood='neutral', leg_split=True, leg_l_dx=0, leg_l_dy=0,
             leg_r_dx=0, leg_r_dy=0),
    ],
    'brake': [
        pose(head_dy=1, mood='focus', leg_split=True, leg_l_dx=-1, leg_l_dy=0,
             leg_r_dx=1, leg_r_dy=0, arm_l_y=12, arm_r_y=9),
        pose(head_dy=0, mood='neutral', leg_split=True, leg_l_dx=-1,
             leg_l_dy=0, leg_r_dx=1, leg_r_dy=0, arm_l_y=11, arm_r_y=11),
    ],
    'turn': [
        pose(head_dy=-1, mood='focus', arm_l_y=9, arm_r_y=12,
             leg_split=True, leg_l_dx=-1, leg_l_dy=0, leg_r_dx=1, leg_r_dy=-1),
        pose(head_dy=0, mood='neutral', arm_l_y=12, arm_r_y=9,
             leg_split=True, leg_l_dx=-1, leg_l_dy=-1, leg_r_dx=1, leg_r_dy=0),
    ],
    'climb': [
        pose(head_dy=-1, mood='focus', arm_l_y=8, arm_r_y=8, leg_split=True,
             leg_l_dx=-1, leg_l_dy=-1, leg_r_dx=1, leg_r_dy=-2),
        pose(mood='focus', arm_l_y=9, arm_r_y=9, leg_split=True,
             leg_l_dx=-1, leg_l_dy=-2, leg_r_dx=1, leg_r_dy=-1),
        pose(head_dy=-1, mood='focus', arm_l_y=8, arm_r_y=8, leg_split=True,
             leg_l_dx=-1, leg_l_dy=-1, leg_r_dx=1, leg_r_dy=-2),
        pose(mood='focus', arm_l_y=9, arm_r_y=9, leg_split=True,
             leg_l_dx=-1, leg_l_dy=-2, leg_r_dx=1, leg_r_dy=-1),
    ],
    'use': [
        pose(mood='focus', arm_r_x=13, arm_r_y=9),
        pose(mood='focus', arm_r_x=13, arm_r_y=11),
        pose(mood='focus', arm_r_x=13, arm_r_y=13),
    ],
    'build': [
        pose(mood='smile', arm_r_x=13, arm_r_y=9),
        pose(mood='smile', arm_r_x=13, arm_r_y=11),
    ],
}


def main():
    frames = []
    for state, count in STATE_FRAMES:
        assert len(POSES[state]) == count, (state, count, len(POSES[state]))
        for p in POSES[state]:
            g = Grid(CELL, CELL)
            draw(g, p)
            frames.append(g.scale(SCALE))
    rows = (len(frames) + COLS - 1) // COLS
    sheet = Grid(FRAME * COLS, FRAME * rows)
    for i, g in enumerate(frames):
        ox, oy = (i % COLS) * FRAME, (i // COLS) * FRAME
        for yy in range(FRAME):
            for xx in range(FRAME):
                c = g.px[yy][xx]
                if c is not None:
                    sheet.px[oy + yy][ox + xx] = c
    path = os.path.join(IMAGES, "player-sheet.png")
    sheet.save(path)
    print("  player-sheet.png  %dx%d  (%d frames)" % (sheet.w, sheet.h, len(frames)))


if __name__ == '__main__':
    main()
