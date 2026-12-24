"""What is left of a thing that is modelled whole: the faces that can be seen, in fewer triangles where nobody counts
them, and how open each corner lies to the light (./build.py for the machine, ./goods.py for all else).
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector as V
from mathutils.bvhtree import BVHTree

from kit import Stuff, directions
from tools import MATS

#: What each material is: its colour (linear), what it is made of, how much it shines, how much of the thing's own tone it takes.
PAINTS = {
    "white": ((0.43, 0.43, 0.415), Stuff.PAINT, 0, 1), "green": ((0.016, 0.1, 0.038), Stuff.PAINT, 0, 1), "gray": ((0.075, 0.075, 0.076), Stuff.PAINT, 0, 1),
    "dark": ((0.032, 0.032, 0.033), Stuff.METAL, 0, 0), "steel": ((0.2, 0.185, 0.17), Stuff.STEEL, 0, 0), "black": ((0.008, 0.008, 0.008), Stuff.RUBBER, 0, 0),
    "lamp": ((0.42, 0.6, 0.5), Stuff.PLASTIC, 0.6, 0), "bone": ((0.3, 0.3, 0.29), Stuff.METAL, 0, 0), "light": ((0.95, 0.97, 1.0), Stuff.PLASTIC, 1, 0),
    "red": ((0.25, 0.02, 0.015), Stuff.PAINT, 0, 0), "ochre": ((0.17, 0.115, 0.045), Stuff.PAINT, 0, 1), "hide": ((0.03, 0.03, 0.031), Stuff.CLOTH, 0, 0),
    "hull": ((0.2, 0.196, 0.185), Stuff.PAINT, 0, 1),
    # Of the smelter: what does not rust.
    "brick": ((0.15, 0.105, 0.08), Stuff.STONE, 0, 0), "coke": ((0.018, 0.018, 0.019), Stuff.STONE, 0, 0), "ingot": ((0.21, 0.213, 0.22), Stuff.PLASTIC, 0, 0)}
#: Metres within which one thing darkens another, and in how many ways each corner looks round for it.
REACH, WAYS = 1.1, directions(36)
#: The ways to the ceiling's lamps: from right above to 50 degrees off, the same to either side.
LAMPS = [V((math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a))) for a, some in ((0, 1), (0.45, 6), (0.87, 8)) for b in (math.tau * (k + 0.5) / some for k in range(some))]


class Shape:
    """Triangles in metres, corner by corner."""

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


def looked(objects, tree, eyes):
    """Of each object, the polygons that are seen from one of the `eyes`."""
    seen, cast = {}, tree.ray_cast
    for o in objects:
        found = seen[o.name] = set()
        pts = [o.matrix_world @ v.co for v in o.data.vertices]
        o.data.calc_loop_triangles()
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
        if ".L." in name and name.replace(".L.", ".R.") in seen:
            seen[name] |= seen[name.replace(".L.", ".R.")]
    return seen


def lighter(o, keep, share):
    """The object with those of its polygons alone, evaluated, and that `share` of their triangles; under a tenth it is for afar."""
    twin = o.copy()
    twin.data = o.data.copy()
    twin.parent = None
    twin.matrix_world = o.matrix_world.copy()
    bpy.context.scene.collection.objects.link(twin)
    bm = bmesh.new()
    bm.from_mesh(twin.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
    # Bolts lie flat and by themselves: four corners do for them, and from afar none.
    bolts = [f for f in bm.faces if len(f.verts) == 6 and all(len(e.link_faces) == 1 for e in f.edges)]
    if share < 0.1:
        bmesh.ops.delete(bm, geom=bolts, context="FACES")
    else:
        for f in bolts:
            bmesh.ops.dissolve_verts(bm, verts=[f.verts[1], f.verts[4]])
    bm.to_mesh(twin.data)
    left = len(bm.faces)
    bm.free()
    if left and share < 1:
        few = twin.modifiers.new("few", "DECIMATE")
        few.ratio = share
        twin.modifiers.move(len(twin.modifiers) - 1, 0)
    bpy.context.view_layer.update()
    return twin


def joined(objects, seen, share):
    """What is kept of the objects, as one shape: of a pair the one at the left of the sheet. `share(o)`: of its triangles."""
    shape = Shape()
    for o in objects:
        if ".R" in o.name or not seen[o.name]:
            continue
        twin = lighter(o, seen[o.name], share(o))
        shape.add(twin.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(), twin.matrix_world)
        bpy.data.objects.remove(twin)
    return shape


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


def roofed(shape, tree):
    """How much of the ceiling's lamps each corner sees past the thing itself, of those its face is turned to."""
    seen = []
    for p, n in zip(shape.p, shape.n):
        ways = [w for w in LAMPS if w.dot(n) > 0.08]
        free = sum(tree.ray_cast(p + n * 0.03, w)[0] is None for w in ways)
        seen.append(free / len(ways) if ways else 0.5)
    return seen


def lamplit(shape, tree):
    """How much of a thing's own lamps falls on each corner."""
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


def dump(shape, open_, lamps, lit=None, instead=None):
    """As ../megacity/glb.ts takes it: +y up, +z the front. `instead`: the materials that others stand in for."""
    got = {"position": [], "normal": [], "color": [], "look": [], "index": [i for t in shape.tris for i in t]}
    for k, (p, n, m) in enumerate(zip(shape.p, shape.n, shape.m)):
        name = MATS[m]
        rgb, stuff, glow, tone = PAINTS[(instead or {}).get(name, name)]
        got["position"] += [round(p.x, 5), round(p.z, 5), round(-p.y, 5)]
        got["normal"] += [round(n.x, 4), round(n.z, 4), round(-n.y, 4)]
        got["color"] += [round(c * 255) for c in (*rgb, tone)]
        got["look"] += [stuff * 16 + round(glow * 15), round(round(max(0.1, open_[k]) * 20) * 255 / 20), round(round((lit[k] if lit else 0) * 20) * 255 / 20), round(lamps[k] * 4) * 63]
    return got
