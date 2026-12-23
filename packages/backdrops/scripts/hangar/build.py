"""Builds the machine that stands in the hangar, and writes each of its files as plain lists (make.ts packs them):
    -- <out directory> [file...]

It is traced from a sheet of three views (./tools.py) as some forty pieces, each its armour and its frame. What is
written is only what can be seen from the way (`looked`), of the frames in fewer triangles: once with the armour on,
as it stands closed or with its hatch open, and once with the armour off. Each corner knows how open it lies there.
Without names it writes all of them.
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
from mathutils import Matrix, Vector as V  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import body  # noqa: E402
import cabin  # noqa: E402
import frame  # noqa: E402
import limbs  # noqa: E402
import tools  # noqa: E402
from kit import Stuff, directions  # noqa: E402
from tools import MATS, MID  # noqa: E402

began = time.time()
args = sys.argv[sys.argv.index("--") + 1:]
out = Path(args[0])
out.mkdir(parents=True, exist_ok=True)
wanted = set(args[1:])

#: What each material is: its colour (linear), what it is made of, how much it shines, how much of the machine's own tone it takes.
PAINTS = {
    "white": ((0.43, 0.43, 0.415), Stuff.PAINT, 0, 1), "green": ((0.016, 0.1, 0.038), Stuff.PAINT, 0, 1), "gray": ((0.075, 0.075, 0.076), Stuff.PAINT, 0, 1),
    "dark": ((0.032, 0.032, 0.033), Stuff.METAL, 0, 0), "steel": ((0.2, 0.185, 0.17), Stuff.STEEL, 0, 0), "black": ((0.008, 0.008, 0.008), Stuff.RUBBER, 0, 0),
    "lamp": ((0.42, 0.6, 0.5), Stuff.PLASTIC, 0.6, 0), "bone": ((0.3, 0.3, 0.29), Stuff.METAL, 0, 0), "light": ((0.95, 0.97, 1.0), Stuff.PLASTIC, 1, 0),
    "red": ((0.25, 0.02, 0.015), Stuff.PAINT, 0, 0)}
#: Degrees that the open hatch hangs forward.
TILT = 104
#: What keeps its plates with the armour off, in bare metal.
STAYS = ("hips", "head", "foot", "ankle")
#: The files, and the pieces in each: with the armour on, and off.
WHOLE = {
    "head": ["neck", "head"], "chest": ["chest"], "hatch": ["hatch"], "belly": ["belly"], "hips": ["hips"], "pack": ["pack"], "bells": ["bells"], "cabin": ["cabin"],
    "shoulder": ["shoulder"], "upperarm": ["upperarm"], "forearm": ["forearm"], "hand": ["hand"], "thigh": ["thigh"], "shin": ["shin"], "foot": ["foot", "ankle"]}
BARE = {
    "barehead": ["neck", "head"], "barechest": ["chest"], "barecabin": ["cabin", "hatch"], "barepack": ["pack", "bells"], "barebelly": ["belly"], "barehips": ["hips"],
    "barearm": ["shoulder", "upperarm"], "barehand": ["forearm", "hand"], "barethigh": ["thigh"], "bareshin": ["shin"], "barefoot": ["foot", "ankle"]}
#: What is left of a frame's triangles, and of all from afar.
FRAME, FAR = 0.6, 0.065
#: Metres off the middle of the way that it stands, and degrees that it looks away from whoever comes.
AT, TURN = 7.4, 48
#: Where one may be: along the way from the machine, off its middle, and how high.
EYES = [(y, x, z) for z in (1.6, 14.4) for y in (-30, -14, -6.5, -2, 2, 6.5, 14, 30) for x in ((0, 2.4) if z < 2 else (0,))]
#: Metres within which one thing darkens another, and in how many ways each corner looks round for it.
REACH, WAYS = 1.1, directions(36)

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
scene = bpy.context.scene
materials = [bpy.data.materials.new(name) for name in MATS]
parts = [body.hips(), body.belly(), body.chest(), cabin.hatch(), body.neck(), body.head(), body.pack(), body.bells(), limbs.shoulder(), limbs.upper_arm(), limbs.forearm(), limbs.hand(), limbs.thigh(), limbs.shin(), *limbs.foot()]
seat = tools.Part("cabin", tools.P(MID, 250, 818), "chest")
cabin.cabin(seat)
parts.append(seat)
bones = {p.name: tools.Part(p.name + "-bones", p.pivot, p.name, p.pair) for p in parts}
frame.add(bones)
parts += [b for b in bones.values() if any(bm.faces for bm in b.bm.values())]
made = tools.objects(parts, materials)
pieces = [o for o in scene.objects if o.type == "MESH"]


def piece_of(o):
    return o.name.split(".")[0].removesuffix("-bones")


def posed(state):
    """Those of the pieces that are there, as they stand in `state`."""
    made["hatch"][0].rotation_euler = (math.radians(TILT if state == "open" else 0), 0, 0)
    bpy.context.view_layer.update()
    there = []
    for o in pieces:
        inner = o.name.split(".")[0].endswith("-bones")
        if (o["kind"] == "frame" or piece_of(o) in STAYS) if state == "bare" else not inner:
            there.append(o)
    return there


class Shape:
    """Triangles in the machine's metres, corner by corner."""

    def __init__(self):
        self.p, self.n, self.m, self.tris = [], [], [], []
        self.known = {}

    def corner(self, p, n, m):
        key = (*(round(c, 4) for c in p), *(round(c, 2) for c in n), m)
        at = self.known.get(key)
        if at is None:
            at = self.known[key] = len(self.p)
            self.p.append(p)
            self.n.append(n)
            self.m.append(m)
        return at

    def add(self, mesh, matrix):
        """An evaluated mesh, put where it stands."""
        turned = matrix.to_3x3()
        mesh.calc_loop_triangles()
        for t in mesh.loop_triangles:
            ids = [self.corner(matrix @ mesh.vertices[mesh.loops[i].vertex_index].co, (turned @ mesh.corner_normals[i].vector).normalized(), t.material_index) for i in t.loops]
            if len(set(ids)) == 3:
                self.tris.append(ids)


