"""Position fields and mesh builder for a singly editable set of facial shape keys."""
from core import *
import json,functools
KEYS=['Talk','Laugh','Surprise','Concern','Wink','Happy','Delight','Astonished','Shy','Sad','Angry',
      'Jitome','Akire','Sigh','Pout','Doubt','Sleepy',
      'Blink.L','Blink.R','Blink','A','I','U','E','O']
EMOTIONS=KEYS[:-8]
MOUTHS=EMOTIONS+KEYS[-5:]
EYES=EMOTIONS[1:]+KEYS[-8:-5]
def effect(key,s):
    if key=='Wink':return 'Wink' if s==1 else 'Joy'
    if key in ('Blink.L','Blink.R'):return 'Blink' if key=='Blink'+suffix(s) else 'Basis'
    return key

# Horizontal head section. Widest point moves forward as the jaw approaches the chin.
# The nose, cheek, brow and temple relief are added to this smooth envelope.
cranium=pchip([
(38,2,754,758,761),(43,16,730,760,786),(51,30,716,762,802),(65,43,704,765,817),
(80,50,700,767,823),(95,52.7,701,767,826),(106,53,703,767,826),
(117,51.25,707.5,766,823),(128,49.25,710.2,764,816),(138,46.4,710,759,809),
(145,43.2,709.6,755,801),(150,40.4,708.4,752,793),(156,37.2,707,749,783),
(161,34.3,708,747,775),(165,31,709.7,745,770),(169,25.9,712.1,742,765),
(173,19.1,713.9,738,759),(176,13.5,714.7,732,747),(179,7.3,715.2,725,733),
(181.2,2.55,716.65,720.8,724.3),(182.05,.63,718.4,719.7,721.3)])
nose=pchip([(108,0),(120,.84),(127,1.5),(133,2.26),(137,4.49),(140.4,8.29),
   (142,10.48),(143.1,10.18),(146.2,8.44),(151.2,5.14),(154,3.47),(156.5,2.9),
   (159,1.22),(160.7,.19),(162,1.14),(163.7,1.12),(167,.12),(169,0)])
def eyeD(x,h):
    q=abs(x)-24.6;z=h-128.2
    return 721.9+.484*q+.0175*q*q+.0238*z*z+.008*q*z
def depth(x,h,body=None):
    w,f,d,b=body or cranium(h)
    u=min(1.,abs(x)/w)
    # The front facial plane is almost flat below the eyes.
    D=d-(d-f)*sqrt(max(0.,1-u*u))
    if h<108:D-=.78*ga(h-97,12)*ga(abs(x)-24,17)
    if 106<h<150:
        orbit=ease(6,14,abs(x))*ease(44,37,abs(x))*ease(108,117,h)*ease(146,137,h)
        D=mix(D,eyeD(x,h)-1.20,orbit)
    if 108<h<169:
        D-=nose(h)*ga(x,mix(4.1,7.4,ease(146,155,h)))
    D-=2.08*ga(abs(x)-26.,12)*ga(h-144.,7.6)
    if 148<h<177:
        lipplane=706.8+.018*x*x+.025*x*x*ga(x,18.52)*ga(h-161.,8.71)+.033*(h-160.55)**2+.282*(h-160.)
        D=mix(D,lipplane,ease(149,156,h)*ease(175,168,h)*ease(23,14,abs(x)))
    return D
def skin_color(x,d,h):
    a=abs(x)
    blush=ga(a-29.5,12.8)*ga(h-144.7,7.6)
    blush+=.145*ga(a-10.5,18)*ga(h-143,7.8)
    flesh=cblend('ffe3d8','df897e',.32*ease(135,172,h)*ease(.63,.94,min(1,a/cranium(h)[0])))
    flesh=cblend(flesh,'ff978e',.667*blush)
    flesh=cblend(flesh,'f6a099',.245*ga(x,4)*ga(h-145.3,3.35))
    flesh=cblend(flesh,'ed9481',.33*ga(a-25.5,17)*ga(h-118,5.2))
    flesh=cblend(flesh,'e38875',.239*ga(a-31,12)*ga(h-135.6,3.1))
    flesh=cblend(flesh,'e8957d',.29*ease(110,77,h))
    return cblend(flesh,'c66a62',ease(733,783,d)*.538)
def jaw(key,x,d,h):
    k={'Laugh':1.5,'Talk':.81,'Delight':1.75,'Surprise':.75,'Astonished':1.86,'A':1.76,'O':1.1,
       'E':.78,'Angry':.52,'Wink':.15,'Sad':.31}.get(key,0.)
    a=k*ease(155,181,h)*ease(764,721,d)
    return (x,d+.3*a,h+a)

