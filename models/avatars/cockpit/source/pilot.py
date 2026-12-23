"""Bake a seated adaptation of the r56 armature. Distances in mm, Y up, +Z forward."""
from pathlib import Path
import sys
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation
ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT/'work'
sys.path.insert(0,str(ROOT.parent/'maid'/'gait'))
from model import Model, COLLECTIONS, inv, norm, unit, rot, bank, arc, mv, step
from io3d import add, arr, read, write
from stride import interp

def channel(g,b,animation,target,key,data,times):
    kind = {'rotation':'VEC4','translation':'VEC3','weights':'SCALAR','scale':'VEC3'}[key]
    fields = np.asarray(data)
    if key=='weights':fields=fields.ravel()
    sample={'input':times,'output':add(g,b,fields,kind),'interpolation':'LINEAR'}
    animation['channels'].append({'target':{'node':target,'path':key},'sampler':len(animation['samplers'])})
    animation['samplers'].append(sample)

def frame(y,z):
    x=unit(np.cross(y,z))
    return np.stack([x,unit(y),np.cross(x,unit(y))],axis=-1)

def make_pose(m,n):
    p={k:np.tile(v,(n,1)) for k,v in m.bind.items()}
    r={k:np.tile(np.eye(3),(n,1,1)) for k in p}
    p['Root'][:,1]=-300
    for s in ['_L','_R']:
        r['Thigh'+s]=rot('x',np.full(n,-85))
        r['Shin'+s]=rot('x',np.full(n,72))
        r['Foot'+s]=rot('x',np.full(n,13))
    return p,r

def hand(m,p,r,side,wrist,forward,normal,grip,point,rest):
    s='_R' if side<0 else '_L'
    world=m.world(p,r)
    shoulder=world['UpperArm'+s][0]
    a,b=m.bind['Forearm'+s],m.bind['Wrist'+s]
    d=wrist-shoulder
    length=norm(d)
    reach=np.minimum(length,norm(a)+norm(b)-.2)
    direction=unit(d)
    pole=np.column_stack([side*(.57+.62*point),-.92+.81*point,-.37+.14*point])
    out=unit(pole-np.sum(direction*pole,axis=1)[:,None]*direction)
    mid=(norm(a)**2-norm(b)**2+reach**2)/(2*reach)
    upper=direction*mid[:,None]+out*np.sqrt(np.maximum(0,norm(a)**2-mid**2))[:,None]
    lower=direction*reach[:,None]-upper
    ua=arc(a,upper)
    fa=arc(b,lower)
    source=frame(np.array([side*53.,-68.,4.]),np.array([-side,0.,0.]))
    orientation=frame(forward,normal)@source.T
    r['UpperArm'+s]=inv(world['Shoulder'+s][1])@ua
    r['Forearm'+s]=inv(ua)@fa
    r['ElbowFold'+s]=inv(ua)@interp(ua,fa,.5)
    r['Twist'+s]=inv(fa)@interp(fa,orientation,.34)
    r['Wrist'+s]=inv(fa)@orientation
    for j,f in enumerate(['Index','Middle','Ring','Little']):
        for k,part in enumerate([1.,1.,.73],1):
            curl=[(32,66,50),(34,59,46),(23,49,46),(18,39,33)][j][k-1]
            angle=(7+j*1.65)*part*(1-grip)+grip*curl
            angle+=point*((-2,2,-.11)[k-1] if j==0 else (21+4*j)*part)
            angle+=rest*(4+2*j)*part
            r[f+str(k)+s]=rot('z',-side*angle)
    r['Thumb1'+s]=rot('z',-side*49*step(0,.30,grip))@rot('y',-side*(8+10*point))
    r['Thumb2'+s]=rot('z',-side*(8-5*grip))
    return length-(norm(a)+norm(b)),orientation

