"""The props that stand on the ground: their feet at y = 0, the wall (or their back) at z = 0.

Each maker answers the shape and how it is to be weathered and shaded; `far` asks for the plain one.
"""
import math

from kit import (Mesh, V, black, brick, cool_light, cream, drip, ink, lamp_light, ochre, painted,
                 rubber, rust, sage, shade, steel, steel_dark, steel_light, teal, warm_light)

TAU = math.tau


def quad_z(m, x0, x1, y0, y1, z, paint):
    """A rectangle facing the front."""
    m.face([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], paint, (0, 0, 1))


def quad_y(m, x0, x1, z0, z1, y, paint, up=1):
    """A rectangle facing up (or down)."""
    m.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], paint, (0, up, 0))


def quad_x(m, x, y0, y1, z0, z1, paint, side):
    """A rectangle facing to one side."""
    m.face([(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)], paint, (side, 0, 0))


# ---- the street lamp ---------------------------------------------------------------------------------
def lamp_head(m, far):
    """Its hood over the light, drawn from the side and pushed across."""
    half = 0.17
    side = [(0.45, 5.243), (1.76, 5.243), (1.95, 5.285), (1.92, 5.33), (1.1, 5.37), (0.45, 5.34)]
    body = painted(0.8)
    for (za, ya), (zb, yb) in zip(side, side[1:] + side[:1]):
        out = (0, -(zb - za), yb - ya)
        m.face([(-half, ya, za), (half, ya, za), (half, yb, zb), (-half, yb, zb)], body, out)
    for x, s in ((-half, -1), (half, 1)):
        m.face([(x, y, z) for z, y in side], body if far else shade(body, 0.92), (s, 0, 0))
    # The light itself: 0.3 wide, 1.2 long, facing down.
    quad_y(m, -0.15, 0.15, 0.5, 1.7, 5.24, lamp_light, up=-1)


def lamp(far):
    m = Mesh()
    pole = painted(0.55, 0.8)
    if far:
        m.box((-0.17, 0.0, -0.17), (0.17, 0.55, 0.17), steel_dark, skip="-y")
        for side in ((0, 0, 1), (1, 0, 0), (-1, 0, 0)):
            sx, _, sz = side
            u = V((sz, 0, -sx)) * 0.172
            c = V((sx, 0, sz)) * 0.172
            m.face([c - u + V((0, 0.34, 0)), c + u + V((0, 0.34, 0)), c + u + V((0, 0.49, 0)),
                    c - u + V((0, 0.49, 0))], ochre, side)
        m.tube([(0, 0.55, 0), (0, 5.08, 0)], [0.085, 0.058], 4, pole, turn=0.5)
        m.tube([(0, 5.0, 0), (0, 5.29, 0.2), (0, 5.3, 0.5)], 0.05, 3, pole)
        m.box((-0.13, 2.1, 0.04), (0.13, 2.56, 0.21), painted(0.8), skip="-z")
        m.tube([(0, 5.08, 0), (0, 5.4, 0)], 0.035, 3, steel, cap1=True)
        lamp_head(m, True)
    else:
        # The box at its foot, a plate under it, and the yellow band.
        m.box((-0.17, 0.0, -0.17), (0.17, 0.05, 0.17), steel, skip="-y", chamfer=0.012)
        m.box((-0.15, 0.05, -0.15), (0.15, 0.55, 0.15), painted(0.45, 0.7), skip="-y",
              chamfer=0.022, wear=painted(0.75, 0.5))
        m.box((-0.158, 0.34, -0.158), (0.158, 0.49, 0.158), ochre, skip="-y +y", chamfer=0.022,
              wear=shade(ochre, 1.3))
        for x in (-0.09, 0.0, 0.09):
            m.face([(x - 0.028, 0.345, 0.161), (x, 0.345, 0.161), (x + 0.028, 0.485, 0.161),
                    (x, 0.485, 0.161)], black, (0, 0, 1))
        quad_z(m, -0.09, 0.09, 0.1, 0.29, 0.152, steel_dark)
        quad_z(m, 0.045, 0.065, 0.18, 0.22, 0.154, steel_light)
        for x in (-0.14, 0.14):
            for z in (-0.14, 0.14):
                m.disc((x, 0.052, z), 0.018, 5, steel_light, normal=(0, 1, 0))
        # The post.
        m.tube([(0, 0.55, 0), (0, 0.8, 0), (0, 2.6, 0), (0, 5.08, 0)], [0.092, 0.085, 0.072, 0.056],
               10, pole, cap1=True)
        for y, r in ((0.62, 0.115), (1.05, 0.102), (3.45, 0.085), (4.62, 0.078)):
            m.tube([(0, y - 0.035, 0), (0, y + 0.035, 0)], r, 10, steel, cap0=True, cap1=True)
        # The control box half way up, with its cable.
        m.box((-0.13, 2.1, 0.04), (0.13, 2.56, 0.21), painted(0.85), chamfer=0.018,
              wear=painted(1.0, 0.7))
        quad_z(m, -0.09, 0.09, 2.17, 2.4, 0.212, painted(0.62, 0.7))
        quad_z(m, -0.06, -0.02, 2.45, 2.49, 0.212, ink(110, 190, 150, glow=0.7))
        quad_z(m, 0.02, 0.06, 2.45, 2.49, 0.212, ink(214, 150, 80, glow=0.5))
        for y in (2.2, 2.45):
            m.box((-0.1, y, -0.1), (0.1, y + 0.04, 0.04), steel_dark, skip="+z")
        drip(m, 0.05, 2.17, 0.211, 0.1, 0.05, painted(0.85))
        m.tube([(0.08, 2.1, 0.1), (0.11, 1.8, 0.09), (0.085, 1.1, 0.045), (0.09, 0.55, 0.09)],
               0.016, 4, rubber)
        # The arm and its brace.
        m.tube([(0, 4.98, 0), (0, 5.15, 0.04), (0, 5.26, 0.15), (0, 5.3, 0.3), (0, 5.3, 0.5)],
               0.048, 8, pole)
        m.beam((0, 4.62, 0.05), (0, 5.27, 0.6), 0.028, 0.028, steel)
        m.tube([(0, 5.08, 0), (0, 5.31, 0)], 0.032, 6, steel_dark)
        m.tube([(0, 5.31, 0), (0, 5.4, 0)], 0.055, 8, steel, cap0=True, cap1=True)
        lamp_head(m, False)
        # Fins on the hood and the frame round the light.
        for z in (0.62, 0.74, 0.86):
            m.box((-0.12, 5.34, z), (0.12, 5.385, z + 0.035), steel_dark, skip="-y")
        for x in (-0.162, 0.15):
            quad_y(m, x, x + 0.012, 0.48, 1.72, 5.238, steel_dark, up=-1)
        for z in (0.48, 1.7):
            quad_y(m, -0.15, 0.15, z, z + 0.02, 5.238, steel_dark, up=-1)
        quad_y(m, -0.15, 0.15, 1.09, 1.11, 5.237, steel, up=-1)
    wear = dict(grime=0.45, grime_height=0.7, blotch=0.18)
    return m, wear, dict(planes=("floor",), reach=0.5)


