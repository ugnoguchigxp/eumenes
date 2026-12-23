"""Tailoring details, including dark horn buttons with four thread holes."""
from core import *
def button(name,center,normal,r,stitch='bind'):
    n=vecunit(normal)
    u=Vector((0,0,1))
    if abs(u.dot(n))>.75:u=Vector((1,0,0))
    u=(u-n*u.dot(n)).normalized()
    v=n.cross(u)
    # Thread follows the lay of the cloth.
    rot=.72+.136*sin(.163*center[2])
    u,v=u*cos(rot)+v*sin(rot),v*cos(rot)-u*sin(rot)
    def pos(x,y,z):return tuple(Vector(center)+(u*x+v*y+n*z)*r)
    profile=[(-.12,.50),(-.08,.79),(.003,.95),(.105,1),(.26,1),(.37,.935),(.41,.84),(.40,.755),(.315,.705),(.26,.6),(.25,.35),(.25,.11)]
    obj=disklathe(name,center,n,[(r*a,r*b) for a,b in profile],'horn',n=32,sub=1)
    hole=Pipes();thread=Pipes()
    for x in [-.213,.213]:
        for y in [-.213,.213]:
            hole.add([pos(x,y,.242),pos(x,y,.265),pos(x,y,.272)],r*.115,9)
        thread.add([pos(x,t,.269+.072*(1-(t/.216)**2)) for t in seq(-.22,.22,9)],r*.06,7)
    hole.finish(name+' • bores','hole');thread.finish(name+' • thread',stitch)
    return obj

def cloth_rect(name,fn,mat,solid=.94,bevel=.24,rows=7,cols=18,flip=True,sub=1,corners=.0,lining=None):
    """Boundary follows fn(u,v); supports round corners along both edges."""
    R=[]
    for t in [0,.014]+seq(.06,.94,rows)+[.986,1]:
        row=[]
        for u in [0,.014]+seq(.05,.95,cols)+[.986,1]:
            q=.5-abs(t-.5)
            v=.5-abs(u-.5)
            shift=.28*corners*ease(corners+.0001,0,q)*ease(corners+.0001,0,v)
            row.append(fn(u+shift*(1-2*u),t+shift*(1-2*t)))
        R.append(row)
    return grid(name,R,mat,False,sub=sub,solid=solid,bev=bevel,flip=flip,lining=lining)
