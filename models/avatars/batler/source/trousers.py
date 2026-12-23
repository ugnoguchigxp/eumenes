from core import *
# row | inseam, outer edge in front | front, rear depth in profile
cut=pchip([
(348,0,70,990,1094),(382,0,77,987,1098),(410,0,82,986,1103),
(445,0,86,990,1106),(470,0,87.5,992,1106),(490,0,87.3,993,1103),
(504,0,87.1,993.3,1098.8),(520,1,86.7,994.7,1097),
(550,4.7,85,997.9,1095),(575,7.5,82.7,1001.3,1093.6),(608,11.7,79.5,1006.5,1091.5),
(630,14.4,78.7,1009.8,1089.8),(655,17.3,78.8,1013.8,1092),
(677,18,78.8,1017.6,1093.2),(696,19.4,80,1021.6,1096.7),(717,19.1,82,1024.6,1098),
(743,18.4,82.7,1026,1098.8),(765,19.2,81.3,1026.3,1098.2),
(806,23,78.9,1027.9,1095.1),(833,24.6,78.4,1029,1092.2),
(850,24.2,77.8,1025.5,1091),(874,26,77.3,1023.5,1090.4),(885,26.4,77,1022.2,1090.5),
(900,28.6,75.1,1019,1089.8),(906,29.15,75,1018.9,1089.8)])
def press(t,w=.22):
    return max(0,1-(sqrt(t*t+.00018)-.0134)/w)**2