# ---- the vending machine -------------------------------------------------------------------------------
def can(m, x, y, z, r, h, paint):
    glow = paint._replace(glow=0.22)
    m.lathe((x, y, z), [(r, 0.0), (r, h * 0.3), (r, h * 0.72), (r, h * 0.92), (r * 0.8, h)], 6,
            [glow, ink(196, 192, 184, glow=0.25), glow, steel_light._replace(glow=0.2)],
            top=steel_light._replace(glow=0.2), turn=0.5)


def bottle(m, x, y, z, r, h, paint):
    glow = paint._replace(glow=0.25)
    m.lathe((x, y, z), [(r, 0.0), (r, h * 0.55), (r * 0.42, h * 0.82), (r * 0.42, h)], 6,
            [glow, glow, ink(200, 196, 190, glow=0.3)], top=ochre, turn=0.5)


def vending(far):
    m = Mesh()
    case = painted(0.86)
    x, y0, y1, z1 = 0.515, 0.05, 1.85, 0.765
    wx0, wx1, wy0, wy1 = -0.455, 0.235, 0.66, 1.58
    back = ink(96, 122, 130, glow=0.3)
    drinks = (ink(150, 78, 72), ink(78, 118, 132), ink(168, 138, 80), ink(100, 124, 94),
              ink(124, 92, 128), ink(172, 166, 156))
    if far:
        m.box((-0.525, 0.0, 0.0), (0.525, y1, z1), case, skip="-z -y")
        f = z1 + 0.005
        quad_z(m, wx0, wx1, wy0, wy1, f, back)
        for j, y in enumerate((0.7, 1.0, 1.3)):
            for i in range(5):
                a = wx0 + 0.02 + i * 0.134
                quad_z(m, a, a + 0.1, y, y + 0.19, f + 0.004, drinks[(i + j * 2) % 6]._replace(glow=0.22))
        quad_z(m, -0.47, 0.47, 1.64, 1.81, f, cool_light)
        quad_z(m, 0.29, 0.47, 0.72, 1.56, f, steel_dark)
        quad_z(m, 0.32, 0.44, 1.34, 1.5, f + 0.004, ink(120, 190, 200, glow=0.6))
        quad_z(m, -0.4, 0.2, 0.22, 0.46, f, black)
        m.box((-0.47, 0.64, z1), (0.25, 0.68, 0.8), steel_light, skip="-z")
    else:
        front = z1
        m.box((-x, y0, 0.0), (x, y1, z1), case, skip="-z -y", open_="+z", chamfer=0.022,
              wear=painted(1.0, 0.7))
        # The front around the display window.
        for a, b, c, d in ((-0.493, 0.493, y0, 0.66), (-0.493, 0.493, 1.58, y1 - 0.022),
                           (-0.493, wx0, 0.66, 1.58), (wx1, 0.493, 0.66, 1.58)):
            quad_z(m, a, b, c, d, front, case)
        deep = 0.655
        quad_x(m, wx0, wy0, wy1, deep, front, steel_dark, 1)
        quad_x(m, wx1, wy0, wy1, deep, front, steel_dark, -1)
        quad_y(m, wx0, wx1, deep, front, wy1, cool_light._replace(glow=0.75), up=-1)
        quad_y(m, wx0, wx1, deep, front, wy0, steel_dark)
        m.grid((wx0, wy0, deep), (wx1 - wx0, 0, 0), (0, wy1 - wy0, 0), 1, 3,
               lambda i, j: back._replace(glow=(0.14, 0.2, 0.28, 0.44)[j]), (0, 0, 1))
        # Three shelves of cans and bottles.
        for j, y in enumerate((0.705, 1.005, 1.305)):
            m.box((wx0, y - 0.045, deep), (wx1, y, front - 0.005), steel_light, skip="-z -x +x")
            for i in range(5):
                cx = wx0 + 0.07 + i * 0.1375
                paint = drinks[(i + j * 2) % 6]
                if j == 2 or (j == 1 and i > 2):
                    bottle(m, cx, y, 0.71, 0.046, 0.235, paint)
                else:
                    can(m, cx, y, 0.71, 0.048, 0.17 if j == 0 else 0.19, paint)
                quad_z(m, cx - 0.032, cx + 0.032, y - 0.036, y - 0.012, front - 0.002,
                       ink(226, 190, 120, glow=0.75) if (i + j) % 4 else ink(120, 196, 170, glow=0.75))
        # Its frame.
        for lo, hi in (((wx0 - 0.03, wy1), (wx1 + 0.03, wy1 + 0.035)),
                       ((wx0 - 0.03, wy0 - 0.04), (wx1 + 0.03, wy0)),
                       ((wx0 - 0.03, wy0), (wx0, wy1)), ((wx1, wy0), (wx1 + 0.03, wy1))):
            m.box((lo[0], lo[1], front), (hi[0], hi[1], 0.79), steel_light, skip="-z")
        # The lit band on top: an abstract mark and bars, nothing to read.
        m.box((-0.47, 1.65, front), (0.47, 1.81, 0.793), steel_dark, skip="-z", chamfer=0.008)
        quad_z(m, -0.445, 0.445, 1.67, 1.79, 0.795, cool_light)
        m.disc((-0.34, 1.73, 0.797), 0.042, 8, ink(176, 112, 150, glow=0.8))
        for a, w in ((-0.25, 0.2), (-0.01, 0.09), (0.12, 0.15), (0.31, 0.05)):
            quad_z(m, a, a + w, 1.714, 1.746, 0.797, ink(64, 88, 108, glow=0.25))
        # The paying column.
        m.box((0.29, 0.72, front), (0.47, 1.56, 0.785), steel_dark, skip="-z", chamfer=0.008)
        quad_z(m, 0.315, 0.445, 1.34, 1.5, 0.787, ink(120, 190, 200, glow=0.65))
        for a, w in ((1.45, 0.09), (1.41, 0.06), (1.37, 0.075)):
            quad_z(m, 0.33, 0.33 + w, a, a + 0.018, 0.789, ink(220, 238, 236, glow=0.8))
        for i in range(3):
            for j in range(3):
                a, b = 0.33 + i * 0.04, 1.14 + j * 0.045
                quad_z(m, a, a + 0.026, b, b + 0.03, 0.787, steel_light)
        m.box((0.34, 1.0, 0.785), (0.42, 1.08, 0.8), steel_light, skip="-z")
        quad_z(m, 0.374, 0.386, 1.015, 1.065, 0.8005, black)
        quad_z(m, 0.32, 0.44, 0.89, 0.93, 0.787, black)
        quad_z(m, 0.33, 0.43, 0.77, 0.83, 0.787, ink(96, 176, 156, glow=0.5))
        # Where the drink comes out, and the lower panel.
        quad_z(m, -0.4, 0.18, 0.21, 0.44, front + 0.002, black)
        m.face([(-0.38, 0.42, front + 0.006), (0.16, 0.42, front + 0.006),
                (0.16, 0.27, front + 0.03), (-0.38, 0.27, front + 0.03)], ink(96, 102, 108),
               (0, 0.2, 1))
        for lo, hi in (((-0.42, 0.44), (0.2, 0.475)), ((-0.42, 0.175), (0.2, 0.21))):
            m.box((lo[0], lo[1], front), (hi[0], hi[1], 0.8), steel_light, skip="-z")
        quad_z(m, 0.27, 0.45, 0.14, 0.52, front + 0.002, painted(0.66, 0.8))
        for i in range(5):
            quad_z(m, -0.42, 0.45, 0.075 + i * 0.018, 0.084 + i * 0.018, front + 0.004, black) \
                if i < 3 else None
        for a, c in ((-0.493, 0.6), (-0.493, 0.57)):
            quad_z(m, a, -a, c, c + 0.016, front + 0.003, ochre)
        # Vents on both sides, and feet.
        for s in (-1, 1):
            quad_x(m, s * (x + 0.002), 0.16, 0.6, 0.12, 0.6, black, s)
            for i in range(6):
                y = 0.19 + i * 0.068
                m.face([(s * (x + 0.002), y + 0.045, 0.13), (s * (x + 0.002), y + 0.045, 0.59),
                        (s * 0.525, y, 0.59), (s * 0.525, y, 0.13)], painted(0.7), (s, 0.6, 0))
            for z in (0.04, 0.64):
                m.box((s * 0.46 - 0.04, 0.0, z), (s * 0.46 + 0.04, y0, z + 0.09), black,
                      skip="-y +y")
        for dx, length, w in ((-0.49, 0.5, 0.035), (0.265, 0.3, 0.025), (0.48, 0.55, 0.02)):
            drip(m, dx, 1.62, front, length, w, case)
    wear = dict(grime=0.5, grime_height=0.55, blotch=0.12)
    return m, wear, dict(planes=("floor",), reach=0.4)


