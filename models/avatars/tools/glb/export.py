"""Export the opened Blender file to an embedded, uncompressed GLB."""
import sys

import bpy


destination, animation_mode = sys.argv[sys.argv.index("--") + 1 :]
options = dict(
    filepath=destination,
    export_format="GLB",
    export_yup=True,
    export_extras=True,
    export_animations=True,
    export_animation_mode=animation_mode,
    export_skins=True,
    export_morph=True,
    export_morph_normal=True,
    export_image_format="AUTO",
    export_draco_mesh_compression_enable=False,
)
properties = bpy.ops.export_scene.gltf.get_rna_type().properties
for key in ("export_use_gltfpack", "export_meshopt_compression_enable"):
    if key in properties:
        options[key] = False

if bpy.ops.export_scene.gltf(**options) != {"FINISHED"}:
    raise RuntimeError("Blender could not export the GLB")
