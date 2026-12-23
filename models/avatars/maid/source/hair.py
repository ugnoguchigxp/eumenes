"""Sculpted chestnut bob. All sections follow the hair's own curvature.
Hand-traced screen x, profile depth and height control the cuts of the bangs."""
from core import *
from math import radians
from functools import lru_cache
# c,d: radius in the front view, position of the sides, nearest and farthest y
field=pchip([(26.,1.9,782,780,785),(27.,10,782,770,796),(29.,15.9,780,763,803),
   (33.,24.1,777,748,812),(38.,31.6,773,732,820),(46.,40,771,717,829.5),
   (56.,49.6,771,706.6,837.05),(70.,56.8,774,700.1,844.3),
   (86.,62.2,777,696.4,849.6),(105.,67.5,780,697,853.5),
   (124.,71.3,783,703,856.1),(142.,75.2,783,709.5,856.7),
   (159.,78.9,785,717,857.1),(172.,78.95,784,720,855.45),
   (182.,76.44,782,722,852),(193.,68.4,776,724,844.9),
   (202.,58.3,771,722,832.12),(210.,44.,764,720,818.8),
   (219.,37.2,764,722,796.5)])
def point(a,h,push=0):
    w,c,lo,hi=field(h)
    C=cos(a);z=sin(a)
    return (z*(w+push),c-((c-lo if C>0 else hi-c)+push)*C,h)
def tone(h,x,d,u,b,row,*,seed=1.,style='warm',pink=0.,side=1.):
    # Hand-painted streaks on the crown. Highlight zones encircle the model,
    # not the screen; each strand fractures them in a different place.
    root=ease(39.,67.,h)
    t=clamp(.57+.105*row+.206*ga(h-92.,42.)-.58*ease(142,217,h))
    base=cblend('80534b','c7978b',t)
    if style=='silk':base=cblend(base,'e0a78f',.21)
    if style=='cocoa':base=cblend(base,'754043',.29)
    if style=='outer':base=cblend(base,'b58271',.16)
    if style=='liner':base=cblend('774043','bc7979',.44+.32*sin(seed)+.14*ga(h-151.,28))
    if style=='dark':base=cblend('683641','a35961',.35+.22*sin(seed))
    # The inner section separates into a blush-coloured reveal.
    if pink:
        base=cblend(base,cblend('ac5061','ffa3ae',.53+.42*ga(h-162,47)),pink)
    dark=(.565*pow(abs(u),4.8)+.344*ease(.23,-.72,b))*(.74+.26*root)
    shade=.55*ga(h-40,8.14)*ease(40,7,abs(x)) if d<746 else .07*ga(h-33,5)
    base=cblend(base,'522f31',dark+shade)
    tip=ease(149,205,h)
    # Fine fibre value changes follow each lock continuously.
    sat=.031*sin(8*u+seed)+.019*cos(u*16.9+.14*seed)+.011*sin(u*28.12+.03*h+seed)
    sat+=.08*ga(u-.56+.13*sin(.024*h+seed),.144)*ease(102,148,h)
    base=tinted(base,1.+sat+.033*ga(u-.4,.128))
    if style not in ('liner','dark'):
        hi=78.6-.00461*x*x+(.8+2.26*cos(u*4.+seed))*cos(seed+u*2.2)
        hi-=10.7*ease(769,829,d)
        hi+=3.24*ga(x,12.4)*ease(801,842,d)
        hi+=5.2*ga(d-774,29)
        w=2.78+2.07*(.48+.50*cos(7.22*u+seed))
        level=(.311*ga(h-hi,w)+.689*ease(w+.47,w-.54,abs(h-hi)))*(.741+.254*sin(seed+u*6))
        level+=.21*ga(h-hi-1.43,5.52)*ga(u+.238,.122)
        level+=.128*ga(h-hi,12.8)
        level*=ease(-.02,.68,b)*ease(1.,.54,abs(u))
        base=cblend(base,'ffdfd2',level*.645)
        if pink>0:base=cblend(base,'ffd0c5',.264*ga(h-151,41)*pink*ga(u-.32,.218))
    return tinted(base,.621 if style not in ('liner','dark') else .917)
