"""Use the same painted detail on the portable mesh. Correct the color transform
of the online studio and keep the expression-dependent blush in COLOR_0.
This operates on vertex attributes in the GLB. No reference image is sampled.
"""
import numpy as np
import os
def add_attribute(g,buf,v):
    arr=np.ascontiguousarray(v,dtype='<f4')
    assert arr.ndim==2 and arr.shape[1] in (3,4) and np.isfinite(arr).all()
    views=g['bufferViews'];atts=g['accessors']
    views.append(dict(buffer=0,byteOffset=len(buf),byteLength=arr.nbytes,target=34962))
    buf.extend(arr.tobytes())
    atts.append(dict(bufferView=len(views)-1,componentType=5126,count=len(arr),type='VEC%d'%arr.shape[1]))
    return len(atts)-1
def field(g,b,index):
    a=g['accessors'][index]
    view=g['bufferViews'][a['bufferView']]
    kind={5126:'<f4',5123:'<u2',5121:'u1'}[a['componentType']]
    n={'VEC3':3,'VEC4':4}[a['type']]
    assert 'byteStride' not in view
    x=np.frombuffer(b,dtype=kind,count=a['count']*n,offset=view.get('byteOffset',0)+a.get('byteOffset',0))
    return x.reshape(-1,n)
def color(g,b,i):
    x=field(g,b,i)
    return x.astype(float)/np.iinfo(x.dtype).max if x.dtype.kind=='u' else x.astype(float)
def paint(g,b,index,keys):
    mesh=g['meshes'][g['nodes'][index]['mesh']]
    ext='KHR_materials_unlit'
    if ext not in g.setdefault('extensionsUsed',[]):g['extensionsUsed'].append(ext)
    p=index
    offset=np.zeros(3)
    while p!=None:
        obj=g['nodes'][p]
        assert 'matrix' not in obj and 'rotation' not in obj and 'scale' not in obj
        offset+=np.asarray(obj.get('translation',[0,0,0]))
        p=next((i for i,o in enumerate(g['nodes']) if p in o.get('children',[])),None)
    for i,prim in enumerate(mesh['primitives']):
        m=g['materials'][prim['material']];name=m['name']
        attrs=prim['attributes'];ci=attrs['COLOR_0']
        c=color(g,b,ci)
        if name.startswith('Pearl lights'):continue
        # Keep gradients, lid outlines and lips independent of the normal map.
        # Moving the eyelids must not change them into dark, sculpted grooves.
        m.pop('emissiveFactor',None);m['extensions']={ext:{}}
        m['pbrMetallicRoughness']=dict(metallicFactor=0.,roughnessFactor=1.)
        if name.startswith('Porcelain'):
            xyz=(field(g,b,attrs['POSITION']).astype(float)+offset)/.0016
            x=xyz[:,0];h=1016.-xyz[:,1];d=768.-xyz[:,2]
            c[:,:3]*=[1.,.779,.752]
            # Broader, cheek-scale lighting normals for the porcelain material.
            normals=field(g,b,attrs['NORMAL'])
            xyz2=np.stack([x/53.,(119.-h)/80.,(771.-d)/43.1],axis=1)
            xyz2[:,1]-=.178*np.exp(-((h-174.)/7.1)**2)
            xyz2/=np.maximum(.02,np.linalg.norm(xyz2,axis=1))[:,None]
            normals[:]=xyz2
            del normals
            m['extensions']={'KHR_materials_specular':{'specularFactor':.023}}
            m['pbrMetallicRoughness']['baseColorFactor']=[.756,.93,.89,1.]
            m['emissiveFactor']=[.745,.29,.225]
            # Retain saturated freckles of colour after Web Blender's ACES transform.
            cheeks=np.exp(-((abs(x)-29.2)/13.7)**2-((h-144.4)/8.18)**2)
            nose=np.exp(-(x/6.3)**2-((h-144.)/5.72)**2)
            ch=cheeks+.22*nose
            c[:,1]*=(1.-.756*ch);c[:,2]*=(1.-.572*ch)
            c[:,:3]*=(1.-.077*np.exp(-((h-93.)/17)**2))[:,None]
            shade=np.exp(-((h-144.3)/7.3)**2-(x/38.)**6)
            end=np.array([1.,.036,.04])
            rose=np.zeros_like(c)
            rose[:,:3]=.742*(end-c[:,:3])*shade[:,None]
            zero=add_attribute(g,b,np.zeros_like(c))
            for k,t in zip(keys,prim['targets']):
                value={'Shy':1.,'Pout':.32,'Angry':.27,'Happy':.14}.get(k)
                t['COLOR_0']=add_attribute(g,b,rose*value) if value else zero
        elif name.startswith(('Iris','Eyes •')):
            # Retain the dark pupil and blue ring on a white page.
            c[:,:3]*=[.924,.914,1]
        elif name.startswith('Tongue'):c[:,:3]*=[1.,.698,.771]
        elif name.startswith('Oral'):c[:,:3]*=.833
        elif name.startswith(('Lower lash','Warm skin','Lip edge','Lip •')):c[:,:3]*=[1.,.79,.808]
        view=field(g,b,ci)
        view[:]=np.round(np.clip(c,0,1)*np.iinfo(view.dtype).max).astype(view.dtype) if view.dtype.kind=='u' else c
        del view
    # Retain the local flesh tone of neck, hands and ears.
    for m in g['materials']:
        if m['name'].startswith('Porcelain • skin'):
            m['pbrMetallicRoughness']['baseColorFactor']=[1.,.756,.711,1.]
