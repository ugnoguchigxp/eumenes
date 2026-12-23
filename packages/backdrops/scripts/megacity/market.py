"""What a night market is full of: its stall and stools, vending machine, bin and crates.

Their feet are at y = 0 and their backs at z = 0; stools and crates stand about their middles. Each
maker answers the shape and what build.py's `finished` is to be told; `far` asks for the plain one.
"""
import math

import art
from kit import (TAU, Matrix, Mesh, Stuff, bent, black, chrome, chrome_dark, cool_light, graphite, ink, line_cool,
                 line_warm, ochre, painted, rubber, shade, shell, steel, steel_dark, steel_light)

FLOOR = ("floor",)


def quad_z(m, x0, x1, y0, y1, z, paint):
    m.face([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], paint, (0, 0, 1))


def quad_y(m, x0, x1, z0, z1, y, paint, up=1):
    m.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], paint, (0, up, 0))


def quad_x(m, x, y0, y1, z0, z1, paint, side):
    m.face([(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)], paint, (side, 0, 0))


# ---- the stool ---------------------------------------------------------------------------------------
def stool(far):
    """A slim seat on one leg, 0.39 m across and 0.66 m high, a thin light under its edge."""
    m = Mesh()
    pad = painted(0.95, stuff=Stuff.PLASTIC)
    if far:
        m.turned((0, 0, 0), [(0.0, 0.58), (0.19, 0.6), (0.19, 0.64), (0.0, 0.655)], 8, pad, smooth=30)
        m.tube([(0, 0, 0), (0, 0.58, 0)], 0.028, 4, graphite)
        m.turned((0, 0, 0), [(0.17, 0.0), (0.16, 0.02), (0.0, 0.03)], 8, graphite)
        return m, dict(planes=FLOOR, reach=0.3)
    for k in range(6):
        t = TAU * k / 6
        m.lamps.append(((math.cos(t) * 0.15, 0.56, math.sin(t) * 0.15), 0.3, 0.12))
    # A dished seat with a lip, on a dark shell that tapers to the leg.
    m.turned((0, 0, 0), [(0.186, 0.606), (0.194, 0.618), (0.195, 0.632), (0.188, 0.646), (0.172, 0.651), (0.12, 0.643),
                         (0.06, 0.639), (0.0, 0.638)], 36, pad, smooth=60)
    m.turned((0, 0, 0), [(0.036, 0.52), (0.05, 0.545), (0.12, 0.572), (0.176, 0.586), (0.186, 0.594)], 36, graphite, smooth=60)
    m.turned((0, 0, 0), [(0.186, 0.594), (0.183, 0.6), (0.186, 0.606)], 36, line_warm)
    m.turned((0, 0, 0), [(0.026, 0.12), (0.026, 0.4), (0.036, 0.404), (0.036, 0.52)], 20, chrome_dark, smooth=30)
    # A rest for the feet, open behind, on one spoke; the foot plate with its own thin line.
    m.torus((0, 0.215, 0), 0.142, 0.0095, 30, 8, graphite, axis=(0, 1, 0), arc=0.72, turn=0.14)
    for t in (0.14, 0.5, 0.86):
        m.tube([(math.cos(TAU * t) * 0.024, 0.215, -math.sin(TAU * t) * 0.024),
                (math.cos(TAU * t) * 0.142, 0.215, -math.sin(TAU * t) * 0.142)], 0.007, 6, graphite)
    m.turned((0, 0.2, 0), [(0.026, 0.0), (0.034, 0.004), (0.034, 0.026), (0.026, 0.03)], 20, graphite, smooth=30)
    m.turned((0, 0, 0), [(0.186, 0.0), (0.186, 0.006), (0.176, 0.014), (0.06, 0.026), (0.04, 0.04), (0.03, 0.12)], 36, graphite,
             smooth=40)
    return m, dict(planes=FLOOR, reach=0.3)


