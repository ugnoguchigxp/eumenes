"""A stretch of stone balustrade and a panelled door."""
import math

from base import BRASS, DARK, FLOOR, IRON, STONE, WALL, rivet
from kit import TAU, Mesh, Stuff, V, painted, shade

BASE = [(0.0, -0.15), (0.0, 0.15), (0.095, 0.15), (0.14, 0.12), (0.14, -0.12), (0.095, -0.15)]
COPING = [(0.84, -0.12), (0.84, 0.12), (0.89, 0.16), (0.975, 0.16), (1.0, 0.14), (1.0, -0.14), (0.975, -0.16), (0.89, -0.16)]
VASE = [(0.052, 0.17), (0.032, 0.195), (0.048, 0.22), (0.082, 0.3), (0.085, 0.36), (0.07, 0.43), (0.04, 0.54),
        (0.03, 0.66), (0.032, 0.72), (0.05, 0.75), (0.036, 0.775), (0.055, 0.81)]


def balustrade(far):
    """2.00 x 1.00 x 0.32 m, laid end to end along x: half a pier at each end, seven vases between."""
    m = Mesh()
    stone = STONE
    # (Cut into lengths: the plainer shape then has flat cuts to give up, and keeps both ends.)
    lengths = 1 if far else 8
    for profile, tone, bend in ((BASE, shade(stone, 0.9), 25), (COPING, shade(stone, 1.08), 40)):
        for i in range(lengths):
            m.drawn(profile, -1.0 + 2.0 * i / lengths, -1.0 + 2.0 * (i + 1) / lengths, tone, smooth=bend, caps=False)
        for s in (-1, 1):
            m.face([(s * 1.0, y, z) for y, z in profile], tone, (s, 0, 0))
    for s in (-1, 1):
        a, b = sorted((s * 1.0, s * 0.905))
        m.box((a, 0.14, -0.11), (b, 0.84, 0.11), stone, skip="-y +y")
    pitch = 1.81 / 7
    if far:
        for i in range(7):
            x = -0.905 + pitch * (i + 0.5)
            m.turned((x, 0, 0), [(0.05, 0.14), (0.085, 0.35), (0.032, 0.66), (0.055, 0.84)], 4, stone, turn=0.5, smooth=20)
        return m, dict(planes=FLOOR, reach=0.3, ends=(0, 2.0))
    # A four-sided boss on the face of each half pier.
    for s in (-1, 1):
        for z in (-1, 1):
            apex = (s * 0.953, 0.49, z * 0.128)
            corners = [(s * 0.988, 0.49, z * 0.11), (s * 0.953, 0.62, z * 0.11), (s * 0.918, 0.49, z * 0.11),
                       (s * 0.953, 0.36, z * 0.11)]
            for i in range(4):
                m.face([corners[i], corners[(i + 1) % 4], apex], shade(stone, 1.12), (0, 0, z))
    vase = Mesh()
    vase.turned((0, 0, 0), VASE, 12, stone, smooth=50)
    vase.box((-0.07, 0.14, -0.07), (0.07, 0.17, 0.07), shade(stone, 1.05), chamfer=0.006, skip="-y")
    vase.box((-0.064, 0.81, -0.064), (0.064, 0.84, 0.064), shade(stone, 1.05), chamfer=0.006, skip="+y")
    m.repeat(vase, [(-0.905 + pitch * (i + 0.5), 0, 0, 0, 0, 1, 0.75) for i in range(7)])
    return m, dict(planes=FLOOR, reach=0.3, ends=(0, 2.0))


