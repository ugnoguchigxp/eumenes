"""A bench of iron and wood, and the table and chair before a cafe, standing about their middles."""
import math

from base import CANE, FLOOR, IRON, IRON_WORN, MARBLE, WOOD, WOOD_UP, BRASS, rivet, scroll, smooth
from kit import TAU, Mesh, V, about, shade


def bench(far):
    """1.60 x 0.85 x 0.62 m: two cast ends full of curls, five boards to sit on and three behind."""
    m = Mesh()

    def back_z(y):
        return -0.19 - max(0.0, y - 0.43) * 0.23

    if far:
        for s in (-1, 1):
            x = s * 0.775
            for path in ([(x, 0.0, 0.28), (x, 0.43, 0.24)], [(x, 0.0, -0.29), (x, 0.43, -0.19), (x, 0.83, -0.285)],
                         [(x, 0.64, back_z(0.64)), (x, 0.64, 0.24), (x, 0.43, 0.24)]):
                m.tube(path, 0.024, 3, IRON, cap0=True, cap1=True)
        m.box((-0.775, 0.41, -0.17), (0.775, 0.44, 0.27), WOOD)
        start = len(m.p)
        m.box((-0.775, 0.55, -0.245), (0.775, 0.8, -0.22), WOOD)
        m.placed(start, about((0, 0.67, -0.245), "X", -0.22))
        return m, dict(planes=FLOOR, reach=0.3)

    for s in (-1, 1):
        x = s * 0.772

        def bar(points, radius=0.021, sides=6, steps=3, paint=IRON):
            path = smooth([(x, y, z) for y, z in points], steps)
            m.tube(path, radius, sides, paint, cap0=True, cap1=True)

        # Back leg running up into the back; front leg running up into the arm.
        bar([(0.02, -0.288), (0.13, -0.215), (0.3, -0.18), (0.45, -0.195), (0.65, -0.24), (0.828, -0.285)], 0.022)
        bar([(0.02, 0.288), (0.09, 0.235), (0.22, 0.205), (0.34, 0.235), (0.43, 0.25)], 0.022)
        bar([(0.43, 0.25), (0.52, 0.215), (0.6, 0.2), (0.645, 0.235)], 0.018)
        bar([(0.4, -0.19), (0.395, 0.03), (0.4, 0.245)], 0.019)
        bar([(0.635, -0.235), (0.652, -0.05), (0.66, 0.14), (0.668, 0.22)], 0.022, paint=IRON_WORN)
        m.tube(scroll(x, 0.622, 0.226, 0.046, 0.25, -1.3, 22), 0.016, 6, IRON_WORN, cap0=True, cap1=True)
        # The curls between the legs.
        m.tube(scroll(x, 0.275, -0.075, 0.098, 0.3, 1.4, 22), 0.012, 5, IRON, cap0=True, cap1=True)
        m.tube(scroll(x, 0.275, 0.115, 0.082, 0.22, -1.4, 20), 0.012, 5, IRON, cap0=True, cap1=True)
        m.tube(scroll(x, 0.52, 0.03, 0.085, -0.25, 1.35, 20), 0.011, 5, IRON, cap0=True, cap1=True)
        bar([(0.16, -0.19), (0.19, -0.02), (0.16, 0.2)], 0.012, 5)
        for z in (-0.288, 0.288):
            m.turned((x, 0.0, z), [(0.028, 0.0), (0.026, 0.018), (0.016, 0.03), (0.0, 0.034)], 9, IRON, smooth=45)
    # The boards.
    for i in range(5):
        z = -0.175 + i * 0.09
        y = 0.425 - (0.008 if i == 4 else 0.0)
        m.box((-0.8, y, z), (0.8, y + 0.024, z + 0.075), shade(WOOD, 1.0 + 0.14 * ((i * 3) % 4 - 1.5)), chamfer=0.007)
    stud = rivet(0.009, BRASS)
    for i, y in enumerate((0.545, 0.645, 0.745)):
        z = back_z(y) + 0.012
        start = len(m.p)
        m.box((-0.775, y - 0.038, z), (0.775, y + 0.038, z + 0.022), shade(WOOD, 1.08 - 0.1 * (i % 2)), chamfer=0.007,
              skip="-x +x")
        m.placed(start, about((0, y, z), "X", -0.22))
        m.repeat(stud, [(x, y, z + 0.022, 0, -0.22, 1, 0.9) for x in (-0.74, 0.0, 0.74)])
    for i in range(5):
        m.repeat(stud, [(x, 0.449 - (0.008 if i == 4 else 0), -0.137 + i * 0.09, 0, -math.pi / 2, 1, 1.0) for x in (-0.74, 0.74)])
    # A cast crest along the top of the back, and a stay in the middle.
    top = back_z(0.8)
    m.tube(smooth([(-0.772, 0.82, -0.278), (-0.4, 0.806, top - 0.005), (-0.14, 0.822, top - 0.01), (0, 0.834, top - 0.012),
                   (0.14, 0.822, top - 0.01), (0.4, 0.806, top - 0.005), (0.772, 0.82, -0.278)], 4), 0.015, 6, IRON)
    for s in (-1, 1):
        curl = [(s * p[2], p[1], top - 0.008) for p in scroll(0, 0.805, 0.045, 0.036, 0.25, -1.2, 16)]
        m.tube(curl, 0.008, 5, IRON_WORN, cap0=True, cap1=True)
    m.turned((0, 0.8, top + 0.0), [(0.0, -0.012), (0.028, -0.008), (0.022, 0.012), (0.0, 0.016)], 10, BRASS, axis=(0, 0, 1), smooth=50)
    m.tube(smooth([(0, 0.02, -0.2), (0, 0.22, -0.11), (0, 0.4, -0.15)], 3), 0.014, 5, IRON)
    m.tube(smooth([(0, 0.02, 0.21), (0, 0.22, 0.12), (0, 0.4, 0.2)], 3), 0.014, 5, IRON)
    m.turned((0, 0.0, -0.2), [(0.024, 0.0), (0.016, 0.028), (0.0, 0.032)], 8, IRON)
    m.turned((0, 0.0, 0.21), [(0.024, 0.0), (0.016, 0.028), (0.0, 0.032)], 8, IRON)
    m.beam((0, 0.405, -0.17), (0, 0.405, 0.24), 0.03, 0.022, IRON, caps=True)
    return m, dict(planes=FLOOR, reach=0.28)


