"""What hangs on the walls: coolers, rooms built out, pipes, cables, doors and lamps.

Their backs are at z = 0 and their lowest points at y = 0. Each maker answers the shape and what
build.py's `finished` is to be told; `far` asks for the plain one.
"""
import math

import art
from kit import (TAU, Matrix, Mesh, Paint, Stuff, V, bent, black, chrome, chrome_dark, copper, graphite, grey, ink,
                 lamp_light, line_cool, line_warm, painted, rubber, shade, shell, steel, steel_dark, steel_light)
from kerb import GREEN, leaf
from market import quad_x, quad_y, quad_z

WALL = ("wall",)


# ---- the outdoor unit of a cooler ----------------------------------------------------------------------
def fan(radius):
    """Five bent blades on a boss, facing the front, about its middle."""
    p = Mesh()
    blade = ink(70, 70, 78, stuff=Stuff.PLASTIC)
    for k in range(5):
        turn = TAU * k / 5

        def at(u, v):
            r = radius * (0.2 + 0.78 * u)
            t = turn + (v - 0.35) * (1.05 - 0.25 * u) + 0.35 * u
            return (math.cos(t) * r, math.sin(t) * r, 0.03 * (1 - 2 * v) * (1 - 0.35 * u))

        p.sheet(at, 4, 3, blade, out=(0, 0, 1))
    p.turned((0, 0, -0.03), [(radius * 0.24, 0.0), (radius * 0.24, 0.05), (radius * 0.2, 0.068), (0.0, 0.074)], 18,
             shade(blade, 1.2), axis=(0, 0, 1), smooth=50)
    return p


def guard(m, x, y, z, radius, rings, spokes, wire=0.0034):
    """A round wire guard: hoops and spokes, bulging a little."""
    paint = ink(126, 124, 128, stuff=Stuff.PLASTIC)
    for i in range(rings):
        t = (i + 1) / rings
        m.torus((x, y, z + 0.018 * (1 - t * t)), radius * t, wire * (1.7 if i == rings - 1 else 1.0),
                max(12, round(34 * t)), 3 if i < rings - 1 else 6, paint)
    for k in range(spokes):
        t = TAU * k / spokes + 0.2
        start = len(m.p)
        m.tube([(radius * 0.16, 0, 0.0185), (radius * 0.6, 0, 0.0135), (radius, 0, 0.001)], wire * 1.1, 3, paint)
        m.placed(start, Matrix.Translation((x, y, z)) @ Matrix.Rotation(t, 4, "Z"))
    m.turned((x, y, z + 0.014), [(radius * 0.17, 0.0), (radius * 0.17, 0.006), (0.0, 0.01)], 16, paint, axis=(0, 0, 1))


