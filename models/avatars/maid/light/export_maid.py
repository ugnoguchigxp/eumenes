"""Export a web copy using the original Face topology sampled on its smooth surface.
Set S to the original source directory, and GLB_OUT to a fresh temporary .glb.
"""
from pathlib import Path
import os,sys,bpy,numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,os.environ['S'])
import interchange
from pose import set_pose
def sampled_face(o):
    # Catmull-Clark preserves the source points at the beginning of the
    # evaluated array. Verify that each cage edge corresponds to a two-edge path.
    set_pose('Basis')
    dg=bpy.context.evaluated_depsgraph_get()
    base=o.data
    n=len(base.vertices)
    keys=base.shape_keys.key_blocks
    coords={}
    for k in keys:
        set_pose(k.name)
        m=o.evaluated_get(dg).data
        if not coords:
            edge_paths={}
            for e in m.edges:
                a,b=sorted(e.vertices)
                if a<n:edge_paths.setdefault(b,[]).append(a)
            paths={tuple(sorted(v)) for v in edge_paths.values() if len(v)==2}
            assert all(tuple(sorted(e.vertices)) in paths for e in base.edges)
            for col in base.color_attributes:
                arr=np.empty((len(m.vertices),4),'f')
                m.color_attributes[col.name].data.foreach_get('color',arr.ravel())
                col.data.foreach_set('color',arr[:n].ravel())
        arr=np.empty((len(m.vertices),3),'f')
        m.vertices.foreach_get('co',arr.ravel())
        coords[k.name]=arr[:n].copy()
    set_pose('Basis')
    o.modifiers.clear()
    base.vertices.foreach_set('co',coords['Basis'].ravel())
    for key in keys:key.data.foreach_set('co',coords[key.name].ravel())
    base.update()
    bpy.context.view_layer.update()
    print('Sampled',n,'vertices per pose for',len(keys),'poses',flush=True)
assert not Path(os.environ['GLB_OUT']).exists()
interchange.apply_face=sampled_face
interchange.export()