# ---- the food stall --------------------------------------------------------------------------------------
def stool(m, x, z, far):
    seat = ink(150, 112, 80)
    if far:
        m.lathe((x, 0, z), [(0.165, 0.59), (0.17, 0.65)], 5, seat, top=seat)
        for sx in (-1, 1):
            m.face([(x + sx * 0.15, 0.0, z), (x + sx * 0.09, 0.59, z), (x + sx * 0.05, 0.59, z),
                    (x + sx * 0.11, 0.0, z)], steel_dark, (0, 0, 1))
        return
    m.lathe((x, 0, z), [(0.14, 0.575), (0.17, 0.595), (0.17, 0.63), (0.15, 0.65)], 10,
            [steel, seat, shade(seat, 1.25)], top=seat)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.beam((x + sx * 0.14, 0.0, z + sz * 0.14), (x + sx * 0.08, 0.58, z + sz * 0.08), 0.03,
                   0.03, steel_dark)
    ring = [(x + math.cos(TAU * k / 8 + math.pi / 8) * 0.165, 0.2,
             z + math.sin(TAU * k / 8 + math.pi / 8) * 0.165) for k in range(9)]
    m.tube(ring, 0.011, 3, steel)


def hanging_lamp(m, x, z, far):
    top, bottom = 2.12, 1.97
    shell = ink(128, 76, 62)
    if far:
        m.lathe((x, 0, z), [(0.14, bottom), (0.04, top)], 4, shell, turn=0.5)
        m.disc((x, bottom + 0.004, z), 0.13, 4, warm_light, normal=(0, -1, 0), turn=0.5)
        quad_z(m, x - 0.065, x + 0.065, bottom - 0.07, bottom + 0.005, z, warm_light)
        return
    m.tube([(x, top, z), (x, 2.44, z)], 0.008, 3, black)
    m.lathe((x, 0, z), [(0.15, bottom), (0.1, bottom + 0.09), (0.035, top)], 8, shell, top=steel_dark)
    m.lathe((x, 0, z), [(0.14, bottom + 0.006), (0.03, top - 0.02)], 8, ink(214, 170, 110, glow=0.35))
    m.lathe((x, 0, z), [(0.035, bottom - 0.075), (0.07, bottom - 0.035), (0.05, bottom + 0.02)], 8,
            lamp_light)
    m.disc((x, bottom - 0.075, z), 0.035, 8, lamp_light, normal=(0, -1, 0))


