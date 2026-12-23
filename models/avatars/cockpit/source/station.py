"""Build the star console in millimetres. +Y faces the windscreen, +X is pilot right."""
import bpy
import bmesh
import math
from math import cos, sin, pi, radians as deg
from mathutils import Vector, Matrix
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.render.fps = 24
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.world = bpy.data.worlds.new("Studio")
scene.world.color = (.21, .24, .30)
scene.render.resolution_x = 1600
scene.render.resolution_y = 1050
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.film_transparent = True

def paint(name, hex_value, metal=0., rough=.41, glow=0.):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    rgb = [int(hex_value[i:i+2],16)/255 for i in (0,2,4)]
    color = [((v+.055)/1.055)**2.4 for v in rgb] + [1]
    mat.diffuse_color = color
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color',color),('Roughness',rough),('Metallic',metal)]:
        bsdf.inputs[key].default_value = value
    if glow:
        bsdf.inputs['Emission Color'].default_value = color
        bsdf.inputs['Emission Strength'].default_value = glow
    return mat

ivory=paint('01 • Ceramic ivory','E9D8C4', .19,.3)
bone=paint('02 • Champagne edges','F8EAD6',.23,.27)
sand=paint('03 • Warm anodized','AF9781',.57,.36)
night=paint('04 • Indigo alloy','303B50',.39,.42)
slate=paint('05 • Satin titanium','536275',.49,.36)
rubber=paint('06 • Carbon grip','131D2B',.16,.57)
gap=paint('07 • Recess','080E19',.12,.52)
brass=paint('08 • Honey brass','E7A54A',.69,.24)
gold=paint('09 • Star highlight','FFDF90',.55,.24)
bronze=paint('10 • Star lowlight','A95E26',.65,.3)
leather=paint('11 • Ocean leather','195054',.02,.47)
tuft=paint('12 • Pine inserts','236361',.02,.44)
piping=paint('13 • Petrol seams','0B343D',.02,.6)
saddle=paint('14 • Welt thread','548D87',.05,.5)
glass=paint('15 • Midnight glass','032632',.08,.49,.36)
liquid=paint('16 • Atlas cyan','5DF5FF',.08,.28,1.75)
teal=paint('17 • Map lines','1FB3BD',.17,.3,.83)
haze=paint('18 • Phosphor','156173',.08,.32,.52)
amber=paint('19 • Amber','FF9D19',.16,.29,.74)
signal=paint('20 • Warm white','FFE490',.1,.23,2.2)
red=paint('21 • Oxide','B74218',.24,.39)

def collection(name):
    c=bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

def empty(name, at=(0,0,0), rotation=(0,0,0), parent=None):
    o=bpy.data.objects.new(name,None)
    group.objects.link(o)
    o.empty_display_size=.027
    o.location=Vector(at)*.001
    o.rotation_euler=tuple(deg(a) for a in rotation)
    o.parent=parent
    return o

group=collection("01  |  Flight deck")
base=empty('Cockpit',rotation=(0,0,180))
deck=empty('Deck',parent=base)
anchor=deck
# In the exported glTF, both model origins sit at the foot of the chair, +Z forward.
def mesh(name, points, faces, mat, bevel=0, parent=None, smooth=False, segments=3):
    me=bpy.data.meshes.new(name)
    me.from_pydata([tuple(v*.001 for v in xyz) for xyz in points],[],faces)
    me.materials.append(mat)
    bm=bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(me)
    bm.free()
    me.update()
    ob=bpy.data.objects.new(name,me)
    group.objects.link(ob)
    ob.parent=parent or anchor
    if smooth or bevel:
        for f in me.polygons: f.use_smooth=True
    if bevel:
        mod=ob.modifiers.new('Roundover','BEVEL')
        mod.width=bevel*.001
        mod.segments=segments
        mod.harden_normals=True
        mod.angle_limit=deg(22)
        normal=ob.modifiers.new('Face weighting','WEIGHTED_NORMAL')
        normal.keep_sharp=True
        normal.weight=65
    return ob

def extrude(name, shape, lo, hi, mat, bevel=0, axis='z', parent=None, segments=3):
    def xyz(x,y,h):
        if axis=='z': return (x,y,h)
        if axis=='x': return (h,x,y)
        return (x,h,y)
    n=len(shape)
    vs=[xyz(x,y,h) for h in (lo,hi) for x,y in shape]
    fs=[tuple(reversed(range(n))),tuple(range(n,2*n))]
    fs += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    return mesh(name,vs,fs,mat,bevel,parent,segments=segments)

def box(name, at, size, mat, bevel=0, parent=None, segments=3):
    x,y,z=at
    u,v,h=[s*.5 for s in size]
    return extrude(name,[(x-u,y-v),(x+u,y-v),(x+u,y+v),(x-u,y+v)],z-h,z+h,mat,bevel,parent=parent,segments=segments)

