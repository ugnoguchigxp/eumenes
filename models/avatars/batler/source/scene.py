import core
from core import *
from math import radians
def look(obj,pt):
    obj.rotation_euler=(Vector(world(pt))-obj.location).to_track_quat('-Z','Y').to_euler()
def setup(scene):
    world_data=bpy.data.worlds.new('Studio • light linen')
    world_data.use_nodes=True
    bg=world_data.node_tree.nodes['Background']
    bg.inputs[0].default_value=(.70,.66,.65,1)
    bg.inputs[1].default_value=.32*2**(-.83)
    scene.world=world_data
    group('STUDIO  |  Lighting',None)
    def light(name,pos,target,power,sz,tint=(1,1,1),width=None):
        data=bpy.data.lights.new(name,'AREA')
        data.energy=power*2**(-.83); data.shape='RECTANGLE' if width else 'DISK';data.size=sz
        if width:data.size_y=width
        data.color=tint
        data.specular_factor=.762 if name.startswith(('Rim','Hem','Linen','Silk • right','Silk • left')) else 1.
        o=place(bpy.data.objects.new(name,data));o.location=world(pos);look(o,target)
    light('Key • window',(-940,-265,-920),(0,1055,255),190,1.58,(1,.938,.885),2.68)
    light('Fill • pearl',(790,0,155),(0,1055,305),57,2.16,(.956,.956,1),2.95)
    light('Rim • north',(-620,1860,-215),(0,1055,260),46,1.62,(.805,.857,1),2.8)
    light('Rim • east',(800,1910,-35),(0,1055,300),48,1.61,(1,.92,.86),3.5)
    light('Bounce • floor',(0,205,960),(0,1055,800),10,1.95,(1,.86,.78),1.05)
    light('Polish • foot strip',(13,510,882),(0,1055,911),1.01,.31,(1,.95,.92),.065)
    light('Silk • right book light',(1230,712,157),(0,1060,445),36,1.57,(1.,.929,.87),2.28)
    light('Silk • left book light',(-1320,811,66),(0,1060,495),21,2.4,(.955,.96,1.),3.15)
    light('Linen • reverse',(-96,2450,702),(0,1030,631),111,2.81,(1,.974,.951),3.56)
    light('Hem • kicker',(643,894,792),(0,1055,763),2.98,1.4,(.96,.963,1.),1.15)
    light('Gloss • soft crescent',(775,483,-360),(0,1060,105),8.3,.51,(1,.965,.965),.115)
    # Strips for the burnished leather. Link each to its own shoe.
    def adjust(key,pos,energy,dims,target=(0,988,946),mirror=True):
        for sign in ([1,-1] if mirror else [1]):
            label='Reflection • '+key+(suffix(sign) if mirror else '')
            data=bpy.data.lights.new(label,'AREA')
            o=bpy.data.objects.new(label,data)
            place(o)
            o.location=world((sign*pos[0],*pos[1:]))
            look(o,(sign*target[0],*target[1:]))
            data.shape='RECTANGLE';data.size,data.size_y=dims;data.energy=energy*2**(-.83)
            data.diffuse_factor=0
            data.transmission_factor=0
            o.visible_diffuse=False
            o.visible_transmission=False
            o.visible_glossy=True
            if mirror:
                col=next((g for g in bpy.data.collections if 'Oxford' in g.name and g.name.endswith(suffix(sign))),None)
                if col:o.light_linking.receiver_collection=col
    adjust('Eye',(0,524,787),14.65,(.19,.066),mirror=False)
    adjust('Cap',(294,902,561),3.65,(.288,.08),(78,978,945))
    adjust('Horizontal',(442,1118,651),5.03,(.333,.109),(90,981,940))
    adjust('Arch',(435,1238,737),4.64,(.406,.122),(88,1000,940))
    adjust('Reverse',(83,1501,851),6.8,(.08,.424),(40,1084,926))
    light('Silk • ceiling',(0,1250,-1170),(0,1055,340),90,2.4,(1,.935,.91))
    scene.render.engine='CYCLES'
    scene.cycles.samples=int(os.getenv('SAMPLES','8'));scene.cycles.use_denoising=True
    scene.cycles.use_adaptive_sampling=True;scene.cycles.adaptive_threshold=.024
    scene.cycles.max_bounces=6;scene.cycles.diffuse_bounces=2;scene.cycles.glossy_bounces=3;scene.cycles.transparent_max_bounces=8
    scene.cycles.sample_clamp_indirect=4.
    scene.cycles.seed=113
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGBA'
    scene.render.film_transparent=True
    scene.view_settings.view_transform='Standard'
    scene.view_settings.exposure=0.
    scene.render.resolution_x=832;scene.render.resolution_y=2048
    group('CAMERAS  |  Orthographic',None)
    for short,deg in [('Front',0),('Profile',90),('Back',180),('Three quarter',32),('Reverse',-135)]:
        camera(short,deg)
    scene.camera=bpy.data.objects['Front']
def devices(scene):
    cp=bpy.context.preferences.addons['cycles'].preferences
    try:
        cp.compute_device_type=os.getenv('GPU','METAL')
        cp.refresh_devices()
        ok=False
        for d in cp.devices:
            d.use=d.type==cp.compute_device_type
            if d.use:ok=True
        if ok:scene.cycles.device='GPU'
    except TypeError: scene.cycles.device='CPU'
def camera(name,deg,center=(0,D0,512),width=416,height=1024,tilt=0.0):
    cam=bpy.data.cameras.new(name);cam.type='ORTHO'
    cam.ortho_scale=max(width,height)*S;cam.clip_start=.005;cam.clip_end=30
    o=place(bpy.data.objects.new(name,cam))
    point(o,deg,center,width,height,tilt)
    cam.display_size=.15
    return o
def point(o,deg,center,width,height,tilt=0.):
    o.data.ortho_scale=max(width,height)*S
    b=radians(deg);a=radians(tilt)
    o.location=world(add(center,(sin(b)*cos(a)*2700,-cos(b)*cos(a)*2700,-sin(a)*2700)))
    look(o,center)
def render(scene,opts):
    devices(scene)
    if os.getenv('ENGINE')=='clay':
        scene.render.engine='BLENDER_WORKBENCH'
        scene.display.shading.light='STUDIO'
        scene.display.shading.color_type='MATERIAL';scene.display.shading.show_cavity=True
    if os.getenv('ENGINE')=='gray':
        m=bpy.data.materials.new('Porcelain')
        m.use_nodes=True
        m.node_tree.nodes.get('Principled BSDF').inputs[0].default_value=(.48,.44,.425,1)
        bpy.context.view_layer.material_override=m
    scene.render.use_persistent_data=True
    for s in opts:
        name,deg,x,d,h,w,ht,res,*more=s
        if 'Inspection' not in bpy.data.objects:
            group('CAMERAS  |  Orthographic',None);camera('Inspection',deg)
        o=bpy.data.objects['Inspection']
        point(o,deg,(x,d,h),w,ht,more[0] if more else 0.)
        scene.camera=o
        scene.render.resolution_x=round(w*res);scene.render.resolution_y=round(ht*res)
        scene.render.filepath=str(WORK/(name+'.png'))
        print('Render:',scene.render.filepath,flush=True)
        bpy.ops.render.render(write_still=True)