def leg(h,t,s,off=0):
    xi,xo,p,b=cut(h)
    # Remove the depth added by the press at the shin and seat.
    p+=1.08*ease(491,531,h)+.48*ga(h-792,47)+2.21*ease(850,893,h)
    b-=2.79*ease(499,571,h)+1.22*ga(h-506,18)-1.11*ga(h-646,12)+1.16*ga(h-666,6)-.994*ga(h-682,8)+.67*ga(h-705,14)
    xi+=.99*ease(512,558,h)*ease(672,620,h)+.76*ease(676,755,h)+.52*ga(h-851,36)
    xo+=-.43*ga(h-524,38)-.65*ga(h-693,35)+.43*ga(h-763,28)+.48*ga(h-889,11)
    c=(xo+xi)/2;r=(xo-xi)/2;d=(p+b)/2;ry=(b-p)/2
    x=c+r*sin(t);y=d-ry*cos(t)
    a=abs((t+pi/2)%(2*pi)-pi)
    bend=ease(436,504,h)
    if h<504:
        # Grow the two trouser tubes out of the shared hip, with an unbroken saddle.
        u=pi/2-a*.5
        side=1 if t<=pi/2 else -1
        v=1-ease(414,504,h)
        q=(1-bend)*(.75+.25*v)
        q+=.62*(1-q)*ease(504,489,h)*ease(.7,0,u)
        x=mix(x,xo*sin(u),q)
        y=mix(y,d-side*ry*cos(u),q)
        y+=side*(.66*ga(x,.82)+1.2*ga(x,5.5))*ease(501,465,h)
        if abs(u)<1e-7:y=d-side*(ry*q-(.66+1.2)*ease(501,465,h))
    m=sin(t);k=cos(t)
    angle=min(abs(t),abs(pi-t));front=k>=0
    shift=.006*sin(.018*h)+(.001 if front else -.003)
    ridge=(t if front else pi-t)-shift
    sh=(1.91*press(ridge,.25)+.24*ga(ridge,.22))*ease(433,518,h)
    sh+=.46*ga(ridge,.7)*ease(506,650,h)
    # Gathered wool along the knee, fork, and the break above the shoe.
    wr=0
    if h<588:
        wr=(1.65*ga(h-481-32*(m+1),7.5)-1.7*ga(h-489-32*(m+1),9.3))*ga(m+.66,.47)*(.52 if front else 1)
        wr+=1.27*ga(h-489+21*m,11)*ga(m-.24,.52)*(1 if not front else .36)
        wr*=ease(438,480,h)
    if 562<h<758:
        # oblique creases wrapping from the rear into the outside seam
        wr+=ga(t-2.48,.69)*(2.1*ga(h-660+42*(t-2.45),14)-2.55*ga(h-673+44*(t-2.45),10))
        wr+=ga(t-2.18,.72)*(1.75*ga(h-685+46*(t-2.45),12)-1.08*ga(h-699+48*(t-2.45),12))
        wr+=ga(t-3.98,.43)*(1.55*ga(h-644-51*(t-3.5),17)-1.0*ga(h-653-48*(t-3.38),12))
        wr+=ga(t-.94,.38)*(.93*ga(h-673-56*(t-.85),20)-1.23*ga(h-662-60*(t-.85),18))
        wr+=ga(t+.73,.37)*(-.8*ga(h-679+59*(t+.73),16))
    if h>741:
        wr+=ga(t-.96,.38)*(-1.1*ga(h-821+65*(t-.92),20)+.56*ga(h-844+54*(t-.92),15))
        wr+=ga(t+.63,.41)*(-.72*ga(h-834-72*(t+.72),20))
        wr+=ga(t-2.07,.51)*(-1.1*ga(h-870+71*(t-2.07),17))
        wr+=ga(t-3.93,.38)*(.92*ga(h-881-59*(t-3.93),20))
        wr+=ga(t-.55,.49)*(.73*ga(h-881-18*t,13))
    # Drapes below the crotch pick up the bias of the cloth.
    wr+=ga(t+.49,.53)*(1.13*ga(h-494.+22*t,6.8)-1.64*ga(h-504+22*t,7.1))
    wr+=ga(t-.69,.429)*(1.14*ga(h-562-47*(t-.53),19.1)-.93*ga(h-573-43*(t-.53),16.21))
    wr+=ga(t-3.56,.36)*(-1.37*ga(h-515+30*(t-3.4),10.66)+1.07*ga(h-525+32*(t-3.54),10.2))
    wr+=ga(t-3.52,.461)*(1.04*ga(h-661-29*(t-3.35),11.6)-1.54*ga(h-673-33*(t-3.35),11.15))
    wr+=ga(t-2.77,.464)*(1.12*ga(h-653+29*(t-2.89),11.4)-1.67*ga(h-664+32*(t-2.89),10.7))
    # The outer line pulls across the patella and breaks diagonally
    # into the inner seam. Avoid an evenly inflated cylindrical leg.
    wr+=ga(t-1.94,.49)*(1.1*ga(h-666+36*(t-1.88),13.6)-1.68*ga(h-652+39*(t-1.88),11.56))
    wr+=ga(t-1.35,.62)*(-1.49*ga(h-838+58*(t-1.35),12)+.93*ga(h-825+56*(t-1.35),14.3))
    wr*=1.26
    # Inset seam channels.
    th=t-pi/2
    wr-=.23*ga(th,.036)
    wr*=ease(-1.56,-1.3,t)*ease(4.71,4.41,t)
    y-=(wr+off+sh)*k
    x+=(wr+off)*m
    # Tailor's diagonal hem: higher over the tongue, lower at the heel.
    # Curve the front edge over the tongue, with the longer rear
    # lying over the counter. Keep the inseam high at the break.
    z=h+ease(829,906,h)*(-5.14*k-.16*cos(2*t)+.43*s*sin(t+.34)-.63
        -1.78*m*m*ease(-.28,.21,k)+.46*ease(.05,-.52,k))
    x-=.52*ease(890,906,h)*m
    x+=1.12*ease(830,906,h)*ga(t-.35,.78)
    y-=1.8*ease(869,906,h)*ga(t-.24,.56)
    return (s*x-(.82+.25*ease(615,780,h))*ease(420,574,h),y,z)

