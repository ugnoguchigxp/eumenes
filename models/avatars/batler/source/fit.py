"""Orthographic silhouette check against the source trace.

Run outside Blender using NumPy / OpenCV / Pillow. Silhouette comparison uses
a fixed registration for each view (no re-scaling or deformation of the model).
"""
from pathlib import Path
import os,json,csv
import numpy as np
from PIL import Image,ImageDraw,ImageFont
import cv2
S=Path(__file__).resolve().parent
W=Path(os.getenv('W',S.parent/'work'))
D=S.parent
cams=[('front','Front',732),('side','Profile',1055),('back','Back',1360)]
cuts=[('head',17,132),('shoulder',132,240),('torso',240,442),('hands',442,556),('thigh',556,678),('shin',678,901),('shoe',901,966)]
def images(i):
    name,suffix,x=cams[i]
    mask=np.zeros((1024,416),dtype='uint8')
    m=cv2.imread(str(S/('trace_'+name+'.png')),0)
    a=min(m.shape[1],x+208)
    mask[:,:a-x+208]=m[:,x-208:a]
    im=Image.open(W/(suffix+'.png')).convert('RGBA')
    src=Image.open(S/(name+'.png')).convert('RGB')
    return mask>=128,im,src
def boundary(f):
    return f^(cv2.erode(f.astype('uint8'),np.ones((3,3),dtype='uint8'))>0)
def summarize(lo=0,show=False):
    table={}
    stripes=[]
    for i,(name,suffix,x) in enumerate(cams):
        target,im,src=images(i);render=np.asarray(im.getchannel('A').resize((416,1024),Image.Resampling.LANCZOS))>=128
        B=boundary(target);C=boundary(render)
        d1=cv2.distanceTransform((~C).astype('uint8'),cv2.DIST_L2,cv2.DIST_MASK_PRECISE)
        d2=cv2.distanceTransform((~B).astype('uint8'),cv2.DIST_L2,cv2.DIST_MASK_PRECISE)
        dst={}
        for title,y,z in [('all',lo,1024)]+cuts:
            if y<lo:continue
            s=slice(y,z)
            inter=int(np.logical_and(target[s],render[s]).sum());union=int(np.logical_or(target[s],render[s]).sum())
            dist=np.r_[d1[s][B[s]],d2[s][C[s]]]
            dst[title]=dict(IoU=round(100.*inter/union,3),px_mean=round(float(dist.mean()),3),px_95=round(float(np.percentile(dist,95)),2),px_max=round(float(dist.max()),2))
        print(suffix,dst,flush=True)
        table[name]=dst
        if show:
            Y=205 if i!=1 else 132
            # Reference contour = coral. Excess silhouette = teal.
            diag=np.ones((1024,416,3),dtype='uint8')*[221,214,208]
            diag[target & render]=[57,56,69]
            diag[target & ~render]=[221,98,70]
            diag[~target & render]=[0,144,150]
            stripes.append(diag[:,208-Y:208+Y])
    (W/'fit.json').write_text(json.dumps(table,indent=2))
    if show:
        Image.fromarray(np.hstack(stripes).astype('uint8')).save(W/'fit.png')
def review():
    parts=[]
    for i,(name,suffix,x) in enumerate(cams):
        _,im,src=images(i)
        base=Image.new('RGB',(416,1024),(200,190,186))
        im=im.resize((416,1024),Image.Resampling.LANCZOS)
        base.paste(im,mask=im.getchannel('A'))
        w=188 if i!=1 else 124
        for a in [src,base]:parts.append(np.array(a.crop((208-w,0,208+w,1024))))
    Image.fromarray(np.hstack(parts)).save(W/'review.png')
if __name__=='__main__':
    summarize(int(os.getenv('HIROW','0')),True)
    review()
