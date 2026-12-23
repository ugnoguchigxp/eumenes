"""Lid contours, eyelashes, catchlights and gaze are driven by the same shape key."""
from facial import *
# Height of the inner canthus, outer canthus, and central upper & lower contours,
# upper curvature, eyebrow root / peak / tip. Heights use the 1024px turnaround.
# Picked on registered facial sheets, then normalized by the interpupillary distance.
params={
 'Basis':(126.8,127.2,120.8,137.4,.686,104,101.6,107.7),
 'Joy':(127,127.2,121,136.3,.699,104.4,101.7,108.4),
 'Laugh':(132.6,133.1,128.3,128.45,.814,103.1,101.1,106.8),
 'Wink':(132.7,132.5,128.4,128.52,.766,106.2,104.35,109.1),
 'Blink':(131.6,130.8,133.45,133.58,1,104,101.6,107.7),
 'Surprise':(126.1,126.3,118.7,138.1,.638,99.9,96.9,103.5),
 'Concern':(127.9,129.1,122.9,137.05,.789,100.7,106.7,109.6),
 'Happy':(128.4,129.1,124.27,135.3,.846,105.9,103.9,109.4),
 'Delight':(125.8,125.9,117.68,136.80,.697,95.5,92.87,98.4),
 'Astonished':(126.9,127.,116.96,137.3,.604,94.95,92.95,98.5),
 'Shy':(131.2,128.7,126.5,137.5,.91,104.7,102.4,108.),
 'Sad':(129.7,131.4,126.3,135.29,.805,100.1,108.4,111.8),
 'Angry':(132.,125.6,124.7,137.12,.978,118.73,111.2,101.3),
 'Jitome':(130.85,130.85,130.85,137.76,1.,114.,112.6,111.55),
 'Akire':(128.35,127.8,127.92,136.9,.95,108.1,112.91,114.),
 'AkireUp':(129.,126.2,125.9,136.3,.9,106.5,106.34,103.4),
 'Sigh':(134.4,134.9,136.47,136.61,1,104.1,110.67,112.77),
 'Pout':(130.5,127.,127.69,136.79,1,115.5,112.9,106.3),
 'Doubt':(129.4,128.9,127.6,136.7,1,110.55,113.72,113.4),
 'DoubtUp':(129.7,125.,120.9,137.,.67,106.8,99.4,103.4),
 'Sleepy':(133.08,134.9,134.3,140.2,.98,105.,103.68,108.)
}
def lid_data(key,s):
    k=effect(key,s)
    if k in ('Akire','Doubt') and s==1:k+='Up'
    return params.get(k,params['Basis'])
@functools.lru_cache(maxsize=None)
def eyelid(key,s,t):
    e=effect(key,s)
    inner,outer,top,bt,p,*_=lid_data(key,s)
    base=mix(inner,outer,.5+.5*t);avg=(inner+outer)*.5
    a=max(0.,1-t*t)
    x=25.47+13.53*t
    high=base+(top-avg)*(a**p)
    low=base+(bt-avg)*a**.619
    if e in ('Laugh','Wink'):
        # Flat tangent as an arched, fully closed lash meets the outer canthus.
        high=base+(top-avg)*a**1.48
        low=high+.33*a**.48
    elif e in ('Blink','Sigh'):low=high+(bt-top)*a**.69
    if e=='Jitome':low=base+(bt-avg)*a**.407
    if e in ('Angry','Pout'):
        high+=-.93*t*a;low+=1.8*t*a
    if e in ('Doubt','Akire','Shy'):
        if s==1:low+=1.13*t*a
        else:high+=-.42*t*a
    return x,high,low
