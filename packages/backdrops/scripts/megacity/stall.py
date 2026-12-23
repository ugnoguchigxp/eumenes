"""A market's noodle bar, 3.2 x 2.7 x 1.7 m: its foot at y = 0, its back at z = 0, open above its counter.
Pale and dark composite, lines of light, and an arm on a rail that does the cooking."""
import math

import art
from kit import art as art_corner
from kit import (Matrix, Mesh, Stuff, bent, black, chrome, chrome_dark, graphite, ink, lamp_light, line_cool,
                 line_warm, painted, shade, shell, steel_dark, warm_light)
from market import quad_x, quad_z

# Where the steam of the big pot begins.
STEAM = (0.78, 1.36, 0.27)
EAVE, BACK, REACH = 2.42, 2.6, 1.66
CHINA = ink(206, 206, 204, stuff=Stuff.GLASS)
DARK = shade(graphite, 0.75)


def slope(z):
    """How high the canopy is there."""
    return BACK + (EAVE - BACK) * z / REACH


def canopy(m, far):
    """A thin stiff roof with a line of light round its edge and a lit board along its front."""
    top = painted(0.95, 0.9, Stuff.PLASTIC)
    if far:
        m.face([(-1.6, slope(0), 0), (1.6, slope(0), 0), (1.6, slope(REACH), REACH), (-1.6, slope(REACH), REACH)], top, (0, 1, 0))
        m.face([(-1.6, slope(0) - 0.03, 0), (1.6, slope(0) - 0.03, 0), (1.6, slope(REACH) - 0.03, REACH),
                (-1.6, slope(REACH) - 0.03, REACH)], DARK, (0, -1, 0))
        quad_z(m, -1.6, 1.6, EAVE - 0.17, EAVE + 0.02, REACH + 0.02, DARK)
        for s in (-1, 1):
            m.picture_z(min(0, s * 1.55), max(0, s * 1.55), EAVE - 0.145, EAVE - 0.01, REACH + 0.026, art.fascia, 0.67)
        return
    # Five fields with a groove between, on dark ribs.
    for i in range(5):
        a = -1.6 + i * 0.64
        m.sheet(lambda u, v: (a + 0.006 + u * 0.628, slope(v * REACH) + 0.012, v * REACH), 1, 3, top, out=(0, 1, 0))
    m.sheet(lambda u, v: (-1.6 + u * 3.2, slope(v * REACH) - 0.022, v * REACH), 5, 3, shade(shell, 0.4),
            back=black, thick=0.028, out=(0, -1, 0))
    rib = Mesh()
    rib.beam((0, slope(0) - 0.045, 0.03), (0, slope(REACH) - 0.045, REACH - 0.02), 0.035, 0.045, DARK)
    m.repeat(rib, [(x, 0, 0, 0, 0, 1, 0.8) for x in (-1.28, -0.64, 0.0, 0.64, 1.28)])
    # The front board: a chamfered box, its marks in light, a line below it that falls on the counter.
    y = EAVE
    m.drawn([(y - 0.17, REACH - 0.02), (y - 0.16, REACH + 0.03), (y + 0.0, REACH + 0.042), (y + 0.03, REACH + 0.02),
             (y + 0.03, REACH - 0.04), (y - 0.15, REACH - 0.04)], -1.6, 1.6, DARK, smooth=20)
    for s in (-1, 1):
        a, b = (-1.57, -0.005) if s < 0 else (0.005, 1.57)
        m.picture([(a, y - 0.152, REACH + 0.0325), (b, y - 0.152, REACH + 0.0325), (b, y - 0.012, REACH + 0.043),
                   (a, y - 0.012, REACH + 0.043)], art.fascia, 0.67, out=(0, 0, 1))
    m.slab((-1.57, y - 0.18, REACH - 0.025), (1.57, y - 0.168, REACH + 0.01), line_warm, 0.004, axis="x", steps=1)
    for s in (-1, 1):
        m.face([(s * 1.602, slope(0) - 0.026, 0.0), (s * 1.602, slope(REACH) - 0.026, REACH), (s * 1.602, slope(REACH) + 0.014, REACH),
                (s * 1.602, slope(0) + 0.014, 0.0)], DARK, (s, 0, 0))
        m.beam((s * 1.606, slope(0.05) - 0.006, 0.05), (s * 1.606, slope(1.6) - 0.006, 1.6), 0.006, 0.01, line_cool)