# Bend skirt, lining, apron and bow through a common cross section.
# Columns: original height, rear/front widths in depth, new rear/front height
# and depth, then the transverse compression at this level.
cloth_curve=PchipInterpolator(
   [500,535,610,681,751,826,902,947,980,1005,1030,1058],
   [[-267,267,771.9,731,310,583,.76],
    [-267,267,772,787,277,579,.76],
    [-248,244,772.1,914,198,559,.78],
    [-222,225,773,960,115,509,.81],
    [-187,205,779,978,34,432,.86],
    [-150,190,792,996,-38,350,.92],
    [-109,169,882,1018,-70,269,.97],
    [-79,149,946,1025,-64,213,.99],
    [-53,140,980,1028,-53,171,1],
    [-34,128,1005,1029,-34,143,1],
    [-24,124,1030,1030,-24,124,1],
    [-24,124,1058,1058,-24,124,1]],axis=0)

def seated(v):
    x,y,z=v.T
    rear,front,h0,h1,d0,d1,width=cloth_curve(y).T
    u=(z-rear)/(front-rear)
    fit=step(1029,796,y)
    bend=(u-.5)*1.95
    flat=.5+.5*np.tanh(bend*1.65)/np.tanh(1.65*.975)
    h=h0+(h1-h0)*(u*(1-.78*fit)+.78*fit*flat)
    depth=d0+(d1-d0)*u
    h+=step(.55,1,u)*step(1028,973,y)*step(715,866,y)*7
    return np.column_stack([x*width,h,depth])

def tailor(m):
    g,b=m.g,m.b
    for i,(pr,v,j,w,ix,keys) in m.pieces.items():
        mesh=g['meshes'][g['nodes'][i]['mesh']]
        use=np.isin(keys,[*COLLECTIONS['skirt'],*COLLECTIONS['tails']])
        if not np.any(use):continue
        coords=v[use].copy()
        normals=unit(arr(g,b,pr['attributes']['NORMAL']).astype(float))
        jacobian=np.stack([(seated(coords+e)-seated(coords-e))/.02 for e in np.eye(3)*.01],axis=1)
        # Carry the normals along with the folded surface.
        normals[use]=unit(np.linalg.solve(jacobian,normals[use,:,None])[:,:,0])
        v[use]=seated(coords)
        pr['attributes']['POSITION']=add(g,b,v*.001,bounds=True)
        pr['attributes']['NORMAL']=add(g,b,normals)
        pr.pop('targets',None)
        mesh.pop('weights',None)
        mesh.get('extras',{}).pop('targetNames',None)


def thumb_weights(m):
    # Moving the thumb across a grip requires opposition through the metacarpal.
    pr,v,j,w,ix,keys=m.pieces[41]
    for s,sign in [('_L',1),('_R',-1)]:
        ids=[list(m.ids).index('Thumb'+k+s) for k in ['1','2','3']]
        x,y,z=v.T
        root=step(850,814,y)*step(307,292,sign*x)*step(50,67,z)*(sign*x>180)
        a=step(823,798,y)
        b=step(806,779,y)
        use=root>.001
        j[use,:]=[list(m.ids).index('Wrist'+s),*ids]
        w[use,:]=np.column_stack([1-root,root*(1-a),root*(a-b),root*b])[use]
    order=np.argsort(-w,axis=1)
    w[:]=np.take_along_axis(w,order,axis=1)
    j[:]=np.take_along_axis(j,order,axis=1)
    pr['attributes']['JOINTS_0']=add(m.g,m.b,j,'VEC4',5121)
    quant=np.rint(w*65535).astype(int)
    quant[np.arange(len(w)),quant.argmax(1)]+=65535-quant.sum(1)
    pr['attributes']['WEIGHTS_0']=add(m.g,m.b,quant,'VEC4',5123)
    m.g['accessors'][-1]['normalized']=True

def fit_legs(m):
    pr,v,_,_,_,_=m.pieces[52]
    # Compress the upholstered contact side of the stocking at the hip.
    weight=step(580,900,v[:,1])
    v[:,0]*=1-.14*weight
    v[:,1]-=24*step(805,938,v[:,1])
    v[:,2]+=weight*(31-v[:,2])*.088
    pr['attributes']['POSITION']=add(m.g,m.b,v*.001,bounds=True)