class Head:
    def __init__(self):
        self.v=[];self.f=[];self.diff={k:[] for k in KEYS}
        self.mat=[];self.c=[];self.ids=[]
    def verts(self,v,c):
        off=len(self.v)
        self.v.extend(v)
        if type(c)==str:c=[color(c)]*len(v)
        elif callable(c):c=[c(*p) for p in v]
        elif len(c)==3 and isinstance(c[0],(int,float)):c=[c]*len(v)
        assert len(c)==len(v)
        self.c.extend(c)
        return list(range(off,off+len(v)))
    def morph(self,start,key,v):
        if key in self.diff:self.diff[key].append((start,v))
    def polys(self,ids,mat):
        if mat not in self.mat:self.mat.append(mat)
        self.f.extend(ids);self.ids.extend([self.mat.index(mat)]*len(ids))
    def piece(self,mat,fn,keys=()):
        v,f,c=fn('Basis')
        start=len(self.v)
        self.verts(v,c)
        self.polys([tuple(i+start for i in face) for face in f],mat)
        for key in keys:
            pts=fn(key)[0]
            assert len(pts)==len(v)
            self.morph(start,key,pts)
    def line(self,mat,fn,keys=(),rgb=None,sides=7,flat=1.,guide=None,closed=False):
        def linegeo(k):
            pts=fn(k);v=[];f=[]
            tubegeo(v,f,[p[:3] for p in pts],[max(.004,p[3]) for p in pts],sides,closed,flat=flat,guide=guide)
            return v,f,rgb if rgb is not None else tuple(mats[mat].diffuse_color[:3])
        self.piece(mat,linegeo,keys)
    def pen(self,mat,fn,keys=(),sides=10):
        def extrude(key):
            pts=fn(key);v=[]
            for x,d,h,r in pts:
                for q in range(sides):
                    a=2*pi*q/sides
                    v.append((x,d+cos(a)*r,h+sin(a)*r))
            return v,faces(len(pts),sides,caps=True),tuple(mats[mat].diffuse_color[:3])
        self.piece(mat,extrude,keys)
    def create(self):
        # Preserve vertex sequence under orientation repair by doing it once in Blender.
        ob=make('Face',self.v,self.f,self.mat,matindices=self.ids,colors=self.c,sub=1,orient=True)
        base=np.asarray(self.v,dtype='f')
        current=np.empty(base.size,'f')
        ob.data.vertices.foreach_get('co',current)
        ref=np.array([world(v) for v in self.v])-np.array(ob.location)
        assert np.max(np.abs(current.reshape(-1,3)-ref))<1e-5
        ob.shape_key_add(name='Basis',from_mix=False)
        for key,data in self.diff.items():
            if not data:continue
            out=base.copy()
            for start,change in data:out[start:start+len(change)]=np.array(change,dtype='f')
            vec=current.reshape(-1,3)+(out-base)*np.array([S,S,-S],dtype='f')
            block=ob.shape_key_add(name=key,from_mix=False)
            block.data.foreach_set('co',vec.ravel())
            block.value=0.0
        ob.data.shape_keys.name='AI Maid-san • Expressions'
        ob.active_shape_key_index=1
        return ob

