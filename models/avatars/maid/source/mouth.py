"""A continuous skin opening. Width, line and arch sampled from the four expression sheets."""
from facial import *
raw=json.loads((ROOT/'lip-trace.json').read_text())
CLOSED={'Basis','Happy','Sad','Jitome','Shy','Pout','Doubt','Concern'}
# Scale relative to the eyes and jaw. Original drawing takes precedence over generated mouths.
# width, opening, centre height, upper enamel, tongue visible, lateral shift
control={
 'Basis': (17.82,0,160.95,0,0,0),'Talk':(21.85,10.85,161.7,.214,.63,0),
 'Laugh': (24.34,16.84,161.9,.172,.68,0),'Surprise':(7.52,7.77,162.37,.076,.58,0),
 'Concern':(13.05,0,161.82,0,0,0),'Wink':(22.4,8.2,160.45,.074,.7,1.03),
 'Happy':(22.15,0,160.66,0,0,0),'Delight':(26.0,19.2,161.8,.14,.657,0),
 'Astonished':(16.3,20.12,162,.088,.59,0),'Shy':(20.7,0,161.34,0,0,.4),
 'Sad':(16.94,0,162.25,0,0,0),'Angry':(17.75,7.68,162.3,.16,.64,.42),
 'Jitome':(7.6,0,162,0,0,0),'Akire':(15.38,6.59,161.68,.16,.642,-.64),
 'Sigh':(12.73,6.54,162.62,.0,.54,.16),'Pout':(8.02,0,161.8,0,0,.76),
 'Doubt':(15.5,0,161.8,0,0,.46),'Sleepy':(6.86,7.65,162.42,0,.61,0),
 'A':(22.82,17.3,161.78,.142,.666,0),'I':(28.5,4.54,160.9,.82,.09,0),
 'U':(6.56,5.21,161.44,0,.58,0),'E':(25.22,10.23,161.12,.24,.63,0),
 'O':(10.46,14.1,161.81,.0,.596,0)}
def read_field(key):
    rawkey=raw[key];width,H,mid,teeth,low,shift=control[key]
    lines=np.asarray([rawkey['upper'],rawkey['lower']],dtype=float)
    if key not in ('Wink','Shy','Akire','Pout','Doubt'):lines=(lines+lines[:,::-1])*.5
    size=lines.shape[1]
    # Recover a smooth continuous edge through anti-aliased pixel centres.
    d=max(1,int(.038*size))
    for j in range(2):
        lines=np.array([np.convolve(np.pad(a,(d,d),'edge'),np.ones(1+2*d)/(1+2*d),mode='valid') for a in lines])
    t=np.linspace(-1.,1.,size)
    if key in ('Astonished','Delight'):
        lo,hi,rad=(408.6,.49,20.2) if key=='Astonished' else (404.77,.58,25.3)
        lines[1,:]=np.where(abs(t)<hi,lo-rad*t*t,lines[1])
    if key in CLOSED:
        mean=lines.mean(0)
        mean=(mean-(max(mean)+min(mean))*.5)*width/size+mid
        if key=='Basis':mean=mid+.84-1.88*t*t
        if key=='Jitome':mean=mid+.109*t*t
        if key=='Pout':mean=mid-.44+.86*t**4
        # The opening is hairline thin when closed, keeping the mesh continuous.
        gap=.101*np.power(np.maximum(0,1-t*t),.48)
        prof=pchip(list(zip(t,mean-gap,mean+gap)))
    else:
        lo=lines[0].min();hi=lines[1].max()
        lines=mid+H*((lines-lo)/(hi-lo)-.5)
        if key=='Akire':lines-=t*.68
        prof=pchip(list(zip(t,lines[0],lines[1])))
    def shape(t):
        up,low=prof(t)
        if key not in CLOSED:
            corner=clamp((1-abs(t))/.058)**.44
            apex=up*.6+low*.4
            up=mix(apex,up,corner);low=mix(apex,low,corner)
        return shift+.5*width*t,up,low
    return functools.lru_cache(maxsize=3072)(shape)
