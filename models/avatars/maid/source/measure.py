"""Digitize outlines and cross sections in the drawing's original pixel coordinates.
Edges denote coverage, not the outside of the faint antialias halo."""
from pathlib import Path
import cv2, numpy as np, json, csv
here=Path(__file__).parent
ref=here.parent/'references'
img=cv2.imread(str(ref/'turnaround.png'))
assert img.shape==(1024,1536,3)
views=[('front',321,48,572),('side',768,572,967),('back',1217,967,1494)]
res=[]
for name,cx,L,R in views:
    src=img[:,L:R,:]; dark=src.min(2).astype('float32')
    mask=cv2.morphologyEx((dark<235).astype("uint8"),cv2.MORPH_CLOSE,np.ones((3,3),"uint8"))
    # Keep the continuous silhouette. Enclosed white ruffles belong to it.
    n,l,st,c=cv2.connectedComponentsWithStats(mask)
    mask=(l==1+st[1:,4].argmax()).astype('uint8')
    n,l,st,c=cv2.connectedComponentsWithStats(1-mask)
    print(name,'connected regions',[(i,st[i].tolist()) for i in range(1,n) if st[i,4]>26][:26])
    for i in range(1,n):
        x,y,w,h,size=st[i]
        if size<90000 and (size<30 or dark[l==i].mean()<251 or (y<80 and name!="side")): mask[l==i]=1
    # Re-evaluate the thin hair gaps and spaces between fingers from the white background.
    # Preserve the inner contour of the lifted curl. The headband sits behind the curl.
    x=np.arange(R-L)[None,:]+L
    y=np.arange(1024)[:,None]
    if name=='side': gap=((y>=76)&(y<212)&((x<712)|(x>820)))|((y<42)&(x<746))
    else: gap=((y>90)&(y<200)&(abs(x-cx)>59))|((y>=489)&(y<=565)&(abs(x-cx)>168))
    mask[gap&(dark>=232)]=0
    # Thin contour against white, with the inside of white fabric preserved.
    rim=(mask==1)&(cv2.erode(mask,np.ones((3,3),"uint8"))==0)
    mask[rim&(dark>217)]=0
    # Split reference into three aligned, equal camera windows to embed in Blender.
    frame=np.full((1024,512,3),255,'uint8')
    m=np.zeros((1024,512),'uint8')
    i=max(0,cx-256-L); a=L+i-cx+256; b=min(R-L-i,512-a)
    m[:,a:a+b]=mask[:,i:i+b]; frame[:,a:a+b,:]=src[:,i:i+b,:]
    cv2.imwrite(str(ref/(name+'.png')),frame)
    cv2.imwrite(str(here/('trace_'+name+'.png')),255*m)
    curves=[]
    for path in cv2.findContours(m,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)[0]:
        if cv2.contourArea(path)<3: continue
        poly=cv2.approxPolyDP(path,.5,True)[:,0].astype(float)+.5
        poly[:,0]-=256
        curves.append(poly.tolist())
    res.append(dict(name=name,center=cx,paths=curves))
    rows=[]
    for y in range(1024):
        spans=np.flatnonzero(np.diff(np.pad(m[y].astype(int),(1,1))))-256
        if name=='side':spans+=cx
        rows.append([y,*spans])
    with open(here/('slices_'+name+'.csv'),'w') as f:
        w=csv.writer(f);w.writerow(['pixel row','visible intervals (from midline for front/back, absolute x for side)']);w.writerows(rows)
(here/'tracings.json').write_text(json.dumps(res,ensure_ascii=False))
