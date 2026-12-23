"""Sculpted swept waves, combed from the standing front, profile and nape.
No image planes or flat material cards. The wig comprises a fitted cap, hand
placed guide sections, closed ridged locks and selected loose strands.
"""
from physiognomy import *
from shading import material
# Contour of the root line on the cranium. angle runs from the middle
# of the forehead to the nape. The two corners are deliberately different.
hairline=pchip([
 (0,48.76),(.085,47.52),(.205,46.99),(.39,46.02),(.53,45.82),
 (.661,46.41),(.788,47.9),(.88,51.62),(.947,54.21),(.956,57.31),(.968,60.19),(1.002,63.91),
 (1.16,68.01),(1.298,72.34),(1.365,77.96),(1.439,85.46),(1.464,89.62),
 (1.53,90.34),(1.568,89.32),(1.609,83.22),(1.714,77.63),(1.902,72.38),(2.022,71.3),
 (2.14,73.12),(2.215,79.2),(2.244,89.3),(2.275,99.46),(2.36,103.68),
 (2.46,108.66),(2.62,110.34),(2.83,113.45),(pi,115.55)])
# uncombed base *inside* the traced outer envelope
bouffant=pchip([
 (22.31,.66,1050,1051,1052.2),(23.,8.26,1036.43,1052.38,1068),
 (26.,15.34,1025,1052.61,1078.34),(31.,23.71,1018.41,1053.51,1087.17),
 (36.,29.67,1015.89,1054.23,1095.76),(42.,34.9,1015.98,1054.51,1101.35),
 (48.,37.47,1016.67,1056.01,1104.32),(55,39.06,1018.62,1056.86,1106.83),
 (61.,39.68,1019.01,1057.3,1108.25),(68.,39.47,1018.7,1057.81,1109.2),
 (74.,38.56,1019.19,1058.66,1108.87),(82.,36.76,1019.6,1061.15,1106.78),
 (91,34.6,1023.91,1068.04,1103.66),(100,30.84,1033,1073,1099.35),
 (108,27.46,1040,1074,1096.71),(118,24.87,1042,1074,1094.93)])
def rootlevel(theta):
    t=abs(theta)
    z=hairline(t)
    if theta>0:z-=.73*ga(t-.59,.39)+.36*ga(t-1.1,.32)
    else:z+=1.61*ga(t-.78,.28)
    return z
def crown(t,h):
    W,F,M,B=bouffant(h)
    a=abs(t)
    k=cos(t)
    x=W*sin(t)
    y=M-(M-F)*k if k>=0 else M-(B-M)*k
    edge=rootlevel(t)-h
    if h>38:
        # Hairline is attached to the forehead, and wraps behind the auricle.
        w,f,m,b,e=cranium(h)
        if k>=0:
            xx=w*sin(t)
            yy=face_planes(xx,h)
        else:
            xx=w*sin(t)
            yy=m-(b-m)*k
            q=ease(95,110,h)
            xx=mix(xx,25.56*sin(t),q)
            yy=mix(yy,1066.69-28.9*k,q)
        weight=ease(10.7,.1,edge)
        xx+=.26*sin(t); yy-=.22*k
        x=mix(x,xx,weight)
        y=mix(y,yy,weight)
    return (x+CX,y,h)