def cap():
    # A turned-under hairline. An opening at the temples keeps the ears visible.
    rows=[];colors=[]
    border=pchip([(0.,74.4),(.214,72.),(.466,78.),(.664,88.),(.954,104.),(1.362,113.5),
         (1.575,109.7),(1.785,117.4),(1.907,169.6),(1.99,183.1),(2.31,185.7),(2.79,191.),(pi,194.)])
    count=168
    ang=[-pi+i*2*pi/count for i in range(count)]
    ends=[border(abs(a)) for a in ang]
    for i in range(66):
        t=i/65;row=[]
        for a,tip in zip(ang,ends):
            h=26.+(tip-26.)*t**1.6
            p=point(a,h,-.23-3.26*ease(32,95,h))
            row.append(p)
            c=cblend('936354','77464b',.23+.65*ease(61,163,h)+.05*cos(18*a+sin(h*.07)))
            colors.append(c)
        rows.append(row)
    for k in fr(9)[1:]:
        row=[]
        for a,h in zip(ang,ends):
            width=mix(3.49,18,k)
            p=point(a,h-5.7*k,-width)
            row.append(p);colors.append(cblend('764149','9c5965',k*.72))
        rows.append(row)
    for i in range(1,43):
        t=i/42;row=[]
        for a,tip in zip(ang,ends):
            h=mix(tip-5.7,52,t)
            p=point(a,h,-18.)
            sc=1.-t**4*.96
            p=(p[0]*sc,mix(770,p[1],sc),h)
            row.append(p)
            colors.append(cblend('733b44','a85b70',.39*ga(h-153.,39.2)+.19*sin(13*a+.015*h)))
        rows.append(row)
    grid('Crown • shaded underlayer',rows,'under',caps=True,orient=True,sub=1,colors=colors)
def bundle(name,points,cols,mat,smooth=True):
    return grid(name,points,mat,caps=True,orient=True,colors=cols,sub=1 if smooth else 0)

counts=0
def crest(name,func,hs,kind='warm',value=0,pink=None,gilt=None,detail=1,edge=1.):
    """Closed tress surface with a swept paint profile and a tapered perimeter."""
    global counts
    counts+=1
    seed=counts*2.2843+.263
    n=36 if detail else 22
    if HI:n+=8
    mesh=[];c=[]
    for h in hs:
        row=[]
        for q in seq(0,2*pi,n)[:-1]:
            u=sin(q);b=cos(q)
            x,d,z=func(h,u,b)
            row.append((x,d,z))
            p=pink(h,u,b) if pink else 0.
            colour=tone(z,x,d,u,b,value,seed=seed,style=kind,pink=p)
            if d>810:
                colour=tinted(colour,1.-.183*ga(z-196,16)*ease(803,838,d))
            c.append(colour)
        mesh.append(row)
    bundle(name,mesh,c,'under' if kind in ('liner','dark') else 'hair')
    def stroke(label,us,material,r,span=(.018,.997),powfade=.52,offset=0):
        H=hs[-1]-hs[0];path=[];rads=[]
        for t in seq(span[0],span[1],max(20,int(H*.78))):
            h=hs[0]+H*t
            u=clamp(us(t),-1,1)
            w=math.sqrt(max(0.,1-u*u))
            path.append(func(h,u,w+offset))
            rads.append(.011+r*max(0,sin(pi*(t-span[0])/(span[1]-span[0])))**powfade)
        pipe(label+' • '+name,path,rads,material,sides=6,sub=0)
    if edge:
        stroke('Edge',lambda t:-.993,'edge',edge*.323)
        stroke('Silhouette',lambda t:.998,'edge',edge*.298)
    if detail>=1:
        stroke('Fibre',lambda t:.62-.124*sin(4.7*t+seed),'silk',.102,(.21,.906),.87,.002)
        stroke('Comb',lambda t:-.75+.141*cos(4.23*t-seed),'edge',.147,(.04,.82),.68)
    if detail>=2:
        stroke('Glint',lambda t:-.369+.091*cos(t*3.5+seed),'honey',.095,(.13,.477),.79,.003)
        stroke('Glissando',lambda t:.20-.16*sin(t*4+seed),'silk',.084,(.19,.932),.88,.003)
        stroke('Twin line',lambda t:.74-.15*sin(5.54*t+seed),'honey',.075,(.523,.976),1.,.001)
    if gilt:
        for us,col,w,span in gilt:stroke('Detail',us,col,w,span,.77,.004)
