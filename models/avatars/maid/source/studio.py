"""Calibrated orthographic cameras. Rendered artwork comes from geometry only."""
from core import *
from math import radians
def look(obj,pt):
    obj.rotation_euler=(Vector(world(pt))-obj.location).to_track_quat('-Z','Y').to_euler()
def camera(name,deg,center=(0,D0,512),width=512,height=1024,tilt=0.0):
    cam=bpy.data.cameras.new(name);cam.type='ORTHO'
    cam.clip_start=.005;cam.clip_end=30.;cam.display_size=.12
    o=place(bpy.data.objects.new(name,cam))
    point(o,deg,center,width,height,tilt)
    return o
def point(o,deg,center,width,height,tilt=0.):
    o.data.ortho_scale=max(width,height)*S
    b=radians(deg);a=radians(tilt)
    o.location=world(add(center,(sin(b)*cos(a)*2700,-cos(b)*cos(a)*2700,-sin(a)*2700)))
    look(o,center)
def setup(sc):
    sky=bpy.data.worlds.new('Window light')
    sky.use_nodes=True
    bg=sky.node_tree.nodes['Background']
    bg.inputs[0].default_value=(.97,.927,.978,1)
    bg.inputs[1].default_value=.335
    sc.world=sky
    group('STUDIO  |  Light',None)
    def lamp(name,where,at,power,size,tint=(1,1,1),height=None,glossy=False):
        data=bpy.data.lights.new(name,'AREA')
        data.energy=power;data.shape='RECTANGLE' if height else 'DISK'
        data.size=size;data.color=tint
        if height:data.size_y=height
        o=place(bpy.data.objects.new(name,data));o.location=world(where);look(o,at)
        if glossy:o.visible_diffuse=False;o.visible_transmission=False;data.diffuse_factor=0.
        elif name.startswith(('Fill','Rim','Side','Crown','Bounce')):o.visible_glossy=False
    lamp('Key • softbox',(-709,-564,-671),(0,745,283),105,1.46,(1,.946,.895),2.38)
    lamp('Fill • book',(785,-580,172),(0,726,446),46,1.85,(.971,.951,1),2.51)
    lamp('Bounce • below',(0,-133,1110),(0,740,667),19,1.88,(1,.941,.895),1.4)
    lamp('Crown • top',(170,896,-1304),(0,740,373),46,1.75,(1,.939,.911))
    lamp('Rim • pearl',(724,1640,-145),(0,790,299),64,1.21,(1,.918,.87),2.65)
    lamp('Rim • cool',(-711,1590,31),(0,790,329),51,1.34,(.819,.891,1),2.78)
    lamp('Tail • silk',(0,2197,718),(0,798,672),74,2.25,(1,.955,.966),3.1)
    lamp('Side • right',(1230,601,251),(0,737,427),28,1.412,(1,.946,.92),2.28)
    lamp('Side • left',(-1352,658,158),(0,737,410),24,2.21,(.934,.949,1),3.15)
    lamp('Softbox reflection • toe',(-83,248,815),(3,692,1000),5.28,.193,(1,.98,.929),.061,True)
    lamp('Heel • stripe',(416,1055,654),(0,779,934),2.49,.091,(.835,.91,1.),.437,True)
    lamp('Shoe • left',(-477,625,724),(-32,760,967),3.25,.092,(.884,.896,1.),.421,True)
    lamp('Shoe • crown reflection',(-10,1110,547),(0,672,990),8.65,.128,(1,.983,.992),.045,True)
    lamp('Shoe • curved white',(382,657,564),(23,686,991),5.93,.083,(.94,.96,1.),.229,True)
    sc.render.engine='CYCLES'
    sc.cycles.samples=int(os.getenv('SAMPLES',6))
    sc.cycles.use_denoising=True
    sc.cycles.use_adaptive_sampling=True;sc.cycles.adaptive_threshold=.021
    sc.cycles.max_bounces=5;sc.cycles.diffuse_bounces=1;sc.cycles.glossy_bounces=2
    sc.cycles.sample_clamp_indirect=3.
    sc.cycles.seed=788
    sc.render.resolution_percentage=100
    sc.render.image_settings.file_format='PNG'
    sc.render.image_settings.color_mode='RGBA'
    sc.render.film_transparent=True
    sc.view_settings.view_transform='Standard';sc.view_settings.exposure=0.
    sc.render.resolution_x=1024;sc.render.resolution_y=2048
    group('CAMERAS  |  Orthographic',None)
    for short,deg in [('Front',0),('Profile',90),('Back',180),('Portrait',-31),('Reverse',143)]:
        camera(short,deg)
    sc.camera=bpy.data.objects['Front']
def devices(sc):
    cp=bpy.context.preferences.addons['cycles'].preferences
    try:
        cp.compute_device_type=os.getenv('GPU','METAL')
        cp.refresh_devices()
        ok=False
        for d in cp.devices:
            d.use=d.type==cp.compute_device_type
            if d.use:ok=True
        if ok:sc.cycles.device='GPU'
    except TypeError:sc.cycles.device='CPU'
def render(sc,opts):
    devices(sc)
    sc.cycles.samples=int(os.getenv('SAMPLES',sc.cycles.samples))
    if os.getenv('ENGINE')=='flat':
        sc.render.engine='BLENDER_WORKBENCH'
        sc.display.shading.light='FLAT'
        sc.display.shading.color_type='VERTEX'
    if os.getenv('ENGINE')=='clay':
        m=bpy.data.materials.new('Porcelain')
        m.use_nodes=True
        m.node_tree.nodes.get('Principled BSDF').inputs[0].default_value=(.61,.574,.55,1)
        bpy.context.view_layer.material_override=m
    sc.render.use_persistent_data=True
    for spec in opts:
        name,deg,x,d,h,w,ht,res,*more=spec
        if 'Inspection' not in bpy.data.objects:
            group('CAMERAS  |  Orthographic',None);camera('Inspection',deg)
        o=bpy.data.objects['Inspection']
        point(o,deg,(x,d,h),w,ht,more[0] if more else 0.)
        sc.camera=o
        sc.render.resolution_x=round(w*res);sc.render.resolution_y=round(ht*res)
        sc.render.filepath=str(WORK/(name+'.png'))
        print('Rendering',name,flush=True)
        bpy.ops.render.render(write_still=True)
