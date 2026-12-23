from core import *
from notions import button,cloth_rect
from coat import draft,coat_y,stand_off

def body():
    group('04  /  Poplin shirt')
    cuts=pchip([(128,23.6,1046.3,1094.6),(135,25.6,1046.4,1094.5),
                (144,28.45,1045.4,1097),(150,33.4,1042.1,1098),
                (158,47.,1036.2,1101),(175,57.8,1025.5,1105.7),
                (192,65.5,1013.7,1108),(213,69.1,1004.65,1108),
                (236,70,997.2,1107),(261,68.2,992,1101),(286,67,990,1094),
                (326,63.5,989,1090),(373,65,990,1091),(392,65,990,1092)])
    rows=[]
    for h in [128,130]+seq(133,188,23)+seq(192,245,12)+[255,265,279,295,316,340,360,378,390,392]:
        row=[]
        for a in seq(0,2*pi,216)[:-1]:
            w,b,c=cuts(h)
            x=w*powr(sin(a),.91)
            d=.5*(c+b)-.5*(c-b)*powr(cos(a),.902)
            if cos(a)>0:
                d+=ga(h-186,27)*(.82*ga(abs(x)-.33*(h-147)-4,1.85)-.62*ga(abs(x)-.37*(h-148),4.5))
                d-=ga(h-179,24)*ga(abs(x)-21,5)*.48
                # Preserve a physical clearance inside the V. The shirt must sit
                # behind both waistcoat leaves as well as behind the silk blade.
                if h>143:
                    surface=vest_depth(x,h,-1)+2.32
                    if 149<h<266 and abs(x)<28:
                        surface=max(surface,silk_depth(h)+4.65)
                    d=mix(d,max(d,surface),ease(143,158,h)*ease(52,39,abs(x))*ease(335,262,h))
            if cos(a)<0:d-=3.85*ease(162,128,h)*(-cos(a))
            row.append((x,d,h))
        rows.append(row)
    bib=grid('01  Ivory shirt • front',rows,'shirt',caps=True,orient=True,sub=1)
    stand_off(bib)
    # Tailor the poplin just beneath the points and stitch down
    # the two small diagonal folds below the knot.
    amount=pchip([(126,0.),(141,1.),(147,10.9),(152,10.67),(157,7.5),
                 (161,5.16),(166,3.1),(175,2.04),(189,1.44),(201,1.04),(229,0.)])
    for v in bib.data.vertices:
        x,d,h=px(v.co+bib.location)
        u=abs(x)
        down=ga(h-174,14.6)
        relief=.81*ga(h-153.7-.99*u,2.04)-1.11*ga(h-157.56-.97*u,2.7)
        relief+=.79*ga(h-161.5-.912*u,1.79)
        relief+=ga(u-.29*(h-148)-4,1.61)-.81*ga(u-.36*(h-149),2.5)
        f=ease(1091,1056,d)*ease(26.,13.,u)
        v.co.y+=S*f*(-amount(h)*(.72+.25*ease(7.5,11.6,u))+.8*down*relief)
    bib.data.update()
    # Root of the linen band follows the measured nape and front throat.
    pair=[
        ((0,1095.7,122.72),(0,1097.5,140.58)),
        ((10,1094.03,123.24),(12.5,1095.4,141.2)),
        ((20.8,1087.75,125.13),(23,1087.51,143.4)),
        ((25.71,1075.8,127.39),(29.03,1075.7,149.6)),
        ((26.12,1065,129.81),(29.3,1061,154.1)),
        ((24.79,1055.5,132.22),(28.67,1046,154.76)),
        ((21.06,1048.1,136.08),(26.1,1043.6,159.7)),
        ((13,1042.92,140.2),(22.89,1041.27,164.84)),
        ((6,1040.87,143.49),(21.07,1039.29,167.91)),
        ((2.27,1039.41,145.77),(20.28,1037.56,169.02))]
    for s in [1,-1]:
        rows=[]
        for j,v in enumerate(sample([(*a,*b) for a,b in pair],5)):
            t=j/45
            row=[]
            for u in [0,.024]+seq(.062,.93,11)+[.982,1]:
                x,y,h=lerp3(v[:3],v[3:],u)
                p=sin(pi*u)
                x+=.816*p*ease(.81,1,t)
                x+=.44*p*sin(t*pi)
                y+=(2.45-2.18*ease(.65,.96,t))*p*cos(t*pi)-.6*ease(.38,.15,t)
                row.append((s*x,y,h))
            rows.append(row)
        grid('02  Collar • spear point'+suffix(s),rows,'ivory',False,sub=1,lining=lambda x,d,h:(.971*x,d+.038*(1069-d),h+.19),flip=s>0)
        pipe('03  Collar • turned edge'+suffix(s),[r[0] for r in rows]+rows[-1][1:],.34,'ivory')
        st=Pipes()
        a=rows[-1];q=[(x+s*.96,y+.06,z-.20) for x,y,z in a]
        for j in range(17):
            def path(t):
                p=t*(len(q)-1);k=min(len(q)-2,int(p))
                return lerp3(q[k],q[k+1],p-k)
            st.add([path(k) for k in seq(j/17,(j+.59)/17,3)],.085,5)
        st.finish('04  Edge thread'+suffix(s),'stitch')

