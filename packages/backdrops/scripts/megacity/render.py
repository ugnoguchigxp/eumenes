"""Pictures of the packed props, to be looked at (make.ts runs it on what it read back from the GLBs):
    blender -b --factory-startup --python-exit-code 1 -P render.py -- <job.json>
The job: {"shots": [{"out", "width", "height", "eye", "look", "lens", "wall", "floor",
"items": [{"file", "shape", "at", "tint"}]}]}. Faces seen from behind come out bright green.
"""
import json
import sys

import bpy
from mathutils import Vector


def to_blender(x, y, z):
    return (x, -z, y)


def socket(node, *names):
    for name in names:
        if name in node.inputs:
            return node.inputs[name]
    raise KeyError(names)


def surface(name, tint):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    nodes.clear()

    def node(kind, **values):
        made = nodes.new(kind)
        for key, value in values.items():
            setattr(made, key, value)
        return made

    def attribute(name):
        return node("ShaderNodeAttribute", attribute_name=name)

    colour, amount = attribute("colour"), attribute("tint")
    glow, open_ = attribute("glow"), attribute("open")
    paint = node("ShaderNodeMix", data_type="RGBA")
    paint.inputs[0].default_value = 0
    links.new(amount.outputs["Fac"], paint.inputs[0])
    paint.inputs[6].default_value = (1, 1, 1, 1)
    paint.inputs[7].default_value = (*tint, 1)
    base = node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    base.inputs[0].default_value = 1
    links.new(colour.outputs["Color"], base.inputs[6])
    links.new(paint.outputs[2], base.inputs[7])
    # (The baked openness darkens the colour here; in the browser it dims the sky's light.)
    shaded = node("ShaderNodeVectorMath", operation="SCALE")
    links.new(base.outputs[2], shaded.inputs[0])
    soften = node("ShaderNodeMapRange")
    links.new(open_.outputs["Fac"], soften.inputs[0])
    soften.inputs[3].default_value = 0.25
    soften.inputs[4].default_value = 1.0
    links.new(soften.outputs[0], socket(shaded, "Scale"))
    lit = node("ShaderNodeBsdfPrincipled")
    links.new(shaded.outputs[0], lit.inputs["Base Color"])
    lit.inputs["Roughness"].default_value = 0.62
    lit.inputs["Metallic"].default_value = 0.1
    links.new(base.outputs[2], socket(lit, "Emission Color", "Emission"))
    strength = node("ShaderNodeMath", operation="MULTIPLY")
    links.new(glow.outputs["Fac"], strength.inputs[0])
    strength.inputs[1].default_value = 2.2
    links.new(strength.outputs[0], lit.inputs["Emission Strength"])
    geometry = node("ShaderNodeNewGeometry")
    wrong = node("ShaderNodeEmission")
    wrong.inputs["Color"].default_value = (0, 1, 0, 1)
    either = node("ShaderNodeMixShader")
    # (Only as the camera sees it, or the green would light what is around.)
    path = node("ShaderNodeLightPath")
    both = node("ShaderNodeMath", operation="MULTIPLY")
    links.new(geometry.outputs["Backfacing"], both.inputs[0])
    links.new(path.outputs["Is Camera Ray"], both.inputs[1])
    links.new(both.outputs[0], either.inputs[0])
    links.new(lit.outputs[0], either.inputs[1])
    links.new(wrong.outputs[0], either.inputs[2])
    output = node("ShaderNodeOutputMaterial")
    links.new(either.outputs[0], output.inputs["Surface"])
    return material


def plain(name, rgb):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    lit = material.node_tree.nodes["Principled BSDF"]
    lit.inputs["Base Color"].default_value = (*rgb, 1)
    lit.inputs["Roughness"].default_value = 0.8
    return material


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def shape(item, cache):
    data = cache.setdefault(item["file"], json.load(open(item["file"])))[item["shape"]]
    p, n = data["position"], data["normal"]
    points = [to_blender(*p[i:i + 3]) for i in range(0, len(p), 3)]
    faces = [data["index"][i:i + 3] for i in range(0, len(data["index"]), 3)]
    mesh = bpy.data.meshes.new(item["shape"])
    mesh.from_pydata(points, [], faces)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.normals_split_custom_set_from_vertices(
        [Vector(to_blender(*n[i:i + 3])).normalized() for i in range(0, len(n), 3)])
    count = len(points)
    colour = mesh.attributes.new("colour", "FLOAT_COLOR", "POINT")
    colour.data.foreach_set("color", [v for i in range(count)
                                      for v in (*data["color"][4 * i:4 * i + 3], 1.0)])
    for name, values in (("tint", data["color"][3::4]), ("glow", data["uv"][0::2]),
                         ("open", data["uv"][1::2])):
        mesh.attributes.new(name, "FLOAT", "POINT").data.foreach_set("value", values)
    obj = link(bpy.data.objects.new(item["shape"], mesh))
    obj.location = to_blender(*item["at"])
    obj.data.materials.append(surface(item["shape"], item["tint"]))
    return obj


def lamp(name, kind, energy, colour, at, towards, size=None):
    light = bpy.data.lights.new(name, kind)
    light.energy, light.color = energy, colour
    if size:
        light.size = size
    obj = link(bpy.data.objects.new(name, light))
    obj.location = at
    obj.rotation_euler = (Vector(towards) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    return obj


def slab(name, rgb, corners):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(*c) for c in corners], [], [[0, 1, 2, 3]])
    mesh.update()
    obj = link(bpy.data.objects.new(name, mesh))
    obj.data.materials.append(plain(name, rgb))


def shot(spec, cache):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    for item in spec["items"]:
        shape(item, cache)
    if spec.get("wall") is not None:
        z = spec["wall"]
        slab("wall", (0.045, 0.042, 0.055), [(-30, -5, z), (30, -5, z), (30, 14, z), (-30, 14, z)])
    if spec.get("floor") is not None:
        y = spec["floor"]
        slab("floor", (0.03, 0.03, 0.038), [(-30, y, 30), (30, y, 30), (30, y, -6), (-30, y, -6)])
    look = Vector(to_blender(*spec["look"]))
    eye = Vector(to_blender(*spec["eye"]))
    camera = bpy.data.cameras.new("camera")
    camera.lens = spec["lens"]
    view = link(bpy.data.objects.new("camera", camera))
    view.location = eye
    view.rotation_euler = (look - eye).to_track_quat("-Z", "Y").to_euler()
    scene.camera = view
    reach = (eye - look).length
    lamp("warm", "AREA", 14 * reach * reach, (1.0, 0.74, 0.48),
         look + Vector(to_blender(0.55, 0.6, 0.6)) * reach, look, size=reach * 0.25)
    lamp("cool", "AREA", 5 * reach * reach, (0.42, 0.6, 1.0),
         look + Vector(to_blender(-0.8, 0.15, 0.5)) * reach, look, size=reach * 0.5)
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    back = world.node_tree.nodes["Background"]
    back.inputs["Color"].default_value = (0.05, 0.05, 0.078, 1)
    back.inputs["Strength"].default_value = 3.0
    scene.world = world
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = spec["width"], spec["height"]
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = spec["out"]
    bpy.ops.render.render(write_still=True)


job = json.load(open(sys.argv[sys.argv.index("--") + 1]))
cache = {}
for each in job["shots"]:
    shot(each, cache)
