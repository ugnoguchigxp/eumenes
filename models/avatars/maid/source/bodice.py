"""Fitted navy dress, gathered front, crossed apron braces and collar."""
from core import *
from functools import lru_cache
# Neckline to waist. Width, front, side landmark, rear and superellipse exponent.
bodice=pchip([(190,22.3,734.12,756.66,779.5,.981),(196,31.,731.,757.,783.,.94),
    (201.,44.6,728.43,758.,786.,.90),(206.,58.93,725.93,759.71,789.28,.86),
    (214.,74.58,721.6,761.22,793.14,.80),(224.,80.11,716.62,761.41,796.5,.81),
    (237.,78.58,710.24,758.76,798.3,.861),(249.,73.3,702.8,755.7,799.22,.874),
    (262.,71.8,693.83,750.9,799.03,.858),(274.,72.79,682.32,745.24,797.18,.832),
    (284.,73.8,673.61,742.48,794.71,.81),(296.,73.64,668.41,740.7,793.28,.79),
    (300.,73.,668.1,740.34,792.3,.793),(307.,70.9,669.21,739.41,790.66,.805),
    (316.,66.7,672.81,738.73,787.59,.834),(326.,61.1,679.72,737.54,783.92,.859),
    (338.,55.,690.54,734.17,779.99,.91),(345.,52.19,693.6,734.26,777.31,.964),
    (355.,49.,695.24,734.22,775.23,.971),(366.,50.,694.,735.,776.,.984),(376.,53.,695.,737.,779.,1)])
def relief(x,h):
    return (1.14*ga(x,11.2)*ga(h-293,28)-1.29*ga(abs(x)-31,20)*ga(h-292,29)
           +.554*ga(h-327-.212*abs(x),3.16)*ga(abs(x)-42,15))
def surface(x,h,back=False):
    w,lo,c,hi,p=bodice(h)
    a=clamp(abs(x)/w)
    vz=(max(0.,1-a**(2./p)))**(p/2)
    if back:return c+(hi-c)*vz-.55*ga(x,1.61)*ease(205,227,h)
    return c-(c-lo)*vz+relief(x,h)
def body():
    group('06  /  Dress')
    rows=[];cs=[]
    for h in sorted(set([*seq(190,376,86),190.7,375.1])):
        w,lo,c,hi,p=bodice(h)
        row=[]
        for j in range(144):
            a=2*pi*j/144
            x=w*powr(sin(a),p);back=cos(a)<0
            D=surface(x,h,back)
            shift=1.17*ga(h-334+13*abs(sin(a)),3.4)*ga(abs(sin(a))-.924,.131)
            x-=shift*sin(a)
            x*=1.-.117*ease(333,349,h)
            D=mix(D,734.,.105*ease(335.,350.,h))
            z=h+max(0.,(221.-h)/31.)*(7.5+13.78*max(0,cos(a))**2.)
            if z>h:
                x*=1.-.2*ease(203.,190.,h)
                D=surface(x,z,back)
                D=mix(D,756.9,.36*ease(202.,190.,h))
            row.append((x,D,z))
            val=.255*ga(abs(x),1.66)*back+.326*ga(h-214,10)+.353*ga(h-339.3,6.5)
            val+=.086*ga(x-41.,10)*ga(h-292,32)+.231*shift
            cs.append(cblend('34334e','141425',val))
        rows.append(row)
    grid('Dress • bodice',rows,'navy',caps=True,flip=True,sub=1,colors=cs)
    pipe('Centre back • pin seam',[(0,surface(0,h,True)+.62,h) for h in seq(211,354,100)],.366,'navy2',sides=7)
bib_width=pchip([(247,57.17),(257,60.65),(271,64.45),(285,68.56),(296,69.92),
                 (309,67.6),(323,60.45),(337,50.57),(347,46.3)])
