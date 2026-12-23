"""A clipped tree in its pot and an iron trough of flowers, standing about their middles."""
import math

from base import (BARK, FLOOR, GREEN, IRON, IRON_WORN, LILAC, OCHRE, OLIVE, ROSE, SOIL, TERRACOTTA, cluster, leaf,
                  rolling, smooth)
from kit import TAU, Mesh, V, shade


def topiary(far):
    """A pot of fired clay and a tree cut into a ball, 0.75 x 1.55 m."""
    m = Mesh()
    centre = V((0, 1.19, 0))

    def ball(radius, sides, rings, paint):
        profile = [(radius * math.sin(math.pi * i / rings), 1.19 - radius * math.cos(math.pi * i / rings))
                   for i in range(rings + 1)]
        profile[0], profile[-1] = (0.0, profile[0][1]), (0.0, profile[-1][1])
        m.turned((0, 0, 0), profile, sides, paint, smooth=75)

    if far:
        m.turned((0, 0, 0), [(0.18, 0.0), (0.26, 0.42), (0.275, 0.46), (0.0, 0.44)], 7, TERRACOTTA, smooth=20)
        m.tube([(0, 0.44, 0), (0, 0.9, 0)], 0.03, 3, BARK)
        ball(0.362, 8, 5, shade(GREEN, 0.85))
        return m, dict(planes=FLOOR, reach=0.35)
    # The pot: a foot, a swelling side with a raised band, a thick rim.
    m.turned((0, 0, 0), [(0.165, 0.0), (0.19, 0.02), (0.19, 0.045), (0.172, 0.065), (0.198, 0.09), (0.232, 0.22),
                         (0.252, 0.33), (0.264, 0.345), (0.264, 0.375), (0.254, 0.39), (0.258, 0.405), (0.276, 0.412),
                         (0.276, 0.462), (0.262, 0.47), (0.238, 0.462), (0.232, 0.432)], 22, TERRACOTTA, smooth=35)
    m.turned((0, 0, 0), [(0.233, 0.432), (0.12, 0.442), (0.0, 0.446)], 16, SOIL, smooth=60)
    # Swags of beads round its belly.
    bead = Mesh()
    bead.turned((0, 0, 0), [(0.014, -0.004), (0.01, 0.008), (0.0, 0.012)], 6, shade(TERRACOTTA, 1.1), axis=(0, 0, 1), smooth=70)
    places = []
    for k in range(6):
        for i in range(5):
            a = TAU * (k + i / 5) / 6
            y = 0.30 - 0.055 * math.sin(math.pi * i / 5)
            rad = 0.232 + (y - 0.22) / 0.11 * 0.02 - 0.002
            places.append((math.sin(a) * rad, y, math.cos(a) * rad, a, 0, 1.25 if i == 0 else 0.85, 0.8))
    m.repeat(bead, places)
    m.tube(smooth([(0, 0.44, 0), (0.018, 0.58, 0.006), (-0.014, 0.72, -0.006), (0.004, 0.9, 0)], 3), 0.027, 7, BARK)
    ball(0.292, 14, 9, shade(GREEN, 0.62))
    count = 120
    golden = math.pi * (3 - math.sqrt(5))
    random = rolling(5)
    spots = ([], [])
    for i in range(count):
        y = 1 - 2 * (i + 0.5) / count
        a = golden * i
        d = V((math.sin(a) * math.sqrt(1 - y * y), y, math.cos(a) * math.sqrt(1 - y * y)))
        p = centre + d * 0.29
        lean = math.acos(max(-1.0, min(1.0, d.y))) + (random() - 0.5) * 0.35
        size = 0.9 + 0.22 * random()
        spots[i % 2].append((p.x, p.y, p.z, math.atan2(d.x, d.z), lean, size, 0.45 + 0.55 * (d.y + 1) / 2))
    m.repeat(cluster(3, 9, 0.09, 0.046, GREEN, lift=0.6), spots[0])
    m.repeat(cluster(11, 9, 0.084, 0.042, OLIVE, lift=0.65), spots[1])
    return m, dict(planes=FLOOR, reach=0.35)


