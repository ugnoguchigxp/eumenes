"""Open tailored jacket. Rings trace both flanks, the hem arc and centre vent."""
from core import *
from notions import button,cloth_rect
# height | half breadth | front datum | centre back | front cut | squareness
draft0=pchip([
 (128,25.75,1049,1095.41,25.23,.96),(133,28.6,1045,1097.67,27.53,.96),
 (140,33.3,1039.5,1100.78,28.37,.944),(146,39.32,1036,1104.76,29.05,.927),
 (151,47.12,1033.5,1108,29.24,.905),(156,57.44,1030.4,1111,29.05,.90),
 (162,71.12,1027.2,1114,28.95,.895),(168,87.62,1024,1117,28.63,.892),
 (173.87,103.31,1020.1,1120.1,28.5,.892),(177,104.1,1018,1121.4,28.7,.9),
 (188,101.5,1011,1124.45,28.35,.898),(205,97,1002.8,1126.65,27.2,.886),
 (226,91.7,994.3,1125.3,25.8,.865),(241,88,989.9,1122,24.65,.854),
 (259,85.2,986.7,1115.6,23.55,.86),(280,80.4,982.9,1108.8,22.55,.86),
 (296,77.5,980,1103.1,22.05,.867),(308,75.9,979.55,1100.35,21.62,.86),
 (322,75.15,979.4,1099.1,21.45,.858),(338,75.62,978.7,1099.9,21.72,.857),
 (356,77.7,977.5,1102.7,22.5,.865),(376,81.97,976.1,1106.66,23.84,.868),
 (396,86.04,974.7,1110.1,25.3,.88),(417,90.4,973.6,1113.2,27.93,.87),
 (439,93.7,972.43,1115.05,31.38,.853),(453,95.1,972.45,1115.77,34.75,.84),
 (462,95.9,972.8,1116.06,38.67,.835),(469,96.35,973.55,1116.28,43.65,.832),
 (473,96.61,974.54,1116.48,49,.83),(475.4,96.78,975.31,1116.55,58.7,.83)])
chest_adjust=pchip([(130,0.),(143,1.3),(150,3.2),(159,5.3),(175,5.2),(196,4.1),(216,3.45),(235,2.65),(258,1.35),(276,.02),(309,-1.7),(364,-.91),(396,.1),(435,0.),(475,0.)])
def draft(h):
    w,p,b,e,k=draft0(h)
    return (w,p+chest_adjust(h),b,e,k)
roll_w=pchip([(127,26),(134,34),(141,48),(148,63.2),(156,80.56),(164,95),(171,104.3),(175,106.6),(181,105.58),(191,101.6),(211,91.)])
def arc(x,w,k,h):
    q=clamp(abs(x)/w)
    f=(w/max(w,roll_w(h)))**(2/k)
    return max(0.,1-f*q**(2/k)-(1-f)*q**14)**(.5*k)
def coat_y(x,h,back=False):
    w,p,b,edge,k=draft(h)
    c=(b+p)*.5;r=(b-p)*.5
    q=clamp(abs(x)/w)
    v=arc(x,w,k,h)
    return c+r*v if back else c-r*v
def relief(x,h,b):
    if b:
        f=ga(x,1.07)*.71+ga(x,4.0)*.26
        f+=.58*ga(x-dart(h,True),1.15)*ease(220,274,h)
        f-=.97*ga(h-222,47)*ga(x-40,25)
        f+=.64*ga(h-276+.46*(x-72),7)*ga(x-71,12)
        f+=.60*ga(h-279-.5*(x-72),9)*ga(x-68,15)
        f-=.65*ga(x-18,11)*ga(h-430,40)
        return -f
    v=.32*ga(x-dart(h),.84)*ease(225,249,h)*ease(373,358,h)
    v+=.76*ga(h-266-.63*(x-72),6)*ga(x-75,14)
    v-=.47*ga(h-260-.63*(x-72),8)*ga(x-70,14)
    v+=.52*ga(x-52,5.5)*ga(h-403,37)
    v-=.72*ga(x-38,13)*ga(h-445,49)
    v+=.36*ga(h-319-.08*x,6)*ga(x-28,8)
    return v
