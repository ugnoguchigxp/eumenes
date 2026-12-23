"""Retarget V12 performances to the reconstructed proportions. SI units in glTF, mm in the solver."""
from skin import *
from scipy.ndimage import gaussian_filter1d
def arc(u,v):
 u,v=np.broadcast_arrays(unit(u),unit(v))
 m=np.cross(u,v);k=norm(m)
 return Rot.from_rotvec(m*(np.arctan2(k,dot(u,v))/np.maximum(1e-9,k))[...,None]).as_matrix()
def interpolate(a,b,w):
 return Rot.from_rotvec(Rot.from_matrix(b@inv(a)).as_rotvec()*np.asarray(w)[...,None]).as_matrix()@a
def basis(direction,across):
 u=unit(direction);n=unit(np.cross(across,u));z=np.cross(u,n)
 return np.stack([u,n,z],axis=-1)
def bank(q):
 q=Rot.from_matrix(q).as_quat()
 q[1:]*=np.cumprod(np.where(dot(q[1:],q[:-1])<0,-1,1))[:,None]
 if q[0,3]<0:q*=-1
 return q
def pulse(t,a,b,c,d):return ease(a,b,t)*ease(d,c,t)
def oldface(old,data,a,t):
 curves={}
 for ch in a['channels']:
  if ch['target']['path']!='weights':continue
  obj=old['nodes'][ch['target']['node']];names=old['meshes'][obj['mesh']]['extras']['targetNames']
  samp=a['samplers'][ch['sampler']]
  time=arr(old,data,samp['input']).ravel();values=arr(old,data,samp['output']).reshape(len(time),-1)
  for k,v in zip(names,values.T):curves[k]=np.maximum(curves.get(k,0),np.interp(t,time,v))
 return curves
def emote(keys,curves,t,idx):
 x=np.zeros((len(t),len(keys)));q=t/t[-1];fade=pulse(q,0,.11,.89,1)
 def setval(k,v):x[:,keys.index(k)]=v
 openmouth=curves.get('ParamMouthOpenY',0)
 blink=np.maximum(curves['BlinkLeft'],curves['BlinkRight'])
 setval('Blink',blink)
 if idx==0:setval('Happy',.07+.11*ease(.15,.47,curves['ParamMouthForm']))
 if idx==1:
  vowels=np.stack([curves.get('Vowel'+c,np.zeros(len(t))) for c in 'AIUEO'],axis=-1)
  vowels=vowels/np.maximum(1,vowels.sum(1,keepdims=True))
  for k,col in zip('AIUEO',vowels.T):setval(k,col*fade)
  setval('Talk',sat(openmouth*1.4-vowels.sum(1)*.6)*(1-vowels.sum(1))*fade)
 if idx==2:
  w=pulse(q,.09,.32,.71,.96);setval('Doubt',w*.76);setval('Concern',w*.16)
 if idx==3:
  w=pulse(q,.12,.33,.8,.96);setval('Happy',w*.94);setval('Delight',.26*pulse(q,.4,.49,.55,.64))
 if idx==4:setval('Happy',.79*pulse(q,.01,.23,.76,.97))
 if idx==5:
  w=pulse(q,.075,.235,.635,.935);setval('Astonished',w*.84);setval('Surprise',w*.16)
 if idx==6:
  w=pulse(q,.07,.29,.76,.94);setval('Shy',w*.89);setval('Happy',w*.1)
 if idx==7:
  w=pulse(q,.065,.26,.72,.94);setval('Surprise',.6*w);setval('Happy',.31*w)
 if idx==8:
  w=pulse(q,.06,.27,.75,.96);setval('Laugh',w*.8);setval('Delight',w*.17)
 if idx==9:setval('Sad',ease(.08,.85,curves['Frown'])*.96)
 # Full-face shapes are convex combinations. Eyelids and visemes have disjoint supports.
 closed=keys.index('Blink')
 x[:,:closed]*=(1-blink[:,None]);x[:,:closed]/=np.maximum(1,x[:,:closed].sum(1,keepdims=True))
 x[0]=0;x[-1]=0
 return x
