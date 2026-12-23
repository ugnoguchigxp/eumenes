"""Digitise only the three standing views. All coordinates in source pixels."""
from pathlib import Path
import sys,json,csv
import numpy as np
import cv2
from PIL import Image
base=Path(__file__).resolve().parent
def extract(src):
 ref=Image.open(src).convert('RGB')
 assert ref.size==(1536,1024)
 a=np.array(ref).astype(float)
 # Use local hue and luminance relative to the warm grey ground. Ignore the guide rules.
 r,g,b=a.transpose(2,0,1)
 fg=(b<128)|(r-b>21)|(r>213)|((b<167)&(r-b>16))
 fg[941:,:]=(b[941:]<114)
 fg[15:165,680:1130] |= (r[15:165,680:1130]-b[15:165,680:1130]>19)
 fg[122:152,1300:1410] |= (r[122:152,1300:1410]-b[122:152,1300:1410]>18)
 fg[943:,385:800] &= (b[943:,385:800]<114)
 fg[:,:546]=False
 fg[600:, :598]=False
 fg[965:,:]=False
 fg[555:940,1160:1240]=False
 # Front hem, cuff and neck, avoid contact from neighbouring figures
 out=[]
 for i,(name,xc,lo,hi) in enumerate([('front',732,548,926),('side',1055,926,1162),('back',1360,1162,1536)]):
  mask=np.zeros_like(fg,dtype=np.uint8)
  mask[:,lo:hi]=fg[:,lo:hi]
  n,labels,stats,cents=cv2.connectedComponentsWithStats(mask)
  mask=(labels==stats[1:,4].argmax()+1).astype('uint8')
  # Fill small enclosed highlights. Keep the large open spaces between limbs.
  nh,lab,stats,_=cv2.connectedComponentsWithStats(1-mask)
  mask[stats[lab,4]<190]=1
  if name=='side':
   # A bright specular streak on the toe is lighter than the other leather.
   # Follow the upper edge against the plain background in the toe region.
   for x in range(946,997):
    first=np.flatnonzero(b[920:955,x]<161)
    if first.size:mask[920+first[0]:954,x]=1
   # At the shoe the floor guide and the shadow close the narrow arch.
   # Trace the visible lower edge from the inside of the heel to the toe.
   for y,x0,shank,heel in [(954,946,1041,1044),(955,946,1039,1044),
          (956,946,1036,1044),(957,947,1033,1044),(958,951,1030,1044),
          (959,957,1027,1044),(960,962,1024,1044),(961,969,1021,1044),
          (962,978,1018,1044),(963,987,1013,1044)]:
    mask[y,:x0]=0
    mask[y,shank:heel]=0
  Image.fromarray(mask*255).save(base/('trace_'+name+'.png'))
  xx=xc-208
  im=np.tile(np.array([199,189,182],dtype='uint8'),(1024,416,1))
  im[:,lo-xx:hi-xx]=a[:,lo:hi].astype('uint8')
  # Clip excess background cleanly around standing figures only
  if name=='front':
   im[600:,:598-xx]=[199,189,182]
  Image.fromarray(im).save(base/(name+'.png'))
  contours,_=cv2.findContours(mask,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
  curves=[]
  for c in contours:
   if cv2.contourArea(c)<4: continue
   xy=cv2.approxPolyDP(c,0.65,True)[:,0].astype(float)+.5
   xy[:,0]-=xc
   curves.append(xy.tolist())
  out.append(dict(name=name,center=xc,paths=curves))
  with open(base/('slices_'+name+'.csv'),'w') as f:
   w=csv.writer(f); w.writerow(['row','intervals (absolute image x)'])
   for y,row in enumerate(mask):
    w.writerow([y]+np.where(np.diff(row))[0].__add__(1).tolist())
 (base/'tracings.json').write_text(json.dumps(out))
if __name__=='__main__': extract(sys.argv[1])