def cafetable(far):
    """A round top of stone 0.65 m across on a turned leg of iron, 0.74 m high."""
    m = Mesh()
    if far:
        m.turned((0, 0, 0), [(0.318, 0.71), (0.325, 0.74), (0.0, 0.74)], 9, MARBLE, smooth=30)
        m.tube([(0, 0.02, 0), (0, 0.72, 0)], 0.032, 3, IRON)
        m.turned((0, 0, 0), [(0.23, 0.0), (0.06, 0.09), (0.0, 0.12)], 6, IRON, smooth=30)
        return m, dict(planes=FLOOR, reach=0.3)
    m.turned((0, 0, 0), [(0.0, 0.712), (0.3, 0.712), (0.316, 0.716), (0.325, 0.727), (0.318, 0.737), (0.305, 0.74),
                         (0.0, 0.74)], 36, MARBLE, smooth=50)
    m.turned((0, 0, 0), [(0.29, 0.696), (0.308, 0.698), (0.313, 0.705), (0.305, 0.712)], 36, BRASS, smooth=50)
    m.turned((0, 0, 0), [(0.045, 0.13), (0.052, 0.16), (0.066, 0.19), (0.05, 0.215), (0.026, 0.24), (0.022, 0.3),
                         (0.034, 0.36), (0.047, 0.42), (0.036, 0.46), (0.022, 0.5), (0.021, 0.6), (0.032, 0.625),
                         (0.022, 0.645), (0.035, 0.675), (0.1, 0.696), (0.14, 0.712)], 16, IRON, smooth=42)
    m.turned((0, 0, 0), [(0.0, 0.09), (0.03, 0.105), (0.045, 0.13)], 16, IRON, smooth=60)
    for k in range(3):
        a = TAU * k / 3
        c, s = math.cos(a), math.sin(a)
        path = smooth([(0.045 * s, 0.2, 0.045 * c), (0.11 * s, 0.17, 0.11 * c), (0.17 * s, 0.07, 0.17 * c),
                       (0.235 * s, 0.022, 0.235 * c), (0.272 * s, 0.045, 0.272 * c), (0.248 * s, 0.075, 0.248 * c)], 4)
        m.tube(path, [0.022 - 0.011 * i / (len(path) - 1) for i in range(len(path))], 7, IRON, cap0=True, cap1=True)
        m.turned((0.232 * s, 0.0, 0.232 * c), [(0.028, 0.0), (0.022, 0.012), (0.0, 0.018)], 9, IRON_WORN, smooth=50)
    return m, dict(planes=FLOOR, reach=0.25)