def straight(name,ctrl,*,s=1,curl=0.,**kw):
    """ctrl row = x,d,h, half breadth, outward depth, normal's turn from -Y in degrees."""
    fld=pchip([(h,x,d,w,r,radians(alpha)) for x,d,h,w,r,alpha in ctrl])
    @lru_cache(maxsize=None)
    def pos(h):return fld(h)
    def fn(h,u,b):
        x,d,w,r,a=pos(h)
        # Camber the ends inward and add a very shallow channel.
        span=w*u
        y=r*powr(b,.81)-curl*(u*u)*w
        return (s*(x+span*cos(a)+y*sin(a)),d+span*sin(a)-y*cos(a),h)
    hs=[]
    for c,v in zip(ctrl,ctrl[1:]):
        n=max(3,math.ceil((v[2]-c[2])/(1.42 if HI else 1.95)))
        hs.extend(seq(c[2],v[2],n)[:-1])
    hs.append(ctrl[-1][2])
    crest(name,fn,hs,**kw)
def cascade(name,s,ctrl,**kw):
    # Angle, breadth, outward position, curvature. Sections wrap around the skull.
    fld=pchip([(h,radians(c),radians(w),p,d) for h,c,w,p,d in ctrl])
    @lru_cache(maxsize=None)
    def pos(h):return fld(h)
    def fn(h,u,b):
        th,w,p,r=pos(h)
        return point(s*(th+w*u),h,p+powr(b,.784)*r)
    intervals=[a[0] for a in ctrl]
    hs=[]
    for h,t in zip(intervals,intervals[1:]):
        hs.extend(seq(h,t,max(3,math.ceil((t-h)/(1.67 if HI else 2.2))))[:-1])
    crest(name+suffix(s),fn,hs+[intervals[-1]],**kw)
def nape():
    for s in (-1,1):
        # Interior petals, visible through the gap between bob and jaw.
        for i in range(6):
            a=116+11.67*i
            e=[198,204,205,207,208,211][i]+1.4*sin(s*i+1)
            cascade('Lining %02d'%(i+1),s,[(84,a-3,.33,-9,.1),(108,a-3,12,-12.,6.2),
              (149,a,14.,-14,8),(176,a+2,13.5,-15,7.),(e-11,a+2,10.8,-14.,5.2),
              (e-4,a+3,4.1,-14.,2.),(e,a+14,.19,-13.2,.087)],
              value=-.5,edge=.41,detail=0,kind='liner',
              pink=(lambda h,u,b:ease(111,190,h)*ease(.1,-.72,b)*.815) if i in (0,2,5) else None)
    # Long pointed undercut, framed by the shorter outside layers.
    cascade('Nape • centre',1,[(75,180,2,-4,1.2),(98,180,23,-7,7),(161,180,30,-7.2,6),
          (194,180,27,-3,4.4),(203,180,16,-2.6,4.4),(209,180,4,-3.1,2.54),(212.1,179.5,.10,-5,.074)],
          kind='cocoa',value=.09,detail=1)
