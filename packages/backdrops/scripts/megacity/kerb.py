"""What stands along the kerb: the street lamp, bollard, switch cabinet, fence, planter, potted plant and
a loaded pallet. Their feet are at y = 0; all but the cabinet stand about their middles.
"""
import math

import art
from kit import (TAU, Matrix, Mesh, Stuff, V, bent, black, chrome, chrome_dark, graphite, ink, lamp_light, line_cool,
                 line_warm, painted, rubber, shade, shell, steel, steel_dark, steel_light, warm_light)
from market import FLOOR, quad_y, quad_z

EARTH = ink(58, 46, 40, stuff=Stuff.STONE)


# ---- the street lamp -----------------------------------------------------------------------------------
def lamp(far):
    """5.4 m high, its light 0.3 x 1.2 m at 5.24 m, from 0.5 to 1.7 m before the post."""
    m = Mesh()
    pole = painted(0.72, 0.9)
    head = painted(0.85, 0.9)
    if far:
        m.box((-0.17, 0.0, -0.17), (0.17, 0.55, 0.17), pole, skip="-y")
        m.picture_z(-0.17, 0.17, 0.34, 0.47, 0.174, art.hazard)
        m.tube([(0, 0.55, 0), (0, 5.08, 0)], [0.085, 0.058], 5, pole)
        m.tube([(0, 5.0, 0), (0, 5.29, 0.2), (0, 5.3, 0.5)], 0.05, 4, pole)
        m.box((-0.13, 2.1, 0.04), (0.13, 2.56, 0.21), painted(0.8), skip="-z")
        m.tube([(0, 5.08, 0), (0, 5.4, 0)], 0.035, 4, steel, cap1=True)
        m.box((-0.17, 5.25, 0.45), (0.17, 5.35, 1.95), head)
        quad_y(m, -0.15, 0.15, 0.5, 1.7, 5.24, lamp_light, up=-1)
        return m, dict(planes=FLOOR, reach=0.5)
    m.lamps.append(((0, 5.2, 0.9), 0.9, 0.9))
    # A cast foot with a hatch and a striped band, bolted down.
    m.slab((-0.21, 0.0, -0.21), (0.21, 0.035, 0.21), steel_dark, 0.03, steps=3, edge=0.008, skip="lo")
    m.slab((-0.165, 0.035, -0.165), (0.165, 0.56, 0.165), pole, 0.035, steps=4, edge=0.03, rings=3, skip="lo",
           rows=(0.12, 0.5))
    bolt = Mesh()
    bolt.turned((0, 0, 0), [(0.026, 0.0), (0.026, 0.004), (0.017, 0.004), (0.017, 0.016), (0.009, 0.02), (0.009, 0.03),
                            (0.0, 0.031)], 8, steel_light, smooth=40)
    m.repeat(bolt, [(x, 0.035, z, x, 0, 1, 0.8) for x in (-0.178, 0.178) for z in (-0.178, 0.178)])
    for turn in range(4):
        start = len(m.p)
        m.picture_z(-0.128, 0.128, 0.36, 0.47, 0.1662, art.hazard)
        if turn == 0:
            m.slab((-0.1, 0.075, 0.16), (0.1, 0.33, 0.172), shade(pole, 0.8), 0.018, axis="z", steps=3, edge=0.004,
                   skip="lo")
            m.turned((0.07, 0.2, 0.172), [(0.013, 0.0), (0.012, 0.004), (0.0, 0.005)], 12, chrome, axis=(0, 0, 1))
            m.picture_z(-0.07, 0.03, 0.17, 0.27, 0.1732, art.warning)
        m.placed(start, Matrix.Rotation(turn * math.pi / 2, 4, "Y"))
    # The post, with its collars.
    m.turned((0, 0, 0), [(0.12, 0.56), (0.105, 0.585), (0.092, 0.64), (0.086, 1.0), (0.072, 2.6), (0.056, 5.06)], 20, pole,
             smooth=50)
    collar = Mesh()
    collar.turned((0, 0, 0), [(0.082, -0.04), (0.098, -0.036), (0.098, 0.036), (0.082, 0.04)], 20, steel, smooth=30)
    collar.box((-0.018, -0.03, 0.09), (0.018, 0.03, 0.125), steel, skip="-z", chamfer=0.004)
    m.repeat(collar, [(0, y, 0, t, 0, k, 0.9) for y, t, k in ((1.05, 1.9, 1.04), (2.06, 0, 0.94), (2.6, 0, 0.9),
                                                             (3.45, 2.2, 0.83), (4.62, 0, 0.76))])
    # A torn bill and stickers at eye level.
    m.wrap((0, 0, 0), 0.0855, 1.32, 1.66, 8, art.bill, arc=0.42, from_=-0.35)
    m.wrap((0, 0, 0), 0.0875, 0.86, 0.98, 6, (128, 106, 28, 22), arc=0.3, from_=0.9)
    # The control box with its display, cable and gland.
    m.slab((-0.14, 2.08, 0.075), (0.14, 2.58, 0.23), head, 0.025, axis="z", steps=4, edge=0.012, skip="lo")
    m.slab((-0.11, 2.12, 0.226), (0.11, 2.4, 0.238), shade(head, 0.85), 0.014, axis="z", steps=3, edge=0.004, skip="lo")
    m.picture_z(-0.1, 0.1, 2.45, 2.53, 0.2312, art.display, 0.65)
    m.picture_z(-0.06, 0.06, 2.17, 2.29, 0.2392, art.mark)
    m.tube(bent([(0.09, 2.08, 0.14), (0.09, 1.92, 0.12), (0.098, 1.1, 0.0), (0.105, 0.58, 0.02)], 0.08, 4), 0.011, 7,
           rubber)
    m.turned((0.09, 2.055, 0.14), [(0.018, 0.0), (0.018, 0.03)], 8, black)
    # A round camera on its own arm.
    m.tube([(-0.05, 3.82, 0.04), (-0.17, 3.87, 0.17)], 0.014, 7, steel_dark)
    m.turned((-0.19, 3.76, 0.19), [(0.0, 0.0), (0.036, 0.009), (0.06, 0.035), (0.066, 0.062)], 16,
             ink(34, 34, 42, stuff=Stuff.GLASS), smooth=70)
    m.turned((-0.19, 3.76, 0.19), [(0.07, 0.056), (0.076, 0.07), (0.07, 0.11), (0.04, 0.128), (0.0, 0.13)], 16, head,
             smooth=50)
    # The arm sweeps out to the head; a brace under it.
    m.tube(bent([(0, 4.96, 0), (0, 5.3, 0.02), (0, 5.305, 0.62)], 0.3, 8), 0.047, 14, pole)
    m.tube(bent([(0, 4.6, 0.05), (0, 4.98, 0.3), (0, 5.27, 0.62)], 0.2, 5), 0.013, 7, steel)
    m.turned((0, 0, 0), [(0.056, 5.04), (0.05, 5.08), (0.03, 5.1), (0.026, 5.3), (0.045, 5.31), (0.05, 5.36), (0.03, 5.395),
                         (0.0, 5.4)], 14, steel, smooth=50)
    m.slab((-0.17, 5.252, 0.44), (0.17, 5.352, 1.95), head, 0.045, axis="z", steps=4, edge=0.044, rings=3)
    m.slab((-0.162, 5.236, 0.48), (0.162, 5.256, 1.72), steel_dark, 0.02, axis="y", steps=3, edge=0.004, skip="hi")
    quad_y(m, -0.15, 0.15, 0.5, 1.09, 5.2352, lamp_light, up=-1)
    quad_y(m, -0.15, 0.15, 1.11, 1.7, 5.2352, lamp_light, up=-1)
    fin = Mesh()
    fin.box((-0.11, 0.0, -0.009), (0.11, 0.032, 0.009), steel_dark, skip="-y", chamfer=0.004)
    m.repeat(fin, [(0, 5.35, 0.62 + i * 0.055, 0, 0, 1, 0.8) for i in range(9)])
    return m, dict(planes=FLOOR, reach=0.4)


