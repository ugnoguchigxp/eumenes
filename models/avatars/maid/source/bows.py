"""Hollow sewn bows, faceted star brooch, flared and turned tails."""
from core import *
from bodice import surface,bibD
from skirt import rear
from headpiece import compass

def petals(s,back):
    # A strip of fabric folded on itself. The two openings show the actual
    # inside of the ribbon. Taper the ends at the centre of the knot.
    name='Waist • fan' if back else 'Spruce • wing'
    suffix_=suffix(s)
    def shape(a,v,lining=0):
        y=.5-.5*cos(a)
        k=powr(sin(a),.726)
        if back:
            u=mix(.021*lining,1.-.021*lining,y)
            x=mix(3.5+v*1.39,76.92-23.22*v+4.*sin(pi*v),u)
            top=354.22+10.8*u-9.15*sin(u*pi)
            low=374.9+37.63*u-1.95*sin(2*pi*u)
            h=mix(top,low,v)
            pinch=ga(v-.298-.086*u,.087+.073*u)*ga(u-.26,.329)
            crease=ga(v-.716-.071*u,.134)*ga(u-.201,.28)
            fold=ga(v-.879+.11*u,.181)*ga(u-.86,.22)
            bulge=14.24+5.63*sin(v*pi)-9.87*pinch-6.94*crease-3.54*fold
            d=791.35+25.2*u-8.51*v+5.18*sin(u*pi)-1.75*ga(v-.613,.175)*u
            d+=(bulge-1.11*lining)*(k if k>0 else .746*k)
            col=cblend('f6e6df','946353',.777*pinch+.449*crease+.293*fold+.255*ga(v-1,.065)+.24*ease(.5,.06,u)+.103*ga(v-.29,.159))
        else:
            u=mix(.029*lining,1.-.029*lining,y)
            x=mix(1.61+1.5*v,41.86-10.23*v+1.22*sin(pi*v),u)
            top=222.11+8.86*u-5.74*sin(u*pi)
            low=235.52+18.5*u-1.47*sin(pi*u)
            h=mix(top,low,v)
            pinch=ga(v-.303-.067*u,.092+.096*u)*ga(u-.205,.363)
            crease=ga(v-.747,.111)*ga(u-.211,.317)
            fold=ga(v-.729-.28*u,.116)*ga(u-.65,.28)
            bulge=4.88+1.26*sin(pi*v)-3.13*pinch-1.93*crease-1.54*fold
            d=surface(x,h)-5.11-.517*sin(pi*v)-3.86*v
            d-=(bulge-.938*lining)*(k if k>0 else .763*k)
            col=cblend('50737d','122331',.863*pinch+.628*crease+.504*fold+.29*ease(.33,.01,u)+.21*ease(.71,1.,v))
        tone=(.744 if back else .554) if k<0 else 1.
        return (s*x,d,h),tinted(col,tone*(.80 if lining else 1.))
    us=seq(0.,2*pi,72)[:-1]
    vs=[0.,.009,.019]+seq(.037,.963,32)+[.981,.992,1.]
    grid(name+suffix_,[[shape(a,v)[0] for a in us] for v in vs],'taffeta' if back else 'ribbon',
         colors=[shape(a,v)[1] for v in vs for a in us],
         lining=[shape(a,v,1)[0] for v in vs for a in us],orient=True,sub=1)
    for j,v in enumerate((.002,.998)):
        pipe(name+' • binding %d'%j+suffix_,[shape(a,v)[0] for a in us],.416 if back else .359,
             'seam' if back else 'rimteal',sides=8,closed=True,sub=1)

def jabot(s):
    def panel(u,v):
        # Cut on the bias. The end upturn follows the convex front panel.
        x=mix(2.81+10.23*u,15.61+19.96*u,v)+.676*u*sin(v*pi)
        h=mix(231.35-4.2*u,286.51-10.12*u,v)
        front=surface(x,h)-2.06-2.87*ease(239.,251.,h)
        depression=ga(u-.34-.063*v,.147)*ga(v-.14,.36)
        d=front-.84-1.21*sin(v*pi)-2.08*ease(.72,1.,v)+1.2*depression
        return s*x,d,h
    def pigment(u,v,pt):
        crease=ga(u-.34-.063*v,.147)*ga(v-.14,.36)
        shadow=.68*crease+.513*ease(.65,.25,v)+.159*ga(u,.138)
        return cblend('527e88','1e3042',shadow)
    rectfill('Spruce • streamer'+suffix(s),panel,24,36,'ribbon',direction=1.25,paint=pigment)
    for edge in [0,1]:
        pipe('Spruce • selvedge %d'%edge+suffix(s),[panel(edge,v) for v in fr(40)],.443,'rimteal',sides=7,sub=1)
    pipe('Spruce • tipped edge'+suffix(s),[panel(u,1) for u in fr(32)],.496,'rimteal',sides=8,sub=1)
    pipe('Spruce • tipped stitch'+suffix(s),[panel(u,.977) for u in fr(32)],.184,'seam',sides=6,sub=1)

