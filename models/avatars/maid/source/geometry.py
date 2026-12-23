"""Fingerprint the editable surface data of the character, excluding annotations."""
import bpy,numpy as np
import hashlib,os,sys,json
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import WORK
def digest(obj):
    h=hashlib.sha256()
    def push(tag,values):
        h.update((tag+'\0').encode('utf8'))
        h.update(np.ascontiguousarray(values).tobytes())
    def array(rows,key,n,typecode='<f4'):
        x=np.empty(len(rows)*n,typecode)
        rows.foreach_get(key,x)
        push(key,x)
    me=obj.data
    push(obj.parent.name,np.array(obj.matrix_world,dtype='<f4'))
    array(me.vertices,'co',3)
    array(me.edges,'vertices',2,'<i4')
    array(me.loops,'vertex_index',1,'<i4')
    array(me.polygons,'loop_start',1,'<i4')
    array(me.polygons,'material_index',1,'<i4')
    for mat in me.materials:
        push(mat.name,np.array(mat.diffuse_color,dtype='<f4'))
    for attr in me.color_attributes:
        h.update(attr.name.encode('utf8'))
        array(attr.data,'color',4)
    if me.shape_keys:
        for key in me.shape_keys.key_blocks:
            h.update(key.name.encode('utf8'))
            array(key.data,'co',3)
    if use_surface:return h.hexdigest()
    for mod in obj.modifiers:
        h.update(mod.type.encode('utf8'))
        if mod.type=='SUBSURF':push(mod.name,np.array([mod.levels,mod.render_levels],dtype='<i4'))
    return h.hexdigest()
bpy.context.view_layer.update()
use_surface=os.environ.get('SURFACE')=='1'
dg=bpy.context.evaluated_depsgraph_get()
def evaluated_digest(o):
    obj=o.evaluated_get(dg)
    return digest(obj)
if use_surface:
    parts=[o for o in bpy.data.collections['AI Maid-san'].all_objects if o.type=='MESH']
    for o in parts:
        for mod in o.modifiers:
            if mod.type=='SUBSURF':mod.levels=mod.render_levels
    bpy.context.view_layer.update()
items={o.name:(evaluated_digest(o) if use_surface else digest(o)) for o in bpy.data.collections['AI Maid-san'].all_objects if o.type=='MESH'}
payload=json.dumps(items,ensure_ascii=False,sort_keys=True,indent=2)+'\n'
print(len(items),'meshes',hashlib.sha256(payload.encode('utf8')).hexdigest(),flush=True)
(WORK/('surface.json' if use_surface else 'geometry.json')).write_text(payload)