# ---- the bollard ---------------------------------------------------------------------------------------
def bollard(far):
    """0.95 m high and 0.17 m across, cut off aslant, a ring of amber light let into it."""
    m = Mesh()
    body = painted(0.95, stuff=Stuff.PLASTIC)
    amber = ink(236, 184, 112, glow=1.0)
    if far:
        m.turned((0, 0, 0), [(0.085, 0.0), (0.085, 0.76)], 8, body)
        m.turned((0, 0, 0), [(0.08, 0.76), (0.08, 0.81)], 8, amber)
        m.turned((0, 0, 0), [(0.085, 0.81), (0.085, 0.93), (0.0, 0.95)], 8, body, smooth=30)
        return m, dict(planes=FLOOR, reach=0.25)
    for t in range(8):
        a = TAU * t / 8
        m.lamps.append(((math.cos(a) * 0.12, 0.785, math.sin(a) * 0.12), 0.42, 0.1))
        m.lamps.append(((math.cos(a) * 0.12, 0.03, math.sin(a) * 0.12), 0.16, 0.06))
    m.turned((0, 0, 0), [(0.125, 0.0), (0.125, 0.008), (0.116, 0.014), (0.09, 0.016)], 32, steel_dark, smooth=40)
    m.turned((0, 0, 0), [(0.078, 0.016), (0.078, 0.028)], 32, amber._replace(glow=0.8))
    m.turned((0, 0, 0), [(0.078, 0.028), (0.085, 0.034), (0.086, 0.05), (0.086, 0.3), (0.086, 0.75), (0.083, 0.76), (0.076, 0.762)],
             32, body, smooth=40)
    m.turned((0, 0, 0), [(0.077, 0.76), (0.0785, 0.768), (0.0785, 0.802), (0.077, 0.81)], 32, amber, smooth=60)
    m.turned((0, 0, 0), [(0.076, 0.808), (0.083, 0.81), (0.086, 0.82), (0.086, 0.915), (0.082, 0.935), (0.07, 0.945), (0.0, 0.95)],
             32, body, smooth=45)
    # A slot of light up its side, a plate, two bands that throw the light back.
    m.wrap((0, 0, 0), 0.0868, 0.36, 0.45, 6, art.plate, arc=0.22)
    for y in (0.62, 0.66):
        m.turned((0, 0, 0), [(0.0866, y), (0.0866, y + 0.018)], 32, ink(196, 190, 170, stuff=Stuff.STEEL))
    return m, dict(planes=FLOOR, reach=0.22)


