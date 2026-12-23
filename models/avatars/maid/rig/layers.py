"""Ensure a one-to-one mapping between GLB facial node names and Three.js tracks."""
from io3d import *
def split_face(g):
 profile=g['extras']['formaControls'];node=profile['expressionNodes'][0];head=g['nodes'][node];m=g['meshes'][head['mesh']]
 parts=m['primitives'];assert len(parts)==15
 mesh_names=['Face','InnerCorner','Lashes','LowerLash','Crease','Brows','RimLight','Sclera','Iris','Catchlights','Mouth','LipEdge','Lip','Teeth','Tongue']
 m['primitives']=parts[:1];faces=[node]
 for name,pr in zip(mesh_names[1:],parts[1:]):
  ob=dict(name='Face_'+name,mesh=len(g['meshes']),skin=0)
  g['meshes'].append(dict(m,primitives=[pr],name=ob['name']))
  faces.append(len(g['nodes']));g['nodes'].append(ob);g['scenes'][0]['nodes'].append(faces[-1])
 profile['expressionNodes']=faces
 for inp in profile['inputs']:
  if 'morph' in inp['targets'][0]:
   inp['targets']=[dict(inp['targets'][0],node=i,name=g['nodes'][i]['name']) for i in faces]
 for a in g['animations']:
  primary=next(item for item in a['channels'] if item['target']['node']==node)
  assert primary['target']['path']=='weights'
  for i in faces[1:]:a['channels'].append(dict(sampler=primary['sampler'],target=dict(node=i,path='weights')))
