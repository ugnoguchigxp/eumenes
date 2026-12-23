"""The props that hang on walls: their backs at z = 0, their lowest point at y = 0.

Each maker answers the shape and how it is to be weathered and shaded; `far` asks for the plain one.
"""
import math

from mathutils import Matrix

from kit import (Mesh, V, about, black, brick, cream, drip, ink, lamp_light, painted, rubber, rust,
                 shade, steel, steel_dark, steel_light)

TAU = math.tau


# ---- the outdoor unit of a cooler ---------------------------------------------------------------
def cooler(far):
    m = Mesh()
    case = painted(0.9)
    x0, x1, y0, y1, z0, z1 = -0.55, 0.48, 0.23, 0.95, 0.06, 0.52
    cx, cy, r = -0.17, (y0 + y1) / 2, 0.295
    dark = ink(34, 32, 38)
    if far:
        m.box((x0, y0, z0), (x1, y1, z1), case, skip="-z")
        m.disc((cx, cy, z1 + 0.012), r, 8, ink(52, 50, 56))
        m.disc((cx, cy, z1 + 0.022), r + 0.02, 8, ink(120, 116, 118), inner=r - 0.025)
        m.disc((cx, cy, z1 + 0.03), 0.09, 4, steel)
        for x in (-0.4, 0.34):
            m.face([(x - 0.025, 0.0, 0.01), (x - 0.025, y0, 0.01), (x - 0.025, y0, 0.5)], steel_dark,
                   (-1, 0, 0))
            m.face([(x + 0.025, 0.0, 0.01), (x + 0.025, y0, 0.01), (x + 0.025, y0, 0.5)], steel_dark,
                   (1, 0, 0))
            m.face([(x - 0.025, 0.0, 0.01), (x + 0.025, 0.0, 0.01), (x + 0.025, y0, 0.5),
                    (x - 0.025, y0, 0.5)], steel_dark, (0, -0.8, 1))
        m.tube([(x1, 0.44, 0.24), (0.522, 0.34, 0.2), (0.522, 0.0, 0.07)], 0.028, 3, rubber, cap0=True)
    else:
        front = m.box((x0, y0, z0), (x1, y1, z1), case, skip="-z", open_="+z", chamfer=0.014,
                      wear=painted(1.0, 0.75))["+z"]
        # The front face, a round opening left in it: a fan from each of its corners.
        rim = []
        for k in range(16):
            t = TAU * (k + 0.5) / 16
            rim.append(m.vert((cx + math.cos(t) * r, cy + math.sin(t) * r, z1), (0, 0, 1),
                              painted(0.82)))
        corner = {}
        for i in front:
            corner[int((math.atan2(m.p[i].y - cy, m.p[i].x - cx) % TAU) // (TAU / 4))] = i
        for k in range(16):
            j = (k + 1) % 16
            here, there = corner[k // 4], corner[j // 4]
            m.tri(here, rim[k], rim[j] if here == there else there, (0, 0, 1))
            if here != there:
                m.tri(rim[k], rim[j], there, (0, 0, 1))
        # The well behind the grille, the blades in it and their boss.
        deep = 0.40
        well = []
        for k in range(16):
            t = TAU * (k + 0.5) / 16
            n = (-math.cos(t), -math.sin(t), 0)
            well.append([m.vert((cx + math.cos(t) * r, cy + math.sin(t) * r, z), n, c)
                         for z, c in ((z1, steel_dark), (deep, dark))])
        for k in range(16):
            j = (k + 1) % 16
            m.quad_i(well[k][0], well[j][0], well[j][1], well[k][1])
        m.disc((cx, cy, deep), r, 16, dark, turn=0.5)
        for k in range(4):
            t = TAU * k / 4 + 0.4

            def at(radius, angle, z):
                return (cx + math.cos(angle) * radius, cy + math.sin(angle) * radius, z)

            m.face([at(0.06, t - 0.25, 0.47), at(0.255, t - 0.1, 0.475), at(0.265, t + 0.45, 0.425),
                    at(0.14, t + 0.75, 0.42), at(0.06, t + 0.5, 0.43)], steel_light, (0.1, 0.1, 1))
        start = len(m.p)
        m.lathe((0, 0, 0), [(0.07, 0.0), (0.07, 0.06), (0.04, 0.085)], 8, steel, top=steel_light)
        m.placed(start, about((0, 0, 0), "X", math.pi / 2))
        m.placed(start, Matrix.Translation((cx, cy, 0.42)))
        # The guard: two rings and six spokes.
        bar = ink(120, 116, 118)
        m.disc((cx, cy, 0.546), r + 0.022, 16, bar, inner=r - 0.004, turn=0.5)
        m.disc((cx, cy, 0.546), 0.185, 14, bar, inner=0.168)
        for k in range(6):
            t = TAU * k / 6 + 0.2
            a_ = (cx + math.cos(t) * 0.075, cy + math.sin(t) * 0.075, 0.542)
            b_ = (cx + math.cos(t) * r, cy + math.sin(t) * r, 0.536)
            d = V((-math.sin(t), math.cos(t), 0)) * 0.008
            m.face([V(a_) - d, V(b_) - d, V(b_) + d, V(a_) + d], bar, (0, 0, 1))
        # Slots of the service panel at the right, a cover plate and a lamp.
        for i in range(5):
            y = 0.34 + i * 0.055
            m.face([(0.22, y, z1 + 0.004), (0.43, y, z1 + 0.004), (0.43, y + 0.02, z1 + 0.004),
                    (0.22, y + 0.02, z1 + 0.004)], dark, (0, 0, 1))
        m.box((0.23, 0.67, z1), (0.42, 0.85, z1 + 0.02), painted(0.8, 0.6), skip="-z")
        m.face([(0.37, 0.8, z1 + 0.022), (0.4, 0.8, z1 + 0.022), (0.4, 0.82, z1 + 0.022),
                (0.37, 0.82, z1 + 0.022)], ink(110, 190, 150, glow=0.6), (0, 0, 1))
        # Fins of the heat exchanger down the left side.
        m.face([(x0 - 0.002, 0.3, 0.1), (x0 - 0.002, 0.88, 0.1), (x0 - 0.002, 0.88, 0.47),
                (x0 - 0.002, 0.3, 0.47)], dark, (-1, 0, 0))
        for i in range(8):
            z = 0.115 + i * 0.048
            m.face([(x0 - 0.018, 0.31, z), (x0 - 0.018, 0.87, z), (x0 - 0.018, 0.87, z + 0.016),
                    (x0 - 0.018, 0.31, z + 0.016)], steel_light, (-1, 0, 0))
            m.face([(x0 - 0.018, 0.31, z + 0.016), (x0 - 0.018, 0.87, z + 0.016),
                    (x0, 0.87, z + 0.016), (x0, 0.31, z + 0.016)], steel, (0, 0, 1))
        # Rust over the top.
        m.grid((x0 + 0.03, y1 + 0.002, z0 + 0.03), (x1 - x0 - 0.06, 0, 0), (0, 0, z1 - z0 - 0.06),
               5, 2,
               lambda i, j: rust if (i, j) in ((1, 0), (4, 1), (3, 2), (0, 1)) else painted(0.82),
               (0, 1, 0))
        # Two brackets under it.
        for x in (-0.4, 0.34):
            m.box((x - 0.025, y0 - 0.04, 0.0), (x + 0.025, y0, 0.5), steel_dark, skip="-z")
            m.box((x - 0.025, 0.0, 0.0), (x + 0.025, y0 - 0.04, 0.03), steel_dark, skip="-z +y")
            m.beam((x, 0.028, 0.025), (x, y0 - 0.04, 0.42), 0.032, 0.032, steel, caps=True)
        # Two pipes of different thickness, out of the side and down.
        for radius, y, z, out, paint in ((0.028, 0.45, 0.24, 0.522, rubber),
                                         (0.015, 0.36, 0.34, 0.535, ink(150, 104, 78))):
            end = 0.06 if radius > 0.02 else 0.12
            m.tube([(x1, y, z), (out - 0.02, y - 0.008, z - 0.004), (out, y - 0.06, z - 0.03),
                    (out, y - 0.16, end + 0.02), (out, 0.0, end)], radius, 6, paint, cap1=False)
        m.box((x1 - 0.002, 0.32, 0.19), (x1 + 0.025, 0.5, 0.39), steel, skip="-x")
        # Rust run down the case.
        for x, y, length, width in ((-0.49, y1 - 0.02, 0.34, 0.035), (-0.44, y1 - 0.02, 0.18, 0.02),
                                    (0.26, 0.67, 0.22, 0.03), (0.4, 0.67, 0.3, 0.04),
                                    (0.12, y1 - 0.02, 0.26, 0.025)):
            drip(m, x, y, z1, length, width, painted(0.86))
    wear = dict(blotch=0.14, top_rust=0.5,
                streaks=((-0.45, y1, z1, 0.3, 0.03, 0.7), (0.34, 0.67, z1, 0.3, 0.035, 0.8)))
    return m, wear, dict(planes=("wall",), reach=0.55)


# ---- a room built out of the wall -----------------------------------------------------------------
def corrugated(m, x, side, y_rows, z0, z1, ribs, depth, paint):
    """A ribbed sheet on a side wall at `x`, its ribs upright and standing out towards `side`."""
    step = (z1 - z0) / ribs
    profile = [(z0, 0.0)]
    for i in range(ribs):
        z = z0 + i * step
        profile += [(z + step * 0.3, 0.0), (z + step * 0.45, depth), (z + step * 0.8, depth),
                    (z + step * 0.95, 0.0)]
    profile.append((z1, 0.0))
    for (za, da), (zb, db) in zip(profile, profile[1:]):
        out = (side * (zb - za), 0, da - db)
        for (ya, fa), (yb, fb) in zip(y_rows, y_rows[1:]):
            m.face([(x + side * da, ya, za), (x + side * db, ya, zb), (x + side * db, yb, zb),
                    (x + side * da, yb, za)],
                   [shade(paint, fa), shade(paint, fa), shade(paint, fb), shade(paint, fb)], out)


def pod(far):
    m = Mesh()
    case = painted(0.88)
    trim = steel_dark
    x0, x1, y0, y1, z1 = -1.18, 1.2, 0.36, 2.4, 1.16
    wx0, wx1, wy0, wy1, wz = -0.9, 0.56, 1.12, 1.98, 1.06
    # The lit room behind the window: uneven, as if from a lamp low on one side.
    glows = [[0.55, 0.75, 0.9, 0.7, 0.45, 0.35, 0.3], [0.8, 1.0, 0.95, 0.75, 0.6, 0.4, 0.45],
             [0.5, 0.6, 0.7, 0.55, 0.35, 0.3, 0.35]]
    amber = ink(236, 182, 108)

    def room(i, j):
        return amber._replace(glow=glows[j][i], rgb=amber.rgb if i < 5 else ink(206, 168, 124).rgb)

    # The front around the window.
    for a, b in (((x0, y0), (x1, wy0)), ((x0, wy1), (x1, y1)), ((x0, wy0), (wx0, wy1)),
                 ((wx1, wy0), (x1, wy1))):
        if far:
            m.face([(a[0], a[1], z1), (b[0], a[1], z1), (b[0], b[1], z1), (a[0], b[1], z1)], case,
                   (0, 0, 1))
        else:
            rows = 2 if b[1] - a[1] < 0.8 else 3
            m.grid((a[0], a[1], z1), (b[0] - a[0], 0, 0), (0, b[1] - a[1], 0),
                   max(1, round((b[0] - a[0]) / 0.45)), rows, case, (0, 0, 1))
    if far:
        for side, x in ((-1, x0), (1, x1)):
            m.face([(x, y0, 0), (x, y0, z1), (x, y1, z1), (x, y1, 0)], shade(case, 0.9),
                   (side, 0, 0))
        m.face([(x0, y0, 0), (x1, y0, 0), (x1, y0, z1), (x0, y0, z1)], shade(case, 0.6), (0, -1, 0))
        m.box((-1.27, y1, 0.0), (1.27, 2.5, 1.26), trim, skip="-z")
        m.grid((wx0, wy0, z1 + 0.012), (wx1 - wx0, 0, 0), (0, wy1 - wy0, 0), 3, 1,
               lambda i, j: amber._replace(glow=(0.65, 0.48, 0.3)[min(i, 2)]), (0, 0, 1))
        m.face([(wx0, 1.66, z1 + 0.024), (wx1, 1.66, z1 + 0.024), (wx1, wy1, z1 + 0.024),
                (wx0, wy1, z1 + 0.024)], amber._replace(rgb=ink(150, 120, 96).rgb, glow=0.2),
               (0, 0, 1))
        m.face([(0.34, wy0, z1 + 0.018), (wx1, wy0, z1 + 0.018), (wx1, 1.66, z1 + 0.018),
                (0.34, 1.66, z1 + 0.018)], ink(142, 98, 104, glow=0.22), (0, 0, 1))
        for x in (-0.22, 0.2):
            m.box((x - 0.035, wy0, z1 + 0.02), (x + 0.035, wy1, z1 + 0.05), trim,
                  skip="-z -y +y -x +x")
        m.box((0.62, 0.5, z1), (1.14, 1.02, 1.3), steel_light, skip="-z")
        for x in (-0.9, 0.9):
            m.face([(x, 0.0, 0.0), (x, y0, 0.0), (x, y0, 1.05)], trim, (-1, 0, 0))
            m.face([(x, 0.0, 0.0), (x, y0, 0.0), (x, y0, 1.05)], trim, (1, 0, 0))
        m.face([(-0.95, 0.3, 1.18), (0.95, 0.3, 1.18), (0.95, 0.36, 1.18), (-0.95, 0.36, 1.18)],
               lamp_light, (0, 0, 1))
        for y in (1.3, 0.85):
            for side in (-1, 1):
                m.face([(-1.28, y, 0.05), (-1.28, y, 1.2), (-1.28, y + 0.06, 1.2),
                        (-1.28, y + 0.06, 0.05)], steel, (side, 0, 0))
        m.face([(-1.29, y0, 1.18), (-1.22, y0, 1.18), (-1.22, 1.37, 1.18), (-1.29, 1.37, 1.18)],
               steel, (0, 0, 1))
    else:
        for side, x in ((-1, x0), (1, x1)):
            m.face([(x, y0, 0), (x, y0, z1), (x, y1, z1), (x, y1, 0)], shade(case, 0.7),
                   (side, 0, 0))
        corrugated(m, x0 - 0.002, -1, [(y0, 0.72), (0.8, 0.95), (y1, 1.0)], 0.05, z1 - 0.06, 6,
                   0.028, case)
        corrugated(m, x1 + 0.002, 1, [(y0, 0.72), (0.8, 0.95), (y1, 1.0)], 0.05, z1 - 0.06, 6,
                   0.028, case)
        m.face([(x0, y0, 0), (x1, y0, 0), (x1, y0, z1), (x0, y0, z1)], shade(case, 0.6), (0, -1, 0))
        # The frame: posts at the corners, a belt below, the roof's edge.
        for x in (x0, x1):
            m.box((x - 0.05, y0 - 0.02, z1 - 0.05), (x + 0.05, y1, z1 + 0.05), trim,
                  skip="-z +y", chamfer=0.015, wear=steel)
        m.box((x0, y0 - 0.02, z1), (x1, y0 + 0.1, z1 + 0.035), trim, skip="-z -x +x")
        m.box((-1.27, y1, 0.0), (1.27, 2.5, 1.26), trim, skip="-z", chamfer=0.018, wear=steel)
        m.box((-1.05, 2.29, z1), (0.9, 2.34, z1 + 0.025), trim, skip="-z")
        # The window: its reveal, the lit room, what stands in it.
        for a, b, out in (((wx0, wy0), (wx1, wy0), (0, 1, 0)), ((wx1, wy1), (wx0, wy1), (0, -1, 0)),
                          ((wx0, wy1), (wx0, wy0), (1, 0, 0)), ((wx1, wy0), (wx1, wy1), (-1, 0, 0))):
            m.face([(*a, z1), (*b, z1), (*b, wz), (*a, wz)], steel_dark, out)
        m.grid((wx0, wy0, wz), (wx1 - wx0, 0, 0), (0, wy1 - wy0, 0), 6, 2, room, (0, 0, 1))
        shadow = ink(96, 66, 52, glow=0.22)
        for pts in (
            [(-0.84, 1.33), (-0.36, 1.33), (-0.36, 1.355), (-0.84, 1.355)],        # a shelf
            [(-0.8, 1.355), (-0.7, 1.355), (-0.69, 1.45), (-0.81, 1.45)],          # a jar on it
            [(-0.6, 1.355), (-0.54, 1.355), (-0.54, 1.47), (-0.57, 1.53), (-0.6, 1.47)],  # a bottle
            [(-0.82, 1.12), (-0.56, 1.12), (-0.56, 1.23), (-0.82, 1.23)],          # a box under it
            [(0.02, 1.12), (0.16, 1.12), (0.19, 1.25), (-0.01, 1.25)],             # a flower pot
            [(0.08, 1.25), (-0.06, 1.33), (-0.09, 1.43), (0.02, 1.37)],            # its leaves
            [(0.09, 1.25), (0.04, 1.39), (0.09, 1.52), (0.14, 1.39)],
            [(0.1, 1.25), (0.17, 1.36), (0.27, 1.41), (0.2, 1.31)],
        ):
            m.face([(x, y, wz + 0.006) for x, y in pts], shadow, (0, 0, 1))
        # A curtain drawn to the right side, in folds.
        for i, (x, low) in enumerate(((0.34, 1.17), (0.41, 1.13), (0.48, 1.16))):
            m.face([(x, low, wz + 0.02), (x + 0.075, low + 0.02, wz + 0.02), (x + 0.075, wy1, wz + 0.02),
                    (x, wy1, wz + 0.02)], ink(142, 98, 104, glow=(0.2, 0.3, 0.17)[i]), (0, 0, 1))
        m.face([(-0.32, 1.5, wz + 0.008), (-0.2, 1.5, wz + 0.008), (-0.23, 1.6, wz + 0.008),
                (-0.29, 1.6, wz + 0.008)], ink(252, 226, 176, glow=1.0), (0, 0, 1))
        # A blind half down.
        for i in range(5):
            y = wy1 - 0.075 * (i + 1)
            m.face([(wx0, y, wz + 0.04), (wx1, y, wz + 0.04), (wx1, y + 0.05, wz + 0.065),
                    (wx0, y + 0.05, wz + 0.065)], ink(150, 124, 100, glow=0.16), (0, -0.4, 1))
        # Surround, bars and sill.
        for lo, hi in (((wx0 - 0.07, wy1), (wx1 + 0.07, wy1 + 0.08)),
                       ((wx0 - 0.07, wy0), (wx0, wy1)), ((wx1, wy0), (wx1 + 0.07, wy1))):
            m.box((lo[0], lo[1], z1), (hi[0], hi[1], z1 + 0.06), trim, skip="-z")
        m.box((wx0 - 0.11, wy0 - 0.09, z1), (wx1 + 0.11, wy0, z1 + 0.13), steel, skip="-z",
              chamfer=0.012)
        for x in (-0.42, 0.06):
            m.box((x - 0.022, wy0, z1 - 0.01), (x + 0.022, wy1, z1 + 0.03), trim, skip="-z -y +y")
        m.box((wx0, 1.57, z1 - 0.012), (wx1, 1.6, z1 + 0.02), trim, skip="-z -x +x")
        # A hood over the window.
        m.face([(wx0 - 0.14, 2.16, z1), (wx1 + 0.14, 2.16, z1), (wx1 + 0.14, 2.07, z1 + 0.14),
                (wx0 - 0.14, 2.07, z1 + 0.14)], painted(0.75, 0.5), (0, 1, 0.6))
        m.face([(wx0 - 0.14, 2.145, z1), (wx1 + 0.14, 2.145, z1), (wx1 + 0.14, 2.055, z1 + 0.14),
                (wx0 - 0.14, 2.055, z1 + 0.14)], trim, (0, -1, -0.6))
        m.face([(wx0 - 0.14, 2.07, z1 + 0.14), (wx1 + 0.14, 2.07, z1 + 0.14),
                (wx1 + 0.14, 2.055, z1 + 0.14), (wx0 - 0.14, 2.055, z1 + 0.14)], trim, (0, 0, 1))
        for x, side in ((wx0 - 0.14, -1), (wx1 + 0.14, 1)):
            m.face([(x, 2.16, z1), (x, 2.07, z1 + 0.14), (x, 2.055, z1 + 0.14), (x, 2.145, z1)], trim,
                   (side, 0, 0))
        # A small unit at the lower right.
        m.box((0.64, 0.5, z1), (1.12, 1.02, 1.29), cream, skip="-z", chamfer=0.016)
        m.disc((0.82, 0.76, 1.292), 0.15, 10, ink(48, 46, 52))
        m.disc((0.82, 0.76, 1.3), 0.155, 10, steel_light, inner=0.135)
        for i in range(2):
            m.face([(0.82 - 0.14 + i * 0.135, 0.752, 1.298), (0.82 + i * 0.135, 0.752, 1.298),
                    (0.82 + i * 0.135, 0.768, 1.298), (0.82 - 0.14 + i * 0.135, 0.768, 1.298)],
                   steel_light, (0, 0, 1))
        m.tube([(1.1, 0.62, 1.2), (1.16, 0.54, 1.19), (1.16, 0.3, 1.1), (1.16, 0.05, 0.1)], 0.02, 5,
               rubber)
        # Panel seams and a hatch below the window.
        m.box((-0.72, 0.56, z1), (-0.12, 0.93, z1 + 0.025), painted(0.76, 0.7), skip="-z",
              chamfer=0.01)
        m.face([(-0.22, 0.72, z1 + 0.027), (-0.17, 0.72, z1 + 0.027), (-0.17, 0.78, z1 + 0.027),
                (-0.22, 0.78, z1 + 0.027)], black, (0, 0, 1))
        # Rust run down from the sill, the roof and the hatch.
        for x, y, length, width in ((-0.93, wy0 - 0.09, 0.42, 0.09), (-0.8, wy0 - 0.09, 0.24, 0.05),
                                    (0.5, wy0 - 0.09, 0.3, 0.07), (-0.3, wy0 - 0.09, 0.14, 0.05),
                                    (0.86, 2.29, 0.42, 0.08), (0.98, 2.29, 0.22, 0.05),
                                    (-1.02, 2.29, 0.3, 0.06), (-0.64, 0.56, 0.12, 0.05)):
            drip(m, x, y, z1, length, width, painted(0.86))
        # A conduit up the front, with a box, and a vent's cowl beside the window.
        m.tube([(0.96, 1.02, z1 + 0.03), (0.96, 2.2, z1 + 0.03), (0.9, 2.3, z1 + 0.03),
                (0.3, 2.3, z1 + 0.04)], 0.018, 4, brick)
        m.box((0.9, 1.28, z1), (1.04, 1.48, z1 + 0.07), painted(0.7, 0.5), skip="-z", chamfer=0.01)
        m.box((0.7, 1.62, z1), (0.86, 1.78, z1 + 0.05), steel_dark, skip="-z")
        m.face([(0.69, 1.8, z1 + 0.04), (0.87, 1.8, z1 + 0.04), (0.87, 1.7, z1 + 0.11),
                (0.69, 1.7, z1 + 0.11)], steel_light, (0, 1, 0.8))
        m.face([(0.69, 1.785, z1 + 0.035), (0.87, 1.785, z1 + 0.035), (0.87, 1.7, z1 + 0.11),
                (0.69, 1.7, z1 + 0.11)], steel_dark, (0, -1, -0.8))
        for x, side in ((0.69, -1), (0.87, 1)):
            m.face([(x, 1.8, z1 + 0.04), (x, 1.7, z1 + 0.11), (x, 1.785, z1 + 0.035)], steel_dark,
                   (side, 0, 0))
        # Struts that carry it.
        for x in (-0.9, 0.9):
            m.box((x - 0.05, 0.0, 0.0), (x + 0.05, y0, 0.06), trim, skip="-z +y")
            m.beam((x, 0.05, 0.04), (x, y0 - 0.02, 0.98), 0.07, 0.07, trim)
            m.box((x - 0.045, y0 - 0.08, 0.06), (x + 0.045, y0, 1.06), steel, skip="+y -z")
        # A thin lamp along its underside.
        m.box((-0.95, 0.3, 1.1), (0.95, y0 - 0.02, 1.18), steel_dark, skip="+y +z")
        m.face([(-0.95, 0.3, 1.18), (0.95, 0.3, 1.18), (0.95, 0.34, 1.18), (-0.95, 0.34, 1.18)],
               lamp_light, (0, 0, 1))
        m.face([(-0.95, 0.298, 1.1), (0.95, 0.298, 1.1), (0.95, 0.298, 1.18), (-0.95, 0.298, 1.18)],
               lamp_light, (0, -1, 0))
        # A rail down the left side.
        m.box((-1.3, y0 - 0.03, 0.05), (x0 - 0.02, y0 + 0.02, 1.2), trim)
        for z in (0.08, 0.62, 1.18):
            m.beam((-1.28, y0, z), (-1.28, 1.34, z), 0.035, 0.035, steel, up=(0, 0, 1))
        for y in (1.34, 0.88):
            m.beam((-1.28, y, 0.02), (-1.28, y, 1.2), 0.04, 0.04, steel_light, caps=True)
    wear = dict(blotch=0.16, streaks=((-0.86, wy0 - 0.09, z1, 0.55, 0.09, 0.6),
                                      (0.5, wy0 - 0.09, z1, 0.4, 0.07, 0.55),
                                      (-0.3, y1, z1, 0.22, 0.12, 0.35),
                                      (0.9, y1, z1, 0.3, 0.1, 0.45)))
    return m, wear, dict(planes=("wall",), reach=0.7)


# ---- a bundle of upright pipes --------------------------------------------------------------------
PIPES_TALL = 3.4


def coupling(m, x, y, z, r, out, sides, paint):
    """A collar round an upright pipe, closed above and below."""
    inner, outer = r * (0.6 if sides < 6 else 0.92), r + out
    m.lathe((x, 0, z), [(inner, y - 0.045), (outer, y - 0.045), (outer, y + 0.045),
                        (inner, y + 0.045)], sides, paint)


def pipes(far):
    m = Mesh()
    h = PIPES_TALL
    ring_paint = steel
    # x, z of the middle, radius, paint, heights of the couplings
    runs = (
        (-0.49, 0.15, 0.09, painted(0.86), (0.75, 2.55)),
        (-0.25, 0.09, 0.033, steel_light, (1.35,)),
        (-0.02, 0.17, 0.078, brick, (1.9,)),
        (0.25, 0.1, 0.04, ink(150, 116, 74), (0.55, 2.85)),
        (0.47, 0.13, 0.06, ink(96, 104, 106), (1.2, 2.3)),
    )
    for x, z, r, paint, joints in runs:
        if far:
            m.tube([(x, 0, z), (x, h, z)], r, 3 if r < 0.05 else 4, paint, turn=0.5 if r < 0.05 else 0)
            if r > 0.07:
                y = joints[0]
                coupling(m, x, y, z, r, 0.028, 4, ring_paint)
            continue
        sides = 6 if r < 0.05 else 10
        rows = [0.0, 0.3, 1.1, 2.0, 2.9, h]
        m.tube([(x, y, z) for y in rows], r, sides, paint)
        for y in joints:
            coupling(m, x, y, z, r, 0.024, sides, ring_paint)
    # A valve on the thick pipe: a stem and a hand wheel.
    vx, vy, vz = -0.02, 1.32, 0.17
    wheel = ink(152, 72, 62)
    if far:
        m.disc((vx, vy, 0.385), 0.13, 6, wheel, inner=0.08)
        m.box((vx - 0.09, vy - 0.1, vz), (vx + 0.09, vy + 0.1, vz + 0.1), steel, skip="-z")
    else:
        m.tube([(vx, vy - 0.11, vz), (vx, vy + 0.11, vz)], 0.102, 10, steel, cap0=True, cap1=True)
        m.tube([(vx, vy, vz + 0.07), (vx, vy, 0.385)], 0.025, 6, steel_light)
        loop = [(vx + math.cos(TAU * k / 12) * 0.125, vy + math.sin(TAU * k / 12) * 0.125, 0.384)
                for k in range(13)]
        m.tube(loop, 0.016, 4, wheel, turn=0.5)
        for k in range(3):
            t = TAU * k / 3 + 0.5
            m.beam((vx, vy, 0.38), (vx + math.cos(t) * 0.12, vy + math.sin(t) * 0.12, 0.38), 0.018,
                   0.014, wheel, up=(0, 0, 1))
        m.disc((vx, vy, 0.4), 0.032, 8, wheel)
    # Straps that hold them to the wall.
    for y in (0.42, 2.2):
        if far:
            m.box((-0.6, y - 0.04, 0.0), (0.6, y + 0.04, 0.05), steel_dark, skip="-z")
            continue
        m.box((-0.6, y - 0.04, 0.0), (0.6, y + 0.04, 0.035), steel_dark, skip="-z")
        for x, z, r, _, _ in runs:
            over = z + r + 0.012
            path = [(x - r - 0.012, y, 0.03), (x - r - 0.012, y, z), (x - r * 0.55, y, over),
                    (x + r * 0.55, y, over), (x + r + 0.012, y, z), (x + r + 0.012, y, 0.03)]
            for p, q in zip(path, path[1:]):
                a, b = V(p), V(q)
                out = V((-(b.z - a.z), 0, b.x - a.x))
                up = V((0, 0.028, 0))
                m.face([a - up, b - up, b + up, a + up], steel, out)
        for x in (-0.58, 0.58):
            m.disc((x, y, 0.037), 0.016, 5, steel_light)
    # A box and a thin lead beside them, so that the outline is not only upright.
    if not far:
        m.box((0.51, 1.62, 0.02), (0.6, 1.95, 0.11), painted(0.7), skip="-z", chamfer=0.008)
        m.tube([(0.565, 0.0, 0.04), (0.565, 1.62, 0.04)], 0.012, 4, rubber)
        m.tube([(0.565, 1.95, 0.04), (0.565, h, 0.04)], 0.012, 4, rubber)
    else:
        m.box((0.51, 1.62, 0.02), (0.6, 1.95, 0.11), painted(0.7), skip="-z")
    wear = dict(blotch=0.3, period=(1, h),
                streaks=tuple((x, y - 0.045, z + r, 0.3, r, 0.8) for x, z, r, _, js in runs
                              for y in js))
    return m, wear, dict(planes=("wall",), reach=0.45, copies=((0, h, 0), (0, -h, 0)))


# ---- cables along a wall ----------------------------------------------------------------------------
CABLES_WIDE = 3.2


def cables(far):
    m = Mesh()
    w = CABLES_WIDE
    # height at the ends, z, radius, sag, how many times it hangs, paint
    runs = (
        (0.868, 0.06, 0.022, 0.16, 1, rubber),
        (0.72, 0.1, 0.013, 0.24, 1, ink(92, 90, 100)),
        (0.66, 0.05, 0.02, 0.2, 2, ink(150, 118, 70)),
        (0.54, 0.13, 0.025, 0.3, 1, black),
        (0.47, 0.06, 0.012, 0.14, 2, ink(132, 72, 66)),
        (0.36, 0.09, 0.018, 0.27, 2, rubber),
        (0.3, 0.05, 0.01, 0.285, 1, ink(72, 110, 114)),
        (0.8, 0.14, 0.01, 0.36, 2, rubber),
    )

    def height(x, y, sag, times):
        return y - sag * math.sin(math.pi * times * (x + w / 2) / w) ** 2

    if far:
        for y, z, r, sag, times, paint in (runs[0], runs[3], runs[6], runs[2]):
            steps = 4 * times
            path = [(-w / 2 + w * i / steps, height(-w / 2 + w * i / steps, y, sag, times), z)
                    for i in range(steps + 1)]
            path[0] = (-w / 2, y, z)
            for a, b in zip(path, path[1:]):
                half = max(r, 0.014) * 1.2
                m.face([(a[0], max(0.0, a[1] - half), z), (b[0], max(0.0, b[1] - half), z),
                        (b[0], b[1] + half, z), (a[0], a[1] + half, z)], paint, (0, 0, 1))
        m.box((0.3, 0.24, 0.0), (0.68, 0.64, 0.25), painted(0.82), skip="-z")
        for x in (-1.05, -0.1, 1.15):
            ys = sorted(height(x, y, sag, times) for y, _, _, sag, times, _ in runs)
            quad = [(x - 0.022, max(0.0, ys[0] - 0.03)), (x + 0.022, max(0.0, ys[0] - 0.03)),
                    (x + 0.022, ys[7] + 0.025), (x - 0.022, ys[7] + 0.025)]
            m.face([(a, b, 0.156) for a, b in quad], steel_dark, (0, 0, 1))
    else:
        for y, z, r, sag, times, paint in runs:
            steps = 14 if times == 1 else 20
            path = []
            for i in range(steps + 1):
                x = -w / 2 + w * i / steps
                path.append((x, height(x, y, sag, times), z))
            # (Level at both ends, so the next piece along goes on from them.)
            m.tube(path, r, 4, paint, d0=(1, 0, 0), d1=(1, 0, 0))
        # Ties where they are bunched: the upper half in one, the lower in another.
        for x in (-1.05, -0.1, 1.15):
            ys = sorted(height(x, y, sag, times) for y, _, _, sag, times, _ in runs)
            low = ys[3] + 0.015
            for bottom, top, paint in ((max(0.0, ys[0] - 0.03), low, steel),
                                       (max(low + 0.01, ys[4] - 0.025), ys[7] + 0.025, steel_dark)):
                m.box((x - 0.022, bottom, 0.0), (x + 0.022, top, 0.156), paint, skip="-z")
        # A junction box.
        m.box((0.3, 0.24, 0.0), (0.68, 0.64, 0.21), painted(0.82), skip="-z", chamfer=0.014,
              wear=painted(0.98, 0.7))
        m.box((0.34, 0.28, 0.21), (0.64, 0.6, 0.235), painted(0.7), skip="-z", chamfer=0.008)
        m.face([(0.37, 0.52, 0.237), (0.42, 0.52, 0.237), (0.42, 0.56, 0.237), (0.37, 0.56, 0.237)],
               ink(120, 196, 160, glow=0.8), (0, 0, 1))
        m.face([(0.45, 0.52, 0.237), (0.5, 0.52, 0.237), (0.5, 0.56, 0.237), (0.45, 0.56, 0.237)],
               ink(214, 150, 80, glow=0.7), (0, 0, 1))
        for i in range(3):
            y = 0.33 + i * 0.045
            m.face([(0.38, y, 0.237), (0.6, y, 0.237), (0.6, y + 0.016, 0.237),
                    (0.38, y + 0.016, 0.237)], black, (0, 0, 1))
        m.box((0.58, 0.4, 0.235), (0.61, 0.5, 0.25), steel_light, skip="-z")
        for x in (0.37, 0.45, 0.6):
            m.tube([(x, 0.24, 0.12), (x, 0.1, 0.11), (x - 0.05, 0.014, 0.03)], 0.014, 4, rubber)
    wear = dict(blotch=0.12, period=(0, w), streaks=((0.62, 0.64, 0.235, 0.3, 0.05, 0.7),))
    return m, wear, dict(planes=("wall",), reach=0.35, copies=((w, 0, 0), (-w, 0, 0)))