def disk(name,at,r,h,mat,axis='z',bevel=0,parent=None,sides=32):
    i={'x':0,'y':1,'z':2}[axis]
    a,b=[at[j] for j in range(3) if j!=i]
    coords=[(a+r*cos(2*pi*j/sides),b+r*sin(2*pi*j/sides)) for j in range(sides)]
    return extrude(name,coords,at[i]-.5*h,at[i]+.5*h,mat,bevel,axis,parent,segments=2)

def tube(name,path,r,mat,parent=None,closed=False,sides=8):
    v=[Vector(p) for p in path]
    n=len(v)
    pts=[]
    normal=None
    for j,q in enumerate(v):
        prev=v[j-1] if j or closed else q
        nxt=v[(j+1)%n] if j<n-1 or closed else q
        direction=(nxt-prev).normalized()
        if normal is None: normal=direction.orthogonal()
        normal=(normal-direction*direction.dot(normal)).normalized()
        bi=direction.cross(normal)
        for k in range(sides):
            a=2*pi*k/sides
            pts.append(q+(normal*cos(a)+bi*sin(a))*r)
    def idx(j,k): return (j%n)*sides+k%sides
    faces=[(idx(j,k),idx(j,k+1),idx(j+1,k+1),idx(j+1,k)) for j in range(n if closed else n-1) for k in range(sides)]
    if not closed: faces += [tuple(reversed(range(sides))),tuple(range((n-1)*sides,n*sides))]
    return mesh(name,pts,faces,mat,parent=parent,smooth=True)

def corner(w,h,c,x=0,y=0):
    a=w*.5
    b=h*.5
    return [(x+i,y+j) for i,j in [(-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c),(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c)]]

def screw(pos,axis='z',side=1,r=7,parent=None):
    origin=Vector(pos)
    norm=Vector((axis=='x',axis=='y',axis=='z'))*side
    disk('Countersink',origin,r,2.2,rubber,axis,.45,parent,16)
    disk('Steel bolt',origin+norm*1.2,r*.76,2.1,sand,axis,.45,parent,14)
    disk('Hex socket',origin+norm*2.3,r*.4,.65,gap,axis,0,parent,6)

def star(y,z,scale,parent=None):
    shape=[(sin(i*pi/4)*r*scale,z+cos(i*pi/4)*r*scale) for i,r in enumerate([1,.3,1,.3,1,.3,1,.3])]
    extrude('Inlaid compass',shape,y-2,y+2,bronze,.8,'y',parent)
    for i,(x,h) in enumerate(shape):
        x2,h2=shape[(i+1)%len(shape)]
        mesh('Star facet',[(x,y-2,h),(x2,y-2,h2),(0,y-13,z),(0,y+1,z)],
             [(0,1,2),(0,3,1),(1,3,2),(0,2,3)],[gold,brass,bronze,brass][i%4],parent=parent)

# Footplate, air returns and removable inspection panels.
def perimeter(d):
    return [(s*x,y) for s,profile in [(1,[(373+d,-325-d),(431+d,-300-d),(535+d,-119),(535+d,380),(552+d,727),(412+d,921+d)]),(-1,[(412+d,921+d),(552+d,727),(535+d,380),(535+d,-119),(431+d,-300-d),(373+d,-325-d)])] for x,y in profile]
extrude('Isolation pad',perimeter(17),0,23,rubber,9)
extrude('Armored footplate',perimeter(19),16,84,ivory,13)
extrude('Dark gasket',perimeter(-19),82,86,gap,1.5)
extrude('Non-slip floor',perimeter(-22),85,87.8,night,1.2)
for s in (-1,1):
    for x,y in [(375,-315),(527,-75),(523,221),(527,485),(424,868)]:
        screw((s*x,y,84),r=8)
    for y in [70,351,758]:
        box('Deck join',(s*519,y,82),(64,3,4),sand,1)
    for x in [25,178,396]:
        box('Tread channel',(s*x,537,87.9),(3,464,1.1),rubber,.4)
    for y in range(393,688,33):
        box('Heel tread',(s*93,y,87.4),(119,6,.7),slate,.25)
    for x in [284]:
        shape=[(s*(x+u),v) for u,v in [(-78,17),(78,17),(57,64),(-57,64)]]
        extrude('Ram air shroud',shape,-347,-323,night,4,'y')
        box('Intake depth',(s*x,-347,37),(106,2,29),gap,.8)
        for j in range(-4,5):box('Vane',(s*x+11*j,-349,37),(3,4,24),slate,1)

group=collection("02  |  Bucket seat")
seat=empty('Seat',parent=base)
anchor=seat
extrude('Swivel foot',corner(454,566,66,0,22),88,160,rubber,16)
extrude('Seat riser',corner(493,570,66,0,20),114,232,night,20)
extrude('Base trim',corner(478,557,56,0,21),222,243,slate,7)
extrude('Cushion pan',corner(540,525,64,0,82),236,350,rubber,26)
for s in (-1,1):
    profile=[(-195,492),(-160,521),(-108,507),(-37,369),(272,369),(316,329),(287,276),(-90,276),(-210,411)]
    extrude('Seat rail',profile,s*236,s*282,ivory,13,'x')
    extrude('Rail latch',[(-125,115),(149,115),(129,196),(-106,196)],s*241,s*251,sand,5,'x')
    for y in [-78,103]:screw((s*252,y,155),'x',s,9)
    for y in [17,238]:screw((s*282,y,315),'x',s,10)
    for x,r,d,c in [(258,71,59,night),(289,62,31,ivory),(306,49,14,slate),(318,40,13,brass),(326,34,4,gold)]:
        disk('Seat tilt hinge',(s*x,-152,470),r,d,c,'x',min(d*.35,5),sides=36)
    screw((s*329,-152,470),'x',s,9)
    for i in range(6):
        a=i*pi/3
        screw((s*305,-152+55*cos(a),470+55*sin(a)),'x',s,4.5)