def dart(h,b=False):
    w=draft(h)[0]
    return w*((.70 if b else .673)+.039*ease(305,470,h))
def front(x,h,off=0):
    return (x,coat_y(x,h)+relief(abs(x),h,False)-off,h)
def back(x,h,off=0):
    return (x,coat_y(x,h,True)+relief(abs(x),h,True)+off,h)
def line(h,a,s,off=0.,neck=False):
    w,p,b,edge,k=draft(h)
    x=w*abs(sin(a))**k
    e=cos(a)
    d=(b+p)*.5-(b-p)*.5*copysign(arc(x,w,k,h),e)
    d+=relief(x,h,e<0)*ease(.05,.45,abs(e))
    # The single vent separates towards the bottom; the hem curves down at the opening.
    x+=ease(329,475,h)*ga(a-pi,.52)*1.25
    z=h-ease(406,475,h)*(.72*max(0,-e)+1.56*ga(a-pi/2,.59))
    if not neck:
        off-=ease(154,132,h)*ease(2.68,1.6,a)*2.05
        z+=ease(148,132,h)*ease(2.95,1.6,a)*7.8
    return (s*(x+off*sin(a)),d-off*e,z)
def angle(x,h):
    w,p,b,edge,k=draft(h)
    return math.asin(clamp(x/w)**(1/k))
def opening(h,s,off=0):
    return line(h,angle(draft(h)[3],h),s,off)
def jacket_lining(x,d,h):
    w,p,b,_,_=draft(h)
    return (.98*x,d+.025*((p+b)*.5-d),h)
def collar_lining(x,d,h):
    return (.977*x,d+.025*(1069.-d),h+.72)
def shell(s):
    suf=suffix(s)
    levels=[132,133.1,135,138,142,146,150,154,158,162,165,168,170.5,172.6,173.6,175,177,181,186,191]+seq(196,320,21)+seq(325,421,16)+[429,436,442,448,453,457,461,464,467,469,471,472,473,474,474.83,475.4]
    def row(h):
        w,p,b,edge,k=draft(h)
        low=angle(edge,h)
        # Add close support rows around both pressed edges.
        A=[low,low+.008,low+.019]+seq(low+.035,pi/2,39)+seq(pi/2+.034,pi-.039,47)+[pi-.019,pi-.007,pi]
        return [line(h,a,s) for a in A]
    rows=[row(h) for h in levels]
    grid('01  Jacket • princess cut'+suf,rows,'suiting',False,sub=1,lining=jacket_lining,flip=s>0)
    pipe('02  Skirt • folded edge'+suf,[opening(h,s,-.33) for h in seq(291,454,55)+seq(455,475.35,25)]+[add(p,(0,0,-.23)) for p in rows[-1][2:]],.426,'suiting',sides=7)
    # front and back suppression darts
    for b in (False,True):
        fn=back if b else front
        path=[]
        for h in seq(210 if not b else 244,359.75 if not b else 473.62,92):
            x=dart(h,b)
            path.append(fn(s*x,h,.025))
        rad=[.205*ease(0,9,i)+.007 for i in range(len(path))]
        pipe('03  Back balance'+suf if b else '03  Chest dart'+suf,path,rad,'edging')
    pipe('04  Side body seam'+suf,[line(h,1.743,s,.025) for h in seq(249,475,84)],.258,'edging')
    # Shoulder line starts beneath the collar.
    pipe('05  Shoulder'+suf,[line(h,pi*.515,s,.05) for h in seq(141,173.67,38)],.27,'edging')

