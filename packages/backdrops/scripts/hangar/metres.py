"""Plain shapes given in metres, +z up, the front to -y; `m` makes them the tools' own units."""
from mathutils import Vector as V

from tools import UNIT, lathe, loft, tube

K = 1 / UNIT
UP = V((0, 0, 1))
X = V((1, 0, 0))


def m(x, y, z):
    return V((x, y, z)) * K


def block(part, x0, x1, y0, y1, z0, z1, mat="hull", bevel=0.8, bolts=0.0):
    loft(part, [[m(x, y, z) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))] for z in (z0, z1)], mat, bevel=bevel, bolts=bolts)


def sheet(part, outline, x0, x1, mat="hull", bevel=0.8, bolts=0.0):
    """An outline of (y, z) drawn out from x0 to x1."""
    loft(part, [[m(x, y, z) for y, z in outline] for x in (x0, x1)], mat, bevel=bevel, bolts=bolts)


def front(part, outline, y0, y1, mat="hull", bevel=0.8, bolts=0.0):
    """An outline of (x, z) drawn out from y0 to y1."""
    loft(part, [[m(x, y, z) for x, z in outline] for y in (y0, y1)], mat, bevel=bevel, bolts=bolts)


def pipe(part, points, r, mat="steel", seg=8):
    tube(part, [m(*p) for p in points], r * K, mat, seg)


def turned(part, at, axis, rows, mat="dark", seg=16, mats=None):
    lathe(part, m(*at), V(axis), [(r * K, h * K) for r, h in rows], mat, seg, mats=mats)


def eight(w, z0, z1, c, x=0.0):
    """A rectangle with its corners cut."""
    return [(x - w, z0 + c), (x - w + c, z0), (x + w - c, z0), (x + w, z0 + c), (x + w, z1 - c), (x + w - c, z1), (x - w + c, z1), (x - w, z1 - c)]