# ---- the switch cabinet --------------------------------------------------------------------------------
def cabinet(far):
    """0.9 x 1.55 x 0.45 m: a smooth case with one door, its state in a column of light; its back to the wall."""
    m = Mesh()
    case = painted(1.0, stuff=Stuff.PLASTIC)
    if far:
        m.box((-0.45, 0.0, 0.0), (0.45, 1.55, 0.43), case, skip="-y", chamfer=0.03)
        quad_z(m, -0.36, 0.2, 0.62, 1.42, 0.434, shade(case, 0.8))
        quad_z(m, 0.3, 0.32, 0.5, 1.4, 0.436, line_cool)
        quad_z(m, -0.36, 0.36, 0.12, 0.4, 0.434, black)
        return m, dict(planes=("floor", "wall"), reach=0.35)
    for y in (0.6, 0.85, 1.1, 1.35):
        m.lamps.append(((0.33, y, 0.47), 0.3, 0.08))
    m.slab((-0.42, 0.0, 0.02), (0.42, 0.08, 0.39), graphite, 0.03, steps=3, skip="lo hi")
    m.slab((-0.45, 0.07, 0.0), (0.45, 1.55, 0.42), case, 0.06, steps=6, edge=0.022, rings=3, rows=(0.1, 0.35, 0.75))
    # The door, a hand's width narrower, its grip sunk in.
    m.slab((-0.375, 0.46, 0.412), (0.245, 1.46, 0.432), shade(case, 0.94), 0.045, axis="z", steps=5, edge=0.006, skip="lo")
    m.slab((0.17, 0.84, 0.43), (0.215, 1.08, 0.4335), black, 0.02, axis="z", steps=4, skip="lo")
    m.slab((0.176, 0.85, 0.43), (0.19, 1.07, 0.443), chrome_dark, 0.006, axis="z", steps=2, edge=0.003, skip="lo")
    # The column of light, a screen, plates.
    m.slab((0.3, 0.47, 0.414), (0.36, 1.45, 0.426), black, 0.02, axis="z", steps=4, edge=0.003, skip="lo")
    for i in range(12):
        tone = line_cool if i not in (7, 8) else line_warm
        m.box((0.314, 0.5 + i * 0.078, 0.425), (0.346, 0.556 + i * 0.078, 0.4285), shade(tone, 1.0, 0.93 if i < 9 else 0.27), skip="-z")
    m.slab((-0.32, 1.13, 0.43), (0.12, 1.39, 0.438), black, 0.026, axis="z", steps=4, edge=0.003, skip="lo")
    m.picture_z(-0.3, 0.1, 1.15, 1.37, 0.4388, art.till, 0.67)
    m.picture_z(-0.32, -0.16, 0.88, 1.04, 0.4332, art.warning)
    m.picture_z(-0.12, 0.06, 0.9, 1.02, 0.4332, art.plate)
    m.picture_z(-0.32, -0.02, 0.56, 0.76, 0.4332, art.number)
    # Air through a honeycomb of slots at its foot, fins down its sides.
    m.slab((-0.375, 0.13, 0.414), (0.36, 0.4, 0.424), graphite, 0.03, axis="z", steps=4, edge=0.004, skip="lo")
    slot = Mesh()
    slot.slab((-0.03, -0.008, 0.0), (0.03, 0.008, 0.0012), black, 0.008, axis="z", steps=3, skip="lo")
    m.repeat(slot, [(-0.31 + i * 0.078 + (j % 2) * 0.026, 0.165 + j * 0.034, 0.424, 0, 0, 1, 0.8) for j in range(7) for i in range(8)
                    if -0.31 + i * 0.078 + (j % 2) * 0.026 < 0.31])
    for s in (-1, 1):
        for i in range(7):
            z = 0.1 + i * 0.036
            m.box((min(s * 0.449, s * 0.462), 0.55, z), (max(s * 0.449, s * 0.462), 1.35, z + 0.012), graphite, chamfer=0.003,
                  skip="-x" if s > 0 else "+x")
    m.picture([(0.4512, 0.2, 0.36), (0.4512, 0.2, 0.06), (0.4512, 0.41, 0.06), (0.4512, 0.41, 0.36)], art.scrawl, out=(1, 0, 0))
    # Lines out of its top, back to the wall; a small beacon.
    for x, r in ((-0.3, 0.03), (-0.21, 0.018)):
        m.tube(bent([(x, 1.54, 0.16), (x, 1.72 - r, 0.16), (x, 1.72 - r, 0.0)], 0.07, 5), r, 12, graphite)
        m.turned((x, 1.548, 0.16), [(r + 0.014, 0.0), (r + 0.014, 0.018), (r, 0.022)], 14, steel_dark, smooth=30)
    m.turned((0.3, 1.55, 0.2), [(0.035, 0.0), (0.035, 0.012), (0.028, 0.014)], 16, graphite)
    m.turned((0.3, 1.55, 0.2), [(0.028, 0.012), (0.028, 0.04), (0.02, 0.05), (0.0, 0.052)], 16, line_warm, smooth=50)
    return m, dict(planes=("floor", "wall"), reach=0.3, cool=1.0)


