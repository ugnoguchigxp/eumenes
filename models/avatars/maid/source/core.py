"""AI Maid-san, native Blender construction tools.
Working coordinates (x, d, h) in drawing px. x is relative to 321, d is
the side-view abscissa, h is the row. No drawing is mapped onto a mesh.
"""
import os, sys, math, bpy, mathutils, bmesh, random, time
import numpy as np
from math import pi, sin, cos, atan2, exp, sqrt, copysign, acos, tan, log
from mathutils import Vector, Matrix
from pathlib import Path
ROOT=Path(__file__).resolve().parent
OUT=ROOT.parent
WORK=Path(os.getenv('W',OUT/'work'))
WORK.mkdir(exist_ok=True,parents=True)
S=1.62/1012.5
GROUND=1016.0
D0=768
HI=os.environ.get('DETAIL','1')=='2'
FAST=os.environ.get('DETAIL','1')=='0'
FINAL=os.environ.get('FINAL')=='1'
rng=random.Random(2088)
mats={}
groups={}
parts=[]
act=None
top=None
def start():
    global top
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.name='AI Maid-san'
    scene.unit_settings.system='METRIC'
    scene.unit_settings.length_unit='CENTIMETERS'
    scene.unit_settings.scale_length=1
    top=group('AI Maid-san',None)
    top['Design']='Three-view reconstruction / front, left profile, back'
    top['Units']='metres / upright figure'
    return scene

def group(name, parent=True):
    global act
    if name not in groups:
        g=bpy.data.collections.new(name)
        (top if parent==True else parent if parent else bpy.context.scene.collection).children.link(g)
        groups[name]=g
    act=groups[name]
    return act
def place(o):
    act.objects.link(o); parts.append(o)
    return o
def world(pt):
    return (pt[0]*S,(pt[1]-D0)*S,(GROUND-pt[2])*S)
def px(pt):
    return (pt[0]/S,pt[1]/S+D0,GROUND-pt[2]/S)
def mix(a,b,t):return a+(b-a)*t
def clamp(x,a=0.,b=1.):return min(b,max(a,x))
def ease(a,b,x):
    t=clamp((x-a)/(b-a))
    return t*t*(3-2*t)
def powr(x,k):return copysign(abs(x)**k,x)
def ga(x,s=1.):return exp(-(x/s)**2)
def a_ga(a,c,w):return ga((a-c+pi)%(2*pi)-pi,w)
def fr(n):return [i/n for i in range(n+1)]
def seq(a,b,n):return [a+(b-a)*t for t in fr(n)]
def lin(knots,v):
    if v<=knots[0][0]:return knots[0][1]
    for (a,x),(b,y) in zip(knots,knots[1:]):
        if v<=b:return mix(x,y,(v-a)/(b-a))
    return knots[-1][1]
def pchip(d):
    """Fast scalar/vector cubic hermite with monotonic derivatives along each axis."""
    from bisect import bisect_right
    xx=[r[0] for r in d]; ys=[tuple(row[1:]) for row in d]
    assert all(i<j for i,j in zip(xx,xx[1:])),d
    ds=[[(z-y)/(k-i) for y,z in zip(v,w)] for v,w,i,k in zip(ys,ys[1:],xx,xx[1:])]
    tang=[ds[0]]+[[0. if a*b<=0 else 2*a*b/(a+b) for a,b in zip(u,v)] for u,v in zip(ds,ds[1:])]+[ds[-1]]
    def at(x):
        if x<=xx[0]:ret=ys[0]
        elif x>=xx[-1]:ret=ys[-1]
        else:
            i=bisect_right(xx,x)-1
            h=xx[i+1]-xx[i]
            u=(x-xx[i])/h
            w=u*u*(3-2*u)
            a,b=h*u*(1-u)**2,-h*(1-u)*u*u
            ret=tuple(y+(z-y)*w+a*m+b*n for y,z,m,n in zip(ys[i],ys[i+1],tang[i],tang[i+1]))
        return ret[0] if len(ret)==1 else ret
    return at

