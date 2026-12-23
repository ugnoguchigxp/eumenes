"""The models in the station's exhibition, each a metre or so large, on the rod of its stand (../../src/parts/ringtown/views.ts):
the station itself, a ship that brought its parts, and the buoy that looks at it. +z is towards who looks."""
import math

from kit import TAU, Mesh, Stuff, V, about, black, chrome, chrome_dark, graphite, ink, shade, steel, steel_light, warm_light

SHELL = ink(206, 208, 204, stuff=Stuff.PLASTIC)
SHELL_LOW = ink(158, 164, 166, stuff=Stuff.PLASTIC)
CLAY = ink(178, 118, 82, stuff=Stuff.PLASTIC)
FOIL = ink(176, 148, 96, stuff=Stuff.METAL)
CELL = ink(44, 58, 88, stuff=Stuff.GLASS)
PANE = ink(120, 160, 170, glow=0.4)


def ringmodel(far):
    """The ring on its spokes, tilted so that one looks into it, 1.6 m across."""
    m = Mesh()
    middle, tilt = V((0, 0.42, 0)), 0.44
    # Round the ring's own axis, which is upright until all of it is tilted.
    sides = 10 if far else 24
    rim = [(0.665, -0.075), (0.75, -0.085), (0.785, -0.045), (0.785, 0.045), (0.75, 0.085), (0.665, 0.075), (0.665, -0.075)]
    if far:
        m.turned(middle, [(0.665, -0.075), (0.785, -0.075), (0.785, 0.075), (0.665, 0.075), (0.665, -0.075)], sides, SHELL, smooth=20)
        m.turned(middle, [(0.1, -0.2), (0.1, 0.2), (0.0, 0.22)], 5, SHELL)
        m.beam(middle - V((0.68, 0, 0)), middle + V((0.68, 0, 0)), 0.05, 0.05, SHELL_LOW)
    else:
        m.turned(middle, rim, sides, [SHELL_LOW, SHELL, SHELL_LOW, SHELL, SHELL_LOW, PANE], smooth=20)
        for k in range(sides):
            t = TAU * (k + 0.5) / sides
            ray, side = V((math.cos(t), 0, math.sin(t))), V((-math.sin(t), 0, math.cos(t)))
            # Its rooms' windows outside, and the ribs over its glass within.
            if k % 4 != 3:
                m.face([middle + ray * 0.784 + side * a + V((0, h, 0)) for a, h in ((-0.066, -0.015), (0.066, -0.015), (0.066, 0.015), (-0.066, 0.015))], warm_light, ray)
            edge = TAU * k / sides
            out = V((math.cos(edge), 0, math.sin(edge)))
            along = V((-out.z, 0, out.x)) * 0.007
            m.face([middle + out * 0.655 + along * a + V((0, h, 0)) for a, h in ((-1, -0.075), (1, -0.075), (1, 0.075), (-1, 0.075))], SHELL_LOW, -out)
        for k in range(6):
            t = TAU * k / 6
            ray = V((math.cos(t), 0, math.sin(t)))
            m.tube([middle + ray * 0.08, middle + ray * 0.67], 0.02, 5, SHELL)
            m.tube([middle + ray * 0.33, middle + ray * 0.41], 0.031, 5, CLAY)
        # The axis: a drum with the port at its upper end, where a ship lies, and the plant at its lower.
        m.turned(middle, [(0.0, -0.3), (0.05, -0.3), (0.05, -0.2), (0.105, -0.16), (0.105, 0.14), (0.07, 0.19), (0.07, 0.25), (0.095, 0.26), (0.095, 0.3), (0.0, 0.3)], 10,
                 [chrome_dark, graphite, SHELL_LOW, SHELL, SHELL_LOW, CLAY, steel, steel_light, graphite], smooth=30)
        m.turned(middle, [(0.106, -0.04), (0.107, -0.01), (0.106, 0.02)], 10, warm_light)
        m.turned(middle, [(0.0, 0.31), (0.022, 0.31), (0.03, 0.36), (0.026, 0.44), (0.0, 0.48)], 8, [steel, SHELL, SHELL, CLAY], smooth=50)
        for s in (-1, 1):
            m.box((s * 0.2 - 0.13, 0.42 - 0.262, -0.05), (s * 0.2 + 0.13, 0.42 - 0.25, 0.05), CELL)
    m.placed(0, about(middle, V((1, 0, 0)), tilt))
    m.tube([(0, 0.0, 0), (0, 0.3, 0)], 0.018, 6, chrome_dark)
    return m, dict(reach=0.2)