# ---- a table before a coffee shop -----------------------------------------------------------------------
def table(far):
    """A round table 0.62 m across and 0.74 m high on one leg, two cups and a small lamp on it."""
    m = Mesh()
    top = painted(0.95, stuff=Stuff.PLASTIC)
    if far:
        m.turned((0, 0, 0), [(0.3, 0.7), (0.31, 0.74), (0.0, 0.74)], 10, top, smooth=30)
        m.tube([(0, 0, 0), (0, 0.7, 0)], 0.025, 4, graphite)
        m.turned((0, 0, 0), [(0.2, 0.0), (0.19, 0.02), (0.0, 0.03)], 8, graphite)
        m.turned((0.02, 0.74, -0.06), [(0.03, 0.0), (0.03, 0.13), (0.0, 0.14)], 6, line_warm)
        return m, dict(planes=FLOOR, reach=0.3)
    m.lamps.append(((0.02, 0.84, -0.06), 0.9, 0.16))
    m.turned((0, 0, 0), [(0.0, 0.7), (0.25, 0.7), (0.3, 0.71), (0.31, 0.722), (0.308, 0.734), (0.3, 0.74)], 40, top, smooth=50)
    m.turned((0, 0, 0), [(0.3, 0.74), (0.2, 0.7402), (0.1, 0.7402), (0.0, 0.7402)], 40, top, smooth=50)
    m.turned((0, 0, 0), [(0.26, 0.6995), (0.265, 0.6965), (0.27, 0.6995)], 40, line_warm)
    m.turned((0, 0, 0), [(0.21, 0.0), (0.21, 0.006), (0.2, 0.014), (0.07, 0.028), (0.03, 0.05), (0.024, 0.12), (0.024, 0.6),
                         (0.034, 0.66), (0.09, 0.7)], 28, graphite, smooth=50)
    cup = Mesh()
    china = ink(210, 208, 202, stuff=Stuff.GLASS)
    cup.turned((0, 0, 0), [(0.02, 0.0), (0.06, 0.004), (0.068, 0.012), (0.03, 0.01)], 20, china, smooth=50)
    cup.turned((0, 0, 0), [(0.022, 0.01), (0.034, 0.03), (0.039, 0.066), (0.036, 0.067), (0.033, 0.058)], 20, china, smooth=60)
    cup.turned((0, 0, 0), [(0.034, 0.058), (0.0, 0.058)], 16, ink(86, 54, 38, stuff=Stuff.GLASS))
    cup.torus((0.046, 0.038, 0), 0.015, 0.0036, 12, 5, china, arc=0.6, turn=-0.3)
    m.repeat(cup, [(-0.17, 0.74, 0.06, 0.6, 0, 1, 1), (0.17, 0.74, 0.03, -2.2, 0, 1, 1)])
    m.turned((0.02, 0.74, -0.06), [(0.036, 0.0), (0.036, 0.01), (0.03, 0.013)], 20, graphite)
    m.turned((0.02, 0.74, -0.06), [(0.027, 0.012), (0.029, 0.06), (0.027, 0.108), (0.018, 0.116), (0.0, 0.118)], 20,
             line_warm._replace(glow=1.0), smooth=60)
    return m, dict(planes=FLOOR, reach=0.25)


