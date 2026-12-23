"""仕上げ：つないだ体を上限の頂点数まで減らし、細かい形と色を絵に焼き、骨と動きを付けて書き出す。

書き出すもの：raw/<ID>.glb（圧縮前。pack.ts が glb/<ID>.glb にする）、source/<ID>.blend（続きの手直し用）。
"""
import os, sys
import numpy as np
import bpy
from mathutils import kdtree
from lib import *
import rig as rigging

HERE = os.environ.get("MODELS_WORK") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../verification-reports/models/creatures")
RAW = os.path.join(HERE, "raw"); SOURCE = os.path.join(HERE, "source")

def written(obj):
    """How many vertices the GLB will have: one for each different (vertex, place in the picture)."""
    mesh = obj.data; n = len(mesh.loops)
    vert = np.empty(n, np.int32); mesh.loops.foreach_get("vertex_index", vert)
    if not mesh.uv_layers:
        return len(np.unique(vert))
    uv = np.empty(n * 2, np.float32); mesh.uv_layers.active.data.foreach_get("uv", uv)
    key = np.concatenate([vert[:, None].astype(np.int64), np.round(uv.reshape(n, 2) * 16384).astype(np.int64)], axis=1)
    return len(np.unique(key, axis=0))

def lay_out(obj, chart_of, uv_of):
    """Gives every face a chart and every corner its place in the picture, by rule: the unwrap is
    the species' own, so a seam runs only where two charts meet and few vertices are gained."""
    mesh = obj.data; n = len(mesh.polygons)
    centre = np.empty(n * 3, np.float32); mesh.polygons.foreach_get("center", centre)
    normal = np.empty(n * 3, np.float32); mesh.polygons.foreach_get("normal", normal)
    charts = chart_of(centre.reshape(n, 3).astype(np.float64), normal.reshape(n, 3).astype(np.float64))
    total = np.empty(n, np.int32); mesh.polygons.foreach_get("loop_total", total)
    face = np.repeat(np.arange(n), total)
    vert = np.empty(len(mesh.loops), np.int32); mesh.loops.foreach_get("vertex_index", vert)
    uv = uv_of(positions(obj)[vert], charts[face])
    layer = mesh.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", np.asarray(uv, np.float32).ravel())
    mesh.update()