def back():
    for s in (1,-1):
        # At the nape the ink tips cross, as in the drawing.
        cascade('Nape • crossing petal',s,[(61,153,.1,-3,.08),(90,154,14.,-6.,5.4),
            (151,155,22.,-4.,6.9),(178,156,24.,-4.,7),(196,157,22.,-2.,5.7),
            (208,165,12.,1.47,4.93),(214,180,5.31,2.84,2.27),(220.14,192,.21,2.1,.097)],
            value=.17,kind='warm',detail=1)
        cascade('Nape • flick',s,[(66,131,.3,-3,.1),(111,126,18.,-4.,5.7),(167,127,17.,-6.7,5.6),
            (190,131,15.,-5.,4.3),(203,137,9.,-4.1,4.4),(211,144,4.,-2.5,2.6),(215.8,151,.16,-2.36,.054)],
            value=-.39,detail=1)
        cascade('Bob • outer petal',s,[(32.1,119,.4,-4,.12),(41,124,13.,-2.,3.16),
            (65,125,15.4,-2.6,4.38),(113,122.5,16.,-2.65,5.9),(157,120,14.8,-2.4,6.2),
            (180,121,15.7,-2.9,6.),(196,126,9.,-3.4,4.),(205.2,136,.118,-4.04,.085)],
            value=.29,detail=2)
        cascade('Bob • crescent',s,[(27.9,148,.21,-1.1,.09),(34,143,24.,-1.7,2.41),
            (54,140,20.,-2.,4.36),(85,138,16.4,-1.85,5.21),(122,139,14.8,-1.56,5.86),
            (155,140,15.,-1.49,6.33),(175,143,13.8,-1.32,5.87),(193,149,10.7,-1.,4.34),
            (206,154,6.13,.22,3.44),(215.3,160.63,.17,-.3,.128)],
            value=.29,detail=2)
        cascade('Bob • sweeping edge',s,[(27.6,160,.21,-.6,.081),(33,158,22.5,-1.3,2.5),
            (56,154.6,17.8,-.61,4.12),(88,153.25,13.97,-1.02,5.77),(129,152.,12.72,-1.52,6.5),
            (156,153.,14.3,-1.28,6.2),(173,156.,13.6,-1.05,5.54),(187,162.,11.3,-.04,4.92),
            (195,169.9,6.87,.01,3.52),(200.3,180.05,.11,.3,.1)],
            value=.64,detail=2,kind='silk')
        cascade('Bob • part return',s,[(27.,152,.22,-1.35,.082),(31,165,22.3,-.95,1.64),
            (51,167,13.5,-1.17,4.22),(94,169.7,12.5,-1.96,6.33),(139,169.1,12.7,-1.68,7.14),
            (161,170,12.6,-.79,6.7),(186,173.6,7.12,.06,4.85),(198.2,178,.106,.14,.062)],
            value=.41,detail=1)
    cascade('Bob • crown ribbon',1,[(26.8,181,.9,-.26,.12),(29.2,181,18.9,-.62,1.14),
        (40,180,18.4,-.39,2.34),(62,179.99,16.12,-.372,4.04),(95,179.12,15.,-.12,4.83),
        (134,179.22,14.81,.72,5.39),(162,178.51,13.19,.53,5.72),(184,179.16,8.,.59,4.71),
        (194,180.2,4.17,1.27,3.94),(200.34,181,.145,1.81,.058)],value=.62,detail=2,edge=.67)
    for s in (1,-1):
        cascade('Bob • outward flick',s,[(46,106,.1,-1.2,.14),(66,111,17.4,-1.74,4.),
            (106,108.05,15.38,-2.13,5.92),(141,106,13.52,-.17,6.09),(166,104,14.,-.74,6.73),
            (184,108,11.,-1.58,5.21),(198,116,6.4,-1.24,2.9),(205.61,126,.12,-3.92,.053)],
            value=-.42,kind='outer',detail=1)
        straight('Reverse • rose reveal'+suffix(s),[
            (49,813,97,.21,.2,116),(58,817,129,5.08,4.5,121),(60.44,828,159,8.52,6.1,135),
            (57,827,178,8.29,6.18,142),(48.6,823,196,6.9,4.11,144),
            (39.3,816,205.1,5.8,3.48,151),(29.3,801,211.52,.104,.053,159)],s=s,kind='outer',
            pink=lambda h,u,b:ease(118,166,h)*(.63+.357*ga(u-.17,.5)),
            detail=1,edge=.61)
