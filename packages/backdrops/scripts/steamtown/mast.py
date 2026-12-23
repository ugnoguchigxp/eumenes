"""The arm that holds an airship's nose: a girder of iron out of a tower, a brass socket at its end."""
import math

from base import BRASS, IRON, IRON_WORN, rivet
from kit import TAU, Mesh, V, shade


def mooring(far):
    """1.6 x 2.6 x 8.0 m out from the wall (z = 0). Seen from far off."""
    m = Mesh()
    # Four chords: the upper two level, the lower two rising to them.
    near_z, far_z = 0.07, 7.45

    def top(s, t):
        return V((s * (0.71 - 0.62 * t), 2.46 - 0.2 * t, near_z + (far_z - near_z) * t))

    def low(s, t):
        return V((s * (0.71 - 0.62 * t), 0.14 + 1.82 * t, near_z + (far_z - near_z) * t))

    for s in (-1, 1):
        a, b = sorted((s * 0.62, s * 0.8))
        m.box((a, 0.0, 0.0), (b, 2.6, 0.07), IRON_WORN, skip="-z")
    cup = [(0.11, 7.42), (0.15, 7.52), (0.19, 7.68), (0.33, 7.94), (0.345, 8.0)]
    if far:
        for s in (-1, 1):
            m.tube([top(s, 0), top(s, 1)], 0.06, 3, IRON)
            m.tube([low(s, 0), low(s, 1)], 0.06, 3, IRON)
            for a, b in ((top(s, 0.0), low(s, 0.33)), (low(s, 0.33), top(s, 0.66))):
                m.beam(a, b, 0.05, 0.05, IRON)
        m.turned((0, 2.2, 0), [cup[0], cup[2], cup[4], (0.0, 7.8)], 6, BRASS, axis=(0, 0, 1), smooth=30)
        return m, dict(planes=("wall",), reach=0.4)
    bays = 7

    def strut(a, b, wide, across):
        # (Three sides: however much of it the plainer shape gives up, it is seen from everywhere.)
        m.tube([a, b], wide / 2, 3, IRON_WORN)

    for s in (-1, 1):
        m.beam(top(s, 0), top(s, 1), 0.095, 0.11, IRON, caps=True)
        m.beam(low(s, 0), low(s, 1), 0.095, 0.11, IRON, caps=True)
        for i in range(bays):
            t0, t1 = i / bays, (i + 1) / bays
            if i:
                strut(top(s, t0), low(s, t0), 0.055, (1, 0, 0))
            if i % 2 == 0:
                strut(top(s, t0), low(s, t1), 0.055, (1, 0, 0))
            else:
                strut(low(s, t0), top(s, t1), 0.055, (1, 0, 0))
    for i in range(bays + 1):
        t = i / bays
        m.beam(top(-1, t), top(1, t), 0.05, 0.045, IRON)
        m.beam(low(-1, t), low(1, t), 0.045, 0.04, IRON)
        if i < bays:
            strut(top((-1) ** i, t), top((-1) ** (i + 1), (i + 1) / bays), 0.045, (0, 1, 0))
    # Ties and a cross on the wall, gusset plates with rivets.
    for y in (0.14, 1.3, 2.46):
        m.beam((-0.64, y, 0.035), (0.64, y, 0.035), 0.06, 0.1, IRON_WORN, up=(0, 1, 0))
    for s in (-1, 1):
        m.beam((s * -0.66, 0.2, 0.03), (s * 0.66, 2.4, 0.03), 0.045, 0.07, IRON_WORN, up=(1, 0, 0))
    stud = rivet(0.028, shade(IRON_WORN, 1.3))
    m.repeat(stud, [(s * x, y, 0.07, 0, 0, 1, 0.9) for s in (-1, 1) for x in (0.655, 0.765)
                    for y in (0.07, 0.3, 1.18, 1.42, 2.3, 2.53)])
    # The socket: a collar, a flaring mouth of brass and its throat, two lugs for the lines.
    m.box((-0.14, 1.93, 7.36), (0.14, 2.3, 7.5), IRON, chamfer=0.02)
    # The mouth, over its lip and down its throat, is one surface.
    m.turned((0, 2.2, 0), [*cup, (0.3, 7.998), (0.11, 7.64), (0.0, 7.6)], 18,
             [BRASS] * 5 + [shade(BRASS, 0.55)] * 2, axis=(0, 0, 1), smooth=40)
    m.torus((0, 2.2, 7.68), 0.195, 0.025, 18, 6, IRON_WORN, axis=(0, 0, 1))
    for s in (-1, 1):
        m.torus((s * 0.23, 2.2, 7.6), 0.075, 0.018, 12, 5, IRON_WORN, axis=(0, 1, 0))
    # A stay from above the wall plates' heads to the far end.
    for s in (-1, 1):
        m.tube([(s * 0.7, 2.56, 0.07), top(s, 0.72) + V((0, 0.05, 0))], 0.018, 4, IRON)
    return m, dict(planes=("wall",), reach=0.4)


makers = {"mooring": mooring}
