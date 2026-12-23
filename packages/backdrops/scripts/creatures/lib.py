"""海の生き物の部品箱：曲線、むら、ひれの面、Blender の手順（つなぐ、細かくする、減らす、焼く）。
Blender の Python で動く（numpy 同梱）。骨組みと動きは rig.py、仕上げと書き出しは finish.py。"""
import math, time, os
import numpy as np
import bpy
from mathutils import kdtree

# ---------- the guard ----------
# 利用者の決まり：89GB まで膨らんだ Blender を二度と立てない。上限を超えたら、このプロセスが自分で即座に終わる。
# 起動した make.ts が先に終わった時（親がいなくなった時）も終わる。上限を上げて通さないこと。
LIMIT_GB = min(6.0, float(os.environ.get("UNDERSEA_LIMIT_GB", 6.0)))
def _guard():
    import resource, threading
    def watch():
        while True:
            used = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9   # bytes on macOS
            if used > LIMIT_GB or os.getppid() == 1:
                why = "起動した側が終わった" if os.getppid() == 1 else "メモリーが %.1f GB になり、上限 %.1f GB を超えた" % (used, LIMIT_GB)
                os.write(2, ("[guard] 自分で終了：%s\n" % why).encode()); os._exit(70)
            time.sleep(0.05)
    threading.Thread(target=watch, daemon=True).start()
_guard()

T0 = time.time()
def log(*a):
    import resource
    print("[%6.1fs %4.1fGB]" % (time.time() - T0, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9), *a, flush=True)

# ---------- curves ----------
def pchip(table):
    """A monotone cubic through (x, y) pairs: no overshoot between the points."""
    xs = np.array([p[0] for p in table], float)
    ys = np.array([p[1] for p in table], float)
    h = np.diff(xs)
    d = np.diff(ys) / h
    m = np.zeros_like(xs)
    with np.errstate(divide="ignore", invalid="ignore"):
        inner = np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / (d[:-1] + d[1:]), 0.0)
    m[1:-1] = inner
    m[0], m[-1] = d[0], d[-1]
    def f(x):
        x = np.clip(np.asarray(x, float), xs[0], xs[-1])
        i = np.clip(np.searchsorted(xs, x, side="right") - 1, 0, len(xs) - 2)
        t = (x - xs[i]) / h[i]
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1])
    return f

def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ---------- noise ----------
def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(374761393) + iy.astype(np.uint64) * np.uint64(668265263)
         + iz.astype(np.uint64) * np.uint64(2246822519) + np.uint64(seed * 3266489917 % 2**32)) & np.uint64(0xFFFFFFFF)
    h = ((h ^ (h >> np.uint64(13))) * np.uint64(1274126177)) & np.uint64(0xFFFFFFFF)
    h = h ^ (h >> np.uint64(16))
    return h.astype(np.float64) / 4294967295.0