def cafechair(far):
    """A chair of bent wood with a cane seat, 0.42 x 0.88 x 0.46 m."""
    m = Mesh()
    wood = WOOD_UP
    if far:
        m.turned((0, 0, 0), [(0.2, 0.44), (0.205, 0.475), (0.0, 0.47)], 7, wood, smooth=30)
        for s in (-1, 1):
            m.tube([(s * 0.178, 0.0, 0.19), (s * 0.15, 0.45, 0.13)], 0.018, 3, wood, cap0=True, cap1=True)
            m.tube([(s * 0.172, 0.0, -0.232), (s * 0.15, 0.46, -0.14), (s * 0.16, 0.74, -0.2), (0, 0.868, -0.222)], 0.017,
                   3, wood, cap0=True, cap1=True)
        return m, dict(planes=FLOOR, reach=0.25)
    m.torus((0, 0.456, 0.005), 0.181, 0.021, 28, 7, wood, axis=(0, 1, 0))
    m.disc((0, 0.466, 0.005), 0.172, 28, CANE, normal=(0, 1, 0))
    m.disc((0, 0.448, 0.005), 0.172, 14, shade(CANE, 0.4), normal=(0, -1, 0))
    for s in (-1, 1):
        front = smooth([(s * 0.178, 0.0, 0.19), (s * 0.155, 0.2, 0.153), (s * 0.135, 0.45, 0.135)], 4)
        m.tube(front, [0.0155 + 0.006 * i / (len(front) - 1) for i in range(len(front))], 8, wood, cap0=True, cap1=True)
    # Back legs and back are one bent rod.
    half = [(0.174, 0.0, -0.232), (0.146, 0.22, -0.166), (0.136, 0.455, -0.138), (0.152, 0.6, -0.166),
            (0.168, 0.735, -0.197), (0.132, 0.827, -0.215)]
    hoop = smooth([*half, (0.0, 0.867, -0.225), *[(-x, y, z) for x, y, z in reversed(half)]], 5)
    m.tube(hoop, [0.0145 + 0.004 * math.sin(math.pi * i / (len(hoop) - 1)) for i in range(len(hoop))], 8, wood,
           cap0=True, cap1=True)
    inner = [(0.074, 0.455, -0.162), (0.062, 0.57, -0.178), (0.086, 0.7, -0.201)]
    path = smooth([*inner, (0.0, 0.775, -0.213), *[(-x, y, z) for x, y, z in reversed(inner)]], 5)
    m.tube(path, 0.0115, 7, wood, cap0=True, cap1=True)
    m.torus((0, 0.2, -0.008), 0.152, 0.0095, 24, 6, wood, axis=(0, 1, 0))
    for s in (-1, 1):
        m.turned((s * 0.14, 0.62, -0.17), [(0.0, -0.012), (0.0085, -0.012), (0.0085, 0.012), (0.0, 0.012)], 6, BRASS, axis=(0, 0, 1))
    return m, dict(planes=FLOOR, reach=0.22)


makers = {"bench": bench, "cafetable": cafetable, "cafechair": cafechair}
