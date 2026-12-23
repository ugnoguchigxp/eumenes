"""A barrel and a chest, standing about their middles."""
import math

from base import BRASS, FLOOR, IRON, IRON_WORN, ROPE, WOOD, WOOD_UP, rivet, rolling, smooth
from kit import TAU, Mesh, V, shade


def barrel(far):
    """0.62 x 0.88 m: eighteen staves, four hoops of iron, a sunk head of boards."""
    m = Mesh()
    high = 0.88

    def r(y):
        return 0.25 + 0.052 * math.sin(math.pi * y / high)

    def hoop(y0, y1, sides):
        m.turned((0, 0, 0), [(r(y0), y0), (r(y0) + 0.008, y0 + 0.006), (r(y1) + 0.008, y1 - 0.006), (r(y1), y1)],
                 sides, IRON, smooth=30)

    hoops = ((0.035, 0.088), (0.212, 0.258), (0.622, 0.668), (0.792, 0.845))
    if far:
        m.turned((0, 0, 0), [(r(0), 0.0), (r(0.44) + 0.006, 0.44), (r(high), high), (0.0, high - 0.02)], 7,
                 WOOD_UP, smooth=50)
        for y0, y1 in ((0.06, 0.13), (0.75, 0.82)):
            m.turned((0, 0, 0), [(r(y0) - 0.01, y0), (r(y0) + 0.009, y0), (r(y1) + 0.009, y1), (r(y1) - 0.01, y1)], 7,
                     IRON, smooth=30)
        return m, dict(planes=FLOOR, reach=0.3)
    random = rolling(7)
    staves = 18
    rows = (0.0, 0.09, 0.25, 0.44, 0.63, 0.79, high)
    for k in range(staves):
        tone = shade(WOOD_UP, 0.8 + 0.45 * random())
        across = ((0.0, -0.007), (0.09, 0.0), (0.5, 0.0015), (0.91, 0.0), (1.0, -0.007))
        ids = []
        for y in rows:
            lean = -(r(min(high, y + 0.01)) - r(max(0.0, y - 0.01))) / 0.02
            row = []
            for i, (at, deep) in enumerate(across):
                a = TAU * (k + at) / staves
                rad = r(y) + deep
                edge = i in (0, len(across) - 1)
                row.append(m.vert((math.cos(a) * rad, y, math.sin(a) * rad), (math.cos(a), lean, math.sin(a)),
                                  shade(tone, 0.72) if edge else tone))
            ids.append(row)
        for j in range(len(rows) - 1):
            for i in range(len(across) - 1):
                middle = TAU * (k + 0.5) / staves
                m.quad_i(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i],
                         (math.cos(middle), 0, math.sin(middle)))
    # The staves stand a little proud of the head: their tops, and the wall down to it.
    top = r(high)
    head = top - 0.028
    for k in range(staves):
        ends = [V((math.cos(TAU * j / staves) * head, high, math.sin(TAU * j / staves) * head)) for j in (k, k + 1)]
        outer, inner = [], []
        for at, deep in ((0.0, -0.007), (0.09, 0.0), (0.5, 0.0015), (0.91, 0.0), (1.0, -0.007)):
            a = TAU * (k + at) / staves
            outer.append(m.vert((math.cos(a) * (top + deep), high, math.sin(a) * (top + deep)), (0, 1, 0), shade(WOOD_UP, 1.15)))
            inner.append(m.vert(ends[0].lerp(ends[1], at), (0, 1, 0), shade(WOOD_UP, 1.15)))
        for i in range(4):
            m.quad_i(outer[i], outer[i + 1], inner[i + 1], inner[i], (0, 1, 0))
        middle = -(ends[0] + ends[1])
        down = V((0, 0.042, 0))
        m.face([ends[0] - down, ends[1] - down, ends[1], ends[0]], shade(WOOD_UP, 0.7), (middle.x, 0, middle.z))
    cuts = (-head, -head * 0.5, 0.0, head * 0.45, head)
    for i, (x0, x1) in enumerate(zip(cuts, cuts[1:])):
        x0, x1 = x0 + (0.003 if i else 0), x1 - (0.003 if i < 3 else 0)
        xs = [x0 + (x1 - x0) * t / 3 for t in range(4)]
        points = [(x, high - 0.038, math.sqrt(max(0.0, head ** 2 - x * x))) for x in xs]
        points += [(x, high - 0.038, -math.sqrt(max(0.0, head ** 2 - x * x))) for x in reversed(xs)]
        m.face(points, shade(WOOD, 0.85 + 0.2 * (i % 2)), (0, 1, 0))
    m.disc((0, high - 0.042, 0), head, staves, shade(WOOD, 0.3), normal=(0, 1, 0))
    for y0, y1 in hoops:
        hoop(y0, y1, 26)
    # Rivets where each hoop is closed, and the bung.
    head_ = rivet(0.009)
    for i, (y0, y1) in enumerate(hoops):
        for d in (-0.02, 0.02):
            a = 1.25 + i * 0.12 + d / 0.3
            rad = r((y0 + y1) / 2) + 0.006
            m.repeat(head_, [(math.cos(a) * rad, (y0 + y1) / 2, math.sin(a) * rad, math.pi / 2 - a, 0, 1, 0.9)])
    a = 1.75
    m.turned((math.cos(a) * r(0.44), 0.44, math.sin(a) * r(0.44)), [(0.032, -0.004), (0.028, 0.012), (0.0, 0.014)], 10,
             shade(WOOD, 1.25), axis=(math.cos(a), 0, math.sin(a)), smooth=30)
    return m, dict(planes=FLOOR, reach=0.3)