def bib_offset(x,h):
    u=abs(x)/bib_width(h)
    t=clamp((h-250.)/95.)
    alpha=ga(u-(.55+.182*(1-t)),.039)
    beta=ga(u-(.386+.125*(1-t)),.037)
    fold1=ga(u-.69-.078*(1-t),.056)
    gather=ga(u-.77,.073)+.786*ga(u-.54,.049)+.667*ga(u-.406,.048)
    dd=1.74*ease(303,346,h)*(alpha+beta)+1.33*ga(h-254.3,7.8)*gather
    shade=clamp(.53*ease(295,342,h)*(.91*alpha+.64*beta+.54*fold1)+.47*ga(h-254,7.3)*gather)
    shade+=.19*ga(h-330.33+.029*x*x/5,21)+.118*ga(h-305.8-.14*abs(x),12.11)
    line=ga(u-.516-.107*(1.-t),.017+.009*(1.-t))+.847*ga(u-.793+.028*t,.021)
    shade+=.34*line*ease(286.,336.,h)+.167*ga(h-306.31+.00634*x*x,3.62)*ease(52.,9.,abs(x))
    dd+=.935*line*ease(286.,331.,h)
    shade+=.125*ga(h-249,7.75)+.19*ga(h-340,3.69)
    return -3.23+dd+7.12*ease(334.,345.,h),shade
def bibD(x,h):return surface(x,h)+bib_offset(x,h)[0]
def bib():
    group('05  /  Bib and pearls')
    def fn(u,v):
        q=u*2-1
        h=mix(249.66+1.437*q*q,346.7-1.78*q*q,v)
        x=bib_width(h)*q
        return x,bibD(x,h),h
    def pigment(u,v,pt):
        x,d,h=pt
        return cblend('fbefe8','a97c6d',bib_offset(x,h)[1])
    rectfill('Bib • pin tucks',fn,100,46,'ecru',paint=pigment)
    def bind(u,v):
        x,d,h=fn(u,v*.058)
        return x,d-.74+.57*v,h
    rectfill('Bib • bound neck',bind,100,6,'taffeta',direction=.83)
    for t in (0.,1.):
        pipe('Bib • bound seam '+str(t),[bind(u,t) for u in fr(138)],.265,'stitch',sides=6)
    def front(x,h):return surface(x,h)-(1.17+4.323*ease(237.4,249.,h)-4.7*ease(333.,345.,h))
    width=pchip([(201.,1.4),(209.4,3.11),(222.,10.71),(229,11.85),(252,12.57),(293,14.4),(311,13.8),(340,11.24),(348,11.4)])
    def trim(u,v):
        h=209.31+v*137.44;x=width(h)*(u*2-1)
        return x,front(x,h)-.27*sin(u*pi),h
    rectfill('Dress • front placket',trim,21,87,'navy',direction=1.42)
    for s in (-1,1):
        for i,off in enumerate([.034,.21]):
            path=[]
            for v in fr(138):
                x,d,h=trim(.5+s*(.5-off),v)
                path.append((x,d-.112,h))
            pipe('Placket • %s'%('edge' if not i else 'tuck')+suffix(s),path,.364 if not i else .274,'navy2',sides=7)
    for i,(h,r) in enumerate([(211.67,3.06),(253.76,3.02),(267.91,3.05),(281.93,3.04),(301.15,3.35),(327.82,3.43)]):
        d=front(0,h)
        normal=vecunit((0,-1,front(0,h+.5)-front(0,h-.5)))
        pt=Vector((0,d-.48,h))
        disklathe('Button • seat %02d'%(i+1),pt,normal,[(-.46,r*.69),(-.31,r*.95),(.18,r*1.01),(.61,r*.91)],'gilt',n=32)
        ball('Pearl • %02d'%(i+1),pt+normal*.756,(r*.949,r*.676,r*.96),'pearl',n=26,m=14)
        ball('Pearl • catchlight %02d'%(i+1),pt+normal*(r*.71+.69)+Vector((-.66,0,-.87)),.365,'shine',n=14,m=8)