def pot(m, x, y, z, r, h, far):
    metal = ink(150, 146, 142)
    if far:
        m.lathe((x, y, z), [(r, 0.0), (r, h)], 5, metal, top=steel_dark)
        return
    m.lathe((x, y, z), [(r * 0.86, 0.0), (r, h * 0.1), (r, h * 0.92), (r * 1.08, h * 0.95),
                        (r * 1.08, h)], 10, metal)
    m.disc((x, y + h, z), r * 1.08, 10, metal, normal=(0, 1, 0), inner=r * 0.9)
    m.disc((x, y + h, z), r * 0.9, 10, ink(150, 96, 62), normal=(0, 1, 0))
    for s in (-1, 1):
        m.box((x + s * r * 1.05 - 0.03, y + h * 0.68, z - 0.025),
              (x + s * r * 1.05 + 0.03, y + h * 0.76, z + 0.025), black)


# Where the steam of the big pot begins.
STEAM = (0.78, 1.36, 0.27)


def stall(far):
    m = Mesh()
    cloth = painted(0.9)
    frame = steel_dark
    wood = ink(122, 98, 80)
    zinc = ink(160, 154, 146)
    wall_in = ink(112, 98, 90)
    strip = ink(238, 190, 106, glow=0.9)
    menu_back = ink(70, 62, 104, glow=0.45)
    # The back of the stall and its sides.
    if far:
        quad_z(m, -1.55, 1.55, 0.0, 2.55, 0.02, wall_in._replace(glow=0.08))
        for s in (-1, 1):
            quad_x(m, s * 1.55, 0.0, 2.55, 0.02, 0.45, frame, -s)
            quad_x(m, s * 1.57, 0.0, 2.55, 0.02, 0.45, frame, s)
            quad_z(m, min(s * 1.51, s * 1.6), max(s * 1.51, s * 1.6), 0.0, 2.55, 0.45, frame)
    else:
        m.grid((-1.55, 0.9, 0.02), (3.1, 0, 0), (0, 1.66, 0), 6, 3,
               lambda i, j: wall_in._replace(glow=(0.05, 0.14, 0.18, 0.06)[j]), (0, 0, 1))
        quad_z(m, -1.55, 1.55, 0.0, 0.9, 0.02, shade(wall_in, 0.6))
        for s in (-1, 1):
            quad_x(m, s * 1.55, 0.0, 2.56, 0.02, 0.45, shade(wall_in, 0.75), -s)
            quad_x(m, s * 1.57, 0.0, 2.56, 0.02, 0.45, frame, s)
            quad_z(m, min(s * 1.51, s * 1.6), max(s * 1.51, s * 1.6), 0.0, 2.56, 0.45, frame)
    # Three boards with a dish on each, lit; nothing to read.
    dishes = (ink(204, 128, 78), ink(140, 156, 92), ink(188, 96, 86))
    for i, x in enumerate((-0.82, -0.2, 0.42)):
        if far:
            quad_z(m, x - 0.27, x + 0.27, 1.72, 2.14, 0.06, menu_back)
            m.disc((x, 1.95, 0.065), 0.14, 5, dishes[i]._replace(glow=0.7))
            continue
        m.box((x - 0.29, 1.7, 0.02), (x + 0.29, 2.16, 0.07), frame, skip="-z")
        quad_z(m, x - 0.265, x + 0.265, 1.725, 2.135, 0.072, menu_back)
        m.disc((x, 1.95, 0.074), 0.15, 10, ink(214, 208, 196, glow=0.55))
        m.disc((x, 1.955, 0.076), 0.115, 8, dishes[i]._replace(glow=0.65))
        m.disc((x - 0.035, 1.975, 0.078), 0.04, 5, dishes[(i + 1) % 3]._replace(glow=0.7))
        m.disc((x + 0.045, 1.93, 0.078), 0.032, 5, ink(216, 180, 108, glow=0.7))
        for a, w, y in ((-0.22, 0.2, 1.76), (0.06, 0.12, 1.76)):
            quad_z(m, x + a, x + a + w, y, y + 0.022, 0.075, ink(214, 196, 232, glow=0.6))
    # The shelf with jars and boxes, and the counter at the back.
    jars = (ink(176, 122, 72), ink(104, 130, 112), ink(148, 82, 74), ink(184, 170, 144),
            ink(96, 112, 140))
    if far:
        m.box((-1.45, 1.42, 0.02), (1.2, 1.47, 0.28), wood, skip="-z")
        m.box((-1.5, 0.0, 0.02), (1.5, 0.9, 0.44), shade(zinc, 0.6), skip="-z -y -x +x")
        for i in range(5):
            x = -1.3 + i * 0.5
            quad_z(m, x, x + 0.22, 1.47, 1.63, 0.2, jars[i % 5]._replace(glow=0.12))
    else:
        m.box((-1.5, 1.42, 0.02), (1.2, 1.455, 0.28), wood, skip="-z")
        x = -1.38
        for i in range(13):
            w, h = (0.07, 0.05, 0.085, 0.055)[i % 4], (0.16, 0.22, 0.12, 0.19, 0.14)[i % 5]
            paint = jars[(i * 3) % 5]._replace(glow=0.14)
            if i % 4 == 2:
                m.box((x - w, 1.455, 0.06), (x + w, 1.455 + h, 0.22), paint, skip="-z -y")
            else:
                m.lathe((x, 1.455, 0.15), [(w, 0.0), (w, h * 0.8), (w * 0.6, h)], 6,
                        [paint, steel_light], top=steel_light)
            x += 0.195
        m.box((-1.53, 0.84, 0.02), (1.53, 0.9, 0.45), zinc, skip="-z -x +x", chamfer=0.01)
        quad_z(m, -1.5, 1.5, 0.0, 0.84, 0.42, shade(zinc, 0.45))
        # A thin lamp under the shelf, a rail with ladles.
        quad_y(m, -1.4, 1.1, 0.2, 0.26, 1.418, strip, up=-1)
        m.beam((-1.4, 1.35, 0.07), (-0.3, 1.35, 0.07), 0.015, 0.015, steel_light)
        for i, x in enumerate((-1.25, -1.05, -0.82, -0.6)):
            m.beam((x, 1.35, 0.09), (x, 1.14 - (i % 2) * 0.04, 0.09), 0.018, 0.012, steel_light,
                   up=(0, 0, 1))
            m.disc((x, 1.13 - (i % 2) * 0.04, 0.1), 0.045, 6, steel_light)
    # Stove, pots, and a kettle: steam comes off the big one.
    m.box((0.54, 0.9, 0.08), (1.02, 1.0, 0.44), black, skip="-z -y")
    if not far:
        for x in (0.62, 0.72, 0.82, 0.92):
            quad_z(m, x - 0.02, x + 0.02, 0.93, 0.965, 0.442, ink(236, 128, 70, glow=0.8))
    pot(m, STEAM[0], 1.0, STEAM[2], 0.17, STEAM[1] - 1.0, far)
    pot(m, -0.28, 0.9, 0.25, 0.19, 0.17, far)
    if not far:
        pot(m, 1.27, 0.9, 0.24, 0.12, 0.24, far)
        m.box((-1.4, 0.9, 0.1), (-0.85, 1.12, 0.38), ink(146, 140, 132), skip="-z -y", chamfer=0.012)
        quad_z(m, -1.35, -0.9, 0.95, 1.07, 0.382, ink(206, 150, 90, glow=0.35))
    # The front counter: open above, so one can look in.
    top_lo, top_hi = (-1.55, 0.95, 0.76), (1.55, 1.015, 1.22)
    if far:
        m.box(top_lo, top_hi, zinc)
        quad_z(m, -1.52, 1.52, 0.0, 0.95, 1.12, wood)
        quad_z(m, -1.5, 1.5, 0.88, 0.93, 1.125, strip)
        quad_z(m, -1.5, 1.5, 0.08, 0.12, 1.125, strip._replace(glow=0.6))
        for s in (-1, 1):
            quad_x(m, s * 1.52, 0.0, 0.95, 0.78, 1.12, wood, s)
            quad_x(m, s * 1.51, 0.0, 0.95, 0.78, 1.12, wood, -s)
    else:
        m.box(top_lo, top_hi, zinc, chamfer=0.016, wear=shade(zinc, 1.35))
        for s in (-1, 1):
            quad_x(m, s * 1.52, 0.0, 0.95, 0.8, 1.12, shade(wood, 0.8), s)
            quad_x(m, s * 1.51, 0.0, 0.95, 0.8, 1.12, shade(wood, 0.6), -s)
        # Three bays of panels between battens.
        for i in range(3):
            a = -1.52 + i * 1.0133
            m.grid((a, 0.0, 1.1), (1.0133, 0, 0), (0, 0.95, 0), 2, 2,
                   lambda u, v: shade(wood, (0.7, 0.95, 1.0)[v] * (1.0, 0.88, 1.06)[(u + i) % 3]),
                   (0, 0, 1))
            m.box((a + 0.1, 0.24, 1.1), (a + 0.91, 0.72, 1.125), painted(0.66, 0.65), skip="-z",
                  chamfer=0.01)
        for x in (-1.5, -0.507, 0.507, 1.5):
            m.box((x - 0.03, 0.0, 1.1), (x + 0.03, 0.95, 1.14), frame, skip="-z -y +y")
        # The strips of light under the top and above the floor.
        quad_z(m, -1.46, 1.46, 0.875, 0.92, 1.143, strip)
        quad_y(m, -1.46, 1.46, 1.11, 1.17, 0.945, strip, up=-1)
        quad_z(m, -1.46, 1.46, 0.085, 0.115, 1.143, strip._replace(glow=0.6))
        m.beam((-1.52, 0.17, 1.2), (1.52, 0.17, 1.2), 0.035, 0.035, steel_light, caps=True)
        # Bowls and bottles on it.
        for x in (-1.0, -0.14, 0.52, 1.12):
            m.lathe((x, 1.015, 1.0), [(0.045, 0.0), (0.09, 0.055)], 8, ink(188, 178, 162),
                    turn=0.5)
            m.disc((x, 1.07, 1.0), 0.09, 8, ink(170, 116, 68), normal=(0, 1, 0), turn=0.5)
        for x, c in ((-1.34, 0), (-1.24, 2), (0.82, 1), (1.36, 4)):
            m.lathe((x, 1.015, 0.9), [(0.035, 0.0), (0.035, 0.13), (0.015, 0.18), (0.015, 0.21)], 6,
                    jars[c], top=steel_dark)
        # A small till with a lit face.
        m.box((0.14, 1.015, 0.82), (0.36, 1.22, 0.9), frame, skip="-y", chamfer=0.01)
        quad_z(m, 0.17, 0.33, 1.06, 1.19, 0.902, ink(120, 190, 200, glow=0.6))
    for x in (-0.94, -0.02, 0.9):
        stool(m, x, 1.48, far)
    # Posts, the awning's beams, the awning itself and its hanging edge.
    eave_y, back_y, eave_z = 2.36, 2.68, 1.68
    for s in (-1, 1):
        if far:
            quad_z(m, s * 1.55 - 0.03, s * 1.55 + 0.03, 0.0, 2.38, 1.18, frame)
        else:
            m.box((s * 1.55 - 0.035, 0.0, 1.14), (s * 1.55 + 0.035, 2.4, 1.21), frame, skip="-y +y")
            m.beam((s * 1.55, 2.52, 0.03), (s * 1.55, eave_y - 0.03, 1.64), 0.05, 0.06, frame,
                   caps=True)
            m.beam((s * 1.55, 1.95, 1.17), (s * 1.55, 2.38, 0.78), 0.035, 0.035, steel)

    def slope(z):
        return back_y + (eave_y - back_y) * z / eave_z

    ribs = 8 if far else 16
    step = 3.2 / ribs
    for i in range(ribs):
        a, b = -1.6 + i * step, -1.6 + (i + 1) * step
        tone = cloth if i % 2 == 0 else painted(0.66, 0.85)
        lift = 0.0 if far else 0.022
        mid = (a + b) / 2
        profile = [(a, 0.0), (b, 0.0)] if far else [(a, 0.0), (mid, lift), (b, 0.0)]
        for (xa, ha), (xb, hb) in zip(profile, profile[1:]):
            m.face([(xa, slope(0) + ha, 0.0), (xb, slope(0) + hb, 0.0),
                    (xb, slope(eave_z) + hb, eave_z), (xa, slope(eave_z) + ha, eave_z)], tone,
                   (0, 1, 0.2))
            m.face([(xa, slope(0) + ha - 0.012, 0.0), (xb, slope(0) + hb - 0.012, 0.0),
                    (xb, slope(eave_z) + hb - 0.012, eave_z), (xa, slope(eave_z) + ha - 0.012, eave_z)],
                   shade(tone, 0.6), (0, -1, -0.2))
        # The flap: straight far off, scalloped near by.
        hang = slope(eave_z)
        if far:
            quad_z(m, a, b, hang - 0.2, hang + 0.004, eave_z + 0.02, shade(tone, 0.85))
        else:
            m.face([(a, hang + 0.006, eave_z), (mid, hang + lift + 0.006, eave_z),
                    (b, hang + 0.006, eave_z), (b, hang - 0.15, 1.7),
                    (mid, hang - (0.21 if i % 3 else 0.18), 1.7), (a, hang - 0.15, 1.7)],
                   shade(tone, 0.92), (0, 0.15, 1))
    # The sheet's two edges.
    for s in (-1, 1):
        quad = [(s * 1.6, slope(0) - 0.012, 0.0), (s * 1.6, slope(eave_z) - 0.012, eave_z),
                (s * 1.6, slope(eave_z), eave_z), (s * 1.6, slope(0), 0.0)]
        m.face(quad, shade(cloth, 0.7), (s, 0, 0))
    if not far:
        m.beam((-1.58, eave_y - 0.045, 1.62), (1.58, eave_y - 0.045, 1.62), 0.05, 0.05, frame,
               caps=True)
        m.beam((-1.56, 2.4, 1.18), (1.56, 2.4, 1.18), 0.05, 0.06, frame, caps=True)
        # A conduit and a vent above the back.
        m.tube([(1.45, 0.9, 0.06), (1.45, 2.32, 0.06), (1.3, 2.42, 0.06), (-1.45, 2.42, 0.06)],
               0.022, 4, steel)
        m.box((0.8, 2.18, 0.02), (1.22, 2.38, 0.18), steel, skip="-z", chamfer=0.012)
        for i in range(3):
            quad_z(m, 0.85, 1.17, 2.22 + i * 0.045, 2.242 + i * 0.045, 0.182, black)
    for x in (-0.94, -0.02, 0.9):
        hanging_lamp(m, x, 1.3, far)
    wear = dict(grime=0.45, grime_height=0.45, blotch=0.2)
    return m, wear, dict(planes=("floor",), reach=0.75)


