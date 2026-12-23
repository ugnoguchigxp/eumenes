"""Continuous palm, interdigital webs, five digits, nail beds and skin shading."""
from core import *
# Palm sections are registered to the front tracing. The four metacarpals
# recede in depth like the profile drawing, with a soft bend at the wrist.
wrist=pchip([
 (453,154.42,10.11,731.61,753.94),(461,158.42,11.09,730.01,753.44),
 (470,162.83,11.26,728.76,752.26),(477,167.38,11.74,727.49,751.72),
 (484,172.46,12.71,725.27,752.33),(490,177.24,13.72,723.11,754.23),
 (497,182.51,14.06,721.24,755.66),(504,188.07,12.81,719.89,756.79),
 (511,193.71,9.78,719.56,757.01)])
def across(values,u):
    j=min(3,max(0,int(u)))
    return mix(values[j],values[j+1],u-j)
def par(u,r,h):
    c,w,front,back=wrist(h)
    q=(u-2.)*.5
    k=ease(475.,510.,h)
    d=(front+back)*.5+(back-front)*.5*q*sqrt(1.-r*r*(.56-.46*k))
    x=c+w*r*sqrt(1.-q*q*(.54-.28*k))
    f=ease(481.,510.,h)
    d=mix(d,across([719.6,729.76,739.57,748.63,756.72],u),f)
    low=across([185.1,185.46,185.86,183.52,183.11],u)
    high=across([198.03,202.98,201.62,197.13,192.6],u)
    x=mix(x,mix(low,high,.5+.5*r),f)
    palmar=ease(.21,-.91,r)
    dorsal=ease(.18,.93,r)
    # Thenar pads, palmar arch, padded ulnar border.
    x+=palmar*(-3.16*ga(u-.566,.91)*ga(h-494.78,12.94)+2.29*ga(u-1.958,.701)*ga(h-496.4,9.22))
    x-=1.68*palmar*ga(u-3.07,.942)*ga(h-496.,11.06)
    x+=.319*palmar*ga(h-493.-2.09*u,.938)*ga(u-1.78,1.17)
    x+=dorsal*.683*ga(u-3.6,.431)*ga(h-477.8,3.6)
    shade=.164*palmar*ga(h-501.,17.61)
    for j in range(4):
        ridge=(.5+j)+(.169*(1.85-j))*ease(504.,472.,h)
        x+=dorsal*(.818*ga(u-ridge,.172)*ga(h-496.,14.74)+1.6*ga(u-j-.5,.27)*ga(h-507.62+abs(j-1)*1.66,4.96))
        x-=dorsal*.97*ga(u-j,.122)*ga(h-508.,4.14)
        shade+=dorsal*(.461*ga(u-j-.5,.38)*ga(h-506.1,4.41)+.58*ga(u-j,.202)*ga(h-509.,5.88)-.22*ga(u-ridge,.166)*ga(h-491.,17.))
    z=h+f*(across([-.47,.6,1.28,.42,-3.35],u)-1.32*r)
    if u==0:d-=.77*(1-r*r)*f
    if u==4:d+=.63*(1-r*r)*f
    return (x,d,z),shade
# h, centre X, depth, front-view and side-view radius (local to finger axis).
digits=[
 [(508.,194.88,724.78,6.01,5.44),(515.27,198.71,724.67,5.38,4.73),
  (521.28,202.06,724.35,4.51,4.34),(526.34,205.07,724.14,4.23,4.14),(528.66,206.6,724.06,4.31,4.19),
  (532.46,209.24,723.91,3.954,3.83),(537.18,212.78,723.62,3.76,3.58),(539.12,214.2,723.51,3.816,3.64),
  (543.39,217.47,723.58,3.491,3.44),(547.1,220.33,723.48,3.07,3.12),(549.69,222.61,723.22,2.11,2.09),(550.72,223.04,723.01,.701,.74)],
 [(508.,194.6,734.61,6.28,5.12),(516.1,198.64,734.86,5.42,4.67),
  (522.65,202.24,734.92,4.82,4.25),(528.46,205.01,734.74,4.38,4.19),(530.66,205.92,734.59,4.48,4.22),
  (534.7,207.16,734.32,4.08,3.89),(541.48,208.68,734.15,3.81,3.64),(544.38,209.25,734.11,3.91,3.64),
  (548.74,210.16,734.23,3.73,3.52),(554.27,211.79,734.24,3.51,3.29),(558.17,213.91,734.08,2.28,2.34),(560.37,215.12,733.93,.703,.73)],
 [(507.,192.,744.34,6.19,4.89),(515.4,195.31,744.53,5.27,4.33),
  (521.1,197.01,744.54,4.55,3.93),(525.49,198.07,744.53,4.131,3.84),(527.95,198.43,744.65,4.23,3.911),
  (532.15,198.62,744.53,3.77,3.723),(536.5,198.61,744.44,3.51,3.48),(538.28,198.54,744.27,3.62,3.58),
  (543.08,198.81,744.08,3.42,3.41),(547.78,199.63,743.96,3.03,3.05),(550.91,200.57,743.77,1.89,2.22),(552.02,201.32,743.62,.6,.72)],
 [(505.,188.63,752.83,4.49,4.07),(512.26,192.62,753.43,4.41,4.09),
  (516.94,194.82,753.67,3.99,3.57),(520.34,196.31,753.57,3.68,3.56),(522.24,196.9,753.51,3.74,3.56),
  (525.08,197.43,753.57,3.48,3.27),(528.57,197.81,753.49,3.08,3.08),(530.36,198.01,753.42,3.21,3.11),
  (533.53,198.53,753.24,2.93,2.84),(537.79,199.29,753.04,2.69,2.62),(540.42,200.42,752.83,1.89,1.93),(541.44,200.94,752.78,.622,.58)],
 [(492.,166.96,728.12,7.68,8.74),(500.61,169.47,724.89,7.33,7.09),
  (505.67,172.24,722.22,6.23,5.67),(510.97,175.24,720.07,5.31,5.03),(515.21,177.48,718.41,4.99,4.71),
  (519.01,178.86,717.08,5.,4.68),(523.16,179.89,716.37,4.65,4.41),(528.93,181.29,715.77,4.238,4.16),
  (533.91,182.02,715.87,3.87,3.97),(537.27,182.85,715.93,2.76,3.06),(539.2,183.55,715.54,.84,.75)]]
