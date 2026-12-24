"""All that stands in the hangar besides the machine, each a file of its own as plain lists (make.ts packs them):
    -- <out directory> [name...]

The guns on the hull, what is built into the corridor along them, the command room's desk and chair, and what lies
about on the hall's floor. In metres, +z up, the front to -y; `m` makes them the tools' own units.
"""
import json
import math
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
for tools_ in (here.parent / "megacity", here):
    sys.path.insert(0, str(tools_))

import bpy  # noqa: E402
from mathutils import Vector as V  # noqa: E402

import tools  # noqa: E402
from cut import dump, joined, looked, openness, roofed, tree_of  # noqa: E402
from metres import K, UP, X, block, eight, front, m, pipe, sheet, turned  # noqa: E402
from tools import MATS, Part, loft, tube  # noqa: E402

began = time.time()
args = sys.argv[sys.argv.index("--") + 1:]
out = Path(args[0])
out.mkdir(parents=True, exist_ok=True)
wanted = set(args[1:])
# ---- The gun --------------------------------------------------------------------------------------------
AXLE = (0.0, -0.95, 1.95)
RAISED = math.radians(24)


def gunfoot(foot):
    turned(foot, (0, 0, 0), UP, ((2.34, 0), (2.34, 0.12), (2.05, 0.42), (1.8, 0.42), (1.72, 0.36), (0, 0.36)), "hull", 16, ["hull", "hull", "hull", "dark", "dark"])
    turned(foot, (0, 0, 0.36), UP, ((1.62, 0), (1.62, 0.07), (1.5, 0.1), (1.5, 0.2), (1.62, 0.23), (1.62, 0.32), (0, 0.34)), "steel", 28, ["steel", "steel", "dark", "steel", "steel", "dark"])
    for i in range(16):
        a = math.tau * (i + 0.5) / 16
        u, w = V((math.cos(a), math.sin(a), 0)), V((-math.sin(a), math.cos(a), 0))
        rings = [[(u * r + w * k + V((0, 0, z))) * K for r, k in ((r0, -h), (r0, h), (r1, h), (r1, -h))] for z, r0, r1, h in ((0.0, 2.2, 2.42, 0.2), (0.16, 2.1, 2.4, 0.2), (0.4, 1.95, 2.12, 0.16))]
        loft(foot, rings, "hull", bevel=1.0, bolts=0.6 if i % 2 else 0)


