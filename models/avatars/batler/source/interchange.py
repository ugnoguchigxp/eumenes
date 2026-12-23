"""Blender CLI — prepare an in-memory PBR copy for a portable GLB.
The original file and its Cycles nodes are never resaved.
"""
from pathlib import Path
import os,sys,bpy,numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
def export():
    sc=bpy.context.scene
    group=bpy.data.collections['batler']
    main=group.all_objects
    for ob in sc.objects:ob.select_set(False)
    # Preserve physical colours of the wool, skin, irises and silver streaks
    # through the same per-vertex attribute on each mesh.
    objects=[o for o in main if o.type=='MESH']
    used=set()
    for ob in objects:
        assert 'Tint' in ob.data.color_attributes,ob.name
        ob.select_set(True)
        for ma in ob.data.materials:used.add(ma)
    ctrl=bpy.data.objects['batler']
    ctrl.select_set(True)
    bpy.context.view_layer.objects.active=ctrl
    for ma in used:
        nodes=ma.node_tree.nodes
        bs=nodes.get('Principled BSDF')
        raw=bs.inputs['Specular IOR Level'].default_value
        glow=bs.inputs['Emission Strength'].default_value
        for n in list(nodes):
            if n!=bs and n.type!='OUTPUT_MATERIAL':nodes.remove(n)
        bs.inputs['Base Color'].default_value=(1.,1.,1.,1.)
        for key,val in [('Metallic',ma.metallic),('Roughness',ma.roughness),
                        ('Specular IOR Level',min(.5,raw)),('Subsurface Weight',0),
                        ('Sheen Weight',0.),('Anisotropic',0.),('Coat Weight',0.),
                        ('IOR',1.5),('Emission Strength',glow)]:
            if key in bs.inputs:bs.inputs[key].default_value=val
        if not glow:bs.inputs['Emission Color'].default_value=(0,0,0,1)
        ma.use_backface_culling=True
    bpy.context.view_layer.update()
    dst=Path(os.getenv('GLB_OUT',str(WORK/'batler-raw.glb'))).resolve()
    opts=dict(filepath=str(dst),check_existing=False,export_format='GLB',
            export_yup=True,export_apply=True,export_extras=False,
            export_materials='EXPORT',use_selection=True,export_normals=True,
            export_texcoords=False,export_colors=True,export_vertex_color='ACTIVE',
            export_all_vertex_colors=False,export_lights=False,export_cameras=False,
            export_animations=False,export_skins=False,export_morph=False,
            export_hierarchy_full_collections=False,export_draco_mesh_compression_enable=False,
            export_meshopt_compression_enable=False,export_use_gltfpack=False)
    props=bpy.ops.export_scene.gltf.get_rna_type().properties
    assert bpy.ops.export_scene.gltf(**{k:v for k,v in opts.items() if k in props})=={'FINISHED'}
    print('Saved',dst,len(objects),'meshes',dst.stat().st_size,'bytes',flush=True)
if __name__=='__main__':export()
