"""Four closed clips for the seated laboratory. Coordinates in mm, +Z forward."""
import numpy as np
from scipy.interpolate import PchipInterpolator
from io3d import add, arr
from model import inv, mv, norm, unit, step, arc, rot
from stride import interp
from shape import dress


def remove_nose_light(m):
    g, b = m.g, m.b
    mesh = next(i["mesh"] for i in g["nodes"] if i.get("name") == "Pearl lights • head")
    pr = g["meshes"][mesh]["primitives"][0]
    assert "targets" not in pr and g["materials"][pr["material"]]["name"] == "Pearl lights"
    attrs = pr["attributes"]
    x, y, z = arr(g,b,attrs["POSITION"]).T
    drop = (abs(x)<.003) & (y>1.394) & (y<1.400) & (z>.105)
    tri = arr(g,b,pr["indices"]).reshape(-1,3)
    assert drop.sum()==314 and len(x)==910
    assert np.all(drop[tri].sum(1)%3==0) and drop[tri[:,0]].sum()==624
    keep = ~drop
    for k,i in {**attrs,"indices":pr["indices"]}.items():
        old = g["accessors"][i]
        data = ((keep.cumsum()-1)[tri[keep[tri[:,0]]]].ravel()
                if k == "indices" else arr(g,b,i)[keep])
        add(g,b,data,old["type"],old["componentType"],k=="POSITION")
        new = g["accessors"].pop()
        if old.get("normalized"): new["normalized"]=True
        g["accessors"][i]=new


def curve(t, *keys):
    a=np.array(keys)
    return PchipInterpolator(a[:,0], a[:,1:], axis=0)(t)


def arm(m, p, r, side, s, target, fingers, palm, point, press):
    # Pole-constrained elbow. Independent wrist frame so fingers stay tangent to the work surface.
    w=m.world(p,r)
    shoulder=w['UpperArm'+s][0]
    a,b=m.bind['Forearm'+s],m.bind['Wrist'+s]
    d=target-shoulder
    radius=np.minimum(norm(d),norm(a)+norm(b)-1.0)
    u=unit(d)
    pole=np.array([side*.67,-.9,-.52])
    h=unit(pole-(u@pole)[:,None]*u)
    mid=(norm(a)**2-norm(b)**2+radius**2)/(2*radius)
    upper=u*mid[:,None]+h*np.sqrt(np.maximum(0,norm(a)**2-mid**2))[:,None]
    lower=u*radius[:,None]-upper
    ua=arc(a,upper)
    fa=arc(b,lower)
    def frame(y,z):
        x=unit(np.cross(y,z))
        return np.stack([x,unit(y),np.cross(x,unit(y))],axis=-1)
    src=frame(np.array([side*65.,-145.,8.]),np.array([-side,0.,0.]))
    wrist=frame(fingers,palm)@src.T
    r['UpperArm'+s]=inv(w['Shoulder'+s][1])@ua
    r['Forearm'+s]=inv(ua)@fa
    r['ElbowFold'+s]=inv(ua)@interp(ua,fa,.5)
    r['Twist'+s]=inv(fa)@interp(fa,wrist,.32)
    r['Wrist'+s]=inv(fa)@wrist
    for j,f in enumerate(['Index','Middle','Ring','Little']):
        curl=(6+j*1.8)*(1-point) + (0 if j==0 else 22+4*j)*point
        if j==0: curl=curl+press*20
        for k,part in enumerate([.84,1,.64],1):
            r[f+str(k)+s]=rot('z',-side*part*curl)
    r['Thumb1'+s]=rot('y',-side*(9+5*point))