def temples():
    for s in [1,-1]:
        # Outermost arch, with an underlayer of rose and an open gap above the ear.
        side=suffix(s)
        cascade('Bob • ear return',s,[(34,99,.16,-1,.08),(51,103,15.,-2.44,4.4),
            (85,101,13.6,-.77,4.74),(117,111.1,10.11,-1.16,4.82),(146,109.8,12.22,-.53,5.86),
            (172,98.5,12.2,.14,5.58),(188,95,10.25,-1.2,4.36),(199.22,100,3.44,-2.54,2.41),
            (204.62,107.9,.14,-3.13,.065)],value=-.35,detail=2)
        straight('Bob • cinch'+side,[(57,792,88,.11,.1,72),(60,801,112,5.63,5.45,67),
           (61,802.3,139,9.,8.7,52),(64.5,799.,164.,14.9,9.9,64),
           (65.8,792,178,11.53,9.47,73),(62,784.9,192.,8.91,6.58,62),
           (55.5,773.3,199.03,4,4,28),(48.1,761.,202.52,.14,.073,22)],
           s=s,kind='cocoa',detail=2,curl=.17)
        straight('Lining 07'+side,[(49.7,783.11,128.,.057,.047,77),(47.13,780.76,149.,7.49,4.56,82),
             (42.78,779.,171.,9.88,6.24,86),(37.51,775.,192.8,6.37,4.6,87),
             (28.91,767.84,201.04,.13,.081,74)],kind='liner',s=s,detail=1,edge=.67,
             pink=lambda h,u,b:ease(128.,152.,h)*ease(.88,-.33,u)*.927)
        straight('Bob • inner wave'+side,[(46,762,92,.32,.3,39),(50,765,112,8.42,4.67,52),
            (54,764,148,10.7,7.65,43),(54.67,767,171,11.74,6.9,52),
            (49,760,189,7.38,5.9,36),(44.7,754.7,198,4.11,3.1,23),
            (35.8,743.32,205.06,.131,.096,16)],s=s,kind='liner',detail=1,
            pink=lambda h,u,b:.842*ease(126,171,h))
        straight('Bob • peach underlight'+side,[(42,748,99,.2,.17,42),(46,753,116,7.17,5.,51),
             (45.1,753,134.,7.5,5.14,49),(43.15,746.47,163.,7.36,5.66,50),
             (39.46,734,189,5.61,4.72,27),(32,727.17,202.6,4.,2.37,15),
             (27.9,722.54,210.35,.18,.119,4)],s=s,kind='silk',
             pink=lambda h,u,b:ease(90,149,h)*.94,detail=1)
        straight('Bob • cheek frame'+side,[(34.6,739,59,.12,.1,35),
           (42,740,78,10.,5.6,44),(47.33,747,100.,13.,8.94,47),
           (51.7,752.04,126.,13.4,10.,49),(54.6,753.28,149,12.7,9.18,50),
           (54.2,747.62,166,10.4,8.15,49),(48.74,739.64,184.,9.64,6.71,37),
           (42.61,735.04,197.,7.51,4.84,27),(36.3,729.27,205.4,5.28,3.52,22),
           (30.63,725.15,210.55,3.44,2.1,17),(22.87+s*.74,719.58,213.89,.095,.061,11)],
           s=s,curl=.143,kind='silk',detail=2,
           pink=lambda h,u,b:ease(114,164,h)*ease(.064,.56,u+.24*ease(165,212,h))*.98)
        straight('Temple • fine point'+side,[(33.5,724,88.27,.12,.09,23),
             (39,732,104.6,4.26,3.93,37),(43.,742.3,120.2,6.35,3.9,48),
             (42.47,740.1,134.3,3.88,3.52,38),(38.,732.5,145.6,3.19,2.,25),
             (33.,727.5,151.36,1.74,1.16,21),(29.,723.7,154.16,.081,.047,17)],
             s=s,kind='silk',detail=1,edge=.98)
        cascade('Bob • at the band',s,[(34,82,.28,-.3,.14),(42.5,85,18.,-2,3.5),
             (61.,81,20.,-2.3,5.),(101.,79.,16.,-1.72,5.5),(120,74.,11.4,-1.,5.51),
             (147,75,9.41,-1.,5.),(172,74,8.64,-1.8,4.3),(193,70,4.4,-2.8,3.1),(201.78,62.51,.131,-4.62,.077)],
             value=.14,detail=2)