# Outer edges of the facial patches on unwrapped angular coordinates.
# Use the same vertices on the skull and on the orbital and oral loops.
def shell(a):
    levels=[38,38.8,41.,44.,48.,53.,59.,65.,71.,77.,83.,88.,92.,96.,100.,103.,106.]
    levels+=list(range(108,149,2))+[150]+seq(151.,174.,16)+[175.2,176.7,178.,179.,180.,181.,181.7,182.05]
    n=160
    # 80 columns from temple to temple.
    zone=[(4,28,110,146,1),(-28,-4,110,146,-1),(-19,19,151,174,0)]
    start=len(a.v);v=[];f=[];index={}
    def contained(j,h,vert):
        for j0,j1,h0,h1,s in zone:
            if vert and j0<j<j1 and h0<h<h1:return True
            if not vert and j0<=j<j1 and h0<=h<h1:return True
        return False
    for i,h in enumerate(levels):
        body=cranium(h);w,frt,d,b=body
        for j in range(-n//2,n//2):
            if contained(j,h,True):continue
            t=2*pi*j/n;x=w*sin(t)
            D=depth(x,h,body) if abs(j)<n//4 else d-(b-d)*cos(t)
            index[(j,i)]=start+len(v);v.append((x,D,h))
    a.verts(v,skin_color)
    for i,h in enumerate(levels[:-1]):
        for j in range(-n//2,n//2):
            if contained(j,h,False):continue
            nj=(j+1+n//2)%n-n//2
            f.append((index[j,i],index[j,i+1],index[nj,i+1],index[nj,i]))
    f+=[tuple(index[j,i] for j in range(-n//2,n//2)) for i in [0,len(levels)-1]]
    a.polys(f,'face')
    for k in MOUTHS:a.morph(start,k,[jaw(k,*p) for p in v])
    borders={}
    for j0,j1,h0,h1,s in zone:
        i0=levels.index(h0);i1=levels.index(h1);di=i1-i0
        dr=(j1-j0)*.5;cr=j0+dr;ch=(i0+i1)*.5
        pts=[(j1,i) for i in range(i0,i1)]+[(j,i1) for j in range(j1,j0,-1)]+[(j0,i) for i in range(i1,i0,-1)]+[(j,i0) for j in range(j0,j1)]
        rows=[(index[j,i],atan2((i-ch)*2/di,(j-cr)/dr)) for j,i in pts]
        borders[s]=rows
    return borders
def collar(a,border,side,rim,keys):
    """Stitch the skin to shaped concentric lip and eyelid rings, then recess into a socket."""
    outer=[idx for idx,t in border];phis=[t for idx,t in border];n=len(outer)
    previous=outer
    for f in [.23,.44,.631,.778,.879,.943,.982,1.]:
        def surface(key):
            ring=[]
            for idx,phi in border:
                ox,od,oh=a.v[idx]
                rx,rd,rh=rim(key,phi)
                arc=abs(sin(phi))
                L=1-f
                # Before spreading horizontally, ease the contour open in the vertical
                # direction so the folds at smiling mouth corners stay in order.
                g=1.-(L**1.48)
                h=mix(oh,rh,g)+sin(phi)*(L**.81)*f**1.45*(4.85 if side else 6.78)
                h=mix(h,mix(oh,rh,f),arc*arc*.61)
                # Blend angular position to preserve the jawline for open vowels.
                x=cranium(h)[0]*mix(ox/cranium(oh)[0],rx/cranium(rh)[0],g)
                D=depth(x,h)
                D+=(rd-depth(rx,rh))*ease(0.,1.,f)
                roll=ga(f-.956,.051)*abs(sin(phi))
                if side:
                    # Keep the swept lid outside the corneal highlights through
                    # every blink, particularly when the tired eye sits low.
                    cover=ease(10,15,abs(x))*ease(42,38,abs(x))*ease(112,118,h)*ease(146,140,h)
                    D=mix(D,min(D,eyeD(x,h)-1.681+.364*ease(.84,.995,f)),cover)
                D-=(.31 if side else .244)*roll
                if not side:D+=.085*ga(f-.82,.081)
                tx,td,th=jaw(key,x,D,h) if not side else (x,D,h)
                D=mix(td,D,f);h=mix(th,h,f)
                ring.append((x,D,h))
            return ring
        ring=surface('Basis')
        c=[]
        for (x,d,h),phi in zip(ring,phis):
            flesh=skin_color(x,d,h)
            if side:
                flesh=cblend(flesh,'cb6e66',ease(.92,1.,f)*(.44 if sin(phi)<0 else .27))
            else:
                flesh=cblend(flesh,'f0938d',ease(.81,1.,f)*(.29 if sin(phi)>0 else .18)*abs(sin(phi)))
            c.append(flesh)
        ind=a.verts(ring,c)
        for key in keys:a.morph(ind[0],key,surface(key))
        a.polys([(previous[i],previous[(i+1)%n],ind[(i+1)%n],ind[i]) for i in range(n)],'face')
        previous=ind
    for j,(dep,w) in enumerate([(.26,.997),(.85,1.006),(2.,1.09),(5.,1.14),(8.,1.),(9.,.45)]):
        def recess(key):
            v=[]
            for phi in phis:
                x,d,h=rim(key,phi)
                cx=side*25.37;ch=128 if side else 161.5
                if j<3:
                    v.append((x,d+dep,h))
                else:
                    rx=16.0 if side else 15.5
                    ry=12. if side else 10.
                    s0=[.0,.0,.0,.42,.87,1.][j]
                    # A planar circular back and round side walls keep closed lips / flat eyelids
                    # from folding the inner socket back through the skin.
                    D=742.6+.64*(x-cx)*side if side else 726.2
                    v.append((mix(x,cx+rx*w*cos(phi),s0),
                              mix(d+dep,D,s0) if j!=5 else (758. if side else 733.),
                              mix(h,ch+ry*w*sin(phi),s0)))
            return v
        col='b86f68' if side else ['9b4a45','793738','772e32','833238','893539','8b393c'][j]
        ind=a.verts(recess('Basis'),col)
        for key in keys:a.morph(ind[0],key,recess(key))
        a.polys([(previous[i],previous[(i+1)%n],ind[(i+1)%n],ind[i]) for i in range(n)],'tear' if side else 'mouth')
        previous=ind
    a.polys([tuple(previous)],'tear' if side else 'mouth')

def oval(a,mat,fn,keys=(),rgb=None,*,nx=32,ny=10,shade=None):
    def geo(key):
        ctr,w,d,h=fn(key)
        v=[];cs=[]
        for i in range(1,ny):
            t=pi*i/ny
            for j in range(nx):
                p=2*pi*j/nx
                x=sin(t)*sin(p);y=-sin(t)*cos(p);z=-cos(t)
                v.append(ctr(x*w,y*d,z*h))
                if shade:cs.append(shade(x,y,z))
        v.extend([ctr(0,0,-h),ctr(0,0,h)])
        if shade:cs.extend([shade(0,0,-1),shade(0,0,1)])
        f=faces(ny-1,nx)
        f+=[(len(v)-2,(j+1)%nx,j) for j in range(nx)]
        f+=[(len(v)-1,(ny-2)*nx+j,(ny-2)*nx+(j+1)%nx) for j in range(nx)]
        return v,f,cs if shade else (rgb if rgb is not None else tuple(mats[mat].diffuse_color[:3]))
    a.piece(mat,geo,keys)