def tree_of(objects):
    pts, faces = [], []
    for o in objects:
        base = len(pts)
        pts += [o.matrix_world @ v.co for v in o.data.vertices]
        o.data.calc_loop_triangles()
        faces += [tuple(base + i for i in t.vertices) for t in o.data.loop_triangles]
    return BVHTree.FromPolygons(pts, faces, all_triangles=True)


def looked(objects, tree):
    """Of each object, the polygons that are seen from somewhere on the way."""
    eyes = [Matrix.Rotation(math.radians(side * TURN), 3, "Z") @ V((y, -AT + x * side, 0)) + V((0, 0, z)) for side in (1, -1) for y, x, z in EYES]
    seen, cast = {}, tree.ray_cast
    for o in objects:
        found = seen[o.name] = set()
        pts = [o.matrix_world @ v.co for v in o.data.vertices]
        for t in o.data.loop_triangles:
            if t.polygon_index in found:
                continue
            a, b, c = (pts[i] for i in t.vertices)
            n = (b - a).cross(c - a)
            mid = (a + b + c) / 3
            spots = (mid, a.lerp(mid, 0.15), b.lerp(mid, 0.15), c.lerp(mid, 0.15))
            if any(n.dot(e - mid) > 0 and any(cast(p + (e - p) * (0.004 / (e - p).length), e - p, (e - p).length)[0] is None for p in spots) for e in eyes):
                found.add(t.polygon_index)
    # A piece and its mirror image are one file: what is seen of either is kept.
    for name in list(seen):
        if ".L." in name:
            seen[name] |= seen[name.replace(".L.", ".R.")]
    return seen