# ---- the fence -----------------------------------------------------------------------------------------
def rail(far):
    """2 m of it from post to post: the post at x = -1 is its own, the one at x = 1 the next one's. The rail
    carries a thread of light under it."""
    m = Mesh()
    paint = painted(1.0, stuff=Stuff.PLASTIC)
    if far:
        m.box((-1.03, 0.0, -0.05), (-0.97, 1.0, 0.05), graphite, skip="-y")
        m.beam((-1, 1.02, 0), (1, 1.02, 0), 0.09, 0.05, paint)
        for y in (0.2, 0.44, 0.68):
            m.beam((-1, y, 0), (1, y, 0), 0.02, 0.03, graphite)
        for s in (-1, 1):
            m.face([(-1, 0.975, s * 0.03), (1, 0.975, s * 0.03), (1, 0.99, s * 0.046), (-1, 0.99, s * 0.046)], line_warm, (0, -0.4, s))
        return m, dict(planes=FLOOR, reach=0.2)
    for x in (-0.75, -0.25, 0.25, 0.75):
        m.lamps.append(((x, 0.95, 0.0), 0.34, 0.12))
    # A flat post, wider at its foot, its edges cut off.
    m.slab((-1.06, 0.0, -0.09), (-0.94, 0.012, 0.09), steel_dark, 0.012, steps=2, edge=0.004, skip="lo")
    outline = [(0.012, -0.075), (0.2, -0.048), (0.97, -0.034), (0.985, -0.02), (0.985, 0.02), (0.97, 0.034), (0.2, 0.048), (0.012, 0.075)]
    m.drawn(outline, -1.018, -0.982, graphite, smooth=20)
    for s in (-1, 1):
        m.box((min(-1 + s * 0.018, -1 + s * 0.0205), 0.24, -0.006), (max(-1 + s * 0.018, -1 + s * 0.0205), 0.9, 0.006), line_warm,
              skip="-x" if s > 0 else "+x")
    # The rail: a flat bar with a round back, the light in a groove under it.
    m.drawn([(0.984, -0.03), (0.992, -0.046), (1.01, -0.052), (1.03, -0.046), (1.044, -0.026), (1.048, 0.0), (1.044, 0.026),
             (1.03, 0.046), (1.01, 0.052), (0.992, 0.046), (0.984, 0.03)], -1.0, 1.0, paint, smooth=60, caps=False)
    m.drawn([(0.978, -0.012), (0.978, 0.012), (0.986, 0.014), (0.986, -0.014)], -0.97, 0.97, line_warm, smooth=20, caps=False)
    # Four thin bars, and a pane between the upper two with its stripes at one end.
    bar = Mesh()
    bar.drawn([(-0.012, -0.004), (0.0, -0.007), (0.012, -0.004), (0.012, 0.004), (0.0, 0.007), (-0.012, 0.004)], -0.982, 0.982,
              graphite, smooth=50, caps=False)
    m.repeat(bar, [(0, y, 0, 0, 0, 1, 0.9) for y in (0.16, 0.32, 0.48, 0.64, 0.8)])
    stay = Mesh()
    stay.box((-0.008, 0.14, -0.012), (0.008, 0.82, 0.012), graphite, chamfer=0.004)
    m.repeat(stay, [(x, 0, 0, 0, 0, 1, 0.9) for x in (-0.33, 0.33)])
    for s in (-1, 1):
        m.slab((-0.16, 0.5, min(0, s * 0.012)), (0.16, 0.62, max(0, s * 0.012)), graphite, 0.014, axis="z", steps=3, edge=0.003,
               skip="lo" if s > 0 else "hi")
        m.picture([(-0.15 * s, 0.51, s * 0.0132), (0.15 * s, 0.51, s * 0.0132), (0.15 * s, 0.61, s * 0.0132),
                   (-0.15 * s, 0.61, s * 0.0132)], art.hazard, out=(0, 0, s))
    return m, dict(planes=FLOOR, reach=0.2)