# ---- the bin -------------------------------------------------------------------------------------------
def bin_(far):
    """A sorting bin with a hood, 0.7 x 1.05 x 0.6 m."""
    m = Mesh()
    case = painted(0.86)
    hood = ink(96, 98, 104)
    band = ochre
    if far:
        m.slab((-0.32, 0.0, 0.03), (0.32, 0.8, 0.57), case, 0.07, steps=1, skip="lo hi")
        m.slab((-0.345, 0.8, 0.0), (0.345, 0.88, 0.6), band, 0.08, steps=1, skip="lo")
        m.slab((-0.33, 0.88, 0.02), (0.33, 1.05, 0.58), hood, 0.09, steps=1, skip="lo", edge=0.05)
        quad_z(m, -0.19, 0.19, 0.91, 0.985, 0.585, black)
        m.picture_z(-0.21, 0.21, 0.36, 0.62, 0.575, art.sorting)
        return m, dict(planes=FLOOR, reach=0.35)
    # The body widens a little upwards; ribs run up its sides.
    m.slab((-0.29, 0.075, 0.045), (0.29, 0.14, 0.555), shade(case, 0.7), 0.07, steps=5, edge=0.014, skip="hi")
    m.slab((-0.32, 0.14, 0.02), (0.32, 0.79, 0.58), case, 0.085, steps=6, edge=0.012, rows=(0.12, 0.4, 0.75))
    # A panel set into the front with a plate on it, its hinges and lock.
    m.slab((-0.25, 0.19, 0.57), (0.25, 0.74, 0.592), shade(case, 0.9), 0.03, axis="z", steps=4, edge=0.007, skip="lo")
    m.picture_z(-0.2, 0.2, 0.42, 0.67, 0.5932, art.sorting)
    for i in range(4):
        y = 0.24 + i * 0.036
        m.slab((-0.2, y, 0.588), (0.2, y + 0.016, 0.597), shade(case, 0.62), 0.007, axis="z", steps=2, edge=0.003,
               skip="lo")
    for y in (0.27, 0.66):
        m.turned((-0.262, y - 0.035, 0.588), [(0.0, 0), (0.011, 0), (0.011, 0.07), (0.0, 0.07)], 10, steel_light)
    m.turned((0.215, 0.36, 0.59), [(0.022, 0.0), (0.022, 0.008), (0.018, 0.012), (0.0, 0.012)], 18, chrome,
             axis=(0, 0, 1))
    m.box((0.212, 0.35, 0.601), (0.218, 0.37, 0.6035), black, skip="-z")
    for s in (-1, 1):
        for z in (0.17, 0.3, 0.43):
            m.slab((s * 0.32 - 0.011, 0.2, z - 0.022), (s * 0.32 + 0.011, 0.72, z + 0.022), shade(case, 0.95), 0.01,
                   steps=2, edge=0.008)
        # A round bar to pull it by.
        m.tube(bent([(s * 0.32, 0.62, 0.2), (s * 0.375, 0.62, 0.2), (s * 0.375, 0.62, 0.4), (s * 0.32, 0.62, 0.4)],
                    0.03, 4), 0.0105, 8, chrome_dark)
        for z in (0.2, 0.4):
            m.turned((s * 0.319, 0.62, z), [(0.024, 0.0), (0.022, 0.006), (0.012, 0.008)], 12, steel, axis=(s, 0, 0))
    # A seam, the yellow rim, the hood with its dark mouth and the flap in it.
    m.slab((-0.305, 0.788, 0.035), (0.305, 0.806, 0.565), black, 0.075, steps=5, skip="lo hi")
    m.slab((-0.345, 0.802, 0.0), (0.345, 0.862, 0.6), band, 0.1, steps=7, edge=0.014)
    m.slab((-0.315, 0.86, 0.03), (0.315, 0.872, 0.57), black, 0.08, steps=5, skip="lo hi")

    m.slab((-0.335, 0.868, 0.015), (0.335, 0.9, 0.585), hood, 0.095, steps=7, skip="hi", edge=0.006)
    m.slab((-0.335, 0.9, 0.015), (0.335, 1.05, 0.585), hood, 0.1, steps=7, skip="lo", edge=0.06, rings=4)
    m.slab((-0.21, 0.898, 0.576), (0.21, 0.99, 0.604), shade(hood, 1.25), 0.034, axis="z", steps=5, edge=0.008,
           skip="lo")
    m.slab((-0.185, 0.914, 0.59), (0.185, 0.974, 0.6052), black, 0.026, axis="z", steps=5, skip="lo")
    m.slab((-0.178, 0.936, 0.598), (0.178, 0.971, 0.609), shade(hood, 0.7), 0.014, axis="z", steps=3, edge=0.004,
           skip="lo")
    m.picture_z(0.235, 0.305, 0.915, 0.985, 0.5865, art.mark)
    # A thin lamp in the hood that tells that there is room.
    m.slab((-0.2, 0.879, 0.583), (-0.12, 0.888, 0.589), ink(140, 214, 170, glow=0.9), 0.004, axis="z", steps=2,
           skip="lo")
    for x in (-0.24, 0.24):
        for z in (0.13, 0.47):
            m.turned((x - 0.017, 0.038, z), [(0.0, 0), (0.03, 0.0), (0.037, 0.006), (0.037, 0.028), (0.03, 0.034),
                                             (0.0, 0.034)], 16, rubber, axis=(1, 0, 0))
            m.box((x - 0.026, 0.035, z - 0.022), (x + 0.026, 0.085, z + 0.022), steel_dark, skip="-y +y", chamfer=0.005)
    return m, dict(planes=FLOOR, reach=0.35)


# ---- the vending machine -------------------------------------------------------------------------------
def can(rect, h):
    """A slim can with its label to the front."""
    p = Mesh()
    r = 0.0262
    p.turned((0, 0, 0), [(r * 0.8, 0.0), (r, h * 0.05)], 12, chrome)
    p.wrap((0, 0, 0), r, h * 0.05, h * 0.92, 7, rect, arc=0.58)
    p.turned((0, 0, 0), [(r, h * 0.92), (r * 0.82, h * 0.99), (r * 0.8, h), (0.0, h * 0.98)], 12, chrome, smooth=50)
    return p


def bottle(rect, h, paint, cap):
    p = Mesh()
    r = 0.0278
    p.turned((0, 0, 0), [(r * 0.88, 0.0), (r, h * 0.05), (r, h * 0.22)], 12, paint)
    p.wrap((0, 0, 0), r * 1.005, h * 0.22, h * 0.62, 7, rect, arc=0.58)
    p.turned((0, 0, 0), [(r, h * 0.62), (r * 0.78, h * 0.78), (r * 0.44, h * 0.88)], 12, paint, smooth=60)
    p.turned((0, 0, 0), [(r * 0.5, h * 0.89), (r * 0.5, h), (0.0, h)], 9, cap, smooth=30)
    return p