def solve(old,data,anim,idx,t,tree,rest,curves):
 frames=skeleton(old,data,anim,t);count=len(t)
 refs={k:p*1000 for k,(p,r) in frames.items()}
 delta={k:r@inv(rest[k][1]) for k,(p,r) in frames.items()}
 pos={};rot={}
 def place(k,r=None,p=None):
  par=tree[k];rot[k]=delta[k] if r is None else r
  if p is not None:pos[k]=p
  elif par:pos[k]=pos[par]+mv(rot[par],bind[k]-bind[par])
  else:pos[k]=refs[k]
 place('Root');place('Hips',p=bind['Hips']+refs['Hips']-rest['Hips'][0]*1000)
 for k in ['Spine','Chest','Thorax','Neck','Head','Ahoge','Bob','Ribbon','Skirt','Ties','Hair_L','Hair_R','Loop_L','Loop_R']:
  place(k)
  if k in ['Chest','Thorax']:
   p=tree[k]
   extra=refs[k]-refs[p]-mv(delta[p],1000*(rest[k][0]-rest[p][0]))
   pos[k]+=extra
 q=t/t[-1]
 for s,sign in sides:
  # Mirror the side lift from the source skirt morph, using two cloth joints.
  hem='Hem'+s
  lift=curves.get('SkirtLift',np.zeros(count))
  follow=curves.get('SkirtFollow',np.zeros(count))
  place(hem,rot['Skirt'])
  pos[hem]+=np.stack([sign*(lift*80+follow*25),lift*160+follow*19,follow*28],axis=-1)
  # Keep heels and toe caps on the floor while the hips shift.
  thigh,shin,foot,toe=[k+s for k in ['Thigh','Shin','Foot','Toe']]
  place(thigh)
  ankle=bind[foot]+refs[foot]-rest[foot][0]*1000
  knee=bind[shin]+(pos[thigh]-bind[thigh])*.45
  rot[thigh]=arc(bind[shin]-bind[thigh],knee-pos[thigh])
  place(shin,arc(bind[foot]-bind[shin],ankle-knee),knee)
  place(foot,np.broadcast_to(np.eye(3),(count,3,3)),ankle);place(toe,rot[foot])
  sh,ua,ef,fa,tw,wr=[k+s for k in ['Shoulder','UpperArm','ElbowFold','Forearm','Twist','Wrist']]
  place(sh);place(ua)
  # Transfer the wrist guide in front of the thicker apron and longer fingers.
  w=refs[wr].copy();x,y,z=w.T
  clasp=ease(162,67,np.abs(x))*ease(1180,1100,y)
  w[:,0]+=sign*clasp*(24 if sign==1 else 21)
  w[:,1]-=clasp*(12 if sign==1 else 17)
  w[:,2]+=clasp*(47 if sign==1 else 39)
  if idx==2:
   a=pulse(q,.13,.26,.74,.87)[:,None]
   w+=a*([17,-2,50] if sign==1 else [-5,-40,23])
  if idx==3:
   a=pulse(q,.16,.247,.742,.86)
   grip=np.stack([sign*(258+lift*98),866+lift*128,72+follow*24],axis=1)
   w=w+(grip-w)*a[:,None]
  if idx==5 and sign<0:w+=pulse(q,.05,.28,.71,.92)[:,None]*[-15,-8,19]
  if idx==6:w+=pulse(q,.08,.3,.71,.92)[:,None]*([8,0,43] if sign==1 else [-17,0,36])
  if idx==9:w[:,2]+=pulse(q,.03,.3,.7,.97)*9
  # A two-bone solve, preserving the projected elbow plane. Keep a slight bend at full reach.
  origin=pos[ua];upper=bind[fa]-bind[ua];lower=bind[wr]-bind[fa]
  L1,L2=norm(upper),norm(lower)
  axis=unit(w-origin);length=np.minimum(norm(w-origin),L1+L2-1.8)
  pole=refs[fa]-origin
  pole[:,0]+=sign*11
  if idx==6:pole[:,0]+=sign*pulse(q,.05,.26,.77,.96)*86
  if idx==7:pole[:,0]+=sign*pulse(q,.05,.26,.77,.96)*38
  u=pole-axis*dot(pole,axis)[:,None];bend=unit(u)
  dist=(length**2+L1**2-L2**2)/(2*length)
  elbow=origin+dist[:,None]*axis+np.sqrt(np.maximum(0,L1**2-dist**2))[:,None]*bend
  wrist=origin+axis*length[:,None]
  rot[ua]=arc(upper,elbow-origin)
  # Use the metacarpal plane instead of copying a foreign wrist basis.
  def palm(d):
   centre=sum(d[k+'1'+s] for k in digits[:4])*.25
   return basis(centre-d[wr],d['Index1'+s]-d['Little1'+s])
  rw=palm(refs)@inv(palm(bind))
  rt=arc(mv(rw,lower),wrist-elbow)@rw
  fore=arc(mv(rot[ua],lower),wrist-elbow)@rot[ua]
  rf=interpolate(fore,rt,.20)
  place(ef,interpolate(rot[ua],rf,.5),elbow)
  place(fa,rf,elbow);place(tw,rt,elbow);place(wr,rw,wrist)
  # Resolve finger flexion about anatomical hinge axes. Keep angle continuity through
  # a closed fist even when the fingertip passes the -180 / 180 degree boundary.
  neutral=palm(bind)
  tangent=neutral[:,0]
  dorsal=sign*neutral[:,1]
  for digit,points in zip(digits,paths):
   ref=points*[sign,1,1]
   curl=[]
   for j in range(3):
    k=digit+str(j+1)+s
    d=unit(ref[j+1]-ref[j])
    target=mv(inv(rw),frames[k][1][:,:,1])
    if digit=='Thumb':
     turn=arc(d,target)
     r=rw@interpolate(np.eye(3),turn,.46)
    else:
     previous=curl[-1] if curl else np.zeros(count)
     roll=np.rad2deg(np.arctan2(-dot(target,dorsal),dot(target,tangent)))
     roll=previous+(roll-previous+180)%360-180
     if j==0:angle=np.clip(roll*.67,-10,62)
     elif j==1:angle=previous+np.clip(.86*(roll-previous),0,83)
     else:angle=previous+np.clip(.71*(roll-previous),0,44)
     angle=gaussian_filter1d(angle,.72,mode='nearest')
     curl.append(angle)
     # Carry over the lateral spacing, while reducing the fan for bent hands.
     spread=dot(d,neutral[:,2])*(.91-.58*ease(35,97,angle))
     theta=np.deg2rad(angle)
     direct=unit(np.cos(theta)[:,None]*tangent-np.sin(theta)[:,None]*dorsal+spread[:,None]*neutral[:,2])
     r=rw@basis(direct,neutral[:,2])@inv(basis(d,neutral[:,2]))
    place(k,r)
 assert set(pos)==set(tree)
 return pos,rot