back=empty('Recline shell',(0,-210,312),(2,0,0),seat)
outline=[(-155,-45),(155,-45),(234,126),(266,223),(204,468),(177,494),(-177,494),(-204,468),(-266,223),(-234,126)]
extrude('Composite backing',outline,-44,53,night,24,'y',back,5)
shell=[(-137,-21),(137,-21),(222,118),(260,233),(203,466),(172,492),(-172,492),(-203,466),(-260,233),(-222,118)]
extrude('Enamel spine',shell,-65,-14,ivory,19,'y',back,5)
for s in (-1,1):
    wing=[(s*x,z) for x,z in [(101,32),(166,25),(273,215),(244,305),(193,284),(119,174)]]
    extrude('Rear cheek',wing,-72,-8,bone,9,'y',back)
    for x,z in [(183,121),(221,228),(155,440),(184,324),(91,178)]:screw((s*x,-72 if z in [121,228] else -65,z),'y',-1,8,back)
tube('Spine seam',[(-193,-65,284),(-108,-65,166),(108,-65,166),(193,-65,284)],1.25,sand,back)
star(-66,345,58,back)
extrude('Life support',corner(245,151,24,0,38),-81,7,night,9,'y',back)
box('Extractor',(0,-82,45),(172,9,89),gap,4,back)
for z in range(12,90,17):box('Vent lip',(0,-90,z),(164,14,6),slate,2.6,back)
box('Floor pivot',(0,-284,190),(296,97,205),night,23)
for s in (-1,1):
    screw((s*119,-332,152),'y',-1,8)
    box('Latch',(s*57,-333,147),(26,20,69),sand,4)
disk('Release',(0,-340,150),11,151,slate,'x',2)

# The padding is a continuous, stitched diamond relief. Corners are rounded in plan as well as profile.
def cushion(label,width,height,depth,parent,pitch):
    a,b=width/2,height/2
    nx,ny=104,100
    def point(u,v,edge=0):
        x=u*a*(1-.103*abs(v)**7)
        y=v*b*(1-.104*abs(u)**7)
        d=max(abs(u),abs(v))
        w=(u*u)**6+(v*v)**6
        body= - min(w,1.35)*depth*.26
        j=(x+y)/pitch
        k=(x-y)/pitch
        relief=abs(sin(pi*j)*sin(pi*k))**.52
        h=body-6.5*(1-relief)-edge
        return (x,y,h)
    pts=[point(i*2/nx-1,j*2/ny-1) for j in range(ny+1) for i in range(nx+1)]
    def index(i,j):return i+j*(nx+1)
    fs=[(index(i,j),index(i+1,j),index(i+1,j+1),index(i,j+1)) for j in range(ny) for i in range(nx)]
    border=[index(i,0) for i in range(nx)]+[index(nx,j) for j in range(ny)]+[index(i,ny) for i in range(nx,0,-1)]+[index(0,j) for j in range(ny,0,-1)]
    edge=[pts[q] for q in border]
    for f,h in [(1.014,.35),(1.023,.48),(1.02,.79),(.96,.99)]:
        prev=border
        border=list(range(len(pts),len(pts)+len(edge)))
        pts.extend((x*f,y*f,-h*depth) for x,y,z in edge)
        fs.extend((prev[i-1],prev[i],border[i],border[i-1]) for i in range(len(border)))
    fs.append(tuple(reversed(border)))
    mesh(label,pts,fs,tuft,parent=parent,smooth=True)
    tube('Stitched welt',[(x*1.024,y*1.024,-depth*.5) for x,y,z in edge[::3]],2.9,piping,parent,True)
    tube('Piping highlight',[(x*1.022,y*1.022,-depth*.445) for x,y,z in edge[::3]],1.05,saddle,parent,True,6)
pad=empty('Bench',(0,108,471.4),parent=seat)
cushion('Quilted seat',495,493,137,pad,88)
rest=empty('Seat back',(0,104,289),(-90,0,0),back)
cushion('Diamond lumbar',440,472,94,rest,83)
for s in (-1,1):
    box('Cushion bolster',(s*227,99,395),(69,438,128),leather,32,segments=6)
    box('Kidney bolster',(s*203,75,285),(59,85,434),leather,28,back,6)

