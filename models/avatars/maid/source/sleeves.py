"""Puffed sleeves, fitted lower sleeves, rolled double cuffs and cuff links."""
from core import *
# Sections through puff and narrow sleeves. Each is h, x, d, rx, rd.
puff=[
 (209.,73.,760.,4.22,6.5),(211.,72.42,760.,10.6,13.71),
 (216.,72.,759.68,17.88,23.36),(223.,73.2,759.13,21.33,30.18),
 (232.,74.2,759.96,23.31,34.7),(240.,76.24,760.91,25.55,36.9),
 (250.,81.,761.46,27.54,37.57),(261.,86.46,762.45,31.68,39.72),
 (270.,90.24,762.62,34.38,43.79),(275.51,91.62,762.5,34.06,44.23),
 (282.5,92.,763.81,32.29,43.38),(292.,91.21,764.72,30.08,41.46),
 (301.,90.45,764.69,26.69,37.16),(308.,90.02,764.38,22.42,30.31),
 (314.76,89.61,764.,18.44,23.21),(318.1,88.37,763.29,13.43,15.35),
 (319.77,88.57,762.51,8.44,10.12)]
sleeve=[
 (305.,87.8,765.27,14.34,16.23),(308.,88.29,764.84,19.11,19.51),
 (313.,89.34,764.2,21.77,21.52),(318.,89.81,763.42,21.98,21.94),
 (323.,91.25,763.33,21.51,21.22),(333.,94.84,761.95,20.39,20.33),
 (343.,98.04,760.62,20.37,19.43),(351.55,101.37,760.01,20.84,19.86),
 (358.,104.61,759.22,21.34,20.25),(367.,109.81,757.52,22.91,21.13),
 (378.,115.84,756.07,23.95,22.17),(389.,120.54,754.03,24.11,22.35),
 (400.,125.11,752.62,23.57,21.95),(410.,129.88,750.75,22.68,20.48),
 (420.,135.46,748.52,20.97,19.23),(432.,142.81,746.71,18.52,17.22),
 (440.,147.42,745.33,16.53,15.78),(448.,151.83,743.81,15.63,14.37),
 (453.,154.52,743.05,13.42,13.53),(458.,156.67,742.21,12.18,12.17)]
gathers=[
 # Angle at join, swing per 20 units, amplitude, width, extent.
 (-2.93,-.46,3.57,.181,14.91),(-2.32,-.17,4.29,.138,17.43),
 (-1.52,-.08,3.63,.173,14.57),(-.855,-.19,4.42,.135,19.3),
 (-.041,.351,6.05,.137,17.04),(.564,.279,5.56,.154,19.61),
 (1.32,.187,7.02,.155,16.3),(1.89,.42,6.97,.149,17.2),
 (2.66,.371,6.09,.163,16.09)]
def puff_point(a,row):
    h,x,d,rx,rd=row
    z=h-(4.13*sin(a)+1.4*cos(a))*ease(261.,310.,h)
    r=0;shade=0
    for A,beta,amp,width,length in gathers:
        az=A+beta*(309.-h)/20.
        b=ga(h-304.18,length)*ease(318.,309.,h)
        mark=a_ga(a,az,width)*b
        r-=amp*mark
        r+=.192*amp*b*a_ga(a,az-width*1.63,width*.991)
        shade+=.92*mark+.231*b*a_ga(a,az,width*1.465)
    cap=ga(h-218.,19.9)
    for az in (1.1,1.991,2.69):
        x0=az+.011*(h-217.)
        r-=2.36*cap*a_ga(a,x0,.146)
        shade+=.324*cap*a_ga(a,x0,.17)
    r+=1.62*ga(h-269.1,14)*cos(3*a+.02*h)+1.26*ga(h-246,17)*cos(5*a-.47)
    x+=(rx+r)*sin(a);d-=(rd+r)*cos(a)
    shade+=.21*ease(264.,304.,h)+.256*ga(h-225.,17.4)*ga(x-70.,18.)
    shade+=.46*ease(82.,61.,x)+.32*ga(h-311.,5.4)
    return (x,d,z),cblend('383651','171629',shade)
def lower_point(a,q):
    h,x,d,rx,rd=q
    si=sin(a);co=cos(a)
    z=h-(4.13*si+1.4*co)*ease(343.,313.,h)
    z+=(-5.49*si+1.12*co)*ease(407.,449.,h)
    r=0.;color0=0.
    # Radiating seam folds below gathers and two diagonal folds at each elbow.
    for base,dh,width,b,a0,spread,amp in [
        (316.77,-9.83,2.64,-1.,-.33,.91,2.1),(314.06,4.11,2.08,.42,.91,.85,1.24),
        (321.33,-8.31,2.77,-2.3,2.65,.976,1.96),(315.83,8.51,2.01,.2,3.01,.66,1.62),
        (355.37,-6.7,2.156,1.,.069,1.06,1.98),(363.21,-5.43,2.93,-3.46,.064,.491,3.78),
        (358.6,8.06,2.8,2.39,1.055,.823,2.04),(362.,-8.5,3.36,1.14,2.974,.956,3.89),
        (349.26,7.62,2.63,1.,3.317,.921,1.799),(364.4,5.46,2.74,-1.04,-1.235,.725,2.75),
        (433.27,5.73,3.14,1.,-.374,.86,1.53),(438.26,-3.21,2.64,-1.,-2.776,.791,1.12)]:
        delta=h-(base+dh*si+b*co)
        q=a_ga(a,a0,spread)
        p=q*ga(delta,width)
        r-=p*amp
        r+=.57*amp*q*ga(delta+width*1.27,width*1.11)
        color0+=.254*amp*p+.139*q*ga(delta,width*1.77)
    r+=1.83*ga(h-358.,3.8)
    r+=.63*cos(4.*a+sin(h*.052))*ga(h-377,32.)
    x+=(rx+r)*si;d-=(rd+r)*co
    color0+=.52*ga(h-312.,8.13)+.163*ga(h-353,9.94)+.25*ga(h-441,7.94)
    color0+=.113*(1.-si)+.034*sin(h*.066)
    return (x,d,z),cblend('35344f','161528',color0)
