#!/usr/bin/env python3
"""Codificador de GIF animado en Python puro, sin dependencias (Etapa V.6, C).

No hay PIL ni ffmpeg en la máquina: este módulo decodifica los PNG que salen de
`Page.captureScreenshot` (zlib + filtros PNG) y escribe un GIF89a con paleta
global y LZW. Determinista: mismos PNG y mismas opciones → mismo GIF byte a byte.

Uso:
    python3 tools/gif.py --fps 8 --out anim.gif frame-00.png frame-01.png ...
    python3 tools/gif.py --delay 15 --loop 0 --out anim.gif frames/*.png

Opciones:
    --fps N       cadencia (delay = round(100/N), 1/100 s); por defecto 100/delay
    --delay N     centésimas de segundo por frame (2..65535, defecto 12)
    --loop N      repeticiones (0 = infinito, defecto 0)
    --out PATH    fichero GIF de salida (obligatorio)
    --dispose N   método de disposición GIF (0/1/2, defecto 1 = no restaurar)
    --dither      activa dithering Floyd–Steinberg si hay >256 colores
    --quiet       no imprime el resumen
"""

import argparse
import glob
import math
import os
import struct
import sys
import zlib


# ---------------------------------------------------------------- PNG reader

def _read_png(path, rgba=False):
    """Devuelve (ancho, alto, pixels como lista plana de tuplas RGB/RGBA).

    `rgba=True` conserva el canal alfa (para derivar sprites transparentes).
    """
    with open(path, 'rb') as fh:
        data = fh.read()
    if not data.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError(f'{path}: no es PNG')
    pos = 8
    width = height = depth = ctype = interlace = None
    idat = bytearray()
    palette = []
    trns = None
    while pos + 8 <= len(data):
        length = struct.unpack('>I', data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if kind == b'IHDR':
            width, height, depth, ctype, comp, filt, interlace = struct.unpack('>IIBBBBB', body)
        elif kind == b'PLTE':
            palette = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif kind == b'tRNS':
            trns = body
        elif kind == b'IDAT':
            idat.extend(body)
        elif kind == b'IEND':
            break
    if interlace:
        raise ValueError(f'{path}: PNG interlazado no soportado')
    if depth not in (1, 2, 4, 8):
        raise ValueError(f'{path}: profundidad {depth} no soportada')
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(ctype)
    if channels is None:
        raise ValueError(f'{path}: tipo de color {ctype} no soportado')

    raw = zlib.decompress(bytes(idat))
    stride = (width * channels * depth + 7) // 8
    bpp = max(1, channels * depth // 8)

    def paeth(a, b, c):
        p = a + b - c
        pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
        if pa <= pb and pa <= pc:
            return a
        return b if pb <= pc else c

    def unfilter(rows):
        out = []
        prev = bytearray(stride)
        offset = 0
        for _ in range(height):
            ftype = raw[offset]
            line = bytearray(raw[offset + 1:offset + 1 + stride])
            offset += 1 + stride
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                if ftype == 1:
                    line[i] = (line[i] + a) & 255
                elif ftype == 2:
                    line[i] = (line[i] + b) & 255
                elif ftype == 3:
                    line[i] = (line[i] + ((a + b) >> 1)) & 255
                elif ftype == 4:
                    line[i] = (line[i] + paeth(a, b, c)) & 255
                elif ftype != 0:
                    raise ValueError(f'{path}: filtro PNG {ftype} desconocido')
            out.append(bytes(line))
            prev = line
        return out

    rows = unfilter(raw)

    def unpack_bits(row, x):
        bitpos = x * depth
        byte = row[bitpos >> 3]
        shift = 8 - depth - (bitpos & 7)
        return (byte >> shift) & ((1 << depth) - 1)

    pixels = []
    for row in rows:
        for x in range(width):
            if depth == 8:
                vals = [row[x * channels + c] for c in range(channels)]
            else:
                vals = [unpack_bits(row, x * channels + c) for c in range(channels)]
            if ctype == 0:
                v = vals[0] * 255 // ((1 << depth) - 1)
                rgb = (v, v, v)
            elif ctype == 2:
                rgb = (vals[0], vals[1], vals[2])
            elif ctype == 3:
                idx = vals[0]
                rgb = palette[idx] if idx < len(palette) else (0, 0, 0)
            elif ctype == 4:
                v = vals[0] * 255 // ((1 << depth) - 1)
                rgb = (v, v, v)
                if rgba:
                    a = vals[1] * 255 // ((1 << depth) - 1)
                    rgb = (v, v, v, a)
            else:
                rgb = (vals[0], vals[1], vals[2])
                if rgba:
                    a = vals[3] * 255 // ((1 << depth) - 1) if len(vals) > 3 else 255
                    rgb = (vals[0], vals[1], vals[2], a)
            if rgba and ctype in (0, 3):
                rgb = rgb + (255,) if len(rgb) == 3 else rgb
            pixels.append(rgb)
    return width, height, pixels


def write_png(path, width, height, pixels):
    """Escribe un PNG RGBA (filtro 0) desde una lista plana de tuplas RGB/RGBA."""
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            c = pixels[y * width + x]
            if len(c) == 3:
                raw.extend((c[0], c[1], c[2], 255))
            else:
                raw.extend(c[:4])

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data +
                struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF))

    out = b'\x89PNG\r\n\x1a\n'
    out += chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
    out += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    out += chunk(b'IEND', b'')
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'wb') as fh:
        fh.write(out)