# Low side guards conceal the pilot's lap from the rear, below the elbow travel.
for s in (-1,1):
    rail=[(-156,462),(-116,614),(-44,667),(234,671),(358,636),(365,549),(274,451),(118,414),(-35,359)]
    extrude('Side bolsters',rail,s*268,s*315,night,17,'x')
    plate=[(-122,482),(-76,595),(257,620),(322,582),(244,483),(87,444),(-14,418)]
    extrude('Arm rest shell',plate,s*310,s*326,ivory,7,'x')
    box('Arm rest cushion',(s*292,111,669),(73,355,73),leather,30,segments=5)
    for y,z in [(-60,522),(218,535)]:
        screw((s*326,y,z),'x',s,7.5)
    for j in range(4):
        box('Side slot',(s*328,52+26*j,532+j*1.7),(7,10,37),sand,3)
group=collection("03  |  Console")
desk=empty('Console',parent=base)
anchor=desk
# Stepped, raked legs leave the pilot's knee and toe paths open.
for s in (-1,1):
    profile=[(389,89),(819,89),(915,593),(894,767),(409,717),(318,594),(469,410),(465,213)]
    extrude('Side nacelle',profile,s*337,s*555,night,18,'x')
    arch=[(308,89),(545,89),(671,454),(574,668),(320,684),(456,435),(407,199)]
    extrude('Enamel arch',arch,s*490,s*589,ivory,14,'x')
    for y,z in [(369,121),(505,121),(626,454),(513,598)]:screw((s*590,y,z),'x',s,8)
    for y,z in [(739,443),(785,567)]:
        duct=[(y-93,z-50),(y+66,z-50),(y+89,z+39),(y-65,z+39)]
        extrude('Cooling intake',duct,s*552,s*564,slate,5,'x')
        for j in range(4):
            box('Intake slit',(s*565,y-9+j*4,z-36+j*21),(5,141,14),gap,2)
            box('Vane',(s*570,y-8+j*4,z-33+j*21),(8,143,5),night,2)
    box('Cabinet hatch',(s*559,730,236),(12,146,190),slate,5)
    for y in [676,785]:
        for z in [164,310]:screw((s*566,y,z),'x',s,7)
    box('Support rib',(s*368,684,501),(86,222,401),slate,18)
box('Forward bulkhead',(0,832,418),(888,123,647),night,30)
box('Footwell',(0,759,379),(648,29,496),rubber,14)
for s in (-1,1):
    box('Footwell light',(s*223,737,422),(103,12,9),teal,3)
    for j in range(5):
        box('Kick panel',(s*(172+j*28),740,235),(11,14,133),night,5)
cap=[(-624,263),(-581,221),(-451,221),(-247,608),(247,608),(451,221),(581,221),(624,263),(601,616),(480,858),(231,938),(-231,938),(-480,858),(-601,616)]
extrude('Console pan',cap,621,732,rubber,16)
extrude('Dashboard rim',cap,646,738,ivory,16)
cap2=[(x*.948,586+(y-586)*.94) for x,y in cap]
extrude('Liner',cap2,729,745,night,6)
box('Bridge',(0,736,749),(491,254,86),night,19)
for s in (-1,1):
    foot=[(s*x,y) for x,y in [(244,532),(403,286),(568,269),(584,600),(494,751),(259,742)]]
    extrude('Side desk',foot,684,750,slate,7)
    edge=[(s*x,y) for x,y in [(448,212),(590,212),(636,259),(608,584),(548,526),(547,309),(412,276)]]
    extrude('Swept guard',edge,664,761,bone,11)
    for x,y in [(468,246),(580,246),(592,441)]:screw((s*x,y,761))
    for u in range(3):
        box('Tally',(s*584,315+u*18,763),(25,8,5),sand if u==2 else teal,1.8)
    sideplate=[(s*x,y) for x,y in [(252,562),(281,364),(412,321),(533,308),(538,550),(331,647)]]
    extrude('Switch block',sideplate,745,756,night,4)
    for x,y in [(431,340),(508,340),(503,473)]:screw((s*x,y,756),r=5)
    for a in range(2):
        box('Light surround',(s*(440+a*37),305,754),(27,26,9),rubber,3)
        box('Twin telltale',(s*(440+a*37),305,762),(17,17,7),amber,2)
    for x,y,r in [(289,536,24),(476,389,17)]:
        for z,f,h,c in [(755,1.34,10,rubber),(763,1.13,10,brass),(777,1,25,slate),(790,.85,4,night)]:
            disk('Encoder',(s*x,y,z),r*f,h,c,'z',2)
        box('Index mark',(s*x,y+r*.62,793),(3,r*.49,2.7),signal,1)
        for i in range(-3,4):
            a=i*.58
            disk('Graduation',(s*x+cos(a)*r*1.57,y+sin(a)*r*1.57,758),2,2,amber,sides=8)
for i in range(3):
    for j in range(3):
        x=-347-i*39+j*17
        y=420+j*37
        box('Key well',(x,y,758),(33,32,11),gap,4)
        box('Function key',(x,y,767),(26,24,14),slate,4)
        box('Etched bar',(x,y,775),(15,8,3),amber if (i+j)%3 else signal,1)