def vending(far):
    """A slim drinks machine on two blocks, 1.0 x 1.83 x 0.55 m: three rows of ten close behind its window,
    a button under each, a bill below them, and all one pays with in a narrow column at the right."""
    m = Mesh()
    case = painted(1.0, stuff=Stuff.PLASTIC)
    dark = ink(34, 35, 42, stuff=Stuff.PLASTIC)
    z = 0.5
    wx0, wx1, wy0, wy1 = -0.458, 0.182, 0.862, 1.645
    shelves = (0.914, 1.176, 1.438)
    pitch = (wx1 - wx0) / 10
    kinds = ((11, 11, 6, 6, 6, 0, 0, 10, 10, 2), (7, 7, 7, 8, 8, 1, 1, 9, 9, 9), (9, 9, 5, 5, 3, 3, 10, 10, 4, 4))
    if far:
        m.box((-0.5, 0.1, 0.0), (0.5, 1.83, z), case)
        m.box((-0.4, 0.0, 0.03), (0.4, 0.1, 0.5), dark, skip="-y +y")
        quad_z(m, wx0, wx1, wy0, wy1, z + 0.004, ink(140, 172, 184, glow=0.33))
        for j, y in enumerate(shelves):
            for i in range(0, 10, 2):
                m.picture_z(wx0 + (i + 0.1) * pitch, wx0 + (i + 1.9) * pitch, y, y + 0.17, z + 0.008,
                            art.labels[kinds[j][i]], 0.27)
            quad_z(m, wx0, wx1, y - 0.045, y - 0.005, z + 0.009, steel_light)
        m.picture_z(-0.455, 0.455, 1.665, 1.812, z + 0.005, art.head, 0.7)
        m.picture_z(-0.43, 0.13, 0.535, 0.815, z + 0.005, art.campaign, 0.4)
        quad_z(m, -0.36, 0.1, 0.29, 0.46, z + 0.005, black)
        quad_z(m, 0.27, 0.42, 0.95, 1.5, z + 0.005, dark)
        return m, dict(planes=FLOOR, reach=0.3, cool=1.0)
    # Two blocks of concrete, a screwed foot on each corner.
    for s in (-1, 1):
        m.slab((s * 0.31 - 0.13, 0.0, 0.02), (s * 0.31 + 0.13, 0.078, 0.55), ink(150, 146, 142, stuff=Stuff.STONE), 0.012,
               steps=2, edge=0.008, skip="lo")
    foot = Mesh()
    foot.turned((0, 0, 0), [(0.03, 0.0), (0.03, 0.006), (0.012, 0.01), (0.009, 0.012), (0.009, 0.026)], 12, chrome, smooth=30)
    m.repeat(foot, [(x, 0.078, d, 0, 0, 1, 0.5) for x in (-0.42, 0.42) for d in (0.06, 0.45)])
    # A plain thin case; before it, a dark line apart, the door.
    m.slab((-0.5, 0.1, 0.0), (0.5, 1.83, 0.436), case, 0.012, steps=2, edge=0.008, rows=(0.12, 0.5), skip="front")
    m.box((-0.488, 0.112, 0.43), (0.488, 1.818, 0.45), black, skip="-z +z")
    m.box((-0.5, 0.1, 0.446), (0.5, 1.83, z), case, open_="+z", skip="-z", chamfer=0.012)
    px0, px1, py0, py1 = -0.365, 0.105, 0.285, 0.465
    for x0, x1, y0, y1 in ((-0.488, wx1, wy1, 1.818), (-0.488, wx0, wy0, wy1), (wx1, 0.488, 0.112, 1.818),
                           (-0.488, wx1, py1, wy0), (-0.488, px0, py0, py1), (px1, wx1, py0, py1),
                           (-0.488, wx1, 0.112, py0)):
        m.grid((x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0), max(1, round((x1 - x0) / 0.17)),
               max(1, round((y1 - y0) / 0.17)), case, (0, 0, 1))
    # The window is no deeper than one drink; its back shines.
    deep = 0.408
    m.grid((wx0, wy0, deep), (wx1 - wx0, 0, 0), (0, wy1 - wy0, 0), 5, 9,
           lambda i, j: ink(150, 186, 200, glow=(0.27, 0.4, 0.53)[j % 3]), (0, 0, 1))
    pale = ink(206, 212, 214, stuff=Stuff.PLASTIC)
    for x, s in ((wx0, 1), (wx1, -1)):
        m.grid((x, wy0, deep), (0, 0, z - deep), (0, wy1 - wy0, 0), 1, 6, pale, (s, 0, 0))
    quad_y(m, wx0, wx1, deep, z, wy1, pale, up=-1)
    for x0, x1, y0, y1 in ((wx0 - 0.012, wx1 + 0.012, wy1, wy1 + 0.012), (wx0 - 0.012, wx1 + 0.012, wy0 - 0.012, wy0),
                           (wx0 - 0.012, wx0, wy0, wy1), (wx1, wx1 + 0.012, wy0, wy1)):
        m.box((x0, y0, z - 0.01), (x1, y1, z + 0.006), pale, skip="-z", chamfer=0.004)
    # Under each row a rounded bar with a button and a price to every drink.
    button = Mesh()
    button.slab((-0.019, -0.0085, 0.0), (0.019, 0.0085, 0.006), dark, 0.008, axis="z", steps=3, edge=0.002, skip="lo")
    button.slab((-0.011, -0.0022, 0.0055), (0.011, 0.0022, 0.0072), ink(120, 190, 220, glow=0.93), 0.002, axis="z", steps=1,
                skip="lo")
    tag = Mesh()
    tag.face([(-0.022, 0.0, 0.0), (0.022, 0.0, 0.0), (0.022, 0.011, 0.0), (-0.022, 0.011, 0.0)],
             ink(226, 224, 214, glow=0.33), (0, 0, 1))
    tag.face([(-0.012, 0.003, 0.0006), (0.008, 0.003, 0.0006), (0.008, 0.0078, 0.0006), (-0.012, 0.0078, 0.0006)],
             ink(70, 76, 90), (0, 0, 1))
    middles = [wx0 + (i + 0.5) * pitch for i in range(10)]
    for y in shelves:
        m.box((wx0, y - 0.012, deep), (wx1, y, z - 0.004), pale, skip="-z -x +x")
        m.slab((wx0 - 0.006, y - 0.05, z - 0.02), (wx1 + 0.006, y + 0.002, z + 0.016), pale, 0.014, axis="x", steps=4)
        # A thin lamp under the row above.
        m.slab((wx0 + 0.02, y + 0.196, z - 0.03), (wx1 - 0.02, y + 0.204, z - 0.018), cool_light._replace(glow=1.0), 0.003,
               axis="x", steps=1)
        for x in (-0.36, -0.14, 0.08):
            m.lamps.append(((x, y + 0.185, z + 0.02), 0.62, 0.2))
    m.repeat(button, [(x, y - 0.034, z + 0.0155, 0, 0, 1, 0.95) for y in shelves for x in middles])
    m.repeat(tag, [(x, y - 0.018, z + 0.0163, 0, 0, 1, 0.95) for y in shelves for x in middles])
    clear = ink(214, 220, 214, stuff=Stuff.GLASS)
    tea = ink(150, 122, 62, stuff=Stuff.GLASS)
    green = ink(120, 146, 84, stuff=Stuff.GLASS)
    white = ink(224, 222, 214, stuff=Stuff.PLASTIC)
    navy = ink(72, 96, 122, stuff=Stuff.PLASTIC)
    looks = {7: (green, white), 8: (clear, navy), 1: (clear, navy), 6: (clear, white), 9: (tea, white), 5: (clear, white)}
    for kind in sorted({k for row in kinds for k in row}):
        upright, stout = [], []
        for j, row in enumerate(kinds):
            for i, k in enumerate(row):
                if k == kind:
                    # (The middle row has bottles, the others cans.)
                    (upright if j == 1 else stout).append((middles[i], shelves[j], 0.455, 0, 0, 1, 0.9))
        if upright:
            m.repeat(bottle(art.labels[kind], 0.186, *looks[kind]), upright)
        if stout:
            m.repeat(can(art.labels[kind], 0.158 if kind in (6, 0, 2, 10, 5) else 0.128), stout)
    # The lit board over it.
    m.slab((-0.468, 1.662, z - 0.004), (0.468, 1.814, z + 0.012), pale, 0.012, axis="z", steps=3, edge=0.004, skip="lo")
    m.picture_z(-0.458, 0.458, 1.67, 1.806, z + 0.0128, art.head, 0.67)
    # The bill in its frame.
    m.slab((-0.442, 0.523, z - 0.004), (0.142, 0.827, z + 0.007), pale, 0.012, axis="z", steps=3, edge=0.004, skip="lo")
    m.picture_z(-0.43, 0.13, 0.535, 0.815, z + 0.0078, art.campaign, 0.33)
    # What one pays with: a line of figures, notes, coins and their lever, a card's ring, a screen.
    m.slab((0.262, 1.52, z - 0.002), (0.418, 1.566, z + 0.004), dark, 0.008, axis="z", steps=2, edge=0.002, skip="lo")
    for i in range(3):
        m.slab((0.318 + i * 0.03, 1.533, z + 0.003), (0.336 + i * 0.03, 1.554, z + 0.005), ink(232, 150, 84, glow=0.87), 0.003,
               axis="z", steps=1, skip="lo")
    m.slab((0.262, 1.335, z - 0.002), (0.418, 1.475, z + 0.03), dark, 0.026, axis="z", steps=5, edge=0.012, rings=3, skip="lo")
    m.slab((0.284, 1.39, z + 0.028), (0.396, 1.422, z + 0.044), shade(dark, 1.7), 0.012, axis="z", steps=4, edge=0.005,
           rings=2, skip="lo")
    m.box((0.294, 1.402, z + 0.043), (0.386, 1.408, z + 0.0446), black, skip="-z")
    m.slab((0.3, 1.352, z + 0.029), (0.38, 1.358, z + 0.0312), ink(126, 206, 170, glow=0.93), 0.002, axis="z", steps=1, skip="lo")
    m.slab((0.262, 1.19, z - 0.002), (0.418, 1.285, z + 0.006), chrome, 0.016, axis="z", steps=4, edge=0.004, skip="lo")
    m.box((0.293, 1.215, z + 0.005), (0.298, 1.26, z + 0.0072), black, skip="-z")
    m.turned((0.37, 1.238, z + 0.005), [(0.027, 0.0), (0.027, 0.012), (0.022, 0.017), (0.0, 0.017)], 20, white, axis=(0, 0, 1),
             smooth=40)
    m.slab((0.364, 1.216, z + 0.02), (0.376, 1.26, z + 0.034), white, 0.005, axis="z", steps=2, edge=0.003, skip="lo")
    m.turned((0.34, 1.07, z - 0.002), [(0.07, 0.0), (0.07, 0.01), (0.064, 0.016), (0.0, 0.017)], 32, dark, axis=(0, 0, 1),
             smooth=40)
    m.torus((0.34, 1.07, z + 0.0155), 0.05, 0.003, 32, 5, ink(126, 188, 214, glow=0.93))
    for i, r in enumerate((0.012, 0.021, 0.03)):
        m.torus((0.322, 1.07, z + 0.0155), r, 0.0018, 10, 4, ink(206, 214, 216, glow=0.4), arc=0.24, turn=-0.12)
    m.slab((0.262, 0.862, z - 0.002), (0.418, 0.962, z + 0.006), dark, 0.01, axis="z", steps=3, edge=0.003, skip="lo")
    m.picture_z(0.272, 0.408, 0.872, 0.952, z + 0.0068, art.till, 0.67)
    m.picture_z(0.215, 0.33, 0.7, 0.777, z + 0.0012, art.plate)
    m.picture_z(0.355, 0.425, 0.7, 0.77, z + 0.0012, art.mark)
    m.turned((0.462, 0.98, z), [(0.012, 0.0), (0.011, 0.006), (0.0, 0.007)], 14, chrome, axis=(0, 0, 1))
    # The coins' cup, bright so that it is found.
    m.slab((0.272, 0.352, z - 0.002), (0.408, 0.462, z + 0.014), ink(206, 138, 72, stuff=Stuff.PLASTIC), 0.014, axis="z", steps=4,
           edge=0.006, rings=2, skip="lo")
    m.slab((0.292, 0.37, z + 0.012), (0.388, 0.428, z + 0.0148), black, 0.01, axis="z", steps=3, skip="lo")
    # Where the drink comes out: a wide dark mouth, a clear flap leaning in it.
    for x, s in ((px0, 1), (px1, -1)):
        quad_x(m, x, py0, py1, 0.34, z, black, s)
    quad_y(m, px0, px1, 0.34, z, py0, black)
    quad_y(m, px0, px1, 0.34, z, py1, black, up=-1)
    quad_z(m, px0, px1, py0, py1, 0.34, black)
    start = len(m.p)
    m.slab((px0 + 0.006, 0.0, -0.004), (px1 - 0.006, 0.15, 0.004), ink(64, 70, 78, stuff=Stuff.GLASS), 0.01, axis="z", steps=3,
           edge=0.002)
    m.slab((-0.2, 0.012, 0.003), (-0.06, 0.026, 0.01), shade(dark, 2.2), 0.005, axis="z", steps=2, edge=0.002, skip="lo")
    m.placed(start, Matrix.Translation((0, py0 + 0.012, z - 0.016)) @ Matrix.Rotation(-0.12, 4, "X"))
    for x0, x1, y0, y1 in ((px0 - 0.014, px1 + 0.014, py1, py1 + 0.014), (px0 - 0.014, px1 + 0.014, py0 - 0.014, py0),
                           (px0 - 0.014, px0, py0, py1), (px1, px1 + 0.014, py0, py1)):
        m.box((x0, y0, z - 0.008), (x1, y1, z + 0.006), dark, skip="-z", chamfer=0.004)
    # Air for what cools it, low down; two seals.
    slot = Mesh()
    slot.slab((-0.4, 0.0, 0.0), (0.4, 0.007, 0.0014), dark, 0.003, axis="z", steps=1, skip="lo")
    m.repeat(slot, [(0, 0.138 + i * 0.015, z, 0, 0, 1, 0.8) for i in range(4)])
    m.picture_z(-0.462, -0.398, 0.225, 0.289, z + 0.0012, art.mark)
    m.picture_z(0.3, 0.38, 0.225, 0.278, z + 0.0012, art.plate)
    m.picture([(0.5012, 1.5, 0.24), (0.5012, 1.5, 0.1), (0.5012, 1.6, 0.1), (0.5012, 1.6, 0.24)], art.plate, out=(1, 0, 0))
    m.picture([(-0.5012, 1.5, 0.1), (-0.5012, 1.5, 0.24), (-0.5012, 1.6, 0.24), (-0.5012, 1.6, 0.1)], art.plate, out=(-1, 0, 0))
    return m, dict(planes=FLOOR, reach=0.25, cool=1.0)