def shipmodel(far):
    """It stands on its engines, 1.5 m high: a stage of clay red between white ones, four boosters at its foot."""
    m = Mesh()
    body = [(0.13, 0.1), (0.2, 0.16), (0.2, 0.56), (0.206, 0.56), (0.206, 0.64), (0.2, 0.64), (0.2, 0.98), (0.17, 1.03), (0.17, 1.17), (0.155, 1.27), (0.115, 1.38), (0.055, 1.46), (0.0, 1.49)]
    if far:
        m.turned((0, 0, 0), [(0.33, 0.0), (0.33, 0.6), (0.2, 0.66), (0.2, 0.98), (0.17, 1.17), (0.0, 1.49)], 8, SHELL, smooth=50)
        return m, dict(reach=0.3)
    m.turned((0, 0, 0), body, 16,
             [graphite, SHELL, chrome_dark, CLAY, chrome_dark, SHELL, SHELL_LOW, SHELL, SHELL, SHELL, SHELL, SHELL], smooth=36)
    m.tube([(0, 0.0, 0), (0, 0.12, 0)], 0.02, 6, chrome_dark)
    bell = Mesh()
    bell.turned((0, 0, 0), [(0.05, 0.0), (0.034, 0.05), (0.02, 0.09), (0.02, 0.12)], 9, steel, smooth=60)
    bell.turned((0, 0, 0), [(0.046, 0.002), (0.0, 0.06)], 9, black, inward=True)
    booster = Mesh()
    booster.turned((0, 0, 0), [(0.05, 0.1), (0.072, 0.13), (0.072, 0.3), (0.074, 0.3), (0.074, 0.34), (0.072, 0.34), (0.072, 0.62), (0.05, 0.72), (0.0, 0.79)], 10,
                   [graphite, SHELL_LOW, chrome_dark, CLAY, chrome_dark, SHELL_LOW, SHELL, SHELL], smooth=40)
    # What holds it to the ship, and the fin on its other side.
    booster.box((-0.014, 0.2, -0.09), (0.014, 0.24, -0.04), steel, skip="-z +z")
    booster.box((-0.014, 0.52, -0.09), (0.014, 0.56, -0.04), steel, skip="-z +z")
    booster.face([(0.006, 0.12, 0.07), (0.006, 0.05, 0.16), (0.006, 0.16, 0.16), (0.006, 0.34, 0.07)], CLAY, (1, 0, 0))
    booster.face([(-0.006, 0.12, 0.07), (-0.006, 0.05, 0.16), (-0.006, 0.16, 0.16), (-0.006, 0.34, 0.07)], CLAY, (-1, 0, 0))
    round_ = [(math.sin(t) * 0.28, math.cos(t) * 0.28, t) for t in (TAU * (k + 0.5) / 4 for k in range(4))]
    m.repeat(booster, [(x, 0, z, t, 0, 1.0, 1.0) for x, z, t in round_])
    m.repeat(bell, [(x, 0, z, t, 0, 1.0, 0.8) for x, z, t in round_] + [(math.sin(t) * 0.085, 0.0, math.cos(t) * 0.085, t, 0, 0.95, 0.6) for t in (0, TAU / 3, TAU * 2 / 3)])
    # Its windows, a hatch, and the lines its hull is put together along.
    pane = Mesh()
    pane.disc((0, 0, 0), 0.017, 8, warm_light)
    m.repeat(pane, [(math.sin(t) * 0.171, 1.1, math.cos(t) * 0.171, t, 0, 1.0, 1.0) for t in (TAU * k / 10 for k in range(10))])
    m.box((-0.045, 0.74, 0.17), (0.045, 0.88, 0.203), SHELL_LOW, skip="-z", chamfer=0.008)
    m.box((0.022, 0.8, 0.2), (0.03, 0.83, 0.21), black, skip="-z")
    return m, dict(reach=0.25)


