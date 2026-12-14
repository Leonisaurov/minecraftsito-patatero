#!/usr/bin/env python3
"""Subconjunto de Caskaydia.ttf sin dependencias (Python puro).

Conserva TODOS los índices de glifo (GSUB/GPOS siguen siendo válidos) y vacía
los outlines que no corresponden a ningún carácter usado en el repo (JS, HTML,
CSS, JSON, MD y los símbolos explícitos de --extra), cerrando antes el conjunto
con los componentes de los glifos compuestos. También sustituye `post` por su
forma 3.0 (sin la tabla de 65.000 nombres). cmap se restringe al conjunto usado:
un carácter fuera de él cae al font fallback del navegador, no a un glifo vacío.

Uso reproducible desde la raíz del repo:

    python3 tools/font_subset.py

Opciones: --source, --out, --scan, --extra, --chars-out.
"""
import argparse
import json
import os
import struct

TEXT_EXT = {'.js', '.mjs', '.ts', '.html', '.css', '.json', '.md', '.txt', '.yml', '.yaml'}
SKIP_DIRS = {'.git', 'node_modules', 'results', 'evidencias', 'chrome-profile'}
EXTRA = '×→◆↑·−…¿¡°–—•✓'


def u16(data, off):
    return struct.unpack_from('>H', data, off)[0]


def u32(data, off):
    return struct.unpack_from('>I', data, off)[0]


def i16(data, off):
    return struct.unpack_from('>h', data, off)[0]


def pad4(b):
    return b + b'\0' * (-len(b) % 4)


