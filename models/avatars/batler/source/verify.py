"""Check the saved batler scene, guide registration and model surfaces."""
import bpy,mathutils,sys,os,json
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import WORK,ROOT,S,world,px
from inspect_mesh import inspect
from mathutils import Vector

def check(sc):
    group=bpy.data.collections['batler']
    control=bpy.data.objects['batler']
    assert control.type=='EMPTY' and sc.name=='batler'
    meshes=[o for o in sc.objects if o.type=='MESH']
    assert all(o.parent==control and o.visible_get() and not o.hide_render for o in meshes)
    assert {o.name for o in meshes}=={o.name for o in group.all_objects if o.type=='MESH'}
    layers={c.name:sum(o.type=='MESH' for o in c.all_objects) for c in group.children}
    assert len(layers)==8 and sum(layers.values())==len(meshes) and min(layers.values())>0
    assert all(m.data.materials and m.data.color_attributes.get('Tint') for m in meshes)
    assert len([x for x in bpy.data.images if x.source=='FILE'])==3
    assert sc.camera.name=='Front' and sc.render.film_transparent
    assert sc.render.resolution_y*416==sc.render.resolution_x*1024
    hidden=[o.name for o in sc.objects if o.type=='CURVE' or o.type=='EMPTY' and o.data]
    assert len(hidden)==6
    assert all(o.hide_render and not o.visible_get() for o in (sc.objects[n] for n in hidden))
    paths=json.loads((ROOT/'tracings.json').read_text())
    assert len(paths)==3
    counts={}
    for label,trace in zip(('Front','Profile','Back'),paths):
        ref=sc.objects[label+' • 原図'];c=sc.objects[label];outline=sc.objects['Trace • '+label]
        assert ref.data.packed_file and tuple(ref.data.size)==(416,1024)
        assert abs(ref.empty_display_size-1024*S)<1e-6
        assert ref.show_empty_image_only_axis_aligned and ref.show_empty_image_orthographic
        assert c.data.type=='ORTHO' and abs(c.data.ortho_scale-1024*S)<1e-6
        assert bytes(ref.data.packed_file.data)==(ROOT/(trace['name']+'.png')).read_bytes()
        assert ref['Source origin X [px]']==trace['center']
        assert ref.empty_image_side=='FRONT' and not ref.show_empty_image_perspective
        assert len(outline.data.splines)==len(trace['paths'])>0
        counts[label]=0
        for path,pts in zip(outline.data.splines,trace['paths']):
            assert path.use_cyclic_u and len(path.points)==len(pts)
            for point,(x,y) in zip(path.points,pts):
                assert abs(point.co.x/S-x)<.0001 and abs(point.co.y/S-(512-y))<.0001
            counts[label]+=len(pts)
        cam=c.matrix_world.inverted()
        # Check origin, right and up of image and curve in local camera space.
        for ob in (ref,outline):
            for x,z in [(0.,0.),(-153.,476.),(204.,-485.)]:
                v=(cam@ob.matrix_world)@Vector((x*S,z*S,0))
                assert max(abs(v.x-x*S),abs(v.y-z*S))<1.e-5
            assert (cam@ob.matrix_world).to_3x3().col[2].z>.999
    assert not any(o.type=='MESH' and any(n.type=='TEX_IMAGE' for m in o.data.materials if m.node_tree for n in m.node_tree.nodes) for o in meshes)
    print('Verified reference registration, packed images, ortho cameras, hierarchy and visibility.',flush=True)
    print('Mesh objects by collection',layers,flush=True)
    # Match the final render subdivision in memory only.
    for ob in meshes:
        for modifier in ob.modifiers:
            if modifier.type=='SUBSURF':modifier.levels=modifier.render_levels
    bpy.context.view_layer.update()
    result=inspect(sc,'',True,True)
    size=[max(r['max'][i] for r in result)-min(r['min'][i] for r in result) for i in range(3)]
    floor=min(r['min'][2] for r in result)
    print('Measured size',size,'lowest point',floor,flush=True)
    contacts={}
    for side in ('.L','.R'):
        foot=[r for r in result if r['name'].endswith(side) and any(tag in r['name'] for tag in ('Sole • walking face','Heel • top piece'))]
        assert len(foot)==2
        for patch in foot:
            contacts[patch['name']]=round(1000*patch['min'][2],4)
            assert abs(patch['min'][2])<.00012,patch['name']
    assert abs(floor)<.00004 and abs(size[2]-1.80)<.005
    keys=['boundary','bad_edges','loose','zero_area','bad_normals','inverted','self_intersections']
    errs=[(r['name'],k,r[k]) for k in keys for r in result if r[k]]
    report=dict(scene=sc.name,version=bpy.app.version_string,meshes=len(meshes),groups=layers,
        dimensions_mm=[round(a*1e3,3) for a in size],min_z_mm=round(floor*1e3,4),
        guides=3,guide_points=counts,foot_clearance_mm=contacts,render_subdivision=True,triangles=sum(r['tris'] for r in result),
        vertices=sum(r['verts'] for r in result),checks={k:sum(r[k] for r in result) for k in keys},
        errors=errs)
    (WORK/(os.getenv('QA','mesh-check')+'-summary.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2))
    if errs:raise ValueError(errs)
    print('Passed. Separate touching items are allowed, e.g. hair fibers, garment layers and seams.',flush=True)
if __name__=='__main__':check(bpy.context.scene)