def sample(points,n=6,closed=False):
    """Catmull Rom; returns list of points, interpolates all keys."""
    p=np.asarray(points,dtype=float)
    if closed: q=np.concatenate((p[-1:],p,p[:2]),axis=0)
    else: q=np.vstack([2*p[0]-p[1],p,2*p[-1]-p[-2]])
    a,b,c,d=[q[i:len(q)-3+i,None,:] for i in range(4)]
    t=np.linspace(0,1,n,endpoint=False)[None,:,None]
    v=b+.5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*b-a-3*c+d)))
    v=v.reshape((-1,p.shape[-1]))
    if not closed:v=np.vstack([v,p[-1]])
    return v.tolist()
def lerp3(a,b,t):return tuple(mix(i,j,t) for i,j in zip(a,b))
def add(a,b):return tuple(i+j for i,j in zip(a,b))
def scale(a,k):return tuple(i*k for i in a)
def vecunit(a):return Vector(a).normalized()

def make(name,v,f,mat,*,flip=False,smooth=True,orient=False,sub=0,solid=0,bev=0,colors=None,uv=None,matindices=None,lining=None):
    """Store centred mesh vertices. Live cloth thickness, bevel, subdivision."""
    if len(v)==0:raise RuntimeError('empty '+name)
    if lining:
        # A second, independently shaped skin avoids self-crossing at tight
        # folds, where a simple normal offset fails. Sew exposed borders.
        orig=list(v);nv=len(orig)
        inner=[lining(*p) for p in orig] if callable(lining) else list(lining)
        assert len(inner)==nv
        v=orig+inner
        links={}
        for poly in f:
            for i,j in zip(poly,(*poly[1:],poly[0])):
                if (j,i) in links:del links[(j,i)]
                else: links[(i,j)]=1
        f=f+[tuple(k+nv for k in reversed(poly)) for poly in f]
        rim={};baseuv=uv
        if uv is not None:uv=uv+uv
        if colors is not None:
            colors=list(colors)
            colors=colors+colors
        for i,j in links:
            for k in (i,j):
                if k not in rim:
                    rim[k]=[k,len(v),len(v)+1,k+nv]
                    v.extend([lerp3(orig[k],inner[k],.19),lerp3(orig[k],inner[k],.81)])
                    if uv is not None:uv.extend([baseuv[k],baseuv[k]])
                    if colors is not None:colors.extend([colors[k],colors[k]])
            for t in range(3):f.append((rim[j][t],rim[i][t],rim[i][t+1],rim[j][t+1]))
        solid=0;bev=0
    coord=np.asarray(v,dtype=np.float64).reshape((-1,3))
    center=(coord.min(0)+coord.max(0))*.5
    origin=world(center)
    pts=(coord-center)*[S,S,-S]
    data=bpy.data.meshes.new(name)
    if flip:f=[tuple(reversed(x)) for x in f]
    data.from_pydata(pts.tolist(),[],f)
    data.update()
    if orient:
        bm=bmesh.new()
        bm.from_mesh(data);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(data);bm.free()
    if type(mat)==str:mat=[mat]
    for m in mat:data.materials.append(mats[m] if isinstance(m,str) else m)
    if matindices is not None:data.polygons.foreach_set('material_index',np.array(matindices,dtype=np.int32))
    if smooth:data.polygons.foreach_set('use_smooth',np.ones(len(data.polygons),dtype=np.bool_))
    if colors is not None:
        col=data.color_attributes.new(name='Tint',domain='POINT',type='FLOAT_COLOR')
        c=np.asarray(colors,dtype=np.float32).reshape(len(pts),-1)
        if c.shape[1]==3:c=np.hstack([c,np.ones((len(c),1),dtype=np.float32)])
        col.data.foreach_set('color',c.ravel())
    if uv is not None:
        layer=data.uv_layers.new(name='UVMap')
        vind=np.empty(len(data.loops),dtype=np.int32)
        data.loops.foreach_get('vertex_index',vind)
        layer.data.foreach_set('uv',np.asarray(uv,dtype='f').reshape(-1,2)[vind].ravel())
    o=place(bpy.data.objects.new(name,data));o.location=origin
    if sub:
        m=o.modifiers.new('Soft form','SUBSURF');m.levels=min(1,sub);m.render_levels=sub;m.show_only_control_edges=True
    if solid:
        m=o.modifiers.new('Lining & cut edge','SOLIDIFY');m.offset=-1.0;m.thickness=solid*S;m.use_even_offset=False
    if bev:
        m=o.modifiers.new('Softened edge','BEVEL');m.width=bev*S;m.segments=3;m.limit_method='ANGLE';m.angle_limit=.68
    return o
