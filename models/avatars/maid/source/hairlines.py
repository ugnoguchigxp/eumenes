"""Anchor a few long, curved seam highlights on the evaluated hair, in 3-D.
The ridges of the short angular section meshes cannot otherwise resolve
the continuous part running from crown to nape in the drawing.
"""
from core import *
from mathutils.bvhtree import BVHTree
def surface():
    bpy.context.view_layer.update()
    dg=bpy.context.evaluated_depsgraph_get()
    v=[];polys=[]
    for ob in parts:
        if not ob.name.startswith(('Fringe •','Bob •','Nape •','Temple •','Reverse •','Crown • shaded')):continue
        if not ob.data.materials[0].name.startswith(('Milk tea','Bob •')):continue
        o=ob.evaluated_get(dg);me=o.to_mesh()
        n=len(me.vertices);offset=len(v)
        coords=np.empty(n*3,'f');me.vertices.foreach_get('co',coords)
        v.extend((coords.reshape(-1,3)+np.array(o.location)).tolist())
        tris=np.empty(3*len(me.loop_triangles),'i');me.loop_triangles.foreach_get('vertices',tris)
        polys.extend((tris.reshape(-1,3)+offset).tolist())
        o.to_mesh_clear()
    return BVHTree.FromPolygons(v,polys,all_triangles=True)
def build():
    group('02  /  Crown and parting')
    tree=surface()
    def lay(side,kind,n,data,rear=True,r=.38,mat='edge',bias=0):
        p=pchip(data)
        ds=1 if rear else -1
        obs=[];result=[]
        sample_h=seq(data[0][0],data[-1][0],max(41,math.ceil((data[-1][0]-data[0][0])*1.71)))
        for index,h in enumerate(sample_h):
            t=index/(len(sample_h)-1)
            x=(p(h)+bias*sin(pi*t))*side
            hit,norm,_,_=tree.ray_cast(world((x,D0+ds*226,h)),(0,-ds,0))
            if hit is None or norm[1]*ds<.126:
                if len(obs)>13:result.append(obs)
                obs=[];continue
            d=px(hit)[1]+ds*.036
            if obs and abs(obs[-1][1]-d)>2.01:
                if len(obs)>13:result.append(obs)
                obs=[]
            obs.append((x,d,h,.013+r*sin(pi*t)**.62))
        if len(obs)>13:result.append(obs)
        for j,line in enumerate(result):
            pt=np.array(line)
            x,d,h,rad=pt.T
            smear=np.convolve(np.pad(d,(2,2),'edge'),[.08,.19,.46,.19,.08],mode='valid')
            pt[:,1]=d+np.clip(smear-d,-.053,.053)
            phase=np.minimum(np.arange(len(d)),np.arange(len(d))[::-1])
            rad=np.minimum(rad,r*(.089+.19*phase))
            pipe(kind+' %02d.%d'%(n,j)+suffix(side),pt[:,:3],rad.tolist(),mat,sides=8,sub=1)
    for s in (-1,1):
        # Three flowing arcs, a shorter lower part and an outer crescent.
        lay(s,'Nape seam',1,[(32.1,5.6),(38.,10.9),(54.,16.21),(78.,19.54),(107,20.7),
            (132,20.24),(159,17.77),(178,13.94),(189.,8.91),(199.,1.6)],r=.429,bias=.41*s)
        lay(s,'Nape seam',2,[(34.1,17.4),(52.,26.71),(70.6,30.68),(97.,34.16),(126.,35.08),
            (153,34.54),(172,30.43),(187.,23.14),(195.,14.7),(199.,6.5)],r=.557,bias=.331*s)
        lay(s,'Nape seam',3,[(45.,36.),(61.,43.18),(84.,48.16),(109.,51.98),(136.,53.59),
            (157,52.6),(179,48.59),(195.,42.4),(208.,29.27)],r=.459,bias=-.6*s)
        lay(s,'Nape seam',4,[(97.,11.14),(117.,11.36),(137.,10.08),(155.,7.9),(173.,4.14),(180.,1.23)],r=.263)
        lay(s,'Nape seam',5,[(70.35,50.84),(95.,57.51),(121.,62.61),(151.,69.04),
               (174.,69.51),(186.,67.),(197.,60.46)],r=.327)
        lay(s,'Crown seam',1,[(36.8,2.3),(40.7,10.12),(48.21,18.23),(56.,22.65),(73.,28.1),
            (93.,33.08),(108.,38.31),(118.,43.04),(128.,51.62),(136.,61.45),(142.,71.09)],rear=False,r=.437,bias=.76*s)
        lay(s,'Crown seam',2,[(43.61,19.21),(51.,26.61),(61.,33.11),(75.,39.81),(99.,46.89),
            (121.,55.84),(133.,65.2)],rear=False,r=.309,bias=.51*s)
    lay(1,'Central part',0,[(39.,1.79),(47.,6.74),(62.,10.17),(78.,12.57),(95.,13.13),
           (111.12,10.64),(117.,8.72)],rear=False,r=.34)
    lay(-1,'Central part',1,[(41.,1.02),(48.,6.84),(64.,12.09),(79.,14.14),(99.,13.51),
            (112.,9.26),(119.,4.31),(124.,-.913)],rear=False,r=.277)