CLIPS=[
    ('voyage','航行・通し',0,30),
    ('idle','操縦席・巡航',0,6),('panel','操縦席・計器操作',6,10),
    ('helm','操縦席・舵の微調整',10,14),('close','操縦席・フードを閉じる',15.2,16.8),
    ('jump','操縦席・ジャンプ',16.8,18.4),('tunnel','操縦席・トンネル',18.4,22),
    ('rest','操縦席・ひと息',22,27),('look','操縦席・星を見る',27,30),
    ('cruise','通常航行・ループ',0,18)]
EVENTS={'close':15.2,'pull':17.,'tunnel':18.,'exit':22.,'open':23.6,'resume':27.}

def pose(m,t):
    p,r=make_pose(m,len(t))
    z=t*0.
    def wave(a,b,c,d):
        return step(a,b,t)*(1-step(c,d,t))
    def col(x,y,f):
        return np.column_stack([z+x,z+y,z+f])
    def ease(keys):
        return PchipInterpolator(*np.asarray(keys).T)(np.clip(t,keys[0][0],keys[-1][0]))
    idle=wave(.2,1.83,2.81,4.97)
    check=wave(1.38,2,2.72,3.4)
    focus=wave(6.03,6.97,8.84,9.94)
    second=wave(7.33,7.96,8.47,9.38)
    reach=wave(6.51,7.06,8.61,9.36)
    point=wave(6.57,7.03,8.76,9.28)
    press1=wave(7.09,7.25,7.36,7.6)
    press2=wave(8.06,8.25,8.4,8.61)
    turn=ease([(10,0),(10.87,7.8),(11.55,8.4),(12.65,-6.4),(13.09,-6.6),(14,0)])
    bank_angle=turn/8.4
    upper=wave(14.43,15.68,16.09,16.87)
    lean=wave(16.22,16.97,17.34,18.03)
    close=wave(15.2,16.8,22.05,23.6)
    pull=wave(17,18,22.32,23.74)
    accel=wave(17.67,18.21,18.22,18.4)
    brace=wave(17.87,18.4,22.16,22.97)
    float_breath=wave(18.4,20.1,20.23,22)
    sigh=wave(22.28,23.2,24.9,26.52)
    inhale=wave(22.41,23.24,23.41,24.9)
    exhale=wave(23.46,24.7,25.26,26.63)
    release=wave(22.06,22.58,26.43,26.98)
    lap=wave(22.58,23.49,25.38,26.42)
    glance=wave(27.02,28.03,28.95,30)
    breath=(1-np.cos(2*np.pi*t/6))*.5*wave(0,.6,5.22,6)+.78*wave(10,11.8,12.3,14)+.47*float_breath
    p['Chest'][:,1]+=3.6*breath+7*inhale-4*exhale
    p['Thorax'][:,1]+=2*breath+3*lean+5*inhale-6.5*exhale
    for s in ['_L','_R']:
        p['Shoulder'+s][:,1]+=3*brace+4*inhale-7*exhale
        p['Shoulder'+s][:,2]+=4*lean-6*sigh
    p['Shoulder_R'][:,2]+=16*reach
    r['Spine']=rot('x',1+7*reach+6*lean-5*brace-8*sigh-3.1*accel)@rot('z',7.6*reach+3*second-1.9*bank_angle)
    r['Chest']=rot('x',2+3*focus+2*lean-4.5*sigh+5*exhale-2.5*glance)@rot('y',-4*focus+2*bank_angle)
    r['Thorax']=rot('x',-1.2*breath-3*inhale+3*exhale-1.2*brace)
    r['Neck']=rot('x',1+6.7*idle+5*focus-8*upper+4.5*lean-4*inhale+6*exhale-10*glance)@rot('y',-8*focus+2*idle)
    r['Head']=rot('x',1+9*idle+3.8*check+4*focus+1.4*(press1+press2)-11*upper+2*lean-6*accel+3*brace-6.4*inhale+9*exhale-12*glance)@rot('y',7*idle-10*check-15*focus-6*second+5*bank_angle+5*upper-3*sigh-17*glance)@rot('z',-3*check-3*focus+3*bank_angle+4*exhale+3*glance)
    for k,amp in [('Ahoge',1.65),('AhogeBend',2.8),('AhogeTip',3.6)]:
        r[k]=rot('x',amp*(.68*breath+2.9*accel-1.3*lean+.4*pull+.84*inhale-1.3*exhale+glance))@rot('z',amp*(.77*focus+.67*bank_angle-.72*glance))
    r['Bob']=rot('x',2*lean-2.9*accel+2*exhale-1.7*glance)@rot('y',1.9*second)
    r['Ribbon']=rot('x',-3*reach-5*accel+1.6*breath+3*inhale)
    for s in ['_R','_L']:
        r['Hair'+s]=rot('x',-2*check-2.5*reach-4*accel+3.7*inhale-2*exhale-1.6*glance)
    steering=rot('z',turn)
    travel=389-112*pull
    angles=np.radians(18.)
    free=wave(6.07,6.55,9.33,9.95)
    high=wave(6.54,6.99,8.78,9.35)
    lift=wave(6.5,6.81,6.83,7.1)+wave(8.6,9.01,9.02,9.4)
    # Sweep outward only once the fingertips have opened past the back of the handle.
    opening=PchipInterpolator([0,.09,.235,.36,.49,.64,.82,1],[[0,0],[1,.7],[8,3],[22,2],[39,0],[53,-3],[61,-9],[63,-26]])
    bounds={}
    for side,s in [(-1,'_R'),(1,'_L')]:
        origin=col(0,766,travel)
        base=origin+mv(steering,col(side*180,68,-81.5))
        fingers=mv(steering,col(0,np.sin(angles),np.cos(angles)))
        palm=mv(steering@rot('x',-18)@rot('z',-8*side),col(-side,0,0))
        grip=1-release
        extended=z
        wrist=base.copy()
        if s=='_R':
            # First extend the fingers and move the hand outboard, then roll it palm down.
            grip=1-free-release
            extended=point
            a=np.radians(32)
            target=col(-344.2-67*step(7.5,8.01,t),
                924.9-27.5*wave(6.77,7.08,7.36,7.71)-27.5*wave(7.77,8.05,8.42,8.83)-8*(press1+press2),303.4)
            wrist+=(target-base)*reach[:,None]+col(0,49*lift,0)
            fingers=unit(fingers*(1-high[:,None])+col(0,-np.sin(a),np.cos(a))*high[:,None])
            palm=unit(palm*(1-high[:,None])+col(0,-1,0)*high[:,None])
        out=wave(22.56,22.87,22.95,23.54)+wave(25.38,25.98,26.05,26.44)
        lapw=col(side*160,801,126)
        wrist+=(lapw-base)*lap[:,None]+col(side*23*out,37*out,-33*out)
        lateral,backshift=opening(1-grip).T
        wrist+=col(side*lateral,0,backshift)*(1-step(.15,.93,lap[:,None]))*(1-reach[:,None] if s=='_R' else 1)
        fingers=unit(fingers*(1-lap[:,None])+col(-side*.38,-.13,.92)*lap[:,None])
        palm=unit(palm*(1-lap[:,None])+col(-side*.32,-.89,-.41)*lap[:,None])
        excess,_=hand(m,p,r,side,wrist,fingers,palm,grip,extended,lap)
        bounds[s]=float(max(excess))
    if max(bounds.values())>.01: raise RuntimeError(('Wrist beyond reach',bounds))
    names=m.g['meshes'][m.g['nodes'][25]['mesh']]['extras']['targetNames']
    expressions=np.zeros((len(t),len(names)))
    blink=z.copy()
    for center in [1.18,4.48,6.36,9.48,13.46,15.6,17.06,19.52,26.52,29.47]:
        blink+=wave(center-.104,center,center+.035,center+.18)
    expressions[:,names.index('Blink')]=blink+wave(23.02,23.48,24.77,25.37)
    mech={'Helm':(col(0,766,-travel)/1000,rot('z',-turn)),
          'Canopy':(None,rot('x',-52*(1-close)))}
    for i,hit in enumerate([press1,press2]):
        x=[325,392][i]
        mech['PanelKey'+str(i+1)]=(col(x,773-8*hit,-431)/1000,None)
        lit=wave(*[(7.19,7.34,9.42,9.82),(8.18,8.32,9.55,10)][i])
        mech['Confirm'+str(i+1)]=(col(x,755+12*lit,-490)/1000,None)
    return p,r,expressions,mech

