"""Builds the rocks of space and writes each as plain lists (make.ts packs them):
    blender -b --factory-startup --python-exit-code 1 -P build.py -- <out directory> [name...]

The tools are the megacity's (../megacity/kit.py). A rock is a ball whose every place is moved in or
out along its way from the middle: lumps, craters with their rims, flat broken faces. Its longest
side is 2; it stands on y = 0. The broken moon is a ball of radius 1 round (0, 1, 0), a third of it
gone, with seven pieces beside it.
"""
import json
import math
import random
import sys
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "megacity"))

from mathutils import Vector, noise  # noqa: E402

import kit  # noqa: E402
from kit import Mesh, Stuff, ink, shade  # noqa: E402

stone = ink(134, 128, 121, stuff=Stuff.STONE)


def ball(cuts):
    """The ways to the corners of a ball of 20 x cuts x cuts even triangles, and those triangles."""
    g = (1 + math.sqrt(5)) / 2
    tops = [Vector(p).normalized() for p in (
        (-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g),
        (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1))]
    faces = ((0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4),
             (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8),
             (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1))
    ways, seen, triangles = [], {}, []

    def corner(p):
        p = p.normalized()
        key = tuple(round(v, 5) for v in p)
        if key not in seen:
            seen[key] = len(ways)
            ways.append(p)
        return seen[key]

    for a, b, c in ((tops[i], tops[j], tops[k]) for i, j, k in faces):
        def at(i, j):
            return corner(a + (b - a) * (i / cuts) + (c - a) * (j / cuts))
        for i in range(cuts):
            for j in range(cuts - i):
                triangles.append((at(i, j), at(i + 1, j), at(i, j + 1)))
                if i + j < cuts - 1:
                    triangles.append((at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)))
    return ways, triangles


def lumps(p, often, seed):
    return noise.fractal(p * often + Vector((seed, seed * 1.7, seed * 0.6)), 0.9, 2.1, 4)


def craters(chance, count, largest):
    """Struck all over: a few large, many small. Each (way to it, how wide in radians, how deep)."""
    made = []
    for _ in range(count):
        way = Vector([chance.gauss(0, 1) for _ in range(3)]).normalized()
        wide = largest * (0.28 + 0.72 * chance.random() ** 2.5)
        made.append((way, wide, wide * chance.uniform(0.16, 0.26)))
    return made


def struck(d, holes):
    """How far the craters move the ground here, and how much of a floor or a rim it is."""
    moved, floor, rim = 0.0, 0.0, 0.0
    for way, wide, deep in holes:
        x = d.angle(way, 0.0) / wide
        if x > 1.7:
            continue
        if x < 1:
            moved += deep * (max(x * x, 0.18) - 1)
            floor = max(floor, 1 - x)
        edge = math.exp(-((x - 1) / 0.2) ** 2)
        moved += deep * 0.32 * edge
        rim = max(rim, edge)
    return moved, floor, rim


def raised(mesh, cuts, out, paint, centre=Vector((0, 0, 0)), size=1.0, flat=False):
    """A ball moved in and out by `out(way)`; `paint(way, place)`. `flat`: its faces are flat."""
    ways, triangles = ball(cuts)
    places = [d * out(d) * size + centre for d in ways]
    if flat:
        for face in triangles:
            a, b, c = (places[i] for i in face)
            n = (b - a).cross(c - a)
            ids = [mesh.vert(places[i], n, paint(ways[i], places[i])) for i in face]
            mesh.tri(*ids, n)
        return
    ids = []
    for d, p in zip(ways, places):
        # The way up as finer ground than the corners has it.
        u = d.orthogonal().normalized()
        v = d.cross(u)
        e = 0.05
        across = [((d + w * e).normalized(), (d - w * e).normalized()) for w in (u, v)]
        a, b = ((one * out(one) - other * out(other)) for one, other in across)
        ids.append(mesh.vert(p, a.cross(b), paint(d, p)))
    for face in triangles:
        mesh.tri(*(ids[i] for i in face))


def settled(mesh):
    """Its longest side 2, its middle over the origin and its foot on the ground."""
    low = Vector([min(p[k] for p in mesh.p) for k in range(3)])
    high = Vector([max(p[k] for p in mesh.p) for k in range(3)])
    size = 2 / max(high - low)
    middle = (low + high) / 2
    mesh.p = [Vector(((p.x - middle.x) * size, (p.y - low.y) * size, (p.z - middle.z) * size))
              for p in mesh.p]
    return mesh


def asteroid(seed, form, holes, largest, rough):
    """`form(way)`: how far the plain shape reaches."""
    def make(far):
        chance = random.Random(seed)
        struck_by = craters(chance, holes, largest)

        def out(d):
            return form(d) * (1 + rough * lumps(d, 1.6, seed)
                              + 0.35 * rough * lumps(d, 5.0, seed + 3)) + 0.8 * struck(d, struck_by)[0]

        def paint(d, _):
            _, floor, rim = struck(d, struck_by)
            level = 1 + 0.3 * lumps(d, 3.2, seed + 9) - 0.22 * floor + 0.2 * rim
            return shade(stone, min(1.45, max(0.5, level)))

        mesh = Mesh()
        raised(mesh, 2 if far else 9, out, paint)
        return settled(mesh)
    return make