# ---- plants --------------------------------------------------------------------------------------------
def leaf(p, foot, tip, wide, paint, up=(0, 1, 0), droop=0.0):
    """A leaf folded along its middle, seen from both sides: from `foot` to `tip`."""
    a, b = V(foot), V(tip)
    along = b - a
    side = along.cross(V(up))
    if side.length < 1e-6:
        side = V((1, 0, 0))
    side = side.normalized() * wide / 2
    lift = side.cross(along).normalized() * wide * 0.16
    if lift.y < 0:
        lift = -lift
    low, high = a + along * 0.24, a + along * 0.66 - V((0, droop * 0.25, 0))
    b = b - V((0, droop, 0))
    n = side.cross(along).normalized()
    if n.y < 0:
        n = -n
    flank = side.normalized() * 0.4
    for sign in (1, -1):
        dim = paint if sign > 0 else shade(paint, 0.8)
        ids = [p.vert(a, n * sign, shade(dim, 0.68)), p.vert(low + side * 0.86 + lift, (n - flank) * sign, dim),
               p.vert(high + side * 0.8 + lift, (n - flank) * sign, dim), p.vert(b, n * sign, shade(dim, 1.12)),
               p.vert(high - side * 0.8 + lift, (n + flank) * sign, dim), p.vert(low - side * 0.86 + lift, (n + flank) * sign, dim),
               p.vert(low, n * sign, shade(dim, 0.74)), p.vert(high, n * sign, shade(dim, 0.86))]
        for t in ((0, 1, 6), (6, 1, 2), (6, 2, 7), (7, 2, 3), (0, 6, 5), (6, 7, 4), (6, 4, 5), (7, 3, 4)):
            p.tri(ids[t[0]], ids[t[1]], ids[t[2]], n * sign)


def twig(seed, leaves, long, wide, paint, spread=0.75):
    """A shoot 0.2 m long with its leaves round it, growing up from the middle."""
    p = Mesh()
    p.tube([(0, 0, 0), (0.008, 0.1, 0.004), (0.0, 0.2, 0.01)], [0.0045, 0.0035, 0.002], 4,
           ink(92, 78, 58, stuff=Stuff.WOOD_UP))
    for i in range(leaves):
        t = (i + 0.6) / leaves
        turn = i * 2.4 + seed
        size = long * (1.0 - 0.45 * t) * (0.85 + 0.3 * ((i * 7 + seed) % 5) / 5)
        out = spread * (1.05 - 0.5 * t)
        y = 0.03 + 0.17 * t
        tip = (math.cos(turn) * size * out, y + size * (0.35 + 0.65 * t), math.sin(turn) * size * out)
        tone = shade(paint, 0.72 + 0.5 * t + 0.12 * ((i * 3 + seed) % 3 - 1))
        leaf(p, (0.004, y, 0.004), tip, wide * (0.8 + 0.3 * ((i + seed) % 2)), tone)
    return p


GREEN = ink(108, 130, 78, stuff=Stuff.LEAF)
OLIVE = ink(128, 136, 88, stuff=Stuff.LEAF)


def heaped(random, count, box, low, dome):
    """Places for shoots over a rounded heap `box` metres long and deep: outer ones lean out and lie open."""
    places = []
    for i in range(count):
        u, v = random(), random()
        x, z = (u - 0.5) * box[0], (v - 0.5) * box[1]
        edge = max(abs(u - 0.5), abs(v - 0.5)) * 2
        y = low + dome * (1 - edge ** 3) * (0.35 + 0.65 * random())
        turn = random() * TAU
        size = 0.85 + random() * 0.55
        # (Its lean goes over its own x: turned so that it falls outwards.)
        out = math.atan2(x / box[0], z / box[1])
        places.append((x, y, z, out if edge > 0.5 else turn, 0.75 * edge ** 2, size,
                       0.35 + 0.65 * min(1.0, (y - low) / dome + 0.4 * edge)))
    return places


def rolling(seed):
    state = [seed]

    def next_():
        state[0] = (state[0] * 1103515245 + 12345) % 2147483648
        return state[0] / 2147483648
    return next_