# Shoulder gorge and long folding lapel with a padded roll.
lap_in=pchip([(0,28.74,150.4),(.185,28.55,175),(.39,27.14,205),(.62,24.86,244.3),(.825,22.82,275),(.942,21.93,296),(1,21.63,308.3)])
lap_out=pchip([(0,63.66,180.34),(.16,58.65,198.45),(.35,51.57,221.93),(.54,42.42,246.64),(.735,32.1,271.5),(.883,25.89,290.4),(1,21.93,308.3)])
def lap_point(s,u,t,offset=0):
    x0,h0=lap_in(t);x1,h1=lap_out(t)
    x=mix(x0,x1,u)
    h=mix(h0,h1,u)+4.35*sin(pi*u)*ease(.135,0,t)
    # Padded roll, catching the key light at the folded edge.
    lift=(2.22+1.84*ga(u-.054,.282)+.39*ga(u-.95,.26))*min(1.,1.16-1.11*ease(.68,1,t))
    return front(s*x,h,lift+offset)
def lapel(s):
    suf=suffix(s)
    cloth_rect('06  Lapel • roll'+suf,lambda u,t:lap_point(s,u,t),'revere',1.45,.41,rows=32,cols=18,flip=s>0,corners=.024,lining=lambda x,d,h:(x,d+1.43,h))
    pipe('07  Lapel • pick edge'+suf,[lap_point(s,1,t,-.11) for t in fr(54)],.226,'revere')
    if s>0:
        start=lap_point(1,.785,.085,.125)
        end=lap_point(1,.526,.100,.125)
        pipe('08  Lapel • flower slit',[lerp3(start,end,t) for t in fr(10)],.395,'edging')
        for k in [-1,1]:pipe('08  Lapel • bound end '+str(k),[add(lerp3(start,end,t),(0,-.03,k*.42)) for t in fr(10)],.156,'thread')
def collar(s):
    suf=suffix(s)
    # Two independently drawn edges of the standing collar. A single
    # ruled panel flows round the neck, rolling over to the notch.
    pattern=[
       (0,1097.67,128.71, 0,1105.56,144.34),
       (10.8,1096.5,129.18, 15.72,1104.67,144.66),
       (21.35,1090.6,130.64, 29.7,1100.2,145.84),
       (26.92,1082.58,133.25, 37.59,1092.78,147.63),
       (28.69,1072.15,136.31, 42.3,1077.01,150.22),
       (29.27,1060.88,139.95, 47.1,1059.37,154.76),
       (29.34,1051.13,143.47, 53.85,1044.26,159.55),
       (29.22,1044.54,146.35, 57.8,1036.4,164.66),
       (29.06,1039.6,148.85, 59.87,1031.89,168.12)]
    # One continuous rounded surface from nape to the seam over the lapel.
    # Interpolate each warp right to its own point on the curved gorge.
    cols=[]
    U=[0,.013]+seq(.04,.96,27)+[.988,1]
    for u in U:
        knots=[]
        for i,p in enumerate(pattern):
            t=i/8
            x,d,h=lerp3(p[:3],p[3:],u)
            bulge=sin(pi*u)*(.78+1.14*sin(t*pi))
            x+=bulge*sin(pi*t)
            d+=bulge*cos(pi*t)
            dest=lap_point(s,.009+.552*u,0,.121)
            a=ease(5,8,i)
            if a>0:
                v=front(x,h,2.55+1.40*ga(u,.45))
                d=mix(d,v[1],a*(.54+.08*u))
            knots.append((s*x,d,h))
        # Keep a sharp corner at the outside of the notch, softer at the roll.
        k=knots[-1]
        v=lerp3(knots[-2],k,.87)
        knots.insert(-1,v)
        knots.extend([lerp3(k,dest,.136),lerp3(k,dest,.59),dest])
        cols.append(sample(knots,5))
    rows=[list(r) for r in zip(*cols)]
    grid('09  Collar • upper gorge'+suf,rows,'revere',False,sub=1,lining=collar_lining,flip=s>0)
    # The binding rolls into the top seam at the point. End one
    # stitch short of the tight return to leave the sharp corner uncorded.
    edge=[q[-1] for q in rows[:-17]]
    pipe('10  Collar • outer roll'+suf,edge,[.021+.217*ease(len(edge)-1,len(edge)-6,j) for j in range(len(edge))],'revere')
