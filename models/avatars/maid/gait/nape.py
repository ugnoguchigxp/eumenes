"""Re-cut the two 'Reverse • rose reveal' locks in the reduced bob."""

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from io3d import add, arr
from model import step, unit

# Cross sections from the main bob, in the source drawing's 1.6 mm units.
# Height measured down from the crown, x, depth and roll of the cross-section.
section = np.array([
    (97, 49, 813, 116), (129, 58, 817, 121), (159, 60.44, 828, 135),
    (178, 57, 827, 142), (196, 48.6, 823, 144), (205.1, 39.3, 816, 151),
    (211.52, 29.3, 801, 159),
])
frame = PchipInterpolator(section[:, 0], section[:, 1:])

# Height, width coordinate (towards nape), exposed ridge, half width, half thickness.
# One longer curved central lock, a short outer lock and a narrower inner one.
locks = [
    [(108,-.9,-1,.14,.13),(136,-.7,3,2.15,2.3),(144,-.8,5.8,2.62,2.7),
     (151,-.95,6.36,2.74,2.85),(162,-1.42,6.85,3.01,3.07),
     (174,-1.15,6.98,3.39,3.31),(183,.08,6.34,3.43,3.14),
     (192,.62,5.17,3.14,2.89),(199,.3,4.02,2.66,2.48),
     (205,-.62,3.22,1.74,1.85),(209,-1.54,1.68,.94,1.01),
     (211.8,-2.81,.32,.038,.035)],
    [(117,-1.1,-1,.09,.11),(141,-3.1,4.7,1.67,1.7),
     (152,-4.8,5.16,2.12,1.96),(163,-5.38,5.93,2.34,2.25),
     (176,-6.23,6.21,2.36,2.32),(186,-6.07,5.02,2.4,2.19),
     (194,-5.08,3.97,1.96,1.88),(199,-4.84,2.66,1.32,1.36),
     (203,-5.81,1.12,.69,.87),(205.9,-7.68,-.57,.04,.043)],
    [(123,1.6,-.8,.09,.1),(147,1.7,4.29,1.52,1.76),
     (157,1.88,5.41,1.78,1.96),(169,2.36,6.32,1.98,2.55),
     (179,3.52,6.51,2.26,2.41),(188,5.26,5.29,2.24,2.38),
     (196,5.67,3.79,2.08,1.84),(201,4.82,2.91,1.58,1.46),
     (205,3.84,1.68,.97,.92),(208.6,3.28,.56,.061,.048)]
]


def lock(i, side):
    keys = np.array(locks[i])
    # A subtle difference in parting and length between the two sides.
    keys[:, 0] += (side * np.array([-.31, .68, .42])[i]) * step(181, 206, keys[:,0])
    curve = PchipInterpolator(keys[:,0], keys[:,1:])
    h = np.concatenate([np.linspace(a,b,max(2, int(np.ceil((b-a)/1.9))),endpoint=False)
        for a,b in zip(keys[:-1,0], keys[1:,0])] + [keys[-1:,0]])[:,None]
    x,d,angle = np.moveaxis(frame(h),-1,0)
    angle = np.deg2rad(angle)
    mid,ridge,r,t = np.moveaxis(curve(h),-1,0)
    mid += side*(.18+.12*i)*np.sin((h-145)*.079+i*1.9)
    ring = 16 if i==0 else 12
    q = np.arange(ring)*2*np.pi/ring
    u, outward = np.sin(q), np.cos(q)
    across = mid+r*u
    depth = ridge+t*(outward-1) + r*u*(.11*np.sin((h-148)*.08+i*2))
    pos = np.stack([side*(x+across*np.cos(angle)+depth*np.sin(angle)),
        np.broadcast_to(1016-h,across.shape),768-d-across*np.sin(angle)+depth*np.cos(angle)],axis=-1)*.0016
    # Vary the colour along each length. Retain darker flanks and a fine glint
    # at the raised edge, like the swept highlights on the neighbouring hair.
    strength = step([139,148,151][i],[164,169,175][i],h)
    root = np.array([.291,.127,.105])
    rose = np.array([.533,.192,.223]) * [1.0,.907,.95][i]
    paint = root+(rose-root)*strength[...,None]
    shade = (1-.29*step(173,213,h))*(1-.47*abs(u)**4-.29*step(.1,-.82,outward))
    shade *= 1.+.045*np.sin(12*u+1.7*i)+.03*np.cos(18*u+i)
    glint = np.exp(-(((u-.34+.15*np.sin(.104*h+i))/.166)**2+((h-167)/24)**2))
    colours = paint*shade[...,None]+(glint*step(.2,.8,outward))[...,None]*[.122,.067,.054]
    return surface(pos, colours, side)