def channels(g,b,ids,tree,name,t,pos,rot,weights,face):
 a=dict(name=name,channels=[],samplers=[])
 time=add(g,b,t,'SCALAR',bounds=True)
 def emit(i,path,v,kind):
  if path=='rotation':v=bank(v)
  if path=='weights':v=v.ravel()
  output=add(g,b,v,kind)
  a['channels'].append(dict(sampler=len(a['samplers']),target=dict(node=i,path=path)))
  a['samplers'].append(dict(input=time,output=output,interpolation='LINEAR'))
 for k,parentName in tree.items():
  p,r=pos[k],rot[k]
  if parentName:
   invr=inv(rot[parentName]);p=mv(invr,p-pos[parentName]);r=invr@r
  diff=np.max(abs(p-(bind[k]-bind.get(parentName,0))))
  if diff>.001:emit(ids[k],'translation',p*.001,'VEC3')
  if np.max(abs(r-np.eye(3)))>1.e-6:emit(ids[k],'rotation',r,'VEC4')
 emit(face,'weights',weights,'SCALAR')
 return a

def build(dst):
 old,data=read(D/'OLD.glb');g,b=read(D/'skin.glb');tree=structure(old)
 ids={o['name'].removesuffix('_JNT'):i for i,o in enumerate(g['nodes']) if o['name'].endswith('_JNT')}
 ctrl=g['extras']['formaControls'];prior=old['extras']['formaControls']
 face=ctrl['expressionNodes'][0];keys=g['meshes'][g['nodes'][face]['mesh']]['extras']['targetNames']
 ctrl['follow']='Head_JNT'
 for obj in copy.deepcopy(prior['inputs'][:16]):
  for link in obj['targets']:link['node']=ids[link['name'].removesuffix('_JNT')]
  ctrl['inputs'].append(obj)
 motions=ctrl['motions'];clips=g['animations'];rest=skeleton(old,data)
 ctrl['motions']=copy.deepcopy(prior['motions']);g['animations']=[]
 g['extras']['animationAliases']=old['extras']['animationAliases']
 for idx,anim in enumerate(old['animations']):
  dur=max(old['accessors'][s['input']]['max'][0] for s in anim['samplers'])
  t=np.linspace(0,dur,round(dur*24)+1)
  curves=oldface(old,data,anim,t)
  pos,rot=solve(old,data,anim,idx,t,tree,rest,curves)
  weights=emote(keys,curves,t,idx)
  if not idx:
   common=({k:v[0] for k,v in pos.items()},{k:v[0] for k,v in rot.items()})
  for k in pos:
   pos[k]=pos[k].copy();rot[k]=rot[k].copy()
   pos[k][[0,-1]]=common[0][k];rot[k][[0,-1]]=common[1][k]
  a=channels(g,b,ids,tree,anim['name'],t,pos,rot,weights,face)
  g['animations'].append(a)
  print(a['name'],len(t),len(a['channels']),flush=True)
 # Avoid key clashes while keeping all original one-expression clips, including the separate neutral loop.
 for item,clip in zip(motions,clips):
  item['key']='face_'+item['key'];item['group']='emotion'
  item['label']='表情・'+item['label']
  clip['name']=item['clip']='face_'+clip['name'].split('_',1)[1]
  ctrl['motions'].append(item);g['animations'].append(clip)
 from layers import split_face
 split_face(g)
 write(dst,g,b)
if __name__=='__main__':
 import sys
 build(Path(sys.argv[1]))
