from core import *
from math import radians
# Distinct four-point gems. The tips, kite facets and bezel are meshes.
def compass(name,center,w,h,thick,slope,gem=True,tilt=0.):
    def local(x,y,d):
        return (center[0]+x*w,center[1]+slope*x*w+tilt*y*h+d*thick,center[2]+y*h)
    poly=[(0,-1),(.363,-.344),(1.,0),(.34,.31),(0,1.),(-.35,.32),(-1,0),(-.33,-.357)]
    ring=[]
    for i in range(len(poly)):
        a=poly[i-1];b=poly[i]
        for t in fr(4)[1:]:
            ring.append(lerp3(a,b,t))
    v=[];f=[];tones=[]
    turns=[(.08,.52),(.87,.45),(.982,.29),(1.,.16),(.998,-.075),(.949,-.293),(.879,-.382),(.839,-.32),(.804,-.105),(.21,-.01)]
    for i,(k,d) in enumerate(turns):
        for j,(x,y) in enumerate(ring):
            v.append(local(k*x,k*y,d))
            val=.23+.62*pow(.5+.5*sin(2*pi*(j-3)/16.+i*.88),2)+.33*(j%4==0)
            tones.append(cblend('924725','ffda73',val))
    make(name+' • chased gold bezel',v,faces(len(turns),len(ring),caps=True),'gold',orient=True,colors=tones)
    # Cut faceted gemstone.
    colors=['ff88a6','ed315b','f5618d','b72a5f','da2963','f8517e','c41b57','fe7f9a'] if gem else ['ffe58b','d88c2a','ffd358','dc933d','e39c45','ffdf7a','efab48','fff4bb']
    tip=local(-.08,-.083,-1.28 if gem else -1.32)
    # Preserve facets without exposed radial seams.
    v=[local(c[0]*.831,c[1]*.831,-.193-.102*(i%2)) for i,c in enumerate(poly)]+[tip,local(0,0,.078)]
    f=[(i,(i+1)%8,8) for i in range(8)]+[(i,9,(i+1)%8) for i in range(8)]
    ob=make(name+' • brilliant',v,f,'ruby' if gem else 'gold',smooth=False,orient=True)
    me=ob.data;ca=me.color_attributes.new(name='Tint',domain='CORNER',type='FLOAT_COLOR')
    for face in me.polygons:
        for idx in face.loop_indices:
            k=me.loops[idx].vertex_index
            ca.data[idx].color=(*tinted(colors[face.index%8],1.22 if k==8 else 1.),1.)
    for path_id,pts in enumerate([[(-.085,-.09,-1.32,.205),(-.062,-.39,-.926,.186),(-.023,-.724,-.447,.048)],
              [(-.064,-.087,-1.317,.144),(.24,-.053,-.919,.125),(.604,-.015,-.532,.034)]]):
        string(name+' • flare '+str(path_id),[(*local(x,y,d),r*w/13.) for x,y,d,r in pts],'shine',n=4)
def pin():
    # Side placement follows the slope of the sweep over the right temple.
    compass('Rose star',(-51.35,710.21,85.4),13.54,15.08,3.68,-1.016)
    disklathe('Pin • mounting',(-51.35,710.21,85.4),(1.016,1.,0.),[(.162,2.08),(.83,3.61),(1.76,3.72),(9.42,2.93),(11.66,1.89)],'gilt',n=32,sub=1)
    string('Pendant • stem',[(-51.3,710.7,99.1,.45),(-52.7,713.46,101.4,.584),(-54.12,718.58,104.63,.438)],'gold')
    for j in range(3):
        ball('Pendant • sphere %d'%j,(-52.4-.635*j,711.62+j*2.573,100.13+1.64*j),.946,'gold',n=16,m=10)
    compass('Rose star • drop',(-54.4,719.2,109.65),7.15,9.11,1.94,-.73)
    ball('Pendant • finial',(-54.44,719.62,119.01),(.92,1.,1.43),'gold',n=18,m=12)
