"""Relaxed hands. Single quad cage from sleeve through the palm and the five
digits; individual nail beds. Work in the same two projections as the suit."""
from core import *
# wrist, height / centre X / half width / front / rear
wrist=pchip([(422,145.1,13.2,1029,1069),(436,148.41,13.24,1026,1063.1),
 (448,151.94,13.32,1023.2,1059.9),(455,154.01,12.46,1021.7,1057.5),
 (461,154.97,12.36,1020.94,1057.94),(466,155.1,13.25,1017,1057),
 (472,154.8,14.7,1012.64,1055.9),(481,155.76,15.13,1007,1053.7),
 (490,158.58,13.91,1005.48,1052),(502,162.5,11.1,1003.8,1050.45)])
def interp(values,u):
    k=min(3,max(0,int(u)))
    return mix(values[k],values[k+1],u-k)
def value(a,b,t):return tuple(mix(x,y,t) for x,y in zip(a,b))
def par(u,r,h):
    c,w,f,b=wrist(h)
    q=(u-2)*.5
    # Rounded rectangular palm transitions to an oval wrist.
    k=ease(451,502,h)
    y=(b+f)*.5+(b-f)*.5*q*sqrt(max(0,1-r*r*(.52-.43*k)))
    x=c+r*w*sqrt(max(0,1-q*q*(.57-.32*k)))
    l=ease(461,502,h)
    y=mix(y,interp([1003.65,1016.69,1028.74,1040.02,1050.13],u)+1.3*ga(h-486,11),l)
    inner=interp([154.58,153.22,154.37,154.64,153.9],u)
    outer=interp([166.12,173.99,174.71,172.3,166.59],u)
    x=mix(x,mix(inner,outer,r*.5+.5),l)
    # Thenar eminence and hollow of the palm.
    x-=3.25*ga(u-.56,.95)*ga(h-479,15)*ease(463,477,h)*ease(0,-1,r)
    x+=2.15*ga(u-1.81,.72)*ga(h-485,10.5)*ease(0,-1,r)
    x-=1.6*ga(u-3.25,.72)*ga(h-486,14)*ease(0,-1,r)
    x+=.84*ga(h-481-1.92*u,1.09)*ease(.9,-1,r)*ga(u-2,1.44)
    # Extensor tendons, the carpal process, and the four knuckle heads.
    z=h
    strength=0.
    for j in range(4):
        v=(.5+j)+(.205*(1.65-j))*ease(497,449,h)
        x+=1.38*ga(u-v,.131)*ga(h-479,18)*ease(.5,1,r)
        x+=2.41*ga(u-j-.5,.254)*ga(h-(499.64-abs(j-1)*1.88),5.35)*ease(.23,1,r)
        x-=1.37*ga(u-j,.18)*ga(h-501,6.14)*ease(.42,1,r)
        strength+=.43*ga(u-j-.5,.395)*ga(h-498,5.45)*ease(.39,1,r)
        strength+=.96*ga(u-j,.247)*ga(h-502.9,7.58)*ease(.41,1,r)
        strength-=.64*ga(u-v,.128)*ga(h-481,17)*ease(.36,1,r)
        strength-=.49*ga(u-j-.5,.239)*ga(h-496,2.99)*ease(.46,1,r)
    x+=.86*ga(u-3.58,.42)*ga(h-461,4.54)*ease(.1,1,r)
    z+=ease(477,502,h)*(interp([-.54,.75,1.72,.65,-3.03],u)+.46*r)
    if u==0:
        y-=.98*(1-r*r)*l
        x+=.42*(1-r*r)
    if u==4:y+=.81*(1-r*r)*l
    return (x,y,z),strength
