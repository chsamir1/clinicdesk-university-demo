"""Build the body font: Atkinson Hyperlegible Next (SIL OFL 1.1) with an open zero.

The stock zero carries a slash, which makes dates, times and fees read like code
('2026', '10:00'). This script removes the slash: the two counters that the slash
splits are joined back into one oval counter. Nothing else changes. The modified
font is renamed 'Atkinson Hyperlegible CD' as the OFL asks for modified versions.

Run: python3 scripts/build-figures-font.py  (needs fonttools and brotli)
"""
import math
import sys
from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'node_modules/@fontsource/atkinson-hyperlegible-next/files'
OUT = ROOT / 'src/styles/fonts'


def contours(g):
    out, s = [], 0
    for e in g.endPtsOfContours:
        out.append([(tuple(g.coordinates[i]), g.flags[i] & 1) for i in range(s, e + 1)])
        s = e + 1
    return out


def slash_edge(c):
    """Index i where c[i] -> c[i+1] is the long straight on-curve edge (the slash side)."""
    best, idx = 0, None
    n = len(c)
    for i in range(n):
        (a, ona), (b, onb) = c[i], c[(i + 1) % n]
        if ona and onb:
            d = math.dist(a, b)
            if d > best:
                best, idx = d, i
    return idx


def arc(c):
    """The counter's points without its slash edge, starting after the edge."""
    i = slash_edge(c)
    n = len(c)
    return [c[(i + 1 + k) % n] for k in range(n)]


def cross_ctrl(p_end, p_prev, q_start, q_next):
    """Quadratic control point where the end tangent of one arc meets the start tangent of the next."""
    d1 = (p_end[0] - p_prev[0], p_end[1] - p_prev[1])
    d2 = (q_next[0] - q_start[0], q_next[1] - q_start[1])
    # p_end + a*d1 = q_start - b*d2
    det = d1[0] * (-d2[1]) - (-d2[0]) * d1[1]
    det = -(d1[0] * d2[1] - d1[1] * d2[0])
    rx, ry = q_start[0] - p_end[0], q_start[1] - p_end[1]
    if abs(det) < 1e-9:
        return None
    a = (rx * (-d2[1]) - (-d2[0]) * ry) / det
    return (round(p_end[0] + a * d1[0]), round(p_end[1] + a * d1[1]))


def open_zero(font):
    glyf = font['glyf']
    g = glyf['zero']
    cs = contours(g)
    if len(cs) != 3:
        sys.exit(f'unexpected zero with {len(cs)} contours')
    outer, c1, c2 = cs
    a1, a2 = arc(c1), arc(c2)
    # Drop the first point of each arc: it is the slash end where the arc begins.
    pts = []
    for cur, nxt in ((a1, a2), (a2, a1)):
        pts.extend(cur)
        # cur ends at a slash end; nxt starts at the other slash end across the gap.
        p_end, p_prev = cur[-1][0], cur[-2][0]
        q_start, q_next = nxt[0][0], nxt[1][0]
        ctrl = cross_ctrl(p_end, p_prev, q_start, q_next)
        if ctrl:
            pts.append((ctrl, 0))
    coords = [p for c in (outer,) for p, _ in c] + [p for p, _ in pts]
    flags = [f for c in (outer,) for _, f in c] + [f for _, f in pts]
    g.coordinates = type(g.coordinates)(coords)
    g.flags = bytearray(flags)
    g.endPtsOfContours = [len(outer) - 1, len(coords) - 1]
    g.numberOfContours = 2
    g.program.fromBytecode(b'')
    g.recalcBounds(glyf)


def rename(font, family):
    for rec in font['name'].names:
        if rec.nameID in (1, 16):
            rec.string = family
        elif rec.nameID in (4,):
            rec.string = f'{family} {font["OS/2"].usWeightClass}'
        elif rec.nameID in (6,):
            rec.string = f'{family.replace(" ", "")}-{font["OS/2"].usWeightClass}'
        elif rec.nameID == 5:
            rec.string = str(rec.toUnicode()) + '; open zero for ClinicDesk'


OUT.mkdir(parents=True, exist_ok=True)
for w in (400, 700):
    f = TTFont(SRC / f'atkinson-hyperlegible-next-latin-{w}-normal.woff2')
    open_zero(f)
    rename(f, 'Atkinson Hyperlegible CD')
    f.flavor = 'woff2'
    dest = OUT / f'atkinson-hyperlegible-cd-latin-{w}.woff2'
    f.save(dest)
    print('wrote', dest.relative_to(ROOT), dest.stat().st_size, 'bytes')