def lighter(o, keep, far=False):
    """The object with those of its polygons alone, evaluated; its frame in fewer triangles."""
    twin = o.copy()
    twin.data = o.data.copy()
    twin.parent = None
    twin.matrix_world = o.matrix_world.copy()
    scene.collection.objects.link(twin)
    bm = bmesh.new()
    bm.from_mesh(twin.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
    # Bolts lie flat and by themselves: four corners do for them, and from afar none.
    bolts = [f for f in bm.faces if len(f.verts) == 6 and all(len(e.link_faces) == 1 for e in f.edges)]
    if far:
        bmesh.ops.delete(bm, geom=bolts, context="FACES")
    else:
        for f in bolts:
            bmesh.ops.dissolve_verts(bm, verts=[f.verts[1], f.verts[4]])
    bm.to_mesh(twin.data)
    left = len(bm.faces)
    bm.free()
    share = FAR if far else FRAME if o["kind"] == "frame" else 1
    if left and share < 1:
        few = twin.modifiers.new("few", "DECIMATE")
        few.ratio = share
        twin.modifiers.move(len(twin.modifiers) - 1, 0)
    bpy.context.view_layer.update()
    return twin


def openness(shape, tree, matrix=None):
    """How open each corner lies, 0 to 1. `matrix`: where the shape stands in `tree`."""
    p = [matrix @ v for v in shape.p] if matrix else shape.p
    spots = [[] for _ in p]
    for a, b, c in shape.tris:
        pa, pb, pc = p[a], p[b], p[c]
        n = (pb - pa).cross(pc - pa)
        area = n.length
        if area < 1e-9:
            continue
        n /= area
        mid = (pa + pb + pc) / 3
        for i in (a, b, c):
            to = mid - p[i]
            spots[i].append((area, p[i] + to * min(0.45, 0.05 / max(to.length, 1e-6)) + n * 0.012, n))
    cast, result = tree.ray_cast, []
    for found in spots:
        total = weight = 0.0
        for area, origin, n in sorted(found, key=lambda s: -s[0])[:2]:
            u = n.orthogonal().normalized()
            v = n.cross(u)
            hidden = 0.0
            for w in WAYS:
                hit, normal, _, dist = cast(origin, u * w.x + v * w.y + n * w.z, REACH)
                if hit is not None:
                    hidden += 1 - (dist / REACH) ** 2
            total += (1 - hidden / len(WAYS)) * area
            weight += area
        result.append(total / weight if weight else 1.0)
    return result


def lamplit(shape, tree):
    """How much of the cabin's own lamps falls on each corner."""
    light = MATS.index("light")
    lamps = {}
    for t in shape.tris:
        if shape.m[t[0]] == light:
            mid = (shape.p[t[0]] + shape.p[t[1]] + shape.p[t[2]]) / 3
            lamps.setdefault(tuple(round(c / 0.4) for c in mid), []).append(mid)
    lamps = [sum(some, V((0, 0, 0))) / len(some) for some in lamps.values()]
    lit = []
    for p, n in zip(shape.p, shape.n):
        sum_ = 0.0
        for lamp in lamps:
            to = lamp - p
            far = to.length
            facing = max(0.0, to.dot(n) / max(far, 1e-6))
            if facing > 0 and (far < 0.12 or tree.ray_cast(p + n * 0.01, to / far, far - 0.1)[0] is None):
                sum_ += 0.55 * facing / (1 + (far / 0.7) ** 2)
        lit.append(min(1.0, sum_))
    return lit


def dump(shape, open_, lit=None, bare=False):
    """As ../megacity/glb.ts takes it: +y up, +z the front."""
    got = {"position": [], "normal": [], "color": [], "look": [], "index": [i for t in shape.tris for i in t]}
    for k, (p, n, m) in enumerate(zip(shape.p, shape.n, shape.m)):
        name = MATS[m]
        rgb, stuff, glow, tone = PAINTS["bone" if bare and name in ("white", "green") else name]
        got["position"] += [round(p.x, 5), round(p.z, 5), round(-p.y, 5)]
        got["normal"] += [round(n.x, 4), round(n.z, 4), round(-n.y, 4)]
        got["color"] += [round(c * 255) for c in (*rgb, tone)]
        got["look"] += [stuff * 16 + round(glow * 15), round(round(max(0.1, open_[k]) * 20) * 255 / 20), round(round((lit[k] if lit else 0) * 20) * 255 / 20), 230]
    return got


def joined(objects, seen, names, far=False):
    """What is kept of those pieces, as one shape: of a pair the one at the left of the sheet."""
    shape = Shape()
    for o in objects:
        if piece_of(o) not in names or ".R" in o.name or not seen[o.name]:
            continue
        twin = lighter(o, seen[o.name], far)
        shape.add(twin.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(), twin.matrix_world)
        bpy.data.objects.remove(twin)
    return shape


def say(name, shape, far):
    print(f"[file] {name}: triangles {len(shape.tris)}, corners {len(shape.p)}, from afar {len(far.tris)}, {time.time() - began:.0f} s", flush=True)


WHOLE, BARE = ({k: v for k, v in files.items() if not wanted or k in wanted} for files in (WHOLE, BARE))
opened = posed("open")
open_tree = tree_of(opened)
seen_open = looked(opened, open_tree)
hatch_open = made["hatch"][0].matrix_world.copy()
closed = posed("closed")
closed_tree = tree_of(closed)
hatch_closed = made["hatch"][0].matrix_world.copy()
seen_closed = looked(closed, closed_tree)
seen = {name: seen_open[name] | seen_closed[name] for name in seen_closed}
swing = hatch_open @ hatch_closed.inverted()
print(f"[seen] {time.time() - began:.0f} s", flush=True)
for name, names in WHOLE.items():
    shapes = {}
    for far in (False, True):
        shape = joined(closed, seen, names, far)
        inside = name == "cabin"
        if inside:
            open_ = openness(shape, open_tree)
        else:
            open_ = [max(pair) for pair in zip(openness(shape, closed_tree), openness(shape, open_tree, swing if name == "hatch" else None) if name in ("hatch", "chest") else [0.0] * len(shape.p))]
        shapes[far] = shape, dump(shape, open_, lamplit(shape, open_tree) if inside else None)
    say(name, shapes[False][0], shapes[True][0])
    (out / f"{name}.json").write_text(json.dumps({"near": shapes[False][1], "far": shapes[True][1], "pieces": []}))
if BARE:
    bare = posed("bare")
    bare_tree = tree_of(bare)
    seen = looked(bare, bare_tree)
for name, names in BARE.items():
    near, far = (joined(bare, seen, names, far) for far in (False, True))
    say(name, near, far)
    (out / f"{name}.json").write_text(json.dumps({"near": dump(near, openness(near, bare_tree), bare=True), "far": dump(far, openness(far, bare_tree), bare=True), "pieces": []}))
at = hatch_closed.translation
print(f"[hinge] y {at.z:.4f} z {-at.y:.4f}, tilt {TILT}")