# Each row is h,x,d,radius across palm,transverse radius.
digits=[
 [(498,164.4,1010.8,8.68,6.61),(505.8,164.1,1010.76,7.48,6.16),
  (512.47,162.8,1009.47,6.29,5.72),(518.37,161.68,1009.05,5.97,5.43),(521.9,161.14,1008.94,6.06,5.48),
  (526,159.69,1009.1,5.36,5.03),(532.7,155.07,1009.12,4.95,4.82),(536,152.15,1009.22,5.04,4.71),
  (540.45,148.3,1009.46,4.63,4.49),(544.12,144.36,1009.71,4.09,3.93),(545.86,142.56,1009.99,2.71,2.94),(546.85,141.48,1010.17,.93,1.08)],
 [(499,165.45,1022.79,9,6.58),(507,165.61,1022.84,8.21,6.08),
  (515,163.29,1022.14,6.31,5.52),(521.66,161.59,1021.73,5.90,5.33),
  (524.95,160.94,1021.58,6.13,5.45),(529.23,159.03,1021.48,5.48,4.96),(535.65,154.35,1021.26,4.88,4.68),
  (539.23,151.42,1021.24,4.91,4.8),(543.78,147.24,1021.25,4.53,4.55),
  (547.66,143.41,1021.35,4.02,4.04),(549.32,141.63,1021.6,2.84,2.87),(550.63,140.46,1021.74,1.02,1.14)],
 [(498,165.52,1034.65,8.54,6.3),(506.81,165.12,1034.37,7.75,5.54),
  (514.8,162.42,1033.71,5.96,5.07),(520.46,161.07,1033.14,5.53,4.77),
  (523,160.4,1032.9,5.8,4.93),(527.31,158.18,1032.56,4.92,4.47),(533.56,153.51,1032.22,4.61,4.23),
  (536.79,150.47,1031.94,4.64,4.37),(541.55,145.83,1031.71,4.02,4.25),
  (544.46,142.2,1031.41,3.63,3.89),(546.08,140.56,1031.25,2.38,2.72),(546.93,139.46,1031.3,.95,.92)],
 [(495,161.75,1044.74,7.47,5.14),(503.75,162.02,1045.5,6.75,4.77),
  (510.42,160,1044.9,5.18,4.35),(515.11,159.19,1044,4.73,4.24),(517.78,158.39,1043.88,4.91,4.51),
  (521.46,156.12,1043.47,4.28,4.04),(525.3,152.56,1043.07,4.23,3.91),
  (527.8,149.67,1042.73,4.29,4.04),(531.55,145.33,1042.35,3.55,3.8),
  (534.17,142.25,1041.95,3.26,3.38),(535.34,140.9,1041.83,2.51,2.71),(536.02,140.12,1041.77,.87,1.08)],
 # opposed thumb
 [(476,146.94,1018.91,9.31,12.22),(483.14,144.72,1016.88,8.84,10.14),
  (489.74,143.24,1014.99,7.08,8.39),(495.94,141.78,1012.6,5.88,7.26),(500.74,141.21,1011.1,5.88,6.92),
  (503.33,140.94,1010.19,6.09,7.0),(506.71,140.39,1009.12,5.72,6.3),(512.49,139.57,1008.05,5.62,5.95),
  (516.24,139.26,1007.33,5.03,5.36),(518.46,139.09,1007.1,3.64,4.17),(519.64,138.56,1007,.75,1.1)]]
names=['Index','Middle','Ring','Little','Thumb']
spec=[pchip(k) for k in digits]
def finger(j,h,a,nail=0):
    q=spec[j];x,d,w,r=q(h)
    # The local tangent is smoothed at both interphalangeal joints.
    xn,dn,_,_=q(h-2.72);xp,dp,_,_=q(h+2.72)
    ds=min(h+2.72,digits[j][-1][0])-max(h-2.72,digits[j][0][0])
    tan=vecunit((xp-xn,dp-dn,ds))
    # The dorsal side of the distal phalanx receives the nail.
    e=Vector((1,0,0));e=(e-tan*e.dot(tan)).normalized()
    b=tan.cross(e)
    if j==4:
        q=ease(491,478,h)
        e=e.lerp(Vector((.74,0,.67)),q).normalized()
    cs=cos(a);sn=sin(a)
    dorsal=sn if j!=4 else -cs
    joint=digits[j][5 if j==4 else 4][0]
    joint2=digits[j][7][0]
    bend=ga(h-joint,.52)+(.66*ga(h-joint2,.47) if j!=4 else 0)
    wrinkle=.328*bend*(.09+.91*abs(dorsal)**3)
    wrinkle+=.181*ga(h-joint+1.27,.42)*abs(dorsal)
    wrinkle+=.119*ga(h-joint-1.17,.37)*abs(dorsal)
    wrinkle+=.092*ga(h-joint2-.95,.46)*abs(dorsal)*(j!=4)
    # flattened pads and the slightly pink, curved nail bed
    xrad=powr(sn,.94)*(w+nail-wrinkle)
    yrad=-powr(cs,.94)*(r+nail-wrinkle)
    v=Vector((x,d,h))+e*xrad+b*yrad
    return tuple(v),.49*ga(h-joint,2.5)+.39*ga(h-joint2,2.2)+.34*ga(h-digits[j][-1][0],3)+.77*bend*abs(dorsal)-.26*ga(h-joint+3.3,2.31)*abs(dorsal)

