"""Bell skirt, radial box pleats, double turned hem and gathered scalloped apron."""
from core import *
from math import radians
from functools import lru_cache
# Envelope traced from the silhouette, ignoring arms, apron, sash and tails.
# h, half width (front), foremost depth, back depth.
bell=pchip([
 (345,48,695,773),(356,46.91,696,772),(367,50.72,694.74,776),(375,59,693,784),
 (383,65.2,690.6,790),(393,73,685,797),(405,82,679.3,806),(417,90.38,673.51,814),
 (430,99.24,668.45,822),(445,108.06,663.1,830),(460,116.3,658.2,838.1),
 (480,126.99,652.8,850.12),(505,139.86,646,863.64),(525,149.62,640.8,873.43),
 (550,161.53,634.38,885.55),(575,172.4,627.5,898.3),
 (600,182.16,620.46,910.11),(625,191.36,613,921.44),(646,198.56,607.04,930.78),
 (656,200.41,605.39,933.66),(668,200.84,602.64,934.28),
 (684,201.06,601.93,934.77),(704,201.34,601.73,935.02)])
first=355.
angles=[-15.3,16.4,40.12,63.4,77.9,102.24,118.6,141.3,164.1,196.2,218.93,242.15,257.57,282.42,296.12,319.7,344.7]
angles=[radians(a) for a in angles]
steps=[-.5,-.48,-.46,-.436,-.397,-.34,-.276,-.2,-.11,0,.11,.2,.276,.34,.397,.436,.46,.48]
if HI:steps=[-.5,-.487,-.471,-.453,-.431,-.404,-.365,-.311,-.254,-.19,-.128,-.063,0,.063,.128,.19,.254,.311,.365,.404,.431,.453,.471,.487]
def panel(i,u,h):
    # Sharp but rounded insets at both sides of each flat panel.
    t=ease(first,674.,h);b=ease(first,410,h)
    p=max(0,.5-abs(u))
    fold=ga(p,.038)+.115*ga(p,.094)
    mid=(angles[i+1]+angles[i])*.5
    # Open the face of the pleat and turn it sharply into the valley.
    toe=.033*ease(.21,.412,abs(u))*ease(.5,.409,abs(u))*ease(379.,619.,h)
    a=mid+(angles[i+1]-angles[i])*(u+copysign(toe,u))
    a+=.031*(1.-t)*sin(5*a+.45)*b+.012*(1.-t)*cos(3*a-1.57)
    drop=(.98+5.14*b+10.04*t)*fold
    drop+=.793*(1-cos(2*pi*u))*b
    drop+=.71*sin(2*pi*u+a*7)*sin(pi*t)*b
    # Additional softer gathering below waist.
    drop+=2.07*ga(p-.26,.128)*ga(h-386,33.)*b
    return a,drop
# Each box pleat has its own turned edge with a visible vertical step where
# the tapes disappear into the fold. Both halves meet at the recessed point.
plate=[694.71,692.26,686.86,682.11,685.61,682.04,686.73,692.38,694.44,
       692.14,686.33,682.29,685.66,682.21,686.72,692.46]
def hem(i,u):
    j=(i+(1 if u>0 else -1))%16
    a=plate[i]-1.24*(2*u)**2+.22*sin(u*pi*2)
    a-=u*[0,2.04,3.86,3.12,.0,-2.62,-3.89,-2.16,0,2.44,3.92,3.02,0.,-2.89,-3.91,-2.07][i]
    b=min(plate[i],plate[j])-4.154
    return mix(a,b,ease(.437,.5,abs(u)))
def drape(i,u,h,off=0.):
    a,loss=panel(i,u,h)
    w,lo,hi=bell(h)
    c=.5*(lo+hi);r=(hi-lo)*.5
    return ((w-loss+off)*sin(a),c-r*(1.+(off-loss)/w)*cos(a),h)
def outer(x,h):
    w,lo,hi=bell(h);r=(hi-lo)*.5
    return .5*(lo+hi)-r*sqrt(max(0,1-(x/w)**2))
def rear(x,h):
    w,lo,hi=bell(h);r=(hi-lo)*.5
    return .5*(lo+hi)+r*sqrt(max(0,1-(x/w)**2))
