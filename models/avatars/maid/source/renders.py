"""Render orthographic comparison views, the expression set, and close details.
Choose a subset with SETS=poses,orthographic,angles,details.
The .blend and the current values in the file are never overwritten.
"""
import bpy,sys,os,json
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
import studio
from pose import set_pose
def produce():
    if not bpy.data.is_saved:raise RuntimeError('Load the saved model first')
    sc=bpy.context.scene
    pick=os.environ.get('SETS','poses,orthographic,angles,details').split(',')
    root=Path(os.getenv('RENDER_DIR',OUT/'views')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    studio.WORK=root
    ratio=float(os.getenv('SCALE',1.0))
    skip=os.getenv('CONTINUE','1')=='1'
    def batch(quality,items):
        frame=[]
        for name,angle,x,d,h,w,ht,res,*more in items:
            path=root/(name+'.png')
            path.parent.mkdir(parents=True,exist_ok=True)
            if skip and path.exists() and path.stat().st_size>1000:continue
            frame.append([name,angle,x,d,h,w,ht,res*ratio,*more])
        if frame:
            os.environ['SAMPLES']=os.getenv('OVERRIDE_SAMPLES',str(quality))
            studio.render(sc,frame)
    if 'poses' in pick:
        labels=json.loads((ROOT/'captions.json').read_text())
        for k in [*labels,'Jitome-Akire']:
            set_pose(k)
            batch(17,[['faces/'+k,0,0,764,113,226,226,4.5]])
    if 'orthographic' in pick:
        set_pose('Basis')
        batch(22,[[name,angle,0,768,512,512,1024,4] for name,angle in [('front',0),('profile',90),('back',180)]])
    if 'angles' in pick:
        set_pose('Basis')
        batch(20,[['lookbook',0,0,768,521,528,1056,3.,7.75],
                  ['three-quarter',-27,0,760,516,528,1056,3.,4.55],
                  ['turn',34,0,768,517,528,1056,3.,6.],
                  ['reverse',145,0,773,516,528,1056,3.,5.8]])
    if 'details' in pick:
        set_pose('Basis')
        batch(18,[['detail/star',-34,0,762,151,282,311,6.28,2.6],
                  ['detail/pleats',24,0,750,468,492,511,3.28,3.14],
                  ['detail/ribbon',162,0,796,406,410,426,4.08,6.],
                  ['detail/hand',86,189,737,500,158,164,8.19,6.1],
                  ['detail/shoes',43,2,726,943,223,232,6.27,8.03],
                  ['detail/bob',-144,0,756,129,273,283,5.17,4.85],
                  ['detail/bodice',-9,0,747,290,300,240,5.91,3.52]])
        for k,dg in [('Jitome-Akire',-18),('Happy',-23),('Astonished',24),('Akire',-30),('Jitome',25),('Laugh',-22),('Talk',38)]:
            set_pose(k)
            batch(18,[['oblique/'+k,dg,0,756,120,221,238,4.44,2.57]])
    set_pose('Basis')
if __name__=='__main__':produce()
