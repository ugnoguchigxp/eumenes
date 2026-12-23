"""What lies in the station's fish tanks: stones, with corals and sponges grown on them. The colours are what they are in
white light; the water takes the red out of them (../../src/parts/ringtown/aqua-glsl.ts)."""
import math

from mathutils import Matrix
from mathutils.bvhtree import BVHTree

from base import rolling
from kit import TAU, Mesh, Stuff, V, ink, shade

ROCK = ink(142, 136, 126, stuff=Stuff.STONE)
ROSE = ink(240, 146, 132, tint=0.4, stuff=Stuff.PLASTIC)
OCHRE = ink(238, 194, 112, tint=0.4, stuff=Stuff.PLASTIC)
LILAC = ink(222, 172, 226, tint=0.4, stuff=Stuff.PLASTIC)


def ball(steps):
    """The corners and faces of a ball of twenty faces, each cut in four `steps` times."""
    g = (1 + math.sqrt(5)) / 2
    points = [V(p).normalized() for p in (
        (-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g),
        (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1))]
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
             (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(steps):
        half, cut = {}, []

        def between(a, b):
            key = (min(a, b), max(a, b))
            if key not in half:
                half[key] = len(points)
                points.append((points[a] + points[b]).normalized())
            return half[key]

        for a, b, c in faces:
            ab, bc, ca = between(a, b), between(b, c), between(c, a)
            cut += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        faces = cut
    return points, faces


def lump(steps, at, paint):
    """A ball drawn out to `at(way)`: the metres from its middle that way."""
    m = Mesh()
    ways, faces = ball(steps)
    points = [w * at(w) for w in ways]
    normals = [V((0, 0, 0)) for _ in points]
    for a, b, c in faces:
        n = (points[b] - points[a]).cross(points[c] - points[a])
        for i in (a, b, c):
            normals[i] += n
    for p, n in zip(points, normals):
        m.vert(p, n, paint(p) if callable(paint) else paint)
    m.tris = list(faces)
    return m


def stone(seed, flat):
    """Broken off along a dozen planes, and worn since."""
    random = rolling(seed)
    planes = []
    for i in range(13):
        h = 1 - 2 * (i + 0.5) / 13
        t = i * 2.4 + 0.7 * random()
        r = math.sqrt(1 - h * h)
        planes.append((V((r * math.cos(t), h, r * math.sin(t))), (0.36 + 0.13 * random()) * (flat if abs(h) > 0.55 else 1.0)))

    def at(way):
        return min(d / max(way.dot(n), 0.2) for n, d in planes)

    return lump(2, at, lambda p: shade(ROCK, 0.82 + 0.34 * max(-0.4, min(1.0, 0.5 + p.y * 1.6)) + 0.1 * math.sin(p.x * 23 + p.z * 17)))


def horn(paint):
    """A coral of branches that fork, 0.3 m high."""
    m = Mesh()
    random = rolling(5)

    def grow(foot, way, long_, thick, left):
        tip = foot + way * long_
        m.tube([foot, tip], [thick, thick * 0.74], 4, [shade(paint, 0.62 + 0.14 * (3 - left)), shade(paint, 0.78 + 0.16 * (3 - left))])
        if not left:
            top = m.vert(tip + way * thick, way, shade(paint, 1.45))
            for k in range(4):
                m.tri(top - 4 + k, top - 4 + (k + 1) % 4, top, way)
            return
        turn = random() * TAU
        for k in range(2):
            out = V((math.cos(turn + k * math.pi), 0.0, math.sin(turn + k * math.pi)))
            grow(tip - way * thick * 0.4, (way + out * (0.5 + 0.25 * random()) + V((0, 0.12, 0))).normalized(), long_ * (0.74 + 0.16 * random()), thick * 0.78, left - 1)

    for k in range(3):
        t = k * TAU / 3 + 0.4
        grow(V((0, -0.01, 0)), V((math.cos(t) * 0.62, 1.0, math.sin(t) * 0.62)).normalized(), 0.115, 0.021, 2)
    return m


def plate(paint):
    """A shelf that a coral spreads out from the rock, 0.6 m across: it leaves to +z."""
    m = Mesh()
    sides = 13

    def ring(r, y, wave):
        return [V((math.sin(t) * r * (1 + 0.1 * math.sin(3 * t + 1)), y + wave * math.sin(5 * t), math.cos(t) * r * 0.86 + 0.2)) for t in (TAU * k / sides for k in range(sides))]

    under, rim, inner = ring(0.05, -0.1, 0), ring(0.3, 0.04, 0.014), ring(0.13, 0.004, 0.004)
    for a, b, tone, up in ((under, rim, 0.55, -1), (rim, inner, 1.0, 1)):
        ids = [[m.vert(p, V((p.x * 0.4 * -up, up, (p.z - 0.2) * 0.4 * -up)), shade(paint, tone * (1.35 if row is rim and up > 0 else 0.85))) for p in row] for row in (a, b)]
        for k in range(sides):
            j = (k + 1) % sides
            m.quad_i(ids[0][k], ids[0][j], ids[1][j], ids[1][k], V((0, up, 0)))
    m.face(inner, shade(paint, 0.72), (0, 1, 0))
    return m


def pipe(paint):
    """One pipe of a sponge, 0.34 m high, open at its top."""
    m = Mesh()
    m.turned((0, 0, 0), [(0.034, 0.0), (0.05, 0.16), (0.046, 0.33), (0.034, 0.335), (0.026, 0.24)], 8,
             [shade(paint, 0.7), shade(paint, 0.95), shade(paint, 1.35), shade(paint, 0.3)], smooth=60)
    return m


def standing(rock, places):
    """The stones as they lie, for what grows on them to be put on their skin."""
    corners, faces = [], []
    for x, y, z, turn, lean, size, _ in places:
        # (As ../../src/parts/megacity/load.ts lays a piece: leaned first, then turned.)
        to = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Y") @ Matrix.Rotation(lean, 4, "X") @ Matrix.Scale(size, 4)
        base = len(corners)
        corners += [to @ p for p in rock.p]
        faces += [tuple(base + i for i in t) for t in rock.tris]
    return BVHTree.FromPolygons(corners, faces, all_triangles=True)


def rockery(far):
    """2.6 m along the glass (its front, +z), 1.6 m high."""
    m = Mesh()
    if far:
        for x, z, wide, high in ((-0.6, -0.1, 0.72, 1.15), (0.1, -0.2, 0.5, 1.55), (0.68, 0.0, 0.62, 0.9)):
            start = len(m.p)
            piece = lump(0, lambda w: 1.0, shade(ROCK, 0.95))
            m.p += [V((x + p.x * wide, max(0.0, p.y) * high, z + p.z * 0.58)) for p in piece.p]
            m.n += piece.n
            m.paint += piece.paint
            m.tris += [tuple(i + start for i in t) for t in piece.tris]
        return m, dict(planes=("floor",), reach=0.5)
    # The sand is heaped up round their feet.
    m.turned((0, 0, 0), [(1.3, 0.0), (0.95, 0.06), (0.0, 0.08)], 12, ink(168, 156, 132, stuff=Stuff.STONE), smooth=80)
    for p in m.p:
        p.z *= 0.58
    # One stone, turned and laid on its side: nobody sees that they are all the same.
    rock = stone(11, 0.8)

    def lying(x, z, turn, lean, size):
        low = min(p.y * math.cos(lean) - p.z * math.sin(lean) for p in rock.p)
        return (x, -low * size - 0.02, z, turn, lean, size, 0.9)

    stones = [lying(-0.55, -0.1, 0.3, 0.0, 1.45), lying(0.5, -0.06, 1.1, 2.9, 1.25), lying(0.98, 0.26, 4.0, 1.4, 0.55),
              lying(-0.92, 0.42, 5.2, 3.1, 0.5), lying(0.16, 0.5, 2.6, 0.2, 0.46),
              (0.1, 1.12, -0.18, 2.2, 0.15, 0.95, 1.0), (-0.42, 1.12, -0.1, 3.6, 2.7, 0.72, 1.0)]
    m.repeat(rock, stones)
    skin = standing(rock, stones)

    def on(x, z, turn, size, leaning=0.45):
        """On the stones below that place, leaning the way they do there."""
        hit, n, _, _ = skin.ray_cast(V((x, 5, z)), V((0, -1, 0)))
        lean = math.acos(max(-1.0, min(1.0, n.y))) * leaning
        return (x, hit.y - 0.012, z, math.atan2(n.x, n.z) if lean > 0.05 else turn, lean, size, 0.95)

    def before(x, y, turn, size):
        """On their front at that height, growing out of it."""
        hit, _, _, _ = skin.ray_cast(V((x, y, 5)), V((0, 0, -1)))
        return (x, y, hit.z - 0.1 * size, turn, 0.1, size, 0.9)

    m.repeat(horn(ROSE), [on(-0.72, 0.2, 0.3, 1.6), on(-1.0, -0.05, 2.0, 1.15), on(0.2, 0.02, 4.1, 1.25), on(1.0, 0.3, 1.2, 1.0), on(0.74, 0.0, 5.0, 1.45)])
    m.repeat(plate(OCHRE), [before(0.34, 1.0, 0.25, 0.95), before(0.16, 0.8, -0.3, 0.8), before(0.62, 0.62, 0.45, 0.8), before(-0.62, 0.5, -0.2, 0.9)])
    pipes = []
    for cx, cz, own in ((-0.3, 0.34, 1.0), (0.84, 0.16, 0.8)):
        for i in range(6):
            a, r = i * 2.4, 0.07 * math.sqrt(i) * own
            x, y, z, *_ = on(cx + math.sin(a) * r, cz + math.cos(a) * r, 0, 1)
            pipes.append((x, y, z, a, 0.12 * math.sqrt(i), (1.25 - 0.13 * i) * own, 0.9))
    m.repeat(pipe(LILAC), pipes)
    return m, dict(planes=("floor",), reach=0.4)


makers = {"rockery": rockery}
