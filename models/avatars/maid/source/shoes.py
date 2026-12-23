"""Mary Janes. A turned patent upper, welt, arch, block heel, strap and buckle."""
from core import *
from math import radians
from legs import stocking,rim
from functools import lru_cache
# Longitudinal outline of the outsole. Parameter runs from front to rear on
# each side. Lower outline and stocking contact share the same station.
solepath=pchip([
 (0,0.,662.36),(4,4.7,662.57),(10,10.62,663.21),(17,15.92,664.63),
 (25,20.53,666.81),(34,24.18,670.48),(42,25.91,674.63),(51,27.05,681.77),
 (58,27.47,689.64),(64,27.16,697.07),(70,26.42,706.39),(76,25.26,717.97),
 (83,23.86,732.98),(90,22.45,749.08),(97,21.79,761.9),(106,21.56,771.32),
 (116,21.08,778.24),(126,19.81,783.19),(136,17.32,787.58),
 (146,14.5,790.22),(159,9.82,792.12),(169,5.58,792.77),(180,0.,792.96)])
arch=pchip([
 (661.82,1002.36,1007.44),(666.,1003.84,1009.54),(675.,1005.58,1012.12),
 (689.,1007.96,1014.87),(697.,1008.64,1016.),(715.,1008.76,1016.),
 (722.,1008.25,1015.37),(728.,1006.54,1013.97),(734.,1002.44,1009.82),
 (740.,997.46,1004.25),(749.,991.6,997.65),(759.,987.58,993.65),
 (774.,983.98,989.31),(783.,981.97,986.99),(793.,980.47,985.31)])
def mid(d,s):return mix(37.41,40.93,ease(677.,774.,d))-.337*s

def sole(s):
    # Closed sections have a wide flat sole and rounded bevelled edges. Arch
    # relief is present on the underside as well as along the welt.
    suf=suffix(s);rows=[];cs=[]
    us=[.11,.4,.86,1.4]+seq(2.,178.,147)+[178.8,179.41,179.85]
    transverse=[0.,.31,.6,.81,.935,.96,.984,.997]
    r=[(t,0.) for t in transverse[:-2]]+[(.981,.027),(.998,.091),(1.,.172),(1.,.242),(.99,.326),
        (.99,.376),(1.,.451),(1.,.772),(.997,.867),(.978,.974),(.939,1.)]+[(t,1.) for t in reversed(transverse[:4])]
    ring=r+[(-x,z) for x,z in r[-2:0:-1]]
    for t in us:
        w,d=solepath(t);h0,h1=arch(d)
        row=[]
        for x,k in ring:
            h=mix(h0,h1,k)
            h-=(.39+1.03*ease(672.,680.,d))*abs(x)**4*k*ease(758,728,d)
            row.append(((mid(d,s)+w*x)*s,d,h))
            cs.append(cblend('282537','12111e',.598*ga(k-.32,.097)+.48*ease(.84,1.,k)+.512*ga(k,.16)))
        rows.append(row)
    grid('Shoe • sole'+suf,rows,'sole',caps=True,orient=True,colors=cs,sub=1)
    for name,k,rad,m in [('welt',.084,.511,'ink'),('forepart welt',.35,.191,'welt')]:
        path=[]
        for t in seq(-180,180,228)[:-1]:
            w,d=solepath(abs(t));h=mix(*arch(d),k)
            xx=mid(d,s)+(w*.998)*(1. if t>=0. else -1.)
            h-=(.39+1.03*ease(672.,680.,d))*k*ease(758,728,d)
            path.append((s*xx,d,h))
        pipe('Shoe • '+name+suf,path,rad,m,closed=True,sides=8,sub=1)

    group('11  /  Heel and sole')
    def heelcol(a,p,q,k):
        return cblend('2d293c','131221',.372*ga(p[2]-987.,4.16)+.61*ga(p[2]-1014.4,2.42)+.39*a_ga(a,0,.661))
    hmesh('Heel • block'+suf,[(982.17,s*mid(774,s),775.5,17.42,16.6),
        (982.83,s*mid(774,s),775.51,17.92,16.96),(986.49,s*mid(774,s),775.56,17.86,16.85),
        (996.,s*mid(774,s),775.35,17.02,16.24),(1009.,s*mid(774,s),775.1,16.2,15.48),
        (1013.32,s*mid(774,s),774.9,15.61,15.01),(1014.1,s*mid(774,s),774.91,15.54,14.96)],
        'heel',n=68,expn=.628,cf=heelcol,sub=2)
    hmesh('Heel • lift'+suf,[(1012.64,s*mid(774,s),774.9,15.21,14.32),
        (1012.94,s*mid(774,s),774.9,15.87,14.98),(1013.75,s*mid(774,s),774.87,15.96,14.98),
        (1015.65,s*mid(774,s),774.83,15.22,14.51),(1016.,s*mid(774,s),774.82,14.82,14.19),
        (1016.,s*mid(774,s),774.82,14.48,13.93)],'sole',n=68,expn=.628,sub=1)
