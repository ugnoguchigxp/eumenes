"""Export animated batler using Blender's glTF exporter."""
import bpy,sys,os
from pathlib import Path
scene=bpy.context.scene
group=bpy.data.collections['batler']
mode=os.getenv('BATLER_EXPORT','full')
rig=bpy.data.objects['batler Rig']
proxy=mode=='curves'
target=Path(sys.argv[sys.argv.index('--')+1]).resolve()
if proxy:
    # The GLB exporter samples dependency graph once per frame per clip. Replace
    # the animated facial surfaces with tiny placeholders with the same NLA.
    for obj in list(group.all_objects):
        if obj.type!='MESH': continue
        keys=obj.data.shape_keys
        if keys is None:
            bpy.data.objects.remove(obj,do_unlink=True)
            continue
        mesh=bpy.data.meshes.new(obj.name+' • export proxy')
        mesh.from_pydata([(0,0,0),(.01,0,0),(0,0,.01)],[],[(0,1,2)])
        for mat in obj.data.materials:mesh.materials.append(mat)
        mesh.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        obj.data=mesh
        for index,key in enumerate(keys.key_blocks):
            dst=obj.shape_key_add(name=key.name,from_mix=False)
            dst.slider_min=key.slider_min
            dst.slider_max=key.slider_max
            if index: dst.data[1].co.y=index*.0001
        ad=mesh.shape_keys.animation_data_create()
        for source_track in keys.animation_data.nla_tracks:
            track=ad.nla_tracks.new()
            track.name=source_track.name
            old=source_track.strips[0]
            strip=track.strips.new(old.name,round(old.frame_start),old.action)
            strip.action_slot=old.action_slot
            strip.extrapolation='NOTHING'
        if obj.name.startswith('01  Head •'):
            mod=obj.modifiers.new('Export skin','ARMATURE')
            mod.object=rig
            obj.parent=rig.parent
            obj.parent_type='OBJECT'
            vg=obj.vertex_groups.new(name='Head_JNT')
            vg.add([0,1,2],1,'REPLACE')
else:
    if mode=='skin':
        for obj in group.all_objects:
            if obj.type=='MESH' and obj.data.shape_keys:
                obj.data.shape_keys.animation_data_clear()
                for key in obj.data.shape_keys.key_blocks:key.value=0
        rig.animation_data_clear()
        rig.data.pose_position='REST'
scene.frame_set(1)
for ob in scene.objects: ob.select_set(False)
used=set()
for ob in group.all_objects:
    if ob.type not in {'EMPTY','MESH','ARMATURE'}:continue
    ob.select_set(True)
    if ob.type=='MESH':
        used.update(ob.data.materials)
        assert ob.data.color_attributes.get('Tint')
for mat in used:
    bs=mat.node_tree.nodes.get('Principled BSDF')
    glow=bs.inputs['Emission Strength'].default_value
    specular=bs.inputs['Specular IOR Level'].default_value
    for n in list(mat.node_tree.nodes):
        if n!=bs and n.type!='OUTPUT_MATERIAL':
            mat.node_tree.nodes.remove(n)
    bs.inputs['Base Color'].default_value=(1,1,1,1)
    for key,v in [('Metallic',mat.metallic),('Roughness',mat.roughness),('Specular IOR Level',min(.38,specular)),
                  ('Subsurface Weight',0),('Sheen Weight',0),('Anisotropic',0),('Coat Weight',0),('IOR',1.5)]:
        bs.inputs[key].default_value=v
    if not glow:bs.inputs['Emission Color'].default_value=(0,0,0,1)
    if 'Skin •' in mat.name or 'Dermis' in mat.name:
        bs.inputs['Roughness'].default_value=.66
        bs.inputs['Specular IOR Level'].default_value=.27
        bs.inputs['Emission Color'].default_value=(.44,.225,.145,1)
        bs.inputs['Emission Strength'].default_value=.045
    if any(tag in mat.name for tag in ('Combed locks','Strand','Silvery','Hair','Silver')):
        bs.inputs['Roughness'].default_value=max(.48,mat.roughness)
        bs.inputs['Specular IOR Level'].default_value=min(.18,specular)
    if 'Sclera' in mat.name:
        bs.inputs['Roughness'].default_value=.51
        bs.inputs['Base Color'].default_value=(.89,.86,.84,1.)
    if 'Slate iris' in mat.name:
        bs.inputs['Roughness'].default_value=.38
    mat.use_backface_culling=True
props=bpy.ops.export_scene.gltf.get_rna_type().properties
opts=dict(filepath=str(target),check_existing=False,export_format='GLB',use_selection=True,
    export_yup=True,export_extras=False,export_materials='EXPORT',export_texcoords=False,
    export_normals=True,export_tangents=False,export_colors=True,export_vertex_color='ACTIVE',
    export_all_vertex_colors=False,export_cameras=False,export_lights=False,export_apply=False,
    export_animations=mode!='skin',export_animation_mode='NLA_TRACKS',export_force_sampling=True,
    export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
    export_optimize_animation_keep_anim_object=False,export_anim_slide_to_zero=True,export_frame_range=False,
    export_anim_scene_split_object=False,export_skins=True,export_all_influences=False,export_morph=True,
    export_morph_normal=True,export_morph_tangent=False,export_morph_animation=True,
    export_image_format='NONE',export_draco_mesh_compression_enable=False,
    export_meshopt_compression_enable=False,export_use_gltfpack=False)
assert bpy.ops.export_scene.gltf(**{k:v for k,v in opts.items() if k in props})=={'FINISHED'}