def cooler(far):
    """1.1 x 0.95 x 0.55 m with its brackets and pipes."""
    m = Mesh()
    case = painted(1.0, stuff=Stuff.PLASTIC)._replace(rgb=(0.84, 0.92, 1.0))
    x0, x1, y0, y1, z0, z1 = -0.55, 0.48, 0.23, 0.95, 0.07, 0.5
    cx, cy, r = -0.16, (y0 + y1) / 2, 0.29
    dark = ink(26, 25, 30, stuff=Stuff.PLASTIC)
    if far:
        m.box((x0, y0, z0), (x1, y1, z1), case, skip="-z")
        m.disc((cx, cy, z1 + 0.008), r, 10, dark)
        m.disc((cx, cy, z1 + 0.018), r + 0.01, 10, grey, inner=r - 0.025)
        m.disc((cx, cy, z1 + 0.024), 0.08, 5, grey)
        for x in (-0.4, 0.34):
            for s in (-1, 1):
                m.face([(x + s * 0.02, 0.0, 0.01), (x + s * 0.02, y0, 0.01), (x + s * 0.02, y0, 0.5)], steel_dark,
                       (s, 0, 0))
        m.tube([(x1, 0.44, 0.24), (0.525, 0.34, 0.2), (0.525, 0.0, 0.07)], 0.028, 3, rubber, cap0=True)
        return m, dict(planes=WALL, reach=0.5)
    # The case, its front a plate with a round mouth, a lid over it.
    m.slab((x0, y0, z0), (x1, y1 - 0.02, z1 - 0.012), case, 0.03, steps=4, edge=0.008, skip="front hi", rows=(0.5,))
    sides = 32
    corners = ((x1 - 0.012, y1 - 0.03), (x0 + 0.012, y1 - 0.03), (x0 + 0.012, y0 + 0.012), (x1 - 0.012, y0 + 0.012))
    ids = [m.vert((x, y, z1), (0, 0, 1), case) for x, y in corners]
    edge = [m.vert((x + (0.012 if x > 0 else -0.012), y + (0.012 if y > cy else -0.012), z1 - 0.012),
                   (1 if x > 0 else -1, 1 if y > cy else -1, 0.4), case) for x, y in corners]
    for k in range(4):
        m.quad_i(ids[k], ids[(k + 1) % 4], edge[(k + 1) % 4], edge[k], (0, 0, 1))
    rim = [m.vert((cx + math.cos(TAU * (k + 0.5) / sides) * r, cy + math.sin(TAU * (k + 0.5) / sides) * r, z1), (0, 0, 1),
                  case) for k in range(sides)]

    def quarter(k):
        a = TAU * ((k % sides) + 0.5) / sides
        x, y = math.cos(a), math.sin(a)
        return 0 if x > 0 and y > 0 else 1 if y > 0 else 2 if x < 0 else 3

    for k in range(sides):
        a, b = quarter(k), quarter(k + 1)
        m.tri(ids[a], rim[k], rim[(k + 1) % sides] if a == b else ids[b], (0, 0, 1))
        if a != b:
            m.tri(rim[k], rim[(k + 1) % sides], ids[b], (0, 0, 1))
    # The mouth's lip curls in; behind it the well, the fan, and the guard before them.
    m.turned((cx, cy, 0), [(r, z1), (r - 0.012, z1 - 0.01), (r - 0.014, z1 - 0.05), (r - 0.014, 0.33)], sides, dark,
             axis=(0, 0, 1), inward=True, smooth=60, turn=0.5)
    m.disc((cx, cy, 0.33), r, 20, shade(dark, 0.7))
    m.torus((cx, cy, z1 - 0.03), r - 0.016, 0.004, 32, 4, line_cool)
    blades = fan(r * 0.93)
    m.repeat(blades, [(cx, cy, 0.415, 0, 0, 1, 0.55)])
    guard(m, cx, cy, z1 + 0.004, r + 0.008, 7, 12)
    m.slab((x0 - 0.012, y1 - 0.03, z0 - 0.01), (x1 + 0.012, y1, z1 + 0.014), shade(case, 0.95), 0.036, steps=4, edge=0.01,
           rings=2)
    # The right part: a seam, louvres, a cover with a plate on it, a small lamp.
    m.box((0.172, y0 + 0.03, z1 - 0.004), (0.176, y1 - 0.05, z1 + 0.001), black, skip="-z")
    slot = Mesh()
    slot.face([(-0.115, 0.024, 0.0), (0.115, 0.024, 0.0), (0.115, 0.006, 0.012), (-0.115, 0.006, 0.012)], case, (0, 1, 1))
    slot.face([(-0.115, 0.0, 0.0005), (0.115, 0.0, 0.0005), (0.115, 0.006, 0.012), (-0.115, 0.006, 0.012)], black, (0, -1, 0))
    m.repeat(slot, [(0.325, 0.29 + i * 0.034, z1, 0, 0, 1, 0.8) for i in range(9)])
    m.slab((0.205, 0.64, z1 - 0.002), (0.445, 0.87, z1 + 0.016), case, 0.016, axis="z", steps=3, edge=0.005, skip="lo")
    m.picture_z(0.225, 0.375, 0.73, 0.83, z1 + 0.0172, art.plate)
    m.picture_z(0.385, 0.435, 0.66, 0.71, z1 + 0.0172, art.warning)
    m.slab((0.225, 0.675, z1 + 0.014), (0.245, 0.687, z1 + 0.02), ink(140, 214, 170, glow=0.9), 0.004, axis="z", steps=2,
           skip="lo")
    # Fins of the exchanger at the left, in a frame.
    quad_x(m, x0 - 0.0012, 0.3, 0.87, 0.12, 0.45, dark, -1)
    fin = Mesh()
    fin.box((-0.008, 0.0, -0.0022), (0.0, 0.57, 0.0022), steel_light, skip="+x -y +y")
    m.repeat(fin, [(x0 - 0.001, 0.3, 0.135 + i * 0.0205, 0, 0, 1, 0.8) for i in range(15)])
    # Brackets with their braces, rubber feet.
    arm = Mesh()
    arm.box((-0.022, 0.19, 0.0), (0.022, 0.205, 0.5), steel_dark, chamfer=0.003, skip="-z")
    arm.box((-0.022, 0.02, 0.0), (0.022, 0.205, 0.008), steel_dark, chamfer=0.003, skip="-z")
    arm.beam((0, 0.045, 0.012), (0, 0.19, 0.4), 0.024, 0.01, steel, caps=True)
    for y in (0.05, 0.16):
        arm.bolt((0, y, 0.008), 0.009)
    for z in (0.12, 0.44):
        arm.turned((0, 0.205, z), [(0.02, 0.0), (0.017, 0.028)], 10, rubber)
    m.repeat(arm, [(-0.4, 0, 0, 0, 0, 1, 0.8), (0.33, 0, 0, 0, 0, 1, 0.8)])
    # Valves, the lagged pipe and the bare copper one, a drain.
    m.slab((x1 - 0.004, 0.3, 0.17), (x1 + 0.018, 0.52, 0.4), steel, 0.012, axis="x", steps=2, edge=0.004, skip="lo")
    for y, z, rad, paint in ((0.46, 0.24, 0.023, rubber), (0.37, 0.33, 0.0105, copper)):
        m.turned((x1 + 0.016, y, z), [(rad + 0.009, 0.0), (rad + 0.009, 0.02), (rad, 0.026)], 10, chrome_dark, axis=(1, 0, 0))
        m.tube(bent([(x1 + 0.02, y, z), (x1 + 0.055, y, z), (x1 + 0.055, y - 0.3, z - 0.08), (x1 + 0.055, y - 0.32, 0.0)],
                    0.045, 4), rad, 10 if rad > 0.02 else 8, paint)
    m.tube(bent([(-0.1, 0.235, 0.3), (-0.1, 0.18, 0.28), (-0.12, 0.09, 0.05), (-0.12, 0.0, 0.03)], 0.05, 3), 0.009, 7,
           ink(168, 164, 158, stuff=Stuff.PLASTIC))
    return m, dict(planes=WALL, reach=0.4)


# ---- a room built out of the wall ----------------------------------------------------------------------
def ribbed(m, x, side, y0, y1, z0, z1, ribs, depth, paint):
    """A ribbed sheet upright on a side wall at `x`, standing out towards `side`; its ridges are round."""
    step = (z1 - z0) / ribs
    rows = (0.0, 0.25, 1.0)
    steps = ribs * 6
    ids = []
    for t in rows:
        line = []
        for i in range(steps + 1):
            z = z0 + (z1 - z0) * i / steps
            a = (z - z0) / step * TAU
            out = depth * (0.5 - 0.5 * math.cos(a))
            slope = depth * 0.5 * math.sin(a) * TAU / step
            line.append(m.vert((x + side * out, y0 + (y1 - y0) * t, z), (side, 0, -slope), paint))
        ids.append(line)
    for low, high in zip(ids, ids[1:]):
        for i in range(steps):
            m.quad_i(low[i], low[i + 1], high[i + 1], high[i])