spec=[pchip(x) for x in digits]
names=['Index','Middle','Ring','Little','Thumb']
def finger(j,h,a,nail=0.):
    q=spec[j];x,d,w,r=q(h)
    xp,dp,_,_=q(h+3.46);xn,dn,_,_=q(h-3.46)
    length=min(h+3.46,digits[j][-1][0])-max(h-3.46,digits[j][0][0])
    tang=vecunit((xp-xn,dp-dn,length))
    e=Vector((1,0,0));e=(e-tang*e.dot(tang)).normalized()
    b=tang.cross(e)
    if j==4:
        e=e.lerp(Vector((.86,0.,.51)),ease(510,489,h)).normalized()
    sn=sin(a);cs=cos(a)
    dorsal=sn if j<4 else -cs
    joint=digits[j][4 if j<4 else 5][0]
    joint2=digits[j][7][0]
    bend=ga(h-joint,.661)+(.64*ga(h-joint2,.575) if j!=4 else 0)
    wrinkle=(.218*bend+.097*ga(h-joint+1.33,.511)+.073*ga(h-joint-1.46,.44))*(.117+.883*abs(dorsal)**2)
    p=Vector((x,d,h))+e*(powr(sn,.907)*(w+nail-wrinkle))-b*(powr(cs,.932)*(r+nail-wrinkle))
    stress=.416*ga(h-joint,2.19)+.308*ga(h-joint2,1.86)+.156*ga(h-digits[j][-1][0]+1.13,4.72)+.443*bend*abs(dorsal)
    return tuple(p),stress
def side(s,pt):
    x,d,h=pt
    return s*x,d,h

def nail_bed(j,s):
    lo,hi=[(542.34,549.1),(550.28,558.47),(542.96,550.24),(533.67,540.29),(529.41,537.84)][j]
    a=[1.317,1.531,1.652,1.736,-.042][j]
    def point(u,t,depth=0):
        h=mix(lo+.97*u*u,hi-.68*u*u,t)-(.04 if j==4 else .744)
        width=[.61,.64,.615,.58,.596][j]*(.79+.21*sin(pi*t)**.826)
        return side(s,finger(j,h,a+u*width,depth+.082+.159*(1-u*u)*sin(pi*t))[0])
    rows=[];colors=[];inside=[]
    # A softly rolled free margin, a pale half-moon, and a pink nail bed.
    for t in [0,.022]+seq(.08,.92,15)+[.976,1]:
        row=[]
        for u in seq(-1,1,18):
            row.append(point(u,t))
            inside.append(point(u,t,-.314))
            c=lerp3(color('ffd0c8'),color('f39f9e'),.38*ga(t-.611,.23))
            moon=.46*ease(.349,.14,t+.211*u*u)
            end=.625*ease(.79,.94,t-.06*u*u)
            c=lerp3(c,color('fff4e8'),moon+end)
            colors.append(lerp3(c,color('cd7970'),.51*abs(u)**5+.29*ga(t,.054)))
        rows.append(row)
    grid('Nail • '+names[j]+suffix(s),rows,'nail',False,sub=1,lining=inside,orient=True,colors=colors)

