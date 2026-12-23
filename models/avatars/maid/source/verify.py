"""File-level assertions run from a new, script-disabled Blender process."""
from pathlib import Path
import bpy,sys,os,json,numpy as np,hashlib,math
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import S,OUT,WORK,ROOT,D0,GROUND,world
from mathutils import Vector
from pose import set_pose

def check():
    sc=bpy.context.scene
    results={}
    face=sc.objects['Face']
    assert not bpy.data.libraries and not bpy.data.armatures and not sc.animation_data
    assert bpy.context.view_layer.objects.active==face and bpy.context.selected_objects==[face]
    assert sc.name=='AI Maid-san' and '00  |  はじめに' in bpy.data.texts
    col=bpy.data.collections['AI Maid-san']
    meshes=[o for o in col.all_objects if o.type=='MESH']
    assert len(col.children)==11 and len(meshes)>600
    assert all(o.parent is not None and o.data.color_attributes.active_color.name=='Tint' and not o.hide_render for o in meshes)
    assert all(not o.hide_get() for o in meshes)
    info=[]
    for child in col.children:
        items=[o for o in child.all_objects if o.type=='MESH']
        info.append(dict(collection=child.name,objects=len(items),vertices=sum(len(o.data.vertices) for o in items)))
    results.update(blender=bpy.app.version_string,meshes=len(meshes),collections=info,
                   vertices=sum(row['vertices'] for row in info),unit=sc.unit_settings.system)
    for layer in ['REF','TRACE','INK']:
        c=next(x for x in sc.collection.children if x.name.startswith(layer))
        if layer=='INK':
            assert not c.hide_render and len(c.objects)==7
            assert all(obj.hide_get() and not obj.hide_render and obj.modifiers[0].type=='NODES' for obj in c.objects)
        else:
            assert c.hide_render and bpy.context.view_layer.layer_collection.children[c.name].hide_viewport
            assert all(o.hide_render for o in c.objects)
    # Guide pixel pitch, orientation and camera axis agree within a few microns.
    camchecks={}
    for tag,axis,normal in [('Front',(1,0,0),(0,-1,0)),('Profile',(0,1,0),(1,0,0)),('Back',(-1,0,0),(0,1,0))]:
        c=sc.objects[tag];empty=sc.objects[tag+' • 原図'];tr=sc.objects['Trace • '+tag]
        assert c.data.type=='ORTHO' and abs(c.data.ortho_scale-1024*S)<1e-6
        assert empty.empty_display_type=='IMAGE' and abs(empty.empty_display_size-1024*S)<1e-6
        assert tuple(empty.data.size)==(512,1024) and len(tr.data.splines)>0
        for obj in [c,empty,tr]:
            m=obj.matrix_world.to_3x3()
            for j,want in enumerate([axis,(0,0,1),normal]):
                assert (m.col[j]-Vector(want)).length<2e-6,(obj.name,m.col[j],want)
            centre=obj.matrix_world.translation-Vector(world((0,D0,512)))
            assert centre.cross(Vector(normal)).length<1e-5
        camchecks[tag]=dict(curves=len(tr.data.splines),pitch_mm=round(c.data.ortho_scale/1024*1000,6))
    results['guides']=camchecks
    results['cameras']=[c.name for c in sc.objects if c.type=='CAMERA']
    assert sc.camera.name=='Front' and sc.render.engine=='CYCLES' and sc.render.film_transparent
    assert sc.render.resolution_y==2*sc.render.resolution_x
    assets={}
    for im in bpy.data.images:
        if im.type=='RENDER_RESULT':continue
        assert im.packed_file is not None and len(im.packed_files)==1
        assert im.packed_files[0].filepath.startswith('//references/') and im.filepath_raw.startswith('//references/')
        filename=Path(im.filepath_raw).name
        data=im.packed_file.data
        assert data==(OUT/'references'/filename).read_bytes()
        assets[filename]=dict(pixels=list(im.size),bytes=len(data),sha256=hashlib.sha256(data).hexdigest())
    assert len(assets)==8
    results['packed']=assets
    keys=face.data.shape_keys.key_blocks
    labels=json.loads((ROOT/'captions.json').read_text())
    assert [key.name for key in keys]==list(labels) and len(keys)==26
    assert face.active_shape_key.name=='Jitome'
    assert all(k.value==0.0 and not k.mute for k in keys[1:])
    v=np.empty(3*len(face.data.vertices),'f');keys[0].data.foreach_get('co',v)
    offsets={};seen=set()
    for key in keys[1:]:
        a=np.empty_like(v);key.data.foreach_get('co',a)
        delta=np.linalg.norm((a-v).reshape(-1,3),axis=1)
        digest=hashlib.sha256(a.tobytes()).digest()
        assert digest not in seen and np.isfinite(a).all() and delta.max()>1.e-4
        seen.add(digest)
        offsets[key.name]=dict(label=labels[key.name],vertices=int((delta>1.e-7).sum()),max_mm=round(1.e3*float(delta.max()),5))
    results['shapes']=offsets
    # The blush driver works with automatic Python execution disabled.
    ma=bpy.data.materials['Porcelain • blush & rose'];nt=ma.node_tree
    dg=bpy.context.evaluated_depsgraph_get()
    def flush():
        block=ma.evaluated_get(dg).node_tree
        return next(n for n in block.nodes if n.label.startswith('Blush •')).inputs[0].default_value
    values={}
    for k,expect in [('Shy',1.),('Angry',.27),('Pout',.32),('Happy',.14),('Basis',0.)]:
        set_pose(k)
        val=flush()
        assert abs(val-expect)<1.e-5,(k,val)
        values[k]=round(val,4)
    results['blush']=values
    # Both outsoles and both heels touch Z=0. No mesh is mirrored by a negative scale.
    ground={};ceiling=0
    for obj in meshes:
        assert obj.matrix_world.to_3x3().determinant()>0
        evaluated=obj.evaluated_get(dg)
        z=[(evaluated.matrix_world@Vector(pt)).z for pt in evaluated.bound_box]
        assert min(z)>-.00002,(obj.name,min(z))
        if max(z)>1.618 or min(z)<.001:
            ev=evaluated.to_mesh()
            a=np.empty(3*len(ev.vertices),'f');ev.vertices.foreach_get('co',a)
            m=np.asarray(evaluated.matrix_world)
            z=a.reshape(-1,3)@m[2,:3]+m[2,3]
            evaluated.to_mesh_clear()
        ceiling=max(ceiling,float(max(z)))
        if obj.name.startswith(('Shoe • sole','Heel • lift')):
            ground[obj.name]=round(float(min(z))*1000.,6)
            assert abs(min(z))<.00002
    assert len(ground)==4 and 1.618<ceiling<1.623
    results['heightMm']=round(1000.*ceiling,3)
    results['contactMm']=ground
    results['fileBytes']=Path(bpy.data.filepath).stat().st_size
    results['sha256']=hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()
    (WORK/'blend.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
    print('VERIFIED',len(meshes),'meshes',results['vertices'],'vertices',len(assets),'packed images',len(offsets),'morphs',results['heightMm'],'mm')
if __name__=='__main__':check()