shapes={k:read_field(k) for k in control}
def lip_d(k,x,h):
    puff={'U':1.45,'O':.71,'Pout':1.19,'Sleepy':.69,'Laugh':-.28,'Delight':-.38,'Astonished':.3}.get(k,0)
    return depth(x,h)-.21-.46*ga(x,9.)-puff
@functools.lru_cache(maxsize=12000)
def lip(k,phi):
    x,up,low=shapes[k](cos(phi));h=up if sin(phi)<0 else low
    return x,lip_d(k,x,h),h

def build(a,border):
    collar(a,border,0,lip,MOUTHS)
    for upper in (True,False):
        def edge(key):
            out=[]
            for t in seq(-1,1,42):
                x,up,low=shapes[key](t)
                h=up if upper else low
                r=.146+.074*abs(t)**4 if upper else .114+.077*abs(t)**5
                if key in CLOSED:
                    r=(.132+.131*abs(t)**4) if upper else .076
                    if key in ('Jitome','Happy'):r*=1.23
                out.append((x,lip_d(key,x,h)-.093,h,r))
            return out
        a.line('lipline' if upper else 'lip',edge,MOUTHS,sides=8,flat=.89,guide=(0,-1,0))
    # Pigment at the commissures and the small glint below the vermilion.
    for s in (-1,1):
        def corner(key):
            x,up,low=shapes[key](s*.985)
            h=.65*up+.35*low
            w=.305 if key in CLOSED else .228
            return (lambda u,v,z:(x+u,lip_d(key,x+u,h+z)-.069+v,h+z)),w,.158,w*.817
        oval(a,'lipline',corner,MOUTHS,nx=12,ny=7)
        def dimple(key):
            x,up,low=shapes[key](s*.99)
            p=1.0 if key=='Pout' else .05
            return [(x+p*s*(.14+t*t),lip_d(key,x,up)-.045+(1-p)*1.9,up+t*2.21,.032+.108*p*(1-t*t)) for t in seq(-1.,1.,10)]
        a.line('lip',dimple,['Pout'],sides=6)
    def shine(key):
        x,top,bt=shapes[key](0);w=control[key][0]
        out=[]
        for t in seq(-1.,1.,16):
            u=x+.084*w*t;h=bt+1.03-t*t*.122
            out.append((u,lip_d(key,u,h)-.03,h,.023+.161*(1-t*t)))
        return out
    a.line('shine',shine,MOUTHS,sides=6)
    # Tapered convex enamel and tongue, with separate outer and inner skins.
    def inset(teeth):
        def patch(key):
            w,op,cen,ename,ton,shift=control[key]
            wfac=(.745 if key!='I' else .865) if teeth else .938
            if teeth and key in ('Angry','Astonished','Akire'):wfac=.56
            amount=ename if teeth else ton
            cols=39;bands=10;v=[];cs=[]
            for t in seq(-1.,1.,cols-1):
                x,up,low=shapes[key](t*wfac)
                gap=low-up
                arc=max(.005,1.-t*t)**.56
                if teeth:
                    top=up-.18
                    bottom=up+max(.02,gap*amount*arc)
                else:
                    top=low-max(.045,gap*amount*(.28+.72*arc))
                    bottom=low+.28
                if key in CLOSED or not amount:top=cen-.16;bottom=cen+.16
                for j in range(bands):
                    th=2*pi*j/bands; f=.5+.5*sin(th)
                    h=mix(top,bottom,f)
                    D=lip_d(key,x,h)+(1.27 if teeth else 1.76)-cos(th)*(.38 if teeth else .617)+.61*t*t
                    if not amount:D+=1.1;h=(up-2.5 if teeth else low+2.5)+.16*sin(th)
                    v.append((x,D,h))
                    cs.append(cblend('fad7cc','fffdf9',ease(0,.48,f)) if teeth else cblend('b74951','ff9d9c',ease(.0,.46,f)))
            return v,faces(cols,bands,caps=True),cs
        return patch
    a.piece('tooth',inset(True),MOUTHS)
    a.piece('tongue',inset(False),MOUTHS)
