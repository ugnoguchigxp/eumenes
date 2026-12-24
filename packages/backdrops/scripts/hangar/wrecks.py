"""What lies in the scrapyard, each a file of its own as plain lists (make.ts packs them):
    -- <out directory> [name...]

What is left of the machine (./machine.py): one that sits against the wall, and parts torn off others, turned so that
they lie as they would come to rest; heaps of broken plates, girders and pipes, pressed bales, and the crane's claw.
In metres, +z up, the front to -y. What sits against the wall has its back at y 0, all else lies about its middle.
"""
import json
import math
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
for tools_ in (here.parent / "megacity", here):
    sys.path.insert(0, str(tools_))

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy  # noqa: E402
from mathutils import Matrix, Vector as V, noise  # noqa: E402
from mathutils.geometry import convex_hull_2d  # noqa: E402

import tools  # noqa: E402
from cut import dump, joined, looked, openness, roofed, tree_of  # noqa: E402
from machine import machine  # noqa: E402
from metres import K, UP  # noqa: E402
from tools import MATS, M, Dice, Part, lathe, loft, tube  # noqa: E402

began = time.time()
args = sys.argv[sys.argv.index("--") + 1:]
out = Path(args[0])
out.mkdir(parents=True, exist_ok=True)
wanted = set(args[1:])
scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
materials = [bpy.data.materials.new(name) for name in MATS]
#: From where what lies about is seen, whichever way it is turned; and what sits against the wall: metres before it, along it, up.
ROUND = [V((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) * 13 for e in (0.04, 0.2, 0.5) for a in (math.tau * k / 14 for k in range(14))]
BEFORE = [V((x, y, 1.6)) for y in (-11.5, -14, -16.5) for x in (-34, -18, -9, -4, 0, 4, 9, 18, 34)]


def rot(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 4, axis)


# ---- What is left of a machine --------------------------------------------------------------------------
made = machine(materials)
pieces = [o for o in scene.objects if o.type == "MESH"]


def piece_of(o):
    """The name of the piece, .L or .R after it."""
    name, tail = o.name.split(".")[:2]
    return name.removesuffix("-bones") + (f".{tail}" if tail in "LR" else "")


def islands(bm):
    """The corners of each thing in it that hangs together."""
    left, found = set(bm.verts), []
    while left:
        # (By their order: a set has none that lasts from one run to the next.)
        one = min(left, key=lambda v: v.index)
        left.remove(one)
        island, todo = [], [one]
        while todo:
            v = todo.pop()
            island.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w in left:
                    left.remove(w)
                    todo.append(w)
        found.append(island)
    return found


def worn(o, name, dice, shed, dent, floor=None):
    """A copy of it where it stands now, as an object of its own: `shed`, a share of its plates, are gone, and those that
    would reach under the `floor`; the others dented by `dent` metres."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    armour = o["kind"] == "armour" and not o.name.split(".")[0].endswith("-bones")
    # (The bolts are flat and by themselves: nobody misses them here.)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if len(f.verts) == 6 and all(len(e.link_faces) == 1 for e in f.edges)], context="FACES")
    where = o.matrix_world
    if armour:
        bm.verts.index_update()
        gone = []
        for island in islands(bm):
            if dice() < shed or (floor is not None and min((where @ v.co).z for v in island) < floor):
                gone += island
        bmesh.ops.delete(bm, geom=gone, context="VERTS")
    for v in bm.verts:
        v.co = where @ v.co
        if armour:
            v.co += noise.noise_vector(v.co * 0.8 + V((0, 0, len(name) * 3.1))) * dent + noise.noise_vector(v.co * 2.3) * dent * 0.4
    if where.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return standing(mesh, name, o["kind"])


def standing(mesh, name, kind="frame"):
    """The mesh as an object, its edges sharp where they are."""
    if not mesh.materials:
        for one in materials:
            mesh.materials.append(one)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=math.radians(38))
    o = bpy.data.objects.new(name, mesh)
    o["kind"] = kind
    scene.collection.objects.link(o)
    w = o.modifiers.new("n", "WEIGHTED_NORMAL")
    w.keep_sharp = True
    w.weight = 80
    return o


def posed(turns):
    """The machine with its joints turned so: by a piece's name, a matrix."""
    for name, (hub, _) in made.items():
        if not name.split(".")[0].endswith("-bones"):
            hub.rotation_mode = "QUATERNION"
            hub.rotation_quaternion = turns.get(name, Matrix.Identity(4)).to_quaternion()
    bpy.context.view_layer.update()


def taken(label, names, seed, shed=0.0, dent=0.05, bare=(), floor=None):
    """Those pieces of it as they are now; of the `bare` ones the frame alone."""
    dice = Dice(seed)
    there = [o for o in pieces if piece_of(o) in names and not (piece_of(o) in bare and o["kind"] == "armour" and not o.name.split(".")[0].endswith("-bones"))]
    return [worn(o, f"{label}-{i}", dice, shed, dent, floor) for i, o in enumerate(there)]


def corners(objects):
    return [o.matrix_world @ v.co for o in objects for v in o.data.vertices]


def moved(objects, matrix):
    for o in objects:
        o.data.transform(matrix @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()


def middled(objects):
    """Its foot on the floor and its middle over the middle."""
    pts = corners(objects)
    low, high = (V([f(p[k] for p in pts) for k in range(3)]) for f in (min, max))
    moved(objects, Matrix.Translation((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z)))


def rested(objects, down, broad=0.12):
    """Lays it down: on a side of it that is broad enough to hold it, about the one that looks to `down` now; its length along x.
    The more `broad` counts, the further it may turn to lie on more of itself."""
    pts = corners(objects)
    weight, area = V((0, 0, 0)), 0.0
    for o in objects:
        for f in o.data.polygons:
            weight += (o.matrix_world @ f.center) * f.area
            area += f.area
    weight /= area
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    ways = {tuple(round(c, 2) for c in f.normal): f.normal.copy() for f in bm.faces if f.calc_area() > 1e-4}
    bm.free()
    best = None
    for n in ways.values():
        far = max(p.dot(n) for p in pts)
        u = n.orthogonal().normalized()
        w = n.cross(u)
        foot = [(p.dot(u), p.dot(w)) for p in pts if p.dot(n) > far - 0.03]
        ring = [V(foot[k]) for k in convex_hull_2d(foot)] if len(foot) > 2 else []
        if len(ring) < 3:
            continue
        at = V((weight.dot(u), weight.dot(w)))
        inside = min((b - a).normalized().cross(at - a) for a, b in zip(ring, ring[1:] + ring[:1]))
        if inside < 0.12:
            continue
        size = sum(a.cross(b) for a, b in zip(ring, ring[1:] + ring[:1])) / 2
        score = n.dot(down.normalized()) + broad * min(size, 8) + 0.6 * min(inside, 1)
        if best is None or score > best[0]:
            best = (score, n.copy(), inside, size)
    print(f"[rest] looks {best[1].dot(down.normalized()):.2f} the way asked, {best[2]:.2f} m within its foot of {best[3]:.1f} m2", flush=True)
    moved(objects, best[1].rotation_difference(-UP).to_matrix().to_4x4())
    pts = corners(objects)
    turn = max(range(0, 180, 5), key=lambda a: max(p.x * math.cos(math.radians(a)) + p.y * math.sin(math.radians(a)) for p in pts) - min(p.x * math.cos(math.radians(a)) + p.y * math.sin(math.radians(a)) for p in pts))
    moved(objects, rot("Z", -turn))
    middled(objects)


ARM = ("shoulder", "upperarm", "forearm", "hand")
LEG = ("thigh", "shin", "foot", "ankle")


def lowest(names):
    return min(p.z for p in corners([o for o in pieces if piece_of(o) in names]))


def halved(low, high, over):
    """Where between the two `over` turns from true to false."""
    for _ in range(18):
        mid = (low + high) / 2
        low, high = (mid, high) if over(mid) else (low, mid)
    return (low + high) / 2


def hulk():
    """It slid down the wall: its knees up, one more than the other, its head on its chest, an arm gone and most of its armour."""
    lean = {"hips": -17, "belly": 9, "chest": 7}
    turns = {name: rot("X", by) for name, by in lean.items()}
    turns["chest"] = rot("Y", 4) @ turns["chest"]
    turns["neck"], turns["head"] = rot("X", 16), rot("Z", 14) @ rot("X", 20) @ rot("Y", 9)
    posed(turns)
    # (On its frame: what armour hung lower has given way.)
    seat = min(p.z for p in corners([o for o in pieces if o.name.startswith("hips-bones")]))
    for tail, up, out_ in ((".L", -163, 2), (".R", -152, -4)):
        def legs(shin):
            turns["thigh" + tail] = rot("X", -lean["hips"]) @ rot("Z", out_) @ rot("X", up)
            turns["shin" + tail] = rot("X", shin - up)
            # (Its sole lies flat.)
            turns["foot" + tail] = rot("X", -shin)
            posed(turns)
            return lowest(("foot" + tail, "ankle" + tail)) < seat
        legs(halved(0, -88, legs))
    whole = sum(lean.values())

    def arm(low):
        turns["upperarm.L"] = rot("X", -whole) @ rot("Y", -16) @ rot("X", 6)
        turns["forearm.L"] = rot("X", low - 6)
        posed(turns)
        return lowest(("hand.L", "forearm.L")) < seat
    arm(halved(-10, -96, arm))
    sides = {tail: [name + tail for name in LEG] for tail in (".L", ".R")}
    bare = ("belly", "thigh.R", "shin.L", "foot.R", "ankle.R", "forearm.L", "upperarm.L", "hand.L", "neck")
    parts = {
        "hulkbody": taken("hulkbody", ("chest", "neck", "head", "cabin"), 3, 0.3, 0.06, bare),
        "hulkseat": taken("hulkseat", ("hips", "belly", "pack"), 9, 0.2, 0.05, bare, seat - 0.02),
        "hulkarm": taken("hulkarm", [name + ".L" for name in ARM], 2, 0.2, 0.05, bare),
        "hulkleft": taken("hulkleft", sides[".L"], 6, 0.25, 0.06, bare),
        "hulkright": taken("hulkright", sides[".R"], 5, 0.25, 0.06, bare)}
    pts = corners([o for some in parts.values() for o in some])
    back = max(p.y for p in pts)
    for some in parts.values():
        moved(some, Matrix.Translation((0, -back - 0.02, -seat)))
    print(f"[hulk] {max(p.z for p in pts) - seat:.2f} m high, its feet {back - min(p.y for p in pts):.2f} m before the wall", flush=True)
    return parts


def wrecktorso():
    posed({"belly": rot("Y", 6)})
    objects = taken("wrecktorso", ("chest", "belly", "cabin", "pack"), 4, 0.22, 0.09)
    # (So large a thing on a small foot would look as if it hung there.)
    rested(objects, V((0.35, 1, 0)), 0.6)
    return objects


def wreckhead():
    posed({"head": rot("Y", 12)})
    objects = taken("wreckhead", ("neck", "head"), 8, 0.12, 0.03)
    rested(objects, V((1, 0.4, -0.3)))
    return objects


def wreckarm():
    posed({"forearm.L": rot("X", -52), "hand.L": rot("X", -18)})
    objects = taken("wreckarm", [name + ".L" for name in ARM], 7, 0.3, 0.05, ("upperarm.L",))
    rested(objects, V((1, 0, 0)))
    return objects


def wreckleg():
    posed({"shin.L": rot("X", 38), "foot.L": rot("X", 24)})
    objects = taken("wreckleg", [name + ".L" for name in LEG], 12, 0.35, 0.06, ("thigh.L",))
    rested(objects, V((1, 0.3, 0)))
    return objects


# ---- Scrap ----------------------------------------------------------------------------------------------
#: What broken plates are painted with; more of what stands more often.
PLATES = ("white", "green", "gray", "gray", "gray", "hull", "hull", "ochre", "dark", "dark")


def plates_():
    """The machine's own plates by themselves, each flat across its thinnest way, about its middle: corners and faces in metres."""
    posed({})
    found = []
    for o in pieces:
        if o["kind"] != "armour" or ".R." in o.name or "-bones" in o.name or piece_of(o) == "cabin":
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.index_update()
        for island in islands(bm):
            faces = [f for f in bm.faces if f.verts[0] in set(island)]
            pts = [v.co.copy() for v in island]
            mid = sum(pts, V((0, 0, 0))) / len(pts)
            _, axes = numpy.linalg.eigh(numpy.cov(numpy.array([p - mid for p in pts]).T))
            thin, across, along = (V(axes[:, k]) for k in range(3))
            turn = Matrix((along, thin.cross(along), thin))
            flat = [turn @ (p - mid) for p in pts]
            size = [max(p[k] for p in flat) - min(p[k] for p in flat) for k in range(3)]
            if 0.8 < size[0] < 3.4 and size[1] > 0.4 and size[2] < 1.2 and len(faces) < 80:
                at = {v: i for i, v in enumerate(island)}
                found.append((flat, [([at[v] for v in f.verts], f.material_index) for f in faces]))
        bm.free()
    print(f"[plates] {len(found)} of the machine's own, {sum(len(f) for _, f in found) / len(found):.0f} faces each", flush=True)
    return found


OWN = plates_()


class Junk:
    """One thing among many, put where `matrix` says; all given in metres."""

    def __init__(self, part, matrix, dice):
        self.part, self.at, self.dice = part, matrix, dice

    def spot(self, x, y, z):
        return self.at @ V((x, y, z)) * K

    def between(self, low, high):
        return low + (high - low) * self.dice()

    def own(self, size):
        """One of the machine's plates, as large as it was, crumpled."""
        points, faces = OWN[int(self.dice() * len(OWN))]
        bm = bmesh.new()
        seed = V((self.dice() * 40, 0, 0))
        up = 1 if self.dice() < 0.6 else -1
        made = [bm.verts.new(self.spot(*(V((p.x, p.y * up, p.z * up)) + noise.noise_vector(p * 1.1 + seed) * 0.16))) for p in points]
        for ids, mat in faces:
            bm.faces.new([made[i] for i in ids]).material_index = mat
        self.part.take(bm, "frame")

    def plate(self, size):
        """Torn out of something: four uneven sides, bent once across."""
        some = self.between
        long, wide, bend = size * some(0.9, 1.7), size * some(0.45, 0.95), size * some(-0.34, 0.34)
        ends = [(-long / 2 * some(0.8, 1.1), some(0.55, 1), some(0.6, 1)), (some(-0.2, 0.2) * long, some(0.85, 1.1), some(0.8, 1.1)), (long / 2 * some(0.8, 1.1), some(0.3, 1), some(0.5, 1))]
        rings = []
        for (x, a, b), z in zip(ends, (some(-0.1, 0.1) * size, bend, some(-0.1, 0.1) * size)):
            rings.append([self.spot(x + s * some(0, 0.12), y * wide / 2, z + t) for s, y, t in ((1, -a, 0), (-1, b, 0), (-1, b, 0.03), (1, -a, 0.03))])
        loft(self.part, rings, PLATES[int(self.dice() * len(PLATES))], bevel=0)

    def girder(self, size):
        long, wide, web = size * self.between(1.5, 2.9) / 2, self.between(0.13, 0.2), 0.03
        bent = self.between(-0.3, 0.3)
        outline = [(-wide, -wide), (wide, -wide), (wide, web - wide), (web, web - wide), (web, wide - web), (wide, wide - web), (wide, wide), (-wide, wide)]
        loft(self.part, [[self.spot(x, y, z + lift) for y, z in outline] for x, lift in ((-long, bent), (0, 0), (long, 0))], "ochre" if self.dice() < 0.4 else "gray", bevel=0)

    def pipe(self, size):
        long, r = size * self.between(1.3, 2.7) / 2, self.between(0.04, 0.13)
        points = [self.spot(-long, 0, 0), self.spot(self.between(-0.2, 0.3) * long, 0, 0), self.spot(long, self.between(-0.7, 0.7) * long, self.between(-0.2, 0.3))]
        tube(self.part, points, r * K, "dark" if self.dice() < 0.5 else "steel", 6)

    def turned(self, rows, mat, seg):
        lathe(self.part, self.spot(0, 0, 0), self.at.to_3x3() @ UP, [(r * K, h * K) for r, h in rows], mat, seg)

    def wheel(self, size):
        r = self.between(0.3, 0.55) * min(1, size)
        self.turned(((r * 0.25, -0.06), (r * 0.78, -0.02), (r * 0.8, -0.14), (r, -0.14), (r, 0.14), (r * 0.8, 0.14), (r * 0.78, 0.04), (r * 0.25, 0.1)), "dark", 10)

    def drum(self, size):
        r = 0.29
        self.turned(((r, -0.44), (r, -0.16), (r + 0.02, -0.14), (r, -0.12), (r, 0.44), (r - 0.03, 0.41)), "ochre" if self.dice() < 0.5 else "gray", 9)

    def case(self, size):
        a, b, c = (self.between(0.2, 0.42) * min(1.3, size) for _ in range(3))
        tilt = self.between(-0.12, 0.12)
        loft(self.part, [[self.spot(x + tilt * k, y, z) for x, y in ((-a, -b), (a, -b), (a, b), (-a, b))] for k, z in ((0, -c), (1, c))], PLATES[int(self.dice() * len(PLATES))], bevel=0)

    def cable(self, size):
        r = self.between(0.3, 0.6) * size
        tools.cable(self.part, [self.spot(math.cos(a) * r * (1 + 0.1 * a), math.sin(a) * r, 0.05 * a) for a in (0, 1.3, 2.6, 3.9, 5.2, 6.4)], 0.035 * K, "black", seg=4)


def leaning(place, n, dice, tilt):
    """A way to lie on a slope that looks to `n`: turned any way on it, and tilted by up to `tilt` degrees."""
    basis = UP.rotation_difference(n).to_matrix().to_4x4()
    return Matrix.Translation(place) @ basis @ rot("Z", dice() * 360) @ rot("X", (dice() * 2 - 1) * tilt) @ rot("Y", (dice() * 2 - 1) * tilt)


def heap(part, seed, wide, deep, high, count):
    """A mound of scrap: large things low down, small ones on top, dark between them."""
    dice = Dice(seed)
    lumps = V((seed * 1.7, 0, 0))

    def top(x, y):
        r = math.hypot(x / wide, y / deep)
        return high * max(0.0, 1 - r ** 1.5) * (1 + 0.45 * noise.noise(V((x * 0.45, y * 0.6, 0)) + lumps))

    def slope(x, y):
        return V((top(x - 0.2, y) - top(x + 0.2, y), top(x, y - 0.2) - top(x, y + 0.2), 0.4)).normalized()
    # What lies underneath.
    bm = bmesh.new()
    rows, around = 5, 18
    rings = [[bm.verts.new(V((x, y, top(x, y) - 0.16 if r < 1 else -0.05)) * K) for x, y in ((math.cos(a) * wide * r * 0.95, math.sin(a) * deep * r * 0.95) for a in (math.tau * k / around for k in range(around)))] for r in (i / rows for i in range(1, rows + 1))]
    peak = bm.verts.new(V((0, 0, top(0, 0) - 0.16)) * K)
    for k in range(around):
        j = (k + 1) % around
        bm.faces.new((peak, rings[0][k], rings[0][j]))
        for a, b in zip(rings, rings[1:]):
            bm.faces.new((a[k], b[k], b[j], a[j]))
    for f in bm.faces:
        f.material_index = M["dark"]
    part.take(bm, "frame")
    kinds = (Junk.own,) * 4 + (Junk.plate,) * 11 + (Junk.girder,) * 5 + (Junk.pipe,) * 7 + (Junk.case, Junk.wheel, Junk.drum, Junk.cable)
    for i in range(count):
        # (Evenly over the mound, the first ones near its foot.)
        r = math.sqrt(1 - (i + 0.5) / count) * 0.97
        a = i * 2.39996 + dice() * 0.5
        x, y = math.cos(a) * r * wide, math.sin(a) * r * deep
        size = 0.55 + 0.75 * r + 0.5 * dice()
        n = slope(x, y)
        kind = kinds[int(dice() * len(kinds))]
        kind(Junk(part, leaning(V((x, y, top(x, y))) + n * (0.02 + 0.12 * dice()), n, dice, 30), dice), size)


def heapa(part):
    heap(part, 3, 4.4, 2.8, 2.7, 84)


def heapb(part):
    heap(part, 11, 3.7, 2.6, 2.2, 74)


def litter(part):
    """Small things flat on the floor, nothing higher than a hand."""
    dice = Dice(21)
    for i in range(15):
        a = i * 2.39996
        r = math.sqrt((i + 0.5) / 15)
        what = Junk(part, Matrix.Translation((math.cos(a) * r * 1.7, math.sin(a) * r * 0.95, 0.03)) @ rot("Z", dice() * 360) @ rot("X", dice() * 5), dice)
        if i % 3:
            what.plate(0.2 + 0.4 * dice() ** 2)
        elif i % 2:
            what.pipe(0.5)
        else:
            what.turned(((0.1, -0.02), (0.1, 0.03), (0.05, 0.03), (0.05, -0.02)), "steel", 8)


def bale(part):
    """What the press puts out: 1.5 m long, 1.1 m wide and high, all that went in still to be seen."""
    dice = Dice(5)
    size = V((1.5, 1.1, 1.1))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=6, use_grid_fill=True)
    for v in bm.verts:
        flat = V([c * s for c, s in zip(v.co, size)])
        dent = noise.noise_vector(flat * 3.4 + V((7, 1, 3))) + noise.noise_vector(flat * 8 + V((2, 9, 4))) * 0.5
        for k in range(3):
            # (Its sides stay flat enough to be stacked.)
            on = abs(v.co[k]) > 0.499
            flat[k] += (-abs(dent[k]) * 0.07 * (1 if v.co[k] > 0 else -1)) if on else dent[k] * 0.11
        v.co = flat
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for f in bm.faces:
        # (Scraps of no regular size, folded over one another.)
        near = noise.voronoi(f.calc_center_median() * V((1, 1.6, 2.6)).length * 0.7)[1][0]
        f.material_index = M[PLATES[int((noise.cell(near * 57.3) % 1) * len(PLATES))]]
    for v in bm.verts:
        v.co = (v.co + V((0, 0, size.z / 2))) * K
    part.take(bm, "frame")
    for k in range(9):
        side, up, a = (1 if dice() < 0.5 else -1), 0.2 + 0.7 * dice(), (dice() - 0.5) * 1.1
        at = V((a, side * 0.53, up)) if k % 3 else V((side * 0.73, a * 0.7, up))
        what = Junk(part, Matrix.Translation(at) @ rot("Z", 0 if k % 3 else 90) @ rot("X", 90) @ rot("Z", dice() * 360) @ rot("X", dice() * 14 - 7), dice)
        (Junk.pipe if k % 4 == 1 else Junk.plate)(what, 0.35)


def claw(part):
    """The crane's: five curved fingers half shut on what they hold, rams to close them. It hangs from z 0, 3.1 m down."""
    lathe(part, V((0, 0, -1.15)) * K, UP, [(r * K, h * K) for r, h in ((0.16, 0.95), (0.16, 0.7), (0.42, 0.66), (0.5, 0.5), (0.5, 0.22), (0.62, 0.16), (0.62, 0.0), (0.3, -0.12))], "ochre", 12, mats=["steel", "ochre", "ochre", "dark", "ochre", "ochre", "dark"])
    lathe(part, V((0, 0, 0)), -UP, [(r * K, h * K) for r, h in ((0.1, 0), (0.1, 0.25))], "steel", 8)
    line = ((0.5, -1.1), (1.02, -1.5), (1.22, -2.05), (1.0, -2.62), (0.55, -3.08))
    for k in range(5):
        turn = rot("Z", 72 * k + 10)
        rings = []
        for i, (r, z) in enumerate(line):
            before, after = line[max(i - 1, 0)], line[min(i + 1, 4)]
            way = V((after[0] - before[0], 0, after[1] - before[1])).normalized()
            off = V((-way.z, 0, way.x)) * (0.09 if i < 4 else 0.02)
            wide = (0.12, 0.2, 0.3, 0.26, 0.04)[i]
            rings.append([turn @ (V((r, 0, z)) + off * a + V((0, wide * b, 0))) * K for a, b in ((-1, -1), (-1, 1), (1, 1), (1, -1))])
        loft(part, rings, "ochre", bevel=0.8)
        tools.piston(part, turn @ V((0.45, 0, -0.62)) * K, turn @ V((1.12, 0, -1.6)) * K, 0.07 * K, mat="dark")


# ---- Into files -----------------------------------------------------------------------------------------
def heaped(make):
    part = Part(make.__name__, V((0, 0, 0)))
    make(part)
    tools.objects([part], materials)
    bpy.context.view_layer.update()
    return [o for o in scene.objects if o.type == "MESH" and o.name.split(".")[0] == make.__name__]


#: Of what is left of a frame's triangles, of armour's, and of all from afar; never fewer from afar than so many.
FRAME, FAR, LEAST = 0.3, 0.05, 90
ground = bpy.data.meshes.new("ground")
ground.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
ground = standing(ground, "ground")


#: Of some a share of their own: no file may be larger than ./specs.ts lets it.
SHARES = {"wrecktorso": (0.085, 0.48), "wreckarm": (0.27, 0.9), "wreckleg": (0.19, 0.85), "hulkbody": (0.24, 0.9), "hulkseat": (0.24, 0.9), "hulkleft": (0.25, 0.85), "hulkright": (0.26, 0.85), "heapa": (0.8, 1), "heapb": (0.9, 1)}


def write(name, objects, company, eyes):
    """One file: what of it can be seen past its `company` from the `eyes`."""
    # (What is under the floor is not seen either.)
    dark = tree_of(company if name == "claw" else [*company, ground])
    frame, armour = SHARES.get(name) or ((FRAME, 1.0) if name.startswith(("hulk", "wreck")) else (1.0, 1.0))
    seen = looked(objects, dark, eyes)
    whole = joined(objects, seen, lambda o: frame if o["kind"] == "frame" else armour)
    share = min(1, max(FAR, LEAST / len(whole.tris)))
    shapes = [whole, joined(objects, seen, lambda o: share * (frame if o["kind"] == "frame" else armour))]
    size = [max(p[k] for p in whole.p) - min(p[k] for p in whole.p) for k in range(3)]
    print(f"[file] {name}: triangles {len(whole.tris)}, corners {len(whole.p)}, from afar {len(shapes[1].tris)}, {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m, {time.time() - began:.0f} s", flush=True)
    near, far = (dump(shape, openness(shape, dark), roofed(shape, dark)) for shape in shapes)
    (out / f"{name}.json").write_text(json.dumps({"near": near, "far": far, "pieces": []}))


if not wanted or any(name.startswith("hulk") for name in wanted):
    parts = hulk()
    everything = [o for some in parts.values() for o in some]
    for name, objects in parts.items():
        write(name, objects, everything, BEFORE)
for make in (wrecktorso, wreckhead, wreckarm, wreckleg):
    if not wanted or make.__name__ in wanted:
        there = make()
        write(make.__name__, there, there, ROUND)
for make in (heapa, heapb, litter, bale, claw):
    if not wanted or make.__name__ in wanted:
        there = heaped(make)
        eyes = ROUND if make is not claw else [V((e.x, e.y, z)) for e in ROUND[:14] for z in (-9, -4)]
        write(make.__name__, there, there, eyes)