for i,(x,y) in enumerate([(325,431),(392,431)]):
    box('Key recess',(x,y,758),(60,81,14),gap,5)
    actuator=empty('PanelKey'+str(i+1),(x,y,773),parent=desk)
    box('Key skirt',(0,0,0),(52,73,26),bronze,6,actuator)
    box('Amber paddle',(0,0,7),(49,71,20),amber,6,actuator)
    box('Touch marker',(0,-22,17),(22,3,1.5),signal,.6,actuator)
    box('Armed surround',(x,y+59,760),(37,17,10),rubber,3)
    led=empty('Confirm'+str(i+1),(x,y+59,760),parent=desk)
    box('Linked indicator',(0,0,1),(28,10,7),liquid,2,led)


# Each gauge has a tinted cover and a separate engraved vector display.
def panel(name, parent, center, tilt, width, height, mode, bank=False):
    f=empty(name,center,tilt,parent)
    w,h=width,height
    for i,(offset,deep,pad,material) in enumerate([(-36,66,29,rubber),(-8,19,18,slate),(1,10,10,gap),(5,6,0,glass)]):
        extrude('Bezel '+str(i),corner(w+pad,h+pad,min(17,7+pad*.31)),offset-deep/2,offset+deep/2,material,2.5,parent=f)
    def line(points,color=teal,r=.86,loop=False):
        tube('Phosphor',[(x*w,y*h,9) for x,y in points],r,color,f,loop,5)
    def orbit(x,y,a,b,angle,color,r=.74):
        u=cos(angle)
        v=sin(angle)
        line([(x+a*cos(t)*u-b*sin(t)*v*h/w,y+a*cos(t)*v*w/h+b*sin(t)*u) for t in [2*pi*i/56 for i in range(56)]],color,r,True)
    def dot(x,y,r,color=liquid):
        disk('Beacon',(x*w,y*h,10),r,2,color,parent=f,sides=16)
    for side in [-1,1]:
        for end in [-1,1]:
            line([(side*.394,end*.446),(side*.464,end*.446),(side*.464,end*.357)],liquid,.95)
            screw((side*(w*.5+6),end*(h*.5-9),6),r=3.3,parent=f)
    for j in range(15):
        x=-.35+j*.05
        line([(x,-.459),(x,-.42 if j%5==2 else -.44)],teal,.76)
    if mode=='atlas':
        for i in range(1,5):
            orbit(0,0,.102*i,.087*i,.19,haze if i==3 else teal,1.13 if w>300 else .65)
            a=i*1.77
            dot(.098*i*cos(a),.08*i*sin(a)+.035*i*cos(a),h*.02 if i%2==0 else h*.016)
        dot(0,0,h*.054)
        orbit(0,0,.052,.089,0,teal)
        sweep=empty('OrbitTrace' if not bank else 'OverheadTrace',(0,0,10),parent=f)
        disk('Traveller',(0,.28*h,2),.026*h,2,signal,parent=sweep,sides=16)
    if mode=='spectrum':
        line([(-.44,-.075),(.44,-.075)])
        for j in range(31):
            x=-.414+j*.0275
            mag=.055+.208*abs(cos(j*.347+1))**8+.12*abs(sin(j*2.41))**2
            line([(x,-.03),(x,mag)],teal if j%5 else liquid,1.45)
        for j in range(3):
            for k in range(3):
                x=-.414+j*.3
                line([(x,-.17-k*.062),(x+.12+.084*abs(cos(j*3+k)),-.17-k*.062)],teal if k else liquid,.89)
    if mode=='globe':
        x=-.204 if not bank else 0
        for i in [1,.81,.45]:
            orbit(x,0,i*.218,.365,-.33,teal if i!=1 else liquid)
        for i in range(-3,4):
            y=i*.09
            u=.217*math.sqrt(1-(y/.365)**2)
            line([(x-u,y+.096*u),(x,y-.032),(x+u,y-.096*u)])
        if not bank:
            for j in range(6):
                u=.095+j*.059
                v=.142+.16*cos(j*5.4)
                line([(u,-.286),(u,v)],teal if j%3 else liquid,3.65)
                line([(u,.34),(u+.031,.34)],liquid)
    if mode in ('radar','attitude'):
        for i in range(1,5):
            orbit(0,0,h/w*.09*i,.09*i,0,liquid if i==4 else haze)
        for k in range(12):
            a=k*pi/6
            line([(u*h/w*cos(a),u*sin(a)) for u in [.34,.395]],teal)
        for slope in ([-.7,0,.7] if mode=='radar' else [0]):
            line([(-.41,-slope*.4),(.41,slope*.4)],liquid,1.04)
        if mode=='radar':
            for x,y in [(-.11,.135),(.095,-.126),(.126,.18)]:dot(x,y,2.1)
            line([(0,-.39),(0,.39)],teal)
        else:
            for i in range(-3,4):
                if i:
                    u=.085 if i%2 else .052
                    line([(-u,.079*i),(u,.079*i)])
            line([(-.19,0),(-.046,0),(0,-.069),(.046,0),(.19,0)],amber,1.9)
        dot(0,0,4.5,liquid if mode=='radar' else signal)
    if bank:
        box('Switch rail',(0,-h/2-35,-18),(w+16,52,57),night,7,f)
        box('Annunciators',(0,h/2+24,-20),(w+12,31,44),rubber,6,f)
        for k in range(5):
            x=(k-2)*w*.165
            box('Annunciator inset',(x,h/2+24,4),(w*.126,14,7),gap,2,f)
            box('LED',(x,h/2+24,8),(w*.084,7,4),amber if k!=2 else signal,1.4,f)
        for j in [-1,0,1]:
            x=j*w*.315
            y=-h/2-34
            for d,r,c in [(10,15.6,rubber),(13,13.3,brass),(19,10.8,slate),(25,8.9,night)]:
                disk('Trim',(x,y,d),r,8,c,bevel=1.4,parent=f,sides=18)
            box('Dial mark',(x,y+5.4,29),(2,6,1.8),gold,.7,f)
    return f

