"""The tools the machine is traced with. Run inside Blender (see build.py).

Everything is given in the pixels of the reference sheet, so what is read off the picture is what is
written here: f = across the front view, y = down, s = across the side view. P(f, y, s) is a point.
The side of the machine at the left of the front view is made (its x is > 0 here) and mirrored.
"""
import math

import bmesh
import bpy
from mathutils import Matrix
from mathutils import Vector as V

MID, SIDE, SOLE = 328.5, 835.0, 872.0
UNIT = 18 / 812
TAU = math.tau

MATS = ["white", "green", "gray", "dark", "steel", "black", "lamp", "bone", "light", "red", "ochre", "hide", "hull", "brick", "coke", "ingot"]
M = {name: i for i, name in enumerate(MATS)}


def P(f, y, s):
    return V((MID - f, s - SIDE, SOLE - y))


def px(v):
    return MID - v.x, SOLE - v.z, v.y + SIDE


class Part:
    """One piece that turns about its pivot: its armour and its frame, each one mesh."""

    def __init__(self, name, pivot, parent=None, pair=False):
        self.name, self.pivot, self.parent, self.pair = name, pivot, parent, pair
        self.bm = {"armour": bmesh.new(), "frame": bmesh.new()}

    def take(self, bm, kind, both=False):
        """Adds a finished shape; `both`: and its mirror image."""
        mesh = bpy.data.meshes.new("t")
        bm.to_mesh(mesh)
        self.bm[kind].from_mesh(mesh)
        if both:
            for v in bm.verts:
                v.co.x = -v.co.x
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
            bm.to_mesh(mesh)
            self.bm[kind].from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
        bm.free()


# ---- Cutting and finishing ------------------------------------------------------------------------------

def isocut(bm, fn, only=None):
    """Cuts the faces along the line where fn(f, y, s) is 0. Answers the vertices on it. `only`: the faces it may cut."""
    val = {}
    for v in bm.verts:
        x = fn(*px(v.co))
        val[v] = 0.0 if abs(x) < 0.35 else x
    for e in bm.edges[:]:
        a, b = e.verts
        if only and not any(only(f) for f in e.link_faces):
            continue
        if val[a] * val[b] < 0:
            _, nv = bmesh.utils.edge_split(e, a, val[a] / (val[a] - val[b]))
            val[nv] = 0.0
    for f in bm.faces[:]:
        if only and not only(f):
            continue
        signs = {val.get(v, 0) > 0 for v in f.verts if val.get(v, 0) != 0}
        zero = [v for v in f.verts if val.get(v, 1) == 0]
        if len(signs) < 2 or len(zero) < 2:
            continue
        a, b = zero[0], zero[-1]
        n = len(f.verts)
        order = {v: i for i, v in enumerate(f.verts)}
        if (order[a] - order[b]) % n in (1, n - 1):
            continue
        try:
            bmesh.utils.face_split(f, a, b)
        except ValueError:
            pass
    return {v for v, x in val.items() if x == 0 and v.is_valid}


