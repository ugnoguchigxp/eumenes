"""Bind the reduced mesh using the original Blender part identities and the V12 hierarchy."""
from io3d import *
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
def sat(x):return np.clip(x,0,1)
def ease(a,b,x):
 v=sat((x-a)/(b-a));return v*v*(3-2*v)
def norm(v):return np.linalg.norm(v,axis=-1)
def unit(v):return v/np.maximum(norm(v)[...,None],1e-10)
def dot(a,b):return (a*b).sum(axis=-1)
def mv(a,x):return (a@x[...,None])[...,0]
def inv(a):return a.swapaxes(-1,-2)
sides=[('_L',1),('_R',-1)]
digits=['Index','Middle','Ring','Little','Thumb']
# Finger joint and tip centres, traced in the same coordinates as hands.py.
paths=np.array([[[194.9,724.8,508],[206.6,724,528.7],[214.2,723.5,539.1],[223,723,550.7]],
 [[194.6,734.6,508],[206,734.6,530.7],[209.3,734,544.4],[215,734,560.4]],
 [[192,744.3,507],[198.4,744.2,528],[198.5,744,538.3],[201,744,552]],
 [[188.6,753,505],[197,753.5,522],[198,753.4,530],[201,753,541.4]],
 [[168,728,489],[175,720,511],[179.6,716,523],[183.55,715.5,539.2]]])
paths=(paths[:,:,[0,2,1]]-[0,1016,768])*[1.6,-1.6,-1.6]
bind={'Root':[0,0,0],'Hips':[0,894,37],'Skirt':[0,1047,53],'Spine':[0,1048,53],
 'Chest':[0,1134,49],'Thorax':[0,1224,23],'Neck':[0,1296,18],'Head':[0,1341,14.4],
 'Ahoge':[0,1568,17],'Bob':[0,1471,-73],'Ribbon':[0,1263,100],'Ties':[0,1034,-45]}
for s,side in sides:
 for name,(x,y,z) in {'Loop':(11,1039,-36),'Hair':(83,1460,9),'Shoulder':(42,1261,14),
  'UpperArm':(115,1251,13),'Forearm':(164,1052,13),'ElbowFold':(164,1052,13),'Wrist':(258,880,44),
  'Thigh':(61,899,31),'Shin':(63,477,27),'Foot':(65,102,14),'Toe':(61,42,97),
  'Twist':(164,1052,13),'Hem':(105,972,35)}.items():bind[name+s]=[x*side,y,z]
 for nm,path in zip(digits,paths):
  for j,pt in enumerate(path[:3]):bind[nm+str(j+1)+s]=pt*[side,1,1]
bind={k:np.array(v,dtype=float) for k,v in bind.items()}

def structure(old):
 pa=parent(old);name={i:old['nodes'][i]['name'].removesuffix('_JNT') for i in old['skins'][0]['joints']}
 tree={k:name.get(pa.get(i)) for i,k in name.items()}
 for s,_ in sides:tree['Twist'+s]='Forearm'+s;tree['Hem'+s]='Skirt'
 assert set(tree)==set(bind) and len(tree)==68
 return tree

