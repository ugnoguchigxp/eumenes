from core import *
# Longitudinal sections of the last and the slight toe spring.
#  side x, centreline, half-width, crown h, welt h, outsole h
sections=pchip([
 (945.5,68,.35,952,951.6,957.4),(947,68.1,6.6,950.2,951.7,958),
 (948.7,68.2,11.2,948.8,952,958.5),(950,68.3,14.7,943.6,952.1,958.9),
 (953,68.3,18.4,940.1,952.5,959.4),(958,67.9,21.6,937.6,953.1,960.1),
 (966,67.1,24.25,935.9,953.9,961.1),(978,65.65,26.25,934.4,955.1,962.2),
 (988,64.1,26.7,932.4,955.65,962.9),(1001,61.8,26.55,924,956,963.4),
 (1010,60,25.8,915,956,963.4),(1019,58.3,24.6,904.7,955.3,963.1),
 (1027,56.8,22.75,896,953.25,960.45),(1036,55.3,21.3,891.7,950.7,957.1),
 (1046,53.9,21.45,892,948.65,954.2),(1055,52.8,22.5,893.8,947.45,952.9),
 (1069,51.05,22.5,895.2,946.3,952),(1077,50.4,20.6,896.9,945.85,951.7),
 (1083,50.2,17.5,900.7,945.5,951.6),(1087,50.1,13.75,906,945.35,951.5),
 (1090.3,50,9,917,945.25,951.4),(1091.53,49.95,6.25,930,945.2,951.4),
 (1092.7,49.94,2.15,944,945.23,951.35),(1092.9,49.9,.16,944.7,945.3,951.3)
])
def last(d):
    c,w,u,l,b=sections(d)
    # The last widens under the metatarsals; the polished cap itself
    # narrows much more quickly than its welt at the toe spring.
    a=ease(949,972,d)*ease(1092,1074,d)
    extra=1.16+1.15*ga(d-986,29)+1.04*ga(d-1056,25)
    width=w+a*extra
    top=u-1.07*ga(d-994,6.83)+.51*ga(d-970,14.46)-.84*ga(d-990,6.8)-1.23*ga(d-1008,15)
    return c+.93*ga(d-978,33),width,top,l+.53*ga(d-954,17),b
def upper(s,d,a,out=0):
    c,w,u,l,_=last(d)
    t=sin(a);v=cos(a)
    # Broad rounded cap, changing to a close-fitting instep and heel.
    toe=ease(1017,983,d)
    w=(w-1.52+1.39*ga(d-1059,28)-1.22*ga(d-976,22))*ease(948.46,952.25,d)**.4*ease(1092.8,1089,d)**.38
    clen=ease(955,978,d)*ease(1040,1012,d)
    f=ease(981,1025,d)*ease(1090,1075,d)
    z=powr(v,.816+.063*f)
    h=l+.56-(l+.56-u)*z
    h+=ease(1026,1015,d)*ease(1003,1014,d)*.68
    # Pull in at ankle, preserve toe box.
    r=powr(t,.813+.081*f)*(1-.103*f*z+.025*sin(pi*max(0,z))-.042*ga(v,.09))
    rr=ga(d-997.5-3*t,1.1)*.63+ga(d-995.2-4*t,.96)*.26+ga(d-991.3-1.2*t,1.5)*.17
    h+=(.22*t+rr)*max(0,v)*clen
    y=d-out*(.58*ga(d-1014,18)+.17*ga(d-971,32))*v
    return (s*(c+r*w+t*out),y,h-out*v)
def belt(s,d,a,out=0):
    return upper(s,d,a,out)
