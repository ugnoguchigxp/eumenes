"""Correct the seated grip in bind space without changing any r56 skin weights."""
import json
import numpy as np
from pilot import Model, WORK, arr
from scipy.spatial.transform import Rotation

def load(s):
    return Model(WORK/('AI-Maid-san-'+s+'-thin-plain.glb'))
a,b=load('r56'),load('Pilot')
assert a.ids==b.ids and np.array_equal(a.rest,b.rest)
def influences(m):
    _,_,joints,w,*_=m.pieces[41]
    return np.stack([np.sum(w*(joints==j),axis=1) for j in range(len(m.ids))],axis=1)
wa,wb=influences(a),influences(b)
mask=np.flatnonzero((wa!=wb).any(1))
bones=np.flatnonzero((wa[mask]+wb[mask]).any(0))
names=[list(a.ids)[j] for j in bones]
print('Corrected vertices',len(mask),names,flush=True)
wa,wb=wa[mask][:,bones],wb[mask][:,bones]
pr,vs,*_=a.pieces[41]
p=vs[mask]
n=arr(a.g,a.b,pr['attributes']['NORMAL'])[mask].astype(float)/32767
S=20.
def times(clip):
    # Subdivide changing local angles; all parent transforms cancel in the inverse.
    knots=set()
    for c in clip['channels']:
        k=b.g['nodes'][c['target']['node']]['name'].removesuffix('_JNT')
        if k not in names or k.startswith('Wrist'):continue
        s=clip['samplers'][c['sampler']]
        ts=arr(b.g,b.b,s['input']).ravel().astype(float)
        rot=Rotation.from_quat(arr(b.g,b.b,s['output']))
        angles=(rot[1:]*rot[:-1].inv()).magnitude()
        for u,v,theta in zip(ts,ts[1:],angles):
            knots.update(np.linspace(u,v,1+max(1,int(np.ceil(theta/.016)))))
    knots.update([0.,b.g['accessors'][clip['samplers'][0]['input']]['max'][0]])
    return np.array(sorted(knots))
def goal(clip,ts):
    world=b.read_clip(clip,ts)
    transforms=b.matrices(world)[:,bones]
    result=[]
    for batch in np.array_split(transforms,1+len(ts)//12):
        old=np.einsum('nk,tkij->tnij',wa,batch)
        new=np.einsum('nk,tkij->tnij',wb,batch)
        delta=new-old
        # The same LBS map is applied to base-plus-delta by the GLB player.
        inverse=np.linalg.inv(old[...,:3])
        dv=np.einsum('tnij,nj->tni',delta[...,:3],p)+delta[...,3]
        dn=np.einsum('tnij,nj->tni',delta[...,:3],n)*S
        correction=np.einsum('tnij,tnjk->tnik',inverse,np.stack([dv,dn],axis=-1))
        result.append(correction.reshape(len(batch),-1))
    return np.vstack(result)
dates=[times(c) for c in b.g['animations']]
data=np.concatenate([goal(c,t) for c,t in zip(b.g['animations'],dates)])
# Pivot on the worst vertex, using orthogonal shape keys to share poses across clips.
res=data.copy()
basis=[];coeffs=[]
for _ in range(24):
    peaks=np.max(abs(res),axis=1)
    if peaks.max()<.0025:break
    vec=res[np.argmax(peaks)].copy()
    scale=np.linalg.norm(vec)
    vec/=scale
    coeff=res@vec
    factor=max(abs(coeff))
    basis.append(vec*factor)
    coeffs.append(coeff/factor)
    res-=np.outer(coeff,vec)
print('keys',list(map(len,dates)),'basis',len(basis),'error',np.max(np.abs(res)),flush=True)
assert np.max(np.abs(res))<.0025
curves=np.stack(coeffs,axis=1)
matrix=np.stack(basis)
# Thin the correction in physical units, retaining extrema for both hands.
record={}
offset=0
for clip,t in zip(b.g['animations'],dates):
    coef=curves[offset:offset+len(t)]
    local=data[offset:offset+len(t)]
    offset+=len(t)
    keep=[0]
    def split(i,j):
        if j-i>1:
            w=((t[i+1:j]-t[i])/(t[j]-t[i]))[:,None]
            fit=(1-w)*(coef[i]@matrix)+w*(coef[j]@matrix)
            err=np.max(abs(local[i+1:j]-fit),axis=1)
            if err.max()>.006:
                k=i+1+int(err.argmax())
                split(i,k);split(k,j);return
        keep.append(j)
    split(0,len(t)-1)
    record[clip['name']]=[t[keep].tolist(),coef[keep].tolist()]
print('Stored frames',[len(v[0]) for v in record.values()],flush=True)
shapes=np.zeros((len(basis),len(vs),3,2))
shapes[:,mask]=matrix.reshape(len(basis),len(mask),3,2)
shapes[...,0]*=.001
shapes[...,1]/=S
shapes.astype('<f4').tofile(WORK/'shared-grip.bin')
(WORK/'shared-grip.json').write_text(json.dumps(record))

