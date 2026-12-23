"""Render the actual saved scene. Does not save changes to the blend file."""
import os,sys,bpy
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import WORK
import scene
sc=bpy.context.scene
assert sc.name=='batler' and sc.camera.name=='Front'
scene.devices(sc)
sc.cycles.samples=int(os.getenv('SAMPLES',96))
sc.cycles.adaptive_threshold=float(os.getenv('THRESHOLD',.0095))
sc.cycles.adaptive_min_samples=12
sc.render.use_persistent_data=True
sc.render.resolution_percentage=100
sc.render.film_transparent=True
sc.render.image_settings.file_format='PNG'
sc.render.image_settings.color_mode='RGBA'
sc.render.image_settings.compression=24
k=int(os.getenv('SCALE',4))
target=os.getenv('PASSES','orthographic,details').split(',')
if 'orthographic' in target:
    sc.render.resolution_x=416*k
    sc.render.resolution_y=1024*k
    for name in ('Front','Profile','Back'):
        sc.camera=sc.objects[name]
        assert sc.camera.data.type=='ORTHO'
        sc.render.filepath=str(WORK/(name+'.png'))
        print('Saved camera',name,'samples',sc.cycles.samples,'device',sc.cycles.device,flush=True)
        bpy.ops.render.render(write_still=True)
if 'details' in target:
    scene.render(sc,[
        ['Bust',30,0,1055,127.5,206,245,9,2.5],
        ['Study',0,.46,1055,73,118,136,10],
        ['StudySide',90,0,1058,73,133,136,10],
        ['StudyBack',180,0,1055,73,118,136,10],
        ['Finishing',-9,0,1030,200,142,151,9,4.75],
        ['Wrist',61,153,1035,483,119,168,8.5,5],
        ['Oxfords',37,-10,1023,921,237,142,7.5,13],
        ['Three-quarter',-34,0,1055,491,391,1016,2.25,2],
        ['Reverse-view',139,0,1055,491,391,1016,2.25,3]])
