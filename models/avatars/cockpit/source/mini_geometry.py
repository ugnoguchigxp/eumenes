"""Fixed-view LOD generated from the same mechanism and panel coordinate systems."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from compact_geometry import *
from math import pi,sin,cos

keep=set('''Armored footplate|Non-slip floor|Seat riser|Cushion pan|Seat rail|Composite backing|Enamel spine|Rear cheek|Star facet|Life support|Cushion bolster|Kidney bolster|Side bolsters|Arm rest shell|Arm rest cushion|Side nacelle|Enamel arch|Forward bulkhead|Dashboard rim|Liner|Bridge|Side desk|Swept guard|Switch block|Key well|Etched bar|Key recess|Amber paddle|Touch marker|Instrument surround|Brow|Auxiliary shroud|Sun strip|Outrigger|Hinge block|Moving wishbone|Hood flank|Upper cheek|Arch shoulder|Vault|Canopy tile|Center badge|Interior pad|Reading lamp|Heat sink|Shoulder insert|Instrument bay|Avionic cell'''.split('|'))
def mk(ob,verts,tris,color):
    part(ob,[[k*.001 for k in p] for p in verts],tris,color)
def rect(ob,x,y,z,w,h,c):
    mk(ob,[(x+i*w/2,y+j*h/2,z) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],[(0,1,2),(2,3,0)],c)
def bar(ob,x1,y1,x2,y2,z,r,c):
    a=math.atan2(y2-y1,x2-x1)
    dx,dy=-sin(a)*r,cos(a)*r
    mk(ob,[(x1-dx,y1-dy,z),(x2-dx,y2-dy,z),(x2+dx,y2+dy,z),(x1+dx,y1+dy,z)],[(0,1,2),(0,2,3)],c)
def ring(ob,w,h,n,c,rad):
    pts=[]; indices=[]
    for i in range(n):
        a=2*pi*i/n
        for d in [-rad,rad]:pts.append(((w+d)*cos(a),(h+d)*sin(a),11))
        j=2*i;k=(j+2)%(n*2)
        indices.extend([(j,j+1,k),(j+1,k+1,k)])
    mk(ob,pts,indices,c)
def screen(o):
    f=o.parent;name=kind(f)
    w,h=(max(v.co[k] for v in o.data.vertices)*2000 for k in [0,1])
    x=f.location.x
    # Thin front glass inside the original frame. The equipment bay closes its back.
    # Closed rim joins the glass to the housing.
    x0,y0=w/2+7,h/2+7
    vs=[(s*x0,t*y0,z) for z in [-22,7] for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    fs=[(4,5,6),(4,6,7)]
    for i in range(4):
        j=(i+1)%4
        fs.extend([(i,j,j+4),(i,j+4,i+4)])
    mk(o,vs,fs,5)
    rect(o,0,0,8,w,h,15)
    if name=='PrimaryNavigation' or name=='BrowInstrument' and x<-.4:
        for i in [1,2,3]:
            ring(o,w*i*.137,h*i*.118,14,17 if i!=2 else 18,1.45)
        rect(o,0,0,12,14,11,16)
    elif name=='PortGlass' or name=='Approach' and x<0:
        ring(o,w*.33,h*.34,12,16,1.6)
        ring(o,w*.145,h*.34,10,17,1.5)
        for a in [-.13,.13]:rect(o,0,h*a,11,w*.62,3.2,17)
    elif name=='BrowInstrument' and abs(x)<.01:
        ring(o,h*.33,h*.33,14,17,1.5)
        rect(o,0,0,12,w*.82,3.1,16)
        for i in [-1,1]:rect(o,0,h*.13*i,12,w*.2,3,17)
        rect(o,0,0,13,16,6,19)
    elif name=='BrowInstrument' and abs(x)<.4 or name=='SideTelemetry' and x>0:
        for i in range(9):
            m=.057+.28*abs(cos(i*1.76))**3
            rect(o,w*(i-4)*.088,h*(m*.5-.067),11,4.6,m*h,16 if i%3==0 else 17)
        for j in [-1,0,1]:rect(o,j*w*.28,-h*.22,11,w*.19,3,17)
    else:
        ring(o,h*.344,h*.344,12,17,1.5)
        for d in [-.304,0,.304]:
            bar(o,-w*.41,-h*d,w*.41,h*d,11,1.6,16)
        rect(o,0,0,11,3.1,h*.81,17)
    if name in ['SideTelemetry','BrowInstrument','Approach']:
        for i in [-1,0,1]:
            rect(o,w*.31*i,-h*.5-34,3,14,14,8)
            rect(o,w*.29*i,h*.5+19,6,17,7,19)
    else:
        rect(o,0,h*.41,10,w*.53,2,18)

def lathe(o,axis,profile,n):
    p=[];tris=[]
    for i in range(n):
        for u,v,r,z in profile:
            x,y=u+r*cos(2*pi*i/n),v+r*sin(2*pi*i/n)
            p.append((z,x,y) if axis=='x' else (y,z,x) if axis=='y' else (x,y,z))
    for i in range(n):
        a=i*len(profile);b=((i+1)%n)*len(profile)
        for j in range(len(profile)-1):tris.extend([[a+j,b+j,b+j+1],[a+j,b+j+1,a+j+1]])
    for i in range(1,n-1):
        a=len(profile);j=a-1
        tris.extend([[0,a*(i+1),a*i],[j,j+a*i,j+a*(i+1)]])
    return p,tris
def spool(o,axis,u,v,r,l,h,c,n=8,cap=1):
    p,tris=lathe(o,axis,[(u,v,r,min(l,h)),(u,v,r*cap,max(l,h))],n)
    mk(o,p,tris,c)
def pad(o):
    w,h,d=(495,493,137) if kind(o)=='Quilted seat' else (440,472,94)
    corners=[(-.42,-.5),(.42,-.5),(.5,-.41),(.5,.41),(.42,.5),(-.42,.5),(-.5,.41),(-.5,-.41)]
    pts=[(w*x*f,h*y*f,z) for f,z in [(1,-d), (1,-.26*d),(.85,-6)] for x,y in corners]
    tris=[]
    for j in [0,8]:
        for k in range(8):
            a=j+k;b=j+(k+1)%8
            tris.extend([[a,b,b+8],[a,b+8,a+8]])
    for i in range(1,7):tris.extend([[0,i+1,i],[16,16+i,17+i]])
    mk(o,pts,tris,12)

for o in objects:
    tag=kind(o)
    if tag=='Bezel 3':screen(o)
    elif tag in ['Diamond lumbar','Quilted seat']:pad(o)
    elif tag=='Traveller':cylinder(o,6,True)
    elif tag=='Armed surround':
        verts=[p.co.copy() for p in o.data.vertices]
        for p in verts:p.z-=.009
        part(o,verts,[list(q.vertices) for q in o.data.loop_triangles])
    elif tag=='Canopy tile':
        p=[v.co for v in o.data.vertices]
        x=max(v.x for v in p)*1000
        a=[(-x+13,-46),(x-13,-46),(x,-32),(x,30),(x-14,46),(-x+14,46),(-x,30),(-x,-32)]
        verts=[(u,y,z) for y in [-307,307] for u,z in a]
        tris=[]
        for j in range(1,7):tris.extend([[0,j,j+1],[8,j+9,j+8]])
        for j in range(8):
            k=(j+1)%8
            tris.extend([[j,j+8,k],[j+8,k+8,k]])
        mk(o,verts,tris,int(o.data.materials[0].name[:2]))
    elif tag in keep:
        if tag=='Star facet' and o.parent.name!='Recline shell':continue
        if tag=='Key well':
            p=[v.co*1000 for v in o.data.vertices]
            rect(o,sum(v.x for v in p)/8,sum(v.y for v in p)/8,760,31,30,5)
        elif tag=='Etched bar':
            p=[v.co*1000 for v in o.data.vertices]
            rect(o,sum(v.x for v in p)/8,sum(v.y for v in p)/8,762,16,9,19)
        elif tag in ['Amber paddle','Arm rest cushion']:faces(o,o.evaluated_get(deps).data)
        else:faces(o,o.data)
    elif tag=='Yoke':
        v=o.data.vertices
        pts=[v[i*24+j].co.copy() for i in [0,1,6,11,12] for j in range(0,24,4)]
        tris=[]
        for k in range(0,len(pts)-6,6):
            for i in range(6):
                j=(i+1)%6
                tris.extend(((k+i,k+j,k+6+j),(k+i,k+6+j,k+6+i)))
        part(o,pts,tris)

def use(name):
    o=bpy.data.objects.new('_local',None)
    o.parent=bpy.data.objects[name]
    scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    return o
o=use('Column')
spool(o,'y',766,0,45,477,629,5,10,1.3)
o=use('Helm')
spool(o,'y',0,0,30,-3,262,3)
spool(o,'y',0,0,40,-52,47,8,10)
spool(o,'y',0,0,31,-57,-51,4)
for s in [-1,1]:
    spool(o,'z',s*149,0,10.5,32,145,6)
    spool(o,'z',s*149,0,14,143,157,9)
o=use('Seat')
for s in [-1,1]:
    spool(o,'x',-152,470,66,s*239,s*301,4,10)
    spool(o,'x',-152,470,41,s*301,s*326,8)
o=use('Uprights')
for s in [-1,1]:
    spool(o,'x',520,804,99,s*669,s*766,4,12)
    spool(o,'x',520,804,64,s*765,s*804,8,10)
    spool(o,'x',520,804,41,s*804,s*813,5,10)
o=use('Console')
for i,x in enumerate([325,392]):
    rect(o,x,490,759,25,9,16)
    m=use('PanelKey'+str(i+1))
    rect(m,0,59,-10,29,11,4)
print('Counts:',counts.most_common(16))
print('Raw vertices:',sum(counts.values()))
(ROOT/'work/mini.json').write_text(json.dumps(elements,separators=(',',':')))