def streamers(s):
    # Wide sash streamers hanging from the back, both with a turned-under
    # triangle. Drape over the actual skirt envelope.
    def point(u,v):
        x=mix(3.62+17.22*u,31.+54.24*u,v)+sin(pi*v)*(-1.54+7.37*u)
        h=mix(368.44-3.12*u,568.76-58.85*u-4.99*sin(2*pi*u),v)
        crease=ga(u-.337-.181*v,.116)*(.82+.18*cos(v*pi))
        fold=ga(u-.78+.12*v,.161)*ga(v-.08,.37)
        rise=10.86+2.48*sin(pi*v)+2.01*ga(u-.71,.26)-7.83*ease(.59,.917,v)
        d=rear(x,h)+rise-4.11*crease-3.13*fold+1.06*ease(.81,1.,v)
        return s*x,d,h
    def shade(u,v,pt):
        gather=.649*ga(u-.337-.181*v,.128)*(.837+.163*cos(v*pi))
        gather+=.46*ga(u-.78+.12*v,.132)*ga(v-.08,.37)+.375*ease(.29,.027,v)
        gather+=.104*sin(pi*v)+.13*ga(u-.368-.29*v,.048)*ga(v-.65,.175)
        return cblend('f4e6df','955d51',gather+.201*ga(u-.27-.213*v,.204)+.095*ga(u-.94,.084))
    rectfill('Sash • hanging end'+suffix(s),point,34,56,'taffeta',direction=-1.6,paint=shade)
    for i,u in enumerate((0.,1.)):
        pipe('Sash • selvedge %d'%i+suffix(s),[point(u,v) for v in fr(65)],.396,'stitch',sides=7,sub=1)
    pipe('Sash • diagonal edge'+suffix(s),[point(u,1.) for u in fr(59)],.514,'seam',sides=8,sub=1)
    def turn(u,v):
        x,d,h=point(.442*u,.897+.103*v)
        h+=v*(9.67-4.2*u)
        return x,max(rear(x,h)+2.5,d-4.88)+.818*sin(pi*v),h
    rectfill('Sash • folded underside'+suffix(s),turn,20,14,'taffeta',direction=-1.45,
             paint=lambda u,v,p:cblend('f3ddd1','986f65',.71*ease(.916,.406,v)))
    pipe('Sash • turned corner'+suffix(s),[turn(u,1.) for u in fr(28)],.43,'seam',sides=7,sub=1)

def tie():
    def warp(a,p,q,k):
        x,d,h=p
        v=clamp((h-351.52)/30.18)
        pinch=ga(sin(a)+.18-.28*v,.188)*ga(v-.9,.5)+ga(sin(a)-.07,.323)*ga(v,.31)
        return x,d-2.92*pinch*max(0,-cos(a)),h+1.96*pinch*(1.-2*v)
    def pigment(a,p,q,k):
        x,d,h=p
        pinch=ga(x+1.29,.187*q[3])*ga(h-374,9.71)+ga(x-.27,.314*q[3])*ga(h-354.,6.96)
        return cblend('fff2ec','ae7d70',.387*pinch+.25*ga(h-380.,3.79))
    hmesh('Sash • centre wrap',prof([(351.33,0,790.35,8.96,8.91),
       (352.,0,790.16,10.14,10.02),(355.,0,789.93,10.61,12.53),(365.,0,790.,9.09,13.1),
       (374.,0,793.91,7.41,10.71),(380.44,0,796.68,6.67,8.82),(381.41,0,797.37,5.49,6.36)],1.51),
       'taffeta',n=52,expn=.666,f=warp,cf=pigment)
def build():
    group('06  /  Star and cravat')
    for s in [-1,1]:
        jabot(s)
        petals(s,False)
    ball('Spruce • wrap',(0,710.88,226.61),(6.67,7.9,8.74),'ribbon',n=32,m=18)
    compass('Brooch',(0,702.54,227.13),12.83,14.88,3.36,0.,gem=False,tilt=-.474)
    disklathe('Brooch • mounting',(0,702.86,227.13),(0.,1.,.474),
            [(.647,2.62),(1.1,3.16),(2.86,3.36),(6.61,2.23),(7.03,1.52)],'gilt',n=32,sub=1)
    group('07  /  Back bow')
    for s in [-1,1]:
        streamers(s)
        petals(s,True)
    tie()
