"""See bake-ai-lab.ts for the two export commands.

Fixed 40 mm camera. Bake the interior twice with transparent glazing. Keep reflections from
the city and the hologram, whose geometry will be drawn separately in the browser.
"""
import json
import math
import os
import sys
from array import array
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(exist_ok=True)
scene = bpy.context.scene
camera = scene.camera
layout = json.loads((Path(__file__).resolve().parents[1] /
                     "src/themes/ai-lab/layout.json").read_text())


def part(obj):
    return obj.get("id") or (obj.parent and obj.parent.get("id")) or ""


def projection(obj):
    key = part(obj)
    return key.startswith("sat") or key in ("network", "orbit")


def compose():
    # Fit one wall-to-wall span at the hologram. The glass dome provides
    # the upper bound of the room, the floor the lower bound.
    target = next(o for o in scene.objects if o.get("id") == "network").location.copy()
    focus = layout["focus"]
    assert (target - Vector((focus["x"], focus["y"], focus["height"]))).length < 1e-5
    roof = next(o for o in scene.objects if o.get("id") == "roof")
    assert abs(max((roof.matrix_world @ v.co).z for v in roof.data.vertices) - layout["roomHeight"]) < 1e-4
    camera.data.sensor_fit = "HORIZONTAL"
    camera.data.sensor_width = layout["sensorWidth"]
    camera.data.lens = layout["focalLength"]
    depth = layout["roomWidth"] * camera.data.lens / camera.data.sensor_width
    rise = target.z - layout["cameraHeight"]
    camera.location = target - Vector((0, math.sqrt(depth * depth - rise * rise), rise))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()


def extend_floor():
    # The original asset omits planks hidden by the desk. The pulled-back
    # camera sees past that edge. Repeat a herringbone pattern below it.
    shell = next(o for o in scene.objects if o.get("id") == "shell")
    floor = shell.copy()
    floor["id"] = "floor"
    floor.data = shell.data.copy()
    bm = bmesh.new()
    bm.from_mesh(floor.data)
    keep = floor.data.materials.find("Plank0")
    assert keep >= 0
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != keep], context="FACES")
    bm.to_mesh(floor.data)
    bm.free()
    floor.location += Vector((0, -1.35 * 2 ** 0.5, -0.001))
    scene.collection.objects.link(floor)


def bake_room():
    extend_floor()
    if os.getenv("METAL"):
        devices = bpy.context.preferences.addons["cycles"].preferences
        devices.compute_device_type = "METAL"
        devices.refresh_devices()
        for device in devices.devices:
            device.use = device.type == "METAL"
        scene.cycles.device = "GPU"
    for obj in scene.objects:
        if part(obj) in ("city", "sky", "arm") or projection(obj):
            obj.visible_camera = False
    # The slits between planks must reveal only dark backing, even with transparent film.
    bpy.ops.mesh.primitive_plane_add(size=16, location=(5, 2, -0.005))
    backing = bpy.data.materials.new("Floor backing")
    backing.diffuse_color = (0.026, 0.011, 0.008, 1)
    bpy.context.object.data.materials.append(backing)
    render = scene.render
    render.resolution_x = 1920
    render.resolution_y = 2 * math.ceil(render.resolution_x * layout["roomHeight"] / layout["roomWidth"] / 2)
    render.resolution_percentage = 100
    render.film_transparent = True
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGBA"
    scene.cycles.samples = 64
    for name in ("night", "day"):
        if name == "day":
            background = scene.world.node_tree.nodes["Background"]
            background.inputs[0].default_value = (0.50, 0.71, 1.0, 1)
            background.inputs[1].default_value = 1.25
            window = scene.objects["窓からの光"].data
            window.color = (0.84, 0.93, 1.0)
            window.energy = 1300
            sun = bpy.data.lights.new("Daylight", "SUN")
            sun.angle = 0.12
            sun.energy = 2.6
            sun.color = (1.0, 0.88, 0.72)
            obj = bpy.data.objects.new("Daylight", sun)
            scene.collection.objects.link(obj)
            obj.rotation_euler = (-0.65, 0.72, 0)
        render.filepath = str(out / (name + ".png"))
        bpy.ops.render.render(write_still=True)