@lru_cache(maxsize=180000)
def upper(s,t,v,layer=0.):
    # v=0 at the throat, v=1 on the welt. At the toe, crown height
    # increases slowly before rolling down the front of the shoe.
    u=abs(t);k=1 if t>=0 else -1
    w,b=solepath(u)
    h0=rim(u)
    x0,d0,_=stocking(radians(t),h0,s,.93)
    x1=mid(b,s)+k*(w-.646*ease(0.,33.,u)*ease(180.,147.,u))
    d1=b+.888*ease(55.,5.,u)-.424*ease(123.,169.,u)
    h1=arch(b)[0]+.31
    crown=ease(71.,39.,u)
    heel=ease(112.,162.,u)
    h=mix(h0,h1,v**(1.001+.808*crown))
    d=mix(d0,d1,mix(v,sin(.5*pi*v),.98*crown))
    d+=3.61*sin(pi*v)**.923*heel
    x=mix(x0*s,x1,v)+k*(.832+1.17*heel)*sin(pi*v)*ease(0.,38.,u)*ease(180.,145.,u)
    x+=k*2.57*ga(u-58.,22.34)*sin(pi*v)**.822
    x+=k*1.31*ga(u-130.,25.)*ease(180.,161.,u)*ga(v-.58,.344)
    # The lining follows the turnover, sinking into the sock at the front.
    x-=k*layer*ease(0.,34.,u)*ease(180.,148.,u)
    d+=layer*(.695*crown+ease(72.,12.,u)*v-.96*heel)
    h+=layer*(1.71*ease(.84,.29,v)*crown+.417*(1.-v))
    return (x*s,d,h)

def shoe(s):
    group('11  /  Patent shoes')
    ts=seq(-180.,180.,184)[:-1]
    vs=[0.,.008,.022,.042]+seq(.069,.92,28)+[.951,.984,.998,1.]
    def tone(t,v):
        shadow=.55*ga(v-.91,.178)+.287*ga(v-.038,.106)+.32*ga(t-92.,12.)*ga(v-.05,.22)
        highlight=.18*ga(abs(t)-51.,16.)*ga(v-.42,.21)+.23*ga(abs(t)-147.,14.)*ga(v-.58,.23)
        return tinted(cblend('27273b','11101e',shadow),1.+highlight)
    grid('Shoe • vamp and quarters'+suffix(s),[[upper(s,t,v) for t in ts] for v in vs],
        'patent',colors=[tone(t,v) for v in vs for t in ts],
        lining=[upper(s,t,v,1.794) for v in vs for t in ts],orient=True,sub=1)
    for name,v,d,r,m in [('throat',0.,.188,.623,'ink'),('edge binding',.024,-.021,.384,'welt')]:
        pipe('Shoe • '+name+suffix(s),[upper(s,t,v,d) for t in ts],r,m,sides=8,closed=True,sub=1)
    for k in [-1,1]:
        pipe('Shoe • quarter seam '+str(k)+suffix(s),
             [upper(s,k*(89.41+5.61*v),v,-.06) for v in fr(39)],.247,'ink',sides=7,sub=1)
def build():
    for s in [1,-1]:
        group('11  /  Heel and sole')
        sole(s);shoe(s)
        strap(s)