# ---- the bin -----------------------------------------------------------------------------------------------
def bin_(far):
    m = Mesh()
    case = ink(72, 68, 78)
    lid = ink(182, 146, 76)
    if far:
        m.box((-0.33, 0.0, 0.02), (0.33, 0.82, 0.56), case, skip="-y +y")
        quad_z(m, -0.33, 0.33, 0.68, 0.76, 0.563, lid)
        for s in (-1, 1):
            quad_x(m, s * 0.333, 0.68, 0.76, 0.02, 0.56, lid, s)
        m.box((-0.35, 0.82, 0.0), (0.35, 0.98, 0.6), lid, skip="-y")
        m.box((-0.2, 0.98, 0.1), (0.2, 1.05, 0.46), shade(lid, 0.85), skip="-y")
        quad_z(m, -0.15, 0.15, 0.99, 1.035, 0.463, black)
    else:
        for x in (-0.27, 0.27):
            for z in (0.09, 0.49):
                m.box((x - 0.045, 0.0, z - 0.045), (x + 0.045, 0.06, z + 0.045), black, skip="-y")
        m.box((-0.32, 0.055, 0.03), (0.32, 0.83, 0.55), case, skip="+y", chamfer=0.028,
              wear=ink(116, 110, 112))
        # A yellow strap round it, ribs, a latch.
        m.box((-0.332, 0.69, 0.018), (0.332, 0.76, 0.562), lid, skip="-y", chamfer=0.012,
              wear=shade(lid, 1.3))
        for x in (-0.12, 0.04):
            m.box((x - 0.015, 0.12, 0.55), (x + 0.015, 0.64, 0.562), shade(case, 1.2), skip="-z")
        for s in (-1, 1):
            for z in (0.17, 0.41):
                m.box((s * 0.32 - 0.012, 0.13, z - 0.02), (s * 0.32 + 0.012, 0.64, z + 0.02),
                      shade(case, 1.2), skip="-x" if s > 0 else "+x")
            m.box((s * 0.335 - 0.014, 0.5, 0.22), (s * 0.335 + 0.014, 0.56, 0.36), steel,
                  chamfer=0.006)
        m.box((-0.25, 0.3, 0.55), (-0.19, 0.72, 0.575), lid, skip="-z", chamfer=0.008)
        m.box((-0.262, 0.42, 0.575), (-0.178, 0.5, 0.59), steel_dark, skip="-z")
        # A plate with slanted stripes: nothing to read, no mark of anyone's.
        quad_z(m, 0.07, 0.27, 0.34, 0.5, 0.552, steel)
        for x in (0.085, 0.145, 0.205):
            m.face([(x, 0.35, 0.554), (x + 0.025, 0.35, 0.554), (x + 0.055, 0.49, 0.554),
                    (x + 0.03, 0.49, 0.554)], cream, (0, 0, 1))
        # The lid: a thick rim, the hood with its slot.
        m.box((-0.35, 0.83, 0.0), (0.35, 0.93, 0.6), lid, skip="-y", chamfer=0.025,
              wear=ink(196, 184, 150))
        m.box((-0.3, 0.93, 0.05), (0.3, 0.975, 0.55), steel, skip="-y", chamfer=0.018,
              wear=steel_light)
        m.box((-0.215, 0.975, 0.11), (0.215, 1.05, 0.47), lid, skip="-y", chamfer=0.022,
              wear=ink(196, 184, 150))
        quad_z(m, -0.155, 0.155, 0.985, 1.028, 0.473, black)
        quad_y(m, -0.155, 0.155, 0.36, 0.43, 1.0515, black)
        for x in (-0.255, 0.255):
            for z in (0.09, 0.51):
                m.disc((x, 0.9765, z), 0.016, 5, steel_dark, normal=(0, 1, 0))
        # Scuffs and rust.
        for x, y, length, w in ((-0.29, 0.69, 0.3, 0.03), (0.25, 0.69, 0.2, 0.04),
                                (0.02, 0.69, 0.1, 0.05)):
            drip(m, x, y, 0.55, length, w, case)
        drip(m, -0.31, 0.9, 0.6, 0.06, 0.05, lid)
        drip(m, 0.22, 0.9, 0.6, 0.065, 0.08, lid)
    wear = dict(grime=0.45, grime_height=0.35, blotch=0.22)
    return m, wear, dict(planes=("floor",), reach=0.35)