def paint(part,pts,palette):
 g,key,*_=part
 x,y,z=pts.T
 side=-1 if key.endswith('.R') else 1
 s='_R' if side<0 else '_L'
 result=np.zeros((len(pts),len(palette)))
 def put(k,w=1.):result[:,palette[k]]+=w
 def between(a,b,t):put(a,1-t);put(b,t)
 if key=='Neck':
  a=ease(1274,1312,y);b=ease(1315,1352,y)
  put('Thorax',1-a);put('Neck',a-b);put('Head',b)
 elif g in ['01','03']:put('Head')
 elif g=='02':
  if 'Ahoge' in key:between('Head','Ahoge',ease(1569,1595,y))
  else:
   w=ease(1480,1324,y)*.65
   r=ease(-5,-89,z)
   put('Head',1-w);put('Bob',w*r)
   put('Hair_L',w*(1-r)*(x>=0));put('Hair_R',w*(1-r)*(x<0))
 elif g=='04' or key.startswith(('Apron •','Petticoat')):
  belt=ease(1002,1051,y)
  # Distribute the two V12 skirt curves over the pleats, underskirt, stitches and apron.
  # The rolled hem hangs naturally below the gathering point.
  radius=np.interp(y,[500,610,700,800,900,1030],[321,282,247,196,145,85])
  side=sat(abs(x)/radius)
  bias=(.12+.88*ease(.04,.95,side))*ease(511,709,y)*ease(1031,671,y)*(1-belt)
  share=ease(-89,89,x)
  put('Hips',belt);put('Skirt',1-belt-bias)
  put('Hem_L',bias*share);put('Hem_R',bias*(1-share))
 elif g in ['05','06']:
  if key.startswith('Spruce'):between('Thorax','Ribbon',.78*ease(1255,1188,y))
  else:
   a=ease(1020,1080,y);b=ease(1068,1151,y);c=ease(1130,1210,y)
   d=.28*ease(60,138,abs(x))*ease(1140,1260,y)
   put('Hips',1-a);put('Spine',a-b);put('Chest',b-c);put('Thorax',c-d)
   put('Shoulder_L',d*(x>=0));put('Shoulder_R',d*(x<0))
 elif g=='07':
  if key.startswith('Waist • fan'):between('Hips','Loop'+s,ease(10,92,np.abs(x)))
  elif key.startswith(('Sash • hanging','Sash • selvedge','Sash • diagonal','Sash • folded','Sash • turned')):
   between('Hips','Ties',ease(1030,873,y))
  else:put('Hips')
 elif g=='08':
  sh,ua,ef,fa,tw=['Shoulder'+s,'UpperArm'+s,'ElbowFold'+s,'Forearm'+s,'Twist'+s]
  u=dot(pts-bind[fa],unit(bind['Wrist'+s]-bind[fa]))
  if key.startswith('Cuff'):put(tw)
  elif key.startswith('Sleeve • puff'):between(sh,ua,.44+.56*ease(1290,1174,y))
  else:
   a=ease(-57,0,u);b=ease(0,55,u);c=ease(40,152,u)
   put(ua,1-a);put(ef,a-b);put(fa,b-c);put(tw,c)
 elif g=='09':
  if key.startswith('Nail'):put(key.split(' • ')[1].split('.')[0]+'3'+s)
  else:
   q=pts*[side,1,1]
   # Assign webs by closest full finger centreline, blending each knuckle
   # into the palm. Individual phalanges follow the traced joint locations.
   dists=[];uvals=[]
   for j,ps in enumerate(paths):
    v=ps[1:]-ps[:-1];w=q[:,None]-ps[:-1]
    t=dot(v,w)/dot(v,v)
    d=norm(w-v*sat(t)[...,None]);i=d.argmin(1);ii=np.arange(len(q))
    dists.append(d[ii,i]);uvals.append(i+t[ii,i])
   digit=np.argmin(dists,axis=0);palm=np.ones(len(pts))
   for j,(name,ps) in enumerate(zip(digits,paths)):
    t=uvals[j];root=(digit==j)*ease(-.34,.48,t)
    if j==4:root*=ease(290,265,q[:,0]+.2*(q[:,1]-810))
    a=root*ease(.61,1.45,t);b=root*ease(1.59,2.44,t)
    put(name+'1'+s,root-a);put(name+'2'+s,a-b);put(name+'3'+s,b);palm-=root
   b=ease(853,903,y)*palm
   put('Wrist'+s,palm-b);put('Twist'+s,b)
 elif g=='10':
  a=ease(526,430,y);b=ease(154,77,y)
  put('Thigh'+s,1-a);put('Shin'+s,a-b);put('Foot'+s,b)
 elif g=='11':between('Foot'+s,'Toe'+s,ease(83,126,z))
 else:raise ValueError(part)
 assert np.abs(result.sum(1)-1).max()<1.e-6 and result.min()>-1.e-6 and (result>0).sum(1).max()<=4,key
 ix=np.argsort(-result,axis=1,kind='stable')[:,:4]
 wt=np.take_along_axis(result,ix,axis=1)
 wt[:,0]=1.-wt[:,1:].sum(1)
 ix[wt==0]=0
 return ix,wt

def world_coords(index,v,f):
 flat=v.astype('<f4')
 # Recentring a metallic bezel in a shared skin can round a very thin fan
 # triangle to a straight line. Pick the nearest representable coordinate
 # in the direction of its original normal and retain the original indexing.
 def areas(points):
  e=points[f[:,1:]]-points[f[:,0],None]
  return np.cross(e[:,0],e[:,1])
 orig=areas(v);new=areas(flat.astype(float))
 issues=np.flatnonzero(norm(new)==0)
 if len(issues):
  assert index==26
  for key in issues:
   ids=f[key]
   if norm(areas(flat.astype(float))[key])>0:continue
   options=[]
   for i in ids:
    for axis in range(3):
     for val in [-np.inf,np.inf]:
      cp=flat.copy()
      cp[i,axis]=np.nextafter(cp[i,axis],np.float32(val))
      face=areas(cp.astype(float))[key]
      if dot(face,orig[key])>0:
       options.append((abs(cp[i,axis]-v[i,axis]),cp))
   flat=min(options,key=lambda t:t[0])[1]
  print('Bezel triangles retained',len(issues))
  assert not np.any(norm(areas(flat.astype(float)))==0)
 assert abs(flat-v).max()<.00000016
 return flat