# Waist sash guided by the top and lower seam rows.
def belt(t,v):
    a=t
    front=cos(a)
    h=mix(339.86+5.72*ease(.46,-.96,front),368.83+6.96*max(0,front)+2.93*max(0,-front),v)
    wr=55.83-2.12*sin(pi*v)**.65-1.47*v
    rd=48.74-1.67*sin(pi*v)**.74
    x=sin(a);val=abs(x)
    pinch=ga(v-(.66-.462*val+.08*x),.081)*ease(.08,.8,val)
    fold=ga(v-(.784-.235*val+.086*x),.053)*ease(.13,1.0,val)
    dimple=ga(v-.071,.044)*ga(val-.21,.27)
    r=-2.054*pinch-1.551*fold-.747*dimple+.68*ga(v-.35,.213)
    return ((wr+r)*x,733.44-(rd+r)*front-4.94*max(front,0.)*(abs(x)**2+.053),h),clamp(.127+.521*pinch+.49*fold+.163*dimple-.13*sin(v*pi))
def sash():
    group('07  /  Sash')
    rows=[];cs=[]
    for v in [0.,.009,.025]+seq(.057,.943,23)+[.979,.994,1.]:
        row=[]
        for a in seq(-pi,pi,136)[:-1]:
            pt,val=belt(a,v)
            row.append(pt)
            cs.append(cblend('f9eee7','b68173',val))
        rows.append(row)
    grid('Waist • silk sash',rows,'taffeta',sub=1,orient=True,colors=cs,
            lining=lambda x,d,h:(x*.954,733.44+(d-733.44)*.951,h))
    for i,t in enumerate([.008,.991]):
        pipe('Sash • piping %d'%(i+1),[belt(a,t)[0] for a in seq(0,2*pi,180)[:-1]],.523,'seam',closed=True,sides=7)
def build():
    body();bib();sash()
    straps()
    collar()
# A paired shoulder curve in profile. Each row is (station, innerX, y, z,
# outerX, y, z). The front lies over the gathered bust. The back crosses at 308.
strap_path=pchip([
 (0.,29,700.4,345,45.8,707.4,345),(7,34.78,692.63,338,50.92,705.43,338),
 (19,44.45,684.93,326,60.78,702.45,326),(29,51.26,679.42,316,67.6,701.64,316),
 (40,57.91,678.32,305,72.9,703.3,305),(50,59.64,680.2,295,74.96,705.21,295),
 (63,56.38,684.48,282,72.01,708.22,282),(77,50.89,693.1,268,66.5,712.19,268),
 (92,46.62,702.41,253,61.72,714.47,253),(102,44.73,710.22,243,59.71,719.84,243),
 (120,40.67,716.57,225,56.67,724.18,225),(132,38.16,721.45,213,54.88,728.1,213),
 (143,37.77,729.8,206.51,54.76,735.72,208.14),(152,37.48,741.8,201.5,54.04,744.1,202.51),
 (167,36.35,756,197.37,54.81,757.11,199.47),(182,37.05,771.38,198.07,55.,770.15,200.43),
 (194,38.48,782.12,204.13,56.3,778.84,205.6),(203,39.05,788.5,211,56.57,785,211),
 (217,33.02,796.3,225,51.34,793.63,225),(233,26.09,801.02,241,44.42,797.43,241),
 (249,18.54,802.,257,36.7,799.65,257),(266,9.19,802.2,274,27.87,800.61,274),
 (283,-.94,798.8,291,18.01,798.46,291),(299,-10.54,796.07,307,8.42,796.1,307),
 (317,-21.16,790.15,325,-2.41,790.34,325),(333,-31.93,774.23,341,-12.65,781.1,341),
 (343,-34.12,750.07,352,-17.1,758.16,352)])
def shoulder(t,u,s):
    f=strap_path(t);x,d,h=lerp3(f[:3],f[3:],u)
    if t<142.:
        # Lay the band on the front panel, then roll it over the shoulder.
        val=surface(x,h)
        if h>=245.8:val=min(val,bibD(x,h))
        clearance=1.448+1.22*sin(pi*u)
        D=min(d,val-clearance)
        d=mix(D,d,ease(131.,141.,t))
        d+=6.31*ease(8.4,0.,t)
    if t>203:
        D=surface(x,h,True)+2.35
        d=mix(max(d,D),d,ease(325,342,t))
        if s==-1:d+=3.72*ga(t-298.,21.)
    # Nearly a half turn between bottom and top of the shoulder.
    phi=pi*ease(111,229,t)
    return (s*x,d-.482*sin(pi*u)*cos(phi),h-.672*sin(pi*u)*sin(phi))