silk_depth=pchip([(146,1038.1),(162,1027.7),(166,1027.35),(170,1024.4),(175,1020.1),(183,1014.93),(196,1008.4),(204,1004.3),(212,1003.25),(218,1000.67),(230,996.56),(240,993.02),(251,991.5),(285,988.48)])
def silk():
    group('04  /  Petrol tie')
    rows=[]
    # Wide asymmetric knot, slightly curved upper ridge.
    for h,r,low,high in [(146.51,2.45,1038.6,1043.54),(146.85,3.99,1037.97,1046.27),
                 (147.87,5.87,1036.79,1048.84),(149.54,7.57,1035.81,1049.64),
                 (152,9.17,1034.62,1049.4),(155.54,10.97,1032.0,1045.86),
                 (158.21,10.97,1030.16,1043.13),(160,9.61,1029.28,1042.48),
                 (164,6.51,1027.3,1040.79),(165.12,6.22,1026.92,1039.91),
                 (166.31,5.66,1027.68,1038.27),(166.86,4.86,1028.68,1037.03)]:
        row=[]
        for a in seq(0,2*pi,64)[:-1]:
            v=powr(sin(a),.868)
            d=mix(low,high,(1-powr(cos(a),.888))*.5)
            x=mix(.15,.75,ease(149,165,h))+r*v
            # A tucked corner at the collar. The face of the tie widens
            # below the two points while the back of the knot stays broad.
            frontlimit=max(1.92,1.64+.763*(h-145.87)+.67*ga(h-154,5.1))
            if abs(x)>frontlimit:
                base=math.copysign(frontlimit,x)
                x=mix(base,x,ease(1039.,1041.53,d))
            z=h+.161*v+.245*ga(v,.39)*ease(151.5,146.6,h)-.31*cos(a)*ease(162,166,h)
            row.append((x,d,z))
        rows.append(row)
    grid('01  Silk • Windsor knot',rows,'silk',caps=True,orient=True,sub=2)
    # A pinch below the knot produces three lengthwise folds.
    shape=pchip([(161,5.5,1030),(165,4.99,1027.35),(170,6.64,1024.4),(175,8.82,1020.1),(183,10.76,1014.93),(196,11.99,1008.4),(204,12.4,1004.3),(212,12.72,1001.1),(218,13.15,999.34),(230,13.72,997.88),(240,14.2,995.5),(251,14.67,994.7),(285,15.8,991)])
    def tip(u,h):
        w,d=shape(h)
        x=w*u+.837+.17*sin(.09*h)
        q=ga(h-172,9.26)
        y=silk_depth(h)+2.28*ease(166.8,162.1,h)+2.88*u*u+q*(4.34*ga(u+.04,.227)-1.15*ga(u-.35,.27)-.82*ga(u+.44,.3))
        # A rolled selvage and a shallow lengthwise tube resting on the shirt.
        y+=ease(.77,1.,abs(u))*(.58+2.71*ease(208,186,h))
        return (x,y,h)
    rows=[[tip(u,h) for u in [-1,-.978]+seq(-.936,.936,34)+[.978,1]] for h in seq(162,182,16)+seq(184,219,12)+seq(222,284,13)]
    def return_face(x,d,h):
        r=(.51+.49*ease(163,174,h))*ease(215,203,h)
        return (x*.94,d+1.71+r*(6.77+2.19*ga(h-178.5,14.6)),h)
    colors=[]
    for row in rows:
        for x,d,h in row:
            w,_=shape(h)
            u=(x-.837-.17*sin(.09*h))/w
            pinch=.61*ga(u+.034,.351)*ga(h-172.6,8.21)
            shade=.39*ga(h-167.,1.06)+.33*ga(h-207.13,1.62)
            tone=clamp(1.-pinch-shade+.19*ga(u-.39,.32)*ga(h-172.,10.1),.31,1.19)
            colors.append(tuple(k*tone for k in color('2b4249')))
    grid('02  Silk • dimple and blade',rows,'petrol',False,flip=True,sub=2,lining=return_face,colors=colors)
    # Gold slide, arched slightly and bent just around the fabric.
    # Flat brushed face on a fine bow. Use cross-sections so the reflections
    # follow the long edges of the bar from every angle.
    shapeclip=rounded_rect(-1.32,-1.60,.47,1.60,.291,5)
    rows=[]
    for x in [-10.97,-10.91,-10.8,-10.55]+seq(-10.1,10.1,24)+[10.55,10.8,10.91,10.97]:
        k=1.-.321*ease(10.38,11.01,abs(x))
        row=[]
        for depth,z in shapeclip:
            dz=z*k
            h=204.44+dz
            y=1004.16+1.27*(x/10.5)**2-.441*dz+(depth+.419)*(k*.94+.06)-.419
            row.append((x+.93,y,h))
        rows.append(row)
    grid('03  Gold tie slide',rows,'gold',caps=True,orient=True,sub=1)
    pts=[(-8.51,1004.83,204.48),(-9.69,1005.55,204.48),(-10.51,1007.16,204.48),(-10.01,1008.56,204.48),(-8.63,1008.78,204.48),(-2.13,1008.22,204.48)]
    pipe('04  Slide • return',pts,.401,'gold',res=4,flat=1.67,guide=(0,0,1))