# ---- crates --------------------------------------------------------------------------------------------
CRATE = (0.62, 0.34, 0.7)


def tote(m, hull, lid):
    """The hull of a case that goes from store to stall: round corners, a waist, guards, a plate, a light."""
    w, h, d = CRATE
    dark = graphite
    m.slab((-w / 2 + 0.02, 0.0, -d / 2 + 0.02), (w / 2 - 0.02, 0.03, d / 2 - 0.02), dark, 0.05, steps=4, skip="lo hi")
    top = 0.262 if lid else 0.29
    m.slab((-w / 2 + 0.008, 0.024, -d / 2 + 0.008), (w / 2 - 0.008, top, d / 2 - 0.008), hull, 0.06, steps=5, edge=0.012, rings=2,
           rows=(0.4,), skip="" if lid else "hi")
    guard = Mesh()
    guard.slab((-0.05, 0.0, -0.05), (0.05, 0.1, 0.05), dark, 0.05, steps=4, edge=0.008)
    m.repeat(guard, [(sx * (w / 2 - 0.05), 0.05, sz * (d / 2 - 0.05), 0, 0, 1, 0.7) for sx in (-1, 1) for sz in (-1, 1)])
    for s in (1, -1):
        lo, hi = sorted((s * (d / 2 - 0.012), s * (d / 2 - 0.002)))
        side = "lo" if s > 0 else "hi"
        # A field pressed into the short side with a grip over it.
        m.slab((-0.2, 0.05, lo), (0.2, 0.2, hi), shade(hull, 0.82), 0.02, axis="z", steps=3, edge=0.004, skip=side)
        lo, hi = sorted((s * (d / 2 - 0.004), s * (d / 2 + 0.0005)))
        m.slab((-0.085, 0.15, lo), (0.085, 0.186, hi), black, 0.016, axis="z", steps=4, skip=side)
        a = -0.18 * s
        z = s * (d / 2 - 0.0008)
        m.picture([(a, 0.062, z), (a + 0.11 * s, 0.062, z), (a + 0.11 * s, 0.14, z), (a, 0.14, z)], art.carton, out=(0, 0, s))
    for s in (-1, 1):
        x = s * (w / 2 - 0.007)
        lo, hi = sorted((s * (w / 2 - 0.012), s * (w / 2 - 0.002)))
        side = "lo" if s > 0 else "hi"
        for z in (-0.13, 0.13):
            m.slab((lo, 0.05, z - 0.115), (hi, 0.2, z + 0.115), shade(hull, 0.82), 0.02, axis="x", steps=3, edge=0.004, skip=side)
        m.box((min(x, x + s * 0.003), 0.222, -0.16), (max(x, x + s * 0.003), 0.23, 0.16), line_cool, skip="-x" if s > 0 else "+x")


