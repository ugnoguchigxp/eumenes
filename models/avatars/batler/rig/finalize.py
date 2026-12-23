"""Save the production file with the final studio lighting and playback range."""
import sys,bpy
from pathlib import Path
out=Path(sys.argv[-1]).resolve()
bpy.data.objects['Portrait • soft fill'].data.energy=25
bpy.data.objects['Key • window'].data.energy*=.965
bpy.context.scene['Portrait lighting']='Large soft fill at 25 W'
scene=bpy.context.scene
scene.frame_set(1)
# Fit the timeline to all ten markers using Blender's native editor operation.
for screen in [bpy.context.screen] if bpy.context.screen else []:
    for area in screen.areas:
        if area.type=='DOPESHEET_EDITOR' and area.ui_type=='TIMELINE':
            region=next((r for r in area.regions if r.type=='WINDOW'),None)
            if region:
                with bpy.context.temp_override(area=area,region=region):
                    if bpy.ops.action.view_all.poll():
                        bpy.ops.action.view_all()
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True,relative_remap=False)
