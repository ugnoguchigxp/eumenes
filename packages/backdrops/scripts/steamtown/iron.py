"""The street's ironwork: a water stand, a post box on the pneumatic post, a hand pump."""
import math

from base import (BRASS, COPPER, DARK, FLOOR, IRON, IRON_WORN, OXBLOOD, STONE, VERDIGRIS, patch, rivet,
                  shifted, smooth)
from kit import TAU, Mesh, V, shade


def fluted(m, y0, y1, r0, r1, flutes, paint, deep=0.012):
    """A tapering column with grooves down it."""
    rows = []
    for y, r in ((y0, r0), (y1, r1)):
        row = []
        for k in range(flutes * 3):
            a = TAU * k / (flutes * 3)
            rad = r - (deep if k % 3 == 0 else 0.0)
            tone = shade(paint, 0.72) if k % 3 == 0 else paint
            row.append(m.vert((math.sin(a) * rad, y, math.cos(a) * rad), (math.sin(a), 0, math.cos(a)), tone))
        rows.append(row)
    count = flutes * 3
    for k in range(count):
        j = (k + 1) % count
        a = TAU * (k + 0.5) / count
        m.quad_i(rows[0][k], rows[0][j], rows[1][j], rows[1][k], (math.sin(a), 0, math.cos(a)))


def hydrant(far):
    """A cast water stand, 0.45 x 1.25 x 0.50 m: a brass mouth over a bowl, a knob to draw by."""
    m = Mesh()
    paint = VERDIGRIS
    base = [(0.215, 0.0), (0.215, 0.05), (0.19, 0.065), (0.17, 0.075), (0.158, 0.14), (0.165, 0.16), (0.125, 0.19)]
    head = [(0.105, 0.93), (0.142, 0.96), (0.142, 0.985), (0.128, 0.995), (0.128, 1.08), (0.155, 1.095), (0.155, 1.115),
            (0.132, 1.13), (0.108, 1.165), (0.062, 1.19), (0.028, 1.2), (0.044, 1.22), (0.032, 1.242), (0.0, 1.25)]
    if far:
        m.turned((0, 0, 0), [(0.215, 0.0), (0.12, 0.19), (0.095, 0.93), (0.15, 1.0), (0.14, 1.12), (0.0, 1.25)], 7, paint,
                 smooth=30)
        m.turned((0, 0.39, 0.165), [(0.06, 0.0), (0.12, 0.09), (0.0, 0.08)], 6, paint, smooth=20)
        m.beam((0, 0.86, 0.09), (0, 0.84, 0.21), 0.035, 0.035, BRASS, caps=True)
        return shifted(m, 0, -0.035), dict(planes=FLOOR, reach=0.3)
    m.turned((0, 0, 0), base, 8, paint, smooth=20, turn=0.5)
    m.turned((0, 0, 0), [(0.125, 0.19), (0.12, 0.24), (0.108, 0.255), (0.08, 0.258)], 24, paint, smooth=30)
    fluted(m, 0.255, 0.9, 0.11, 0.095, 12, paint)
    m.turned((0, 0, 0), [(0.095, 0.9), (0.11, 0.91), (0.11, 0.93), (0.095, 0.94)], 24, BRASS, smooth=40)
    m.turned((0, 0, 0), head, 24, paint, smooth=35)
    m.turned((0, 0, 0), [(0.131, 1.02), (0.138, 1.028), (0.138, 1.048), (0.131, 1.056)], 24, BRASS, smooth=40)
    stud = rivet(0.01, BRASS)
    m.repeat(stud, [(math.sin(a) * 0.205, 0.05, math.cos(a) * 0.205, 0, -math.pi / 2, 1.2, 1.0)
                    for a in (TAU * (k + 0.5) / 4 for k in range(4))])
    # The mouth: a brass rose on the shaft and a bent spout.
    m.turned((0, 0.845, 0.09), [(0.0, -0.03), (0.06, -0.006), (0.058, 0.02), (0.035, 0.028), (0.0, 0.03)], 14, BRASS, axis=(0, 0, 1),
             smooth=35)
    spout = smooth([(0, 0.845, 0.1), (0, 0.868, 0.16), (0, 0.85, 0.205), (0, 0.8, 0.213)], 5)
    m.tube(spout, 0.021, 9, BRASS, cap1=True)
    m.turned((0, 0.775, 0.213), [(0.022, 0.0), (0.029, 0.004), (0.029, 0.022), (0.021, 0.03)], 10, BRASS, smooth=30)
    m.disc((0, 0.775, 0.213), 0.0225, 10, DARK, normal=(0, -1, 0))
    # A knob at the side, turned to draw the water.
    m.tube([(0.09, 0.8, 0), (0.2, 0.8, 0)], 0.014, 8, BRASS, cap1=True)
    m.turned((0.198, 0.8, 0), [(0.014, -0.004), (0.027, 0.006), (0.024, 0.02), (0.0, 0.027)], 12, BRASS, axis=(1, 0, 0),
             smooth=50)
    m.turned((-0.098, 0.8, 0), [(0.03, 0.0), (0.02, 0.012), (0.0, 0.016)], 10, paint, axis=(-1, 0, 0), smooth=50)
    # The bowl, on a bracket.
    c = (0, 0, 0.165)
    m.turned(c, [(0.02, 0.37), (0.04, 0.39), (0.085, 0.41), (0.115, 0.445), (0.12, 0.47)], 20, paint, smooth=50)
    m.turned(c, [(0.12, 0.47), (0.112, 0.48), (0.098, 0.47)], 20, BRASS, smooth=50)
    m.turned(c, [(0.0, 0.43), (0.075, 0.438), (0.098, 0.47)], 20, shade(paint, 0.55), smooth=60, inward=True)
    m.turned(c, [(0.0, 0.34), (0.018, 0.352), (0.02, 0.37)], 10, paint, smooth=60)
    for i in range(3):
        m.disc((0, 0.4385, 0.165), 0.012 + 0.014 * i, 10, DARK, normal=(0, 1, 0), inner=0.007 + 0.014 * i)
    m.tube(smooth([(0, 0.27, 0.095), (0, 0.33, 0.14), (0, 0.4, 0.165)], 4), 0.016, 7, paint)
    # An unreadable maker's plate.
    patch(m, (0, 0, 0), 0.131, -0.42, 0.42, 1.0, 1.015, shade(paint, 0.7), 4)
    patch(m, (0, 0, 0), 0.114, -0.28, 0.28, 0.55, 0.69, BRASS, 4)
    for i, (a, y, w) in enumerate(((-0.14, 0.655, 0.09), (0.11, 0.655, 0.05), (0.0, 0.62, 0.15), (-0.09, 0.585, 0.06),
                                    (0.12, 0.585, 0.08))):
        patch(m, (0, 0, 0), 0.1153, a - w / 2, a + w / 2, y - 0.008, y + 0.008, shade(IRON, 1.2), 2)
    return shifted(m, 0, -0.035), dict(planes=FLOOR, reach=0.28)


