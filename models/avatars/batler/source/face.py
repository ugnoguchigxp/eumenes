from physiognomy import *
from eyes import eye,brow
from ears import ear
def details():
    group('01  /  Smile & nose')
    # Closed smile line, nestled within the recessed vermilion.
    pts=[];r=[]
    for x in seq(-14.67,14.67,118):
        u=abs(x)
        h=smile(u)+copysign(.139*ease(2,14,u),x)
        pts.append(head_pt(x,h,.095))
        r.append(.014+(.104+.109*ga(u-13.65,.98))*ease(14.73,13.79,u))
    pipe('01  Cupid’s bow • smile',pts,r,'mouth',sides=8)
    for s in [-1,1]:
        pts=[];r=[]
        for t in fr(44):
            x=mix(2.18,6.5,t)
            h=nostril_arc(x)
            pts.append(head_pt(s*x,h,.18))
            r.append(.019+.247*sin(pi*t)**.71)
        pipe('02  Naris'+suffix(s),pts,r,'nostril',sides=8)
def build():
    skull();neck();details()
    for s in (1,-1):
        ear(s);eye(s);brow(s)