# ------------------------------------------------------------ color quantization

def median_cut(pixels, count):
    """Paleta por corte mediano sobre una muestra; devuelve <=count colores."""
    sample_step = max(1, len(pixels) // 60000)
    points = [pixels[i] for i in range(0, len(pixels), sample_step)]
    boxes = [points]
    while len(boxes) < count:
        # Elige la caja con mayor rango cromático (ponderado por población).
        best_i, best_score, best_axis = -1, -1, 0
        for i, box in enumerate(boxes):
            if len(box) < 2:
                continue
            axes = [max(p[ax] for p in box) - min(p[ax] for p in box) for ax in range(3)]
            axis = max(range(3), key=lambda ax: axes[ax])
            score = axes[axis] * math.sqrt(len(box))
            if score > best_score:
                best_i, best_score, best_axis = i, score, axis
        if best_i < 0:
            break
        box = boxes.pop(best_i)
        box.sort(key=lambda p: p[best_axis])
        mid = len(box) // 2
        boxes.append(box[:mid])
        boxes.append(box[mid:])
    palette = []
    for box in boxes:
        if not box:
            continue
        n = len(box)
        palette.append(tuple(sum(p[c] for p in box) // n for c in range(3)))
    return palette[:count]


def build_palette(frames, dither=False):
    unique = set()
    for _, _, pixels in frames:
        unique.update(pixels)
    if len(unique) <= 256:
        return sorted(unique), {}
    palette = median_cut([p for frame in frames for p in frame[2]], 256)
    cache = {}
    return palette, cache


def nearest_index(color, palette):
    r, g, b = color
    best_i, best_d = 0, 1 << 60
    for i, (pr, pg, pb) in enumerate(palette):
        dr, dg, db = r - pr, g - pg, b - pb
        d = dr * dr * 3 + dg * dg * 4 + db * db * 2
        if d < best_d:
            best_d, best_i = d, i
    return best_i


def quantize(frames, palette, cache, dither=False):
    result = []
    for width, height, pixels in frames:
        out = bytearray(len(pixels))
        errs = None
        if dither:
            errs = [[0.0, 0.0, 0.0] for _ in pixels]
        for i, color in enumerate(pixels):
            key = color
            idx = cache.get(key)
            if idx is None:
                idx = nearest_index(color, palette)
                cache[key] = idx
            out[i] = idx
            if dither:
                pr, pg, pb = palette[idx]
                for c, pv in enumerate((pr, pg, pb)):
                    e = (color[c] - pv) / 16.0
                    x = i % width
                    if x + 1 < width:
                        errs[i + 1][c] += e * 7 / 16
                    if i + width < len(pixels):
                        errs[i + width][c] += e * 5 / 16
                        if x > 0:
                            errs[i + width - 1][c] += e * 3 / 16
                        if x + 1 < width:
                            errs[i + width + 1][c] += e / 16
            # Con dithering, aplicar el error acumulado a la siguiente muestra.
            if dither and i + 1 < len(pixels):
                nxt = pixels[i + 1]
                pixels[i + 1] = tuple(max(0, min(255, int(nxt[c] + errs[i + 1][c]))) for c in range(3))
        result.append((width, height, bytes(out)))
    return result


# ------------------------------------------------------------------ LZW / GIF

class BitWriter:
    def __init__(self):
        self.data = bytearray()
        self.cur = 0
        self.bits = 0

    def write(self, code, size):
        self.cur |= code << self.bits
        self.bits += size
        while self.bits >= 8:
            self.data.append(self.cur & 0xFF)
            self.cur >>= 8
            self.bits -= 8

    def flush(self):
        if self.bits:
            self.data.append(self.cur & 0xFF)
            self.cur = 0
            self.bits = 0
        return bytes(self.data)


def lzw_encode(indices, min_code_size):
    clear = 1 << min_code_size
    end = clear + 1
    code_size = min_code_size + 1
    table = {(i,): i for i in range(clear)}
    next_code = end + 1
    bits = BitWriter()
    bits.write(clear, code_size)
    prefix = None
    for value in indices:
        k = int(value)
        if prefix is None:
            prefix = (k,)
            continue
        combined = prefix + (k,)
        found = table.get(combined)
        if found is not None:
            prefix = combined
            continue
        bits.write(table[prefix], code_size)
        table[combined] = next_code
        next_code += 1
        if next_code > (1 << code_size) and code_size < 12:
            code_size += 1
        if next_code > 4095:
            bits.write(clear, code_size)
            table = {(i,): i for i in range(clear)}
            code_size = min_code_size + 1
            next_code = end + 1
        prefix = (k,)
    if prefix is not None:
        bits.write(table[prefix], code_size)
    bits.write(end, code_size)
    return bits.flush()


def _sub_blocks(data):
    out = bytearray()
    for i in range(0, len(data), 255):
        chunk = data[i:i + 255]
        out.append(len(chunk))
        out.extend(chunk)
    out.append(0)
    return bytes(out)


def write_gif(path, frames, palette, delay=12, loop=0, dispose=1):
    width = max(f[0] for f in frames)
    height = max(f[1] for f in frames)
    n_colors = len(palette)
    table_size = 1
    while table_size < n_colors:
        table_size <<= 1
    if table_size < 2:
        table_size = 2
    min_code_size = max(2, table_size.bit_length() - 1)
    out = bytearray()
    out += b'GIF89a'
    size_bits = table_size.bit_length() - 1
    out += struct.pack('<HHBBB', width, height,
                       0x80 | ((size_bits - 1) << 4) | (size_bits - 1), 0, 0)
    for i in range(table_size):
        rgb = palette[i] if i < n_colors else (0, 0, 0)
        out += bytes(rgb)
    # Extensión de aplicación NETSCAPE: bucle infinito / N repeticiones.
    out += b'\x21\xff\x0bNETSCAPE2.0\x03\x01' + struct.pack('<H', loop) + b'\x00'
    for w, h, indices in frames:
        out += b'\x21\xf9\x04' + bytes([(dispose & 7) << 2, delay & 0xFF, delay >> 8, 0]) + b'\x00'
        out += b'\x2c' + struct.pack('<HHHHB', 0, 0, w, h, 0)
        out += bytes([min_code_size]) + _sub_blocks(lzw_encode(indices, min_code_size))
    out += b'\x3b'
    with open(path, 'wb') as fh:
        fh.write(out)
    return len(out)


# --------------------------------------------------------------------- CLI

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('frames', nargs='+', help='PNG de entrada (en orden)')
    ap.add_argument('--out', required=True, help='GIF de salida')
    ap.add_argument('--fps', type=float, help='cadencia; delay = round(100/fps)')
    ap.add_argument('--delay', type=int, default=12, help='centésimas por frame (defecto 12)')
    ap.add_argument('--loop', type=int, default=0, help='repeticiones, 0=infinito (defecto 0)')
    ap.add_argument('--dispose', type=int, default=1, help='disposición GIF 0/1/2 (defecto 1)')
    ap.add_argument('--dither', action='store_true', help='dithering si hay >256 colores')
    ap.add_argument('--resize', type=int, default=1,
                    help='reducir cada frame por factor entero (vecino más cercano)')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args(argv)

    paths = []
    for pattern in args.frames:
        hit = sorted(glob.glob(pattern))
        paths.extend(hit if hit else [pattern])
    if not paths:
        ap.error('sin frames de entrada')

    delay = args.delay
    if args.fps:
        if args.fps <= 0:
            ap.error('--fps debe ser > 0')
        delay = max(2, min(65535, round(100 / args.fps)))
    delay = max(2, min(65535, delay))

    frames = []
    sizes = set()
    factor = max(1, int(args.resize))
    for p in paths:
        w, h, px = _read_png(p)
        if factor > 1:
            nw, nh = max(1, w // factor), max(1, h // factor)
            px = [px[(y * factor) * w + (x * factor)]
                  for y in range(nh) for x in range(nw)]
            w, h = nw, nh
        sizes.add((w, h))
        frames.append((w, h, px))
    if len(sizes) > 1:
        ap.error(f'los frames tienen tamaños distintos: {sorted(sizes)}')

    palette, cache = build_palette(frames, args.dither)
    quantized = quantize(frames, palette, cache, args.dither)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    size = write_gif(args.out, quantized, palette, delay, args.loop, args.dispose)
    if not args.quiet:
        print(f'GIF {args.out}: {len(frames)} frames {frames[0][0]}x{frames[0][1]}, '
              f'{len(palette)} colores, delay={delay}/100s, loop={args.loop}, {size} bytes')
    return 0


if __name__ == '__main__':
    sys.exit(main())