center=panel('PrimaryNavigation',desk,(0,706,892),(53,0,0),415,211,'atlas')
extrude('Instrument surround',corner(500,276,42),-105,-19,ivory,11,parent=center)
box('Brow',(0,124,-1),(401,15,30),bone,6,center)
for s in (-1,1):
    f=panel('PortGlass' if s<0 else 'StarboardGlass',desk,(s*390,598,862),(52,0,-s*29),270,171,'radar' if s==1 else 'globe')
    extrude('Auxiliary shroud',corner(324,239,28),-115,-17,ivory,12,parent=f)
    box('Sun strip',(0,104,-7),(268,12,29),bone,4,f)
    for i in range(4):
        box('Cabin vent',(s*65,106,-42-i*15),(103,16,7),rubber,3,f)
    for i in range(4):
        box('Auto pilot',(s*126+i*14,596,782),(9,8,8),teal if i%2 else amber,1)
    for i in range(3):
        box('Rocker',(s*537,484+i*23,756),(16,14,14),rubber,3)
        box('Active',(s*537,484+i*23,764),(10,5,3),amber,1)

group=collection('04  |  Retractable yoke')
anchor=empty('Column',parent=base)
for y,r,h,col in [(600,62,105,rubber),(559,55,24,slate),(545,49,14,brass),(520,45,37,night),(493,41,20,slate)]:
    disk('Bearing',(0,y,766),r,h,col,'y',4)
lever=empty('Helm',(0,389,766),parent=anchor)
anchor=lever
disk('Telescopic shaft',(0,130,0),30,264,sand,'y',4)
for i in range(8):disk('Travel band',(0,69+14*i,0),31,3,night,'y',1)
for y,r,h,c in [(26,43,61,night),(4,48,42,brass),(-22,43,15,slate),(-31,37,10,gold),(-41,31,15,bronze),(-52,28,7,brass)]:
    disk('Hub',(0,y,0),r,h,c,'y',min(3,h*.3))
star(-56,0,23)
for s in [-1,1]:
    path=[(s*32,0,0),(s*121,0,0)]
    path.extend((s*(121+28*sin(a)),0,28-28*cos(a)) for a in [pi*j/20 for j in range(1,11)])
    path.append((s*149,0,42))
    tube('Yoke',path,17.5,brass,sides=24)
    disk('Arm sleeve',(s*85,0,0),18.5,53,night,'x',2)
    for z,r,h,c in [(28,18,16,slate),(38,14,8,brass),(92,10.7,104,rubber),(147,14,9,brass),(153,12,7,gold),(158,9,4,amber)]:
        disk('Handgrip',(s*149,0,z),r,h,c,'z',min(2.4,h*.35))
    for z in range(48,141,6):
        disk('Grip knurl',(s*149,0,z),11.05,1.45,night,'z',.4,sides=20)

group=collection('05  |  Overhead terminal')
anchor=empty('Uprights',parent=base)
for s in (-1,1):
    stand=[(312,637),(386,564),(757,596),(781,710),(602,860),(479,879)]
    extrude('Outrigger',stand,s*555,s*692,night,19,'x')
    extrude('Hinge block',[(326,650),(419,552),(615,638),(620,766),(529,858),(426,792)],s*624,s*689,ivory,13,'x')
    for x,r,d,c in [(693,101,59,rubber),(714,92,44,sand),(733,82,48,night),(768,65,28,brass),(788,55,21,slate),(801,42,11,rubber)]:
        disk('Actuator',(s*x,520,804),r,d,c,'x',5)
    for i in range(6):
        a=pi*i/3
        screw((s*782,520+53*cos(a),804+53*sin(a)),'x',s,5)