bridge=pchip([(0.,946.37),(12.,946.69),(25.,947.43),(39.,949.02),(51.,951.47),
        (63.,955.83),(73.,959.48),(80.,962.97),(86.,966.39),(90.,969.83),
        (96.,973.66),(101.,977.27)])
def cross(s,t,v,up=0):
    # A curved instep band, turned at the loose end below the buckle.
    u=abs(t);k=1 if t>=0 else -1
    h=bridge(u)
    d=ease(45.,88.,u)
    h+=v*(4.22-.65*d)
    a=k*(u-v*3.61*d)
    off=2.012+.211*(1.-v*v)+.384*ease(63.,83.,u)+.336*ease(78.,93.,u)
    off+=up-1.536*ease(91.,98.,u)*(k<0)-.66*ease(91.,99.,u)*(k>0)
    x,y,z=stocking(radians(a),h,s,off)
    return x,y,z
def strap(s):
    group('11  /  Strap and buckle')
    suf=suffix(s)
    def shape(u,v,layer=0):
        return cross(s,mix(-96.65+1.2*v*v,96.83-1.37*v*v,u),v,layer)
    vs=[-1.,-.974,-.923,-.85,-.73,-.58,-.4,-.2,0.,.2,.4,.58,.73,.85,.923,.974,1.]
    us=[0.,.002,.005]+seq(.009,.991,96)+[.995,.998,1.]
    grid('Mary Jane • strap'+suf,[[shape(u,v) for v in vs] for u in us],
        'patent',closed=False,orient=True,sub=1,lining=[shape(u,v,-1.94) for u in us for v in vs])
    for j,edge in enumerate((-1.,1.)):
        pipe('Strap • bound edge %d'%j+suf,[shape(u,edge) for u in us],.412,'ink',sides=7,sub=1)
        pipe('Strap • stitch %d'%j+suf,[shape(u,edge*.81,.067) for u in us],.149,'welt',sides=6,sub=1)
    pipe('Strap • turned end'+suf,[shape(1.,v) for v in vs],.367,'ink',sides=7,sub=1)
    # The keeper tab begins under the quarter, meeting the lower side of
    # the free strap on its inner face. Leave the stitched end visible.
    def keeper(t,v):
        p=upper(s,96.+v*2.1,.46+.154*v,.41)
        q=cross(s,80.+.74*v,v*.89,-.81)
        x,d,h=lerp3(p,q,t)
        return (x+.891*s*sin(t*pi),d,h)
    patch('Buckle • anchor'+suf,keeper,22,14,'calf',sub=1,orient=True,lining=lambda x,y,h:(x-s*1.61,y,h))
    # Raised rounded frame with a real crossbar, pin, punched hole and keeper.
    T=80.7
    mid0=Vector(cross(s,T,0.))
    ax=vecunit(Vector(cross(s,T+4,0.))-Vector(cross(s,T-4,0.)))
    crosswise=vecunit(Vector(cross(s,T,1.))-Vector(cross(s,T,-1.)))
    ay=(crosswise-ax*ax.dot(crosswise)).normalized()
    nn=ax.cross(ay).normalized()
    if nn.x*s<0:nn=-nn
    def buckle(x,y,h=0):return mid0+ax*x+ay*y+nn*(1.22+h-.011*x*x)
    frame=rounded_rect(-7.21,-5.96,7.21,5.96,2.13,7)
    pipe('Buckle • frame'+suf,[buckle(x,y) for x,y in frame],1.106,'gold',closed=True,sides=12,sub=1)
    pipe('Buckle • keeper'+suf,[buckle(0,y,-1.21+.351*abs(y/5.7)**2) for y in seq(-5.93,5.93,20)],.641,'gilt',sides=9)
    string('Buckle • tongue'+suf,[(*buckle(x,.15,h),r) for x,h,r in [(-.339,-1.34,.696),(-1.22,-.87,.64),(-4.1,-.36,.527),(-6.42,.71,.484),(-7.45,.926,.289)]],'gold',n=5,sides=9)
    disklathe('Strap • eyelet'+suf,mid0+nn*.077,nn,[(-.168,1.17),(.014,1.06),(.14,.994)],'ink',n=22)