path=pchip([(0.,0,743,33.4),(10.,10.53,743.4,33.91),(20,21.28,745.65,36.88),
   (30,31.82,748.7,41.91),(40.,41.58,752.7,49.66),(50,49.65,757.75,59.51),
   (60,56.66,763.1,71.2),(70,63.54,768.2,85.74),(80,68.9,773.61,101.25),(90,70.2,780.2,116.9)])
def arc(t):
    s=1 if t>=0 else -1
    x,d,h=path(abs(t));b=radians(t*1.057)
    return (s*x,d,h),(sin(b),0,-cos(b))
def rail(t,u,v):
    ctr,N=arc(t);k=1.-ease(67,90,abs(t))*.525
    p=add(ctr,scale(N,v+3.83*ga(abs(t)-39,20)+1.26*ga(abs(t)-70,9)))
    return (p[0]*(1.-.028*ease(80.,90.,abs(t))),p[1]+k*u,p[2]-.263*u*k*ease(54,4,abs(t)))
def band():
    ticks=seq(-90.,90.,128)
    rows=[]
    for t in ticks:
        row=[]
        for a in seq(0,pi*2,28)[:-1]:
            row.append(rail(t,9.22*powr(cos(a),.667),2.66*powr(sin(a),.666)))
        rows.append(row)
    grid('Alice band • velvet',rows,'velvet',caps=True,orient=True,sub=1)
    for s in (-1,1):
        pipe('Velvet • raised edge'+suffix(s),[rail(t,s*7.721,1.612) for t in ticks],.568,'navy2',sides=8)
        pipe('Velvet • satin glint'+suffix(s),[rail(t,s*6.99,2.077) for t in ticks],.154,'navy',sides=6)
def bonnet():
    count=11
    def fan(u,v,under=0):
        t=mix(-69.24,69.24,u)
        q=2*pi*(count*u)
        w=.5+.5*cos(q)
        # Shallow flattened crests separated by deep pinched valleys.
        trough=w**4.7
        wave=sin(q)+.23*sin(q*2)
        gathered=1.-.664*v
        head=abs(2*u-1)
        c,N=arc(t)
        x,d,z=rail(t,6.4,1.58)
        k=radians((u-.5)*169.7)
        X=73.66*powr(sin(k),.928)+2.29*sin(k)*ga(abs(k)-.822,.461)
        Z=92.11-82.31*powr(cos(k),.944)-2.34*ga(abs(k)-.909,.411)
        D=761.84+35.02*(sin(k)**2)
        f=v**.886
        w1=trough*(3.66+1.59*head)*v*v-.38*(.5-.5*cos(q))*v**3
        w1+=.297*sin(1.32*q)*v**2
        w1*=1.-.93*ease(.81,1.,head)
        x=mix(x,X,f)-sin(k)*w1-1.14*ease(.28,.92,v)
        z=mix(z,Z,f)+cos(k)*w1
        d=mix(d,D,f)+(trough*6.58+1.72*wave-1.41)*(.229+.731*v)
        fold=(1.29*wave+1.07*sin(2*q))*(1-v)*v*(1.-.652*head**3)
        x+=cos(k)*fold;z+=sin(k)*fold
        return x,d+under,z
    def paint(u,v,p):
        q=2*pi*count*u
        pinch=(.5+.5*cos(q))**5.64
        dark=.819*pinch+.515*ga(v-.06,.26)*(.66+.344*cos(q*2.))
        dark+=.27*(1-v)*(.5+.5*cos(q*3))**3
        return cblend('f6e9e1','a87f72',dark+.077)
    n=22*count
    patch('Cap • gathered linen',fan,n,15,'ivory',paint=paint,
          lining=lambda x,d,h:(x,d+1.137,h),orient=True,sub=1)
    for k,v in enumerate((.901,.995)):
        pipe('Cap • hem thread %d'%k,[fan(u,v,-.047) for u in fr(n*2)],.151 if not k else .339,'stitch',sides=6)
    for i in range(1,count):
        u=(i-.082)/count
        edge_path('Cap • tuck %02d'%i,[fan(u+.011*v,v,-.076) for v in fr(22)],'seam',.205,.48,sides=6)
def build():
    group('03  /  French maid cap')
    band();bonnet()
    group('03  /  Rose quartz')
    pin()