def export_geometry():
    # Y up, looking down -Z. Leave the seat's slight upward tilt to the camera.
    eye = camera.matrix_world.translation
    right = camera.matrix_world.col[0].xyz.normalized()
    back = right.copy()
    back.x, back.y, back.z = right.y, -right.x, 0

    def coordinates(v):
        v = v - eye
        return (right.dot(v), v.z, back.dot(v))

    centre = coordinates(next(o for o in scene.objects if o.get("id") == "network").location)
    base = coordinates(Vector((8.30, 6.24, 1.00)))
    layers = {}
    for obj in scene.objects:
        city = part(obj) in ("city", "sky")
        arm = part(obj) == "arm"
        if not city and not projection(obj) and not arm:
            continue
        data = obj.data
        name = ("windows" if obj.type == "POINTCLOUD" else "city") if city else {
            "CURVES": "links", "POINTCLOUD": "nodes", "MESH": "bars"
        }[obj.type]
        if part(obj) == "sky":
            name = "stars"
        if arm:
            name = "servo" if obj.type == "MESH" else "cable"
        layer = layers.setdefault(name, {"position": [], "color": [], "radius": []})
        nodes = data.materials[0].node_tree.nodes
        ramp = next(n.color_ramp for n in nodes if n.type == "VALTORGB")
        finish = data.attributes["finish"].data
        points = data.attributes["position"].data

        def vertex(index, colour):
            position = coordinates(obj.matrix_world @ points[index].vector)
            if not city:
                position = [x - c for x, c in zip(position, base if arm else centre)]
            layer["position"].extend(position)
            layer["color"].extend(ramp.evaluate(finish[colour].value)[:3])
            if obj.type == "POINTCLOUD":
                layer["radius"].append(data.attributes["radius"].data[index].value)

        if obj.type == "MESH":
            data.calc_loop_triangles()
            for face in data.loop_triangles:
                for index in face.vertices:
                    vertex(index, face.polygon_index)
        elif obj.type == "CURVES":
            offsets = data.curve_offset_data
            cyclic = data.attributes.get("cyclic")
            for i in range(len(data.curves)):
                first, end = offsets[i].value, offsets[i + 1].value
                for index in range(first, end - 1):
                    vertex(index, i)
                    vertex(index + 1, i)
                if cyclic and cyclic.data[i].value:
                    vertex(end - 1, i)
                    vertex(first, i)
        else:
            for index in range(len(points)):
                vertex(index, index)

    # Preserve the published local vertex coordinates (including the seeds
    # for every window light). Put the old coordinate frame under the new lens.
    old_eye = eye.copy()
    old_right = right.copy()
    compose()
    eye = camera.matrix_world.translation
    right = camera.matrix_world.col[0].xyz.normalized()
    back = Vector((right.y, -right.x, 0))
    centre = coordinates(next(o for o in scene.objects if o.get("id") == "network").location)
    base = coordinates(Vector((8.30, 6.24, 1.00)))
    result = {"centre": centre, "base": base, "pitch": -camera.matrix_world.col[2].z,
              "origin": coordinates(old_eye),
              "turn": right.to_2d().angle_signed(old_right.to_2d()),
              "tanHalfWidth": camera.data.sensor_width / (2 * camera.data.lens),
              "layers": layers}
    (out / "model.json").write_text(json.dumps(result))


def export_room():
    # The room itself, for the visions that paint it anew: under the standard lens, in the
    # frame of export_geometry. The glazing is left out: one looks through it. The planks
    # lie apart with nothing below them, so the floor is one sheet as wide as all of them.
    compose()
    extend_floor()
    eye = camera.matrix_world.translation
    right = camera.matrix_world.col[0].xyz.normalized()
    back = Vector((right.y, -right.x, 0))
    graph = bpy.context.evaluated_depsgraph_get()
    corners = array("f")
    planks = []
    for obj in scene.objects:
        if obj.type != "MESH" or obj.hide_render or projection(obj):
            continue
        if part(obj) in ("city", "sky", "arm"):
            continue
        shape = obj.evaluated_get(graph)
        data = shape.to_mesh()
        data.calc_loop_triangles()
        clear = {i for i, slot in enumerate(obj.material_slots)
                 if slot.material and slot.material.name in ("Glazing", "Crystal")}
        floor = {i for i, slot in enumerate(obj.material_slots)
                 if slot.material and slot.material.name.startswith("Plank")}
        for face in data.loop_triangles:
            if face.material_index in clear:
                continue
            for index in face.vertices:
                v = obj.matrix_world @ data.vertices[index].co - eye
                place = (right.dot(v), v.z, back.dot(v))
                if face.material_index in floor:
                    planks.append(place)
                else:
                    corners.extend(place)
        shape.to_mesh_clear()
    x, y, z = zip(*planks)
    left, top, far, near = min(x), max(y), min(z), max(z)
    for a, b in ((left, far), (left, near), (max(x), near),
                 (left, far), (max(x), near), (max(x), far)):
        corners.extend((a, top, b))
    (out / "room.f32").write_bytes(corners.tobytes())


if __name__ == "__main__":
    if sys.argv[-1] == "room":
        export_room()
    else:
        export_geometry()
        bake_room()