def gunhouse(house):
    def plan(z, w, near, back, cf, cb):
        return [m(x, y, z) for x, y in ((-w + cf, -near), (w - cf, -near), (w, -near + cf), (w, back - cb), (w - cb, back), (-w + cb, back), (-w, back - cb), (-w, -near + cf))]
    loft(house, [plan(0.7, 1.42, 1.35, 1.5, 0.5, 0.5), plan(1.28, 1.98, 1.78, 2.05, 0.62, 0.62), plan(1.45, 1.98, 1.78, 2.05, 0.62, 0.62), plan(2.36, 1.5, 0.92, 1.72, 0.42, 0.5), plan(2.44, 1.36, 0.8, 1.58, 0.4, 0.46)],
         "hull", bevel=1.6, bolts=0.5)
    # Plates laid on: the cheeks, a lid, the frame of the way in behind.
    for sx in (1, -1):
        def cheek(y0, y1, y2, y3, z0, z1, proud, mat, sx=sx):
            loft(house, [[m(sx * (1.98 - (z - 1.45) * 0.53 + by), y, z) for y, z in ((y0, z0), (y1, z0), (y2, z1), (y3, z1))] for by in (-0.3, proud)], mat, bevel=0.8, bolts=0.6)
        cheek(-0.85, 0.35, 0.35, -0.45, 1.5, 2.2, 0.05, "hull")
        cheek(0.5, 1.3, 1.3, 0.5, 1.54, 2.14, 0.035, "gray")
        for k in range(5):
            z = 1.62 + 0.105 * k
            x = 1.98 - (z - 1.45) * 0.53 + 0.05
            pipe(house, [(sx * x, 0.6, z), (sx * x, 1.2, z)], 0.02, "dark", 6)
    turned(house, (0.62, 0.62, 2.42), UP, ((0.44, 0), (0.44, 0.07), (0.36, 0.1), (0.36, 0.05), (0, 0.07)), "hull", 20, ["gray", "hull", "dark", "hull"])
    block(house, -0.95, -0.25, 0.2, 1.1, 2.4, 2.52, "gray", 1.2, 0.6)

    def rear(x, z, o):
        """On the slope behind."""
        return m(x, 2.05 - (z - 1.45) * 0.363 + o, z)
    for w, z0, z1, near, far, mat in ((0.82, 1.5, 2.26, -0.1, 0.05, "gray"), (0.6, 1.58, 2.18, 0.0, 0.07, "dark")):
        loft(house, [[rear(x, z, o) for x, z in ((-w, z0), (w, z0), (w, z1), (-w, z1))] for o in (near, far)], mat, bevel=0.8)
    for sx in (-0.7, 0.7):
        for k in range(6):
            loft(house, [[rear(sx + a * 0.05, 1.58 + 0.11 * k + b * 0.03, o) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for o in (0.04, 0.09)], "steel", bevel=0)
    # The mouths the barrels move in.
    for sx in (1, -1):
        loft(house, [[m(sx * 0.62 + a * 0.4, y - o, z + o) for a, y, z in ((-1, -1.74, 1.5), (1, -1.74, 1.5), (1, -0.98, 2.3), (-1, -0.98, 2.3))] for o in (0, 0.04)], "black", bevel=0)


def gunbarrels(barrels):
    way = V((0, -math.cos(RAISED), math.sin(RAISED)))
    turned(barrels, (-1.1, AXLE[1], AXLE[2]), X, ((0, 0), (0.3, 0), (0.3, 2.2), (0, 2.2)), "dark", 16)
    rows = ((0.0, -0.1), (0.33, -0.1), (0.36, 0.0), (0.36, 0.95), (0.33, 1.0), (0.33, 1.12), (0.37, 1.14), (0.37, 1.34), (0.3, 1.38), (0.27, 1.95), (0.3, 1.97), (0.3, 2.1), (0.235, 2.14),
            (0.19, 4.3), (0.225, 4.33), (0.225, 4.44), (0.195, 4.46), (0.195, 4.72), (0.225, 4.75), (0.225, 5.05), (0.215, 5.07), (0.145, 5.07), (0.14, 4.4), (0, 4.4))
    for sx in (1, -1):
        at = V((sx * 0.62, AXLE[1], AXLE[2]))
        turned(barrels, at, way, rows, "gray", 16,
               ["dark", "gray", "gray", "steel", "dark", "steel", "steel", "steel", "gray", "steel", "steel", "steel", "gray", "steel", "steel", "steel", "gray", "steel", "steel", "steel", "steel", "black", "black"])
        side = way.cross(X)
        pipe(barrels, [at + way * 0.2 + side * 0.4, at + way * 1.6 + side * 0.36], 0.06, "steel", 8)


# ---- Along the guns' corridor: its back to the wall at y 0 ------------------------------------------------
def bulkhead(d):
    """A heavy door in its frame."""
    front(d, eight(1.08, 0.0, 2.98, 0.22), -0.66, 0.0, "hull", 1.4, 0.6)
    front(d, eight(0.86, 0.2, 2.74, 0.24), -0.69, -0.6, "gray", 0.8)
    front(d, eight(0.79, 0.27, 2.67, 0.22), -0.74, -0.6, "hull", 1.4, 0.6)
    front(d, eight(0.58, 0.45, 2.5, 0.16), -0.78, -0.7, "hull", 1.2, 0.5)
    for z in (0.8, 2.1):
        block(d, 0.6, 0.98, -0.8, -0.66, z - 0.1, z + 0.1, "steel", 0.8)
        pipe(d, [(0.86, -0.81, z - 0.15), (0.86, -0.81, z + 0.15)], 0.035, "steel", 8)
    block(d, -0.62, -0.44, -0.82, -0.77, 1.02, 1.62, "steel", 0.8, 0.5)
    pipe(d, [(-0.53, -0.8, 1.14), (-0.53, -0.9, 1.18), (-0.53, -0.9, 1.46), (-0.53, -0.8, 1.5)], 0.022, "steel", 6)
    for k in range(6):
        block(d, 0.16, 0.44, -0.79, -0.775, 0.6 + 0.045 * k, 0.622 + 0.045 * k, "dark", 0)
    front(d, eight(0.3, 1.86, 2.22, 0.08), -0.79, -0.77, "gray", 0.6)


def rack(d):
    """What the wall carries between two doors: cases, a desk-high cabinet that slopes, a screen's box, pipes."""
    x0 = -1.7
    for k, (u, r) in enumerate(((0.0, 0.075), (0.2, 0.05), (3.0, 0.06), (3.16, 0.045), (3.32, 0.06))):
        y = -0.44 - 0.05 * (k % 2)
        pipe(d, [(x0 + u, y, 0), (x0 + u, y, 3.9)], r, "steel", 8)
        for z in (0.7, 1.7, 2.6, 3.4):
            block(d, x0 + u - r - 0.03, x0 + u + r + 0.03, y - 0.1, -0.35, z, z + 0.07, "gray", 0)
    turned(d, (x0 + 0.45, -0.5, 2.66), X, ((0, 0), (0.17, 0), (0.17, 0.05), (0.2, 0.05), (0.2, 0.11), (0.17, 0.11), (0.17, 0.7), (0.2, 0.7), (0.2, 0.86), (0.17, 0.86), (0.17, 1.65), (0.2, 1.65), (0.2, 1.71), (0.17, 1.71), (0.17, 2.25), (0, 2.25)),
           "gray", 12, ["dark", "gray", "steel", "steel", "steel", "gray", "steel", "steel", "steel", "gray", "steel", "steel", "steel", "gray", "dark"])
    for z, r in ((3.14, 0.07), (3.36, 0.05), (0.98, 0.06), (1.14, 0.06), (1.3, 0.06)):
        pipe(d, [(x0 + 0.1, -0.36, z), (x0 + 3.2, -0.36, z)], r, "steel", 8)
    block(d, x0 + 0.3, x0 + 1.24, -0.86, -0.1, 0.09, 0.88, "hull", 1.4, 0.6)
    block(d, x0 + 0.28, x0 + 1.26, -0.88, -0.1, 0.84, 0.91, "gray", 0.8)
    block(d, x0 + 0.36, x0 + 1.18, -0.8, -0.1, 0, 0.1, "dark", 0)
    sheet(d, [(-0.1, 0.0), (-1.02, 0.0), (-1.02, 0.9), (-0.48, 1.42), (-0.1, 1.42)], x0 + 1.34, x0 + 2.42, "hull", 1.4, 0.6)
    sheet(d, [(-1.03, 0.93), (-1.05, 0.95), (-0.51, 1.47), (-0.48, 1.45)], x0 + 1.4, x0 + 2.36, "gray", 0.5)
    block(d, x0 + 1.44, x0 + 2.32, -1.04, -1.0, 0.26, 0.82, "gray", 0.8, 0.5)
    block(d, x0 + 1.5, x0 + 2.2, -1.035, -1.0, 0.08, 0.16, "light", 0)
    block(d, x0 + 1.2, x0 + 2.4, -0.74, -0.1, 1.6, 2.3, "hull", 1.4, 0.6)
    block(d, x0 + 1.24, x0 + 1.74, -0.77, -0.7, 1.66, 2.24, "gray", 0.8, 0.5)
    block(d, x0 + 1.8, x0 + 2.36, -0.76, -0.7, 1.66, 2.24, "dark", 0.8)
    for k in range(4):
        block(d, x0 + 1.86, x0 + 2.3, -0.775, -0.75, 2.1 + 0.03 * k, 2.115 + 0.03 * k, "steel", 0)
    for u in (2.55, 2.72):
        pipe(d, [(x0 + u, -0.76, 0.12), (x0 + u, -0.76, 0.78), (x0 + u, -0.4, 0.86)], 0.06, "steel", 8)
        for z in (0.2, 0.62):
            block(d, x0 + u - 0.09, x0 + u + 0.09, -0.86, -0.5, z, z + 0.05, "gray", 0)


def windowpost(d):
    """Between two of the corridor's windows, which lean out: its foot at the walk's side of the sill, y how far out."""
    def rib(a, b, wide, thick, mat, bevel=1.2, bolts=0.6, x=0.0):
        a, b = V((0, *a)), V((0, *b))
        way = (b - a).normalized()
        off = V((0, -way.z, way.y)) * thick / 2
        loft(d, [[(p + off * i + V((x + w * wide / 2, 0, 0))) * K for w, i in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p in (a, b)], mat, bevel=bevel, bolts=bolts)
    low, high = (0.0, 0.5), (0.98, 3.56)
    rib(low, high, 0.5, 0.36, "hull")
    rib((-0.17, 0.56), (0.8, 3.6), 0.26, 0.12, "gray")
    way = (V((0, *high)) - V((0, *low))).normalized()
    for w in (-1, 1):
        rib((0.1, 0.62), (1.02, 3.5), 0.1, 0.2, "steel", 0.6, 0, w * 0.3)
        # The windows' corners are cut.
        for z, rise in ((0.84, 0.42), (3.22, -0.42)):
            at = V((0, 0.12 + (z - 0.6) * 0.32, z))
            a, b = at + V((w * 0.28, 0, 0)) + way * rise, at + V((w * 0.78, 0, 0))
            along = (b - a).normalized()
            thick, wide = along.cross(way.cross(X)).normalized() * 0.07, way.cross(X) * 0.1
            loft(d, [[(p + thick * i + wide * j) * K for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p in (a, b)], "gray", bevel=0.6)


# ---- The command room ---------------------------------------------------------------------------------------
def desk(part):
    """One sits on its -y side; what it shows leans away from there. 3 m long."""
    def along(x0, x1, section, mat, **more):
        sheet(part, section, x0, x1, mat, **more)
    along(-1.42, 1.42, [(-0.28, 0), (0.62, 0), (0.62, 0.12), (-0.28, 0.12)], "gray", bevel=1.0)
    along(-1.36, 1.36, [(-0.2, 0.12), (0.56, 0.12), (0.56, 0.72), (-0.2, 0.72)], "gray", bevel=1.0, bolts=0.6)
    along(-1.4, 1.4, [(-0.6, 0.72), (0.6, 0.72), (0.6, 1.4), (0.44, 1.46), (0.36, 1.42), (-0.06, 0.96), (-0.6, 0.84)], "dark", bevel=0.6)
    for sx in (-1, 1):
        along(*sorted((sx * 1.4, sx * 1.5)), [(-0.66, 0.69), (0.64, 0.69), (0.64, 1.43), (0.46, 1.5), (0.33, 1.47), (-0.09, 1.01), (-0.66, 0.89)], "gray", bevel=1.0, bolts=0.6)
    along(-1.4, 1.4, [(-0.67, 0.7), (-0.58, 0.7), (-0.58, 0.87), (-0.67, 0.85)], "gray", bevel=0.8)
    along(-1.4, 1.4, [(0.36, 1.41), (0.62, 1.39), (0.62, 1.45), (0.46, 1.49), (0.35, 1.46)], "gray", bevel=0.8)
    for x in (-0.46, 0.46):
        along(x - 0.02, x + 0.02, [(-0.08, 0.95), (0.38, 1.44), (0.36, 1.47), (-0.1, 0.99)], "steel", bevel=0)
    for x in (-0.75, 0.2):
        along(x, x + 0.6, [(-0.22, 0.24), (-0.19, 0.24), (-0.19, 0.6), (-0.22, 0.6)], "dark", bevel=0.5)
    for k in range(5):
        along(-1.1, -0.3, [(0.555, 0.3 + 0.06 * k), (0.575, 0.3 + 0.06 * k), (0.575, 0.33 + 0.06 * k), (0.555, 0.33 + 0.06 * k)], "black", bevel=0)


def chair(part):
    """Its sitter looks along +y. 1.5 m high."""
    def slab(rings, mat="hide", **more):
        loft(part, [[m(*p) for p in r] for r in rings], mat, **more)

    def pad(w, y0, y1, z, c=0.05):
        return [(-w + c, y0, z), (w - c, y0, z), (w, y0 + c, z), (w, y1 - c, z), (w - c, y1, z), (-w + c, y1, z), (-w, y1 - c, z), (-w, y0 + c, z)]
    slab([pad(0.36, -0.36, 0.36, 0.0), pad(0.36, -0.36, 0.36, 0.05), pad(0.3, -0.3, 0.3, 0.08)], "gray", bevel=0.8, bolts=0.6)
    turned(part, (0, 0, 0.08), UP, ((0.23, 0), (0.17, 0.2), (0.17, 0.23), (0.1, 0.24), (0.1, 0.33), (0, 0.33)), "steel", 16)
    slab([pad(0.25, -0.28, 0.2, 0.38), pad(0.3, -0.33, 0.3, 0.44), pad(0.3, -0.33, 0.32, 0.53), pad(0.27, -0.3, 0.29, 0.57)], bevel=1.2)

    # Its back leans a little: rings from the seat up.
    def back(w, z, thick, c=0.06):
        y = -0.27 - 0.13 * (z - 0.5)
        return [(-w + c, y - thick, z), (w - c, y - thick, z), (w, y - thick + c, z), (w, y, z), (w - c, y + 0.03, z), (-w + c, y + 0.03, z), (-w, y, z), (-w, y - thick + c, z)]
    slab([back(0.27, 0.46, 0.13), back(0.31, 0.52, 0.16), back(0.29, 1.1, 0.15), back(0.26, 1.15, 0.12)], bevel=1.2)
    slab([back(0.2, 1.17, 0.12), back(0.235, 1.2, 0.15), back(0.225, 1.45, 0.14), back(0.18, 1.5, 0.1)], bevel=1.2)
    for sx in (-1, 1):
        slab([[(sx * x, y, z) for x, y in ((0.32, -0.22), (0.42, -0.22), (0.42, 0.26), (0.32, 0.26))] for z in (0.74, 0.79)], bevel=1.0)
        pipe(part, [(sx * 0.37, 0.18, 0.75), (sx * 0.37, 0.2, 0.5), (sx * 0.28, 0.2, 0.47)], 0.022, "steel", 6)
        pipe(part, [(sx * 0.37, -0.18, 0.75), (sx * 0.33, -0.28, 0.72)], 0.022, "steel", 6)


# ---- On the hall's floor -----------------------------------------------------------------------------------
def clamp(d):
    """Holds a foot down: its jaw looks to -y."""
    block(d, -0.46, 0.46, -0.24, 0.3, 0, 0.1, "gray", 1.0, 0.6)
    sheet(d, [(-0.12, 0.1), (0.26, 0.1), (0.2, 0.62), (-0.06, 0.62)], -0.34, 0.34, "hull", 1.4, 0.6)
    sheet(d, [(-0.34, 0.34), (-0.08, 0.3), (-0.04, 0.5), (-0.28, 0.48)], -0.26, 0.26, "steel", 1.0)
    for sx in (-1, 1):
        pipe(d, [(sx * 0.38, 0.05, 0.1), (sx * 0.38, 0.05, 0.42)], 0.05, "steel", 8)


def hoses(d):
    """From a heel at y 0 back to a socket in the floor."""
    for x, r in ((-0.24, 0.11), (0.06, 0.15), (0.34, 0.09)):
        line = tools.rounded([m(*p) for p in ((x * 0.6, 0.0, 1.0), (x * 0.8, 0.5, 0.92), (x, 1.2, 0.3), (x * 1.3, 2.0, r + 0.02), (x, 2.7, 0.3))], 4)
        tube(d, line, r * K, "black", 8)
    block(d, -0.62, 0.62, 2.55, 3.0, 0, 0.62, "gray", 1.4, 0.6)
    block(d, -0.5, 0.5, 2.6, 2.95, 0.6, 0.7, "steel", 0.8)


def trolley(d):
    """1.8 m long, with a case and coiled cable on it."""
    for z in (0.3, 0.62):
        block(d, -0.9, 0.9, -0.52, 0.52, z, z + 0.06, "gray", 0.8, 0.4)
    for x in (-0.84, 0.84):
        for y in (-0.46, 0.46):
            pipe(d, [(x, y, 0.2), (x, y, 0.94)], 0.03, "ochre", 6)
            turned(d, (x - 0.04, y, 0.12), X, ((0, 0), (0.12, 0), (0.12, 0.08), (0, 0.08)), "black", 12, ["steel", "black", "steel"])
        pipe(d, [(x, -0.46, 0.92), (x, 0.46, 0.92)], 0.03, "ochre", 6)
    pipe(d, [(-0.84, -0.46, 0.8), (0.84, -0.46, 0.8)], 0.025, "ochre", 6)
    pipe(d, [(-0.84, 0.46, 0.8), (0.84, 0.46, 0.8)], 0.025, "ochre", 6)
    front(d, eight(0.6, 0.68, 1.16, 0.14), -0.38, 0.38, "hull", 1.4, 0.6)
    block(d, -0.66, 0.66, -0.42, 0.42, 1.0, 1.06, "gray", 0.8)
    for k in range(3):
        turned(d, (0.35, 0.0, 0.4 + 0.06 * k), UP, ((0.2, 0), (0.3, 0), (0.3, 0.05), (0.2, 0.05)), "black", 12)
    block(d, -0.7, -0.1, -0.3, 0.3, 0.36, 0.56, "red", 1.0)


def toolbox(d):
    block(d, -0.44, 0.44, -0.24, 0.24, 0.03, 0.34, "red", 1.4)
    sheet(d, [(-0.24, 0.34), (0.24, 0.34), (0.16, 0.42), (-0.16, 0.42)], -0.44, 0.44, "red", 1.0)
    pipe(d, [(-0.2, 0, 0.42), (-0.2, 0, 0.5), (0.2, 0, 0.5), (0.2, 0, 0.42)], 0.014, "steel", 6)
    for x in (-0.3, 0.3):
        block(d, x - 0.04, x + 0.04, -0.26, -0.22, 0.26, 0.38, "steel", 0.4)


def workbench(d):
    block(d, -1.0, 1.0, -0.38, 0.38, 0.86, 0.94, "gray", 1.0)
    for x in (-0.92, 0.92):
        for y in (-0.32, 0.32):
            block(d, x - 0.04, x + 0.04, y - 0.04, y + 0.04, 0, 0.88, "gray", 0)
    block(d, -0.94, 0.94, -0.34, 0.34, 0.2, 0.24, "gray", 0.6)
    block(d, 0.2, 0.86, -0.36, 0.34, 0.42, 0.86, "hull", 1.0)
    for k in range(3):
        block(d, 0.24, 0.82, -0.39, -0.35, 0.46 + 0.135 * k, 0.57 + 0.135 * k, "gray", 0.6)
        block(d, 0.42, 0.64, -0.41, -0.38, 0.51 + 0.135 * k, 0.53 + 0.135 * k, "steel", 0)
    block(d, -0.96, -0.6, -0.2, 0.2, 0.94, 1.02, "steel", 0.8)
    block(d, -0.9, -0.66, -0.3, -0.12, 1.0, 1.16, "gray", 1.0)
    turned(d, (0.35, 0.1, 0.94), UP, ((0.16, 0), (0.16, 0.12), (0.06, 0.14), (0.06, 0.3), (0, 0.3)), "steel", 14)
    block(d, -0.35, 0.05, -0.12, 0.16, 0.94, 1.1, "ochre", 1.0)
    for y in (-0.22, 0.06):
        block(d, -0.8, 0.1, y, y + 0.2, 0.24, 0.42, "dark", 0.8)


def scaffold(d):
    """On wheels: steps up one end, a platform with rails 2.3 m up."""
    for x in (-1.15, 1.15):
        for y in (-0.7, 0.7):
            pipe(d, [(x, y, 0.2), (x, y, 3.2)], 0.04, "ochre", 6)
            turned(d, (x - 0.05, y, 0.14), X, ((0, 0), (0.14, 0), (0.14, 0.1), (0, 0.1)), "black", 12, ["steel", "black", "steel"])
        for z in (0.4, 1.3, 2.3, 2.75, 3.2):
            pipe(d, [(x, -0.7, z), (x, 0.7, z)], 0.03, "ochre", 6)
    for y in (-0.7, 0.7):
        for z in (0.4, 2.3, 2.75, 3.2):
            pipe(d, [(-1.15, y, z), (1.15, y, z)], 0.03, "ochre", 6)
        pipe(d, [(-1.15, y, 0.4), (1.15, y, 2.3)], 0.025, "ochre", 6)
    block(d, -1.15, 1.15, -0.7, 0.7, 2.3, 2.36, "gray", 0.6)
    for y in (-0.7, 0.7):
        block(d, -1.15, 1.15, y - 0.015, y + 0.015, 2.36, 2.5, "ochre", 0)
    for y in (-0.3, 0.3):
        pipe(d, [(1.75, y, 0.05), (1.2, y, 2.4)], 0.035, "ochre", 6)
    for k in range(8):
        z = 0.3 + 0.27 * k
        x = 1.75 - (z - 0.05) * 0.234
        block(d, x - 0.09, x + 0.09, -0.3, 0.3, z, z + 0.03, "steel", 0)


def hook(d):
    """A crane's block, chains and a spreader below it: its top at z 0, 3 m down."""
    front(d, eight(0.36, -0.9, 0.0, 0.12), -0.24, 0.24, "ochre", 1.4, 0.6)
    turned(d, (-0.26, 0, -0.45), X, ((0, 0), (0.3, 0), (0.3, 0.1), (0.22, 0.1), (0.22, 0.42), (0.3, 0.42), (0.3, 0.52), (0, 0.52)), "dark", 16)
    pipe(d, [(0, 0, -0.9), (0, 0, -1.2), (0.12, 0, -1.34), (0.16, 0, -1.5), (0.05, 0, -1.64), (-0.1, 0, -1.6), (-0.15, 0, -1.48)], 0.05, "steel", 8)
    for sx in (-1, 1):
        for k in range(9):
            t = (k + 0.5) / 9
            x, z = sx * 0.56 * t, -1.6 - 1.1 * t
            wide, thick = (0.05, 0.022) if k % 2 else (0.022, 0.05)
            block(d, x - wide, x + wide, -thick, thick, z - 0.085, z + 0.085, "steel", 0)
    block(d, -0.62, 0.62, -0.06, 0.06, -2.86, -2.7, "ochre", 1.0, 0.5)
    for sx in (-1, 1):
        pipe(d, [(sx * 0.5, 0, -2.86), (sx * 0.5, 0, -3.02)], 0.03, "steel", 6)


def trestle(d):
    """What armour that was taken off stands on: 2.4 m long."""
    for x in (-1.0, 1.0):
        for y in (-1, 1):
            sheet(d, [(y * 0.1 - 0.06, 0.62), (y * 0.1 + 0.06, 0.62), (y * 0.5 + 0.06, 0.0), (y * 0.5 - 0.06, 0.0)], x - 0.05, x + 0.05, "ochre", 0.6)
        block(d, x - 0.06, x + 0.06, -0.55, 0.55, 0.62, 0.74, "ochre", 0.8, 0.5)
        block(d, x - 0.07, x + 0.07, -0.55, 0.55, 0.74, 0.8, "black", 0.6)
    for y in (-0.34, 0.34):
        pipe(d, [(-1.0, y, 0.24), (1.0, y, 0.24)], 0.03, "ochre", 6)


#: What is made, and from where it is seen: what stands against a wall from before it, all else from all round.
WALL = (bulkhead, rack, windowpost)
MADE = (gunfoot, gunhouse, gunbarrels, *WALL, desk, chair, clamp, hoses, trolley, toolbox, workbench, scaffold, hook, trestle)
#: What is left of their triangles from afar: this share, but never fewer than so many.
FAR, LEAST = 0.05, 90

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
materials = [bpy.data.materials.new(name) for name in MATS]
parts = {make.__name__: Part(make.__name__, m(0, 0, 0)) for make in MADE}
for make in MADE:
    make(parts[make.__name__])
tools.objects(parts.values(), materials)
bpy.context.view_layer.update()
pieces = {name: [o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.split(".")[0] == name] for name in parts}
gun = ("gunfoot", "gunhouse", "gunbarrels")
for make in MADE:
    name = make.__name__
    if wanted and name not in wanted:
        continue
    there = pieces[name]
    corners = [o.matrix_world @ V(c) for o in there for c in o.bound_box]
    middle = sum(corners, V((0, 0, 0))) / len(corners)
    turns = [math.pi * k / 8 for k in range(1, 8)] if make in WALL else [math.tau * k / 12 for k in range(12)]
    rises = (-0.1, 0.25, 0.7) if make is not hook else (-0.8, -0.3, 0.1)
    eyes = [middle + V((math.cos(a) * math.cos(e), -math.sin(a) * math.cos(e), math.sin(e))) * 9 for e in rises for a in turns]
    # (The gun's house turns on its foot, and its barrels rise in it: each hides nothing of the others.)
    tree = tree_of(there)
    seen = looked(there, tree, eyes)
    dark = tree_of([o for part in gun for o in pieces[part]]) if name in gun else tree
    whole = joined(there, seen, lambda o: 1)
    share = min(1, max(FAR, LEAST / len(whole.tris)))
    shapes = [whole, joined(there, seen, lambda o: share)]
    print(f"[file] {name}: triangles {len(shapes[0].tris)}, corners {len(shapes[0].p)}, from afar {len(shapes[1].tris)}, {time.time() - began:.0f} s", flush=True)
    near, far = (dump(shape, openness(shape, dark), roofed(shape, dark)) for shape in shapes)
    (out / f"{name}.json").write_text(json.dumps({"near": near, "far": far, "pieces": []}))
