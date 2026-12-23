"""Blender: cut one set of clothes, keep it as a .blend and write its parts for rig.py.
W=work folder  OUTFIT=knit|duffle  blender --background --factory-startup --python tailor.py"""
import importlib
import json
import os
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
import cloth
import core
import bpy

name = os.environ["OUTFIT"]
work = Path(os.environ["W"]).resolve()
work.mkdir(parents=True, exist_ok=True)
began = time.time()
core.start()
import materials
materials.create()
outfit = importlib.import_module(name)
outfit.materials()
outfit.build()
materials.ensure_tints()
made = time.time()
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
arrays, info = {}, []
for i, o in enumerate(core.parts):
    e = o.evaluated_get(dg)
    m = e.to_mesh()
    m.calc_loop_triangles()
    n = len(m.vertices)
    co, no, col = np.empty(n * 3, "f"), np.empty(n * 3, "f"), np.empty(n * 4, "f")
    m.vertices.foreach_get("co", co)
    m.vertex_normals.foreach_get("vector", no)
    m.color_attributes["Tint"].data.foreach_get("color", col)
    tri = np.empty(len(m.loop_triangles) * 3, "i")
    m.loop_triangles.foreach_get("vertices", tri)
    co = co.reshape(-1, 3) + np.array(o.location, "f")
    no = no.reshape(-1, 3)
    # Metres, y up, z forward.
    arrays[f"{i}p"] = np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1)
    arrays[f"{i}n"] = np.stack([no[:, 0], no[:, 2], -no[:, 1]], -1)
    arrays[f"{i}c"] = np.clip(col.reshape(-1, 4)[:, :3], 0, 1)
    arrays[f"{i}t"] = tri.reshape(-1, 3)
    mat = o.data.materials[0]
    info.append(dict(name=o.name, rig=o["rig"], material=mat.name, roughness=mat.roughness, metallic=mat.metallic))
    e.to_mesh_clear()
# The free part of the cloth as an even grid: from the hips to the hem, once round.
a = np.linspace(0, 2 * np.pi, 288, endpoint=False)
hem = outfit.hem(a)
A, K = np.meshgrid(a, np.linspace(0, 1, 57))
grid = outfit.fall(A, cloth.HIPS + (hem - cloth.HIPS) * K)
arrays["cloth"] = np.stack([grid[..., 0], 1016 - grid[..., 2], 768 - grid[..., 1]], -1) * 1.6
arrays["hem"] = (1016 - hem) * 1.6
np.savez(work / f"{name}.npz", info=json.dumps(info), **arrays)
read = time.time()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(work / f"{name}.blend"), compress=True)
print("CUT", name, len(info), "parts", sum(len(arrays[f"{i}p"]) for i in range(len(info))), "points", f"made {made - began:.0f} s, read {read - made:.0f} s, saved {time.time() - read:.0f} s")
