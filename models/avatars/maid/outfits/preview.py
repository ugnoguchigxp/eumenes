"""Blender: look at a cut set of clothes on her head and hands.
blender --background W/knit.blend --python preview.py -- OUT.png SHOTS [HEAD.glb]   SHOTS: front,left,back,..."""
import math
import sys

import bpy
from mathutils import Vector

out, shots, *head = sys.argv[sys.argv.index("--") + 1:]
if head:
    bpy.ops.import_scene.gltf(filepath=head[0])
sc = bpy.context.scene
for o in sc.objects:
    if o.type == "ARMATURE":
        o.data.pose_position = "REST"
    if o.name.startswith("Icosphere"):
        o.hide_render = True
    if o.type == "MESH":
        c = o.data.color_attributes
        if len(c):
            c.active_color_index = c.render_color_index = max(0, c.find("Tint"))
sc.render.engine = "BLENDER_WORKBENCH"
sh = sc.display.shading
sh.light, sh.color_type = "STUDIO", "VERTEX"
sh.show_cavity, sh.cavity_type = True, "SCREEN"
sh.show_specular_highlight = False
sc.view_settings.view_transform = "Standard"
sc.view_settings.exposure = 0.75
sc.world = bpy.data.worlds.new("w")
sc.world.color = (1, 1, 1)
sh.background_type = "WORLD"
sc.render.image_settings.file_format = "PNG"
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = "ORTHO"
# turn, tilt, look-at (x, y, z), width of view, pixels
views = {
    "front": (0, 0, (0, 0, .81), 1.72, (640, 1000)), "left": (90, 0, (0, 0, .81), 1.72, (640, 1000)),
    "back": (180, 0, (0, 0, .81), 1.72, (640, 1000)), "quarter": (35, 8, (0, 0, .81), 1.72, (640, 1000)),
    "top": (0, 0, (0, 0, 1.18), .62, (900, 900)), "topleft": (55, 5, (0, 0, 1.18), .62, (900, 900)),
    "topback": (180, 0, (0, 0, 1.18), .62, (900, 900)), "waist": (15, 0, (.03, 0, .85), .5, (900, 900)),
    "skirt": (0, 0, (0, 0, .72), .62, (900, 900)), "neck": (20, 5, (0, 0, 1.28), .36, (900, 900)),
    "arm": (25, 0, (.2, 0, 1.0), .5, (900, 900)), "feet": (38, 12, (0, 0, .14), .42, (900, 900)),
    "feetleft": (90, 0, (0, 0, .12), .36, (900, 900)), "feetfront": (0, 0, (0, 0, .13), .36, (900, 900)),
    "under": (0, -35, (0, 0, .5), .7, (900, 900)),
}
import os
import tempfile
import numpy as np
files = []
for k in shots.split(","):
    a, tilt, at, scale, res = views[k]
    a, tilt = math.radians(a), math.radians(tilt)
    d = Vector((math.sin(a) * math.cos(tilt), -math.cos(a) * math.cos(tilt), math.sin(tilt)))
    cam.location = Vector(at) + d * 5
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = scale
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = os.path.join(tempfile.gettempdir(), f"outfit-{os.getpid()}-{k}.png")
    bpy.ops.render.render(write_still=True)
    files.append(sc.render.filepath)
pics = []
for f in files:
    im = bpy.data.images.load(f)
    w, h = im.size
    px = np.empty(w * h * 4, "f")
    im.pixels.foreach_get(px)
    pics.append(px.reshape(h, w, 4))
    os.unlink(f)
top = max(p.shape[0] for p in pics)
pics = [np.pad(p, ((0, top - p.shape[0]), (0, 0), (0, 0)), constant_values=1) for p in pics]
sheet = np.concatenate(pics, 1)
im = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0])
im.pixels.foreach_set(sheet.ravel())
im.filepath_raw = out
im.file_format = "PNG"
im.save()
