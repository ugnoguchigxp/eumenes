"""What the steampunk town's props share: its colours and a few shapes ../megacity/kit.py has not.
Its tools themselves are kit.py's. Run inside Blender (see make.ts).

The colours are the town's muted ones (spec/avatar-walk-steampunk-2026-12-23.md), as sRGB numbers.
"""
import math

from kit import TAU, Matrix, Mesh, Stuff, V, ink, shade

FLOOR = ("floor",)
WALL = ("floor", "wall")

WOOD = ink(60, 40, 28, stuff=Stuff.WOOD)
WOOD_UP = ink(60, 40, 28, stuff=Stuff.WOOD_UP)
BARK = ink(74, 60, 44, stuff=Stuff.WOOD_UP)
COPPER = ink(79, 52, 38, stuff=Stuff.STEEL)
BRASS = ink(112, 84, 51, stuff=Stuff.STEEL)
IRON = ink(33, 29, 26, stuff=Stuff.METAL)
IRON_WORN = ink(52, 47, 42, stuff=Stuff.METAL)
STONE = ink(102, 98, 77, stuff=Stuff.STONE)
MARBLE = ink(138, 134, 118, stuff=Stuff.STONE)
TERRACOTTA = ink(116, 80, 60, stuff=Stuff.STONE)
SOIL = ink(48, 39, 31, stuff=Stuff.STONE)
VERDIGRIS = ink(64, 88, 79)
OXBLOOD = ink(98, 56, 47)
ROPE = ink(112, 98, 72, stuff=Stuff.CLOTH)
CANE = ink(128, 106, 72, stuff=Stuff.CLOTH)
GREEN = ink(82, 100, 66, stuff=Stuff.LEAF)
OLIVE = ink(104, 108, 72, stuff=Stuff.LEAF)
ROSE = ink(148, 100, 96, stuff=Stuff.CLOTH)
LILAC = ink(118, 108, 132, stuff=Stuff.CLOTH)
OCHRE = ink(160, 130, 80, stuff=Stuff.CLOTH)
DARK = ink(18, 16, 15, stuff=Stuff.RUBBER)


def rolling(seed):
    """The same run of numbers from 0 to 1 every time."""
    state = [seed]

    def next_():
        state[0] = (state[0] * 1103515245 + 12345) % 2147483648
        return state[0] / 2147483648
    return next_


def smooth(points, steps=4):
    """A round line through every one of `points` (Catmull-Rom)."""
    pts = [V(p) for p in points]
    pts = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        a, b, c, d = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(steps):
            t = k / steps
            out.append((b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t
                        + (b * 3 - a - c * 3 + d) * t * t * t) * 0.5)
    out.append(pts[-2])
    return out


def scroll(x, y, z, radius, from_, turns, steps=20, end=0.35):
    """A curl in the plane across x, about (y, z): from `radius` it winds in to `end` of it.
    `turns` may be negative; 0 of the angle is to the front, a quarter up."""
    out = []
    for i in range(steps + 1):
        t = i / steps
        a = TAU * (from_ + turns * t)
        r = radius * (1 - (1 - end) * t)
        out.append((x, y + math.sin(a) * r, z + math.cos(a) * r))
    return out


def leaf(m, foot, tip, wide, paint):
    """A small leaf of two triangles a side, seen from both."""
    a, b = V(foot), V(tip)
    along = b - a
    side = along.cross(V((0, 1, 0)))
    if side.length < 1e-6:
        side = V((1, 0, 0))
    side = side.normalized() * wide / 2
    n = side.cross(along).normalized()
    if n.y < 0:
        n = -n
    mid = a + along * 0.55 + n * wide * 0.18
    for sign in (1, -1):
        dim = paint if sign > 0 else shade(paint, 0.75)
        ids = [m.vert(a, n * sign, shade(dim, 0.7)), m.vert(mid + side, n * sign, dim),
               m.vert(b, n * sign, shade(dim, 1.15)), m.vert(mid - side, n * sign, dim)]
        m.tri(ids[0], ids[1], ids[2], n * sign)
        m.tri(ids[0], ids[2], ids[3], n * sign)


def cluster(seed, leaves, long, wide, paint, lift=0.55):
    """A tuft of leaves about +y, to be set all over a bush."""
    p = Mesh()
    random = rolling(seed)
    for i in range(leaves):
        a = i * 2.4 + random()
        out = long * (0.55 + 0.45 * random()) if i else long * 0.15
        up = long * lift * (0.4 + random()) if i else long * 0.85
        leaf(p, (math.cos(a) * 0.006, 0.0, math.sin(a) * 0.006),
             (math.cos(a) * out, up, math.sin(a) * out), wide * (0.8 + 0.4 * random()),
             shade(paint, 0.78 + 0.45 * random()))
    return p


def shifted(m, dx=0.0, dz=0.0):
    """Moves the whole of it, with the pieces that stand in it."""
    by = V((dx, 0.0, dz))
    m.p = [p + by for p in m.p]
    m.repeats = [(piece, [(x + dx, y, z + dz, *rest) for x, y, z, *rest in places])
                 for piece, places in m.repeats]
    return m


def rivet(radius=0.008, paint=IRON_WORN):
    """A rivet's head that looks along +z."""
    p = Mesh()
    p.turned((0, 0, 0), [(radius, 0.0), (radius * 0.7, radius * 0.55), (0.0, radius * 0.7)], 6, paint,
             axis=(0, 0, 1), smooth=70)
    return p


def patch(m, centre, radius, a0, a1, y0, y1, paint, parts=5):
    """A piece of an upright cylinder's face, 0 of the angle to the front."""
    c = V(centre)
    rows = []
    for y in (y0, y1):
        row = []
        for i in range(parts + 1):
            a = a0 + (a1 - a0) * i / parts
            n = (math.sin(a), 0, math.cos(a))
            row.append(m.vert(c + V((n[0] * radius, y, n[2] * radius)), n, paint))
        rows.append(row)
    for i in range(parts):
        m.quad_i(rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i])
