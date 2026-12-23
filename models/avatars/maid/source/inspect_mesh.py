"""Check the evaluated surfaces in native Blender; units in mm where specified."""
from pathlib import Path
import os,sys,json,bpy,bmesh
import mathutils
from mathutils.bvhtree import BVHTree
import numpy as np
from collections import Counter
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import px,WORK
def inspect(sc,regex='',collisions=False,detail=False):
    import re
    dg=bpy.context.evaluated_depsgraph_get()
    result=[]; allpts=[]
    keys=Counter()
    for ob in sc.objects:
        if ob.type!='MESH' or ob.get('Purpose','').startswith('Render lines') or ob.hide_render or not re.search(regex,ob.name):continue
        o=ob.evaluated_get(dg)
        m=o.to_mesh()
        bm=bmesh.new()
        bm.from_mesh(m);bm.transform(o.matrix_world);bm.normal_update()
        bm.faces.ensure_lookup_table();bm.verts.ensure_lookup_table()
        counts=dict(name=ob.name,verts=len(bm.verts),tris=sum(len(f.verts)-2 for f in bm.faces),boundary=sum(1 for e in bm.edges if e.is_boundary),bad_edges=sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary),loose=sum(1 for v in bm.verts if not v.link_faces),zero_area=sum(1 for f in bm.faces if f.calc_area()<1e-16),bad_normals=sum(1 for e in bm.edges if e.is_manifold and not e.is_contiguous),inverted=int(bm.calc_volume(signed=True)<0.))
        coords=np.array([v.co for v in bm.verts])
        if not np.isfinite(coords).all():raise ValueError('invalid points')
        low,high=coords.min(0),coords.max(0)
        allpts.extend([low,high])
        counts['min']=low.tolist();counts['max']=high.tolist()
        if collisions:
            tree=BVHTree.FromBMesh(bm)
            pairs=[]
            for a,b in tree.overlap(tree):
                if a>=b:continue
                if not set(bm.faces[a].verts).intersection(bm.faces[b].verts):
                    pairs.append((a,b))
            # Separate fibers grouped by colour may naturally cross. A fold
            # within a *connected surface* is checked independently of them.
            separate=0
            if pairs:
                components={}
                def island(vert):
                    if vert.index not in components:
                        k=vert.index
                        stk=[vert]
                        components[k]=k
                        while stk:
                            u=stk.pop()
                            for e in u.link_edges:
                                v=e.other_vert(u)
                                if v.index not in components:
                                    components[v.index]=k
                                    stk.append(v)
                    return components[vert.index]
                self_pairs=[(a,b) for a,b in pairs if island(bm.faces[a].verts[0])==island(bm.faces[b].verts[0])]
                separate=len(pairs)-len(self_pairs)
                pairs=self_pairs
            counts['crossings_between_components']=separate
            counts['self_intersections']=len(pairs)
            if detail and pairs:
                v=np.array([px(bm.faces[a].calc_center_median()) for a,b in pairs])
                print(' Intersections',ob.name,len(pairs),'bounds',np.round(v.min(0),2),np.round(v.max(0),2),'samples',np.round(v[::max(1,len(v)//4)],2))
        if any(counts[k] for k in ['boundary','bad_edges','loose','zero_area','bad_normals','inverted']):print(' !',ob.name,{k:v for k,v in counts.items() if k not in ['name','min','max'] and v!=0})
        result.append(counts)
        for k,v in counts.items():
            if isinstance(v,int):keys[k]+=v
        bm.free();o.to_mesh_clear()
    print(len(result),'meshes',dict(keys),flush=True)
    if allpts:
        size=np.ptp(allpts,axis=0)*1000
        print('dimensions mm',size, 'bounds', np.min(allpts,0),np.max(allpts,0))
    (WORK/(os.getenv('QA','mesh-check')+'.json')).write_text(json.dumps({'tally':dict(keys),'items':result},indent=2))
    return result
if __name__=='__main__':
    # Apply the requested Catmull-Clark detail only in this inspection process.
    mode=os.environ.get('SUBDIVISION','viewport')
    assert mode in ('cage','viewport','render')
    if mode!='viewport':
        for o in bpy.data.collections['AI Maid-san'].all_objects:
            for mod in o.modifiers:
                if mod.type=='SUBSURF':
                    if mode=='cage':mod.show_viewport=False
                    else:mod.levels=mod.render_levels
        bpy.context.view_layer.update()
    inspect(bpy.context.scene,os.environ.get('MATCH',''),os.environ.get('OVERLAP')=='1',True)