def base_cap():
    group('02  /  Hair • foundation')
    n=176;A=seq(-pi,pi,n)[:-1]
    rows=[]
    # Fixed row heights up to the part, then warp to the recessed temples.
    for z in [22.34,22.54,22.95,23.54,24.5]+seq(25.3,39.85,19):
        rows.append([crown(t,z) for t in A])
    for u in fr(34)[1:]+[1.006]:
        rows.append([crown(t,mix(39.85,rootlevel(t),u)) for t in A])
    rim=rows[-1]
    for u in [.024,.1,.26,.59,.94,1.]:
        rows.append([lerp3(p,(CX+(p[0]-CX)*.48,1059+(p[1]-1059)*.44,77+(p[2]-77)*.4),u) for p in rim])
    for r in [12,2,.36]:
        rows.append([(CX+r*sin(a),1059-r*cos(a),73.26) for a in A])
    grid('01  Hairline • sculpted cap',rows,'hair0',caps=True,flip=True,sub=1)
    # Fine directional growth on the recessed hairline. Vary root spacing
    # by arc length instead of angle so the corner at the temple stays soft.
    for s in (1,-1):
        q=random.Random(354+s)
        bundles=[Pipes() for _ in range(7)]
        angles=seq(.06,1.613,650)
        roots=np.array([crown(s*a,rootlevel(s*a)) for a in angles])
        length=np.r_[0,np.cumsum(np.linalg.norm(np.diff(roots,axis=0),axis=1))]
        for j in range(277 if HI else 194):
            a=float(np.interp(q.random()*length[-1],length,angles))
            h=rootlevel(s*a)
            az=a+q.uniform(-.019,.016)
            steps=13 if HI else 10
            thickness=q.uniform(.044,.122)
            ahead=q.uniform(.14,.44)
            if h>72:ahead*=.47
            rise=q.uniform(-4.36,-1.24) if h>72 else q.uniform(-1.92,1.09) if h<50 else q.uniform(1.06,5.1)
            length0=q.uniform(.31,1.65)
            pts=[]
            for t in fr(steps):
                b=az+ahead*t
                hh=h+.26+rise*t-length0*sin(t*pi)
                hh=min(hh,rootlevel(s*b)+.55*(1-t))
                x,y,z=crown(b*s,hh)
                off=.09+.23*sin(t*pi)
                pts.append((x+s*off*sin(b),y-off*cos(b),z))
            idx=q.choices([0,1,2,3,4,5],[21,36,25,12,6,0] if s==-1 or h<45 or h>78 else [7,14,22,22,19,16])[0]
            # Round the kink where the growth direction turns past an ear.
            P=np.array(pts)
            for _ in range(4):
                P[1:-1]=(P[:-2]+2*P[1:-1]+P[2:])*.25
            gap=np.linalg.norm(np.diff(P,axis=0),axis=1)
            if gap.min()<.046:continue
            if np.max(np.linalg.norm(np.diff(np.diff(P,axis=0)/gap[:,None],axis=0),axis=1))>.95:continue
            bundles[idx].add(P,[.008+min(thickness,gap.min()*.51)*sin(t*pi)**.71 for t in fr(steps)],5)
        for i,P in enumerate(bundles):P.finish('02  Temple • hairline %d'%i+suffix(s),'hair'+str(i))