def ring_lamp():
    """A thin hoop of light under a disc, on one wire; about its middle."""
    p = Mesh()
    p.tube([(0, 0.02, 0), (0, 0.4, 0)], 0.003, 4, black)
    p.turned((0, 0, 0), [(0.0, 0.006), (0.14, 0.006), (0.152, 0.012), (0.152, 0.02), (0.14, 0.026), (0.02, 0.028), (0.0, 0.05)],
             24, graphite, smooth=40)
    p.turned((0, 0, 0), [(0.09, 0.0), (0.142, 0.0), (0.146, 0.005)], 24, lamp_light, smooth=20)
    p.turned((0, 0, 0), [(0.0, 0.002), (0.088, 0.002)], 20, shade(graphite, 1.3))
    return p


def light_tube():
    """A tube of light 0.42 m high with marks round it, in a dark frame; about its middle."""
    p = Mesh()
    r = 0.085
    x, y, w, h = art.lantern
    low, high = [], []
    sides = 16
    for k in range(sides + 1):
        t = k / sides * math.tau
        n = (math.sin(t), 0, math.cos(t))
        # The marks are on its front and on its back.
        u = 2 * k / sides + 0.5
        across = u - math.floor(u)
        low.append((n, across))
    for k in range(sides):
        (na, ua), (nb, ub) = low[k], low[k + 1]
        if ub < ua:
            ub = 1.0
        ids = [p.vert((na[0] * r, -0.17, na[2] * r), na, art_corner(x + w * ua, y + h, 0.73)),
               p.vert((nb[0] * r, -0.17, nb[2] * r), nb, art_corner(x + w * ub, y + h, 0.73)),
               p.vert((nb[0] * r, 0.17, nb[2] * r), nb, art_corner(x + w * ub, y, 0.73)),
               p.vert((na[0] * r, 0.17, na[2] * r), na, art_corner(x + w * ua, y, 0.73))]
        p.quad_i(*ids)
    for y0, y1 in ((-0.21, -0.168), (0.168, 0.21)):
        p.turned((0, 0, 0), [(0.0, y0), (r * 0.8, y0), (r * 1.1, y0 + 0.012), (r * 1.1, y1 - 0.012), (r * 0.8, y1), (0.0, y1)], 16,
                 graphite, smooth=30)
    for k in range(3):
        t = k * math.tau / 3 + 1.05
        p.tube([(math.sin(t) * r * 1.07, -0.17, math.cos(t) * r * 1.07), (math.sin(t) * r * 1.07, 0.17, math.cos(t) * r * 1.07)],
               0.005, 5, graphite)
    p.tube([(0, 0.21, 0), (0, 0.33, 0)], 0.012, 6, graphite)
    return p


def bowl():
    """A bowl of soup with its sticks across, 0.2 m wide."""
    p = Mesh()
    p.turned((0, 0, 0), [(0.045, 0.0), (0.05, 0.01), (0.092, 0.05), (0.1, 0.08), (0.095, 0.082), (0.088, 0.066)], 22, CHINA,
             smooth=50)
    x, y, w, h = art.soup
    centre = p.vert((0, 0.068, 0), (0, 1, 0), art_corner(x + w / 2, y + h / 2, 0.0))
    rim = [p.vert((math.cos(t) * 0.09, 0.067, math.sin(t) * 0.09), (0, 1, 0),
                  art_corner(x + w * (0.5 + 0.47 * math.cos(t)), y + h * (0.5 + 0.47 * math.sin(t)), 0.0))
           for t in (math.tau * k / 14 for k in range(14))]
    for k in range(14):
        p.tri(centre, rim[k], rim[(k + 1) % 14], (0, 1, 0))
    for z in (0.012, 0.026):
        p.tube([(-0.12, 0.088, z), (0.13, 0.087, z + 0.012)], [0.0026, 0.0038], 5, black)
    return p