def vnoise(p, seed=0):
    """Value noise in 0..1 at points p (N, 3)."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    i = i + 100000
    out = np.zeros(len(p))
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1 - f[:, 1]
            for dz in (0, 1):
                wz = f[:, 2] if dz else 1 - f[:, 2]
                out += wx * wy * wz * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out

def fbm(p, seed=0, octaves=4, gain=0.5):
    """Layered noise, about -1..1."""
    out = np.zeros(len(p)); amp = 1.0; total = 0.0
    for k in range(octaves):
        out += amp * (vnoise(p * (2.0 ** k), seed + k * 17) * 2 - 1)
        total += amp; amp *= gain
    return out / total

# ---------- lofts ----------
def grid_mesh(points, closed_v=True, cap=True):
    """points (nu, nv, 3): rings along u. Returns verts, quads/tris; ends closed with fans."""
    nu, nv, _ = points.shape
    verts = points.reshape(-1, 3).tolist()
    faces = []
    for i in range(nu - 1):
        for j in range(nv if closed_v else nv - 1):
            a = i * nv + j; b = i * nv + (j + 1) % nv
            faces.append((a, b, b + nv, a + nv))
    if cap:
        for end in (0, nu - 1):
            c = len(verts)
            verts.append(points[end].mean(axis=0).tolist())
            for j in range(nv):
                a = end * nv + j; b = end * nv + (j + 1) % nv
                faces.append((c, b, a) if end == 0 else (c, a, b))
    return verts, faces

def airfoil(v):
    """Half thickness of a symmetric foil, 0..1 along the chord, greatest 0.5 (NACA 00xx, closed)."""
    v = np.clip(v, 0, 1)
    return 5 * (0.2969 * np.sqrt(v) - 0.126 * v - 0.3516 * v**2 + 0.2843 * v**3 - 0.1036 * v**4)

def wing(le, te, thick, normal, nv=48):
    """A fin between a leading edge and a trailing edge (each (nu, 3)), `thick` its greatest
    thickness at each station, `normal` the unit direction of its thickness ((nu, 3) or (3,)).
    Returns points (nu, nv, 3) and per-point (u, v, side)."""
    nu = len(le)
    ang = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    v = (1 - np.cos(ang)) / 2
    side = np.where(np.sin(ang) >= 0, 1.0, -1.0)
    half = airfoil(v) * side
    normal = np.broadcast_to(np.asarray(normal, float), (nu, 3))
    pts = (le[:, None, :] + (te - le)[:, None, :] * v[None, :, None]
           + normal[:, None, :] * (half[None, :, None] * thick[:, None, None]))
    u = np.linspace(0, 1, nu)
    attr = np.stack([np.broadcast_to(u[:, None], (nu, nv)), np.broadcast_to(v[None, :], (nu, nv)),
                     np.broadcast_to(side[None, :], (nu, nv))], axis=-1)
    return pts, attr

def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)

# ---------- Blender steps ----------
def outward(verts, faces):
    """Turns the faces to face outward, by the sign of the volume they enclose."""
    v = np.asarray(verts, float); vol = 0.0
    for f in faces:
        a = v[f[0]]
        for i in range(1, len(f) - 1):
            vol += np.dot(a, np.cross(v[f[i]], v[f[i + 1]]))
    return faces if vol > 0 else [tuple(reversed(f)) for f in faces]

def new_object(name, verts, faces, closed=False):
    if closed:
        faces = outward(verts, faces)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj

def positions(obj):
    n = len(obj.data.vertices)
    a = np.empty(n * 3, np.float32)
    obj.data.vertices.foreach_get("co", a)
    return a.reshape(n, 3).astype(np.float64)

def set_positions(obj, p):
    obj.data.vertices.foreach_set("co", np.asarray(p, np.float32).ravel())
    obj.data.update()

def normals(obj):
    n = len(obj.data.vertices)
    a = np.empty(n * 3, np.float32)
    obj.data.vertices.foreach_get("normal", a)
    return a.reshape(n, 3).astype(np.float64)

def with_modifier(obj, kind, name=None, keep=False, **props):
    """Applies one modifier and returns a new object with the result (the old one is removed)."""
    mod = obj.modifiers.new("m", kind)
    for k, v in props.items():
        setattr(mod, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), depsgraph=dg)
    out = bpy.data.objects.new(name or obj.name, mesh)
    bpy.context.scene.collection.objects.link(out)
    obj.modifiers.remove(mod)
    if not keep:
        old = obj.data
        bpy.data.objects.remove(obj)
        bpy.data.meshes.remove(old)
    return out

def rounder(points, quads, edges, quad_edges):
    """One step of Catmull-Clark on an all-quad closed mesh, as arrays: (points, quads), four times as many."""
    n, m = len(points), len(edges)
    centre = points[quads].mean(axis=1)
    gather = lambda index, values, size: np.stack([np.bincount(index, values[:, k], size) for k in range(3)], axis=1)
    beside = np.bincount(quad_edges.ravel(), minlength=m).astype(float)[:, None]
    middle = points[edges].mean(axis=1)
    edge = np.where(beside == 2, (middle * 2 + gather(quad_edges.ravel(), np.repeat(centre, 4, axis=0), m)) / 4, middle)
    round_ = np.bincount(quads.ravel(), minlength=n).astype(float)[:, None]
    spokes = np.bincount(edges.ravel(), minlength=n).astype(float)[:, None]
    F = gather(quads.ravel(), np.repeat(centre, 4, axis=0), n) / np.maximum(round_, 1)
    M = gather(edges.ravel(), np.repeat(middle, 2, axis=0), n) / np.maximum(spokes, 1)
    corner = np.where((round_ >= 3) & (round_ == spokes), (F + 2 * M + (round_ - 3) * points) / np.maximum(round_, 1), points)
    c = n + m + np.arange(len(quads)); e = n + quad_edges
    faces = np.stack([np.stack([quads[:, i], e[:, i], c, e[:, i - 1]], axis=1) for i in range(4)], axis=1).reshape(-1, 4)
    return np.concatenate([corner, edge, centre]), faces

def finer(obj, name):
    """The mesh with every quad made four and rounded. Blender's own subdivision took over 6 GB for this."""
    me = obj.data; read = lambda items, what, count: (lambda a: (items.foreach_get(what, a), a)[1])(np.empty(count, np.int32))
    assert len(me.loops) == 4 * len(me.polygons), "all faces must have four corners"
    quads = read(me.loops, "vertex_index", len(me.loops)).reshape(-1, 4); quad_edges = read(me.loops, "edge_index", len(me.loops)).reshape(-1, 4)
    edges = read(me.edges, "vertices", len(me.edges) * 2).reshape(-1, 2)
    points, faces = rounder(positions(obj), quads, edges, quad_edges)
    out = bpy.data.meshes.new(name)
    out.vertices.add(len(points)); out.vertices.foreach_set("co", points.astype(np.float32).ravel())
    out.loops.add(faces.size); out.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
    out.polygons.add(len(faces)); out.polygons.foreach_set("loop_start", np.arange(0, faces.size, 4, dtype=np.int32))
    out.update(calc_edges=True)
    made = bpy.data.objects.new(name, out); bpy.context.scene.collection.objects.link(made)
    bpy.data.objects.remove(obj); bpy.data.meshes.remove(me)
    return made