def pod(far):
    """2.6 x 2.5 x 1.3 m on two struts, a lit window in its front."""
    m = Mesh()
    case = painted(0.94, stuff=Stuff.PLASTIC)
    frame = graphite
    x0, x1, y0, y1, z1 = -1.18, 1.18, 0.36, 2.38, 1.14
    wx0, wx1, wy0, wy1 = -0.92, 0.5, 1.1, 1.98
    if far:
        for a, b in (((x0, y0), (x1, wy0)), ((x0, wy1), (x1, y1)), ((x0, wy0), (wx0, wy1)), ((wx1, wy0), (x1, wy1))):
            quad_z(m, a[0], b[0], a[1], b[1], z1, case)
        for side, x in ((-1, x0), (1, x1)):
            quad_x(m, x, y0, y1, 0, z1, shade(case, 0.9), side)
        quad_y(m, x0, x1, 0, z1, y0, shade(case, 0.5), up=-1)
        m.box((-1.26, y1, 0.0), (1.26, 2.5, 1.26), frame, skip="-z")
        m.picture_z(wx0, wx1, wy0, wy1, z1 + 0.01, art.room, 0.6)
        quad_z(m, wx0, wx1, wy1 + 0.08, wy1 + 0.11, z1 + 0.02, line_warm)
        quad_z(m, -0.08, -0.05, wy0, wy1, z1 + 0.03, frame)
        m.box((0.62, 0.52, z1), (1.1, 0.98, 1.3), shade(shell, 0.62), skip="-z")
        for x in (-0.9, 0.9):
            for s in (-1, 1):
                m.face([(x + s * 0.03, 0.0, 0.0), (x + s * 0.03, y0, 0.0), (x + s * 0.03, y0, 1.05)], frame, (s, 0, 0))
        quad_z(m, -0.95, 0.95, 0.3, 0.35, 1.18, lamp_light)
        for y in (1.3, 0.85):
            for side in (-1, 1):
                quad_x(m, -1.29, y, y + 0.05, 0.05, 1.2, steel, side)
        return m, dict(planes=WALL, reach=0.6)
    m.lamps += [((x, 0.2, 1.12), 0.5, 0.35) for x in (-0.6, 0.0, 0.6)]
    m.lamps += [((x, wy1 + 0.09, z1 + 0.1), 0.36, 0.2) for x in (-0.75, -0.4, 0.0, 0.35)]
    # The front in pressed panels round the window; ribbed sheets at the sides.
    for a, b, tone in (((x0, y0), (-0.36, wy0), 1.0), ((-0.36, y0), (0.46, wy0), 0.93), ((0.46, y0), (x1, wy0), 1.0),
                       ((x0, wy1), (-0.2, y1), 0.96), ((-0.2, wy1), (x1, y1), 1.0), ((x0, wy0), (wx0, wy1), 1.0),
                       ((wx1, wy0), (x1, wy1), 0.95)):
        # (Cut small enough that the shade of a corner stays in it.)
        wide, tall = b[0] - a[0], b[1] - a[1]
        m.grid((a[0] + 0.005, a[1] + 0.005, z1), (wide - 0.01, 0, 0), (0, tall - 0.01, 0), max(2, round(wide / 0.2)),
               max(2, round(tall / 0.2)), shade(case, tone), (0, 0, 1))
        quad_z(m, a[0], b[0], a[1], b[1], z1 - 0.006, black)
    for side, x in ((-1, x0), (1, x1)):
        quad_x(m, x, y0, y1, 0, z1, shade(case, 0.5), side)
        ribbed(m, x + side * 0.002, side, y0, y1, 0.02, z1 - 0.05, 10, 0.026, case)
    m.grid((x0, y0, 0), (x1 - x0, 0, 0), (0, 0, z1), 4, 2, shade(case, 0.55), (0, -1, 0))
    for x in (x0, x1):
        m.slab((x - 0.045, y0 - 0.02, z1 - 0.045), (x + 0.045, y1, z1 + 0.035), frame, 0.014, steps=2, edge=0.006, skip="hi")
    m.box((x0, y0 - 0.03, z1 - 0.02), (x1, y0 + 0.06, z1 + 0.03), frame, skip="-z -x +x", chamfer=0.007)
    # The roof: a slab with a gutter, a tank and a dish on it are left to the eye from below.
    m.box((-1.26, y1, 0.0), (1.26, 2.44, 1.24), frame, skip="-z", chamfer=0.01)
    m.box((-1.28, 2.44, 0.0), (1.28, 2.5, 1.27), shade(case, 0.7), skip="-z", chamfer=0.014)
    m.tube([(-1.29, 2.4, 1.265), (1.29, 2.4, 1.265)], 0.034, 9, steel, cap0=True, cap1=True)
    m.tube(bent([(1.24, 2.39, 1.26), (1.24, 2.26, 1.2), (1.24, 0.3, 1.2), (1.24, 0.12, 1.06)], 0.08, 4), 0.026, 9, steel)
    # The window: round at its corners in a thick frame, the lit cell behind it, a line of light over it.
    deep = z1 - 0.055
    m.picture_z(wx0, wx1, wy0, wy1, deep, art.room, 0.6)
    for a, b, out in (((wx0, wy0), (wx1, wy0), (0, 1, 0)), ((wx1, wy1), (wx0, wy1), (0, -1, 0)),
                      ((wx0, wy1), (wx0, wy0), (1, 0, 0)), ((wx1, wy0), (wx1, wy1), (-1, 0, 0))):
        m.face([(*a, z1), (*b, z1), (*b, deep), (*a, deep)], ink(150, 160, 168, glow=0.2), out)
    for sx, cx in ((-1, wx0), (1, wx1)):
        for sy, cy in ((-1, wy0), (1, wy1)):
            # What the round leaves of each corner.
            arc = [(cx - sx * 0.13 * (1 - math.sin(t)), cy - sy * 0.13 * (1 - math.cos(t)))
                   for t in (math.pi / 2 * i / 5 for i in range(6))]
            for p, q in zip(arc, arc[1:]):
                m.face([(cx, cy, z1 + 0.012), (*p, z1 + 0.012), (*q, z1 + 0.012)], graphite, (0, 0, 1))
    for a, b in (((wx0 - 0.07, wy1), (wx1 + 0.07, wy1 + 0.07)), ((wx0 - 0.07, wy0 - 0.07), (wx1 + 0.07, wy0)),
                 ((wx0 - 0.07, wy0), (wx0, wy1)), ((wx1, wy0), (wx1 + 0.07, wy1))):
        m.box((a[0], a[1], z1 - 0.01), (b[0], b[1], z1 + 0.05), graphite, skip="-z", chamfer=0.014)
    m.slab((wx0 + 0.05, wy1 + 0.085, z1), (wx1 - 0.05, wy1 + 0.105, z1 + 0.03), line_warm, 0.008, axis="x", steps=2)
    # One dark bar, and upright slats drawn half across from the right.
    middle = wx0 + (wx1 - wx0) * 0.6
    m.box((middle - 0.014, wy0, deep + 0.01), (middle + 0.014, wy1, z1 + 0.012), graphite, skip="-z -y +y", chamfer=0.005)
    slat = Mesh()
    slat.face([(-0.012, wy0, 0.0), (0.02, wy0, 0.014), (0.02, wy1, 0.014), (-0.012, wy1, 0.0)], ink(150, 150, 156, glow=0.2),
              (-0.4, 0, 1))
    m.repeat(slat, [(wx1 - 0.03 - 0.042 * i, 0, deep + 0.006, 0, 0, 1, 1) for i in range(7)])
    # A box of green along its sill.
    m.slab((wx0 - 0.02, wy0 - 0.2, z1), (wx0 + 0.62, wy0 - 0.075, z1 + 0.15), graphite, 0.02, axis="x", steps=3, edge=0.006)
    tuft = Mesh()
    for i in range(10):
        t = i * 2.4
        leaf(tuft, (0, 0, 0), (math.cos(t) * (0.07 + 0.012 * (i % 4)), 0.17 - 0.012 * i, math.sin(t) * (0.05 + 0.012 * (i % 4))),
             0.05, shade(GREEN, 0.75 + 0.1 * (i % 4)))
    m.repeat(tuft, [(wx0 + 0.05 + i * 0.088, wy0 - 0.09, z1 + 0.07 + 0.02 * (i % 2), i * 1.9, 0, 0.9 + 0.25 * (i % 3) / 2, 0.9)
                    for i in range(7)])
    # A small cooler at the lower right with a guard, its pipe going up.
    m.slab((0.62, 0.5, z1), (1.1, 0.98, 1.29), shade(shell, 0.62), 0.05, axis="z", steps=4, edge=0.014, rings=2, skip="lo")
    m.disc((0.84, 0.74, 1.2912), 0.165, 20, black)
    guard(m, 0.84, 0.74, 1.292, 0.17, 4, 8)
    m.picture_z(1.025, 1.085, 0.84, 0.88, 1.2912, art.plate)
    m.tube(bent([(1.08, 0.62, 1.22), (1.14, 0.62, 1.2), (1.14, 1.9, 1.19), (1.14, 1.96, 1.12)], 0.05, 3), 0.014, 7, rubber)
    m.slab((0.68, 1.3, z1), (0.92, 1.58, z1 + 0.08), graphite, 0.03, axis="z", steps=3, edge=0.007, skip="lo")
    m.picture_z(0.71, 0.89, 1.4, 1.53, z1 + 0.0812, art.warning)
    m.tube(bent([(0.8, 1.58, z1 + 0.03), (0.8, 2.2, z1 + 0.03), (0.72, 2.28, z1 + 0.03), (-1.1, 2.28, z1 + 0.03)], 0.06, 4), 0.013,
           7, steel)
    m.tube(bent([(0.8, 1.3, z1 + 0.03), (0.8, 1.12, z1 + 0.03), (0.8, 1.0, z1 + 0.04)], 0.03, 2), 0.013, 7, steel)
    # A hatch with its number, a vent's cowl.
    m.slab((-0.98, 0.52, z1), (-0.44, 0.92, z1 + 0.018), shade(case, 0.82), 0.03, axis="z", steps=4, edge=0.007, skip="lo")
    m.picture_z(-0.94, -0.62, 0.63, 0.81, z1 + 0.0192, art.number)
    m.turned((-0.5, 0.72, z1 + 0.018), [(0.02, 0.0), (0.018, 0.012), (0.0, 0.014)], 12, chrome, axis=(0, 0, 1))
    louvre = Mesh()
    louvre.face([(-0.16, 0.026, 0.0), (0.16, 0.026, 0.0), (0.16, 0.004, 0.016), (-0.16, 0.004, 0.016)], case, (0, 1, 1))
    louvre.face([(-0.16, 0.0, 0.0005), (0.16, 0.0, 0.0005), (0.16, 0.004, 0.016), (-0.16, 0.004, 0.016)], black, (0, -1, 0))
    m.repeat(louvre, [(0.05, 0.6 + i * 0.036, z1, 0, 0, 1, 0.8) for i in range(7)])
    # Struts under it, bolted; a lamp along its underside.
    strut = Mesh()
    strut.box((-0.04, 0.0, 0.0), (0.04, y0, 0.02), steel_dark, skip="-z +y", chamfer=0.004)
    strut.box((-0.035, y0 - 0.07, 0.0), (0.035, y0 - 0.002, 1.08), steel_dark, skip="-z +y", chamfer=0.006)
    strut.beam((0, 0.05, 0.03), (0, y0 - 0.05, 0.94), 0.05, 0.05, steel_dark)
    for y in (0.05, 0.16):
        for x in (-0.02, 0.02):
            strut.bolt((x, y, 0.02), 0.011)
    m.repeat(strut, [(-0.9, 0, 0, 0, 0, 1, 0.8), (0.9, 0, 0, 0, 0, 1, 0.8)])
    m.slab((-0.95, 0.295, 1.09), (0.95, y0 - 0.03, 1.17), steel_dark, 0.014, axis="x", steps=2)
    m.slab((-0.93, 0.278, 1.105), (0.93, 0.306, 1.16), lamp_light, 0.014, axis="x", steps=3)
    # A narrow walk along its left side.
    m.box((-1.3, y0 - 0.03, 0.03), (x0 - 0.03, y0, 1.2), steel_dark, chamfer=0.004)
    for z in (0.06, 0.62, 1.18):
        m.tube([(-1.285, y0 - 0.02, z), (-1.285, 1.36, z)], 0.013, 7, steel)
    for y in (1.36, 1.06, 0.76):
        m.tube([(-1.285, y, 0.0), (-1.285, y, 1.2)], 0.014 if y > 1.3 else 0.009, 7, steel, cap1=True)
    return m, dict(planes=WALL, reach=0.5)