def postbox(far):
    """A round pillar box, 0.50 x 1.55 x 0.50 m, with a brass pipe out of its side into the ground."""
    m = Mesh()
    paint = OXBLOOD
    pipe = [(0.15, 0.98, 0), (0.19, 0.98, 0), (0.222, 0.955, 0), (0.228, 0.9, 0), (0.228, 0.02, 0)]
    if far:
        m.turned((0, 0, 0), [(0.215, 0.0), (0.18, 0.12), (0.18, 1.34), (0.235, 1.39), (0.16, 1.47), (0.0, 1.55)], 8, paint,
                 smooth=30)
        m.tube([pipe[0], pipe[2], pipe[4]], 0.028, 3, BRASS, cap1=True)
        patch(m, (0, 0, 0), 0.183, -0.45, 0.45, 1.16, 1.2, DARK, 2)
        return shifted(m, -0.012, 0), dict(planes=FLOOR, reach=0.3)
    m.turned((0, 0, 0), [(0.215, 0.0), (0.215, 0.065), (0.195, 0.085), (0.198, 0.125), (0.18, 0.15), (0.18, 1.245),
                         (0.192, 1.258), (0.192, 1.285), (0.18, 1.298), (0.18, 1.335), (0.2, 1.345), (0.235, 1.372),
                         (0.235, 1.398), (0.215, 1.412), (0.195, 1.428), (0.15, 1.47), (0.085, 1.497), (0.04, 1.505),
                         (0.03, 1.512), (0.045, 1.526), (0.034, 1.544), (0.0, 1.55)], 30, paint, smooth=35)
    m.turned((0, 0, 0), [(0.183, 1.31), (0.187, 1.316), (0.187, 1.33), (0.183, 1.336)], 30, BRASS, smooth=40)
    stud = rivet(0.009, BRASS)
    m.repeat(stud, [(math.sin(a) * 0.235, 1.385, math.cos(a) * 0.235, a, 0, 1, 1.0) for a in (TAU * k / 14 for k in range(14))])
    # The mouth under its brass brow.
    patch(m, (0, 0, 0), 0.182, -0.52, 0.52, 1.14, 1.215, shade(paint, 0.75), 8)
    patch(m, (0, 0, 0), 0.184, -0.43, 0.43, 1.165, 1.19, DARK, 8)
    brow = [(math.sin(a) * 0.196, 1.212 - 0.01 * (a / 0.55) ** 2, math.cos(a) * 0.196)
            for a in (-0.55 + 1.1 * i / 10 for i in range(11))]
    m.tube(brow, 0.011, 7, BRASS, cap0=True, cap1=True)
    patch(m, (0, 0, 0), 0.183, -0.46, 0.46, 1.135, 1.147, BRASS, 7)
    # A plate of marks, and the door with its knob and lock.
    patch(m, (0, 0, 0), 0.1825, -0.36, 0.36, 0.99, 1.09, BRASS, 6)
    for row, y in enumerate((1.068, 1.04, 1.012)):
        a = -0.29
        for i, w in enumerate(((0.11, 0.06, 0.14, 0.07), (0.05, 0.13, 0.08, 0.1), (0.09, 0.09, 0.05, 0.12))[row]):
            patch(m, (0, 0, 0), 0.1836, a, a + w, y - 0.006, y + 0.006, shade(IRON, 1.3), 2)
            a += w + 0.055
    for a0, a1, y0, y1 in ((-0.6, 0.6, 0.335, 0.35), (-0.6, 0.6, 0.91, 0.925), (-0.6, -0.565, 0.35, 0.91),
                           (0.565, 0.6, 0.35, 0.91)):
        patch(m, (0, 0, 0), 0.1845, a0, a1, y0, y1, shade(paint, 0.6), 8 if a1 - a0 > 0.5 else 1)
    patch(m, (0, 0, 0), 0.182, -0.565, 0.565, 0.35, 0.91, shade(paint, 1.12), 9)
    m.turned((math.sin(0.4) * 0.182, 0.66, math.cos(0.4) * 0.182), [(0.02, 0.0), (0.012, 0.012), (0.02, 0.024), (0.0, 0.032)],
             10, BRASS, axis=(math.sin(0.4), 0, math.cos(0.4)), smooth=50)
    patch(m, (0, 0, 0), 0.1832, 0.34, 0.46, 0.56, 0.61, BRASS, 2)
    for y in (0.42, 0.84):
        m.tube([(math.sin(-0.57) * 0.187, y, math.cos(-0.57) * 0.187), (math.sin(-0.57) * 0.187, y + 0.055,
                math.cos(-0.57) * 0.187)], 0.01, 7, IRON_WORN, cap0=True, cap1=True)
    # The pipe to the pneumatic post, held by two clamps.
    path = smooth(pipe[:4], 4) + [V(pipe[4])]
    m.tube(path, 0.026, 10, COPPER, d1=(0, -1, 0))
    m.turned((0.17, 0.98, 0), [(0.048, 0.0), (0.048, 0.016), (0.032, 0.022)], 12, BRASS, axis=(1, 0, 0), smooth=30)
    for y in (0.86, 0.52, 0.18):
        m.turned((0.228, y, 0), [(0.027, -0.022), (0.034, -0.018), (0.034, 0.018), (0.027, 0.022)], 12, BRASS, smooth=30)
        if y < 0.8:
            m.beam((0.17, y, 0), (0.206, y, 0), 0.02, 0.018, IRON_WORN)
    m.turned((0.228, 0.0, 0), [(0.05, 0.0), (0.05, 0.016), (0.034, 0.022), (0.032, 0.045), (0.026, 0.05)], 12, IRON_WORN,
             smooth=30)
    return shifted(m, -0.012, 0), dict(planes=FLOOR, reach=0.28)