def trough(far):
    """A long box of cast iron on four feet, 1.30 x 0.70 x 0.50 m over leaves and flowers."""
    m = Mesh()
    body = [(0.09, -0.17), (0.09, 0.17), (0.17, 0.205), (0.37, 0.225), (0.37, -0.225), (0.17, -0.205)]
    if far:
        m.drawn(body, -0.62, 0.62, IRON)
        for s in (-1, 1):
            m.box((s * 0.53 - 0.04, 0.0, -0.17), (s * 0.53 + 0.04, 0.1, 0.17), IRON, skip="-y +y")
        for i in range(5):
            x = -0.48 + i * 0.24
            m.turned((x, 0.36, 0.015 * (-1) ** i), [(0.15, 0.0), (0.17, 0.1), (0.1, 0.24 + 0.03 * (i % 2)),
                                                    (0.0, 0.28 + 0.03 * (i % 2))], 5, shade(GREEN, 0.8 + 0.15 * (i % 2)), smooth=80)
        return m, dict(planes=FLOOR, reach=0.3)
    m.drawn(body, -0.62, 0.62, IRON, smooth=30)
    # The rim, open over the earth.
    for s in (-1, 1):
        m.box((-0.65, 0.37, min(s * 0.2, s * 0.25)), (0.65, 0.42, max(s * 0.2, s * 0.25)), IRON_WORN, chamfer=0.012)
        m.box((min(s * 0.6, s * 0.65), 0.37, -0.2), (max(s * 0.6, s * 0.65), 0.42, 0.21), IRON_WORN, chamfer=0.012)
    m.face([(-0.6, 0.392, -0.2), (0.6, 0.392, -0.2), (0.6, 0.392, 0.2), (-0.6, 0.392, 0.2)], SOIL, (0, 1, 0))
    # Raised roundels and bars on both long sides, a knob at each end.
    for s in (-1, 1):
        front = lambda y: s * (0.205 + (y - 0.17) * 0.1 + 0.004)
        for x in (-0.36, 0.0, 0.36):
            m.turned((x, 0.262, front(0.262) - s * 0.006), [(0.074, 0.0), (0.066, 0.017), (0.052, 0.016), (0.047, 0.005),
                                                            (0.03, 0.008), (0.022, 0.022), (0.0, 0.025)], 14, IRON_WORN,
                     axis=(0, -0.1 * s, s), smooth=30)

        def strip(x0, x1, y0, y1):
            m.face([(x0, y0, front(y0) + s * 0.004), (x1, y0, front(y0) + s * 0.004), (x1, y1, front(y1) + s * 0.004),
                    (x0, y1, front(y1) + s * 0.004)], IRON_WORN, (0, 0, s))

        for x in (-0.18, 0.18):
            for y in (0.21, 0.315):
                strip(x - 0.085, x + 0.085, y - 0.006, y + 0.006)
        strip(-0.6, 0.6, 0.171, 0.187)
        m.turned((s * 0.62, 0.27, 0), [(0.05, 0.0), (0.02, 0.008), (0.03, 0.022), (0.0, 0.03)], 10, IRON_WORN,
                 axis=(s, 0, 0), smooth=50)
    # Curled feet.
    for sx in (-1, 1):
        for sz in (-1, 1):
            path = smooth([(sx * 0.52, 0.13, sz * 0.13), (sx * 0.555, 0.09, sz * 0.185), (sx * 0.548, 0.04, sz * 0.188),
                           (sx * 0.565, 0.016, sz * 0.205)], 3)
            m.tube(path, [0.034 - 0.018 * i / (len(path) - 1) for i in range(len(path))], 7, IRON)
            m.turned((sx * 0.565, 0.0, sz * 0.205), [(0.03, 0.0), (0.026, 0.02), (0.0, 0.028)], 8, IRON, smooth=50)
    # Leaves heaped, flowers among them, a few trailers over the front.
    random = rolling(31)
    greens = (cluster(2, 10, 0.092, 0.05, GREEN, lift=0.7), cluster(9, 10, 0.085, 0.042, OLIVE, lift=0.8))
    for k, piece in enumerate(greens):
        places = []
        for i in range(21):
            x = -0.54 + 1.08 * (i + random() * 0.6) / 20.6
            z = (random() - 0.5) * 0.24 + (0.035 if k else -0.035)
            y = 0.395 + 0.11 * random() * (1 - abs(z) * 3)
            places.append((x, y, z, random() * TAU, z * 2.4, 0.9 + 0.3 * random(), 0.6 + 0.4 * random()))
        m.repeat(piece, places)

    def flower(paint):
        p = Mesh()
        p.tube([(0, 0, 0), (0.008, 0.07, 0.004), (0.004, 0.13, 0.0)], 0.0028, 3, shade(OLIVE, 0.7))
        c = V((0.004, 0.13, 0.0))
        heart = p.vert(c + V((0, 0.008, 0)), (0, 1, 0), shade(OCHRE, 0.8))
        rim = []
        for k in range(10):
            a = TAU * k / 10
            rad = 0.032 if k % 2 == 0 else 0.017
            rim.append(p.vert(c + V((math.cos(a) * rad, 0.014 if k % 2 == 0 else 0.006, math.sin(a) * rad)),
                              (math.cos(a) * 0.3, 1, math.sin(a) * 0.3), paint))
        for k in range(10):
            p.tri(heart, rim[k], rim[(k + 1) % 10], (0, 1, 0))
        return p

    for k, paint in enumerate((ROSE, LILAC, OCHRE)):
        places = []
        for i in range(9):
            x = -0.55 + 1.08 * ((i * 3 + k) % 27 + random()) / 27
            z = (random() - 0.5) * 0.26
            places.append((x, 0.44 + 0.085 * random(), z, random() * TAU, z * 1.6 + (random() - 0.5) * 0.3,
                           0.85 + 0.35 * random(), 1.0))
        x = (-0.3, 0.02, 0.3)[k]
        places.append((x, 0.549, 0.0, 0.0, 0.1, 1.05, 1.0))
        m.repeat(flower(paint), places)
    for x in (-0.47, -0.12, 0.25, 0.5):
        path = smooth([(x, 0.4, 0.17), (x + 0.02, 0.43, 0.235), (x + 0.035, 0.36, 0.25), (x + 0.02, 0.29, 0.246)], 3)
        m.tube(path, 0.003, 3, shade(OLIVE, 0.6), cap1=True)
        for i in range(2, len(path) - 1, 1):
            side = (-1) ** i
            a = path[i]
            leaf(m, a, a + V((side * 0.045, -0.02, 0.005)), 0.032, shade(GREEN if i % 3 else OLIVE, 0.9 + 0.05 * (i % 4)))
    return m, dict(planes=FLOOR, reach=0.3)


makers = {"topiary": topiary, "trough": trough}
