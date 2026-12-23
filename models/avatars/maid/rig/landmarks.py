import bpy,numpy as np,os,json
from pathlib import Path
dst=Path(os.environ['J'])
parts={};co=[];ids=[]
for group in bpy.data.collections['AI Maid-san'].children:
 for o in group.all_objects:
  if o.type!='MESH':continue
  i=len(parts)
  data=np.empty((len(o.data.vertices),3),'f')
  o.data.vertices.foreach_get('co',data.ravel())
  m=np.array(o.matrix_world)
  arr=(data@m[:3,:3].T+m[:3,3])[:,[0,2,1]]*[1000,1000,-1000]
  parts[i]=[group.name[:2],o.name,len(arr),arr.min(0).round(1).tolist(),arr.max(0).round(1).tolist()]
  ids.append(np.full(len(data),i,dtype=int));co.append(arr)
np.savez(dst/'parts.npz',xyz=np.vstack(co),ids=np.concatenate(ids))
(dst/'parts.json').write_text(json.dumps(parts,ensure_ascii=False))