def checksum(b):
    b = pad4(b)
    return sum(struct.unpack_from('>%dI' % (len(b) // 4), b, 0)) & 0xFFFFFFFF


def collect_chars(root, extra):
    chars = set(range(0x20, 0x7F))
    for cp in extra:
        if ord(cp) >= 0x20:
            chars.add(ord(cp))
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if os.path.splitext(name)[1].lower() not in TEXT_EXT:
                continue
            try:
                with open(os.path.join(dirpath, name), 'r', encoding='utf-8') as f:
                    text = f.read()
            except (UnicodeDecodeError, OSError):
                continue
            for ch in text:
                cp = ord(ch)
                if 0x20 <= cp < 0x110000 and cp not in (0x2028, 0x2029):
                    chars.add(cp)
    return chars


def read_tables(data):
    n = u16(data, 4)
    tables = {}
    for i in range(n):
        off = 12 + 16 * i
        tag = data[off:off + 4].decode('latin1')
        start, length = u32(data, off + 8), u32(data, off + 12)
        tables[tag] = data[start:start + length]
    return tables


def parse_cmap(table):
    mapping = {}
    n = u16(table, 2)
    fmt4 = fmt12 = None
    for i in range(n):
        rec = 4 + 8 * i
        off = u32(table, rec + 4)
        fmt = u16(table, off)
        if fmt == 4 and fmt4 is None:
            fmt4 = off
        if fmt == 12 and fmt12 is None:
            fmt12 = off
    if fmt4 is not None:
        segcount = u16(table, fmt4 + 6) // 2
        ends = fmt4 + 14
        starts = ends + 2 * segcount + 2
        deltas = starts + 2 * segcount
        ranges = deltas + 2 * segcount
        for s in range(segcount):
            end, start = u16(table, ends + 2 * s), u16(table, starts + 2 * s)
            delta, ro = i16(table, deltas + 2 * s), u16(table, ranges + 2 * s)
            if end == 0xFFFF and start == 0xFFFF:
                continue
            for cp in range(start, end + 1):
                if ro == 0:
                    gid = (cp + delta) & 0xFFFF
                else:
                    pos = ranges + 2 * s + ro + 2 * (cp - start)
                    if pos + 2 > len(table):
                        continue
                    gid = u16(table, pos)
                    if gid:
                        gid = (gid + delta) & 0xFFFF
                if gid:
                    mapping[cp] = gid
    if fmt12 is not None:
        ngroups = u32(table, fmt12 + 12)
        for g in range(ngroups):
            p = fmt12 + 16 + 12 * g
            start, end, gid0 = u32(table, p), u32(table, p + 4), u32(table, p + 8)
            for cp in range(start, min(end, 0x10FFFF) + 1):
                gid = gid0 + cp - start
                if gid:
                    mapping[cp] = gid
    return mapping


def component_refs(data):
    """Índices de glyphIndex dentro de un glifo compuesto."""
    if i16(data, 0) != -1:
        return []
    refs = []
    p = 10
    while p + 4 <= len(data):
        flags = struct.unpack_from('>H', data, p)[0]
        refs.append(p + 2)
        p += 4 + (4 if flags & 0x0001 else 2)
        if flags & 0x0008:
            p += 2
        elif flags & 0x0040:
            p += 4
        elif flags & 0x0080:
            p += 8
        if not (flags & 0x0020):
            break
    return refs


def make_cmap(mapping):
    """format 4 (BMP) + format 12 (todo), con los mismos glyph id originales."""
    bmp = sorted(cp for cp in mapping if cp <= 0xFFFF and cp != 0xFFFF)
    groups = []
    for cp in bmp:
        if groups and cp == groups[-1][-1] + 1:
            groups[-1].append(cp)
        else:
            groups.append([cp])
    segments = groups + [[0xFFFF]]
    segcount = len(segments)
    exponent = segcount.bit_length() - 1
    endcodes, startcodes, deltas, rangeoffsets, glyphids = [], [], [], [], []
    for i, seg in enumerate(segments):
        endcodes.append(seg[-1])
        startcodes.append(seg[0])
        if seg[0] == 0xFFFF:
            deltas.append(1)
            rangeoffsets.append(0)
            continue
        deltas.append(0)
        rangeoffsets.append(None)
        glyphids.extend(mapping[cp] for cp in seg)
    array_base = 16 + 8 * segcount
    for i, seg in enumerate(segments):
        if seg[0] == 0xFFFF:
            continue
        used = sum(len(s) for s in segments[:i] if s[0] != 0xFFFF)
        rangeoffsets[i] = array_base + 2 * used - (16 + 6 * segcount + 2 * i)
    fmt4len = array_base + 2 * len(glyphids)
    fmt4 = struct.pack('>HHHHHHH', 4, fmt4len, 0, segcount * 2,
                       2 * (1 << exponent), exponent, 2 * segcount - 2 * (1 << exponent))
    fmt4 += b''.join(struct.pack('>H', c) for c in endcodes)
    fmt4 += struct.pack('>H', 0)
    fmt4 += b''.join(struct.pack('>H', c) for c in startcodes)
    fmt4 += b''.join(struct.pack('>h', d) for d in deltas)
    fmt4 += b''.join(struct.pack('>H', r) for r in rangeoffsets)
    fmt4 += b''.join(struct.pack('>H', g) for g in glyphids)

    allcps = sorted(mapping)
    fmt12 = struct.pack('>HHIII', 12, 0, 16 + 12 * len(allcps), 0, len(allcps))
    fmt12 += b''.join(struct.pack('>III', cp, cp, mapping[cp]) for cp in allcps)

    records = [(3, 1, fmt4), (3, 10, fmt12)]
    pos = 4 + 8 * len(records)
    offsets = []
    for _, _, body in records:
        offsets.append(pos)
        pos += len(body)
    header = struct.pack('>HH', 0, len(records))
    header += b''.join(struct.pack('>HHI', p, e, o) for (p, e, _), o in zip(records, offsets))
    return header + fmt4 + fmt12


def build(tables, chars):
    cmap = parse_cmap(tables['cmap'])
    numglyphs = u16(tables['maxp'], 4)
    head = bytearray(tables['head'])
    long_loca = i16(head, 50) == 1
    loca, glyf = tables['loca'], tables['glyf']
    def offset(i):
        return u32(loca, 4 * i) if long_loca else 2 * u16(loca, 2 * i)

    needed = {cmap[cp] for cp in chars if cp in cmap and cmap[cp] < numglyphs}
    pending = list(needed)
    closure = set(needed)
    while pending:
        gid = pending.pop()
        data = glyf[offset(gid):offset(gid + 1)]
        for ref in component_refs(data):
            comp = u16(data, ref)
            if comp < numglyphs and comp not in closure:
                closure.add(comp)
                pending.append(comp)
    closure.add(0)

    out_glyf = bytearray()
    offsets = [0]
    for gid in range(numglyphs):
        if gid in closure:
            out_glyf.extend(glyf[offset(gid):offset(gid + 1)])
        if len(out_glyf) % 2:
            out_glyf.append(0)
        offsets.append(len(out_glyf))
    out_loca = b''.join(struct.pack('>I', o) if long_loca else struct.pack('>H', o // 2)
                        for o in offsets)

    p = tables['post']
    post3 = struct.pack('>IIhhIIIII', 0x00030000, u32(p, 4), i16(p, 8), i16(p, 10),
                        u32(p, 12), 0, 0, 0, 0)
    newmap = {cp: gid for cp, gid in cmap.items() if cp in chars and gid in closure}
    out_tables = dict(tables)
    out_tables.update({'glyf': bytes(out_glyf), 'loca': out_loca,
                       'cmap': make_cmap(newmap), 'post': post3})
    out_head = bytearray(out_tables['head'])
    struct.pack_into('>I', out_head, 8, 0)
    out_tables['head'] = bytes(out_head)

    tags = sorted(out_tables)
    n = len(tags)
    exponent = n.bit_length() - 1
    search_range = 16 * (1 << exponent)
    font = bytearray(struct.pack('>IHHHH', 0x00010000, n, search_range,
                                 exponent, 16 * n - search_range))
    directory, body = [], bytearray()
    off = 12 + 16 * n
    for tag in tags:
        data = out_tables[tag]
        directory.append((tag.encode('latin1'), checksum(data), off, len(data)))
        body.extend(pad4(data))
        off += len(pad4(data))
    for entry in directory:
        font.extend(struct.pack('>4sIII', *entry))
    font.extend(body)
    total = checksum(bytes(font))
    head_off = u32(font, 12 + 16 * tags.index('head') + 8)
    struct.pack_into('>I', font, head_off + 8, (0xB1B0AFBA - total) & 0xFFFFFFFF)
    return bytes(font), len(closure), len(newmap)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ap.add_argument('--source', default=os.path.join(root, 'assets/fonts/Caskaydia.ttf'))
    ap.add_argument('--out', default=os.path.join(root, 'assets/fonts/Caskaydia-subset.ttf'))
    ap.add_argument('--scan', default=root)
    ap.add_argument('--extra', default=EXTRA)
    ap.add_argument('--chars-out', default=None)
    args = ap.parse_args()
    data = open(args.source, 'rb').read()
    if data[:4] != b'\x00\x01\x00\x00':
        raise SystemExit('fuente no TTF')
    chars = collect_chars(args.scan, args.extra)
    result, nglyphs, nmapped = build(read_tables(data), chars)
    with open(args.out, 'wb') as f:
        f.write(result)
    if args.chars_out:
        with open(args.chars_out, 'w', encoding='utf-8') as f:
            json.dump(sorted(chars), f, ensure_ascii=False)
    print('subset: %d bytes (original %d), %d outlines conservados, %d codepoints' %
          (len(result), len(data), nglyphs, nmapped))


if __name__ == '__main__':
    main()