def skin(name, colour, normal=None, rough=0.55, glow=None, double=False, vertex_colour=False, clip=False, blend=False):
    """The one material of an animal."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not double
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0
    if colour is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = colour
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if clip:
            cut = nt.nodes.new("ShaderNodeMath"); cut.operation = "GREATER_THAN"; cut.inputs[1].default_value = 0.5
            nt.links.new(t.outputs["Alpha"], cut.inputs[0]); nt.links.new(cut.outputs[0], bsdf.inputs["Alpha"])
    elif vertex_colour:
        t = nt.nodes.new("ShaderNodeVertexColor"); t.layer_name = "Color"
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if blend:
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"]); m.surface_render_method = "BLENDED"
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if glow is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = glow
        nt.links.new(t.outputs["Color"], bsdf.inputs["Emission Color"]); bsdf.inputs["Emission Strength"].default_value = 1
    return m

def write(name, meshes, arm=None):
    """raw/<name>.glb and source/<name>.blend, with these meshes (and their armature) only."""
    keep = list(meshes) + ([arm] if arm else [])
    for o in list(bpy.data.objects):
        if o not in keep:
            m = o.data; bpy.data.objects.remove(o)
            if m and m.users == 0 and isinstance(m, bpy.types.Mesh):
                bpy.data.meshes.remove(m)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    for o in bpy.context.scene.objects:
        o.select_set(True)
    for o in meshes:
        o.data.validate()
    os.makedirs(RAW, exist_ok=True); os.makedirs(SOURCE, exist_ok=True)
    path = os.path.join(RAW, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_normals=True, export_tangents=False, export_texcoords=True, export_attributes=True,
        export_materials="EXPORT", export_image_format="AUTO", export_vertex_color="MATERIAL",
        export_skins=True, export_influence_nb=4, export_def_bones=False, export_rest_position_armature=True,
        export_morph=False, export_animations=bool(arm), export_animation_mode="ACTIONS",
        export_force_sampling=False, export_optimize_animation_size=False)
    for img in bpy.data.images:
        if img.has_data and not img.packed_file:
            img.pack()
    blend = os.path.join(SOURCE, name + ".blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    log("wrote", name, "raw", os.path.getsize(path), "blend", os.path.getsize(blend))

def finish(name, stage, parts, coarse, fine, paint, chart, uv, rig, weights, clips, near, far,
           voxel=0.0019, colour_size=(512, 512), normal_size=(1024, 512), smoothing=4, cage=(0.004, 0.012),
           rough=0.55, shade=0.5, normal=True, glow=None, open_from=0.25):
    """parts: [(object, per-vertex (u, v, side), part number)], closed bodies that overlap; they are
    fused into one skin. For points p with their part and fin coordinates attr:
      coarse / fine(p, part, attr)  how far to push each point out (fine only goes into the picture)
      paint(p, part, attr)          the colour there as the eye sees it (n, 3), 0..1
      chart(p, normal, part, attr)  the piece of the unwrap a face belongs to
      uv(p, chart, in_part)         its place in the picture; in_part(k)(p) gives part k's attr there
      weights(p, part, attr)        {bone: how much it carries the point}
      glow(p, part, attr)           light of its own (n, 3), if any
    near / far: the most vertices each written mesh may have (far 0: none).
    shade: how dark the shut-in places become (0 none)."""
    src_pos = np.concatenate([positions(o) for o, a, k in parts])
    src_attr = np.concatenate([a for o, a, k in parts])
    src_part = np.concatenate([np.full(len(o.data.vertices), k) for o, a, k in parts])
    size = src_pos.max(axis=0) - src_pos.min(axis=0)
    assert np.isfinite(src_pos).all() and size.max() < 2.0 and voxel >= 0.0015, "部品の大きさか細かさが想定の外（大きさ %s、ボクセル %s）" % (size, voxel)
    whole = join([o for o, a, k in parts], "whole")
    fused = with_modifier(whole, "REMESH", "fused", mode="VOXEL", voxel_size=voxel * (1.35 if stage == "shape" else 1),
                          adaptivity=0.0, use_smooth_shade=True)
    if smoothing:
        fused = with_modifier(fused, "SMOOTH", "fused", factor=0.5, iterations=smoothing)
    log("fused", len(fused.data.vertices), "verts")
    assert len(fused.data.vertices) < 300000, "つないだ体が30万点を超えた。voxel を大きくする"
    trees = {}
    def tree_of(k):
        if k not in trees:
            own = np.arange(len(src_part)) if k is None else np.nonzero(src_part == k)[0]
            t = kdtree.KDTree(len(own))
            for i, q in enumerate(src_pos[own].tolist()):
                t.insert(q, i)
            t.balance(); trees[k] = (own, t)
        return trees[k]
    def near_index(p, k=None):
        own, t = tree_of(k); find = t.find
        return own[np.fromiter((find(q)[1] for q in p.tolist()), dtype=np.int64, count=len(p))]
    def at(p):
        i = near_index(p)
        return src_part[i], src_attr[i]
    in_part = lambda k: (lambda p: src_attr[near_index(p, k)])
    def displaced(obj, detail):
        p = positions(obj); part, attr = at(p)
        h = coarse(p, part, attr)
        if detail:
            h = h + fine(p, part, attr)
        set_positions(obj, p + normals(obj) * h[:, None])
        return part, attr
    base = fused.copy(); base.data = fused.data.copy(); bpy.context.scene.collection.objects.link(base)
    displaced(base, False)
    def chart_of(centre, normal):
        part, attr = at(centre)
        return chart(centre, normal, part, attr)
    def reduced(source, label, most, unwrap):
        """The mesh cut down until the written file holds at most `most` vertices."""
        faces = most * 1.72
        for _ in range(5):
            tris = sum(len(p.vertices) - 2 for p in source.data.polygons)
            low = with_modifier(source, "DECIMATE", label, keep=True, ratio=min(1.0, faces / tris))
            low = with_modifier(low, "TRIANGULATE", label)
            if unwrap:
                low.data.materials.clear(); low.data.materials.append(bpy.data.materials.new("m"))
                lay_out(low, chart_of, lambda p, c: uv(p, c, in_part))
            n = written(low)
            if most * 0.965 <= n <= most:
                break
            faces *= most * 0.985 / n
            m = low.data; bpy.data.objects.remove(low); bpy.data.meshes.remove(m)
        low.name = low.data.name = label
        shade_smooth(low)
        log(label, n, "vertices to write,", len(low.data.polygons), "triangles")
        return low
    low = reduced(base, name + "_near", near, True)
    lods = [low]
    if far:
        lods.append(reduced(low, name + "_far", far, False))
    if stage == "shape":
        colour_image = normal_image = glow_image = None
    else:
        high = finer(fused, "high")
        log("subdivided", len(high.data.vertices), "verts")
        part, attr = displaced(high, True)
        shade_smooth(high)
        p = positions(high)
        log("high", len(p), "verts")
        colour = np.clip(np.array(paint(p, part, attr), float), 0, 1)
        log("painted")
        if shade:
            is_open = np.clip((bake_open(high) - open_from) / 0.6, 0, 1) ** 0.8
            colour *= (1 - shade * (1 - is_open))[:, None]
        log("shut-in places")
        rgba = lambda c: np.concatenate([c, np.ones((len(p), 1))], axis=1)
        use = bake_target(low, 8)
        def picture(label, size, kind, values=None, space="Non-Color"):
            if values is not None:
                colour_attribute(high, label, rgba(values))
                high.data.materials.clear(); high.data.materials.append(emit_material(label, label))
            img = use(label, size[0] * 2, size[1] * 2)
            bake(high, low, kind, *cage)
            a = shrink(pixels(img))[:, :, :3]
            if kind == "NORMAL":
                a = a * 2 - 1
                a = a / np.maximum(np.linalg.norm(a, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5
            return image_from(name + "-" + label, np.clip(a, 0, 1), space)
        colour_image = picture("colour", colour_size, "EMIT", colour, "sRGB")
        glow_image = picture("glow", colour_size, "EMIT", np.clip(glow(p, part, attr), 0, 1), "sRGB") if glow else None
        normal_image = picture("normal", normal_size, "NORMAL") if normal else None
        log("baked")
    material = skin(name, colour_image, normal_image, rough, glow_image)
    bound = []
    for o in lods:
        o.data.materials.clear(); o.data.materials.append(material)
        q = positions(o); part, attr = at(q)
        bound.append((o, weights(q, part, attr)))
    arm = rigging.build(rig, clips, bound, name)
    write(name, lods, arm)