# ---- a bundle of upright pipes -------------------------------------------------------------------------
PIPES_TALL = 3.4


def pipes(far):
    """1.2 x 3.4 x 0.4 m; one goes on from another above and below."""
    m = Mesh()
    h = PIPES_TALL
    lagged = ink(150, 144, 138, stuff=Stuff.CLOTH)
    runs = (
        (-0.49, 0.15, 0.09, painted(0.92), (0.75, 2.55)),
        (-0.27, 0.075, 0.03, copper, (1.35,)),
        (-0.04, 0.17, 0.078, ink(126, 70, 60), (0.4, 2.25)),
        (0.25, 0.095, 0.042, lagged, ()),
        (0.46, 0.13, 0.06, steel_light, (1.0, 2.7)),
    )
    if far:
        for x, z, r, paint, joints in runs:
            m.tube([(x, 0, z), (x, h, z)], r, 4 if r < 0.05 else 5, paint)
            if r > 0.07:
                m.turned((x, joints[0], z), [(r, -0.045), (r + 0.03, -0.045), (r + 0.03, 0.045), (r, 0.045)], 5, steel)
        m.disc((-0.04, 1.32, 0.385), 0.13, 6, ink(140, 70, 60), inner=0.08)
        for y in (0.22, 1.9):
            m.box((-0.6, y - 0.03, 0.0), (0.6, y + 0.03, 0.03), steel_dark, skip="-z")
        m.box((0.51, 1.62, 0.02), (0.6, 1.95, 0.11), painted(0.75), skip="-z")
    else:
        for x, z, r, paint, _ in runs:
            m.tube([(x, y, z) for y in (0.0, 0.3, 1.1, 1.9, 2.7, h)], r, 20 if r > 0.05 else 14, paint)
        # Flanges in pairs with bolts round them, one piece for every thickness.
        flange = Mesh()
        flange.turned((0, 0, 0), [(1.0, -0.42), (1.12, -0.4), (1.12, -0.24), (1.42, -0.24), (1.45, -0.21), (1.45, -0.03),
                                  (1.3, -0.02)], 18, steel, smooth=30)
        flange.turned((0, 0, 0), [(1.3, 0.02), (1.45, 0.03), (1.45, 0.21), (1.42, 0.24), (1.12, 0.24), (1.12, 0.4), (1.0, 0.42)],
                      18, steel, smooth=30)
        for k in range(6):
            t = TAU * k / 6 + 0.2
            c, s = math.cos(t) * 1.28, math.sin(t) * 1.28
            flange.turned((c, 0, s), [(0.0, -0.36), (0.09, -0.36), (0.09, 0.36), (0.0, 0.36)], 6, steel_light, smooth=20)
        m.repeat(flange, [(x, y, z, x, 0, r, 0.85) for x, z, r, _, joints in runs if r > 0.05 for y in joints])
        nut = Mesh()
        nut.turned((0, 0, 0), [(0.03, -0.03), (0.044, -0.026), (0.044, 0.026), (0.03, 0.03)], 6, chrome_dark, smooth=25)
        nut.turned((0, 0, 0), [(0.036, -0.055), (0.036, 0.055)], 14, copper)
        m.repeat(nut, [(-0.27, 1.35, 0.075, 0, 0, 1, 0.85), (-0.27, 2.95, 0.075, 0, 0, 1, 0.85)])
        # Bands round the lagging.
        band = Mesh()
        band.turned((0, 0, 0), [(0.0435, -0.012), (0.0435, 0.012)], 14, chrome)
        m.repeat(band, [(0.25, y, 0.095, 0, 0, 1, 0.9) for y in (0.45, 0.95, 1.45, 2.05, 2.55, 3.05)])
        # A valve on the thick pipe: a body, a stem, a wheel with spokes. A gauge beside it.
        vx, vy, vz = -0.04, 1.32, 0.17
        wheel = ink(150, 72, 60)
        m.turned((vx, vy, vz), [(0.08, -0.16), (0.118, -0.155), (0.118, -0.125), (0.09, -0.12), (0.104, -0.05), (0.104, 0.05),
                                (0.09, 0.12), (0.118, 0.125), (0.118, 0.155), (0.08, 0.16)], 20, steel, smooth=35)
        m.turned((vx, vy, vz + 0.07), [(0.052, 0.0), (0.052, 0.045), (0.036, 0.055), (0.03, 0.09), (0.014, 0.095), (0.014, 0.142),
                                       (0.0, 0.145)], 14, steel_light, axis=(0, 0, 1), smooth=30)
        m.torus((vx, vy, 0.372), 0.118, 0.0125, 26, 8, wheel)
        for k in range(5):
            t = TAU * k / 5 + 0.3
            m.tube([(vx, vy, 0.378), (vx + math.cos(t) * 0.116, vy + math.sin(t) * 0.116, 0.372)], 0.0075, 6, wheel)
        m.turned((vx, vy, 0.366), [(0.028, 0.0), (0.028, 0.018), (0.0, 0.022)], 12, wheel, axis=(0, 0, 1))
        m.tube([(0.46, 1.62, 0.18), (0.46, 1.62, 0.235)], 0.012, 8, chrome_dark)
        m.turned((0.46, 1.62, 0.23), [(0.05, 0.0), (0.056, 0.006), (0.056, 0.03), (0.05, 0.034), (0.047, 0.026)], 22, chrome,
                 axis=(0, 0, 1), smooth=35)
        m.disc((0.46, 1.62, 0.256), 0.048, 18, ink(206, 198, 180, glow=0.13, stuff=Stuff.GLASS))
        m.beam((0.452, 1.612, 0.259), (0.482, 1.642, 0.259), 0.005, 0.002, ink(150, 66, 56), up=(0, 0, 1))
        # Rails across the wall and a saddle over each pipe.
        for y in (0.22, 1.9):
            m.box((-0.6, y - 0.028, 0.0), (0.6, y + 0.028, 0.03), steel_dark, skip="-z", chamfer=0.005)
            for x, z, r, _, _ in runs:
                out = r + 0.004
                loop = [(x - out, y, 0.03)] + [(x - math.cos(math.pi * i / 8) * out, y, z + math.sin(math.pi * i / 8) * out)
                                               for i in range(9)] + [(x + out, y, 0.03)]
                for a, b in zip(loop, loop[1:]):
                    a, b = V(a), V(b)
                    n = V((-(b.z - a.z), 0, b.x - a.x))
                    up = V((0, 0.016, 0))
                    m.face([a - up, b - up, b + up, a + up], steel_light, n)
                for s in (-1, 1):
                    m.bolt((x + s * (out + 0.013), y, 0.03), 0.0095)
        # A box with its lead beside them, level at both ends.
        m.slab((0.515, 1.62, 0.0), (0.6, 1.95, 0.1), painted(0.8), 0.012, axis="z", steps=3, edge=0.006, skip="lo")
        m.picture_z(0.527, 0.588, 1.72, 1.765, 0.1012, art.plate)
        for a, b in ((0.0, 1.62), (1.95, h)):
            m.tube([(0.565, a, 0.035), (0.565, b, 0.035)], 0.011, 7, rubber)
    return m, dict(planes=WALL, reach=0.35, copies=((0, h, 0), (0, -h, 0)), ends=(1, h))