def pot():
    """A stock pot with soup in it, 0.34 m across and 0.36 m high, its double wall drawn in at the foot."""
    p = Mesh()
    r, h = 0.17, 0.36
    p.turned((0, 0, 0), [(r * 0.86, 0.0), (r * 0.9, h * 0.08), (r, h * 0.13), (r, h * 0.93), (r * 1.03, h * 0.955),
                         (r * 1.03, h * 0.985), (r * 0.95, h * 0.985), (r * 0.94, h * 0.84)], 24, chrome, smooth=46)
    p.turned((0, 0, 0), [(r * 1.004, h * 0.2), (r * 1.004, h * 0.22)], 24, line_warm)
    x, y, w, hh = art.soup
    centre = p.vert((0, h * 0.86, 0), (0, 1, 0), art_corner(x + w / 2, y + hh / 2, 0.0))
    rim = [p.vert((math.cos(t) * r * 0.945, h * 0.86, math.sin(t) * r * 0.945), (0, 1, 0),
                  art_corner(x + w * (0.5 + 0.48 * math.cos(t)), y + hh * (0.5 + 0.48 * math.sin(t)), 0.0))
           for t in (math.tau * k / 14 for k in range(14))]
    for k in range(14):
        p.tri(centre, rim[k], rim[(k + 1) % 14], (0, 1, 0))
    return p


def silo(tone):
    """A clear canister on the wall that gives out what is in it: 0.1 m across, 0.3 m high, from its foot."""
    p = Mesh()
    p.turned((0, 0, 0), [(0.0, 0.0), (0.02, 0.0), (0.024, 0.03), (0.05, 0.05)], 12, graphite, smooth=30)
    p.turned((0, 0, 0), [(0.05, 0.05), (0.05, 0.19)], 12, tone)
    p.turned((0, 0, 0), [(0.05, 0.19), (0.05, 0.26)], 12, ink(146, 190, 196, stuff=Stuff.GLASS))
    p.turned((0, 0, 0), [(0.053, 0.255), (0.053, 0.285), (0.045, 0.295), (0.0, 0.295)], 12, shade(shell, 0.7), smooth=30)
    p.slab((-0.012, 0.268, 0.05), (0.012, 0.274, 0.0555), line_cool, 0.002, axis="z", steps=1, skip="lo")
    return p


def arm(m):
    """The cook: a carriage on a rail over the stove, two limbs, a ladle in its hand over the pot."""
    white = shade(shell, 0.9)
    m.slab((-0.2, 2.26, 0.2), (1.44, 2.3, 0.28), steel_dark, 0.006, axis="x", steps=1)
    m.slab((0.3, 2.17, 0.16), (0.56, 2.27, 0.32), graphite, 0.03, steps=3, edge=0.012)
    m.slab((0.36, 2.2, 0.318), (0.5, 2.208, 0.324), line_cool, 0.003, axis="z", steps=1, skip="lo")
    shoulder, elbow, wrist = (0.43, 2.1, 0.24), (0.98, 1.92, 0.4), (0.84, 1.62, 0.3)
    m.turned((0.43, 2.05, 0.24), [(0.0, 0.0), (0.05, 0.0), (0.06, 0.02), (0.06, 0.1), (0.05, 0.13)], 18, white, smooth=40)
    for a, b, r0, r1 in ((shoulder, elbow, 0.042, 0.034), (elbow, wrist, 0.034, 0.024)):
        m.tube([a, [(p + q) / 2 for p, q in zip(a, b)], b], [r0, (r0 + r1) / 2, r1], 12, white)
    for at, r in ((elbow, 0.052), (wrist, 0.036)):
        m.turned((at[0], at[1], at[2] - r * 1.1), [(0.0, 0.0), (r * 0.86, 0.0), (r, r * 0.2), (r, r * 2.0), (r * 0.86, r * 2.2),
                                                  (0.0, r * 2.2)], 14, graphite, axis=(0, 0, 1), smooth=35)
        m.torus((at[0], at[1], at[2] + r * 1.12), r * 0.6, 0.004, 14, 3, line_cool)
    m.tube([wrist, (0.82, 1.5, 0.28)], 0.016, 10, graphite)
    m.tube([(0.82, 1.5, 0.28), (0.8, 1.3, 0.27)], 0.006, 6, chrome)