def makeup(a,border,s):
    @functools.lru_cache(maxsize=None)
    def rim(key,phi):
        x,up,lo=eyelid(key,s,cos(phi)*s);h=up if sin(phi)<0 else lo
        return x*s,eyeD(x,h)-1.32,h
    collar(a,border,s,rim,EYES)
    def lash(key,t,top=True):
        x,up,low=eyelid(key,s,t)
        h=up if top else low
        return (s*x,eyeD(x,h)-1.57,h)
    def sweep(key):
        pts=[]
        for t in seq(-1,1,42):
            x,d,h=lash(key,t)
            w=.112+1.396*ease(-1,-.18,t)+.49*ease(-.2,.91,t)
            w*=1.-.176*ease(.76,1,t)
            if effect(key,s)=='Jitome':w=.12+1.55*ease(-1,-.86,t)
            z=h-w*.625
            pts.append((x,eyeD(x,z)-2.15,z,w))
        x,d,h=pts[-1][:3]
        for r in seq(.083,1,12):
            pts.append((x+s*6*r,d+4.94*r,h-.11*r-1.36*r*r,.015+pts[42][3]*(1-r)**1.49))
        return pts
    a.pen('lash',sweep,EYES,sides=12)
    def lower(key):
        pts=[]
        for t in seq(-.79,1.,38):
            x,d,h=lash(key,t,False)
            w=.024+.152*ease(-.79,-.075,t)+.104*ease(.32,.9,t)
            if effect(key,s) in ('Laugh','Blink','Wink','Sigh'):w*=.48
            pts.append((x,d-.014,h+.066,w))
        return pts
    a.line('lashlow',lower,EYES,sides=7)
    # Outer canthus and three reflected, tapered wings.
    def corners(key):
        pts=[]
        for t in seq(.58,1,14):
            x,d,h=lash(key,t,False)
            w=.032+.923*ease(.58,1.03,t)
            pts.append((x,d-.4,h,w))
        x,d,h=lash(key,1.)
        pts.extend([(x+.52*s,d-.53,h-.74,1.153),(x+1.07*s,d+.17,h-1.31,.76)])
        return pts
    a.pen('lash',corners,EYES,sides=8)
    for t,dx,dz,r in ((.205,2.57,-3.67,.711),(.525,3.77,-3.49,.806),(.792,3.62,-2.64,.68)):
        def feather(key):
            x,d,h=lash(key,t)
            return [(x+s*dx*u, d-.71+dx*.61*u-1.2*u*u,h-.95+dz*(.36*u+.64*u*u),r*(1-u)**1.12+.018) for u in fr(10)]
        a.line('lash',feather,EYES,sides=7)
    for t in (.317,.517,.678):
        def finer(key):
            x,d,h=lash(key,t,False)
            return [(x+s*.703*u,d+.37*u,h+.773*u,.131*(1-u)+.017) for u in fr(4)]
        a.line('lashlow',finer,EYES,sides=5)
    def crease(key):
        pts=[]
        for t in seq(-.962,.86,30):
            x,up,_=eyelid(key,s,t)
            h=up-4.91*max(.025,1-t*t)**.538
            if effect(key,s) in ('Jitome','Akire','Sleepy'):h=up-4.42
            d=min(depth(x,h)-.623,eyeD(x,h)-1.92)
            pts.append((s*x,d,h,.043+.323*(1-t*t)**.74))
        return pts
    a.line('fold',crease,EYES,sides=7)
    def brow(key):
        y0,ym,y1=lid_data(key,s)[5:]
        pts=[]
        for t in fr(36):
            x=9.14+31.07*t
            h=y0*(1.-t)+y1*t+4*t*(1-t)*(ym-(y0+y1)*.5)
            w=.067+.791*(1-t)**.47*ease(0,.163,t)+.293*(1-ease(.05,.63,t))
            if effect(key,s) in ('Angry','Pout'):w*=1.18
            pts.append((s*x,depth(x,h)-.844-1.41*ease(104.,113.,h),h,w*1.065))
        return pts
    a.line('brow',brow,EYES,sides=10,guide=(0,-1,0),flat=.512)
    # Small highlights at the lower eyelid in the sorrow pose.
    for t,sz in [(.64,.72),(.44,.38)]:
        def tear(key):
            x,up,bt=eyelid(key,s,t)
            h=bt-.45;w=sz if key=='Sad' else .036
            return (lambda dx,d,z:(s*(x+dx),eyeD(x+dx,h+z)+d+(-1.72 if key=='Sad' else 2.96),h+z)),w,w*.48,w*.612
        oval(a,'aqua',tear,EYES,nx=12,ny=6)

def gaze(key,s):
    # dx, dy, apparent iris scale
    x,h,k={'Surprise':(0,-.23,1.01),'Astonished':(0,-.61,.541),'Akire':(-5.24,.63,.894),
           'Shy':(-2.6,1.23,.95),'Sad':(0,.14,.968),'Angry':(0,-.09,.97),
           'Jitome':(0,2.63,.948),'Pout':(4.12,.6,.911),'Sleepy':(0,3.21,1.026),
           'Delight':(0,-.85,1.036),'Doubt':(.877,.0,.968)}.get(key,(0,0,1))
    return s*24.55+x,128.45+h,k