def planter(far):
    """A trough of stone 1.6 m long, 0.5 m high and 0.55 m deep, with clipped shrubs up to 0.95 m."""
    m = Mesh()
    stone = ink(150, 144, 142, stuff=Stuff.STONE)
    if far:
        m.box((-0.8, 0.0, -0.275), (0.8, 0.5, 0.275), stone, skip="-y")
        for i in range(5):
            x = -0.62 + i * 0.31
            m.turned((x, 0.44, 0.02 * (i % 2)), [(0.17, 0.0), (0.21, 0.14), (0.19, 0.3), (0.1, 0.42 + 0.03 * (i % 3)),
                                                 (0.0, 0.44 + 0.03 * (i % 3))], 6, shade(GREEN, 0.75 + 0.12 * (i % 3)), smooth=80)
        return m, dict(planes=FLOOR, reach=0.35)
    m.slab((-0.76, 0.0, -0.235), (0.76, 0.05, 0.235), shade(stone, 0.45), 0.02, steps=2, skip="lo hi")
    m.slab((-0.8, 0.045, -0.275), (0.8, 0.44, 0.275), stone, 0.04, steps=5, edge=0.012, rings=2, rows=(0.3, 0.7), skip="hi")
    m.slab((-0.81, 0.436, -0.285), (0.81, 0.5, 0.285), shade(stone, 1.08), 0.045, steps=5, edge=0.012, rings=2, skip="hi")
    # The rim's top is a ring: the earth lies a little below it.
    outer, inner = [], []
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        outer.append((sx * 0.79, 0.5, sz * 0.265))
        inner.append((sx * 0.74, 0.5, sz * 0.215))
    for k in range(4):
        j = (k + 1) % 4
        m.face([outer[k], outer[j], inner[j], inner[k]], shade(stone, 1.08), (0, 1, 0))
        a, b = inner[k], inner[j]
        m.face([a, b, (b[0], 0.45, b[2]), (a[0], 0.45, a[2])], shade(stone, 0.6), (-(a[0] + b[0]), 0, -(a[2] + b[2])))
    quad_y(m, -0.74, 0.74, -0.215, 0.215, 0.455, EARTH)
    # A line of light under the rim, joints, a plate.
    for s in (-1, 1):
        m.box((-0.72, 0.414, min(s * 0.274, s * 0.281)), (0.72, 0.426, max(s * 0.274, s * 0.281)), warm_light._replace(glow=0.8),
              skip="-z" if s > 0 else "+z")
        m.lamps += [((x, 0.4, s * 0.31), 0.4, 0.09) for x in (-0.6, -0.3, 0.0, 0.3, 0.6)]
        for x in (-0.27, 0.27):
            m.box((x - 0.003, 0.06, min(s * 0.272, s * 0.2762)), (x + 0.003, 0.41, max(s * 0.272, s * 0.2762)),
                  shade(stone, 0.35), skip="-z" if s > 0 else "+z")
    m.picture_z(0.42, 0.6, 0.18, 0.3, 0.2762, art.plate)
    random = rolling(41)
    m.repeat(twig(1, 9, 0.115, 0.05, GREEN), heaped(random, 50, (1.42, 0.4), 0.42, 0.26))
    m.repeat(twig(2, 9, 0.105, 0.042, OLIVE), heaped(random, 28, (1.42, 0.42), 0.46, 0.27))
    # Long blades between them.
    tuft = Mesh()
    for i in range(7):
        t = i * 2.4
        far_ = 0.1 + 0.1 * ((i * 5) % 7) / 7
        leaf(tuft, (0.01 * math.cos(t), 0, 0.01 * math.sin(t)), (math.cos(t) * far_, 0.36 - 0.1 * far_ * 5 * (i % 2),
                                                             math.sin(t) * far_), 0.017, shade(OLIVE, 0.8 + 0.06 * (i % 5)), droop=0.05)
    m.repeat(tuft, [(x, 0.45, z, x * 7, 0, 1.0 + 0.2 * math.sin(x * 9), 0.8) for x, z in
                    ((-0.68, 0.12), (-0.45, -0.1), (-0.2, 0.15), (0.05, -0.12), (0.3, 0.14), (0.52, -0.08), (0.7, 0.1))])
    return m, dict(planes=FLOOR, reach=0.35)