def outsole(s,suf):
    dt=[945.5,945.65,946,946.4,947.2,948.5,950,952,955,958,961,965]+seq(970,1085,29)+[1087,1089,1090,1091.1,1092,1092.52,1092.8,1092.9]
    def band(name,profiles,mat):
        rows=[]
        for f,r in profiles:
            row=[]
            for sign in [-1,1]:
                for d in (dt if sign==1 else dt[::-1]):
                    c,w,_,l,h=last(d)
                    row.append((s*(c+sign*w*(1+r/26)),d+(d-1020)*r/85,mix(l,h,f)))
            rows.append(row)
        L=len(dt);n=L*2
        f=faces(len(rows),n)
        v=[pt for row in rows for pt in row]
        # Fill the walking surface as transverse quads; a non-planar n-gon
        # cannot follow the swept arch.
        for off in [0,n*(len(rows)-1)]:
            for j in range(L-1):
                q=(off+L-j-1,off+L+j,off+L+j+1,off+L-j-2)
                f.append(q if not off else q[::-1])
        return make(name+suf,v,f,mat,orient=True,sub=1)
    band('01  Welt • turned lip',[(-.09,-1.3),(-.08,-.52),(.007,-.1),(.17,0),(.26,-.08),(.31,-.33),(.31,-1.2)],'heel')
    band('02  Sole • shank',[(.248,-1.02),(.26,-.38),(.315,-.2),(.43,-.22),(.777,-.08),(.86,0),(.889,-.16),(.9,-.67)],'sole')
    band('03  Sole • walking face',[(.86,-.58),(.872,-.05),(.921,.03),(.992,0),(1,-.5),(1,-1.55)],'rubber')
    # A D-shaped stacked heel with a flat inner shoulder.
    loop=sample([(103,1045.7),(84,1044.8),(79.4,1045.6),(78,1047.4),(77.6,1062),(78.9,1073),(84,1084.2),(90,1089.6),(96,1092.2),(103,1092.4),(110,1090.8),(116,1086.4),(121.2,1077.9),(122.2,1064),(121,1052),(119,1048.5)],4,True)
    for j,(name,profile,material) in enumerate([
        ('04  Heel • stack',[(.962,0),(1.,.08),(1.002,.2),(.99,.9),(.989,1.0)],'heel'),
        ('05  Heel • top piece',[(.978,.92),(.994,.94),(1.,1.),(.99,1.09),(.96,1.105)],'rubber')]):
        rows=[]
        for k,t in profile:
            row=[]
            for xx,dd in loop:
                d=1067+(dd-1067)*k
                c,w,_,l,h=last(d)
                row.append((s*(c+(xx-100)*k*1.037),d,mix(h-.88,GROUND,min(1,t/1.105))))
            rows.append(row)
        grid(name+suf,rows,material,caps=True,orient=True,sub=1)
    # Welt stitches and fine edge at the instep.
    stitches=Pipes()
    for sign in (-1,1):
        def top(d):
            c,w,_,l,h=last(d)
            return (s*(c+(w-.85)*sign),d,l-.58)
        for d in seq(950,1088,67):
            stitches.add([top(d),top(d+.81),top(d+1.26)],.115,5)
    stitches.finish('06  Welt • saddle stitches'+suf,'weltstitch')
def lining(x,d,h):
    c,w,t,b,_=last(d)
    return (mix(x,copysign(c,x),.032),d+.8*ease(957,948,d),h+.705*ease(948,951,d))