def hand(s):
    v=[];f=[];lookup={};col=[]
    def put(p,stress=0):
        pt=side(s,p);x,d,h=p
        v.append(pt)
        w=.292*stress+.122*ga(h-476,3.65)+.308*ease(512,553,h)
        w+=.147*ga(x-179.,6.53)*ga(h-504.,6.98)
        w+=.213*ease(509.,539.,h)*ga(d-716.,3.23)+.283*ga(h-507.,5.62)*ga(x-189.,5.57)
        w+=.088*ga(h-510,2.54)+.116*ga(d-751.,6.64)
        col.append(cblend('ffe3d8','f18478',w))
        return len(v)-1
    # The lower perimeter encloses four quadrilateral portals for the digits.
    X=4;Y=6;N=(Y*4+X)*2
    def ur(i):
        i=i%N
        if i<=4*Y:return i/Y,-1
        if i<=4*Y+X:return 4,2*(i-4*Y)/X-1
        if i<=8*Y+X:return (8*Y+X-i)/Y,1
        return 0.,1-2*(i-8*Y-X)/X
    def point(i,j):
        i=i%N
        if (i,j) not in lookup:
            lookup[(i,j)]=put(*par(*ur(i),levels[j]))
        return lookup[(i,j)]
    levels=[453,457,461,465,468,471,474,477,480,483,486,489,492,495,498,500,502,504,506,508,510.]
    A,B=-2,8;C,D=8,17
    for j in range(len(levels)-1):
        for i in range(-2,N-2):
            if A<=i<B and C<=j<D:continue
            f.append((point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1)))
    f.append(tuple(point(i,0) for i in range(N)))
    def join(a,b):
        assert len(a)==len(b)
        f.extend((a[i-1],a[i],b[i],b[i-1]) for i in range(len(a)))
    J=len(levels)-1
    def ybase(i):
        if i==0:return [point(-r,J) for r in range(X+1)]
        if i==4:return [point(4*Y+r,J) for r in range(X+1)]
        return [point(i*Y,J)]+[put(*par(i,2*r/X-1,levels[-1]+1.27*sin(pi*r/X))) for r in range(1,X)]+[point(8*Y+X-i*Y,J)]
    bridges=[ybase(i) for i in range(5)]
    for j in range(5):
        if j<4:
            prev=[point(i,J) for i in range(Y*j,Y*j+Y)]+bridges[j+1][:-1]+[point(8*Y+X-i,J) for i in range(Y*j+Y,Y*j,-1)]+bridges[j][:0:-1]
            seg=[Y,X,Y,X]
        else:
            prev=[point(i,C) for i in range(A,B)]+[point(B,k) for k in range(C,D)]+[point(i,D) for i in range(B,A,-1)]+[point(A,k) for k in range(D,C,-1)]
            seg=[B-A,D-C,B-A,D-C]
        angles=[-(i*.5+.25+.5*u/n)*pi for i,n in enumerate(seg) for u in range(n)]
        for i in range(1,len(digits[j])):
            a,b=digits[j][i-1][0],digits[j][i][0]
            count=1 if i==1 else max(2,int((b-a)*1.13))
            for k in range(count):
                h=mix(a,b,(k+1)/count)
                ring=[put(*finger(j,h,alpha)) for alpha in angles]
                if i==1 and j==4:
                    # Thenar web spans from the base of the index finger.
                    mid=[]
                    for r,(one,two) in enumerate(zip(prev,ring)):
                        x0,d0,h0=lerp3(v[one],v[two],.51)
                        x0-=s*1.74*ease(503,478,h0)
                        if r<B-A:h0-=2.26
                        if seg[0]+seg[1]<=r<sum(seg[:3]):
                            h0+=2.16
                        mid.append(len(v));v.append((x0,d0,h0));col.append(color('ffddd1'))
                    join(prev,mid);prev=mid
                join(prev,ring);prev=ring
        f.append(tuple(prev))
        nail_bed(j,s)
    # Relax just the first interdigital web as one continuous patch.
    adjacent=[set() for _ in v]
    for loop in f:
        for j,k in zip(loop,loop[1:]+loop[:1]):
            adjacent[j].add(k);adjacent[k].add(j)
    relax=[]
    for j,(x,y,h) in enumerate(v):
        gain=.66*ga(s*x-177.7,8.62)*ga(y-724.86,7.52)*ga(h-504.,6.37)
        if gain>.002:relax.append((j,gain,tuple(adjacent[j])))
    for _ in range(10):
        old=v.copy()
        for j,gain,links in relax:
            mean=tuple(sum(old[i][k] for i in links)/len(links) for k in range(3))
            v[j]=lerp3(old[j],mean,gain)
    obj=make('Hand • palm and five digits'+suffix(s),v,f,'skin',orient=True,colors=col,sub=2)
    obj['Pose']='Open, relaxed • three-view pose'
def build():
    group('09  /  Hands')
    for s in [1,-1]:hand(s)