def potted(far):
    """A smooth round tub 0.42 m across, a ring of light at its foot, with a leafy plant, 0.95 m high."""
    m = Mesh()
    tub = painted(1.0, stuff=Stuff.PLASTIC)
    if far:
        m.turned((0, 0, 0), [(0.19, 0.0), (0.205, 0.38), (0.0, 0.37)], 8, tub, smooth=30)
        for k in range(7):
            t = k * 2.4
            leaf(m, (0, 0.38, 0), (math.cos(t) * 0.33, 0.9 - 0.06 * (k % 3), math.sin(t) * 0.33), 0.2, shade(GREEN, 0.8 + 0.1 * (k % 3)))
        return m, dict(planes=FLOOR, reach=0.3)
    for k in range(6):
        t = TAU * k / 6
        m.lamps.append(((math.cos(t) * 0.23, 0.03, math.sin(t) * 0.23), 0.3, 0.08))
    m.turned((0, 0, 0), [(0.165, 0.0), (0.165, 0.016)], 36, graphite)
    m.turned((0, 0, 0), [(0.172, 0.014), (0.172, 0.03)], 36, line_warm)
    m.turned((0, 0, 0), [(0.165, 0.028), (0.18, 0.03), (0.19, 0.04), (0.198, 0.12), (0.206, 0.36), (0.204, 0.39), (0.198, 0.396),
                         (0.188, 0.394), (0.184, 0.37)], 36, tub, smooth=50)
    m.wrap((0, 0, 0), 0.2035, 0.2, 0.28, 6, art.plate, arc=0.1, from_=0.5)
    m.turned((0, 0, 0), [(0.186, 0.37), (0.1, 0.38), (0.0, 0.384)], 18, EARTH, smooth=60)
    stone = Mesh()
    stone.turned((0, 0, 0), [(0.0, 0.0), (0.014, 0.003), (0.016, 0.01), (0.009, 0.016), (0.0, 0.017)], 7,
                 ink(140, 136, 134, stuff=Stuff.STONE), smooth=70)
    m.repeat(stone, [(0.13 * math.cos(i * 2.4) * (0.5 + (i % 3) * 0.24), 0.378, 0.13 * math.sin(i * 2.4) * (0.5 + (i % 3) * 0.24), i, 0,
                      0.8 + 0.3 * (i % 3), 0.6) for i in range(13)])
    # Broad leaves on bent stalks, each a sheet with a fold and a droop.
    broad = Mesh()

    def blade(u, v):
        t = u
        wide = 0.082 * math.sin(math.pi * min(1, t * 0.94 + 0.06)) ** 0.75
        across = (v - 0.5) * 2
        out = 0.12 + 0.2 * t
        up = 0.3 + 0.1 * math.sin(t * 2.4) - 0.09 * t * t
        return (across * wide, up + abs(across) * 0.022 - 0.012 * abs(across) * t, out)

    broad.sheet(blade, 6, 4, lambda i, j: shade(GREEN, (0.62 if j == 2 else 0.95) * (0.85 + 0.25 * i / 6)),
                back=shade(GREEN, 0.7), thick=0.0012, out=(0, 1, 0.3))
    broad.tube([(0, 0, 0), (0, 0.16, 0.025), (0, 0.3, 0.12)], [0.006, 0.005, 0.0035], 6, shade(OLIVE, 0.75))
    places = []
    for i in range(17):
        ring = i / 17
        places.append((0.03 * math.cos(i * 2.4), 0.375, 0.03 * math.sin(i * 2.4), i * 2.4, 0.42 - 0.62 * ring,
                       0.86 + 0.52 * ring + 0.06 * math.sin(i * 5), 0.55 + 0.45 * ring))
    m.repeat(broad, places)
    return m, dict(planes=FLOOR, reach=0.3)