def pockets(s):
    suf=suffix(s)
    # Each hip flap wraps well around the flank and is visible from the rear.
    def point(u,v,e=0):
        h=361.45+22.53*v+.43*sin(u*pi)
        a0=angle(56.42+2.76*v,h)
        a1=pi-angle(65.2+3.62*v,h)
        a=mix(a0,a1,u)
        return line(h,a,s,1.81+1.36*v+.14*sin(v*pi)+e)
    cloth_rect('11  Hip pocket • flap'+suf,point,'welt',1.6,.53,rows=11,cols=38,corners=.096,flip=s>0,lining=jacket_lining)
    pipe('12  Hip pocket • mouth'+suf,[line(359.47,mix(angle(55.9,360),pi-angle(65,360),u),s,.43) for u in fr(56)],.62,'edging')
    pipe('13  Hip pocket • rolled edge'+suf,[point(u,.017,.07) for u in seq(.017,.982,56)],.247,'thread')
    if s>0:
        def chest(u,v):
            x=44.35+38.1*u+.23*v;h=221.61-3.95*u+10.58*v
            a=angle(x,h)
            return line(h,a,s,1.22+.29*sin(pi*v))
        cloth_rect('14  Breast pocket • slant',chest,'welt',1.19,.29,rows=7,cols=22,corners=.07,lining=lambda x,d,h:(x,d+1.2,h))
        pipe('15  Breast pocket • lip',[chest(u,.009) for u in fr(34)],.308,'thread')
        pipe('16  Breast pocket • recess',[add(chest(u,0),(0,.44,-.56)) for u in fr(34)],.44,'crease')
def stand_off(ob):
    # Measured in the profile where the front follows the breastbone
    # and the outer layers turn away on either side of the knot.
    for v in ob.data.vertices:
        x,d,h=px(v.co+ob.location)
        v.co.y+=S*falloff(h)*ease(1081.,1037.,d)*ease(101.,52.,abs(x))
    ob.data.update()
falloff=pchip([(123,0.),(132,1.),(144,10.6),(149,14.48),(160,12.05),(168,11.53),
               (180,10.6),(193,7.34),(203,5.96),(211,4.7),(220,2.9),(230,1.18),
               (241,.65),(258,.41),(266,.07),(282,.04),(321,.25),(375,0.)])
def build():
    group('03  /  Coat • body')
    for s in [1,-1]:shell(s)
    # Dark underlap behind the slit, widening from waist to hem.
    cloth_rect('Centre vent • underlap',lambda u,t:back(mix(-4.65,4.65,u),mix(305,474.55,t),-2.22),'void',1,.24,rows=32,cols=5,flip=False)
    pipe('Back • centre seam',[back(0,h,.06) for h in seq(136,365,84)],.39,'crease')
    group('03  /  Coat • collar and pockets')
    for s in (1,-1):
        lapel(s);collar(s);pockets(s)
    group('03  /  Coat • buttons')
    for i,(x,h,r) in enumerate([(26.57,318.98,4.57),(28.49,366.52,4.72)]):
        button('Horn %d'%(i+1),front(-x,h,.18),(-.26,-1,0),r)
        for z,m,v in [(0,'crease',.35),(.54,'edging',.205),(-.54,'thread',.155)]:
            pipe('Bound buttonhole '+str((i+1,z)),[front(xd,h+z-.055*(xd-x),.07) for xd in seq(x-2.75,x+7.44,12)],v,m)

    for ob in parts:
        if ob.type=='MESH' and ob.users_collection[0].name.startswith('03  /  Coat'):stand_off(ob)
