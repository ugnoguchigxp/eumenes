from physiognomy import *
def eye(s):
    group('01  /  Eyes & lids')
    suf=suffix(s)
    o=ball('01  Globe'+suf,(CX+s*EYE_C,EYE_Y,EYE_H),EYE_R,'sclera',128,84)
    colors=[]
    for v in o.data.vertices:
        xx,_,h=px(o.location+v.co)
        u=abs(xx-CX)
        a,b=lids(s,u)
        shadow=.54*ease(a+1.43,a-.065,h)+.969*ease(2.48,6.66,u-EYE_C)+.283*ease(4.08,7.51,EYE_C-u)+.046*ease(b-1,b,h)
        colors.append((*lerp3(color('ede2d6'),color('4e312a'),min(1.,shadow)),1))
    attr=o.data.color_attributes.new(name='Tint',domain='POINT',type='FLOAT_COLOR')
    attr.data.foreach_set('color',np.asarray(colors,dtype='f').ravel())
    rr=random.Random(774+s)
    x0=EYE_C-.37
    h0=76.41
    size=3.047
    def lens(x,h,add=0.):
        r=math.hypot(x-x0,h-h0)
        d=cornea(x,h)-.088-.47*(max(0,1-(r/size)**2))+add
        return (CX+s*x,d,h)
    colors=[];rows=[];N=136
    streak=[rr.uniform(-1.,1.) for j in range(N)]
    for r in [.045,.21,.35,.45,.47,.48,.487,.5,.54,.57,.61,.66,.71,.76,.81,.86,.89,.913,.94,.96,.984,1.]:
        row=[]
        for j in range(N):
            a=2*pi*j/N
            x=x0+size*r*cos(a);h=h0+size*r*sin(a)
            row.append(lens(x,h))
            # Dark limbal ring and collarette; fibres are encoded on the curved lens.
            g=streak[j]*.22+.05*rr.uniform(-1.,1.)+.08*sin(31*a-3*r)
            shadow=.881+.24*sin(a)
            iris=color('5b6b77')
            iris=tuple(i*(1.+g)*shadow for i in iris)
            iris=lerp3(iris,color('746353'),(.36+g)*ga(r-.596,.13))
            iris=lerp3(iris,color('231f20'),ease(.83,.95,r))
            colors.append(lerp3(color('100f12'),iris,ease(.465,.529,r)))
        rows.append(row)
    # Seal iris under the sclera.
    for r in [1.,.95,.5,.1]:
        rows.append([lens(x0+size*r*cos(2*pi*j/N),h0+size*r*sin(2*pi*j/N),.35 if r>.54 else .69) for j in range(N)])
        colors.extend([color('19171b')]*N)
    grid('02  Iris • storm grey'+suf,rows,'iris',True,caps=True,orient=True,colors=colors)
    for j,(dx,dz,r) in enumerate([(-1.19,-.604,.349),(.85,.85,.154)]):
        ball('03  Studio glint '+str(j)+suf,lens(x0+s*dx,h0+dz,-.057),(r,.105,r*.83),'gleam',16,10)
    # Separate three-dimensional tear line and upper lash margin.
    def lashpoint(u,k):
        x=mix(INNER,OUTER,u)
        h=lids(s,x)[k]
        return (CX+s*x,cornea(x,h)-.329,h+(-.096 if not k else .02))
    for k in (0,1):
        pts=[lashpoint(u,k) for u in fr(72)]
        rad=[.037+(.536 if not k else .082)*sin(pi*t)**.63*(.61+.95*t) for t in fr(72)]
        pipe(('04  Lash line' if not k else '05  Lower waterline')+suf,pts,rad,'brows' if not k else 'lid',sides=9)
    ball('06  Tear duct'+suf,lashpoint(.019,0),(.552,.365,.355),'lid',20,12)
    lashes=Pipes()
    for j in range(51):
        u=.124+.855*(j+.81*rr.random())/51
        x,d,h=lashpoint(u,0)
        k=rr.uniform(.66,1.35)*(.41+.78*sin(pi*u*.78))
        dx=s*(u-.21)*1.02*k
        pts=[(x+dx*t,d-k*(1.97*t-.36*t*t),h-.63*k*t*t-.091) for t in fr(4)]
        lashes.add(pts,[.053,.061,.051,.039,.009],5)
    for j in range(22):
        u=.33+.587*(j+.58*rr.random())/22
        x,d,h=lashpoint(u,1)
        k=rr.uniform(.44,.94)
        pts=[(x+s*(u-.21)*.57*k*t,d-k*.45*t,h+.39*k*t**1.4) for t in fr(3)]
        lashes.add(pts,[.046,.044,.026,.007],4)
    lashes.finish('07  Eyelashes'+suf,'brows')
    # Dissolve the shadow of the upper-lid fold at both ends.
    pts=[];rad=[]
    for t in fr(64):
        u=mix(8.18,23.86,t)
        z=lids(s,u)[0]-1.95+.25*sin(t*pi)
        pts.append(head_pt(s*u,z,.019))
        rad.append(.004+.092*sin(t*pi)**.53)
    pipe('08  Palpebral crease'+suf,pts,rad,'fold',sides=6)

brow_shape=pchip([(5.19,71.82,71.91),(5.84,70.42,71.96),(6.98,69.34,72.09),
                  (10.41,68.36,72.4),(14.86,68.215,71.70),(19.44,67.77,71.39),
                  (21.41,68.02,71.51),(23.6,68.99,71.56),(25.33,70.42,72.14),(26.63,72.64,72.79)])
def brow(s):
    group('01  /  Brows')
    suf=suffix(s)
    def sampleb(t,u,offset):
        x=mix(5.196,27.08,t)+.61*ease(.26,0,t)*(1-u)
        a,b=brow_shape(x)
        h=mix(a,b,u)+.213*s*ga(x-7,7)+.12*ga(x-20,3)*s
        h+=.07*sin(x*1.49+s*.66)*ga(t-.17,.56)+.046*sin(x*3.88)-.212*ga(x-14.07,5.2)
        h+=.183*ga(x-7.4,1.74)
        return head_pt(s*x,h,offset+.217*max(0,sin(pi*u))**.68*max(0,sin(pi*t))**.29)
    rows=[[sampleb(t,u,.054-.159*ease(.128,0,t)-.111*ease(.87,1.,t)) for t in fr(74)] for u in fr(11)]
    grid('01  Brow arch'+suf,rows,'brows',False,sub=1,lining=lambda x,d,h:(x,d+.84,h),flip=s>0)
    r=random.Random(232+s)
    for j,(id,num) in enumerate([('hair0',66),('hair2',88),('hair3',113),('hair4',47)]):
        hairs=Pipes()
        for _ in range(num):
            t=r.random()*.97
            u=r.random()*.86+.096
            run=r.uniform(.079,.193)*(.422+.575*ease(0,.43,t))
            end=min(t+run,1.001)
            power=1-.7*ease(0,.19,t)
            dz=(.75-u)*.29-r.uniform(.21,.65)*power+.34*ease(.72,.96,t)
            pts=[]
            thick=r.uniform(.039,.083)
            for v in fr(6):
                xx=mix(t,end,v)
                z=u+dz*v-.064*sin(pi*v)
                p=sampleb(xx,z,.091+sin(pi*v)*.127+r.uniform(-.018,.016))
                pts.append(p)
            hairs.add(pts,[max(.004,thick*(1-t**2)) for t in fr(6)],5)
        hairs.finish('02  Eyebrow hairs %d'%(j+1)+suf,id)
