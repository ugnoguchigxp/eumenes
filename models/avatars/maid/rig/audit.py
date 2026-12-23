"""Audit the authored skin before Meshopt. codec.ts compares the packed arrays and winding."""
from io3d import *
import hashlib,sys
src,sb=read(D/'SRC.glb');old,ob=read(D/'OLD.glb');g,b=read(Path(sys.argv[1]))
skin=g['skins'][0];jr=skin['joints'];names=[g['nodes'][i]['name'] for i in jr]
assert len(jr)==len(set(jr))==68
assert names[:64]==[old['nodes'][i]['name'] for i in old['skins'][0]['joints']]
po=parent(old);pn=parent(g)
for i,j in zip(old['skins'][0]['joints'][1:],jr[1:]):assert old['nodes'][po[i]]['name']==g['nodes'][pn[j]]['name']
def offset(g,i):
 pa=parent(g);r=np.zeros(3)
 while i is not None:
  r+=g['nodes'][i].get('translation',[0,0,0]);i=pa.get(i)
 return r
bind=np.array([offset(g,j) for j in jr])
inv=arr(g,b,skin['inverseBindMatrices']).reshape(-1,4,4)
assert abs(inv[:,3,:3]+bind).max()<2.e-7
tot=0;tri=0;maxerror=0.;morphs=0;weight=np.zeros(68)
for i,o in enumerate(src['nodes']):
 if 'mesh' not in o:continue
 for pi,p in enumerate(src['meshes'][o['mesh']]['primitives']):
  node=g['nodes'][i if i!=25 else g['extras']['formaControls']['expressionNodes'][pi]]
  assert node['skin']==0
  r=g['meshes'][node['mesh']]['primitives'][0]
  def at(p,src,b,k):return arr(src,b,p['attributes'][k])
  pos=at(r,g,b,'POSITION');v=at(p,src,sb,'POSITION')+offset(src,i)
  assert np.isfinite(pos).all()
  maxerror=max(maxerror,abs(pos-v).max())
  f=arr(g,b,r['indices']).reshape(-1,3);assert np.array_equal(f,arr(src,sb,p['indices']).reshape(-1,3))
  assert r['material']==p['material']
  for k in ['NORMAL','COLOR_0']:assert np.array_equal(at(r,g,b,k),at(p,src,sb,k))
  j=at(r,g,b,'JOINTS_0');w=at(r,g,b,'WEIGHTS_0')
  assert np.all(j<68) and (w.sum(1)==65535).all()
  weight+=np.bincount(j.ravel(),w.ravel()/65535,minlength=68)
  tri+=len(f);tot+=len(pos)
  for k,t in enumerate(p.get('targets',[])):
   u=r['targets'][k]
   for tag in t:assert np.array_equal(arr(src,sb,t[tag]),arr(g,b,u[tag]))
   morphs+=1
assert maxerror<1.6e-7 and (weight[1:]>0).all() and tri==517114 and tot==260811 and morphs==15*25
def duration(g,a):return max(g['accessors'][s['input']]['max'][0] for s in a['samplers'])
info=[]
for i,a in enumerate(g['animations']):
 if i>=10:
  prev=src['animations'][i-10]['samplers'][0]
  for k in ['input','output']:assert np.array_equal(arr(src,sb,prev[k]),arr(g,b,a['samplers'][0][k]))
  continue
 ref=old['animations'][i];duration1=duration(old,ref)
 assert ref['name']==a['name'] and abs(duration1-duration(g,a))<1.e-5
 maxdeg=0;targets=set()
 for c in a['channels']:
  k=c['target'];n=k['node'];typ=k['path'];s=a['samplers'][c['sampler']]
  t=arr(g,b,s['input']).ravel();v=arr(g,b,s['output']).reshape(len(t),-1)
  assert (np.diff(t)>0).all() and np.isfinite(v).all()
  assert abs(v[0]-v[-1]).max()<1e-5
  if typ=='rotation':
   assert abs(np.linalg.norm(v,axis=1)-1).max()<1e-5
   r=Rot.from_quat(v);maxdeg=max(maxdeg,float(np.rad2deg((r[1:]*r[:-1].inv()).magnitude()).max()))
  elif typ=='weights':targets.add(n);assert v.shape[1]==25 and v.min()>=0 and .04<v.max()<=1.00001
 assert len(targets)==15
 fk=skeleton(g,b,a,t)
 assert all(np.isfinite(p).all() and np.isfinite(r).all() for p,r in fk.values())
 drift=max(float(np.abs(fk[n][0]-fk[n][0][0]).max()) for n in ['Foot_L','Foot_R','Toe_L','Toe_R'])
 # V12 performs a short right-foot step in the greeting. Check that
 # displacement against its keyed path and verify sole orientation separately.
 orig=skeleton(old,ob,ref,t)
 delta_error=0
 for side in ['L','R']:
  k='Foot_'+side
  offset_new=fk[k][0]-fk[k][0][0]
  offset_old=orig[k][0]-orig[k][0][0]
  delta_error=max(delta_error,float(abs(offset_old-offset_new).max()))
  assert np.max(abs(fk[k][1]-np.eye(3)))<1e-5
  if side=='L' or i!=3:assert abs(offset_new).max()<.0001
  else:assert .0245<offset_new[:,2].max()<.0247
 assert delta_error<.0001 and maxdeg<20,(delta_error,maxdeg)
 info.append(dict(name=a['name'],seconds=round(duration1,6),frames=len(t),maxStepDeg=round(maxdeg,5),maxFootMovementMm=round(drift*1000.,6),maxFootDeltaErrorMm=round(delta_error*1000.,6)))
report=dict(vertices=tot,triangles=tri,maxPositionErrorMm=maxerror*1000,originalMorphArraysIdentical=True,originalFaceClips=26,bones=names,weightsByJoint=weight.tolist(),v12Motions=info)
Path(sys.argv[2]).write_text(json.dumps(report,indent=2)+'\n')
print('verified',tot,tri,maxerror,len(info),sum(row['frames'] for row in info),max(row['maxFootDeltaErrorMm'] for row in info))
