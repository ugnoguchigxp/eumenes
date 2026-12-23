"""Capture the authored forms in Cockpit.blend, in local space for each mechanism.
Run in Blender, with the original Cockpit.blend read-only. No changes are saved in Blender."""
from pathlib import Path
import bpy, math, json
from mathutils import Vector
from collections import Counter

ROOT=Path(__file__).resolve().parents[1]
scene=bpy.context.scene
scene.frame_set(1)
groups=set('Canopy Seat Deck Console Uprights Column Helm Confirm1 Confirm2 PanelKey1 PanelKey2 OrbitTrace OverheadTrace'.split())
counts=Counter()
elements=[]
# Preserve the fillets that carry a highlight at the viewing distance. Keep flat plate edges elsewhere.
rounded=set('''Moving wishbone|Hood flank|Upper cheek|Arch shoulder|Vault|Canopy tile|Interior pad|Composite backing|Enamel spine|Side bolsters|Arm rest cushion|Arm rest shell|Kidney bolster|Cushion bolster|Amber paddle|Key skirt|Dashboard rim|Swept guard|Outrigger|Hinge block|Seat rail|Instrument surround|Auxiliary shroud|Instrument bay|Avionic cell|Armored footplate|Side nacelle|Enamel arch|Bridge'''.split('|'))
remove=set('''Countersink|Steel bolt|Hex socket|Grip knurl|Heel tread|Tread channel|Deck join|Stitched welt|Piping highlight|Spine seam|Vane|Graduation|Index mark|Light surround|Annunciator inset|Dial mark|Kick panel|Inner bead|Brow vent|Cabin vent|Side slot'''.split('|'))
def kind(o):return o.name.split('.')[0]
def is_kept(o):
    label=kind(o)
    if label in remove:return False
    if label=='Trim':return int(o.data.materials[0].name[:2]) in (4,8)
    return True

objects=[o for o in scene.objects if o.type=='MESH' and is_kept(o)]
for o in objects:
    if kind(o) in rounded:
        for m in o.modifiers:
            if m.type=='BEVEL':m.segments=2 if kind(o)=='Canopy tile' else 1
bpy.context.view_layer.update()
deps=bpy.context.evaluated_depsgraph_get()

def part(ob,verts,tris,color=None):
    if not tris:return
    parent=ob.parent
    while parent.name not in groups: parent=parent.parent
    mat=parent.matrix_world.inverted() @ ob.matrix_world
    def to_gl(p):
        x,y,z=mat @ Vector(p)
        return [round(v*1000,4) for v in (x,z,-y)]
    pts=[to_gl(p) for p in verts]
    c=int(ob.data.materials[0].name[:2]) if color is None else color
    elements.append([parent.name,c,pts,[k for t in tris for k in t]])
    counts[kind(ob)]+=len(pts)

def faces(ob,me):
    me.calc_loop_triangles()
    part(ob,[v.co for v in me.vertices],[list(t.vertices) for t in me.loop_triangles])

def cushion(ob):
    # Keep the actual outline at the seated height and the curved rim.
    me=ob.data
    nx,ny=8,6
    pts=[]; triangles=[]
    for j in range(ny+1):
        for i in range(nx+1):
            p=me.vertices[round(j*100/ny)*105+round(i*104/nx)].co.copy()
            p.z=min(p.z,-.003)
            pts.append(p)
            if i*j:
                k=len(pts)-1
                triangles.extend([[k-nx-2,k-nx-1,k],[k-nx-2,k,k-1]])
    rim=([i for i in range(nx)]+[nx+j*(nx+1) for j in range(ny)]
         +[ny*(nx+1)+i for i in range(nx,0,-1)]+[j*(nx+1) for j in range(ny,0,-1)])
    edge=[pts[i] for i in rim]
    d=-.137 if kind(ob)=='Quilted seat' else -.094
    for f,h in [(1.015,.45),(.96,.99)]:
        prev=rim
        rim=[]
        for p in edge:
            rim.append(len(pts));pts.append((p.x*f,p.y*f,d*h))
        for i,q in enumerate(rim):
            triangles.extend(((prev[i-1],rim[i-1],q),(prev[i-1],q,prev[i])))
    for i in range(2,len(rim)):triangles.append([rim[0],rim[i],rim[i-1]])
    part(ob,pts,triangles)

