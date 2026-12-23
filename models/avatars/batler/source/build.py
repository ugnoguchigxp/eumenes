"""blender --background --factory-startup --python-exit-code 1 --python build.py"""
import os,sys,json,time,importlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
sys.dont_write_bytecode=True
from core import *
import shading, scene
sc=start()
shading.create()
for module in os.getenv('MAKE','trousers,oxfords,coat,shirt,sleeves,hands,face,hair').split(','):
    importlib.import_module(module).build()
    trace_memory(module)
scene.setup(sc)
if FINAL:
    import delivery
    delivery.finish(sc)
elif os.getenv('SAVE'):
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK/(os.getenv('SAVE')+'.blend')),compress=True)
if 'VIEWS' in os.environ and json.loads(os.environ['VIEWS']): scene.render(sc,json.loads(os.environ['VIEWS']))
if os.getenv('QA'):
    from inspect_mesh import inspect
    inspect(sc,os.environ.get('MATCH',''),os.environ.get('OVERLAP')=='1',True)