# ---- cables along a wall -------------------------------------------------------------------------------
CABLES_WIDE = 3.2


def cables(far):
    """3.2 x 0.9 x 0.25 m; one goes on from another at both sides."""
    m = Mesh()
    w = CABLES_WIDE
    ribbon = Stuff.RUBBER
    # height at the ends, z, radius, sag, how many times it hangs, paint
    runs = (
        (0.868, 0.06, 0.024, 0.16, 1, rubber),
        (0.72, 0.1, 0.013, 0.24, 1, ink(92, 90, 100, stuff=ribbon)),
        (0.66, 0.05, 0.02, 0.2, 2, ink(138, 110, 70, stuff=ribbon)),
        (0.54, 0.13, 0.027, 0.3, 1, ink(44, 42, 48, stuff=ribbon)),
        (0.47, 0.06, 0.012, 0.14, 2, ink(122, 70, 62, stuff=ribbon)),
        (0.36, 0.09, 0.018, 0.27, 2, rubber),
        (0.3, 0.05, 0.011, 0.285, 1, ink(74, 104, 108, stuff=ribbon)),
        (0.8, 0.14, 0.011, 0.36, 2, ink(52, 50, 56, stuff=ribbon)),
        (0.6, 0.085, 0.009, 0.22, 1, ink(150, 142, 130, stuff=ribbon)),
    )

    def height(x, y, sag, times):
        return y - sag * math.sin(math.pi * times * (x + w / 2) / w) ** 2

    ties = (-1.05, -0.1, 1.15)
    if far:
        for y, z, r, sag, times, paint in (runs[0], runs[3], runs[6], runs[2]):
            steps = 4 * times
            path = [(-w / 2 + w * i / steps, height(-w / 2 + w * i / steps, y, sag, times), z) for i in range(steps + 1)]
            for a, b in zip(path, path[1:]):
                half = max(r, 0.014) * 1.2
                m.face([(a[0], max(0.0, a[1] - half), z), (b[0], max(0.0, b[1] - half), z), (b[0], b[1] + half, z),
                        (a[0], a[1] + half, z)], paint, (0, 0, 1))
        m.box((0.3, 0.24, 0.0), (0.68, 0.64, 0.25), painted(0.85), skip="-z")
        for x in ties:
            ys = sorted(height(x, run[0], run[3], run[4]) for run in runs)
            quad_z(m, x - 0.022, x + 0.022, max(0.0, ys[0] - 0.03), ys[-1] + 0.025, 0.156, steel_dark)
    else:
        for y, z, r, sag, times, paint in runs:
            steps = 20 if times == 1 else 26
            path = [(-w / 2 + w * i / steps, height(-w / 2 + w * i / steps, y, sag, times), z) for i in range(steps + 1)]
            # (Level at both ends, so the next piece along goes on from them.)
            m.tube(path, r, 8 if r > 0.015 else 6, paint, d0=(1, 0, 0), d1=(1, 0, 0))
        # Clips on a rail where they are bunched, a saddle over every cable.
        for x in ties:
            ys = [(height(x, run[0], run[3], run[4]), run[1], run[2]) for run in runs]
            low, high = max(0.0, min(ys)[0] - 0.04), max(ys)[0] + 0.045
            m.box((x - 0.02, low, 0.0), (x + 0.02, high, 0.02), steel, skip="-z", chamfer=0.004)
            for y, z, r in ys:
                out = r + 0.003
                loop = [(y - out, 0.02)] + [(y - math.cos(math.pi * i / 6) * out, z + math.sin(math.pi * i / 6) * out)
                                            for i in range(7)] + [(y + out, 0.02)]
                for a, b in zip(loop, loop[1:]):
                    m.face([(x - 0.009, max(0.0, a[0]), a[1]), (x + 0.009, max(0.0, a[0]), a[1]),
                            (x + 0.009, max(0.0, b[0]), b[1]), (x - 0.009, max(0.0, b[0]), b[1])], steel_light,
                           (0, a[1] - b[1], b[0] - a[0]))
            m.bolt((x, high - 0.016, 0.02), 0.009)
        # A junction box with a lid, screws, lamps and glands under it.
        m.slab((0.3, 0.24, 0.0), (0.68, 0.64, 0.19), painted(0.9), 0.025, axis="z", steps=4, edge=0.004, skip="lo")
        m.slab((0.292, 0.232, 0.19), (0.688, 0.648, 0.232), painted(0.96), 0.03, axis="z", steps=4, edge=0.01, rings=2, skip="lo")
        for x in (0.32, 0.66):
            for y in (0.26, 0.62):
                m.bolt((x, y, 0.2315), 0.009, chrome)
        m.picture_z(0.35, 0.49, 0.45, 0.59, 0.2332, art.warning)
        m.picture_z(0.51, 0.65, 0.49, 0.583, 0.2332, art.plate)
        for i, tone in enumerate((ink(126, 206, 164, glow=0.87), ink(222, 164, 90, glow=0.8))):
            m.slab((0.52 + i * 0.05, 0.445, 0.23), (0.545 + i * 0.05, 0.46, 0.237), tone, 0.005, axis="z", steps=2, skip="lo")
        for i in range(4):
            m.box((0.36, 0.3 + i * 0.032, 0.229), (0.62, 0.312 + i * 0.032, 0.234), black, skip="-z")
        for i, x in enumerate((0.36, 0.45, 0.54, 0.62)):
            m.turned((x, 0.2, 0.11), [(0.018, 0.0), (0.021, 0.006), (0.021, 0.026), (0.016, 0.032), (0.016, 0.042)], 8, black,
                     smooth=30)
            m.tube(bent([(x, 0.21, 0.11), (x, 0.1, 0.11), (x - 0.06 + i * 0.02, 0.02, 0.03)], 0.07, 4), 0.011, 6, rubber)
    return m, dict(planes=WALL, reach=0.25, copies=((w, 0, 0), (-w, 0, 0)), ends=(0, w))