def action(m,name,label,duration):
    t=np.linspace(0,duration,round(24*duration)+1)
    w=2*np.pi*t/duration
    z=t*0
    def wave(a,b,c,d):
        return step(a,b,t)*(1-step(c,d,t))
    def column(x,y,z1):
        return np.column_stack([x+z,y+z,z1+z])
    p={k:np.tile(v,(len(t),1)) for k,v in m.bind.items()}
    r={k:np.tile(np.eye(3),(len(t),1,1)) for k in p}
    breathe=1-np.cos(2*w)
    p['Chest'][:,1]+=1.5*breathe
    r['Thorax']=rot('x',-.75*breathe)
    # Soft movement opposing the turn, ending at rest on both feet.
    r['Ahoge']=rot('x',2.2*np.sin(2*w))@rot('z',1.2*np.sin(w))
    r['Bob']=rot('x',1.2*np.sin(w))
    r['Ties']=rot('x',4+.6*np.sin(w))@rot('z',1.1*np.sin(w))
    r['Skirt']=rot('y',1.4*np.sin(w))
    point=z
    if name=='bench':
        lean=wave(.1,1.83,5.85,7.88)
        check=wave(1.66,2.32,2.74,3.29)+.67*wave(3.13,3.55,3.83,4.25)
        follow=wave(3.7,4.45,5.89,6.73)
        r['Spine']=rot('x',10*lean+3*check)@rot('z',-3*lean)
        r['Chest']=rot('x',7*lean-4*follow)
        r['Neck']=rot('x',12*lean+4*check)@rot('y',9*lean)
        r['Head']=rot('x',9*lean-13*follow+3*check)@rot('y',8*lean+10*follow-24*wave(6,6.85,7,7.9))@rot('z',-6*follow)
        point=wave(.75,1.51,3.9,4.38)
        signal={'measure':[4.32,5.92]}
    elif name=='inspect':
        reach=wave(.75,2.14,5.25,6.58)
        tilt=wave(.32,1.43,4.85,6.73)
        track=wave(1.73,4,5.4,7.1)
        nod=wave(6.06,6.48,6.56,7.10)
        point=wave(1.25,2.21,4.86,5.84)
        r['Spine']=rot('x',3*reach+3*nod)@rot('z',-2.4*track)
        r['Chest']=rot('y',6*tilt-13*track)
        r['Neck']=rot('x',-9*tilt+4*nod)@rot('y',5*tilt-8*track)
        r['Head']=rot('x',-11*tilt+10*track+6*nod)@rot('y',7*tilt-9*track)@rot('z',6*wave(2.8,3.7,4.98,5.9))
        signal={'trace':[1.8,5.4]}
    elif name=='notice':
        attend=wave(0,.32,.88,1.45)
        r['Spine']=rot('x',-3*attend)
        r['Chest']=rot('x',-2*attend)
        r['Neck']=rot('x',3*attend)
        r['Head']=rot('x',5*attend+5*wave(.43,.62,.7,.94))@rot('z',-5*attend)
        signal={'look':.32}
    else:
        r['Skirt']=rot('y',4.7*np.sin(w))@rot('z',1.8*np.sin(w))
        r['Spine']=rot('z',-3*np.sin(w))
        signal={'steps':2}
    for side,s in [(1,'_L'),(-1,'_R')]:
        x=side*258
        wrist=column(x,928,156)
        fingers=column(-.15*side,-.81,.6)
        palm=column(-side,-.35,-.1)
        if name=='bench':
            if side==1:
                wrist=curve(t,(0,x,928,156),(.51,244,1088,167),(.91,227,1102,252),(1.54,136,1093,362),
                    (2.24,107,1073,403),(2.65,110,1073,405),(2.99,123,1094,400),
                    (3.52,131,1074,406),(3.81,131,1074,406),(4.47,220,1117,262),
                    (5.82,218,1112,241),(6.61,235,1100,188),(7.28,250,1076,163),(8,x,928,156))
                fingers=column(-.15+.34*point,-.81+.31*point,.6+.27*point)
            else:
                wrist=curve(t,(0,x,928,156),(.5,-252,1076,165),(.96,-236,1078,245),(1.64,-195,1036,316),
                    (5.74,-195,1036,316),(6.52,-234,1083,224),(7.32,-252,1064,160),(8,x,928,156))
                fingers=column(.15+.22*lean,-.81+.26*lean,.6+.18*lean)
            palm=column(-side*(1-.8*lean),-.35-.6*lean,-.1-.53*lean)
        elif name=='inspect' and side==1:
            wrist=curve(t,(0,x,928,156),(.85,247,1094,241),(1.96,218,1344,307),
                 (2.65,157,1371,353),(4.1,35,1298,369),(4.81,63,1275,358),
                 (5.41,91,1275,314),(6.28,210,1061,246),(8.5,x,928,156))
            fingers=column(-.15-.13*track,-.81+1.48*reach-.42*track,.6+.31*reach)
            palm=column(-1,-.35+.2*reach,-.1)
        elif name=='inspect':
            wrist=column(x+87*tilt,928+150*tilt,156+76*tilt)
            fingers=column(.15+.59*tilt,-.81+.73*tilt,.6-.2*tilt)
        elif name=='notice':
            wrist=column(x-side*127*attend,928+(155 if side==1 else 121)*attend,156+85*attend)
            fingers=column(-side*(.15+.59*attend),-.81+.62*attend,.6-.14*attend)
        elif name=='turn':
            lift=np.maximum(0,side*np.sin(w))**2
            r['Thigh'+s]=rot('x',-10*lift)
            r['Shin'+s]=rot('x',23*lift)
            r['Foot'+s]=rot('x',-13*lift)
            wrist=column(x+9*np.sin(w),928+9*lift,156-34*side*np.sin(w))
        arm(m,p,r,side,s,wrist,fingers,palm,point if side==1 else z,point if name=="bench" and side==1 else z)
    clip=m.emit('lab_'+name,p,r,duration,signal,label=label)
    world=m.world(p,r)
    knees={s:world['Shin'+s][0] for s in ['_L','_R']}
    dress(m,clip,p,r,knees,t/duration,False)


def activities(m):
    for settings in [('bench','研究室・基板の調整',8),('inspect','研究室・投影の点検',8.5),
                     ('notice','研究室・手を止めて応じる',1.5),('turn','研究室・足の踏み替え',1)]:
        action(m,*settings)