def build():
    from shading import material
    group('06  /  Trousers & socks')
    material('presscloth','05b  |  Pressed wool • crease','1c1c28',.636,.096,sheen=.022,noise=1440,amount=.557,dist=.113,twill=True,tint=True)
    levels=[348,352,362,376,398,416,428]+seq(438,502,22)+[504,506,510,515,522,530,539,550,566,581,596]+seq(609,702,25)+[711,720,730,740,755,767,781,792,803,813,823,830,838,845,851,858,865,871,876,881,886,890,894,898,902,905,906]
    ang=sorted(set([round(a,6) for a in seq(-pi/2,pi*1.5,104 if HI else 80)]+[round(t+a,6) for t in (0,pi) for a in [-.038,-.012,.012,.038]]))
    ang[0]=-pi/2;ang[-1]=pi*1.5
    n=len(ang)-1
    verts=[];fs=[];seam={};uv=[];clr=[]
    for s in [1,-1]:
        prev=[]
        for h in levels:
            ring=[]
            for j in range(n+1):
                key=(h,0 if h>=504 else j)
                if j in (0,n) and key in seam:
                    ring.append(seam[key]);continue
                if j in (0,n) and h<504:seam[key]=len(verts)
                if j==0 and h>=504:
                    if h==504:seam[key]=len(verts)
                    else:seam[key]=len(verts)
                ring.append(len(verts))
                verts.append(leg(h,ang[j],s))
                theta=ang[j];r=theta if cos(theta)>=0 else pi-theta
                crease=ease(438,510,h)*(.63+.37*ease(506,629,h))
                v=1.+crease*(.91*ga(r,.0156)-.29*ga(r-.039,.03)+.071*ga(r+.071,.07))
                v*=1-.22*ga(theta-pi/2,.028)
                v*=1.-ease(478,427,h)*.29-.07*ga(h-493,18)*ga(theta+.89,.46)
                v*=1.+.014*max(cos(theta),0)**.65+.145*max(-cos(theta),0)**.65
                v*=1.+.155*ga(r+.061,.088)*ga(h-647,212)-.084*ga(r-.106,.142)*ga(h-697,205)
                v*=1+.093*ga(r+.18,.09)*ga(h-730,171)+.061*ga(r+.57,.11)*ga(h-553,72)
                clr.append(tuple(z*v for z in color('1c1c28')))
                uv.append((.25+s*.249*j/n+.5*(s<0),1-(h-345)/570))
            if h>504:seam.pop((h,0),None)
            if prev:
                for i in range(n):
                    q=(prev[i],prev[i+1],ring[i+1],ring[i])
                    fs.append(q[::-1] if s==1 else q)
            prev=ring
    # A single shared vertex at the top of the two inseams.
    def lining(x,d,h):
        a,b,p,q=cut(h)
        dx=-(.82+.25*ease(615,780,h))*ease(420,574,h)
        taper=ease(456,505,h)
        c=dx+taper*.5*(a+b)*math.tanh((x-dx)/max(.32,13.5-13.18*ease(481,512,h)))
        return (mix(x,c,.027),mix(d,.5*(p+q),.026),h-1.45*ga(h-504,17)*ga(x-dx,20))
    obj=make('Dress trousers • continuous saddle',verts,fs,'presscloth',sub=1,lining=lining,uv=uv,colors=clr)
    for s in (-1,1):
        suf=suffix(s)
        for j,a in enumerate([pi/2,pi/2+.017]):
            pipe(('Outseam' if j==0 else 'Outseam • pick stitch')+suf,[leg(h,a,s,.038) for h in seq(427,905,120)],.265 if j==0 else .095,'edging' if j==0 else 'thread')
        pipe('Hem fold'+suf,[leg(905.68,-pi/2+2*pi*j/n,s,.015) for j in range(n)],.44,'pants',closed=True)
        # Foot opening, high enough to be hidden inside the trousers.
        rows=[]
        for h,rx,ry,y in [(860,16,20,1059),(889,14,20.3,1057),(900,14.2,21.4,1056),(911,12.9,20.3,1054),(918,13.2,20.3,1053),(934,15,20.1,1050)]:
            rows.append([(s*(53.3+rx*sin(t)),y-ry*cos(t),h) for t in seq(0,2*pi,40)[:-1]])
        grid('Fine rib sock'+suf,rows,'socks',caps=True,orient=True,sub=1)
    def fly(x,h):
        l=-pi/2;r=0
        for i in range(19):
            k=(l+r)/2
            if leg(h,k,1)[0]<x:l=k
            else:r=k
        return (x,leg(h,k,1)[1]-.24,h)
    pipe('Fly • overlap',[fly(.18,h) for h in seq(388,477,47)],.49,'edging')
    pts=sample([(16,389),(16.5,416),(16.4,441),(15,451),(10,457),(1.3,460.8)],8)
    pipe('Fly • top stitch',[fly(x,h) for x,h in pts],.255,'thread')