def cylinder(ob,n,face=False):
    # Reuse the two cap planes instead of a beveled cylinder.
    v=ob.data.vertices
    two=len(v)//2
    pick=[round(i*two/n) for i in range(n)]
    verts=[v[i+k].co.copy() for k in (0,two) for i in pick]
    tris=[]
    for i in range(1,n-1):
        if not face:tris.append([0,i+1,i])
        tris.append([n,n+i,n+i+1])
    if not face:
        for i in range(n):
            j=(i+1)%n
            tris.extend([[i,j,j+n],[i,j+n,i+n]])
    if kind(ob)=='Trim':
        # Bridge the mounting collar and the spindle with the two visible dial parts.
        brass=int(ob.data.materials[0].name[:2])==8
        for k in range(n):verts[k].z=.005 if brass else .016
    if (verts[1]-verts[0]).cross(verts[2]-verts[0]).dot(verts[n]-verts[0])<0:
        tris=[t[::-1] for t in tris]
    if face:
        verts=verts[n:]
        tris=[[k-n for k in t] for t in tris]
    part(ob,verts,tris)

def lines(ob):
    # The old emitting tubes were only millimetres wide. Keep their exact paths on the glass.
    v=ob.data.vertices
    n=len(v)//5
    closed=n==56
    pts=[sum((v[i+j].co for j in range(5)),Vector())*.2 for i in range(0,len(v),5)]
    r=(pts[0]-v[0].co).length
    if n==2 and (pts[1]-pts[0]).length<.006:return
    if closed:
        step=4 if max(p.x for p in pts)-min(p.x for p in pts)<.15 else 2
        pts=pts[::step]
    corners=[]; tris=[]
    for i,p in enumerate(pts):
        a=pts[i-1] if closed or i else p
        b=pts[(i+1)%len(pts)] if closed or i+1<len(pts) else p
        d=(b-a).normalized()
        width=Vector((-d.y,d.x,0))*max(r*1.16,.001)
        corners+=[p-width,p+width]
        if i or closed:
            u=((i-1)%len(pts))*2
            k=i*2
            tris.extend([[u,k,k+1],[u,k+1,u+1]])
    part(ob,corners,tris)

def yoke(ob):
    v=ob.data.vertices
    points=[v[i*24+j].co.copy() for i in [0,1,4,6,8,11,12] for j in range(0,24,3)]
    tris=[]
    for k in range(0,len(points)-8,8):
        for i in range(8):
            j=(i+1)%8
            tris.extend(((k+i,k+j,k+8+j),(k+i,k+8+j,k+8+i)))
    part(ob,points,tris)

if __name__=='__main__':
    for o in objects:
        label=kind(o)
        if label=='Phosphor':lines(o)
        elif label in ('Diamond lumbar','Quilted seat'):cushion(o)
        elif label in ('Beacon','Traveller'):cylinder(o,8,True)
        elif label=='Yoke':yoke(o)
        elif label in ('Trim','Handgrip','Seat tilt hinge','Actuator','Encoder','Hub','Bearing','Arm sleeve','Release','Powered hub','Telescopic shaft','Travel band'):
            sides={'Trim':6,'Handgrip':10,'Release':8,'Actuator':16,'Encoder':8,'Travel band':8,'Powered hub':12}.get(label,12)
            cylinder(o,sides)
        elif label=='Reflector groove':
            part(o,[v.co for v in o.data.vertices[:4]],[[0,2,1],[0,3,2]])
        elif label in rounded:faces(o,o.evaluated_get(deps).data)
        else:faces(o,o.data)
    print('Raw vertices by feature:',counts.most_common(38))
    print('Parts',len(elements),'positions',sum(counts.values()),'triangles',sum(len(x[3])//3 for x in elements))
    (ROOT/'work/compact.json').write_text(json.dumps(elements,separators=(',',':')))