class Locks:
    """Sweep a grooved tapered cross section about a smooth guide.
    Normal is the projection of the scalp gradient into the guide's normal
    plane, transported along the guide so the ribbon cannot flip."""
    def __init__(self,part):
        self.group=group('02  /  Hair • '+part)
        self.serial=0
        self.silk=[Pipes() for _ in range(8)]
        self.random=random.Random(623+sum(map(ord,part)))
    def lock(self,name,keys,tint=1.,streak=None,stroke=9,twist=0.,lift=0.):
        self.serial+=1
        rng=self.random
        seed=rng.random()*2*pi
        # each knot holds (x, d, h, half-width, half-depth)
        path=sample(keys,9 if HI else 6 if not FAST else 4)
        pts=[Vector(k[:3]) for k in path]
        frames=[]
        for i,(p,(_,_,_,w,d)) in enumerate(zip(pts,path)):
            t=i/(len(pts)-1)
            tangent=(pts[min(len(pts)-1,i+1)]-pts[max(0,i-1)]).normalized()
            x,y,h=p
            n=Vector((x/38.,(y-1056)/47.,(h-67)/47.)).normalized()
            if h>86 and y>1076:n=Vector((x/32,(y-1062)/36,.36)).normalized()
            if y<1021:n=n.lerp(Vector((.008,-1.,-.037)),.41*ease(1021,1013,y))
            n=(n-tangent*n.dot(tangent)).normalized()
            if frames:
                last=frames[-1][1]
                projected=(last-tangent*last.dot(tangent)).normalized()
                if projected.dot(n)<-.62:n=-n
                n=n.lerp(projected,.59).normalized()
            if n.length<.15:n=tangent.orthogonal().normalized()
            if twist:n=mathutils.Quaternion(tangent,twist*sin(pi*t))@n
            b=tangent.cross(n).normalized()
            frames.append((p+n*lift,n,b,max(.032,w),max(.019,d)))
        # limit only at very tight bends to keep a lock inside its curvature
        adjusted=[]
        for i,fr0 in enumerate(frames):
            p,n,b,w,d=fr0
            if 0<i<len(frames)-1:
                prev,nex=pts[i-1],pts[i+1]
                a=(p-prev).normalized();c=(nex-p).normalized()
                delta=(c-a)
                rad=(nex-prev).length*.391/max(.001,delta.length)
                v=delta.normalized()
                allowance=math.hypot(w*v.dot(b),d*v.dot(n))
                scale=min(1.,rad/max(.002,allowance))
                w*=scale;d*=scale
            adjusted.append((p,n,b,w,d))
        frames=adjusted
        def surface(i,ang,delta=0.):
            t=i/(len(path)-1)
            p,n,b,w,d=frames[i]
            u=sin(ang);z=cos(ang)
            # Larger flowing comb ridges crossed with fine embossed grain.
            u0=u+.021*sin(t*6+seed+u*3.6)+.016*sin(t*4+u*8)
            g=sin(u0*13.1+seed)+.51*sin(u0*24.1-1.6*seed)+.26*sin(u0*44+seed)
            high=.078*g+.026*sin(u0*73+seed)
            y=d*(z*(.976+high)-.155*u*u)
            hh=p+b*(w*u)+n*y+(b*u+n*z)*delta
            return (hh.x+CX,hh.y,hh.z),g,u0
        rows=[];colors=[]
        K=52 if HI else 38 if not FAST else 26
        for i in range(len(path)):
            t=i/(len(path)-1)
            row=[]
            for j in range(K):
                a=2*pi*j/K
                v,g,u=surface(i,a)
                row.append(v)
                k=(.78+.183*ga(t-.51,.41)+.217*g+.107*sin(u*45.61+seed))*tint
                k*=.69+max(0.,cos(a))**3*.469
                k*=1.-.31*ga(t,.214)-.17*ga(t-1.,.16)
                k*=1.+.21*sin(36*u+seed*.57+cos(t*5.3)*.83)
                if name.startswith("Sideburn"):k*=2.21
                if name.startswith("Nape") or name.startswith("Ear"):k*=.843
                k*=.78+.25*max(0,cos(a))**.66
                k*=.91-.23*ga(v[1]-1018,18)*ga(v[2]-37,26)+.11*ga(v[1]-1076,32)*ga(v[2]-34,22)
                if name.startswith('Long temple curl'):k*=1.47
                if name.startswith('Temple') or name.startswith('Sideburn'):k*=1.11
                c=tuple(z*k for z in color('302529'))
                if streak:
                    a0,a1,bias,mix0=streak
                    taper=.99-.51*ease(.35,.86,t)
                    l=clamp(mix0*ease(a0-.105,a0+.13,t)*ease(a1+.047,a1-.315,t)*ga(u-bias,taper)*(.972+.202*g+.147*cos(u*38.3+2.1*seed)))
                    c=lerp3(c,tuple(v*k for v in color('d2c9c4')),clamp(l*1.13))
                colors.append(c)
            rows.append(row)
        obj=grid('%02d  '%self.serial+name,rows,'tress',caps=True,flip=True,colors=colors,sub=1)
        obj['Form']='Combed ridge'
        if not FAST:
            for j in range(stroke*2 if HI else stroke):
                a=mix(-1.29,1.29,rng.random())
                radius=rng.uniform(.031,.086)
                frequency=rng.uniform(3.5,8.1)
                phi=rng.uniform(0,2*pi)
                thick=rng.uniform(.036,.092)
                id=rng.choices([0,1,2,3,4],[18,21,28,22,11])[0]
                i0=int((len(path)-1)*rng.uniform(.01,.22))
                i1=int((len(path)-1)*rng.uniform(.71,1.))
                if streak:
                    a0,a1,bias,mix0=streak
                    if rng.random()<mix0:
                        id=rng.choices([3,4,5,6,7],[5,12,30,30,16])[0]
                        i0=max(i0,int(len(path)*(a0-.1)))
                        i1=min(i1,int(len(path)*(a1+.06)))
                pts2=[];rr=[]
                offset=rng.uniform(.028,.069)
                for index in range(i0,i1+1):
                    t=(index-i0)/max(1,i1-i0)
                    angle=a+radius*sin(frequency*t+phi)
                    p,_,_=surface(index,angle,offset)
                    pts2.append(p)
                    rr.append(.006+thick*sin(t*pi)**.65)
                if len(pts2)>2:
                    # A strand can turn faster than its guide at a sharply
                    # tapering tip. Bound its radius by its own sampling pitch.
                    samples=np.asarray(pts2)
                    samples[1:-1]=.215*(samples[2:]+samples[:-2])+.57*samples[1:-1]
                    delta=np.diff(samples,axis=0)
                    pitch=np.linalg.norm(delta,axis=1)
                    if pitch.min()<.009:continue
                    bends=np.diff(delta/pitch[:,None],axis=0)
                    if np.max(np.linalg.norm(bends,axis=1))>1.41:continue
                    bound=.41*np.minimum(np.r_[pitch[0],pitch],np.r_[pitch,pitch[-1]])
                    self.silk[id].add(samples,np.minimum(rr,bound),4 if not HI else 5)
        return obj
    def wisp(self,keys,r=.31,id=2,pace=6):
        p=sample(keys,pace)
        self.silk[id].add([(x+CX,d,h) for x,d,h in p],[.021+r*sin(t*pi)**.59 for t in fr(len(p)-1)],7 if r>.18 else 5)
    def finish(self):
        for i,p in enumerate(self.silk):
            p.finish('Combed strands • '+str(i)+' / '+self.group.name.split('•')[-1].strip(),'hair'+str(i))