def skirt():
    group('04  /  Knife pleats')
    params=[(i,t) for i in range(16) for t in steps]
    rows=[];colors=[]
    vert=[0,.006,.016,.034,.056,.08,.11,.14,.17,.21,.25,.29,.33,.37,.43,.49,.55,.61,.68,.75,.81,.86,.90,.928,.958,.978,.991,.997,1.]
    for t in vert:
        row=[]
        for i,u in params:
            h=mix(first,hem(i,u),t)
            row.append(drape(i,u,h))
            shadow=.972*ga(.5-abs(u),.061)+.142*(u+.1)
            shadow+=.262*ease(455,372,h)+.088*cos(3.*i)
            tint=cblend('302f4a','090a18',shadow)
            tint=tinted(tint,.872+.058*cos(4.88*i)+.092*ga(u+.1,.32)+.071*ease(413,671,h))
            colors.append(tint)
        rows.append(row)
    grid('Dress • 16 pressed pleats',rows,'navy',lining=lambda x,d,h:
         (x*(1.-1.28/bell(h)[0]),d-(d-sum(bell(h)[1:])*.5)*1.28/bell(h)[0],h),
         orient=True,sub=1,colors=colors)
    # Embroidered rose tape and two welt cords.
    for label,h0,h1,m,off in [('Hem • rose satin',16.08,11.88,'tape',.462),('Hem • ink binding',2.18,.21,'navy2',.206)]:
        shell=[]
        for height in (h0,h0-.18,(h0+h1)*.5,h1+.18,h1):
            shell.append([drape(i,u,hem(i,u)-height,off) for i,u in params])
        grid(label,shell,m,orient=True,sub=1,lining=lambda x,d,h:
            (x*(1-(off+.087)/bell(h)[0]),d-(d-sum(bell(h)[1:])*.5)*(off+.087)/bell(h)[0],h))
    for shift in (12.38,15.62):
        pipe('Rose • pick stitch %.2f'%shift,[drape(i,u,hem(i,u)-shift,.525) for i,u in params],.105,'tape',closed=True,sides=6,sub=1)
    # Freeze the finished first Catmull-Clark pass on the folded fabric, the
    # rolled edges and their stitching. At the tightest folds a raw low-resolution
    # cage intersects itself even though the subdivided surface is clean.
    # Use this same quad mesh in Edit Mode, the renderer and the exported GLB.
    dg=bpy.context.evaluated_depsgraph_get()
    for ob in list(groups['04  /  Knife pleats'].objects):
        assert len(ob.modifiers)==1 and ob.modifiers[0].type=='SUBSURF'
        assert ob.modifiers[0].levels==ob.modifiers[0].render_levels==1
        old=ob.data
        result=bpy.data.meshes.new_from_object(ob.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
        ob.modifiers.clear()
        ob.data=result
        assert old.users==0 and ('Tint' not in old.color_attributes or 'Tint' in ob.data.color_attributes)
        bpy.data.meshes.remove(old)
        ob.data.name=ob.name
    # Narrow lining is visible from below the hem, keeping the outer pleats readable.
    # The underskirt hangs free inside the outer knife folds. A second,
    # softer wave leaves room for the turned edges of all sixteen panels.
    layers=[]
    for t in fr(26):
        row=[]
        for i in range(16):
            for u in fr(18)[:-1]:
                a=mix(angles[i],angles[i+1],u)
                end=666.15+20.95*cos(a)**4+1.314*cos(2*pi*u+.22)
                h=mix(374.85,end,t)
                w,lo,hi=bell(h)
                pinch=(.5+.5*cos(2*pi*u))**1.23
                inward=8.19+9.77*ease(0.,.93,t)+(4.68+4.71*t)*pinch
                r=w-inward
                row.append((r*sin(a),.5*(hi+lo)-.5*(hi-lo)*(r/w)*cos(a),h))
        layers.append(row)
    grid('Petticoat • indigo lining',layers,'navy2',orient=True,sub=1,lining=lambda x,d,h:
        (x*.994,d-(d-sum(bell(h)[1:])*.5)*.006,h))
    pipe('Petticoat • corded hem',layers[-1],.62,'navy2',sides=8,sub=1,closed=True)
def build():
    skirt()
    apron()

# Apron: centre front, quarter pleats, side seam and arc in screen coordinates.
apwidth=pchip([(353,33.6),(364,37.4),(373,41.13),(386,50.23),(401,58.73),(423,69.1),
    (445,78.63),(470,87.9),(489,94.21),(505,98.38),(519,100.37),(530,100.38),
    (543,98.97),(557,95.78),(580,94.),(610,93.)])
foremost=pchip([(352,690.9),(363,689.2),(373,688.81),(381,684.63),(396,677.42),
 (411,670.65),(427,664.62),(455,654.64),(477,647.67),(499,640.8),(528,631.37),
 (550,624.66),(571,619.08),(587,614.49),(604,608.82),(621,604.86)])
def ap_d(x,h):
    w,lo,hi=bell(h)
    a=abs(x)/w
    t=min(.89,a)
    # Linear continuation at the outer edges of the frill.
    d=(hi-lo)*.5*(1.-sqrt(max(.001,1.-t*t))+max(0.,a-.89)*1.921)
    return foremost(h)+d+8.05*ease(380,358,h)
def folds(u,h):
    t=clamp((h-371)/211.)
    p=abs(u)
    inner=.209+.423*t-.011*sin(3.1*t)
    far=.652+.25*t+.067*sin(3.1*t)
    amp=.327+.889*ease(590,375,h)
    fold1=ga(p-inner,.037-.007*t)
    fold2=ga(p-far,.057-.026*t)
    edge=ga(p-.947,.059)*ease(548.,411.,h)
    base=ga(p,.122)*ease(420,378,h)
    tip=ga(p-.426-.26*t,.063-.031*t)*ease(573,392,h)
    # Off-axis gathering between the larger pressed folds.
    dd=(2.79*fold1+2.42*fold2+1.13*edge+.88*base+1.89*tip)*amp
    dd-=1.11*ga(p-.082,.132)*ease(400,511,h)+.68*ga(p-inner-.181,.138)
    crease=ga(p-inner+.057,.036)*ease(515.,397.,h)
    flare=ease(.056+.166*t,.026+.16*t,p)*ease(422,488,h)
    line=ga(p-.278-.487*t,.019)*ga(h-460,76.8)
    dd+=.593*crease+.771*line
    shade=.698*fold1+.477*fold2+.126*edge+.675*base+.319*tip+.202*flare
    shade+=.083*crease+.193*line
    shade*=.406+.69*ease(589,365,h)
    shade+=.107*ga(h-375,11.)+.074*(p**4)+.048*ga(h-587.,16.)+.047*flare
    return dd,shade
def apron_point(u,t):
    # Monotone U hem with a vertical tangent at the two lateral join points.
    h0=358.6-3.4*u*u
    edge=524.7+63.21*sqrt(max(0.,1.-u*u))
    h=mix(h0,edge,t)
    x=u*apwidth(h)
    d=ap_d(x,h)+folds(u,h)[0]
    return x,d,h
def seam_nodes(n=142):
    right=np.asarray([apron_point(1,t) for t in fr(160)]+[apron_point(cos(q),1.) for q in seq(0,pi/2,132)[1:]])
    dist=np.r_[0,np.cumsum(np.linalg.norm(np.diff(right[:,[0,2]],axis=0),axis=1))]
    curve=np.column_stack([np.interp(np.linspace(0.,dist[-1],n+1),dist,part) for part in right.T])
    path=np.vstack([curve,(curve[:-1]*[-1,1,1])[::-1]])
    tangent=np.gradient(path[:,[0,2]],axis=0)
    nr=np.column_stack([tangent[:,1],-tangent[:,0]])/np.linalg.norm(tangent,axis=1)[:,None]
    return path,nr
def apron():
    group('05  /  Apron')
    rows=[];colors=[]
    spread=seq(-.86,.86,126)
    coords=[-1,-.999,-.995,-.986,-.971,-.953,-.934,-.91,-.886]+spread
    coords+= [abs(t) for t in reversed(coords[:9])]
    for t in [0.,.004,.014,.031,.05,.064]+seq(.08,.958,50)+[.981,.994,.999,1.]:
        row=[]
        for u in coords:
            pt=apron_point(u,t);row.append(pt)
            shade=folds(u,pt[2])[1]
            colors.append(cblend('fbf0e9','aa8179',shade))
        rows.append(row)
    grid('Apron • gathered front',rows,'ecru',closed=False,colors=colors,orient=True,sub=1,
         lining=lambda x,d,h:(x,d+1.34,h))
    # Each lobe is sewn continuously to the previous one. Shape is measured along
    # the seam rather than x, keeping the repeats evenly spaced through both corners.
    repeat=16;n=repeat*13
    path,norm=seam_nodes(n)
    rows=[];cols=[]
    for v in [0.,.041,.106,.224,.345,.468,.595,.72,.83,.916,.967,.994,1.]:
        row=[]
        for j,((x,d,h),(a,b)) in enumerate(zip(path,norm)):
            t=j/(2*n)
            k=abs(2*t-1.)
            phase=2*pi*repeat*t
            bite=abs(sin(phase*.5))**.596
            gather=.5+.5*cos(phase)
            height=11.74+9.62*b+10.18*bite
            height*=.88+.12*ease(.997,.845,k)
            side=height*v-1.4
            # Scallop tips turn back slightly and the inner seam tucks under the apron.
            xp=x+a*side;z=h+b*side
            wave=.58*sin(phase-.7)+.49*cos(2*phase+.55)+.13*cos(3*phase)
            dd=(d-ap_d(x,h))*(1.-v)
            D=ap_d(xp,z)+dd+.968+2.22*wave*v*(1.3-v)+.64*v
            D+=-3.89*sin(pi*v)*(.96-.28*gather)+1.89*gather**3*v
            D-=3.77*max(0,b)*v
            D+=.26*cos(phase*1.5+.42)*v
            row.append((xp,D,z))
            dark=.688*gather**4*(1-v*.81)+.268*ga(v-.026,.27)+.11*ga(v-1,.15)+.163*ga(v-.331,.27)*(.5+.5*cos(phase*2.06+.14))**4.5
            cols.append(cblend('faeee4','ac8175',dark))
        rows.append(row)
    grid('Apron • 16 scallops',rows,'ivory',closed=False,orient=True,sub=1,colors=cols,
         lining=lambda x,d,h:(x,d+1.01,h))
    pipe('Apron • picot edge',rows[-1],.345,'stitch',sides=7,sub=1)
    pipe('Apron • curved topstitch',[(x,d-.113,h) for x,d,h in path],.33,'seam',sides=8,sub=1)
    stitches=Pipes()
    for j in range(1,len(path)-2,2):
        p,q=path[j:j+2]
        stitches.add([add(p,(0,-.423,0)),add(mix(p,q,.88),(0,-.423,0))],.106,sides=6)
    stitches.finish('Apron • hand stitches','stitch')