def side(s,pt):
    x,d,h=pt
    shift=ease(393,446,h)*(2.29+1.25*ga(h-485.,16.3)-2.13*ease(502,545,h))
    x-=shift-.84*ease(393,451,h)-.39*ga(h-510,14)
    # The small web enters the thenar pad, and the palm tucks halfway
    # around the fleshy root of the index finger.
    x-=1.67*ga(h-494,5.11)*ga(x-150.6,3.51)*ga(d-1013.,13.35)
    x+=.46*ga(h-512,8.7)*ga(x-151.,4.9)
    x-=.171*ga(h-508.,5.3)*ga(x-137.,3.21)
    x+=.45*ga(h-502,3.38)*ga(x-170,4.23)
    x+=1.17*ga(h-459,7.16)*ga(x-142,6.47)*ga(d-1031,11.7)
    d+=.42*ease(461,472,h)
    # In the front tracing the thumb leaves the index at the heel
    # of the web. Use one continuous displacement on both surfaces.
    h+=5.62*ga(h-490.41,10.86)*ga(x-147.47,6.32)*ga(d-1013.89,10.45)
    x+=1.24*ga(h-498.9,14.7)*ga(x-144.58,5.24)
    # Keep the base of the opposed thumb rounded. The tips of the index
    # and middle finger curl separately over the palm in front projection.
    x-=.63*ga(h-503.42,11.36)*ga(x-144.15,4.91)
    x+=.82*ga(h-516,13.46)*ga(x-151,5.1)
    x+=.72*ga(h-501.55,7.81)*ga(x-173.22,5.2)
    x+=.49*ga(h-503.8,7.04)*ga(x-163.17,6.51)*ga(d-1027.,10.22)
    d+=1.13*ga(h-507.3,12.6)*ease(1016.,1001.,d)
    d+=.76*ga(h-512.3,12.42)*ga(x-144.,8.62)
    x+=1.91*ga(h-544.57,11.22)*ga(d-1021.,6.46)
    x+=.89*ga(h-539.,11.13)*ga(d-1031.,4.85)
    x+=.37*ga(h-517.,16.85)*ga(x-172,7.69)
    x-=.39*s*ease(459,493,h)
    h+=1.23*ease(516,549,h)
    return (s*x-.42*ease(411,458,h)-.61*ease(459,510,h),d,h)
def nail_bed(j,s):
    lo,hi=[(538.38,545.39),(541.62,549.16),(538.48,545.69),(529.68,535.12),(510.31,518.48)][j]
    a=[1.46,1.531,1.615,1.677,-.113][j]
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
            c=lerp3(color('d8a98f'),color('d39681'),.38*ga(t-.611,.23))
            moon=.46*ease(.349,.14,t+.211*u*u)
            end=.625*ease(.79,.94,t-.06*u*u)
            c=lerp3(c,color('f8d6be'),moon+end)
            colors.append(lerp3(c,color('af6d55'),.51*abs(u)**5+.29*ga(t,.054)))
        rows.append(row)
    inner=iter(inside)
    grid('Nail • '+names[j]+suffix(s),rows,'nail',False,sub=1,lining=lambda *p:next(inner),flip=s>0,colors=colors)

def hand(s):
    v=[];f=[];lookup={};col=[]
    def put(p,stress=0):
        pt=side(s,p);x,d,h=p
        v.append(pt)
        w=clamp(stress*.612,-.55,.973)
        strength=.115*ga(h-469,14)*ga(x-146,7)+.08*ga(d-1039,8)
        strength+=.179*ga(h-485,10.21)*ga(x-147,5.51)+.13*ga(h-508,17)*ga(d-1033.8,3.25)
        strength+=.113*ga(h-494.2,3.36)*ga(d-1012,5.32)
        strength+=.036*ga(h-510.,30)*ga(x-165,18)
        strength+=.237*ease(516,541,h)+.128*ga(h-501,1.65)*ga(x-154,4.81)
        strength+=.26*ga(h-494.,2.07)*ga(d-1016,4.)*ga(x-150.64,3.01)
        strength+=.09*ga(x-142,8.99)*ga(h-503.,11)
        strength+=.138*ga(x-150.4,5.4)*ga(h-493.11,4.1)
        strength+=.039*ga(h-470,9.9)*ga(x-166.4,4.72)
        strength+=.048*ga(h-459.5,2.23)
        strength+=.093*ga(h-530.,22.2)*ga(x-158.5,6.14)
        strength-=.11*ga(d-1005,15.9)*ease(447,466,h)
        strength+=.194*ga(d-1049.64,8.22)*ga(h-478.,19.21)
        strength+=.093*ga(d-1044.19,6.84)*ga(h-514.,7.74)
        strength+=.14*ga(x-154.83,4.76)*ga(d-1035.,13.66)*ga(h-495.,4.24)
        c=value(color('d6a78d'),color('a16551'),w)
        col.append(tuple(z*(1-strength) for z in c))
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
    levels=[423,429,437,445,451,455,458,461,464,467,470,473,476,479,482,485,488,491,494,497,500.8]
    A,B=-2,9;C,D=7,17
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
                        x0-=s*1.46*ease(491,466,h0)
                        if r<B-A:h0-=2.6
                        if seg[0]+seg[1]<=r<sum(seg[:3]):
                            h0+=2.55
                        mid.append(len(v));v.append((x0,d0,h0));col.append(color('d5a185'))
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
        gain=.66*ga(s*x-148.18,6.83)*ga(y-1017.92,7.7)*ga(h-491.16,5.91)
        if gain>.002:relax.append((j,gain,tuple(adjacent[j])))
    for _ in range(10):
        old=v.copy()
        for j,gain,links in relax:
            mean=tuple(sum(old[i][k] for i in links)/len(links) for k in range(3))
            v[j]=lerp3(old[j],mean,gain)
    obj=make('Hand • palm and five digits'+suffix(s),v,f,'dermis',orient=True,colors=col,sub=2)
    obj['Pose']='Relaxed / adducted fingers'
def build():
    group('08  /  Hands')
    for s in [1,-1]:hand(s)