def uppers(s,suf):
    A=seq(-pi/2,pi/2,54)
    Y=[948.68,948.84,949.21,949.8,950.5,951.6,952.7,954.4,957,961,963,968,973,978,982]+seq(985,1004,22)+seq(1006,1084,38)+[1086,1088,1089.4,1090.4,1091.1,1091.72,1092.23,1092.6,1092.75]
    rows=[]
    for d in Y:
        pts=[upper(s,d,a) for a in A]
        lower=[lerp3(pts[-1],pts[0],k/6) for k in range(1,6)]
        rows.append(pts+lower)
    grid('07  Oxford • quarters and vamp'+suf,rows,'calf',caps=True,orient=True,sub=1)
    # Cap toe is cut as a second piece of leather and rolled over the vamp.
    def capedge(a):return 983.7+7.35*(1-cos(a))
    def cap(a,q):
        d=948.73+(capedge(a)-948.73)*q
        return upper(s,d,a,.58*ease(948.73,953,d))
    rows=[[cap(a,q) for a in A] for q in [0,.01,.023,.042,.075,.126,.196,.296,.41,.54,.69,.825,.92,.97,.991,1]]
    grid('08  Mirror toe cap'+suf,rows,'polish',closed=False,lining=lining,sub=1,flip=s<0)
    pipe('09  Cap • skived seam'+suf,[upper(s,capedge(a),a,.35) for a in A],.27,'leatheredge',sides=7)
    st=Pipes()
    for i in range(46):
        st.add([upper(s,capedge(a)-1.12,a,.60) for a in seq(-pi/2+pi*i/46,-pi/2+pi*(i+.6)/46,2)],.097,5)
    st.finish('10  Cap • stitch'+suf,'weltstitch')
    for sign in (-1,1):
        mark=' • outer' if sign>0 else ' • inner'
        # Closed lacing, curved ends of facing quarters.
        opening=pchip([(997,1.09),(1011,1.117),(1021,1.189),(1030,1.256),(1039,1.323),(1047,1.407),(1054,1.534)])
        def facing(q,u,h=.765):
            start=997.5+13.25*u**1.67-2.19*ga(u-.53,.31)
            end=1037.2+17.35*u
            d=mix(start,end,q)
            ang=sign*mix(.062+.034*q,opening(d),u**.9)
            return belt(s,d,ang,h*(1-.83*ease(.72,1,q)*ease(.946,.3,u)))
        rows=[[facing(q,u) for u in fr(20)] for q in [0,.01,.04]+seq(.08,.96,21)+[.99,1]]
        grid('11  Closed facing'+mark+suf,rows,'calf',False,flip=s*sign<0,sub=1,lining=lining)
        path=[facing(0,u,.64) for u in fr(22)]+[facing(q,1,.64) for q in fr(46)[1:]]
        pipe('12  Quarter • edge'+mark+suf,path,.267,'leatheredge')
        pipe('12  Quarter • topstitch'+mark+suf,[facing(q,.954,.751) for q in fr(46)],.143,'weltstitch')
        st=Pipes()
        for t in range(27):
            st.add([facing(q,.978,.8) for q in seq(t/27,(t+.6)/27,2)],.108,5)
        st.finish('13  Quarter • stitch'+mark+suf,'weltstitch')
        # Stitched seam running from the throat into the curved quarter.
        def throat(q,off,raise_by):
            u=.106+.891*q
            distance=.827-.661*q-.164*sin(pi*q)+off
            return facing(distance,u,raise_by)
        for j,delta in enumerate((0,.028)):
            edge=[throat(q,delta,.798) for q in fr(44)]
            pipe('13  Throat • folded line '+str(j+1)+mark+suf,edge,[.041+(.243 if j==0 else .106)*sin(pi*t)**.39 for t in fr(44)],'leatheredge' if j==0 else 'weltstitch',sides=7)
        seam=sample([(1056,1.57),(1057.5,1.21),(1063,.91),(1073,.64),(1086,.45)],10)
        for n,(w,k,m) in enumerate([(0,.245,'leatheredge'),(1.38,.13,'weltstitch')]):
            pipe('14  Heel counter '+str(n+1)+mark+suf,[upper(s,d+w,a*sign,.15) for d,a in seam],k,m,sides=7)
    for dx in [-.86,.86]:
        pts=[]
        for d in seq(1089.66,1092.54,25):
            c,w,_,_,_=last(d)
            a=dx/(w-1.35)
            x,y,h=upper(s,d,a)
            pts.append((x,y-.036,h))
        pipe('15  Counter • back stay'+('.a' if dx<0 else '.b')+suf,pts,.205,'leatheredge')
    # Tongue, five pairs of countersunk eyelets and alternating waxed bars.
    grid('16  Padded tongue'+suf,[[upper(s,d,a,.57) for a in seq(-.285,.285,15)] for d in seq(999,1036,19)],'calf',False,sub=1,solid=.53,flip=s<0)
    eyelet=Pipes()
    for i,d in enumerate([1001.3,1005.3,1009.6,1014,1018.5]):
        a=.312+.011*i
        for sign in (-1,1):
            ring=[upper(s,d+.99*sin(t),a*sign+.04*cos(t),.9) for t in seq(0,2*pi,20)[:-1]]
            eyelet.add(ring,.235,7,True)
        path=[]
        for t in seq(-1,1,27):
            path.append(upper(s,d+.49*(1-abs(t))-.42*t*(-1)**i,t*a,1.14+.44*(1-t*t)))
        pipe('17  Lace • %02d'%(i+1)+suf,path,.675,'lace',sides=10)
        if i:
            ang=a*(-1)**i
            pipe('18  Lace return • %02d'%i+suf,[upper(s,d-4.22*t,ang*(1-.17*sin(t*pi)),.92+.30*sin(pi*t)) for t in fr(9)],.50,'lace')
    eyelet.finish('19  Leather • eyelets'+suf,'leatheredge')
