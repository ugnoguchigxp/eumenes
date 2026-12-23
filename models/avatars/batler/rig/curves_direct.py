"""Export the authored linear NLA keyframes as TRS and weights in glTF coordinates."""
from pathlib import Path
import sys,json,struct
import numpy as np
import bpy
from mathutils import Quaternion,Vector,Matrix

snapshot=Path(sys.argv[-1])
rig=bpy.data.objects['batler Rig']
scene=bpy.context.scene
arms={
 b.name:(b.parent.matrix_local.inverted()@b.matrix_local if b.parent else b.matrix_local.copy())
 for b in rig.data.bones
}
facial={o.name:o.data.shape_keys for o in scene.objects if o.type=='MESH' and o.data.shape_keys}
def map_transform(m):
 t,r,s=m.decompose()
 return (t.x,t.z,-t.y),(r.x,r.z,-r.y,r.w)
def find_curves(track):
 strip=track.strips[0]
 return {(k.data_path,k.array_index):k for k in strip.action.layers[0].strips[0].channelbag(strip.action_slot).fcurves}

def sample_bones(clip,times):
 tn=rig.animation_data.nla_tracks[clip]
 f=find_curves(tn)
 n=len(times)
 result={}
 for p in rig.pose.bones:
  path=p.path_from_id()
  values=[]
  for prop,arr in (('location',(0,0,0)),('rotation_quaternion',(1,0,0,0))):
   v=np.tile(arr,(n,1)).astype('f')
   for i,d in enumerate(arr):
    c=f.get((path+'.'+prop,i))
    if c is not None:
     v[:,i]=[c.evaluate(float(t)) for t in times]
   values.append(v)
  trans,rot=[np.zeros((n,d),dtype='f') for d in (3,4)]
  for i,(off,ori) in enumerate(zip(*values)):
   transform=Quaternion(ori).normalized().to_matrix().to_4x4()
   transform.translation=Vector(off)
   trans[i],rot[i]=map_transform(arms[p.name]@transform)
   if i and np.dot(rot[i-1],rot[i])<0:rot[i]*=-1
  result[p.name]=(trans,rot)
 return result

clips={}
for track in rig.animation_data.nla_tracks:
 clip=track.name
 strip=track.strips[0]
 a=int(strip.frame_start);b=int(strip.frame_end)
 frames=np.arange(1,b-a+2)
 n=len(frames)
 matrices=sample_bones(clip,frames)
 morph={}
 for id,ks in facial.items():
  f=find_curves(ks.animation_data.nla_tracks[clip])
  weights={}
  for k in list(ks.key_blocks)[1:]:
   c=f.get((k.path_from_id('value'),0))
   weights[k.name]=[float(np.clip(c.evaluate(float(x)),k.slider_min,k.slider_max)) if c else 0. for x in frames]
  morph[id]=weights
 # Compare precomputed matrix values against the actual NLA dependency graph.
 for i in [0,n//2,n-1]:
  scene.frame_set(a+int(i))
  for p in rig.pose.bones:
   native=p.parent.matrix.inverted()@p.matrix if p.parent else p.matrix
   t,r=map_transform(native)
   expect_tr,expect_ro=matrices[p.name]
   assert np.max(np.abs(expect_tr[i]-t)) < 4.e-5,(clip,i,p.name,'translation',expect_tr[i],t)
   assert abs(np.dot(expect_ro[i],r)) > .99998,(clip,i,p.name,'rotation',expect_ro[i],r)
  for key,keys in facial.items():
   for target,values in morph[key].items():
    assert abs(keys.key_blocks[target].value-values[i])<.002,(key,clip,i,target)
 clips[clip]=dict(samples=n,bones={key:[u.tolist(),v.tolist()] for key,(u,v) in matrices.items()},face=morph)
 print(clip,n,flush=True)
bind={key:map_transform(matrix) for key,matrix in arms.items()}
snapshot.write_text(json.dumps(dict(bind=bind,clips=clips),separators=(',',':')))