def surface(pos, colours, side):
    rows, ring = pos.shape[:2]
    along = np.gradient(pos,axis=0)
    across = np.roll(pos,-1,axis=1)-np.roll(pos,1,axis=1)
    normals = side*unit(np.cross(along,across))
    ids = np.arange(rows*ring).reshape(rows,ring)
    f = np.roll(ids,-1,axis=1)
    tri = np.concatenate([np.stack(idx,-1).reshape(-1,3) for idx in [
        (ids[:-1],ids[1:],f[:-1]),(f[:-1],ids[1:],f[1:]),
        (np.full(ring,ids.size),ids[0],f[0]),(np.full(ring,ids.size+1),f[-1],ids[-1])]])
    if side<0:
        tri = tri[:,[0,2,1]]
    def closed(x):
        return np.vstack([x.reshape(-1,3), x[[0,-1]].mean(1)])
    n = np.vstack([normals.reshape(-1,3),[0,1,0],[0,-1,0]])
    return closed(pos),closed(colours),n,tri


def strands(m):
    g, b = m.g, m.b
    # Hair, ink outlines and glints were batched by material during reduction.
    # Remove just the joined components belonging to the old two rose reveals.
    for index, name, groups, expected in [
        (28,'Hair • contour',[69,70,71,75,76,77],632),
        (30,'Hair • rose gold',[22,24],172),
        (31,'Milk tea • chestnut',[15,17],1048)]:
        p=g['meshes'][index]['primitives'][0]
        assert g['materials'][p['material']]['name']==name and 'targets' not in p
        attr=p['attributes']
        arrays = {k:arr(g,b,a) for k,a in attr.items()}
        count=len(arrays['POSITION'])
        tri=arr(g,b,p['indices']).reshape(-1,3).astype(int)
        graph=coo_matrix((np.ones(tri.size),(tri.ravel(),np.roll(tri,1,axis=1).ravel())),shape=(count,count))
        _,labels=connected_components(graph,directed=False)
        drop=np.isin(labels,groups)
        assert drop.sum()==expected and np.all(drop[tri].sum(1)%3==0)
        keep=~drop
        tri=(keep.cumsum()-1)[tri[keep[tri[:,0]]]]
        arrays={k:v[keep] for k,v in arrays.items()}
        if index==31:
            for side in [1,-1]:
                for i in range(3):
                    pos,rgb,normal,t=lock(i,side)
                    tri=np.vstack([tri,t+len(arrays['POSITION'])])
                    # Same skinning field as the light rig, including the split
                    # between side hair and the bob at the back of the head.
                    x,y,z=pos.T*1000
                    w=step(1480,1324,y)*.65
                    r=step(-5,-89,z)
                    base=np.rint((1-w)*65535)
                    back=np.rint(w*r*65535)
                    weights=np.column_stack([base,back,65535-base-back,np.zeros(len(pos))])
                    joints=np.tile([9,11,12 if side>0 else 13,0],(len(pos),1))
                    colours=np.rint(np.column_stack([rgb,np.ones(len(pos))])*65535)
                    for k,v in [('POSITION',pos),('NORMAL',np.rint(normal*32767)),('COLOR_0',colours),('WEIGHTS_0',weights),('JOINTS_0',joints)]:
                        arrays[k]=np.vstack([arrays[k],v])
        assert tri.min()==0 and tri.max()==len(arrays['POSITION'])-1 and tri.max()<65535
        arrays['indices']=tri.ravel()
        for k,src in {**attr,'indices':p['indices']}.items():
            old=g['accessors'][src]
            add(g,b,arrays[k],old['type'],old['componentType'],k=='POSITION')
            new=g['accessors'].pop()
            if old.get('normalized'):
                new['normalized']=True
            g['accessors'][src]=new
