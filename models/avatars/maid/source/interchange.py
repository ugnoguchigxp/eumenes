"""Build an evaluated Web Blender companion without modifying the authored .blend."""
from pathlib import Path
import bpy,sys,os,re,json
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
from pose import set_pose

def apply_face(o):
    # Bake the identical Catmull-Clark operation at each shape. This preserves
    # the connected eyelids, mouth cavity, painted gradients and lash geometry.
    sc=bpy.context.scene;dg=bpy.context.evaluated_depsgraph_get()
    names=[k.name for k in o.data.shape_keys.key_blocks]
    if os.getenv('MORPH_CAGE'):
        o.modifiers.clear()
        return
    set_pose('Basis')
    base=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
    size=3*len(base.vertices)
    assistant=bpy.data.objects.new('Baked face',base)
    sc.collection.objects.link(assistant)
    assistant.shape_key_add(name='Basis',from_mix=False)
    for name in names[1:]:
        set_pose(name)
        e=o.evaluated_get(dg);mesh=e.to_mesh()
        assert 3*len(mesh.vertices)==size
        points=np.empty(size,dtype=np.float32)
        mesh.vertices.foreach_get('co',points)
        e.to_mesh_clear()
        block=assistant.shape_key_add(name=name,from_mix=False)
        block.data.foreach_set('co',points);block.value=0.
    set_pose('Basis')
    o.modifiers.clear()
    o.data=base
    bpy.data.objects.remove(assistant,do_unlink=True)
    o.active_shape_key_index=0
    assert [k.name for k in o.data.shape_keys.key_blocks]==names
    print('Applied',len(names)-1,'morph targets at',len(base.vertices),'vertices',flush=True)
def simple(ma):
    # Linear vertex colours carry the painted structure. A single Principled
    # surface per material keeps the lighting responsive in third-party viewers.
    ma.node_tree.animation_data_clear()
    nt=ma.node_tree;nodes=nt.nodes;nodes.clear()
    shader=nodes.new('ShaderNodeBsdfPrincipled')
    output=nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(shader.outputs[0],output.inputs['Surface'])
    name=ma.name
    lit=name.startswith(('Pearl lights','Eyes • rimlight'))
    dark=name.startswith(('Dress','Velvet','Stockings','Shoes','Lashes','Mouth','Hair • contour','Bow •'))
    glow=1.22 if lit else 0.
    gain=.91 if name.startswith(('Ivory','Apron','Sash','Ecru')) else (1.06 if dark else 1.)
    gain*=float(os.getenv('PBR_TINT','1'))
    spec=.39 if ma.metallic>.18 else (.22 if name.startswith(('Shoes','Buttons')) else .066)
    k=shader.inputs
    k['Base Color'].default_value=(min(gain,1.),)*3+(1.,)
    k['Specular IOR Level'].default_value=spec
    k['Roughness'].default_value=ma.roughness
    k['Metallic'].default_value=ma.metallic
    k['IOR'].default_value=1.5
    if glow:
        k['Emission Strength'].default_value=glow
        k['Emission Color'].default_value=ma.diffuse_color
    ma.use_backface_culling=True
def export():
    sc=bpy.context.scene
    dg=bpy.context.evaluated_depsgraph_get()
    # Discard only the camera ink objects in this temporary export process.
    for o in list(sc.objects):
        if o.get('Purpose','').startswith('Render lines'):bpy.data.objects.remove(o,do_unlink=True)
    group=bpy.data.collections['AI Maid-san']
    body=[o for o in group.all_objects if o.type=='MESH']
    parents=[o for o in group.all_objects if o.type=='EMPTY']
    for o in body+parents:o.hide_set(False)
    bpy.ops.object.select_all(action='DESELECT')
    face=sc.objects['Face']
    apply_face(face)
    bpy.context.view_layer.update()
    for o in body:
        if o==face:continue
        # All principal surface cages are closed. Subdivide the small rounded
        # detail meshes and avoid an unnecessary 4x expansion of the hair.
        if any(m.type!='SUBSURF' for m in o.modifiers) or (o.modifiers and re.search(r'^(Hand •|Nail|Cufflink •|Buckle •|Brooch|Rose star|Pearl|Pin •|Button •|Auricle|Heel •|Shoe • sole|Collar • pointed|Forelock •|Cap • gathered)',o.name)):
            o.data=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
        o.modifiers.clear()
        if not o.data.color_attributes.get('Tint'):raise AssertionError(o.name)
    # Keep a short list of draw calls. Separate the head from the clothing and
    # keep each paint layer intact, including the faceted gemstones.
    buckets={}
    for o in body:
        m=o.data
        if o==face:continue
        col=m.color_attributes['Tint']
        k=(o.parent,tuple(o.data.materials),col.domain,col.data_type)
        buckets.setdefault(k,[]).append(o)
    if not os.getenv('NO_JOIN'):
        for k,items in buckets.items():
            if len(items)<2:continue
            active=items[0]
            with bpy.context.temp_override(active_object=active,object=active,selected_objects=items,selected_editable_objects=items):
                assert bpy.ops.object.join()=={'FINISHED'}
            active.name=k[1][0].name+(' • head' if k[0] and k[0].name.startswith('Head') else ' • dress')
    body=[o for o in group.all_objects if o.type=='MESH']
    used=set()
    for o in body:
        me=o.data;cs=me.color_attributes
        assert cs.get('Tint') is not None,o.name
        if 'Rose' in cs:cs.remove(cs['Rose'])
        cs.active_color_index=cs.render_color_index=cs.find('Tint')
        for ma in me.materials:used.add(ma)
    for ma in used:simple(ma)
    bpy.ops.object.select_all(action='DESELECT')
    for o in body+parents:o.select_set(True)
    bpy.context.view_layer.objects.active=face
    bpy.context.view_layer.update()
    out=Path(os.getenv('GLB_OUT',str(WORK/'mesh.glb'))).resolve()
    opt=dict(filepath=str(out),check_existing=False,export_format='GLB',export_yup=True,export_apply=False,
        export_extras=False,export_materials='EXPORT',use_selection=True,export_normals=True,
        export_texcoords=False,export_colors=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False,
        export_lights=False,export_cameras=False,export_animations=False,export_skins=False,
        export_morph=True,export_morph_normal=os.getenv('MORPH_NORMALS')=='1',export_morph_tangent=False,
        export_hierarchy_full_collections=False,export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,export_use_gltfpack=False)
    props=bpy.ops.export_scene.gltf.get_rna_type().properties
    args={k:v for k,v in opt.items() if k in props}
    assert bpy.ops.export_scene.gltf(**args)=={'FINISHED'}
    print('Saved',out,len(body),'meshes',out.stat().st_size,'bytes',flush=True)
if __name__=='__main__':export()