def adapted():
    m=Model(WORK/'r56.glb')
    tailor(m)
    fit_legs(m)
    thumb_weights(m)
    return m

def export():
    m=adapted()
    g,b=m.g,m.b
    g['animations']=[]
    ctrl=g['extras']['formaControls']
    ctrl['inputs']=[item for item in ctrl['inputs'] if item['id'] not in ['ApronL','ApronR','Train']]
    ctrl.pop('follow',None)
    ctrl['focus']=[0,1.135,.058]
    ctrl['portraitHeight']=1.32
    ctrl['motions']=[]
    g['extras'].pop('animationAliases',None)
    station,buffer=read(WORK/'station.glb')
    station['animations']=[]
    prop={n['name']:i for i,n in enumerate(station['nodes'])}
    for scene in [g,station]:
        scene['extras']={**scene.get('extras',{}),'flight':EVENTS}
        scene['asset']['copyright']='2026 yuji noguchi / ugnoguchigxp • AI Maid-san & pilot station'
    for name,label,start,end in CLIPS:
        spec={'name':'motion_cockpit_'+name,'extras':{'label':label,'timelineStart':start}}
        a=dict(**spec,samplers=[],channels=[])
        c=dict(**spec,samplers=[],channels=[])
        t=np.linspace(start,end,round((end-start)*24)+1)
        if name=='jump':t=np.sort(np.r_[t,17.,18.])
        sample_time=t
        if name=='cruise':
            # Keep the original timing at both controls, with a shorter look between them.
            sample_time=np.where(t<=10,t,np.where(t<14,(t-10)*1.5,t-4))
        p,r,weights,mechanism=pose(m,sample_time)
        times=add(g,b,t-start,'SCALAR',bounds=True)
        times2=add(station,buffer,t-start,'SCALAR',bounds=True)
        for k,i in m.ids.items():
            tr=p[k]*.001
            q=bank(r[k])
            if name=='voyage':
                g['nodes'][i]['translation']=tr[0].tolist()
                g['nodes'][i]['rotation']=q[0].tolist()
            if not np.allclose(tr,g['nodes'][i]['translation'],atol=1e-7):
                channel(g,b,a,i,'translation',tr,times)
            if not np.allclose(q,g['nodes'][i]['rotation'],atol=1e-7):
                channel(g,b,a,i,'rotation',q,times)
        channel(g,b,a,ctrl['expressionNodes'][0],'weights',weights,times)
        for i in ctrl['expressionNodes'][1:]:
            a['channels'].append({'sampler':len(a['samplers'])-1,'target':{'node':i,'path':'weights'}})
        for key,(tr,orientation) in mechanism.items():
            i=prop[key]
            if tr is not None:channel(station,buffer,c,i,'translation',tr,times2)
            if orientation is not None:channel(station,buffer,c,i,'rotation',bank(orientation),times2)
        for key,period in [('OrbitTrace',6),('OverheadTrace',-3)]:
            i=prop[key]
            mat=Rotation.from_quat(station['nodes'][i]['rotation']).as_matrix()
            phase=t
            if name in ('panel','helm','tunnel','look'):
                anchor=start if name=='tunnel' else 0.
                phase=anchor+(t-start)*(abs(period)/(end-start))
            spin=mat@rot('z',360*phase/period)
            channel(station,buffer,c,i,'rotation',bank(spin),times2)
        g['animations'].append(a)
        station['animations'].append(c)
        ctrl['motions'].append({'group':'motion','key':'cockpit_'+name,'label':label,'clip':spec['name']})
    write(WORK/'pilot.glb',g,b)
    write(WORK/'cockpit.glb',station,buffer)

if __name__=='__main__':export()