# ---- a door --------------------------------------------------------------------------------------------
def door(far):
    """Two leaves that slide apart in a heavy frame, 1.0 x 2.15 x 0.12 m, a light over them that tells whether
    it is shut."""
    m = Mesh()
    leaf = painted(1.0, stuff=Stuff.PLASTIC)
    if far:
        m.box((-0.5, 0.0, 0.0), (0.5, 2.15, 0.07), graphite, skip="-z -y")
        quad_z(m, -0.4, 0.4, 0.02, 1.98, 0.075, leaf)
        quad_z(m, -0.006, 0.006, 0.02, 1.98, 0.08, black)
        quad_z(m, -0.3, 0.3, 2.05, 2.08, 0.08, line_cool)
        quad_z(m, -0.3, 0.3, 1.5, 1.56, 0.08, line_warm._replace(glow=0.6))
        return m, dict(planes=("wall", "floor"), reach=0.3)
    m.lamps += [((x, 2.02, 0.16), 0.4, 0.2) for x in (-0.25, 0.0, 0.25)]
    # The frame, its inner corners cut off.
    outer = [(-0.5, 0.0), (-0.5, 2.15), (0.5, 2.15), (0.5, 0.0)]
    inner = [(-0.4, 0.0), (-0.4, 1.9), (-0.32, 1.985), (0.32, 1.985), (0.4, 1.9), (0.4, 0.0)]
    pieces = [[outer[0], inner[0], inner[1], outer[1]], [outer[1], inner[1], inner[2]], [outer[1], inner[2], inner[3], outer[2]],
              [outer[2], inner[3], inner[4]], [outer[2], inner[4], inner[5], outer[3]]]
    for piece in pieces:
        m.face([(x, y, 0.11) for x, y in piece], graphite, (0, 0, 1))
    for (xa, ya), (xb, yb) in zip(inner, inner[1:]):
        m.face([(xa, ya, 0.11), (xb, yb, 0.11), (xb, yb, 0.05), (xa, ya, 0.05)], shade(graphite, 0.7), (-(xa + xb), 1.0 - (ya + yb) / 2, 0))
    for s in (-1, 1):
        quad_x(m, s * 0.5, 0.0, 2.15, 0.0, 0.11, graphite, s)
    quad_y(m, -0.5, 0.5, 0.0, 0.11, 2.15, graphite)
    m.box((-0.4, 0.0, 0.0), (0.4, 0.018, 0.112), steel, skip="-z -y -x +x", chamfer=0.004)
    # The leaves, each with fields that stand out between sunk bands.
    z = 0.06
    quad_z(m, -0.4, 0.4, 0.0, 1.99, 0.03, black)
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.004, s * 0.4))
        m.grid((x0, 0.02, z), (x1 - x0, 0, 0), (0, 1.965, 0), 2, 9, leaf, (0, 0, 1))
        quad_x(m, s * 0.004, 0.02, 1.985, 0.03, z, shade(leaf, 0.5), -s)
        a, b = sorted((s * 0.05, s * 0.36))
        for y0, y1 in ((0.36, 0.92), (1.0, 1.4), (1.64, 1.88)):
            m.slab((a, y0, z - 0.002), (b, y1, z + 0.012), shade(leaf, 0.9), 0.03, axis="z", steps=3, edge=0.007, skip="lo")
        # A window as a slit across both.
        m.slab((a, 1.475, z - 0.001), (b, 1.565, z + 0.005), graphite, 0.02, axis="z", steps=3, edge=0.003, skip="lo")
        quad_z(m, a + 0.02, b - 0.02, 1.495, 1.545, z + 0.0056, line_warm._replace(glow=0.67))
        # Stripes low down, a sunk grip at the meeting edge.
        m.picture_z(a, b, 0.17, 0.25, z + 0.0012, art.hazard)
        g0, g1 = sorted((s * 0.018, s * 0.04))
        m.slab((g0, 1.05, z), (g1, 1.34, z + 0.0014), black, 0.009, axis="z", steps=3, skip="lo")
    m.picture_z(0.08, 0.32, 1.13, 1.26, z + 0.0132, art.number)
    m.picture_z(-0.3, -0.16, 0.74, 0.88, z + 0.0132, art.warning)
    m.picture_z(0.12, 0.3, 0.44, 0.58, z + 0.0132, art.stickers)
    # Over them the bar of light; at the right what one opens it with.
    m.slab((-0.33, 2.035, 0.108), (0.33, 2.095, 0.118), black, 0.02, axis="z", steps=4, edge=0.004, skip="lo")
    m.slab((-0.3, 2.055, 0.117), (0.3, 2.075, 0.1205), line_cool._replace(glow=1.0), 0.008, axis="z", steps=3, skip="lo")
    m.slab((0.416, 1.05, 0.108), (0.486, 1.27, 0.122), black, 0.014, axis="z", steps=4, edge=0.005, skip="lo")
    m.picture_z(0.425, 0.477, 1.175, 1.255, 0.1228, art.paying, 0.67)
    m.torus((0.451, 1.11, 0.1225), 0.018, 0.0022, 18, 4, line_cool)
    for s in (-1, 1):
        for y in (0.16, 0.8, 1.44, 2.04):
            m.bolt((s * 0.45, y, 0.11), 0.011, steel_dark)
    return m, dict(planes=("wall", "floor"), reach=0.25, cool=1.0)