def plain(m):
    """From afar."""
    quad_z(m, -1.55, 1.55, 0.0, 2.58, 0.02, shade(graphite, 1.3)._replace(glow=0.07))
    for s in (-1, 1):
        for side, x in ((-s, 1.55), (s, 1.59)):
            quad_x(m, s * x, 0.0, 2.58, 0.0, 0.5, DARK, side)
        quad_z(m, min(s * 1.51, s * 1.59), max(s * 1.51, s * 1.59), 0.0, EAVE, 1.18, DARK)
        quad_x(m, s * 1.52, 0.0, 0.95, 0.78, 1.12, DARK, s)
    for i, x in enumerate((-0.86, -0.17, 0.52)):
        m.picture_z(x - 0.31, x + 0.31, 1.68, 2.16, 0.06, art.menus[i], 0.6)
    quad_z(m, -1.4, 0.2, 1.3, 1.5, 0.1, shell._replace(glow=0.2))
    m.turned((STEAM[0], 0.98, STEAM[2]), [(0.17, 0.0), (0.17, 0.36), (0.0, 0.36)], 6, chrome)
    m.box((-1.55, 0.96, 0.76), (1.55, 1.02, 1.24), shell)
    quad_z(m, -1.52, 1.52, 0.0, 0.96, 1.12, painted(0.6, 0.9))
    quad_z(m, -1.5, 1.5, 0.89, 0.93, 1.125, warm_light)
    for x in (-0.94, -0.02, 0.9):
        m.turned((x, 1.96, 1.3), [(0.0, 0.0), (0.15, 0.0), (0.0, 0.03)], 6, lamp_light)
    for x in (-1.36, 1.36):
        m.turned((x, 1.78, 1.52), [(0.085, 0.0), (0.085, 0.4)], 6, ink(214, 128, 112, glow=0.73))
    canopy(m, True)


