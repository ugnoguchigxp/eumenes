"""See bake-ai-lab.ts for the two export commands.

Fixed seat. Bake the interior twice with transparent glazing. Keep reflections from
the city and the hologram, whose geometry will be drawn separately in the browser.
"""
import json
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(exist_ok=True)
scene = bpy.context.scene
camera = scene.camera


def part(obj):
    return obj.get("id") or (obj.parent and obj.parent.get("id")) or ""


def projection(obj):
    key = part(obj)
    return key.startswith("sat") or key in ("network", "orbit")


def bake_room():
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
    bpy.ops.mesh.primitive_plane_add(size=10, location=(5, 5, -0.005))
    backing = bpy.data.materials.new("Floor backing")
    backing.diffuse_color = (0.026, 0.011, 0.008, 1)
    bpy.context.object.data.materials.append(backing)
    render = scene.render
    render.resolution_x, render.resolution_y = 1920, 1080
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

    result = {"centre": centre, "base": base, "pitch": -camera.matrix_world.col[2].z,
              "tanHalfWidth": camera.data.sensor_width / (2 * camera.data.lens),
              "layers": layers}
    (out / "model.json").write_text(json.dumps(result))


if __name__ == "__main__":
    export_geometry()
    bake_room()
