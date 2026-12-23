"""Build the static light edition from the original batler.blend.
Examples (run from this script's folder, using the official Blender CLI):
  blender -b ../batler.blend --python-exit-code 1 -P reduce_batler.py -- work/test.blend
Only a new output file will be created. No imported files or plug-ins are required.
"""
import collections
import math
import sys
from pathlib import Path
import bpy
from mathutils import Matrix
import numpy as np
if '--' not in sys.argv or len(sys.argv[sys.argv.index('--') + 1:]) != 1:
    raise ValueError('Specify a new .blend file after --')
file = Path(sys.argv[-1]).expanduser().resolve()
if file.suffix.lower() != '.blend' or file.exists() or file == Path(bpy.data.filepath).resolve():
    raise ValueError('Choose an unused .blend output path')
sc = bpy.context.scene
objects = [o for o in sc.objects if o.type == 'MESH']
if sc.name != 'batler' or len(objects) != 381 or sum((len(o.data.vertices) for o in objects)) != 1198597:
    raise ValueError('Open the original batler.blend with its 381 editable meshes')
file.parent.mkdir(exist_ok=True, parents=True)
S = 1.8 / 945


# Identify each part from its original collection and name.
def category(ob, c):
    s = ob.name.lower()
    if c == 2:
        if 'combed strands' in s:
            return 'fibers'
        if 'hairline' in s:
            return 'cap'
        return 'locks'
    if c == 1:
        if 'head •' in s:
            return 'face'
        if 'neck' in s or 'auricle' in s:
            return 'neck and ears'
        if 'eyebrow hair' in s or 'lash' in s:
            return 'eye hairs'
        return 'eye'
    if c == 8:
        return 'hands' if 'palm' in s else 'nail'
    return str(c) + ' ' + ('cloth' if len(ob.data.vertices) > 950 else 'trim')


# Generate a closed, ring-based mesh with two end caps.
def faces(r, n, closed=True, caps=False, loop=False):
    fs = [(i * n + j, i * n + (j + 1) % n, (i + 1) % r * n + (j + 1) % n, (i + 1) % r * n + j) for i in range(r if loop else r - 1) for j in range(n if closed else n - 1)]
    if caps:
        fs.extend([tuple(range(n))[::-1], tuple(range((r - 1) * n, r * n))])
    return fs
registry = {}
for group in bpy.data.collections['batler'].children:
    for obj in group.all_objects:
        if obj.type == 'MESH':
            registry[obj.name] = category(obj, int(group.name[:2]))
if len(registry) != len(objects):
    raise ValueError('Unexpected group layout')

def read(a, k, n, t='f'):
    r = np.empty((len(a), n), dtype=t)
    a.foreach_get(k, r.ravel())
    return r

def init_m(m, mat, col):
    m.materials.append(mat)
    m.polygons.foreach_set('use_smooth', np.ones(len(m.polygons), dtype='bool'))
    attr = m.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='POINT')
    attr.data.foreach_set('color', np.tile(np.array(col, dtype='f'), len(m.vertices)))
    m.color_attributes.active_color_index = m.color_attributes.find('Tint')
    m.color_attributes.render_color_index = m.color_attributes.find('Tint')
    m.update()


# Keep each strand. Replace only redundant sections of its centreline.
def thin(o, slack):
    old = o.data
    tab = read(old.polygons, 'loop_total', 1, 'i').ravel()
    caps = np.where(tab != 4)[0]
    assert len(caps) > 0 and len(caps) % 2 == 0, (o.name, tab.shape, len(caps))
    verts = read(old.vertices, 'co', 3).astype('d')
    color = tuple(old.color_attributes['Tint'].data[0].color)
    first = 0
    v = []
    f = []
    segments = 0
    for a, b in zip(caps[::2], caps[1::2]):
        start = old.polygons[a]
        end = old.polygons[b]
        i0 = min(start.vertices)
        i1 = max(end.vertices) + 1
        sides = len(start.vertices)
        assert i0 == first and (i1 - i0) % sides == 0, (o.name, i0, i1, first)
        first = i1
        rings = verts[i0:i1].reshape((-1, sides, 3))
        n = len(rings)
        mid = rings.mean(axis=1)
        r = np.linalg.norm(rings[:, 0] - mid, axis=1)

        # The error metric includes the change in radius near the tips.
        keep = {0, n - 1}
        todo = [(0, n - 1)]
        while todo:
            i, j = todo.pop()
            if j - i < 2:
                continue
            vdir = mid[j] - mid[i]
            u = np.clip((mid[i + 1:j] - mid[i]) @ vdir / max(float(vdir @ vdir), 1e-18), 0.0, 1.0)
            e = np.linalg.norm(mid[i + 1:j] - mid[i] - u[:, None] * vdir, axis=1)
            e += 1.17 * np.abs(r[i + 1:j] - r[i] - u * (r[j] - r[i]))
            at = e.argmax()
            if e[at] > slack * S or (i == 0 and j == n - 1):
                k = int(i + 1 + at)
                keep.add(k)
                todo.extend([(i, k), (k, j)])
        idx = sorted(keep)
        p = mid[idx]
        rr = r[idx]
        e1 = rings[idx, 0] - p
        e2 = (rings[idx, 1] - p - e1 * math.cos(2 * math.pi / sides)) / math.sin(2 * math.pi / sides)
        k = 3 if sides == 5 else 4
        a = np.arange(k) * math.tau / k
        out = p[:, None, :] + (1.149 if k == 3 else 1.082) * (e1[:, None] * np.cos(a)[None, :, None] + e2[:, None] * np.sin(a)[None, :, None])
        off = len(v)
        v.extend(out.reshape((-1, 3)).tolist())
        f.extend((tuple((off + i for i in reversed(poly))) for poly in faces(len(idx), k, True, True)))
        segments += 1
    assert first == len(verts)
    m = bpy.data.meshes.new(o.name + ' • reduced')
    m.from_pydata(v, [], f)
    init_m(m, old.materials[0], color)
    o.data = m
    o['Strands'] = segments
    return segments