# ---- a loaded pallet ----------------------------------------------------------------------------------
def cargo(far):
    """Shipping cases and a tank on a dark moulded pallet, 1.05 x 1.15 x 0.85 m."""
    m = Mesh()
    big = painted(0.95, 0.0, Stuff.PLASTIC)._replace(rgb=shade(shell, 0.62).rgb)
    if far:
        m.box((-0.525, 0.0, -0.425), (0.525, 0.13, 0.425), graphite, skip="-y")
        m.box((-0.49, 0.14, -0.39), (0.12, 1.15, 0.39), big, skip="-y", chamfer=0.03)
        m.box((0.15, 0.14, -0.39), (0.49, 0.62, 0.39), shade(big, 0.6), skip="-y", chamfer=0.03)
        m.turned((0.32, 0.62, 0.0), [(0.14, 0.0), (0.14, 0.44), (0.0, 0.46)], 7, shade(shell, 0.72), smooth=50)
        m.picture_z(-0.42, -0.02, 0.7, 1.05, 0.394, art.carton)
        quad_z(m, -0.42, 0.06, 0.59, 0.6, 0.394, line_cool)
        return m, dict(planes=FLOOR, reach=0.4)
    # The pallet: nine feet, a deck with slots for the forks between them.
    foot = Mesh()
    foot.slab((-0.075, 0.0, -0.06), (0.075, 0.09, 0.06), graphite, 0.02, steps=3, edge=0.008, skip="hi")
    m.repeat(foot, [(x, 0, z, 0, 0, 1, 0.5) for x in (-0.44, 0.0, 0.44) for z in (-0.355, 0.0, 0.355)])
    m.slab((-0.525, 0.086, -0.425), (0.525, 0.128, 0.425), graphite, 0.035, steps=4, edge=0.008, rings=2)
    m.box((-0.4, 0.1, 0.4245), (0.4, 0.108, 0.428), line_warm, skip="-z")

    def case(lo, hi, tone, plate=True):
        """A case with a lid, bands round it, corners of rubber, a plate and a line of light."""
        w, h = hi[0] - lo[0], hi[1] - lo[1]
        seam = lo[1] + h * 0.72
        m.slab(lo, (hi[0], seam - 0.004, hi[2]), tone, 0.04, steps=4, edge=0.012, rings=2, skip="hi")
        m.slab((lo[0] + 0.008, seam - 0.006, lo[2] + 0.008), (hi[0] - 0.008, seam + 0.006, hi[2] - 0.008), black, 0.034, steps=4,
               skip="lo hi")
        m.slab((lo[0], seam + 0.004, lo[2]), hi, shade(tone, 0.9), 0.04, steps=4, edge=0.016, rings=3, skip="lo")
        for t in (0.24, 0.76):
            x = lo[0] + w * t
            m.box((x - 0.022, lo[1] + 0.02, hi[2] - 0.004), (x + 0.022, hi[1] - 0.02, hi[2] + 0.008), graphite, skip="-z", chamfer=0.005)
            m.box((x - 0.022, hi[1] - 0.006, lo[2] + 0.02), (x + 0.022, hi[1] + 0.006, hi[2] - 0.02), graphite, skip="-y", chamfer=0.005)
            m.slab((x - 0.028, seam - 0.035, hi[2] + 0.004), (x + 0.028, seam + 0.035, hi[2] + 0.018), chrome_dark, 0.01, axis="z",
                   steps=3, edge=0.004, skip="lo")
        if plate:
            x = lo[0] + w * 0.5
            half = min(w * 0.2, 0.12)
            y = lo[1] + h * 0.2
            m.picture_z(x - half * 0.9, x + half * 0.9, y, y + half * 1.62, hi[2] + 0.0012, art.carton)
        m.box((lo[0] + w * 0.32, seam + h * 0.1, hi[2] - 0.001), (lo[0] + w * 0.68, seam + h * 0.1 + 0.008, hi[2] + 0.0025), line_cool,
              skip="-z")
        for s, x in ((-1, lo[0]), (1, hi[0])):
            a, b = sorted((x - s * 0.004, x + s * 0.004))
            m.slab((a, lo[1] + h * 0.16, lo[2] + 0.1), (b, lo[1] + h * 0.56, hi[2] - 0.1), shade(tone, 0.8), 0.03, axis="x", steps=3,
                   edge=0.003, skip="lo" if s > 0 else "hi")

    case((-0.49, 0.132, -0.385), (0.12, 0.62, 0.385), big)
    case((-0.47, 0.63, -0.36), (0.1, 1.08, 0.36), shade(big, 0.72))
    case((0.15, 0.132, -0.385), (0.49, 0.6, 0.385), ink(74, 92, 104, stuff=Stuff.PLASTIC), False)
    # A tank with a band of light that tells how full it is, its valve under a cage.
    white = shade(shell, 0.72)
    m.turned((0.32, 0.602, 0.02), [(0.1, 0.0), (0.135, 0.012), (0.142, 0.04), (0.142, 0.17)], 26, white, smooth=45)
    m.turned((0.32, 0.602, 0.02), [(0.142, 0.17), (0.137, 0.174), (0.137, 0.196), (0.142, 0.2)], 26, line_cool)
    m.turned((0.32, 0.602, 0.02), [(0.142, 0.2), (0.142, 0.4), (0.134, 0.42), (0.118, 0.428), (0.118, 0.44), (0.134, 0.446), (0.134, 0.47),
                                   (0.12, 0.482), (0.0, 0.484)], 26, white, smooth=45)
    m.wrap((0.32, 0.602, 0.02), 0.1432, 0.23, 0.35, 7, art.warning, arc=0.14)
    m.tube(bent([(0.25, 1.08, 0.02), (0.25, 1.13, 0.02), (0.39, 1.13, 0.02), (0.39, 1.08, 0.02)], 0.03, 4), 0.009, 8, graphite)
    m.slab((-0.4, 1.082, -0.2), (-0.02, 1.15, 0.12), shade(graphite, 1.4), 0.03, steps=4, edge=0.012, rings=2, skip="lo")
    return m, dict(planes=FLOOR, reach=0.3)


makers = {"lamp": lamp, "bollard": bollard, "cabinet": cabinet, "rail": rail, "planter": planter, "potted": potted,
          "cargo": cargo}