def build():
    material('tress','39  |  Combed locks • pigment','302628',.367,.146,noise=2314,amount=.087,dist=.024,tint=True,anis=.48)
    base_cap()
    import coiffure
    for region in ['nape','temples','crown_waves','forelock']:
        fn=getattr(coiffure,region,None)
        if fn:fn(Locks)
    # Shape every strand with the same 3D envelope, including the tiny
    # flyaways. Restrict the changes to the crown and nape, away from skin.
    for o in [ob for ob in parts if ob.type=='MESH' and ob.users_collection[0].name.startswith('02  /  Hair')]:
        me=o.data
        co=np.empty(3*len(me.vertices),dtype='f')
        me.vertices.foreach_get('co',co)
        p=co.reshape((-1,3)).astype(float)+np.array(o.location)
        x,d,h=p[:,0]/S-CX,D0+p[:,1]/S,GROUND-p[:,2]/S
        def G(a,b):return np.exp(-np.square(a/b))
        def E(a,b,y):
            n=np.clip((y-a)/(b-a),0,1)
            return n*n*(3-2*n)
        z=E(46.,18.,h)
        p[:,0]+=S*( -1.35*z- x*.115*E(47,23,h) + np.sign(x)*E(32,41,abs(x))*(.73*G(h-55,3.1)+1.58*G(h-68,2.5)))
        p[:,1]+=S*(1.92*G(d-1014,14)*G(h-29,6)-E(1087,1104,d)*(4.02*G(h-97,13.)+1.58*G(h-59,14)+.82*G(h-108,7))+1.35*G(h-67,2.)*E(1105,1115,d))
        p[:,2]-=S*(z*(4.11*E(1039,1017,d)+3.71*E(1076,1097,d)+1.61*E(11,34,np.abs(x)))-E(108,118,h)*(.24+.43*np.sin(x*.59)+.31*np.cos(x*.37)))
        # Sideburns follow the plane of the temple and thin at the ear.
        q=E(1031,1054,d)*E(1075,1056,d)*E(68.3,77.2,h)*E(94,86.1,h)
        p[:,0]-=S*np.sign(x)*E(34.,39.,abs(x))*2.51*q
        p[:,1]+=S*E(31.,33.5,abs(x))*E(1061.,1048.,d)*E(66,79,h)*E(95,90,h)*1.33
        p[:,2]+=S*G(d-1028,14)*G(h-31,9.4)*1.04
        me.vertices.foreach_set('co',(p-np.array(o.location)).astype('f').ravel())
        me.update()
    coiffure.relief(Locks)
    for o in [ob for ob in parts if ob.type=='MESH' and ob.users_collection[0].name.startswith('02  /  Hair')]:
        me=o.data
        co=np.empty(3*len(me.vertices),dtype='f')
        me.vertices.foreach_get('co',co)
        p=co.reshape((-1,3)).astype(float)+np.array(o.location)
        x,d,h=p[:,0]/S-CX,D0+p[:,1]/S,GROUND-p[:,2]/S
        crest=15.94*G(h-18,7.73)*E(1076,1037,d)
        back=6.31*G(h-31.6,8.54)*E(1068,1088,d)
        p[:,1]+=S*(crest+back+1.17*G(h-42,6.)*E(1024,1010,d))
        p[:,0]-=S*E(24,43,x)*(1.77*G(h-49,7.)+.79*G(h-66,7.1))
        me.vertices.foreach_set('co',(p-np.array(o.location)).astype('f').ravel())
        me.update()