def outward(bm, inside):
    """Turns the faces of an open shell away from `inside`."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    left = set(bm.faces)
    while left:
        island, edge = set(), [next(iter(left))]
        while edge:
            f = edge.pop()
            if f in island:
                continue
            island.add(f)
            edge += [g for e in f.edges for g in e.link_faces if g not in island]
        left -= island
        lean = sum(f.normal.dot(f.calc_center_median() - inside) * f.calc_area() for f in island)
        if lean < 0:
            bmesh.ops.reverse_faces(bm, faces=list(island))
    bm.normal_update()


def bevelled(bm, width, least=9.0, skip=()):
    if width <= 0:
        return
    bm.normal_update()
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e not in skip
             and e.calc_face_angle(0) > math.radians(least)
             and not any(f.tag for f in e.link_faces)]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=1, profile=0.5,
                        affect="EDGES", clamp_overlap=False, material=-1)


def thickened(bm, thick, rim, inner):
    """The shell with a back `thick` behind it and a rim round it, as a new mesh."""
    bm.normal_update()
    bm.verts.index_update()
    out = bmesh.new()
    front, back = [], []
    for v in bm.verts:
        a = Matrix.Diagonal((0.03, 0.03, 0.03))
        b = V((0, 0, 0))
        seen = []
        for f in v.link_faces:
            n = f.normal
            if any(n.dot(m) > 0.999 for m in seen):
                continue
            seen.append(n.copy())
            a += Matrix([[n[i] * n[j] for j in range(3)] for i in range(3)])
            b -= n * thick
        d = a.inverted() @ b if seen else V((0, 0, 0))
        if d.length > thick * 1.8:
            d *= thick * 1.8 / d.length
        front.append(out.verts.new(v.co))
        back.append(out.verts.new(v.co + d))
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        g = out.faces.new([front[i] for i in ids])
        g.material_index = f.material_index
        h = out.faces.new([back[i] for i in reversed(ids)])
        h.material_index = inner
        h.tag = True
        for loop in f.loops:
            if len(loop.edge.link_faces) == 1:
                i, j = loop.vert.index, loop.link_loop_next.vert.index
                r = out.faces.new([front[j], front[i], back[i], back[j]])
                r.material_index = f.material_index if rim is None else rim
    out.normal_update()
    return out


class Dice:
    def __init__(self, seed):
        self.state = seed * 7919 + 13

    def __call__(self):
        self.state = (self.state * 1103515245 + 12345) % 2147483648
        return self.state / 2147483648


dice = Dice(5)


def studs(bm, share, size=0.62, edge=2.6, least=11.0):
    """Bolt heads near the corners of the large faces: (place, normal) of each."""
    out = []
    for f in bm.faces:
        if f.calc_area() < 90:
            continue
        for loop in f.loops:
            a, b, c = loop.link_loop_prev.vert.co, loop.vert.co, loop.link_loop_next.vert.co
            p, q = a - b, c - b
            if min(p.length, q.length) < least or dice() > share:
                continue
            p.normalize()
            q.normalize()
            half = math.acos(max(-1, min(1, p.dot(q)))) / 2
            if half < 0.35 or half > 1.4:
                continue
            out.append((b + (p + q).normalized() * edge / math.sin(half), f.normal.copy(), size))
    return out


def stud_mesh(places):
    bm = bmesh.new()
    for at, n, r in places:
        side = n.orthogonal().normalized()
        up = n.cross(side)
        ring = [bm.verts.new(at + n * 0.06 + (side * math.cos(TAU * k / 6) + up * math.sin(TAU * k / 6)) * r) for k in range(6)]
        f = bm.faces.new(ring)
        f.material_index = M["black"]
        f.normal_update()
        if f.normal.dot(n) < 0:
            f.normal_flip()
    return bm


# ---- Shapes ---------------------------------------------------------------------------------------------

def shell(part, pts, faces, mat="white", thick=2.0, bevel=0.45, inside=None, sym=False, both=False, cuts=(),
          splits=(), paint=None, bolts=0.45, kind="armour", rim=None, inner="dark", flat=4.0, hollow=False, seams=None, least=9.0):
    """Plates of a given thickness. pts: name -> point; faces: names, or (names, material).
    `splits`: lines the plates are parted along; `cuts`: lines the paint changes at; `paint`(f, y, s, col)
    gives the material of what lies at a point, or None for the face's own. `sym`: the other half is
    welded on at the middle; `both`: a second, mirrored one stands on the other side."""
    bm = bmesh.new()
    col = bm.faces.layers.int.new("col")
    verts = {k: bm.verts.new(p) for k, p in pts.items()}
    names = [(f if isinstance(f[-1], str) and not isinstance(f[0], str) else (f, mat)) for f in faces]
    for i, (f, m) in enumerate(names):
        g = bm.faces.new([verts[k] for k in f])
        g[col] = i
        g.material_index = M[m]
    if sym:
        other = {k: (v if abs(v.co.x) < 1e-3 else bm.verts.new((-v.co.x, v.co.y, v.co.z))) for k, v in verts.items()}
        for i, (f, m) in enumerate(names):
            ring = [other[k] for k in reversed(f)]
            if set(ring) == {verts[k] for k in f}:
                continue
            g = bm.faces.new(ring)
            g[col] = i
            g.material_index = M[m]
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    if inside is None:
        inside = part.pivot
    outward(bm, inside)
    if hollow:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        bm.normal_update()
    if seams:
        lines = [{verts[k].co.copy().freeze() for k in keys} for keys in seams]
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if any(e.verts[0].co.copy().freeze() in l and e.verts[1].co.copy().freeze() in l for l in lines)])
    for fn in splits:
        line = isocut(bm, fn)
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.verts[0] in line and e.verts[1] in line and len(e.link_faces) == 2])
    if flat:
        bmesh.ops.connect_verts_nonplanar(bm, angle_limit=math.radians(flat), faces=bm.faces[:])
        bm.normal_update()
    heads = studs(bm, bolts) if bolts else []
    for fn in cuts:
        if isinstance(fn, tuple):
            isocut(bm, fn[0], lambda f, w=fn[1]: w(f[col]))
        else:
            isocut(bm, fn)
    if paint:
        for f in bm.faces:
            m = paint(*px(f.calc_center_median()), f[col])
            if m:
                f.material_index = M[m]
    solid_ = thickened(bm, thick, None if rim is None else M[rim], M[inner])
    bm.free()
    bevelled(solid_, bevel, least)
    part.take(solid_, kind, both)
    if heads:
        part.take(stud_mesh(heads), kind, both)


def forked(values, blend=None):
    """From ten round a limb to fourteen: beside each corner of the two sides one more, so that what is
    left standing there at an end is a tongue and no spike."""
    v = list(values)
    if blend is None:
        return [v[0], v[1], v[1], v[2], v[3], v[4], v[4], v[5], v[6], v[6], v[7], v[8], v[9], v[9]]
    def between(a, b):
        return v[a].lerp(v[b], blend)
    return [v[0], between(0, 1), v[1], v[2], v[3], v[4], between(5, 4), v[5], between(5, 6), v[6], v[7], v[8], v[9], between(0, 9)]


OLD = [0, 0, 1, 2, 3, 4, 4, 5, 5, 6, 7, 8, 9, 9]


def limb(part, rings, top, bottom, cols=None, paint=None, cuts=(), seams=(), blend=0.45, **more):
    """A skin round a limb from rings of ten, its sides forked at the ends. Columns are counted as of ten."""
    n = len(rings)
    skin(part, [forked(r, blend) for r in rings], top=forked(top), bottom=forked(bottom), cols=[cols[k] for k in OLD] if cols else None,
         paint=(lambda f, y, s, c: paint(f, y, s, OLD[c])) if paint else None,
         cuts=[(c[0], lambda k, w=c[1]: OLD[k % 14] in w) if isinstance(c, tuple) else c for c in cuts],
         seams=[[(i, {0: 0, 5: 7}[k]) for i in range(n)] for k in seams] or None, **more)


def skin(part, rings, mat="white", cols=None, wrap=True, top=None, bottom=None, **more):
    """A shell through rings of points. cols: the material of each column of faces. top, bottom: what
    is added to the points of the first and last ring (vectors)."""
    n = len(rings[0])
    rings = [list(r) for r in rings]
    if top:
        rings[0] = [p + d for p, d in zip(rings[0], top)]
    if bottom:
        rings[-1] = [p + d for p, d in zip(rings[-1], bottom)]
    pts = {(i, k): p for i, r in enumerate(rings) for k, p in enumerate(r)}
    faces = []
    for i in range(len(rings) - 1):
        for k in range(n if wrap else n - 1):
            j = (k + 1) % n
            faces.append((((i, k), (i, j), (i + 1, j), (i + 1, k)), cols[k] if cols else mat))
    paint = more.pop("paint", None)
    width = n if wrap else n - 1
    if paint:
        more["paint"] = lambda f, y, s, c: paint(f, y, s, c % width)
    if "inside" not in more:
        more["inside"] = sum((sum(r, V((0, 0, 0))) / n for r in rings), V((0, 0, 0))) / len(rings)
    shell(part, pts, faces, mat, **more)


def solid(part, pts, faces, mat="dark", bevel=0.45, kind="frame", both=False, least=9.0, mats=None, bolts=0):
    """A closed body."""
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in pts]
    for i, f in enumerate(faces):
        g = bm.faces.new([verts[k] for k in f])
        g.material_index = M[mats[i] if mats else mat]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.connect_verts_nonplanar(bm, angle_limit=math.radians(4), faces=bm.faces[:])
    bm.normal_update()
    heads = studs(bm, bolts) if bolts else []
    bevelled(bm, bevel, least)
    part.take(bm, kind, both)
    if heads:
        part.take(stud_mesh(heads), kind, both)


def loft(part, rings, mat="dark", mats=None, **more):
    """A closed body through rings of points."""
    n = len(rings[0])
    pts = [p for r in rings for p in r]
    faces, paints = [], []
    for i in range(len(rings) - 1):
        for k in range(n):
            j = (k + 1) % n
            faces.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
            paints.append(mats[k] if mats else mat)
    faces += [tuple(range(n)), tuple(range((len(rings) - 1) * n, len(rings) * n))]
    paints += [mat, mat]
    solid(part, pts, faces, mat, mats=paints, **more)


def shrunk(outline, by):
    """The outline moved in by `by` along its corners."""
    n = len(outline)
    area = sum(outline[i][0] * outline[(i + 1) % n][1] - outline[(i + 1) % n][0] * outline[i][1] for i in range(n))
    sign = 1 if area > 0 else -1
    out = []
    for i in range(n):
        a, b, c = (V((*outline[j % n], 0)) for j in (i - 1, i, i + 1))
        p, q = (b - a).normalized(), (c - b).normalized()
        m, k = V((-p.y, p.x, 0)) * sign, V((-q.y, q.x, 0)) * sign
        way = m + k
        if way.length < 1e-5:
            way = m
        way.normalize()
        reach = by / max(0.45, way.dot(m))
        out.append(((b + way * reach).x, (b + way * reach).y))
    return out


def prism(part, outline, f0, f1, mat="white", inset=0.0, foot=0.0, step=None, **more):
    """What the side view shows as `outline` [(s, y)], from across f0 to f1; its face at f1 is smaller by
    `inset`, and so slopes over the last `step` (all of it if None)."""
    more.setdefault("kind", "armour" if mat in ("white", "green") else "frame")
    a = outline if not foot else shrunk(outline, foot)
    rings = [[P(f0, y, s) for s, y in a]]
    if step is not None and inset:
        f = f1 - step if f1 > f0 else f1 + step
        rings.append([P(f, y, s) for s, y in outline])
    rings.append([P(f1, y, s) for s, y in shrunk(outline, inset)] if inset else [P(f1, y, s) for s, y in outline])
    loft(part, rings, mat, **more)


def slab(part, outline, s0, s1, mat="white", inset=0.0, step=None, **more):
    """The same for the front view: outline [(f, y)], from depth s0 to s1."""
    more.setdefault("kind", "armour" if mat in ("white", "green") else "frame")
    rings = [[P(f, y, s0) for f, y in outline]]
    if step is not None and inset:
        s = s1 - step if s1 > s0 else s1 + step
        rings.append([P(f, y, s) for f, y in outline])
    rings.append([P(f, y, s1) for f, y in (shrunk(outline, inset) if inset else outline)])
    loft(part, rings, mat, **more)


def box(part, at, size, mat="dark", way=None, **more):
    """A block about `at`; size across, deep, high; `way`: a matrix that turns it."""
    more.setdefault("kind", "armour" if mat in ("white", "green") else "frame")
    way = way or Matrix.Identity(3)
    x, y, z = (c / 2 for c in size)
    ring = [(-x, -y), (x, -y), (x, y), (-x, y)]
    loft(part, [[at + way @ V((a, b, c)) for a, b in ring] for c in (-z, z)], mat, **more)


def lathe(part, at, axis, profile, mat="dark", seg=20, kind="frame", both=False, mats=None):
    """Turned about `axis`: profile [(radius, along)], closed at its ends."""
    axis = V(axis).normalized()
    side = axis.orthogonal().normalized()
    up = axis.cross(side)
    bm = bmesh.new()
    rings = []
    for r, h in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new(at + axis * h)])
        else:
            rings.append([bm.verts.new(at + axis * h + (side * math.cos(TAU * k / seg) + up * math.sin(TAU * k / seg)) * r) for k in range(seg)])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        m = M[mats[i] if mats else mat]
        if len(a) == 1 and len(b) == 1:
            continue
        for k in range(seg):
            j = (k + 1) % seg
            if len(a) == 1:
                f = bm.faces.new((a[0], b[j], b[k]))
            elif len(b) == 1:
                f = bm.faces.new((a[k], a[j], b[0]))
            else:
                f = bm.faces.new((a[k], a[j], b[j], b[k]))
            f.material_index = m
    for ring, i in ((rings[0], 0), (rings[-1], -1)):
        if len(ring) > 1:
            bm.faces.new(ring).material_index = M[mats[i] if mats else mat]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    part.take(bm, kind, both)


def ball(part, at, r, mat="dark", seg=16, flat=1.0, axis=(1, 0, 0), **more):
    rows = max(4, seg // 2)
    lathe(part, at, axis, [(r * math.sin(math.pi * i / rows) if 0 < i < rows else 0.0, -r * flat * math.cos(math.pi * i / rows)) for i in range(rows + 1)], mat, seg, **more)


def rounded(points, steps=4):
    """A smooth line through the points (Catmull-Rom)."""
    pts = [points[0] * 2 - points[1], *points, points[-1] * 2 - points[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        a, b, c, d = pts[i - 1:i + 3]
        for k in range(steps):
            t = k / steps
            out.append((b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (b * 3 - a - c * 3 + d) * t ** 3) * 0.5)
    return [*out, points[-1]]


def tube(part, points, r, mat="dark", seg=8, kind="frame", both=False):
    bm = bmesh.new()
    n = len(points)
    way = (points[1] - points[0]).normalized()
    side = way.orthogonal().normalized()
    rings = []
    for i, p in enumerate(points):
        now = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        side = (side - now * side.dot(now)).normalized()
        up = now.cross(side)
        rings.append([bm.verts.new(p + (side * math.cos(TAU * k / seg) + up * math.sin(TAU * k / seg)) * r) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    for f in bm.faces:
        f.material_index = M[mat]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    part.take(bm, kind, both)


def cable(part, points, r, mat="black", **more):
    tube(part, rounded(points), r, mat, seg=more.pop("seg", 6), **more)


def piston(part, a, b, r, share=0.55, mat="dark", **more):
    """A cylinder from a, and its rod to b, an eye at either end."""
    d = b - a
    long = d.length
    k = long * share
    seg = more.pop("seg", 10)
    lathe(part, a, d, [(0, 0), (r * 0.8, 0.2), (r * 0.8, r), (r, r), (r, k * 0.42), (r * 1.14, k * 0.42), (r * 1.14, k * 0.42 + r * 0.7), (r, k * 0.42 + r * 0.7), (r, k - r * 0.8), (r * 1.2, k - r * 0.8), (r * 1.2, k),
                       (r * 0.56, k), (r * 0.56, long), (0, long)],
          mat, seg, mats=[mat, mat, mat, mat, "steel", "steel", "steel", mat, mat, "steel", "steel", "steel", "steel", "steel"], **more)
    for at in (a, b):
        ball(part, at, r * 1.05, mat, 8, **more)


class Limb:
    """Axes along a limb from a to b: t along it in pixels, u away from the body, v to the front."""

    def __init__(self, a, b):
        self.a, self.b = a, b
        self.d = (b - a).normalized()
        front = V((0, -1, 0))
        self.v = (front - self.d * front.dot(self.d)).normalized()
        self.u = self.v.cross(self.d)
        if self.u.x < 0:
            self.u = -self.u
        self.long = (b - a).length

    def at(self, t, u=0.0, v=0.0):
        return self.a + self.d * t + self.u * u + self.v * v

    def way(self):
        """A matrix from (u, -v, -d) as x, y, z."""
        return Matrix((self.u, -self.v, -self.d)).transposed()

    def ring(self, t, uo, ui, vf, vb, co, ci=None, mid=0.0):
        """Ten points round it: 0 the middle of the outside, on over the front to the inside and back."""
        ci = co if ci is None else ci
        return [self.at(t, *p) for p in (
            (uo, mid), (uo, vf - co), (uo - co, vf), (-ui + ci, vf), (-ui, vf - ci),
            (-ui, mid), (-ui, -vb + ci), (-ui + ci, -vb), (uo - co, -vb), (uo, -vb + co))]


def level(y, outer, r1, r2, inner, front, back, mid, lead=6.0, tail=12.0, inlead=12.0):
    """The same ten points on a level of a leg, straight from the sheet."""
    return [P(*p) for p in (
        (outer, y, mid), (outer, y, front + lead), (r1, y, front), (r2, y, front + 1), (inner, y, front + inlead),
        (inner, y, (front + back) / 2), (inner, y, back - tail), (r2, y, back), (r1, y, back), (outer, y, back - tail))]


# ---- Into the scene -------------------------------------------------------------------------------------

def objects(parts, materials):
    """Makes an object of the armour and one of the frame of every part, hung on empties at the pivots."""
    made = {}
    for part in parts:
        for sign in ((1, -1) if part.pair else (1,)):
            tail = {1: ".L", -1: ".R"}[sign] if part.pair else ""
            hub = bpy.data.objects.new(part.name + tail, None)
            hub.empty_display_size = 0.3
            bpy.context.scene.collection.objects.link(hub)
            pivot = V((part.pivot.x * sign, part.pivot.y, part.pivot.z))
            made[part.name + tail] = (hub, pivot)
            above = made.get(f"{part.parent}{tail}") or made.get(part.parent)
            if above:
                hub.parent = above[0]
                hub.location = (pivot - above[1]) * UNIT
            else:
                hub.location = pivot * UNIT
            for kind, bm in part.bm.items():
                if not bm.faces:
                    continue
                mesh = bpy.data.meshes.new(f"{part.name}{tail}.{kind}")
                bm.to_mesh(mesh)
                for v in mesh.vertices:
                    v.co = (V((v.co.x * sign, v.co.y, v.co.z)) - pivot) * UNIT
                if sign < 0:
                    mesh.flip_normals()
                for m in materials:
                    mesh.materials.append(m)
                mesh.shade_smooth()
                mesh.set_sharp_from_angle(angle=math.radians(38))
                o = bpy.data.objects.new(mesh.name, mesh)
                o.parent = hub
                o["kind"] = kind
                bpy.context.scene.collection.objects.link(o)
                w = o.modifiers.new("n", "WEIGHTED_NORMAL")
                w.keep_sharp = True
                w.weight = 80
    return made