def entrance(far):
    """A panelled door in a stone surround, 1.00 x 2.30 x 0.14 m, its back to the wall. The wood takes the
    placer's paint."""
    m = Mesh()
    rail, field, mould = painted(0.9), painted(0.8), painted(0.62)
    stone = STONE
    # The surround: jambs, lintel and step.
    for s in (-1, 1):
        a, b = sorted((s * 0.42, s * 0.495))
        m.box((a, 0.05, 0.0), (b, 2.18, 0.1), stone, chamfer=0.0 if far else 0.012, skip="-z -y +y")
    m.box((-0.5, 2.18, 0.0), (0.5, 2.3, 0.11), shade(stone, 1.05), chamfer=0.0 if far else 0.014, skip="-z")
    m.box((-0.5, 0.0, 0.0), (0.5, 0.05, 0.14), shade(stone, 0.85), chamfer=0.0 if far else 0.008, skip="-z -y")

    def flat(x0, x1, y0, y1, z, paint):
        m.face([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], paint, (0, 0, 1))

    rows = ((0.36, 0.93), (1.14, 1.68), (1.8, 2.06))
    columns = ((-0.31, -0.055), (0.055, 0.31))
    if far:
        flat(-0.42, 0.42, 0.05, 2.18, 0.05, rail)
        for y0, y1 in rows[:2]:
            for x0, x1 in columns:
                flat(x0, x1, y0, y1, 0.053, mould)
        flat(-0.39, 0.39, 0.08, 0.28, 0.056, BRASS)
        return m, dict(planes=WALL, reach=0.035)
    m.box((-0.33, 2.21, 0.1), (-0.1, 2.27, 0.118), shade(stone, 0.92), chamfer=0.006, skip="-z")
    m.box((0.1, 2.21, 0.1), (0.33, 2.27, 0.118), shade(stone, 0.92), chamfer=0.006, skip="-z")
    m.face([(-0.075, 2.18, 0.128), (0.075, 2.18, 0.128), (0.1, 2.3, 0.128), (-0.1, 2.3, 0.128)], shade(stone, 1.15), (0, 0, 1))
    for points, out in (([(-0.075, 2.18), (-0.1, 2.3)], (-1, 0, 0)), ([(0.075, 2.18), (0.1, 2.3)], (1, 0, 0)),
                        ([(-0.075, 2.18), (0.075, 2.18)], (0, -1, 0))):
        (xa, ya), (xb, yb) = points
        m.face([(xa, ya, 0.11), (xb, yb, 0.11), (xb, yb, 0.128), (xa, ya, 0.128)], stone, out)
    # The leaf: a sunk ground, stiles and rails over it, a raised field in each opening.
    flat(-0.42, 0.42, 0.05, 2.18, 0.036, mould)
    stiles = ((-0.42, -0.31), (-0.055, 0.055), (0.31, 0.42))
    for x0, x1 in stiles:
        m.box((x0, 0.05, 0.036), (x1, 2.18, 0.062), rail, skip="-z -y +y", chamfer=0.004)
    for y0, y1 in ((0.05, 0.36), (0.93, 1.14), (1.68, 1.8), (2.06, 2.18)):
        for x0, x1 in columns:
            m.box((x0, y0, 0.036), (x1, y1, 0.0615), rail, skip="-z -x +x", chamfer=0.003)
    for y0, y1 in rows:
        for x0, x1 in columns:
            # A sloped moulding round the opening.
            outer = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            inner = [(x0 + 0.026, y0 + 0.026), (x1 - 0.026, y0 + 0.026), (x1 - 0.026, y1 - 0.026), (x0 + 0.026, y1 - 0.026)]
            for k, tone in zip(range(4), (1.3, 0.9, 0.75, 1.1)):
                j = (k + 1) % 4
                m.face([(*outer[k], 0.06), (*outer[j], 0.06), (*inner[j], 0.04), (*inner[k], 0.04)],
                       painted(min(1.0, 0.72 * tone)), (0, 0, 1))
            m.box((x0 + 0.045, y0 + 0.045, 0.036), (x1 - 0.045, y1 - 0.045, 0.058), field, chamfer=0.018, skip="-z")
    # Brass: the kick plate, knob and lock, knocker, the flap for letters.
    m.box((-0.395, 0.085, 0.06), (0.395, 0.28, 0.068), BRASS, chamfer=0.003, skip="-z")
    stud = rivet(0.008, BRASS)
    m.repeat(stud, [(x, y, 0.068, 0, 0, 1, 1.0) for x in (-0.365, -0.183, 0.0, 0.183, 0.365) for y in (0.11, 0.255)])
    x = 0.362
    m.turned((x, 1.035, 0.062), [(0.038, 0.0), (0.034, 0.008), (0.014, 0.014), (0.012, 0.038), (0.03, 0.048), (0.036, 0.06),
                                 (0.028, 0.072), (0.0, 0.078)], 14, BRASS, axis=(0, 0, 1), smooth=50)
    m.turned((x, 0.95, 0.062), [(0.022, 0.0), (0.018, 0.008), (0.0, 0.01)], 10, BRASS, axis=(0, 0, 1), smooth=30)
    flat(x - 0.004, x + 0.004, 0.938, 0.96, 0.0725, DARK)
    m.turned((0, 1.48, 0.06), [(0.055, 0.0), (0.05, 0.01), (0.034, 0.012), (0.03, 0.02), (0.0, 0.024)], 14, BRASS,
             axis=(0, 0, 1), smooth=40)
    m.torus((0, 1.43, 0.089), 0.052, 0.009, 18, 6, BRASS, axis=(0, -0.12, 1))
    m.turned((0, 1.48, 0.082), [(0.018, 0.0), (0.014, 0.012), (0.0, 0.016)], 8, BRASS, axis=(0, 0, 1), smooth=50)
    m.box((-0.13, 0.995, 0.06), (0.13, 1.075, 0.069), BRASS, chamfer=0.004, skip="-z")
    m.box((-0.095, 1.026, 0.068), (0.095, 1.044, 0.0705), DARK, skip="-z")
    # Strap hinges of iron.
    for y in (0.55, 1.55):
        m.box((-0.418, y - 0.022, 0.061), (-0.3, y + 0.022, 0.067), IRON, chamfer=0.002, skip="-z")
        m.turned((-0.42, y - 0.05, 0.064), [(0.011, 0.0), (0.011, 0.1), (0.0, 0.11)], 8, IRON, smooth=50)
    return m, dict(planes=WALL, reach=0.15)


makers = {"balustrade": balustrade, "entrance": entrance}