def fringe():
    # Pointed, ribbon-shaped bangs. The two outer lobes part above the brows.
    for s in (1,-1):
        post=suffix(s)
        straight('Fringe • temple veil'+post,[(6,739,35.56,.14,.12,11),
           (21.,733.2,42,9.3,5.45,18),(34.,726.3,56.25,14.9,8.6,30),
           (43.,727.6,78.,17.7,11.5,42),(50.37,736.83,103.2,19.33,12.2,53),
           (57.4,749.46,123.3,19.2,12.12,54),(66.95,770.8,137.,17.62,10.05,63),
           (74.7,790.36,142.2,9.7,5.12,62),(79.96,801.6,145.58,.21,.12,65)],
           s=s,curl=.22,detail=2,value=.46)
        straight('Fringe • crown sweep'+post,[(3,730,37.95,.11,.121,12),
           (12.,722.3,42.42,8.4,4.47,17),(23.,713.19,53.11,13.27,6.38,23),
           (31.69,706.24,70.4,13.94,8.04,27),(36.15,707.48,86.12,14.6,9.46,33),
           (39.3,714.89,101.47,12.7,8.56,42),(41.74,724.1,113.3,8.56,6.58,43),
           (43.6,735.,121.4,3.31,3.35,43),(47.1,748.,126.48,.121,.078,46)],
           s=s,curl=.247,detail=2,value=.43,kind='silk')
        straight('Fringe • parting'+post,[(1.6,729,38.07,.25,.14,7),
           (10.4,716.47,44.6,5.53,4.03,13),(17.26,707.13,57.4,8.67,5.31,15),
           (20.21,702.83,72.54,7.74,5.77,18),(26.25,704.8,87.16,6.59,5.14,23),
           (30.82,710.2,98.63,4.61,3.27,31),(36.55,719.2,109.6,2.93,2.1,34),
           (41.,730.2,117.87,.081,.051,37)],s=s,curl=.13,detail=1,value=-.24)
    straight('Fringe • centre shadow',[(1,734.1,36.26,.16,.147,3),(1.6,717.2,46.4,12,5.,3),
        (2.4,707.7,65,20.7,6.3,3),(1.75,703,81,20.47,7.8,3),
        (.4,702.,98,13.15,7.12,3),(.3,702.2,107,10.04,4.25,4),
        (.24,704.11,114.23,4.86,2.63,2),(-.18,709.,119.75,.12,.06,2)],kind='outer',detail=1,curl=.14)
    straight('Fringe • right tuft',[(1.6,729.6,39.2,.23,.128,4),
        (7.,709.7,51.4,7.76,6.54,8),(10.45,701.22,73.5,10.2,6.54,9),
        (12.5,699.4,92.,7.29,5.7,10),(13.47,701.4,107.7,2.74,3.26,10),
        (11.58,704.85,116.48,2.04,2.29,9),(10.21,710.52,121.7,.14,.092,8)],
        kind='warm',detail=2,curl=.182)
    straight('Fringe • left tuft',[(-2,727.,39.8,.14,.103,-5),(-8.6,711.64,50.2,7.46,5.06,-9),
        (-13.8,702.57,65.66,8.74,6.6,-10),(-15.3,699.47,82.,8.05,6.27,-12),
        (-15.7,700.56,101.34,3.47,4.16,-10),(-12.74,703.95,115.07,2.06,2.13,-8),
        (-10.21,708.9,121.31,1.03,1.15,-6),(-7.1,712.65,125.7,.104,.072,-7)],
        kind='outer',detail=1,curl=.137)
    straight('Fringe • signature lock',[(.77,726.,39.14,.11,.093,-8),
        (-3.22,710.85,48.8,8.27,4.15,-5),(-5.23,701.34,62.63,12.46,5.56,-3),
        (-3.38,698.46,78.74,14.07,6.51,-1),(-1.94,696.07,96.07,12.51,5.76,1.3),
        (.08,698.91,109.2,10.77,5.22,3.),(2.41,702.76,119.04,6.22,4.18,6),
        (5.92,707.66,125.36,2.82,2.17,10),(11.67,710.14,128.64,.083,.056,10)],
        kind='silk',value=.47,curl=.182,detail=2)
    straight('Fringe • brush stroke',[(1.4,722.6,40.8,.061,.09,0),(-3.,703.4,54.09,1.45,1.02,-5),
        (-3.52,693.27,73.16,1.22,1.03,0),(-1.47,690.4,90.,1.54,1.18,0),
        (3.38,692.04,103.,1.21,1.04,4),(12.,699.58,114.4,.047,.044,8)],
        kind='silk',detail=0,edge=.34,value=1.1)