def shape_sleeve(s):
    suf=suffix(s)
    def loft(name,dat,get,n,res):
        rows=[];cs=[]
        for q in prof(dat,res):
            row=[]
            for a in seq(0,2*pi,n)[:-1]:
                (x,d,h),c=get(a,q)
                row.append((x*s,d,h));cs.append(c)
            rows.append(row)
        grid(name+suf,rows,'navy',caps=True,orient=True,sub=1,colors=cs)
    loft('Sleeve • puff',puff,puff_point,96,2.44)
    loft('Sleeve • fitted',sleeve,lower_point,72,1.99)
    def rowline(hs,fn,dat):
        F=pchip(dat)
        for i,h in enumerate(hs):
            path=[]
            for a in seq(0.,2*pi,92)[:-1]:
                (x,d,z),c=fn(a,(h,*F(h)))
                path.append(((x+.11*sin(a))*s,d-.11*cos(a),z))
            pipe('Arm • set-in seam %d'%i+suf,path,.545,'navy2',sides=8,closed=True,sub=1)
    rowline([313.5,315.16],lower_point,sleeve)
    # Seams on the underside of each sleeve.
    path=[]
    for row in prof(sleeve[3:-1],1.32):
        a=-1.953-.23*ease(352.,420.,row[0])
        (x,d,z),_=lower_point(a,row)
        path.append(((x+.041*sin(a))*s,d-.041*cos(a),z))
    pipe('Sleeve • back seam'+suf,path,.367,'navy2',sides=6,sub=1)
axis=vecunit((.473,-.136,.874))
side=vecunit((axis.z,0,-axis.x))
across=axis.cross(side).normalized()
c0=Vector((150.34,744.64,445.09))
def cuff_path(s,v,a,dist=0):
    si=sin(a);co=cos(a)
    w=19.83-3.93*v-1.25*sin(pi*v)+.618*ga(v-1.,.089)+.344*ga(v,.076)
    r=w+dist-.57*ga(si+.59,.075)*max(0.,co)
    length=v*35.72+.941*sin(a*2+.2)+.846*si
    pt=c0+axis*length+side*(r*si)-across*((r+.56)*co)
    return s*pt.x,pt.y,pt.z
def cuff(s):
    suf=suffix(s)
    us=seq(0,2*pi,76)[:-1]
    vs=[0.,.009,.019,.042,.067,.113]+seq(.17,.83,11)+[.896,.929,.956,.975,.992,1.]
    tone=lambda a,v:cblend('fff2e9','bc8974',.173*ga(sin(a)+.624,.143)*max(0.,cos(a))+.13*ga(v-1,.088)+.087*ga(v,.088))
    grid('Cuff • starched'+suf,[[cuff_path(s,v,a) for a in us] for v in vs],'ivory',orient=True,sub=1,
         colors=[tone(a,v) for v in vs for a in us],lining=[cuff_path(s,v,a,-1.643) for v in vs for a in us])
    for i,v in enumerate((.014,.959,.992)):
        path=[cuff_path(s,v,a) for a in us]
        pipe('Cuff • bound edge %d'%i+suf,path,.521 if i!=1 else .257,'seam' if i!=1 else 'stitch',sides=8,closed=True,sub=1)
    pipe('Cuff • turned slit'+suf,[cuff_path(s,v,-.628) for v in vs],.42,'seam',sides=7,sub=1)
    for i,a in enumerate((-.267,pi-.488)):
        pt=Vector(cuff_path(s,.544,a,-.08))
        norm=vecunit(Vector(cuff_path(s,.544,a,1.))-pt)
        disklathe('Cufflink • surround %d'%i+suf,pt,norm,[(-.91,3.21),(-.38,4.04),(.08,4.36),(.57,4.32),(1.13,3.97),(1.24,3.63)],'gilt',n=42)
        disklathe('Cufflink • dome %d'%i+suf,pt,norm,[(.43,2.845),(.72,3.83),(1.34,3.76),(2.01,3.26),(2.74,2.28),(3.11,1.34),(3.26,.56)],'gold',n=42)
        ball('Cufflink • spark %d'%i+suf,pt+norm*3.18+Vector((-.6,-.014,-.954)),.632,'shine',n=16,m=10)
def build():
    group('08  /  Sleeves')
    for s in [-1,1]:shape_sleeve(s)
    group('08  /  Cuffs')
    for s in [-1,1]:cuff(s)