def pump(far):
    """A hand pump on its stone, 0.55 x 1.50 x 0.90 m: the spout to the front, the long handle behind."""
    m = Mesh()
    body = [(0.125, 0.07), (0.125, 0.11), (0.092, 0.135), (0.08, 0.19), (0.072, 0.86), (0.09, 0.885), (0.09, 0.93),
            (0.074, 0.95), (0.074, 1.2), (0.104, 1.225), (0.104, 1.27), (0.075, 1.3), (0.048, 1.36), (0.024, 1.4),
            (0.045, 1.44), (0.034, 1.475), (0.0, 1.5)]
    handle = [(0, 1.255, -0.07), (0, 1.315, -0.19), (0, 1.29, -0.3), (0, 1.16, -0.385), (0, 0.96, -0.405),
              (0, 0.8, -0.415)]
    knob = (0, 0.76, -0.423)
    if far:
        m.box((-0.275, 0.0, -0.19), (0.275, 0.07, 0.43), STONE, skip="-y")
        m.turned((0, 0, 0), [(0.12, 0.07), (0.075, 0.19), (0.075, 1.2), (0.105, 1.25), (0.0, 1.5)], 6, IRON, smooth=30)
        m.tube([(0, 0.93, 0.06), (0, 0.96, 0.21), (0, 0.84, 0.285)], 0.036, 3, IRON, cap1=True)
        m.tube([handle[0], handle[2], handle[4], knob], 0.028, 3, IRON_WORN, cap1=True)
        m.turned(knob, [(0.0, -0.047), (0.047, 0.0), (0.0, 0.047)], 5, BRASS, smooth=80)
        return shifted(m, 0, 0.012), dict(planes=FLOOR, reach=0.3)
    # The stone, with a sunk grating before it.
    m.box((-0.275, 0.0, -0.19), (0.275, 0.07, 0.43), STONE, chamfer=0.018, skip="-y")
    m.face([(-0.13, 0.0708, 0.19), (0.13, 0.0708, 0.19), (0.13, 0.0708, 0.39), (-0.13, 0.0708, 0.39)], DARK, (0, 1, 0))
    bar = Mesh()
    bar.box((-0.011, 0.0, -0.105), (0.011, 0.012, 0.105), IRON_WORN, chamfer=0.003, skip="-y")
    m.repeat(bar, [(x, 0.07, 0.29, 0, 0, 1, 0.8) for x in (-0.096, -0.048, 0.0, 0.048, 0.096)])
    for z in (0.183, 0.397):
        m.box((-0.14, 0.07, z - 0.01), (0.14, 0.083, z + 0.01), IRON_WORN, chamfer=0.003, skip="-y")
    m.turned((0, 0, 0), body, 20, IRON, smooth=35)
    for y in (0.21, 0.83, 1.19):
        m.turned((0, 0, 0), [(0.075, y - 0.018), (0.088, y - 0.01), (0.088, y + 0.01), (0.075, y + 0.018)], 20, BRASS, smooth=40)
    stud = rivet(0.012, IRON_WORN)
    m.repeat(stud, [(math.sin(a) * 0.105, 0.115, math.cos(a) * 0.105, 0, -math.pi / 2, 1.2, 0.8)
                    for a in (TAU * (k + 0.5) / 5 for k in range(5))])
    # The spout, with a hook under it for the pail.
    spout = smooth([(0, 0.92, 0.04), (0, 0.955, 0.15), (0, 0.95, 0.235), (0, 0.9, 0.28), (0, 0.85, 0.285)], 4)
    m.tube(spout, [0.046 - 0.014 * min(1, i / 8) for i in range(len(spout))], 12, IRON)
    m.turned((0, 0.822, 0.285), [(0.035, 0.0), (0.042, 0.006), (0.042, 0.028), (0.032, 0.036)], 14, BRASS, smooth=30)
    m.disc((0, 0.822, 0.285), 0.0355, 14, DARK, normal=(0, -1, 0))
    m.tube(smooth([(0, 0.91, 0.215), (0, 0.87, 0.222), (0, 0.855, 0.205), (0, 0.868, 0.19)], 4), 0.007, 6, IRON_WORN, cap0=True, cap1=True)
    m.turned((0, 0.92, 0.072), [(0.0, -0.03), (0.062, -0.006), (0.058, 0.014), (0.046, 0.02)], 14, IRON_WORN, axis=(0, 0, 1), smooth=30)
    # The handle in its fork, with a wooden grip; the rod it lifts.
    for x in (-0.034, 0.034):
        m.box((x - 0.009, 1.22, -0.13), (x + 0.009, 1.29, -0.04), IRON_WORN, chamfer=0.004)
    m.turned((-0.052, 1.255, -0.09), [(0.0, 0.0), (0.017, 0.006), (0.017, 0.098), (0.0, 0.104)], 10, BRASS, axis=(1, 0, 0),
             smooth=50)
    path = smooth(handle, 5)
    m.tube(path, [0.034 - 0.013 * i / (len(path) - 1) for i in range(len(path))], 10, IRON_WORN, cap0=True)
    m.turned(knob, [(0.0, -0.048), (0.026, -0.041), (0.043, -0.02), (0.047, 0.0), (0.043, 0.02), (0.026, 0.041),
                    (0.016, 0.047), (0.0, 0.05)], 14, BRASS, smooth=60)
    m.tube(smooth([(0, 1.255, -0.075), (0, 1.3, -0.045), (0, 1.335, -0.04)], 4), 0.015, 7, IRON_WORN, cap1=True)
    m.tube([(0, 1.335, -0.04), (0, 1.25, -0.055)], 0.008, 6, BRASS)
    # A plate without words.
    patch(m, (0, 0, 0), 0.0765, -0.5, 0.5, 1.03, 1.13, BRASS, 6)
    for a, y in ((-0.24, 1.105), (0.2, 1.105), (0.0, 1.08), (-0.2, 1.055), (0.26, 1.055)):
        patch(m, (0, 0, 0), 0.0778, a - 0.13, a + 0.13, y - 0.006, y + 0.006, shade(IRON, 1.2), 2)
    return shifted(m, 0, 0.012), dict(planes=FLOOR, reach=0.3)


makers = {"hydrant": hydrant, "postbox": postbox, "pump": pump}
