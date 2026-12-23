"""Blender 5.3 CLI. Create a reduced copy of AI-Maid-san while keeping its facial animation data.
Usage: blender -b AI-Maid-san.blend --disable-autoexec --python-exit-code 1 -P reduce_maid.py -- NEW.blend
Adapted from the batler per-part Decimate and radius-aware strand resampler.
"""
import bpy, sys, math, os, json, collections
from pathlib import Path
from mathutils import Matrix
import numpy as np
sys.dont_write_bytecode=True
if '--' not in sys.argv or len(sys.argv[sys.argv.index('--')+1:])!=1:raise ValueError('Provide a new .blend path')
out=Path(sys.argv[-1]).expanduser().resolve()
if out.exists() or out.suffix.lower()!='.blend':raise FileExistsError(out)
out.parent.mkdir(exist_ok=True,parents=True)
sc=bpy.context.scene
master=bpy.data.collections['AI Maid-san']
groups={o.name:int(g.name[:2]) for g in master.children for o in g.all_objects if o.type=='MESH'}
objects=[sc.objects[name] for name in groups]
if len(objects)!=711 or sum(len(o.data.vertices) for o in objects)!=938341:raise ValueError('Expected the full-detail AI Maid-san model')
face=sc.objects['Face']
assert len(face.data.shape_keys.key_blocks)==26 and len(face.modifiers)==1
S=.0016

# Generate a closed, ring-based mesh with two end caps.
def faces(r, n, closed=True, caps=False, loop=False):
    fs = [(i * n + j, i * n + (j + 1) % n, (i + 1) % r * n + (j + 1) % n, (i + 1) % r * n + j) for i in range(r if loop else r - 1) for j in range(n if closed else n - 1)]
    if caps:
        fs.extend([tuple(range(n))[::-1], tuple(range((r - 1) * n, r * n))])
    return fs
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
        k = 4 if sides < 8 else 5
        a = np.arange(k) * math.tau / k
        out = p[:, None, :] + (1.071 if k == 4 else .968) * (e1[:, None] * np.cos(a)[None, :, None] + e2[:, None] * np.sin(a)[None, :, None])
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


def is_stroke(o):
    return groups[o.name]==2 and o.data.materials[0].name in ('Hair • contour','Hair • milk glints','Hair • rose gold')

# Fractions of the subdivided mesh's triangle count, not of the edit cage.
def ratio(o,n):
    name=o.name
    g=groups[name]
    if n<=180:return 1
    if g==1:
        if name.startswith(('Auricle','Neck')):return .104
        return 1
    if g==2:
        if name.startswith(('Ahoge','Forelock','Flyaway','Inner blush')):return .131
        if name.startswith(('Crown • shaded','Lining')):return .048
        if name.startswith(('Fringe','Temple')):return .102
        return .058
    if g==3:
        if name.startswith('Cap • gathered'):return .104
        if name.startswith('Alice band'):return .104
        if 'thread' in name or 'edge' in name:return .185
        return .34 if n>800 else 1
    if g==4:
        if name.startswith('Dress'):return .182
        if 'rose satin' in name:return .195
        if name.startswith('Petticoat'):return .082 if n>15000 else .098
        return .162
    if g==9:return .055 if name.startswith('Nail') else .061
    if g==10:return .044
    if g==11:
        if name.startswith('Shoe • vamp'):return .044
        if name.startswith('Shoe • sole'):return .048
        if name.startswith('Heel'):return .069
        if name.startswith('Buckle'):return .168
    if 'stitches' in name:return 1
    if name.startswith('Apron • 16 scallops'):return .128
    if name.startswith('Sleeve • apron frill'):return .088
    if name.startswith('Apron • gathered'):return .06
    if n<520:return .42
    if n<1800:return .169
    if n<6000:return .095
    return .061

def bake(parts):
    if not parts:return
    bpy.context.view_layer.update()
    dg=bpy.context.evaluated_depsgraph_get()
    copies=[(o,bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)) for o in parts]
    for o,mesh in copies:
        o.modifiers.clear()
        o.data=mesh

def normals(m):
    v=read(m.vertex_normals,'vector',3)
    a=m.attributes.new('_smooth','FLOAT_VECTOR','POINT')
    a.data.foreach_set('vector',v.ravel())

def restore(m):
    m.transform(Matrix.Scale(S,4))
    m.update()
    a=m.attributes['_smooth']
    v=read(a.data,'vector',3)
    lengths=np.linalg.norm(v,axis=1)
    v/=np.maximum(lengths[:,None],1.e-6)
    surface=read(m.vertex_normals,'vector',3)
    bad=(lengths<.52)|((surface*v).sum(axis=1)<.25)
    v[bad]=surface[bad]
    m.attributes.remove(a)
    m.normals_split_custom_set_from_vertices(v.tolist())