# Everything above the two hinges shares one true axis across the station.
hood=empty('Canopy',(0,520,804),(-52,0,0),base)
anchor=empty('Brow',(0,-520,-804),parent=hood)
# The top extends behind the crown. Inner side walls remain outside the original glass.
for s in (-1,1):
    silhouette=[(400,798),(478,737),(594,748),(763,1036),(710,1267),(547,1454),(358,1560),(201,1512),(259,1420),(432,1265),(487,1136),(451,978)]
    extrude('Moving wishbone',silhouette,s*660,s*778,night,16,'x')
    outer=[(430,817),(511,780),(600,821),(780,1040),(725,1278),(531,1493),(276,1580),(244,1514),(490,1337),(582,1101)]
    extrude('Hood flank',outer,s*745,s*804,ivory,14,'x')
    for y,z,roll in [(682,1108,10),(571,1345,38)]:
        bay=empty('Radiator',(s*806,y,z),(roll,0,0),anchor)
        box('Heat sink',(0,0,0),(9,92,127),slate,4,bay)
        box('Recess',(s*7,0,0),(9,74,111),gap,4,bay)
        for k in range(-3,4):box('Louvre',(s*14,0,k*13),(14,65,6),night,2,bay)
    for y,z in [(514,875),(693,1022),(651,1221),(406,1486)]:
        screw((s*804,y,z),'x',s)
    disk('Powered hub',(s*803,520,804),35,17,brass,'x',4)
    box('Rotation mark',(s*813,520,816),(4,9,25),gold,1.65)
    # Low corner terminals are deliberately outboard of the three primary displays.
    side=panel('SideTelemetry',anchor,(s*717,433,1039),(87,0,-s*36),131,139,'spectrum' if s>0 else 'radar',True)
    box('Instrument bay',(0,-11,-57),(189,257,95),night,11,side)
    side=panel('Approach',anchor,(s*679,405,1269),(111,0,-s*42),149,130,'radar' if s>0 else 'globe',True)
    box('Instrument bay',(0,-8,-58),(193,242,96),night,10,side)
    elbow=[(s*x,z) for x,z in [(380,1494),(456,1620),(613,1586),(783,1380),(757,1276),(617,1301),(581,1383)]]
    extrude('Arch shoulder',elbow,276,545,night,21,'y')
    elbow=[(s*x,z) for x,z in [(447,1580),(503,1650),(642,1601),(807,1409),(788,1340),(725,1341),(598,1494)]]
    extrude('Upper cheek',elbow,138,511,ivory,15,'y')
    box('Shoulder insert',(s*673,272,1473),(156,217,124),night,24)
    for x,z in [(542,1604),(625,1563),(765,1401)]:screw((s*x,138,z),'y',-1)
# A shallow vaulted roof spans the head. Its dark liner is visible from below.
vault=[(-630,1569),(-478,1665),(-255,1710),(255,1710),(478,1665),(630,1569),(576,1498),(407,1524),(235,1554),(-235,1554),(-407,1524),(-576,1498)]
extrude('Vault',vault,-180,406,night,24,'y')
for a,b,mat in [(-570,-342,ivory),(-338,-154,bone),(-150,150,ivory),(154,338,bone),(342,570,ivory)]:
    z=1678-.26*max(0,abs(a+b)*.5-157)
    part=empty('Roof panel',((a+b)*.5,100,z),(0,0 if a+b==0 else (1 if b>0 else -1)*(6 if abs(b+a)<640 else 20),0),anchor)
    box('Canopy tile',(0,0,0),(b-a+6,615,92),mat,19,part)
    if a+b==0:
        box('Center badge',(0,-209,-12),(154,14,46),night,6,part)
        star(-218,-12,19,part)
        for k in [-1,1]:
            for j in range(3):
                box('Signal',(k*(34+j*13),-218,-12),(7,6,13),amber if j==0 else brass,1.9,part)
    else:
        for j in range(4):
            box('Brow vent',(0,-209,20-j*12),(b-a-74,6,5),rubber,2,part)
    for s in (-1,1):
        for k in (-1,1):screw((s*((b-a)*.5-25),k*263,46),r=7,parent=part)
    if abs(a+b)>650 or a+b==0:
        box('Vent seal',(0,0,48),(140,245,9),slate,4,part)
        box('Vent',(0,0,54),(119,223,8),gap,3,part)
        for j in range(-5,6):box('Fin',(0,j*19,61),(112,9,9),night,3,part)
    else:
        box('Clearance beacon',(0,-63,49),(31,124,9),brass,4,part)
        box('Light',(0,-63,55),(18,105,6),amber,3,part)
    box('Interior pad',(0,-177,-97),(b-a-14,166,54),rubber,12,part)
    for n in range(3):
        box('Reflector groove',(0,-133-19*n,-125),(min(123,b-a-63),7,3.6),night,1.55,part)
    for end in [-1,1]:
        screw((end*((b-a)*.5-24),-135,-125),side=-1,r=5,parent=part)
    box('Reading lamp',(0,-228,-125),(b-a-42,12,6),teal,2,part)
for s in [-1,1]:
    for j in range(3):
        box('Vent grille',(s*454,-190,1581+j*15),(99,14,7),rubber,2.7)