def build():
    for side in [1,-1]:
        group('07  /  Oxford'+suffix(side))
        outsole(side,suffix(side))
        uppers(side,suffix(side))
        # Ankle opening under the cuff. Apply the same smooth clearance
        # function to the leather, eyelets and cord so their contact holds.
        for o in groups['07  /  Oxford'+suffix(side)].objects:
            for v in o.data.vertices:
                x,d,h=px(v.co+o.location)
                r=ease(921.36,906.62,h)*(1.-.93*ease(1052.,1014.,d)*ease(908.,902.,h))
                f=ease(907.68,897.,h)*ease(1055.,1023.,d)
                x=mix(x,side*51.53-1.06,.169*r+.39*f)
                d=mix(d,1055,.182*r+.125*f)
                d-=8.59*ga(h-909,8.3)*ease(898.7,903.47,h)*ease(1044,1018,d)
                d+=.98*ga(h-910,5.71)*ease(1067,1089,d)
                d-=(1.19*ga(h-930,16.21)+.91*ga(h-945,9.73))*ease(1060,1091,d)
                x+=side*(x*side-53.16)*.115*ga(h-910,6.65)*ease(905.93,910.3,h)*ease(1086,1057,d)
                x-=side*(.89*ga(h-916,11.21)*ease(1082,1068,d)+.295*ga(h-950,37.)*ease(909.,918.,h))
                x-=side*.74*ease(38,28,x*side)*ga(h-932,13.93)
                x+=side*1.24*ease(1014,982,d)*ease(69,41,x*side)*ease(921,939,h)
                x-=side*.835*ga(d-978,14.41)*ease(78.,91.,x*side)
                # Toe box width at the cap seam, the row of eyelets and
                # the inside heel as seen from both ends of the same last.
                x+=side*1.18*ga(d-980.4,21.4)*ease(71.,89.,x*side)*ga(h-941,11.)
                x+=side*(x*side-51.24)*.088*ga(h-905,5.39)*ease(1063.,1033.,d)
                x+=side*.89*ga(h-918,7.14)*ease(66.,76.,x*side)
                x+=side*.84*ease(42.,28.,x*side)*ga(h-927,15.7)
                x+=side*.43*ease(40.,27.,x*side)*ga(h-947,9.22)
                x-=.61*ease(45.,30.,x*side)*ga(h-922,24.)
                h-=.63*ease(975,953,d)*ease(953,960,h)
                d-=.97*ga(h-903,3.7)*ease(1035,1019,d)
                x-=side*.726*ga(h-917,8.53)*ease(1058,1022,d)*ease(911,915,h)
                v.co=Vector(world((x,d,h)))-o.location
            o.data.update()