def guarded_bake(parts):
    # Protect the source vertices around any fold that would collapse into
    # itself. Only these parts are re-evaluated, from the full source surface.
    import bmesh
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree
    pending=list(parts)
    for turn in range(6):
        if not pending:break
        bpy.context.view_layer.update()
        dg=bpy.context.evaluated_depsgraph_get()
        copies=[(o,o.evaluated_get(dg).data.copy()) for o in pending]
        pending=[]
        for o,m in copies:
            bm=bmesh.new()
            bm.from_mesh(m)
            bm.faces.ensure_lookup_table()
            bm.transform(Matrix.Scale(S,4))
            bm.transform(o.matrix_world)
            b=BVHTree.FromBMesh(bm)
            hits=set()
            for i,j in b.overlap(b):
                if i>=j:continue
                f,g=bm.faces[i],bm.faces[j]
                if not set(f.verts).intersection(g.verts):
                    hits.update([v.index for v in f.verts])
                    hits.update([v.index for v in g.verts])
            bm.free()
            if hits:
                vg=o.vertex_groups.get('Keep folds') or o.vertex_groups.new(name='Keep folds')
                tree=KDTree(len(o.data.vertices))
                for v in o.data.vertices:tree.insert(v.co,v.index)
                tree.balance()
                lock=set()
                for k in sorted(hits):
                    lock.update(i for _,i,_ in tree.find_n(m.vertices[k].co,7+turn*5))
                vg.add(sorted(lock),1.,'REPLACE')
                mod=o.modifiers[-1]
                mod.vertex_group=vg.name
                mod.invert_vertex_group=True
                mod.ratio=min(1.,mod.ratio*1.10+(len(lock)*1.20)/len(o.data.vertices))
                if turn==4:mod.ratio=1.
                print('Fold protection',o.name,len(lock),'nearby vertices, ratio',round(mod.ratio,4),flush=True)
                bpy.data.meshes.remove(m)
                pending.append(o)
            else:
                o.modifiers.clear()
                o.data=m
                if 'Keep folds' in o.vertex_groups:o.vertex_groups.remove(o.vertex_groups['Keep folds'])
                restore(m)
    assert not pending

def shrink():
    counts=collections.defaultdict(lambda:[0,0,0])
    strokes=[o for o in objects if is_stroke(o)]
    geometry=[o for o in objects if not is_stroke(o) and o!=face]
    for o in geometry:
        for m in o.modifiers:
            if m.type=='SUBSURF':m.levels=m.render_levels
    bake([o for o in geometry if o.modifiers])
    print('Evaluated',len(geometry),'parts with final subdivision. Preserving all facial keys.',flush=True)
    for o in strokes:
        seam=bool(o.modifiers)
        o.modifiers.clear()
        assert thin(o,.074 if seam else .091 if o.name.startswith(('Edge','Silhouette')) else .112)==1
    print('Resampled',len(strokes),'hair strokes.',flush=True)
    reduced=[]
    for o in geometry:
        m=o.data
        r=ratio(o,len(m.vertices))
        if r>=.999:continue
        m.transform(Matrix.Scale(1./S,4))
        m.update()
        normals(m)
        mod=o.modifiers.new('Decimate','DECIMATE')
        mod.decimate_type='COLLAPSE'
        mod.ratio=r
        mod.use_collapse_triangulate=True
        reduced.append(o)
    print('Decimating',len(reduced),'parts.',flush=True)
    guarded_bake(reduced)
    for o in objects:
        m=o.data
        assert 'Tint' in m.color_attributes,o.name
        if o!=face:
            m.color_attributes.active_color_index=m.color_attributes.render_color_index=m.color_attributes.find('Tint')
        t=counts[groups[o.name]]
        t[0]+=1;t[1]+=len(m.vertices);t[2]+=len(m.loop_triangles)
    print('Cages',dict(counts),np.sum(list(counts.values()),axis=0),flush=True)
    for m in list(bpy.data.meshes):
        if not m.users:bpy.data.meshes.remove(m)
    for o in objects:
        if o!=face:o.data.name=o.name
    sc['Mesh edition']='Light / resampled hair, per-part decimation, authored Face intact'
    notes=bpy.data.texts.get('00  |  はじめに')
    if notes:
        text=notes.as_string()
        notes.clear()
        notes.write('軽量版　／　表情は元のシェイプキーを保持。髪の細線は曲がりに応じて分割し、衣装や髪の面を部位ごとに削減しています。\n\n'+text)
        notes.cursor_set(0,character=0)
    bpy.context.preferences.filepaths.save_version=0
    assert bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True,relative_remap=False)=={'FINISHED'}
if __name__=='__main__':shrink()