def globe(a,s):
    def sclera(x,d,h):
        t=cblend('fffdfc','e2abb0',.78*abs(x)**4)
        return cblend(t,'b79ea7',.855*ease(-.18,-.69,h))
    # Curved, recessed sclera with a separate closed back wall.
    def white(key):
        v=[];cs=[];nx=60
        rings=[(.03,.0),(.19,0),(.35,0),(.58,0),(.73,0),(.86,0),(.93,.1),(1.,1.71),(1.,5.7),(.7,9.71),(.3,10.)]
        for r,d in rings:
            for p in seq(0,2*pi,nx)[:-1]:
                u=r*cos(p);w=r*sin(p)
                x=25.5+u*16.13;h=128.22+w*14.47
                v.append((x*s,eyeD(x,h)+d,h));cs.append(sclera(u,0,w))
        return v,faces(len(rings),nx,caps=True),cs
    a.piece('eye',white)
    # Iris and limbal ring with a sapphire-to-turquoise gradient.
    def gradient(u,w,r,t):
        C=cblend('253465','668ed2',ease(-.67,.37,w))
        C=cblend(C,'bfe6ff',ease(.07,.86,w))
        C=cblend(C,'f8f1d8',.46*ga(w-.733,.15)*ga(u,.32))
        flutes=sin(t*21+sin(3*t))*.096+sin(t*37+.8)*.103+sin(t*13)*.076
        C=tinted(C,1+flutes*ga(r-.67,.203)+.132*ga(r-.546,.095))
        C=cblend(C,cblend('1a1736','416196',ease(-.19,.68,w)),.921*ease(.777,.966,r))
        C=cblend(C,'302039',.71*ease(.944,1.,r))
        # Sculpted elliptical pupil.
        rr=sqrt((u*2.91)**2+((w+.055)*2.11)**2)
        C=cblend(cblend('191536','364681',ease(-.1,.41,w)),C,ease(.81,1.085,rr))
        return cblend(C,'465c9c',.28*ga(w+.58,.069)*ga(u,.692))
    def iris(key):
        cx,cz,sz=gaze(key,s)
        v=[];cs=[];n=88
        rings=[.017,.092,.17,.25,.299,.34,.39,.44,.49,.541,.594,.641,.70,.766,.812,.885,.928,.968,1.,1.,.86,.385]
        for j,r in enumerate(rings):
            for t in seq(0,pi*2,n)[:-1]:
                x=r*cos(t);w=r*sin(t);u=cx+8.42*sz*x;z=cz+9.56*sz*w
                dep=-.47+.24*r*r if j<=18 else [.06,.77,.94][j-19]
                v.append((u,eyeD(u,z)+dep,z))
                if key=='Basis':cs.append(gradient(x,w,r,t))
        return v,faces(len(rings),n,caps=True),cs
    a.piece('iris',iris,EMOTIONS)
    # Twin white lights with smaller points of reflected sky.
    for i,(x,h,w,ht,mat) in enumerate([
            (-.83,-4.57,1.63,1.865,'shine'),(-.14,-1.30,1.001,1.17,'shine'),
            (2.68,.316,.466,.496,'aqua'),(-3.416,3.221,.786,.821,'aqua'),
            (-2.56,4.976,.385,.482,'shine'),(4.704,4.303,.53,.78,'shine'),
            (2.91,-4.61,.29,.38,'aqua'),(-5.135,1.25,.307,.451,'aqua')]):
        def glint(key):
            cx,cz,sz=gaze(key,s)
            u=cx+x*sz;v=cz+h*sz
            k=sz*{'Delight':1.12,'Jitome':.41,'Sleepy':.42,'Akire':.74,'Angry':.883}.get(key,1.)
            return (lambda dx,d,z:(u+dx,eyeD(u+dx,v+z)-.591+d,v+z)),w*k,.189*k,ht*k
        oval(a,mat,glint,EMOTIONS,nx=16,ny=8)
    for angle,length,r in [(1.72,.49,.304),(2.38,.29,.163),(.82,.18,.141)]:
        def caustic(key):
            cx,cz,sz=gaze(key,s)
            pts=[]
            for t in seq(-1,1,20):
                theta=angle+length*t
                x=cx+5.61*sz*cos(theta);h=cz+6.65*sz*sin(theta)
                pts.append((x,eyeD(x,h)-.467,h,.018+r*sz*(1-t*t)*(.37 if key in ('Jitome','Sleepy') else 1.)))
            return pts
        a.line('aqua',caustic,EMOTIONS,sides=6)

def build(a,borders):
    for s in (1,-1):
        makeup(a,borders[s],s)
        globe(a,s)