def crate(far):
    """A case with its lid shut, 0.62 x 0.34 x 0.7 m, about its middle: one stands on another."""
    m = Mesh()
    w, h, d = CRATE
    hull = painted(0.95, stuff=Stuff.PLASTIC)
    if far:
        m.box((-w / 2, 0, -d / 2), (w / 2, 0.265, d / 2), hull, skip="-y +y", chamfer=0.03)
        m.box((-w / 2, 0.275, -d / 2), (w / 2, h, d / 2), graphite, chamfer=0.03)
        for s in (-1, 1):
            m.box((min(s * w / 2, s * (w / 2 + 0.003)), 0.222, -0.16), (max(s * w / 2, s * (w / 2 + 0.003)), 0.232, 0.16), line_cool)
        return m, dict(planes=FLOOR, reach=0.25)
    tote(m, hull, True)
    # The lid: a dark seam, a rim, a field sunk in it where the next one's foot goes, latches.
    m.slab((-w / 2 + 0.014, 0.258, -d / 2 + 0.014), (w / 2 - 0.014, 0.276, d / 2 - 0.014), black, 0.05, steps=4, skip="lo hi")
    m.slab((-w / 2, 0.272, -d / 2), (w / 2, 0.334, d / 2), shade(graphite, 1.15), 0.065, steps=6, edge=0.012, rings=2)
    m.slab((-w / 2 + 0.045, 0.333, -d / 2 + 0.045), (w / 2 - 0.045, 0.34, d / 2 - 0.045), graphite, 0.045, steps=4, edge=0.004)
    m.picture([(-0.1, 0.3412, 0.1), (0.1, 0.3412, 0.1), (0.1, 0.3412, -0.1), (-0.1, 0.3412, -0.1)], art.mark, out=(0, 1, 0))
    latch = Mesh()
    latch.slab((-0.035, 0.0, -0.004), (0.035, 0.07, 0.01), chrome_dark, 0.01, axis="z", steps=3, edge=0.004, skip="lo")
    latch.slab((-0.02, 0.045, 0.009), (0.02, 0.056, 0.0115), black, 0.004, axis="z", steps=2, skip="lo")
    m.repeat(latch, [(x, 0.236, s * d / 2, 0 if s > 0 else math.pi, 0, 1, 0.9) for x in (-0.2, 0.2) for s in (-1, 1)])
    return m, dict(planes=FLOOR, reach=0.22)