def oval(x, y, z):
    return lambda d: 1 / math.sqrt((d.x / x) ** 2 + (d.y / y) ** 2 + (d.z / z) ** 2)


def two_lobes(d):
    """Two that have settled against each other."""
    reach = []
    for at, r in ((Vector((-0.46, 0.05, 0)), 0.62), (Vector((0.5, -0.06, 0.05)), 0.56)):
        on = d.dot(at)
        reach.append(on + math.sqrt(on * on - at.length_squared + r * r))
    return math.log(sum(math.exp(9 * v) for v in reach)) / 9


def shard(seed, planes=11, stretch=(1.0, 0.72, 0.62)):
    """Broken faces all round."""
    chance = random.Random(seed)
    sides = [(Vector([chance.gauss(0, 1) for _ in range(3)]).normalized(), chance.uniform(0.62, 1.0))
             for _ in range(planes)]

    def form(d):
        q = Vector([v / s for v, s in zip(d, stretch)])
        reach = [h / q.dot(n) for n, h in sides if q.dot(n) > 0.05]
        # A little worn at the edges.
        return min(1.25, -math.log(sum(math.exp(-14 * v) for v in reach)) / 14)
    return form


def shattermoon(far):
    """A ball with a third of it gone: the broken face shows its layers, and pieces drift before it."""
    seed = 41
    chance = random.Random(seed)
    struck_by = craters(chance, 26, 0.34)
    gone = Vector((0.93, 0.24, 0.27)).normalized()
    middle = Vector((0, 1, 0))
    faces = shard(seed, 26, (1, 1, 1))
    layers = ((0.47, ink(142, 92, 70, stuff=Stuff.STONE)), (0.8, ink(116, 98, 88, stuff=Stuff.STONE)),
              (0.93, ink(152, 134, 116, stuff=Stuff.STONE)))

    def broken(d):
        """How far the broken face lies this way; beyond the ground where there is none."""
        on = d.dot(gone)
        if on <= 0.02:
            return 9.0
        return (0.26 + 0.16 * lumps(d, 2.2, seed) + 0.12 * (faces(d) - 0.8)) / on

    def ground(d):
        return 1 + 0.02 * lumps(d, 2.4, seed) + 0.7 * struck(d, struck_by)[0]

    def out(d):
        return max(0.12, min(ground(d), broken(d)))

    def paint(d, p):
        deep = (p - middle).length
        if broken(d) < ground(d):
            level = 1 + 0.35 * lumps(d, 6.0, seed + 5)
            wave = deep + 0.03 * lumps(d, 4.0, seed + 2)
            for edge, colour in layers:
                if wave < edge:
                    return shade(colour, level)
            return shade(stone, level)
        _, floor, rim = struck(d, struck_by)
        return shade(stone, min(1.4, max(0.55, 1 + 0.3 * lumps(d, 2.6, seed + 9) - 0.2 * floor + 0.2 * rim)))

    mesh = Mesh()
    raised(mesh, 3 if far else 11, out, paint, middle)
    aside = gone.orthogonal().normalized()
    over = gone.cross(aside)
    for piece in range(7):
        turn = piece * 2.4 + chance.uniform(-0.4, 0.4)
        spread = chance.uniform(0.15, 0.62)
        at = middle + gone * chance.uniform(0.72, 1.45) \
            + (aside * math.cos(turn) + over * math.sin(turn)) * spread
        size = 0.2 * (0.35 + 0.65 * chance.random())
        level = chance.uniform(0.8, 1.15)
        raised(mesh, 1 if far else 2, shard(seed + piece * 7, 9), lambda d, p: shade(stone, level), at, size,
               True)
    return mesh


makers = {
    "asteroid-a": asteroid(3, oval(1.0, 0.72, 0.8), 22, 0.42, 0.16),
    "asteroid-b": asteroid(8, oval(1.0, 0.44, 0.5), 18, 0.4, 0.2),
    "asteroid-c": asteroid(14, two_lobes, 20, 0.36, 0.1),
    "asteroid-d": asteroid(21, shard(5), 8, 0.3, 0.07),
    "shattermoon": shattermoon,
}


def finished(mesh):
    return kit.dump(mesh, *kit.openness(mesh, (), 0.5))


arguments = sys.argv[sys.argv.index("--") + 1:]
folder = Path(arguments[0])
folder.mkdir(parents=True, exist_ok=True)
for name in arguments[1:] or list(makers):
    shapes = {"near": finished(makers[name](False)), "far": finished(makers[name](True)), "pieces": []}
    (folder / f"{name}.json").write_text(json.dumps(shapes))
    print(name, len(shapes["near"]["index"]) // 3, len(shapes["far"]["index"]) // 3)