def join(objs, name):
    verts = []; faces = []; off = 0
    for o in objs:
        p = positions(o)
        verts.extend(p.tolist())
        for poly in o.data.polygons:
            faces.append(tuple(i + off for i in poly.vertices))
        off += len(p)
    for o in objs:
        m = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(m)
    return new_object(name, verts, faces)

def nearest(source_points, query_points):
    """For each query point, the index of the nearest source point."""
    tree = kdtree.KDTree(len(source_points))
    for i, p in enumerate(source_points):
        tree.insert(p, i)
    tree.balance()
    find = tree.find
    return np.fromiter((find(q)[1] for q in query_points.tolist()), dtype=np.int64, count=len(query_points))

def only(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def shade_smooth(obj):
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()

def colour_attribute(obj, name, rgba):
    attr = obj.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.asarray(rgba, np.float32).ravel())
    return attr

def emit_material(name, attribute):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = attribute
    nt.links.new(at.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat

def bake_target(obj, size):
    """Gives the low mesh a material whose active node is a fresh image; returns (image, set)."""
    mat = bpy.data.materials.new("bake")
    mat.use_nodes = True
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    mat.node_tree.nodes.active = node
    def use(name, w=size, h=size):
        img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        node.image = img
        return img
    return use

def bake(high, low, kind, extrusion, distance, samples=1, margin=16):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.render.bake.margin = margin
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = extrusion
    sc.render.bake.max_ray_distance = distance
    for o in sc.objects:
        o.select_set(False)
    high.select_set(True); low.select_set(True)
    bpy.context.view_layer.objects.active = low
    if kind == "NORMAL":
        bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    elif kind == "AO":
        bpy.ops.object.bake(type="AO")
    else:
        bpy.ops.object.bake(type="EMIT")

def bake_open(high, samples=24):
    """How open to the surrounding light each point of the detailed mesh is (0 shut in, 1 open),
    baked on the mesh itself with everything else kept out of the way."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = samples
    hidden = [o for o in sc.objects if o is not high and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    attr = high.data.color_attributes.new("open", "FLOAT_COLOR", "POINT")
    high.data.color_attributes.active_color = attr
    high.data.materials.clear(); high.data.materials.append(bpy.data.materials.new("plain"))
    only(high)
    sc.render.bake.use_selected_to_active = False
    sc.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="AO")
    sc.render.bake.target = "IMAGE_TEXTURES"
    for o in hidden:
        o.hide_render = False
    out = np.empty(len(high.data.vertices) * 4, np.float32)
    high.data.color_attributes["open"].data.foreach_get("color", out)
    return out.reshape(-1, 4)[:, 0].astype(np.float64)

def save_png(img, path):
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()

def pixels(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)

def image_from(name, array, space="Non-Color"):
    h, w, _ = array.shape
    img = bpy.data.images.new(name, w, h, alpha=array.shape[2] == 4 and True, float_buffer=False)
    img.colorspace_settings.name = space
    full = np.ones((h, w, 4), np.float32)
    full[:, :, :array.shape[2]] = array
    img.pixels.foreach_set(full.ravel())
    return img

def shrink(a, k=2):
    """Halves a picture by averaging 2x2 blocks."""
    h, w, c = a.shape
    return a.reshape(h // k, k, w // k, k, c).mean(axis=(1, 3))

def fresh(out):
    """An empty scene, and the folder to write to."""
    os.makedirs(out, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)

def mix(a, b, t):
    """Colours (or numbers) a to b by t (per point)."""
    t = np.asarray(t, float)
    a = np.asarray(a, float); b = np.asarray(b, float)
    # Colours get an axis more; one number a point (the shape of t) must not, or n points make an n x n table.
    if any(x.ndim and x.shape != t.shape for x in (a, b)):
        t = t[..., None]
    return a * (1 - t) + b * t