def straps():
    group('05  /  Crossed braces')
    for s in [1,-1]:
        suf=suffix(s)
        ts=sorted(set(seq(0,343,124)+[0.,.63,1.25,5.5,341.7,342.35]))
        us=[0.,.024,.062,.12,.23,.366,.5,.635,.76,.884,.94,.98,1.]
        # Explicit lining oriented about the shoulder arc.
        def tube(t,u,layer):
            p=shoulder(t,u,s)
            phi=pi*ease(129,207,t)
            return add(p,(0,layer*cos(phi),layer*sin(phi)))
        rows=[]
        for t in ts:
            row=[tube(t,u,0) for u in us]+[tube(t,1,.32),tube(t,1,1.03)]
            row.extend(tube(t,u,1.441) for u in reversed(us))
            row+=[tube(t,0,1.07),tube(t,0,.37)]
            rows.append(row)
        def shade(t,u):
            accent=ga(u-.06,.085)*.332+ga(u-.964,.089)*.243+.071*ga(u-.49,.141)
            tuck=ga(t-66.-(u-.5)*9.1,5.9)*.24*ease(.55,.982,u)
            return cblend('fff4ec','b58a77',accent+tuck+.047+.121*ga(t-17.,8.81))
        colors=[shade(t,u) for t in ts for u in us+[1.,1.]+list(reversed(us))+[0.,0.]]
        grid('Strap • over shoulder'+suf,rows,'ivory',caps=True,orient=True,sub=1,colors=colors)
        for j,u in enumerate([.013,.98]):
            line=[tube(t,u,-.11) for t in ts]
            pipe('Strap • rolled edge %d'%j+suf,line,.346,'seam',sides=8,sub=1)
            pipe('Strap • thread %d'%j+suf,[tube(t,.036 if j==0 else .96,-.125) for t in ts],.175,'stitch',sides=6,sub=1)
        flounce(s)
def flounce(s):
    # A bias-cut continuous strip, gathered at the strap, with a scalloped,
    # undulating free edge over the puff sleeve.
    group('05  /  Crossed braces')
    # Displacements in the outside, depth and lift directions.
    shape=pchip([(12,2.84,0,0),(22,5.87,3.35,1.45),(49,7.14,5.6,-2.),
          (82,17.47,6.,-1.5),(103,24.12,5.25,-3.71),(132,38.35,1.76,-6.22),
          (156,38.7,2.1,2.91),(179,38.92,2.87,5.21),(203,37.92,2.52,-4.71),
          (218,34.67,3.24,-6.1),(240,31.3,9.23,.41),(266,28.13,8.62,6.04),
          (282,21.81,4.86,6.11),(291,11.92,1.5,2.71),(298,2.11,-.6,.39)])
    def ruffle(t,v):
        start=shoulder(t,.926,s)
        x,d,h=start
        q=2*pi*(t-15.38)/25.32
        fold=(.5+.5*cos(q))**2.4
        wave=cos(q)+.24*cos(q*2.+.37)
        dx,dd,dz=shape(t)
        amp=ease(12,29,t)*ease(298,278,t)
        bend=1.-.683*ga(t-141.,13.84)-.529*ga(t-191.,16.)
        wave*=bend
        d-=3.31*ga(t-108.,19.74)*v
        d-=.17*ga(t-247.,31.12)*v
        front=cos(pi*ease(108,223,t))
        roundness=sin(pi*ease(117,214,t))
        turn=ga(t-163.,23.)
        radial=1.-.166*fold*amp*bend
        span=(v*radial)*dx
        x+=s*span
        d+=dd*v+front*(-5.11+5.197*wave)*v**.92*amp
        h+=dz*v+(roundness*(-1.68+2.18*wave)-5.22*turn)*v*amp
        h+=.913*sin(q)*v*amp
        d+=.86*front*(1.-v)+1.171*front*bend*(.5+.5*cos(2*q+.34))**2.8*sin(pi*v)**1.66*amp
        d-=2.68*ga(t-112.,26.33)*sin(pi*v)**2
        d+=v*(2.72*ga(t-257.,26.)-4.66*ease(272.,299.,t))
        return x,d,h
    def cloth(u,v,pt):
        t=mix(12.,298.,u)
        q=2*pi*(t-15.38)/25.32
        pinch=(.5+.5*cos(q))**2.67
        mark=(.5+.5*cos(q*2.0+.34))**2.8
        tone=.178*ga(v-.093,.228)+.791*pinch*(1.-.41*v)+.478*mark*ga(v-.217,.276)
        pin=(.5+.5*cos(q*2.0+1.317*(v-.12)))**5.
        tone+=.232*pin*ga(v-.268,.246)+.114*ga(v-.972,.085)
        return cblend('f9e8de','9c6c5d',tone)
    steps=260
    # Carry the lining round the shoulder arc instead of offsetting normals
    # independently at each gathered crease.
    def inside(t,v):
        j=pi*ease(126.,208.,t)
        x,d,h=ruffle(t,v)
        k=.935-.354*ease(39.,12.,t)
        return x,d+k*cos(j),h+k*sin(j)
    patch('Sleeve • apron frill'+suffix(s),lambda u,v:ruffle(mix(12.,298.,u),v),steps,16,
        'ivory',paint=cloth,lining=[inside(t,v) for v in fr(16) for t in seq(12.,298.,steps)],sub=1,orient=True)
    pipe('Shoulder • picot'+suffix(s),[ruffle(t,1.) for t in seq(12.,298.,steps)],.498,'seam',sides=8,sub=1)