def stall(far):
    m = Mesh()
    about = dict(planes=("floor",), reach=0.55, cool=0.5)
    if far:
        plain(m)
        return m, about
    for x in (-0.94, -0.02, 0.9):
        m.lamps.append(((x, 1.92, 1.26), 0.8, 0.75))
    for x in (-1.1, -0.4, 0.3, 1.0):
        m.lamps.append(((x, 1.56, 0.3), 0.34, 0.32))
    for x in (-1.36, 1.36):
        m.lamps.append(((x, 1.95, 1.36), 0.24, 0.5))
    # The back: broad pale fields between lines of light, steel behind the stove.
    quad_z(m, -1.55, 1.55, 0.0, 2.62, 0.014, black)
    for i in range(4):
        a = -1.55 + i * 0.775
        m.grid((a + 0.006, 1.6, 0.024), (0.763, 0, 0), (0, 0.98, 0), 3, 4, shade(shell, 0.3 if i % 2 else 0.34), (0, 0, 1))
    m.grid((-1.55, 0.9, 0.03), (3.1, 0, 0), (0, 0.67, 0), 8, 3, chrome_dark, (0, 0, 1))
    m.slab((-1.53, 1.574, 0.02), (1.53, 1.594, 0.05), line_warm, 0.006, axis="x", steps=2)
    for s in (-1, 1):
        m.grid((s * 1.55, 0.0, 0.02), (0, 0, 0.48), (0, 2.58, 0), 1, 6, shade(shell, 0.28), (-s, 0, 0))
        # Outside: two fields and a line of light between them, its number on the upper one.
        quad_x(m, s * 1.58, 0.0, 2.6, 0.0, 0.49, black, s)
        for y0, y1 in ((0.05, 1.18), (1.24, 2.56)):
            m.slab((min(s * 1.578, s * 1.592), y0, 0.012), (max(s * 1.578, s * 1.592), y1, 0.482), painted(0.72, 0.8, Stuff.PLASTIC),
                   0.03, axis="x", steps=3, edge=0.005, skip="lo" if s > 0 else "hi")
        m.box((min(s * 1.579, s * 1.586), 1.202, 0.04), (max(s * 1.579, s * 1.586), 1.216, 0.45), line_cool,
              skip="-x" if s > 0 else "+x")
        a, b = (0.1, 0.4) if s < 0 else (0.4, 0.1)
        m.picture([(s * 1.5935, 2.1, a), (s * 1.5935, 2.1, b), (s * 1.5935, 2.27, b), (s * 1.5935, 2.27, a)], art.number,
                  out=(s, 0, 0))
        m.box((s * 1.565 - 0.03, 0.0, 0.48), (s * 1.565 + 0.03, 2.58, 0.53), DARK, chamfer=0.012, skip="-y +y")
    # Three menus, thin screens that stand off the wall.
    for i, x in enumerate((-0.86, -0.17, 0.52)):
        m.slab((x - 0.316, 1.679, 0.055), (x + 0.316, 2.161, 0.068), DARK, 0.026, axis="z", steps=4, edge=0.004, skip="lo")
        m.picture_z(x - 0.304, x + 0.304, 1.691, 2.149, 0.0688, art.menus[i], 0.6)
        m.box((x - 0.05, 1.8, 0.02), (x + 0.05, 2.0, 0.056), black, skip="-z +z")
    # What goes into the bowls, in a row of canisters on a rail; bowls below them.
    m.slab((-1.48, 1.485, 0.024), (0.24, 1.515, 0.07), graphite, 0.008, axis="x", steps=2)
    for k, tone in enumerate((ink(134, 104, 78, stuff=Stuff.GLASS), ink(100, 116, 92, stuff=Stuff.GLASS),
                              ink(158, 152, 140, stuff=Stuff.GLASS))):
        m.repeat(silo(tone), [(-1.4 + (k + 3 * i) * 0.128, 1.24, 0.12, 0, 0, 1, 0.8) for i in range(5 if k < 1 else 4)])
    cup = Mesh()
    cup.turned((0, 0, 0), [(0.034, 0.0), (0.056, 0.05), (0.05, 0.051), (0.036, 0.012)], 14, CHINA, smooth=50)
    m.repeat(cup, [(x, 0.9 + 0.022 * k, 0.2, 0, 0, 1.2, 0.8) for x in (-1.36, -1.2, -1.04) for k in range(4)])
    # The counter at the back over smooth doors.
    m.slab((-1.53, 0.86, 0.03), (1.53, 0.9, 0.47), chrome, 0.012, axis="x", steps=3)
    quad_z(m, -1.53, 1.53, 0.0, 0.86, 0.42, DARK)
    # The stove is a plate of glass with rings that glow; its keys are light too.
    m.slab((0.46, 0.9, 0.08), (1.42, 0.92, 0.46), ink(24, 25, 32, stuff=Stuff.GLASS), 0.024, steps=3, edge=0.005, skip="lo")
    ring = Mesh()
    ring.turned((0, 0, 0), [(0.118, 0.0), (0.126, 0.0)], 28, ink(236, 150, 92, glow=1.0))
    ring.turned((0, 0, 0), [(0.06, 0.0), (0.064, 0.0)], 20, ink(236, 150, 92, glow=0.6))
    m.repeat(ring, [(1.2, 0.9206, 0.27, 0, 0, 1, 1), (STEAM[0], 0.9206, STEAM[2], 0, 0, 1.55, 1)])
    for i in range(5):
        m.box((0.94 + i * 0.045, 0.92, 0.43), (0.962 + i * 0.045, 0.9207, 0.438), line_cool, skip="-y -x +x -z +z")
    m.repeat(pot(), [(STEAM[0], 0.995 - 0.074, STEAM[2], 0, 0, 1.1, 0.95), (-0.4, 0.9, 0.25, 0.5, 0, 0.72, 0.9)])
    arm(m)
    # A steamer with a round window in its door.
    m.slab((-0.12, 0.9, 0.08), (0.36, 1.2, 0.42), shade(shell, 0.6), 0.035, axis="z", steps=4, edge=0.014, rings=2, skip="lo")
    m.turned((0.07, 1.05, 0.418), [(0.115, 0.0), (0.112, 0.012), (0.1, 0.014), (0.098, 0.006)], 20, graphite, axis=(0, 0, 1),
             smooth=30)
    m.disc((0.07, 1.05, 0.4245), 0.099, 20, ink(228, 170, 108, glow=0.47, stuff=Stuff.GLASS))
    m.slab((0.24, 1.0, 0.418), (0.32, 1.1, 0.4235), black, 0.01, axis="z", steps=2, skip="lo")
    m.slab((0.256, 1.07, 0.423), (0.304, 1.082, 0.4245), line_cool, 0.003, axis="z", steps=1, skip="lo")
    # The front counter: a pale slab with a round nose, a fluted face leaning in, light under its edge.
    m.drawn([(0.955, 0.76), (0.955, 1.215), (0.962, 1.236), (0.985, 1.248), (1.008, 1.236), (1.015, 1.215), (1.015, 0.76)],
            -1.56, 1.56, shade(shell, 0.62), smooth=50)
    m.grid((-1.55, 1.0156, 0.77), (3.1, 0, 0), (0, 0, 0.44), 10, 2, shade(shell, 0.62), (0, 1, 0))
    m.face([(-1.52, 0.1, 1.05), (1.52, 0.1, 1.05), (1.52, 0.955, 1.1), (-1.52, 0.955, 1.1)], black, (0, 0, 1))
    for s in (-1, 1):
        m.box((s * 1.53 - 0.016, 0.0, 0.79), (s * 1.53 + 0.016, 0.955, 1.13), DARK, chamfer=0.006, skip="-y +y")
    flute = Mesh()
    face = painted(0.85, 0.95, Stuff.PLASTIC)
    rows = (0.13, 0.4, 0.68, 0.885)
    lines = [[flute.vert((math.sin(a) * 0.029, y, 1.052 + (y - 0.1) * 0.0585 + math.cos(a) * 0.02), (math.sin(a), 0, math.cos(a)), face)
              for a in (-1.35 + 2.7 * k / 4 for k in range(5))] for y in rows]
    for low, high in zip(lines, lines[1:]):
        for k in range(4):
            flute.quad_i(low[k], low[k + 1], high[k + 1], high[k])
    m.repeat(flute, [(-1.47 + i * 0.06, 0, 0, 0, 0, 1, 0.9) for i in range(50)])
    m.box((-1.52, 0.0, 1.0), (1.52, 0.11, 1.07), DARK, skip="-z -y", chamfer=0.008)
    m.slab((-1.49, 0.9, 1.098), (1.49, 0.94, 1.128), warm_light._replace(glow=0.93), 0.008, axis="x", steps=2)
    m.slab((-1.49, 0.112, 1.06), (1.49, 0.122, 1.078), line_cool, 0.003, axis="x", steps=1)
    # A flat bar for the feet.
    m.slab((-1.5, 0.2, 1.19), (1.5, 0.216, 1.26), chrome_dark, 0.007, axis="x", steps=2, edge=0.004)
    holder = Mesh()
    holder.box((-0.02, -0.004, 0.0), (0.02, 0.012, 0.16), steel_dark, skip="-z +z", chamfer=0.003)
    m.repeat(holder, [(x, 0.2, 1.05, 0, 0, 1, 0.6) for x in (-1.4, -0.48, 0.44, 1.4)])
    m.repeat(bowl(), [(-1.02, 1.0155, 1.02, 0.4, 0, 1, 0.95), (-0.1, 1.0155, 1.04, -0.3, 0, 1, 0.95),
                      (0.98, 1.0155, 1.01, 2.8, 0, 1, 0.95)])
    # Sauces from a slim double tap, sticks in a steel cup, a screen to order at.
    tap = Mesh()
    for s, tone in ((-1, ink(120, 58, 48, stuff=Stuff.GLASS)), (1, ink(52, 44, 44, stuff=Stuff.GLASS))):
        tap.turned((s * 0.031, 0, 0), [(0.026, 0.0), (0.026, 0.02)], 14, graphite)
        tap.turned((s * 0.031, 0, 0), [(0.024, 0.02), (0.024, 0.125)], 14, tone)
        tap.turned((s * 0.031, 0, 0), [(0.026, 0.125), (0.026, 0.15), (0.02, 0.158), (0.0, 0.158)], 14, shell, smooth=40)
        tap.tube(bent([(s * 0.031, 0.15, 0.0), (s * 0.031, 0.18, 0.0), (s * 0.031, 0.17, 0.055)], 0.02, 3), 0.005, 6, chrome)
    m.repeat(tap, [(x, 1.0155, 0.86, 0, 0, 1, 0.9) for x in (-0.6, 0.46, 1.28)])
    sticks = Mesh()
    sticks.turned((0, 0, 0), [(0.032, 0.0), (0.034, 0.09), (0.03, 0.09), (0.029, 0.03)], 14, chrome_dark, smooth=40)
    for k in range(6):
        a = k * 2.4
        sticks.tube([(0.012 * math.cos(a), 0.015, 0.012 * math.sin(a)),
                     (0.026 * math.cos(a), 0.18 + 0.01 * (k % 3), 0.022 * math.sin(a))], 0.0032, 4, black, cap1=True)
    m.repeat(sticks, [(x, 1.0155, 0.87, x, 0, 1, 0.9) for x in (-0.76, 0.62)])
    start = len(m.p)
    m.slab((-0.15, 0.0, -0.005), (0.15, 0.2, 0.005), black, 0.016, axis="z", steps=3, edge=0.003)
    m.picture_z(-0.14, 0.14, 0.01, 0.19, 0.0058, art.till, 0.75)
    m.placed(start, Matrix.Translation((0.22, 1.05, 0.86)) @ Matrix.Rotation(-0.3, 4, "X"))
    m.turned((0.22, 1.0155, 0.85), [(0.05, 0.0), (0.048, 0.006), (0.012, 0.01), (0.01, 0.05)], 16, graphite, smooth=30)
    # Slim posts with a line of light, a beam between them.
    for s in (-1, 1):
        m.box((s * 1.545 - 0.03, 0.0, 1.14), (s * 1.545 + 0.03, 2.4, 1.2), DARK, skip="-y +y", chamfer=0.012)
        m.box((s * 1.545 - 0.005, 1.1, 1.198), (s * 1.545 + 0.005, 2.3, 1.203), line_cool, skip="-z")
        m.beam((s * 1.545, 2.0, 1.19), (s * 1.545, EAVE - 0.05, 1.6), 0.03, 0.03, DARK)
    m.box((-1.56, 2.4, 1.14), (1.56, 2.44, 1.2), DARK, skip="-x +x", chamfer=0.008)
    canopy(m, False)
    m.repeat(ring_lamp(), [(x, 1.98, 1.27, 0, 0, 1, 1) for x in (-0.94, -0.02, 0.9)])
    m.repeat(light_tube(), [(x, 2.0, 1.53, turn, 0, 1, 1) for x, turn in ((-1.38, 0.2), (1.38, -0.25))])
    return m, about


makers = {"stall": stall}