def attach(g,b,tree):
 # V12 used a clasped rest pose. Retain the open stance of the lightweight mesh as its bind pose.
 nodes=g['nodes'];pa=parent(g);ids={};names=list(tree);palette={k:i for i,k in enumerate(names)}
 for k in names:
  if k in ['Root','Head']:i=53 if k=='Root' else 38
  else:i=len(nodes);nodes.append({})
  ids[k]=i
 assets=np.load(D/'parts.npz')
 part=json.loads((D/'parts.json').read_text());search=cKDTree(assets['xyz'])
 used=set();stats=np.zeros(len(tree));mismatch=0;total=0
 for i,node in enumerate(nodes):
  if 'mesh' not in node:continue
  off=np.zeros(3);j=i
  while j is not None:
   assert 'rotation' not in nodes[j] and 'scale' not in nodes[j]
   off+=nodes[j].get('translation',[0,0,0]);j=pa.get(j)
  node.pop('translation',None);node['skin']=0
  for pr in g['meshes'][node['mesh']]['primitives']:
   att=pr['attributes'];p=att['POSITION'];points=arr(g,b,p).astype(float)+off
   # Flatten local offsets once to use one shared skin. Preserve the original index buffers, paint and morph deltas.
   a=g['accessors'][p];v=g['bufferViews'][a['bufferView']]
   if v.get('byteStride',12)>=12 and 'sparse' not in a:
    start=v.get('byteOffset',0)+a.get('byteOffset',0)
    flat=world_coords(i,points,arr(g,b,pr['indices']).reshape(-1,3));np.ndarray(flat.shape,'<f4',b,start,(v.get('byteStride',12),4))[:]=flat;a['min']=flat.min(0).tolist();a['max']=flat.max(0).tolist()
   else:raise ValueError((v,a))
   pts=points*1000;total+=len(pts)
   if i==25:keys=np.full(len(pts),next(int(x) for x,r in part.items() if r[1]=='Face'))
   else:
    dist,hit=search.query(pts)
    assert dist.max()<.005,(i,dist.max())
    keys=assets['ids'][hit];tri=arr(g,b,pr['indices']).reshape(-1,3)
    if np.any(np.ptp(keys[tri],axis=1)):
     graph=csr_matrix((np.ones(tri.size),(tri.ravel(),tri[:,[1,2,0]].ravel())),shape=(len(pts),)*2)
     n,lbl=connected_components(graph,directed=False)
     for k in range(n):
      sel=lbl==k;vals=keys[sel];choice=np.bincount(vals).argmax()
      mismatch+=(vals!=choice).sum();keys[sel]=choice
   ix=np.empty((len(pts),4),np.uint8);wt=np.empty((len(pts),4),'f')
   for k in np.unique(keys):
    sel=keys==k;used.add(k);ix[sel],wt[sel]=paint(part[str(k)],pts[sel],palette)
   stats+=np.bincount(ix.ravel(),wt.ravel(),minlength=len(tree))
   att['JOINTS_0']=add(g,b,ix,'VEC4',5121)
   q=np.round(wt.astype(float)*65535).astype(int);q[:,0]+=65535-q.sum(1)
   assert q.min()>=0
   att['WEIGHTS_0']=add(g,b,q,'VEC4',5123);g['accessors'][att['WEIGHTS_0']]['normalized']=True
 for k,i in ids.items():
  parentName=tree[k]
  nodes[i]={'name':k+'_JNT','translation':((bind[k]-bind.get(parentName,0))*.001).tolist()}
  children=[ids[child] for child,p in tree.items() if p==k]
  if children:nodes[i]['children']=children
 g['scenes'][0]['nodes']=[ids['Root']]+[i for i,o in enumerate(nodes) if 'mesh' in o]
 m=np.tile(np.eye(4),(len(names),1,1));m[:,3,:3]=-np.array([bind[k] for k in names])*.001
 g['skins']=[dict(name='AI Maid-san • Light',skeleton=ids['Root'],joints=list(ids.values()),inverseBindMatrices=add(g,b,m,'MAT4'))]
 print('bound',len(used),total,mismatch,'unused',[k for k,s in zip(names,stats) if not s])
 assert total==260811 and len(used)==711
 return ids
if __name__=='__main__':
 old,_=read(D/'OLD.glb');g,b=read(D/'SRC.glb')
 ids=attach(g,b,structure(old))
 write(D/'skin.glb',g,b)