def produce(far):
    """The same case open, fruit in it under the light that keeps it fresh."""
    m = Mesh()
    w, h, d = CRATE
    hull = shade(shell, 0.72)
    fruit = ink(178, 128, 84, stuff=Stuff.PLASTIC)
    if far:
        m.box((-w / 2, 0, -d / 2), (w / 2, h - 0.03, d / 2), hull, skip="-y +y", chamfer=0.03)
        m.sheet(lambda u, v: ((u - 0.5) * w * 0.94, h - 0.05 + 0.05 * math.sin(math.pi * u) * math.sin(math.pi * v),
                              (v - 0.5) * d * 0.94), 3, 3, lambda i, j: shade(fruit, 0.8 if (i + j) % 2 else 1.05),
                out=(0, 1, 0))
        return m, dict(planes=FLOOR, reach=0.25)
    for x in (-0.22, 0.22):
        for z in (-0.24, 0.0, 0.24):
            m.lamps.append(((x, 0.36, z), 0.42, 0.16))
    tote(m, hull, False)
    # A dark rim with a thread of light round its inside.
    for (nx, nz), long, away in (((0, 1), w, d / 2), ((0, -1), w, d / 2), ((1, 0), d, w / 2), ((-1, 0), d, w / 2)):
        start = len(m.p)
        half = long / 2 - 0.03
        m.box((-half, 0.284, -0.034), (half, 0.315, 0.0), shade(graphite, 1.15), chamfer=0.006, skip="-x +x")
        m.box((-half, 0.298, -0.0365), (half, 0.306, -0.033), line_cool, skip="+z -x +x")
        m.box((-half, 0.2, -0.03), (half, 0.29, -0.024), shade(hull, 0.6), skip="+z -y +y -x +x")
        turn = {(0, 1): 0, (0, -1): math.pi, (1, 0): math.pi / 2, (-1, 0): -math.pi / 2}[(nx, nz)]
        m.placed(start, Matrix.Rotation(turn, 4, "Y") @ Matrix.Translation((0, 0, away)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.slab((sx * (w / 2 - 0.034) - 0.034, 0.27, sz * (d / 2 - 0.034) - 0.034),
                   (sx * (w / 2 - 0.034) + 0.034, 0.322, sz * (d / 2 - 0.034) + 0.034), graphite, 0.03, steps=4, edge=0.006)
    quad_y(m, -w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.03, d / 2 - 0.03, 0.225, shade(fruit, 0.25))
    r = 0.044
    places = [[], []]
    for row in range(7):
        for col in range(6):
            x = -0.245 + col * 0.095 + (row % 2) * 0.03
            z = -0.285 + row * 0.095
            if abs(x) > 0.25:
                continue
            up = 0.256 + 0.014 * math.sin(row * 2.4 + col * 1.7)
            places[0 if z < 0.05 else 1].append((x, up, z, row * 1.9 + col, 0.5 * math.sin(col * 3 + row),
                                                 0.94 + 0.1 * math.sin(row + col * 5), 0.78))
    for x, z in ((-0.14, -0.14), (0.03, -0.05), (0.15, -0.02), (-0.07, 0.15), (-0.19, 0.14), (0.1, -0.19), (0.05, 0.21)):
        places[0 if z < 0.05 else 1].append((x, 0.315, z, x * 40, 0.4, 1.0, 0.98))
    for tone, stand in zip((fruit, ink(118, 128, 90, stuff=Stuff.PLASTIC)), places):
        ball = Mesh()
        ball.turned((0, 0, 0), [(0.0, -r * 0.94)] + [(r * math.sin(math.pi * i / 6), -r * 0.94 * math.cos(math.pi * i / 6))
                                                     for i in range(2, 6)] + [(0.004, r * 0.84)], 12, tone, smooth=80)
        ball.turned((0, r * 0.84, 0), [(0.006, 0.0), (0.005, 0.005), (0.0, 0.006)], 6, ink(84, 96, 58, stuff=Stuff.LEAF))
        m.repeat(ball, stand)
    return m, dict(planes=FLOOR, reach=0.22, cool=0.9)


makers = {"stool": stool, "table": table, "bin": bin_, "vending": vending, "crate": crate, "produce": produce}