def faces(r,n,closed=True,caps=False,loop=False):
    fs=[(i*n+j,i*n+(j+1)%n,((i+1)%r)*n+(j+1)%n,((i+1)%r)*n+j)
        for i in range(r if loop else r-1) for j in range(n if closed else n-1)]
    if caps:
        fs.extend([tuple(range(n))[::-1],tuple(range((r-1)*n,r*n))])
    return fs
def grid(name,rows,mat,closed=True,caps=False,loop=False,**kw):
    r=len(rows);n=len(rows[0])
    assert all(len(row)==n for row in rows),name
    return make(name,[p for row in rows for p in row],faces(r,n,closed,caps,loop),mat,**kw)
def ball(name,center,rad,mat,n=32,m=18,rot=None,deform=None,**kw):
    # local ordinates x,d,h with positive h down
    if type(rad) in (int,float):rad=(rad,)*3
    rows=[];dirs=[(sin(2*pi*j/n),-cos(2*pi*j/n)) for j in range(n)]
    for i in range(1,m):
        a=pi*i/m; w=sin(a);row=[]
        for x,y in dirs:
            v=(rad[0]*w*x,rad[1]*w*y,-rad[2]*cos(a))
            if rot is not None:v=rot@Vector(v)
            row.append(add(center,v))
        rows.append(row)
    v=[p for l in rows for p in l]
    for k in [-1,1]:
        z=Vector((0,0,k*rad[2]))
        v.append(add(center,rot@z if rot is not None else z))
    f=faces(m-1,n)
    f+=[(len(v)-2,(j+1)%n,j) for j in range(n)]
    f+=[(len(v)-1,(m-2)*n+j,(m-2)*n+(j+1)%n) for j in range(n)]
    if deform:v=[deform(*p) for p in v]
    return make(name,v,f,mat,flip=True,**kw)
def disklathe(name,origin,normal,profile,mat,n=44,**kw):
    u=vecunit(normal);b=u.orthogonal().normalized();a=b.cross(u)
    rows=[[Vector(origin)+u*z+(a*cos(2*pi*j/n)+b*sin(2*pi*j/n))*r for j in range(n)] for z,r in profile]
    return grid(name,rows,mat,caps=True,orient=True,**kw)
def tubegeo(v,f,points,radii,sides=8,closed=False,flat=1.,guide=None,cap=True):
    count=len(points); off=len(v)
    p=[Vector(i) for i in points]
    if type(radii) in (int,float):radii=[radii]*count
    n=None
    for i,c in enumerate(p):
        t=(p[(i+1)%count if closed else min(count-1,i+1)]-p[i-1 if i or closed else 0]).normalized()
        if guide is not None:
            g=guide if type(guide[0]) in (float,int) else guide[i]
            nn=Vector(g);n=(nn-t*nn.dot(t)).normalized()
        if n is None or n.length<.001:n=t.orthogonal().normalized()
        n=(n-t*n.dot(t)).normalized()
        b=t.cross(n);s=radii[i]
        for j in range(sides):
            a=2*pi*j/sides
            v.append(tuple(c+n*(flat*s*cos(a))+b*(s*sin(a))))
    f.extend(tuple(off+i for i in reversed(q)) for q in faces(count,sides,True,cap and not closed,closed))