# The collar is a continuous rolled band, with a split front below the throat.
collar_path=pchip([
 ( 0,  .95,728.78,207.92, 15.75,710.51,230.76),
 ( 6, 5.09,730.21,205.36, 21.92,711.39,228.16),
 (14,10.61,733.66,201.74, 31.25,715.84,221.66),
 (21,14.97,738.21,197.76, 36.33,719.86,215.4),
 (28,17.84,743.26,193.13, 38.67,725.26,209.16),
 (38,19.52,751.51,188.19, 39.49,734.62,203.8),
 (48,19.58,761.66,185.64, 39.31,747.3,198.31),
 (59,16.72,772.02,184.7, 36.66,766.27,196.21),
 (71,9.44,779.45,184.32, 22.34,787.31,201.33),
 (81, .0,781.35,184.08, 0.,793.31,205.92)])
def collar():
    group('06  /  Dress')
    def path(t,v,facing=0.):
        s=1 if t>=0. else -1
        p=collar_path(abs(t))
        x,d,h=lerp3(p[:3],p[3:],v)
        a=pi*ease(13.,77.,abs(t))
        roll=1.664*sin(pi*v)-facing
        return x*s,d-roll*cos(a),h-roll*(.476+.54*sin(a))
    def shade(t,v):
        q=.26*ga(v-.03,.105)+.154*ga(1-v,.087)+.15*ga(abs(t)-2.32,3.93)
        return cblend('fff6ef','c89686',q)
    vs=[0.,.024,.058,.117,.204,.309,.458,.61,.728,.823,.90,.959,.986,1.]
    # Seam is closed behind the neck. Open at the centre front.
    ts=seq(0.,81.,45)+seq(-81.,-.26,45)[1:]+[-.01]
    grid('Collar • pointed linen',[[path(t,v) for v in vs] for t in ts],'ivory',closed=False,
         lining=[path(t,v,1.47) for t in ts for v in vs],
         colors=[shade(t,v) for t in ts for v in vs],orient=True,sub=1)
    for i,u in enumerate((.044,.958)):
        pipe('Collar • needle line %d'%i,[path(t,u,-.03) for t in ts],.241 if i==1 else .203,'seam',sides=6,sub=1)
    for s in [-1,1]:
        pipe('Collar • split front'+suffix(s),[path(.39*s,v,-.061) for v in vs],.314,'stitch',sides=7,sub=1)