for x,y,z,w,h,mode,rx,rz,ry in [
        (0,185,1510,209,152,'attitude',142,0,0),
        (-234,198,1498,170,139,'spectrum',140,12,-4),
        (234,198,1498,170,139,'spectrum',140,-12,4),
        (-466,244,1456,214,139,'atlas',132,27,-13),
        (466,244,1456,214,139,'radar',132,-27,13)]:
    f=panel('BrowInstrument',anchor,(x,y,z),(rx,ry,rz),w,h,mode,True)
    box('Avionic cell',(0,-12,-60),(w+51,h+125,104),night,14,f)
    for j in [-1,1]:
        box('Gold rule',(j*(.5*w+19),-2,-4),(3.6,h+42,5),sand,1.6,f)


# Keep bevels and the complete assembly editable. Collapse only the interchange copy.
group=collection("06  |  Presentation")
def aim(obj, point):
    obj.rotation_euler=(Vector(point)-obj.location).to_track_quat('-Z','Y').to_euler()
def area(pos,color,energy,size):
    light=bpy.data.lights.new('Softbox','AREA')
    ob=bpy.data.objects.new('Softbox',light)
    group.objects.link(ob)
    ob.location=pos
    aim(ob,(0,-.2,.95))
    light.energy=energy
    light.size=size
    light.color=color
for args in [((-2.4,1.2,3.8),(1,.85,.69),220,2.5),((2.7,1.8,2.7),(.65,.82,1),170,3),((1,-2.4,3.1),(.74,.89,1),265,2)]:
    area(*args)
camera=bpy.data.objects.new('Cockpit hero',bpy.data.cameras.new('Cockpit lens'))
group.objects.link(camera)
camera.location=(-2.9,3.16,2.19)
aim(camera,(0,-.26,.92))
camera.data.lens=58
scene.camera=camera
scene.frame_start=1
scene.frame_end=721
# In the source file the cowl and yoke can be manipulated directly or scrubbed.
poses=[(1,-52,389),(366,-52,389),(403,0,389),(409,0,389),(433,0,277),(529,0,277),(563,-52,389),(721,-52,389)]
for frame,angle,forward in poses:
    hood.rotation_euler.x=deg(angle)
    hood.keyframe_insert('rotation_euler',index=0,frame=frame)
    lever.location.y=forward*.001
    lever.keyframe_insert('location',index=1,frame=frame)
for frame,turn in [(1,0),(241,0),(264,-9),(301,7),(337,0),(721,0)]:
    lever.rotation_euler.y=deg(turn)
    lever.keyframe_insert('rotation_euler',index=1,frame=frame)
for frame,label in [(1,'Cruise'),(366,'Shield down'),(409,'Pull'),(433,'Jump'),(529,'Release'),(560,'Breathe')]:
    scene.timeline_markers.new(label,frame=frame)
scene.frame_set(433)
bpy.context.preferences.filepaths.save_version=0
for screen in bpy.data.screens:
    for area_ui in screen.areas:
        if area_ui.type=='VIEW_3D':
            space=area_ui.spaces.active
            space.region_3d.view_perspective='CAMERA'
            space.overlay.show_overlays=False
            space.shading.color_type='MATERIAL'
            space.shading.show_cavity=True
            space.shading.cavity_type='BOTH'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'Cockpit.blend'),compress=True)
scene.frame_set(1)
for ob in [hood,lever]:
    ob.animation_data_clear()
# Merge stationary surfaces by mechanical parent, keeping each animated piece separate.
moving=[deck,seat,desk,bpy.data.objects['Column'],lever,bpy.data.objects['Uprights'],hood]
moving.extend(bpy.data.objects[name] for name in ['PanelKey1','PanelKey2','Confirm1','Confirm2','OrbitTrace','OverheadTrace'])
bpy.context.view_layer.update()
targets={part:[] for part in moving}
for o in list(scene.objects):
    if o.type!='MESH': continue
    par=o.parent
    while par not in targets: par=par.parent
    targets[par].append(o)
    world=o.matrix_world.copy()
    o.parent=par
    o.matrix_world=world
    o.select_set(True)
bpy.context.view_layer.objects.active=targets[deck][0]
bpy.ops.object.convert(target='MESH')
bpy.ops.object.select_all(action='DESELECT')
for part,children in targets.items():
    for o in children:o.select_set(True)
    obj=children[0]
    bpy.context.view_layer.objects.active=obj
    if len(children)>1:bpy.ops.object.join()
    obj.name=part.name+'Surfaces'
    obj.data.name=part.name+'Surfaces'
    bpy.ops.object.select_all(action='DESELECT')
for part in moving:
    if part.parent not in moving and part.parent!=base:
        world=part.matrix_world.copy()
        parent=part.parent
        while parent not in moving:parent=parent.parent
        part.parent=parent
        part.matrix_world=world
for obj in list(scene.objects):
    if obj.type=='EMPTY' and obj not in moving and obj!=base:
        bpy.data.objects.remove(obj,do_unlink=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'work/station.glb'),export_format='GLB',
    export_animations=False,export_cameras=False,export_yup=True,export_lights=False,
    export_materials='EXPORT', export_extras=False, export_hierarchy_full_collections=False)
print('Assembly exported.')
