"""Fixed-camera silhouette evaluation against the supplied drawing, no registration fit."""
from pathlib import Path
import json,os,sys
import numpy as np
import cv2
S=Path(__file__).resolve().parent
A=S.parent
def read_mask(path):
    m=cv2.imread(str(path),cv2.IMREAD_UNCHANGED)
    if m is None:raise FileNotFoundError(path)
    if m.ndim==3:m=m[:,:,-1]
    a=cv2.resize(m,(512,1024),interpolation=cv2.INTER_AREA)
    return a>127
def edges(mask):
    return mask&~(cv2.erode(mask.astype('u1'),np.ones((3,3),'u1'))>0)
def distance(edges):
    return cv2.distanceTransform((~edges).astype('u1'),cv2.DIST_L2,cv2.DIST_MASK_PRECISE)
def stats(ref,model):
    e=edges(ref);g=edges(model)
    dr=distance(e);dd=distance(g)
    results={}
    for name,a,b in [('all',0,1024),('head',0,200),('shoulders',200,337),('waist',337,435),
                     ('apron and hands',435,566),('skirt',566,652),('hem',652,706),
                     ('legs',706,941),('shoes',941,1024)]:
        A=ref[a:b,:];B=model[a:b,:]
        delta=np.concatenate((dr[a:b][g[a:b]],dd[a:b][e[a:b]]))
        p=(A&B).sum();u=(A|B).sum()
        results[name]=dict(rows=[a,b-1],iou=round(float(p/u),6),intersection=int(p),union=int(u),
            onlyDrawing=int((A&~B).sum()),onlyModel=int((B&~A).sum()),
            contourDistancePx={'median':round(float(np.median(delta)),3),
                'mean':round(float(delta.mean()),3),'p95':round(float(np.quantile(delta,.95)),3),
                'max':round(float(delta.max()),3)})
    return results
def trace(mask):
    lines=[]
    for path in cv2.findContours(mask.astype('u1'),cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)[0]:
        if cv2.contourArea(path)<3:continue
        pts=cv2.approxPolyDP(path,.36,True)[:,0].astype(float)+.5
        lines.append(pts.tolist())
    return lines
def analysis(resources,out):
    out.mkdir(exist_ok=True,parents=True)
    data={'units':'px at 512 x 1024 per orthographic view. Front and back centered on x 321 and 1217. Side centered on x 768. No best-fit registration.','views':{}}
    shapes={}
    for (view,img) in zip(['front','side','back'],resources):
        ref=read_mask(S/('trace_'+view+'.png'));mesh=read_mask(img)
        data['views'][view]=stats(ref,mesh)
        shapes[view]={'drawing':trace(ref),'mesh':trace(mesh)}
        print(view,' / '.join(f"{n}: {100*v['iou']:.2f}%, {v['contourDistancePx']['mean']}px" for n,v in data['views'][view].items()))
    (out/'silhouette.json').write_text(json.dumps(data,indent=2))
    (out/'contours.json').write_text(json.dumps(shapes,separators=(',',':')))
if __name__=='__main__':
    if len(sys.argv)==5:
        analysis([Path(v) for v in sys.argv[1:4]],Path(sys.argv[4]))
    else:analysis([A/'views'/(v+'.png') for v in ['front','profile','back']],A/'checks')