def chest(far):
    """A boarded box 0.80 x 0.55 x 0.60 m over its rope handles, iron at its corners."""
    m = Mesh()
    hx, hz, high = 0.362, 0.29, 0.55
    if far:
        m.box((-hx, 0.0, -hz), (hx, high, hz), WOOD, skip="-y")
        for x in (-0.2, 0.2):
            m.box((x - 0.022, 0.0, -hz - 0.006), (x + 0.022, high + 0.006, hz + 0.006), IRON, skip="-y -x +x")
        for s in (-1, 1):
            m.beam((s * 0.392, 0.24, -0.09), (s * 0.392, 0.24, 0.09), 0.02, 0.03, ROPE, caps=True)
        return m, dict(planes=FLOOR, reach=0.3)
    random = rolling(23)
    core = shade(WOOD, 0.35)
    m.box((-hx + 0.01, 0.0, -hz + 0.01), (hx - 0.01, high - 0.01, hz - 0.01), core, skip="-y")
    bands = ((0.012, 0.136), (0.144, 0.268), (0.276, 0.400), (0.414, 0.55))
    for s in (-1, 1):
        for y0, y1 in bands:
            tone = shade(WOOD, 0.82 + 0.4 * random())
            a, b = sorted((s * (hz - 0.012), s * hz))
            m.box((-hx + 0.012, y0, a), (hx - 0.012, y1, b), tone, chamfer=0.004, skip="-z" if s > 0 else "+z")
            a, b = sorted((s * (hx - 0.012), s * hx))
            m.box((a, y0, -hz), (b, y1, hz), shade(tone, 0.92), chamfer=0.004)
    cuts = (-hz, -0.146, -0.002, 0.142, hz)
    for z0, z1 in zip(cuts, cuts[1:]):
        m.box((-hx + 0.012, high - 0.012, z0 + 0.003), (hx - 0.012, high, z1 - 0.003), shade(WOOD, 0.85 + 0.35 * random()),
              chamfer=0.004, skip="-y")
    # Iron plates round each corner, with their rivets.
    stud = rivet(0.008)
    long, thick = 0.085, 0.006
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y0, y1 in ((0.0, long), (high - long, high + thick)):
                a, b = sorted((sx * (hx - long), sx * (hx + thick)))
                c, d = sorted((sz * hz, sz * (hz + thick)))
                m.box((a, y0, c), (b, y1, d), IRON, chamfer=0.002, skip="-z" if sz > 0 else "+z")
                a, b = sorted((sx * hx, sx * (hx + thick)))
                c, d = sorted((sz * (hz - long), sz * (hz + thick)))
                m.box((a, y0, c), (b, y1, d), IRON, chamfer=0.002, skip="-x" if sx > 0 else "+x")
                mid = 0.03 if y0 == 0 else high - 0.03
                m.repeat(stud, [(sx * (hx - 0.06), mid, sz * (hz + thick), 0 if sz > 0 else math.pi, 0, 1, 0.9),
                                (sx * (hx + thick), mid, sz * (hz - 0.06), sx * math.pi / 2, 0, 1, 0.9)])
            a, b = sorted((sx * (hx - long), sx * (hx + thick)))
            c, d = sorted((sz * (hz - long), sz * (hz + thick)))
            m.box((a, high, c), (b, high + thick, d), IRON, chamfer=0.002, skip="-y")
    # Two straps over the lid, the shadow of the lid's seam, the hasp and its staple.
    for x in (-0.19, 0.19):
        for s in (-1, 1):
            c, d = sorted((s * hz, s * (hz + 0.004)))
            m.box((x - 0.02, 0.012, c), (x + 0.02, high, d), IRON_WORN, skip="-z" if s > 0 else "+z")
            m.repeat(stud, [(x, y, s * (hz + 0.004), 0 if s > 0 else math.pi, 0, 0.8, 0.9) for y in (0.06, 0.34, 0.49)])
        m.box((x - 0.02, high, -hz - 0.004), (x + 0.02, high + 0.004, hz + 0.004), IRON_WORN, skip="-y")
    m.box((-0.035, 0.405, hz), (0.035, 0.49, hz + 0.007), BRASS, chamfer=0.003, skip="-z")
    m.box((-0.02, 0.35, hz), (0.02, 0.405, hz + 0.008), BRASS, chamfer=0.003, skip="-z")
    m.torus((0, 0.365, hz + 0.013), 0.015, 0.004, 10, 5, IRON_WORN, axis=(1, 0, 0))
    # Rope handles at its ends, through two eyes each.
    for s in (-1, 1):
        for z in (-0.1, 0.1):
            m.turned((s * hx, 0.34, z), [(0.028, 0.0), (0.024, 0.008), (0.012, 0.01), (0.0, 0.01)], 10, IRON_WORN, axis=(s, 0, 0))
        path = smooth([(s * 0.366, 0.345, -0.1), (s * 0.385, 0.33, -0.1), (s * 0.388, 0.255, -0.06), (s * 0.388, 0.232, 0.0),
                       (s * 0.388, 0.255, 0.06), (s * 0.385, 0.33, 0.1), (s * 0.366, 0.345, 0.1)], 3)
        m.tube(path, 0.012, 6, ROPE, cap0=True, cap1=True)
        for z in (-0.1, 0.1):
            m.turned((s * 0.386, 0.305, z), [(0.0, -0.02), (0.017, -0.012), (0.017, 0.012), (0.0, 0.02)], 8, shade(ROPE, 0.8))
    return m, dict(planes=FLOOR, reach=0.28)


makers = {"barrel": barrel, "chest": chest}
