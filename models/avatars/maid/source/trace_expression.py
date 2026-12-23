"""Digital tracing. Only measured control points are used in the mesh."""
import cv2,json
from pathlib import Path
import numpy as np
folder=Path(__file__).resolve().parent
paths=['expressions','phonemes','emotions','jitome-akire']
sheets=[cv2.imread(str(folder.parent/'references'/(n+'.png'))).astype(float)[:,:,::-1] for n in paths]
# Windows identified on the four reference sheets, in original pixel coordinates.
windows=[
 ('Basis',0,280,373,27,10), ('Talk',0,773,376,31,20),
 ('Laugh',0,1265,380,34,26), ('Surprise',0,282,886,16,13),
 ('Concern',0,773,886,20,9), ('Wink',0,1270,880,34,16),
 ('Closed',1,256,242,63,20), ('A',1,768,251,84,66),
 ('I',1,1280,245,106,23), ('U',1,256,763,30,24),
 ('E',1,768,766,92,42), ('O',1,1280,765,48,55),
 ('Happy',2,281,374,34,12),('Delight',2,773,378,33,30),
 ('Astonished',2,1265,383,26,32),('Shy',2,286,886,29,12),
 ('Sad',2,773,887,24,9),('Angry',2,1266,890,25,14),
 ('Jitome',3,281,380,14,5),('Akire',3,773,378,23,13),
 ('Sigh',3,1265,382,22,13),('Pout',3,283,884,11,4),
 ('Doubt',3,774,885,25,6),('Sleepy',3,1267,891,13,13)]
def trace(name,i,x,y,w,h):
    tile=sheets[i][y-h:y+h,x-w:x+w]
    r,g,b=tile.transpose(2,0,1)
    # Upper and lower edges. Skip isolated single-pixel specks.
    alpha=((g<190)&(r<242))|((r-g>57)&(g<196))
    n,l,st,c=cv2.connectedComponentsWithStats(alpha.astype('uint8'))
    alpha=(st[l,4]>=2)&alpha
    def spans(a):
        xa=np.flatnonzero(a.any(axis=0))
        return [x-w+int(xa[0]),x-w+int(xa[-1])+1], [np.flatnonzero(a[:,k]) for k in xa]
    if name in {'Basis','Concern','Closed','Happy','Shy','Sad','Doubt','Pout','Jitome'}:alpha=(g<(184 if i==0 else 190))&(r<250)
    xx,cols=spans(alpha)
    up=[y-h+int(col[0])+.5 for col in cols]
    down=[y-h+int(col[-1])+.5 for col in cols]
    # The white lower-lip reflection interrupts the line in the centre.
    # Manually register this arc to the original stroke, excluding the soft shadow.
    t=np.linspace(-1,1,len(up))
    if name=='Talk':up=np.where(abs(t)<.4,362.45+3.2*t*t,up).tolist()
    if name in {'A','E','I','U','O','Laugh'}:
        y0,radius,frac={'A':(307,66,.42),'E':(800.5,34,.51),'I':(258.25,16,.38),
                  'U':(778,10,.48),'O':(808.7,20,.40),'Laugh':(399,21,.35)}[name]
        down=np.where(abs(t)<frac,y0-radius*t*t,down).tolist()
    print(name,xx,np.round(np.interp(np.linspace(0,len(up)-1,13),np.arange(len(up)),up),1),np.round(np.interp(np.linspace(0,len(up)-1,13),np.arange(len(up)),down),1))
    return {'sheet':paths[i], 'x':xx,'upper':up,'lower':down}
data={e[0]:trace(*e) for e in windows}
(folder/'lip-trace.json').write_text(json.dumps(data,ensure_ascii=False,indent=1))