def buoymodel(far):
    """Eight-sided in its foil, a wing of cells to either side, its eye to the front and its dish over it: 2 m wide."""
    m = Mesh()
    if far:
        m.box((-0.24, 0.12, -0.24), (0.24, 0.6, 0.24), FOIL)
        for s in (-1, 1):
            m.box((s * 0.68 - 0.32, 0.14, -0.012), (s * 0.68 + 0.32, 0.6, 0.012), CELL)
        m.turned((0, 0, 0), [(0.02, 0.6), (0.02, 0.94), (0.2, 1.04)], 6, SHELL)
        m.box((-0.02, 0.0, -0.02), (0.02, 0.12, 0.02), chrome_dark, skip="-y +y")
        return m, dict(reach=0.3)
    m.tube([(0, 0.0, 0), (0, 0.14, 0)], 0.02, 6, chrome_dark)
    m.turned((0, 0, 0), [(0.0, 0.1), (0.2, 0.1), (0.27, 0.16), (0.27, 0.3), (0.28, 0.3), (0.28, 0.34), (0.27, 0.34), (0.27, 0.56), (0.2, 0.62), (0.0, 0.62)], 8,
             [graphite, SHELL_LOW, FOIL, graphite, graphite, graphite, FOIL, SHELL_LOW, SHELL], smooth=10, turn=0.5)
    # The eye it takes the picture with.
    m.turned((0, 0.44, 0.24), [(0.105, 0.0), (0.105, 0.09), (0.085, 0.1), (0.07, 0.06), (0.0, 0.075)], 14, [SHELL, steel_light, black, CELL], axis=(0, 0, 1), smooth=30)
    m.box((-0.05, 0.19, 0.24), (0.05, 0.25, 0.262), PANE, skip="-z")
    wing = Mesh()
    wing.box((-0.33, -0.24, -0.012), (0.33, 0.24, 0.008), SHELL_LOW, skip="+z")
    wing.face([(-0.33, -0.24, 0.008), (0.33, -0.24, 0.008), (0.33, 0.24, 0.008), (-0.33, 0.24, 0.008)], SHELL_LOW, (0, 0, 1))
    for i in range(4):
        for j in range(3):
            x, y = -0.318 + i * 0.1605, -0.23 + j * 0.155
            wing.face([(x, y, 0.0105), (x + 0.151, y, 0.0105), (x + 0.151, y + 0.146, 0.0105), (x, y + 0.146, 0.0105)], shade(CELL, 0.85 + 0.3 * ((i * 2 + j) % 3) / 2), (0, 0, 1))
    m.repeat(wing, [(s * 0.69, 0.36, 0, 0, 0, 1.0, 1.0) for s in (-1, 1)])
    for s in (-1, 1):
        m.tube([(s * 0.24, 0.36, 0), (s * 0.37, 0.36, 0)], 0.022, 6, steel_light)
        for y in (0.2, 0.52):
            m.beam((s * 0.25, 0.36, 0), (s * 0.365, y, 0), 0.012, 0.012, steel)
    # The dish looks up and a little to the front, its horn held before it by three rods.
    start = len(m.p)
    m.turned((0, 0, 0), [(0.03, 0.0), (0.12, 0.025), (0.19, 0.075)], 14, SHELL_LOW, smooth=60)
    m.turned((0, 0, 0), [(0.0, 0.012), (0.115, 0.036), (0.19, 0.078)], 14, SHELL, smooth=60, inward=True)
    m.turned((0, 0, 0), [(0.02, 0.15), (0.026, 0.19), (0.0, 0.2)], 6, CLAY)
    for k in range(3):
        t = TAU * k / 3
        m.beam((math.sin(t) * 0.16, 0.06, math.cos(t) * 0.16), (0, 0.165, 0), 0.007, 0.007, steel)
    m.placed(start, about(V((0, 0, 0)), V((1, 0, 0)), 0.5))
    for i in range(start, len(m.p)):
        m.p[i] += V((0, 0.8, 0.0))
    m.tube([(0, 0.6, -0.02), (0, 0.8, 0)], 0.024, 6, chrome)
    # Its jets, at four corners.
    jet = Mesh()
    jet.turned((0, 0, 0), [(0.012, 0.0), (0.03, 0.05)], 7, steel, smooth=60)
    jet.turned((0, 0, 0), [(0.0, 0.01), (0.028, 0.05)], 7, black, inward=True)
    m.repeat(jet, [(sx * 0.17, 0.6, sz * 0.17, math.atan2(sx, sz), 0.6, 1.0, 1.0) for sx in (-1, 1) for sz in (-1, 1)])
    return m, dict(reach=0.25)


makers = {"ringmodel": ringmodel, "shipmodel": shipmodel, "buoymodel": buoymodel}