# ---- a lamp on the wall --------------------------------------------------------------------------------
def sconce(far):
    """A slim bar of light, 1.1 m wide, 0.17 m high, standing 0.26 m out on two arms."""
    m = Mesh()
    bulb = Paint((1.0, 1.0, 1.0), 1.0, 1.0)
    # Seen from the side: a wedge, its edge to the street, light on its slanting underside.
    body = [(0.12, 0.09), (0.12, 0.225), (0.108, 0.25), (0.086, 0.258), (0.072, 0.25), (0.052, 0.12), (0.06, 0.092)]
    if far:
        m.drawn([(0.12, 0.05), (0.12, 0.25), (0.075, 0.26), (0.05, 0.1)], -0.55, 0.55, graphite, smooth=10)
        m.face([(-0.53, 0.046, 0.115), (0.53, 0.046, 0.115), (0.53, 0.07, 0.262), (-0.53, 0.07, 0.262)], bulb, (0, -1, 0.6))
        m.box((-0.3, 0.0, 0.0), (0.3, 0.1, 0.05), graphite, skip="-z")
        return m, dict(planes=WALL, reach=0.3)
    for x in (-0.4, -0.13, 0.13, 0.4):
        m.lamps.append(((x, 0.03, 0.2), 0.7, 0.14))
    m.drawn(body, -0.55, 0.55, graphite, smooth=50)
    m.drawn([(0.07, 0.252), (0.05, 0.12), (0.043, 0.124), (0.062, 0.256)], -0.53, 0.53, bulb, smooth=20)
    m.box((-0.53, 0.088, 0.2565), (0.53, 0.096, 0.2605), bulb, skip="-z")
    for x in (-0.18, 0.18):
        m.box((x - 0.004, 0.04, 0.115), (x + 0.004, 0.1, 0.2595), graphite)
    for s in (-1, 1):
        m.drawn([(y + (0.004 if y > 0.085 else -0.004), z + (0.004 if z > 0.17 else -0.004)) for y, z in body],
                min(s * 0.54, s * 0.553), max(s * 0.54, s * 0.553), shade(graphite, 0.7), smooth=50)
    # Two flat arms from a plate on the wall, a lead beside one.
    for x in (-0.3, 0.3):
        m.slab((x - 0.05, 0.04, 0.0), (x + 0.05, 0.16, 0.014), steel_dark, 0.014, axis="z", steps=3, edge=0.004, skip="lo")
        m.box((x - 0.018, 0.085, 0.012), (x + 0.018, 0.098, 0.12), graphite, chamfer=0.003, skip="-z")
        for y in (0.06, 0.14):
            m.bolt((x, y, 0.014), 0.009)
    m.tube(bent([(0.3, 0.05, 0.014), (0.3, 0.01, 0.04), (0.24, 0.03, 0.09), (0.22, 0.09, 0.12)], 0.03, 3), 0.005, 6, rubber)
    return m, dict(planes=WALL, reach=0.25)