def build():
    group('02  /  Undercoat');cap();nape()
    group('02  /  The bob');back();temples()
    group('02  /  Side-swept bangs');fringe()
    whisps()
    import hairlines
    hairlines.build()
def velvet_line(label,ctrl,shade='hair',weight=1.,line=True):
    pts=sample(ctrl,6)
    radii=[max(.021,pt[3]) for pt in pts]
    v=[];f=[];cs=[];sides=14
    tubegeo(v,f,[p[:3] for p in pts],radii,sides)
    for i,p in enumerate(v):
        n=i//sides;t=n/(len(pts)-1)
        q=i%sides
        c=cblend('5b322f','bd8879',.44+.54*abs(sin(1.*pi*q/sides)))
        c=cblend(c,'f5c9b4',.25*ga(q-6,1.33))
        if shade=='rose':c=cblend(c,'f99faf',.721)
        cs.append(tinted(c,weight))
    make(label,v,f,shade,colors=cs,sub=1)
    if line:
        for j in [0,7]:
            linepts=[v[n*sides+j] for n in range(len(pts))]
            pipe('Contour • '+label,linepts,[min(.174,r*.097) for r in radii],'edge',sides=5)
def whisps():
    group('02  /  Individual curls')
    velvet_line('Ahoge • crown curl',[(-.23,729.,39.85,.312),(9.86,719.52,35.18,1.59),
       (19.95,715.56,29.73,2.69),(24.1,715.83,21.14,3.12),
       (23.86,719.71,13.64,2.88),(19.76,725.63,7.84,2.36),
       (11.46,730.89,4.85,1.54),(4.07,736.09,5.18,1.16),
       (-2.27,741.5,8.17,1.04),(-3.14,744.6,11.48,.617),(-2.02,746.37,14.61,.069)],weight=.96)
    velvet_line('Forelock • airy end',[(-1.66,722,39,.1),(-10.82,709.84,53.2,1.4),
        (-13.8,693.85,75.34,1.14),(-14.75,685.87,99.37,.86),
        (-13.42,685.65,119.7,.73),(-8.38,688.32,128.92,.48),(-6.05,694.15,129.91,.05)],weight=.88)
    velvet_line('Forelock • return',[(-5.91,713.33,49,.095),(-9.21,700.81,66.17,1.07),
        (-10,693.83,94.12,1.52),(-8.74,695.29,115.57,1.34),
        (-5.62,696.82,123.71,.61),(-1.24,702.14,128.53,.042)])
    for s in (-1,1):
        suf=suffix(s)
        def line(label,pts,**kw):
            velvet_line(label+suf,[(x*s,d,h,r) for x,d,h,r in pts],**kw)
        line('Outside wisp',[(59.46,798.36,83.8,.14),(65.11,799,96.,.839),
          (75.95,802,124.7,1.12),(87.6,807.,153.29,1.24),(91.22,810.6,172.4,.954),
          (87.76,810.69,181.,.77),(79.41,808.,185.17,.69),(74.,807.4,182.5,.077)],weight=.967)
        # Two curved, tapered sections follow the part and return at the nape.
        # Their breadth follows the scalp. They are not loose cylindrical strands.
        straight('Bob • swept fall'+suf,[(26.,828.21,65.,.16,.09,157),(32.61,845.21,103.,5.18,2.62,155),
           (35.03,850.51,134.,7.18,3.67,157),(36.21,852.17,150.64,7.05,3.28,154),
           (36.23,851.18,171.,5.77,3.18,153),(33.76,846.15,185.31,5.23,2.81,154),
           (26.66,839.2,197.51,4.41,2.29,158),(18.8,827.48,208.3,2.11,1.14,165),
           (12.17,820.34,214.48,.119,.055,166)],s=s,curl=.14,detail=2,kind='outer',edge=.91)
        straight('Nape • forward return'+suf,[(10.5,835.,63.22,.23,.092,173),(12.66,853.71,109.47,6.41,3.49,174),
           (14.7,859.04,137.,6.58,3.17,174),(16.82,861.29,160.,7.02,3.59,175),
           (17.06,861.7,174.3,6.75,3.18,167),(17.56,858.85,186.78,5.54,3.2,165),
           (15.04,852.82,196.57,4.73,2.71,166),(9.7,844.83,203.36,2.09,1.51,168),
           (6.14,835.14,207.3,.11,.066,169)],s=s,curl=.14,value=.317,detail=2,edge=.859)
        line('Flyaway • behind ear',[(46.,784.,53.5,.077),(62.,782.,88.9,1.34),
             (77.52,798.,138.,1.59),(82.13,803.05,163.7,1.39),
             (79.53,788.43,189.2,1.31),(72.32,779.96,198.07,.953),(65.76,766.06,199.05,.06)])
        line('Nape • loose thread',[(34.21,827.09,97.,.083),(41.28,844.6,139.,.646),
             (44.87,846.07,163.,.812),(42.77,836.9,185.4,.621),(37.2,826.42,198.8,.548),
             (25.39,815.4,208.04,.065)],weight=.85)
        line('Inner blush • fine',[(48.3,752.3,123.,.23),(44.5,749.,143.,1.23),(41.4,748.66,162.,1.18),
          (37.7,744.3,179.16,1.05),(30.9,737.45,196.73,.55),(26.11,732.88,200.88,.056)],shade='rose')
        line('Bob • feather',[(71,789.27,119.45,.12),(76.28,808.22,153.34,2.24),
            (76.13,808.74,178.8,2.11),(70.75,804.5,194.,2.04),(60.87,796.23,203.62,1.42),
            (52.61,783.2,205.75,.065)],weight=.833)
        line('Side curl • inner',[(48.31,758.,113.,.14),(49.11,755.,143.,1.28),
            (46.03,746.,180.53,.79),(38.54,735.6,197.48,.553),(32.77,729.4,202.98,.067)],weight=.94)
        line('Nape • a fine end',[(42,791,186,.12),(39.56,783,200.,1.48),
             (34.,773.56,207.41,.92),(25.44,764.24,211.97,.066)],weight=.796)
        # Swept wing in front of the lower part of the ear.
        straight('Temple • swooping wing'+suf,[(39.4,712.,87.01,.04,.032,32),
            (43.4,717.5,104.,5.24,4.21,38),(50.26,731.56,119.3,8.39,6.79,42),
            (58.1,745.9,130.85,10.64,7.75,54),(65.,759.83,136.,10.13,7.03,58),
            (72.11,777.09,139.18,8.81,6.89,66),(78.06,792.1,142.24,5.14,4.04,70),
            (80.48,802.62,144.86,.08,.066,71)],s=s,curl=.24,value=.18,detail=1)

        straight('Bob • jaw return'+suf,[(39.8,751.5,114.32,.15,.076,43),
            (43.76,747.13,138.4,4.16,3.38,47),(43.36,739.74,161.6,4.88,3.16,46),
            (42.28,733.94,176.8,4.46,3.42,37),(39.21,729.28,191.52,3.11,2.07,28),
            (34.88,726.92,199.32,1.87,1.37,22),(29.37,722.83,204.11,.073,.053,19)],
            s=s,kind='silk',value=.45,curl=.116,detail=1,edge=.67,
            pink=lambda h,u,b:ease(.7,.11,u)*.47*ease(124.,168.,h))
        line('Bob • flick across collar',[(39.66,732.66,189.,.065),
             (35.44,730.61,198.76,.71),(30.27,726.07,206.25,.64),
             (24.13,721.11,211.17,.425),(19.38,718.25,211.98,.038)],weight=.82)
        line('Temple • inner curve',[(51.19,743.16,122.41,.09),(49.68,738.56,147.45,.906),
            (46.04,731.81,172.84,.891),(40.23,729.29,189.19,.44),(35.56,724.88,196.37,.065)],weight=.946)
