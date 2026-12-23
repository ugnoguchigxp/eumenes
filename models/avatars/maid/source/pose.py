"""Preview individual stored expression targets without writing to the working blend."""
import sys,os
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
import studio
def set_mix(weights):
    ob=bpy.data.objects['Face']
    blocks=ob.data.shape_keys.key_blocks
    assert all(k in blocks and 0.<=v<=1. for k,v in weights.items()) and sum(weights.values())<=1.0001
    for k in blocks[1:]:k.value=weights.get(k.name,0.)
    bpy.context.view_layer.update()
def set_pose(key,t=1.):
    if key=='Jitome-Akire':
        set_mix({'Jitome':.45*t,'Akire':.55*t})
    else:set_mix({key:t})
def draw(sc):
    poses=os.getenv('KEYS','').split(',') if os.getenv('KEYS') else [k.name for k in sc.objects['Face'].data.shape_keys.key_blocks]
    for name in poses:
        set_pose(name,float(os.getenv('STRENGTH',1)))
        deg=float(os.getenv('ANGLE',0));res=float(os.getenv('K','3.2'))
        if os.getenv('HEAD'):box=(0,764,113,226,226)
        elif os.getenv('MOUTH'):box=(0,719,162,55,41)
        else:box=(0,757,135,116,104)
        studio.render(sc,[[os.getenv('PREFIX','pose-')+name,deg,*box,res]])
if __name__=='__main__':draw(bpy.context.scene)