chest_front=pchip([(146,1040),(155,1034),(170,1024.35),(190,1012.9),(200,1007.68),(205,1004.55),(210,1001.38),(218,997.04),(230,993.07),(240,989.71),(255,987.38),(280,984.2),(304,981.6),(335,980.56),(359,979.36),(390,978.7),(418,977.89)])
def vest_depth(x,h,s):
    # The upper leaf crosses under the left edge of the coat.
    base=coat_y(x,h)
    v=chest_front(h)+.0028*x*x+1.36*ease(157,210,h)*ease(269,250,h)*ease(19.,30.,abs(x))
    return mix(v,base+3.04,ease(16.5,30.,abs(x)))+(0 if s>0 else 1.49)+.42*ga(abs(x)-22,7.4)*ga(h-333,59)
def vest():
    group('04  /  Waistcoat')
    for s in [1,-1]:
        left=pchip([(145,27),(157,26.8),(171,24.47),(191,19.6),(209,13.52),(220,9.14),(235,2.72),(241,-.15),(249,-3.32),(252,-3.82),(270,-4.10),(330,-4.12),(372,-3.71),(378,-2.38),(391,3.33),(405,9.1),(417.83,14.95)])
        def cut(u,v):
            # Seam ends in a V at the bottom of the waistcoat.
            w=draft(v)[0]
            L=left(v)
            x=L+(min(w-9.,57.8)-L)*u
            h=v-ease(377,418,v)*(.362*(x-L)+.45*sin(u*pi))
            y=vest_depth(x,h,s)+1.47*ease(.77,1.,u)
            return (s*x+.59,y,h)
        rows=[]
        for v in [146,149]+seq(152,231,18)+[235,241,246,249,252,256,260]+seq(268,364,16)+[371,374,378,383,391,398,405,411,415,417.28,417.83]:
            rows.append([cut(u,v) for u in [0,.011,.035]+seq(.09,1.,21)])
        grid('01  Waistcoat • pointed leaf'+suffix(s),rows,'vest',False,sub=1,lining=lambda x,d,h:(x,d+1.37,h),flip=s>0)
        pipe('02  Waistcoat • folded opening'+suffix(s),[cut(.001,v) for v in seq(151,417,112)],.279,'vest')
        pipe('03  Waistcoat • pick stitch'+suffix(s),[cut(.022,v) for v in seq(157,247,58)],.114,'thread')
    for i,h in enumerate([255,281.39,307.1,333.26,359.69]):
        button('04  Vest button %02d'%(i+1),(3.58,vest_depth(3.58,h,1)-.31,h),(.016,-1.,-.034),3.89)
        pipe('05  Vest hole %02d'%(i+1),[(x,vest_depth(x,h,1)-.051,h) for x in seq(2.56,10.39,7)],.315,'crease')
def build():
    body();silk();vest()
    for o in parts:
        if o.type=='MESH' and o.users_collection[0].name=='04  /  Waistcoat':stand_off(o)
        if o.type!='MESH' or not o.users_collection[0].name.startswith(('03  /','04  /','06  /')):continue
        # Fit the layered front of the suit to the profile as a unit.
        for v in o.data.vertices:
            x,d,h=px(v.co+o.location)
            breast=-2.47*ga(h-232,34.91)*ease(194,213,h)
            hem=2.32*ga(h-466,16.3)
            # Shape the side body so the ends of the two pockets sit
            # at the depths measured on the profile. Keep all layers together.
            skirt=18.53*ga(h-373.5,61.)*ease(22.,67.,abs(x))**1.68
            chest=6.8*ga(h-219.,26.4)*ease(19.,49.,abs(x))
            v.co.y+=S*((breast+hem)*ease(1044,1003,d)+(skirt+chest)*ease(1047,1002,d))
        o.data.update()