def pipe(name,points,r,mat,*,res=0,sides=8,closed=False,guide=None,flat=1.,**kw):
    if res:
        if type(r) not in (int,float):
            sp=sample([(*p,w) for p,w in zip(points,r)],res,closed);points=[k[:3] for k in sp];r=[max(k[3],.001) for k in sp]
        else: points=sample(points,res,closed)
    v=[];f=[]
    tubegeo(v,f,points,r,sides,closed,flat,guide)
    return make(name,v,f,mat,**kw)
class Pipes:
    def __init__(self):self.v=[];self.f=[]
    def add(self,points,r,sides=6,closed=False,**kw):
        tubegeo(self.v,self.f,points,r,sides,closed,**kw)
    def finish(self,name,mat,**kw):
        if self.v:return make(name,self.v,self.f,mat,**kw)
def rounded_rect(x0,y0,x1,y1,r,n):
    return [(x+r*cos(b+pi*.5*t),y+r*sin(b+pi*.5*t))
            for x,y,b in [(x1-r,y0+r,-pi*.5),(x1-r,y1-r,0),(x0+r,y1-r,pi*.5),(x0+r,y0+r,pi)] for t in fr(n)]
def suffix(s):return '.L' if s>0 else '.R'
def trace_memory(text):
    print('  >>>',text,' ',len(parts),'objects',sum(len(x.data.vertices) for x in parts if x.type=='MESH'),'control points',flush=True)
def color(c):
    if isinstance(c,str):
        c=c.removeprefix('#')
        c=[int(c[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for v in c[:3])
def rgba(c):return (*color(c),1.)

def tinted(base,k=1):
    return tuple(v*k for v in (color(base) if isinstance(base,str) else base))
def cblend(a,b,t):
    if isinstance(a,str):a=color(a)
    if isinstance(b,str):b=color(b)
    return lerp3(a,b,clamp(t))
def columns(rows):return [p for line in rows for p in line]
def splinepath(ctrl,n=6):
    return [tuple(v) for v in sample(ctrl,n)]
def string(name,ctrl,mat,r=.22,n=6,sides=7,**kw):
    points=sample(ctrl,n)
    radius=[max(.008,p[3]) for p in points] if len(ctrl[0])==4 else r
    return pipe(name,[p[:3] for p in points],radius,mat,sides=sides,**kw)
def hmesh(name,stack,mat,*,n=64,expn=1,f=None,cf=None,sub=1,**kw):
    """Section layout h,cx,cd,rx,rd plus user's profile data."""
    rows=[];colors=[]; angles=[j*2*pi/n for j in range(n)]
    for k,p in enumerate(stack):
        h,x,d,w,b=p[:5]
        row=[]
        for a in angles:
            pt=(x+w*powr(sin(a),expn), d-b*powr(cos(a),expn),h)
            if f:pt=f(a,pt,p,k)
            row.append(pt)
            if cf:colors.append(cf(a,pt,p,k))
        rows.append(row)
    return grid(name,rows,mat,caps=True,flip=True,sub=sub,colors=colors or None,**kw)
def prof(dat,step=2):
    field=pchip(dat)
    return [(t,*field(t)) for a,b in zip(dat,dat[1:]) for t in seq(a[0],b[0],max(1,round((b[0]-a[0])/step)))[:-1]]+[dat[-1]]
def edge_path(name,pts,mat,r=.24,fade=0,**kw):
    if fade:
        r=[r*(.04+.96*min(1,sin(pi*i/(len(pts)-1))**fade)) for i in range(len(pts))]
    return pipe(name,pts,r,mat,**kw)
def patch(name,fn,nu,nv,mat,*,twosided=.3,sub=1,paint=None,**kw):
    rows=[];colors=[]
    for v in fr(nv):
        row=[]
        for u in fr(nu):
            pt=fn(u,v)
            row.append(pt)
            if paint:colors.append(paint(u,v,pt))
        rows.append(row)
    return grid(name,rows,mat,closed=False,sub=sub,solid=twosided,colors=colors or None,**kw)
def rectfill(name,fn,nu,nv,mat,direction=1,**kw):
    """Patch on face of a cloth with explicit thickness in the depth direction."""
    return patch(name,fn,nu,nv,mat,lining=lambda x,d,h:(x,d+direction,h),orient=True,**kw)