# Collapse ratios are fractions of triangles to keep, by part.
def ratio(name, k, n):
    if any((x in name for x in ('Outseam • pick stitch', 'Leather • eyelets', 'Hairline • sculpted cap', 'Welt • saddle stitches'))):
        return 1.0
    if n < 200:
        return 1.0
    if k == 'face':
        return 0.274
    if k == 'locks':
        return 0.118
    if k == 'cap':
        return 1.0
    if k == 'eye':
        if 'Globe' in name:
            return 0.206
        if 'Iris' in name:
            return 0.708
        if 'Brow arch' in name:
            return 0.169
        return 0.86
    if k == 'eye hairs':
        return 1.0
    if k == 'neck and ears':
        return 0.132
    if k == 'hands':
        return 0.135
    if k == 'nail':
        return 0.093
    if k.endswith('trim'):
        if n < 860:
            return 0.45
        if n > 4250:
            return 0.116
        return 0.28
    return {'3 cloth': 0.123, '4 cloth': 0.115, '5 cloth': 0.146, '6 cloth': 0.112, '7 cloth': 0.17}.get(k, 0.31)


# Collect evaluated meshes in one pass, then detach modifiers.
def apply_mods(objects):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    result = []
    for o in objects:
        if len(o.modifiers) == 0:
            continue
        tmp = o.evaluated_get(dg).data.copy()
        result.append((o, tmp))
    for o, mesh in result:
        o.modifiers.clear()
        o.data = mesh
done = collections.defaultdict(lambda: [0, 0, 0])
for o in objects:
    for m in o.modifiers:
        if m.type == 'SUBSURF':
            m.levels = m.render_levels
apply_mods(objects)
print('Evaluated original mesh.', flush=True)

# Bake the result into the new file only. The original model stays editable.
before = {}
reduction = []
fib = 0
for o in objects:
    k = registry[o.name]
    m = o.data
    n = len(m.vertices)
    before[o.name] = n
    if k == 'fibers' or (k == 'cap' and 'Temple •' in o.name) or (k == 'eye hairs' and 'Eyebrow hairs' in o.name):
        fib += thin(o, 0.115 if k == 'fibers' else 0.051)
        continue
    r = min(1.0, ratio(o.name, k, n))
    if r >= 0.997:
        continue

    # Scale into guide space for small features. Preserve shading through a temporary attribute.
    m.transform(Matrix.Scale(1 / S, 4))
    m.update()
    normals = read(m.vertex_normals, 'vector', 3)
    attr = m.attributes.new('_smooth', 'FLOAT_VECTOR', 'POINT')
    attr.data.foreach_set('vector', normals.ravel())
    mod = o.modifiers.new('Decimate', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = r
    mod.use_collapse_triangulate = True
    reduction.append(o)
print('Retained hair and eyebrow strands', fib, 'Decimating', len(reduction), 'objects.', flush=True)
apply_mods(reduction)

# Restore metre scale and transfer the original smooth normals.
for o in reduction:
    m = o.data
    m.transform(Matrix.Scale(S, 4))
    m.update()
    attr = m.attributes.get('_smooth')
    if attr:
        values = read(attr.data, 'vector', 3)
        l = np.linalg.norm(values, axis=1)
        normals = read(m.vertex_normals, 'vector', 3)
        values /= np.maximum(l[:, None], 1e-06)
        bad = (l < 0.52) | ((normals * values).sum(axis=1) < 0.25)
        values[bad] = normals[bad]
        m.attributes.remove(attr)
        m.normals_split_custom_set_from_vertices(values.tolist())
for o in objects:
    k = registry[o.name]
    m = o.data
    m.name = o.name + ' • light'
    assert m.color_attributes.get('Tint'), o.name
    m.color_attributes.active_color_index = m.color_attributes.find('Tint')
    m.color_attributes.render_color_index = m.color_attributes.find('Tint')
    size = done[k]
    size[0] += before[o.name]
    size[1] += len(m.vertices)
    size[2] += len(m.loop_triangles)
print(dict(done), flush=True)
print('mesh totals', np.sum(list(done.values()), axis=0), flush=True)

# Discard unused temporary meshes before saving.
for m in list(bpy.data.meshes):
    if not m.users:
        bpy.data.meshes.remove(m)
sc['Static reduction'] = 'Decimate + adaptive resampling'
sc['Base model'] = 'batler'
if len(bpy.data.texts):
    bpy.data.texts[0].write('\n軽量版です。髪の細線の分割数を調整し、部位別に面を削減しています。編集用の元ファイルは batler.blend です。\n')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(file), compress=True, relative_remap=False)