# ---- a small box with a meter --------------------------------------------------------------------------
def meter(far):
    """0.26 x 0.42 x 0.16 m, its conduit going on up and down."""
    m = Mesh()
    case = painted(1.0)
    if far:
        m.box((-0.12, 0.05, 0.0), (0.12, 0.37, 0.14), case, skip="-z")
        m.picture_z(-0.07, 0.07, 0.2, 0.32, 0.143, art.display, 0.6)
        m.tube([(0, 0.0, 0.05), (0, 0.42, 0.05)], 0.016, 3, steel_dark)
        return m, dict(planes=WALL, reach=0.2)
    m.slab((-0.12, 0.05, 0.0), (0.12, 0.37, 0.115), case, 0.02, axis="z", steps=4, edge=0.004, skip="lo")
    m.slab((-0.126, 0.044, 0.112), (0.126, 0.376, 0.142), case, 0.024, axis="z", steps=4, edge=0.009, rings=2, skip="lo")
    m.slab((-0.084, 0.215, 0.14), (0.084, 0.335, 0.15), black, 0.014, axis="z", steps=3, edge=0.004, skip="lo")
    m.picture_z(-0.07, 0.07, 0.228, 0.322, 0.1508, art.display, 0.6)
    m.picture_z(-0.09, 0.0, 0.085, 0.175, 0.1432, art.warning)
    m.turned((0.06, 0.13, 0.142), [(0.026, 0.0), (0.024, 0.012), (0.0, 0.013)], 16, steel_dark, axis=(0, 0, 1))
    m.box((0.055, 0.108, 0.154), (0.065, 0.152, 0.166), steel_light, skip="-z", chamfer=0.003)
    for x in (-0.106, 0.106):
        for y in (0.064, 0.356):
            m.bolt((x, y, 0.1415), 0.0075, chrome)
    for y0, y1 in ((0.0, 0.05), (0.37, 0.42)):
        m.tube([(-0.05, y0, 0.05), (-0.05, y1, 0.05)], 0.016, 10, steel)
        m.tube([(0.05, y0, 0.05), (0.05, y1, 0.05)], 0.011, 8, rubber)
        for x, r in ((-0.05, 0.024), (0.05, 0.018)):
            at = 0.034 if y0 == 0 else 0.37
            m.turned((x, at, 0.05), [(r, 0.0), (r, 0.016)], 8, black)
    return m, dict(planes=WALL, reach=0.2)


makers = {"meter": meter, "cooler": cooler, "pod": pod, "pipes": pipes, "cables": cables, "door": door, "sconce": sconce}
