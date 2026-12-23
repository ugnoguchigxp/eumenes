"""Reconstruct the character in Blender's own command-line process."""
import os,sys,json,bpy,importlib
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
import core,materials,studio
from core import *
sc=start()
materials.create()
targets=os.getenv('PARTS','face,hair,headpiece,skirt,bodice,bows,sleeves,hands,legs,shoes').split(',')
for mod in targets:
    if mod:
        importlib.import_module(mod).build()
        trace_memory(mod)
materials.ensure_tints()
studio.setup(sc)
if os.getenv('INK','1' if FINAL else '0')=='1':
    import contour
    contour.install(sc)
bpy.context.view_layer.update()
if FINAL:
    import delivery
    delivery.finish(sc)
elif os.getenv('SAVE'):
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(os.environ['SAVE']).resolve()))
if 'QA' in os.environ:
    import inspect_mesh
    inspect_mesh.inspect(sc,os.getenv('MATCH',''),True,True)
if os.getenv('VIEWS'):
    import preview
    preview.draw(sc)
