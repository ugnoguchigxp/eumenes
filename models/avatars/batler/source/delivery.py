"""Pack the three tracing guides and set up a self-contained Blender file."""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
import scene

def guide_collection(sc,name):
    c=bpy.data.collections.new(name)
    sc.collection.children.link(c)
    c.hide_render=True
    return c

def guides(sc):
    # Local XY on each sheet is right and up in that view. Orthographic
    # front is seen from -Y, profile from +X and rear from +Y.
    views=[
      ('front','Front',(0,1206.,512),(pi/2,0,0)),
      ('side','Profile',(-250,D0,512),(pi/2,0,pi/2)),
      ('back','Back',(0,880.,512),(pi/2,0,pi))]
    traces=json.loads((ROOT/'tracings.json').read_text())
    refs=guide_collection(sc,'REF  |  三面図')
    refs.color_tag='COLOR_05'
    outlines=guide_collection(sc,'TRACE  |  原図の輪郭')
    outlines.color_tag='COLOR_04'
    for i,(id,label,center,rot) in enumerate(views):
        img=bpy.data.images.load(str(ROOT/(id+'.png')),check_existing=True)
        assert tuple(img.size)==(416,1024)
        img.name='Guide • '+label
        img.pack()
        img.filepath_raw='//source/'+id+'.png'
        o=bpy.data.objects.new(label+' • 原図',None)
        refs.objects.link(o)
        o.empty_display_type='IMAGE';o.data=img
        o.empty_display_size=1024*S
        o.empty_image_depth='FRONT'
        o.empty_image_side='FRONT'
        o.empty_image_offset=(-.5,-.5)
        o.show_empty_image_orthographic=True
        o.show_empty_image_perspective=False
        o.show_empty_image_only_axis_aligned=True
        o.use_empty_image_alpha=True
        o.color=(1,1,1,.346)
        o.hide_render=True
        o.hide_select=True
        o.location=world(center)
        o.rotation_euler=rot
        o['Source origin X [px]']=traces[i]['center']
        data=bpy.data.curves.new(label+' • Outline','CURVE')
        data.dimensions='3D'
        data.resolution_u=1
        data.bevel_depth=.242*S;data.bevel_resolution=0
        data.use_fill_caps=False
        ob=bpy.data.objects.new('Trace • '+label,data)
        ob.location=world(center);ob.rotation_euler=rot
        ob.show_in_front=True;ob.hide_select=True
        ob.hide_render=True
        ob.color=(.142,.74,.65,1)
        outlines.objects.link(ob)
        for pts in traces[i]['paths']:
            path=data.splines.new('POLY')
            path.points.add(len(pts)-1)
            coords=np.array([(x*S,(512-y)*S,0,1) for x,y in pts],dtype='f')
            path.points.foreach_set('co',coords.ravel())
            path.use_cyclic_u=True
    bpy.context.view_layer.update()
    for col in (refs,outlines):
        bpy.context.view_layer.layer_collection.children[col.name].hide_viewport=True
    for o in outlines.objects:
        if 'Front' not in o.name:o.hide_set(True)

def select_colors(mesh):
    ca=mesh.color_attributes
    tint=ca.get('Tint')
    if tint is None:
        col=ca.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        c=np.array(mesh.materials[0].diffuse_color,dtype='f')
        col.data.foreach_set('color',np.tile(c,len(mesh.vertices)))
    ca.active_color_index=ca.find('Tint')
    ca.render_color_index=ca.find('Tint')

def studio_view(sc,meshlist,master):
    for o in sc.objects:
        if o.type in {'CAMERA','LIGHT'}:
            o.hide_set(True)
        o.select_set(False)
    bpy.context.view_layer.update()
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type!='VIEW_3D':continue
            sp=area.spaces.active
            sp.clip_start=.001
            sp.clip_end=100.
            sp.lens=50.
            rd=sp.region_3d
            rd.view_rotation=mathutils.Quaternion((1,0,0),pi*.5)
            rd.view_perspective='ORTHO'
            rd.view_location=(0,0,.901)
            rd.view_distance=2.89
            sp.shading.type='SOLID'
            sp.shading.light='STUDIO'
            sp.shading.studio_light='paint.sl'
            sp.shading.color_type='VERTEX'
            sp.shading.background_type='VIEWPORT'
            sp.shading.background_color=(.155,.144,.141)
            sp.shading.show_cavity=True;sp.shading.cavity_type='SCREEN'
            sp.shading.curvature_ridge_factor=.13
            sp.shading.curvature_valley_factor=.22
            sp.shading.cavity_ridge_factor=.43
            sp.shading.cavity_valley_factor=.84
            sp.shading.show_specular_highlight=True
            sp.overlay.show_floor=False
            sp.overlay.show_axis_x=False
            sp.overlay.show_axis_y=False
            sp.overlay.show_axis_z=False
            sp.overlay.show_cursor=False
            sp.overlay.show_relationship_lines=False
            sp.overlay.show_text=True
            sp.overlay.show_object_origins=False
            sp.overlay.show_outline_selected=True
            sp.overlay.show_overlays=True
            sp.overlay.show_extras=True
    bpy.context.view_layer.objects.active=master

def organize(sc):
    character=bpy.data.collections['batler']
    character.color_tag='COLOR_05'
    master=bpy.data.objects.new('batler',None)
    character.objects.link(master)
    master.empty_display_type='CIRCLE'
    master.empty_display_size=.028
    master['Artwork']='batler'
    master['Reference']='Front 732   Profile 1055   Back 1360'
    master['Nominal height (m)']=1.80
    master['Drawing scale (mm/px)']=1000*S
    master['Pose']='Standing · static'
    parts=[o for o in character.all_objects if o.type=='MESH']
    for o in parts:
        o.parent=master
        select_colors(o.data)
    existing=list(character.children)
    folders=['Head','Hair','Jacket','Shirt, tie & waistcoat','Sleeves','Trousers','Shoes','Hands']
    tags=[2,3,5,1,5,5,2,2]
    for i,folder in enumerate(folders):
        key='%02d'%(i+1)
        matching=[c for c in existing if c.name.startswith(key+'  /')]
        if len(matching)==1:
            c=matching[0]
            character.children.unlink(c)
            c.name=key+'  |  '+folder
            character.children.link(c)
        else:
            c=bpy.data.collections.new(key+'  |  '+folder)
            character.children.link(c)
            for item in matching:
                character.children.unlink(item)
                c.children.link(item)
        c.color_tag='COLOR_%02d'%tags[i]
    return master,parts

def finish(sc):
    master,meshes=organize(sc)
    guides(sc)
    studio_view(sc,meshes,master)
    sc.camera=bpy.data.objects['Front']
    sc.render.resolution_x=1248;sc.render.resolution_y=3072
    sc.render.filepath='//renders/batler_'
    sc.cycles.samples=72
    sc.cycles.adaptive_threshold=.012
    sc.cycles.device='CPU'
    sc['Dimensions']='Approx. 1.80 m, floor at Z = 0'
    sc['Modelled in']='Blender '+bpy.app.version_string+' · CLI'
    text=bpy.data.texts.new('batler  |  はじめに')
    text.write("""batler
立ち姿の正面、横、後ろを原図から採寸した静止モデルです。
髪と衣装を含めた身長を約180 cmと仮定し、靴底の接地面を Z = 0 に置いています。
全身を動かすときは「batler」の親オブジェクトを使ってください。
形状を編集するときは部位ごとのコレクションを開いてください。
髪・衣装・靴・手などは個別のメッシュです。ボーンは入っていません。
原図の正面と背面では腕の開きと胴幅に差があるので、正面をやや優先しました。

テンキー 1 で正面、3 で横、Ctrl + 1 で背面です。
原図は「REF  |  三面図」の目のアイコンで切り替えます。
平行投影の各軸に正対したときだけ、対応する絵が半透明で重なります。
「TRACE  |  原図の輪郭」の中に各方向の輪郭線があります。
初期状態は正面の線だけを有効にしています。見たい方向の線だけを表示してください。

確認用に Front、Profile、Back、Three quarter、Reverse のカメラがあります。
カメラや照明はビューポートから隠してあります。レンダー時には有効です。
保存時のカメラは Front です。F12 で Cycles の質感と陰影を確認できます。
添付の立ち姿のみを下絵に使いました。原図とトレース線はレンダーには入りません。
""")
    for scn in bpy.data.scenes:scn.render.use_persistent_data=False
    bpy.context.preferences.filepaths.save_version=0
    path=Path(os.getenv('BLEND_OUT',str(OUT/'batler.blend'))).resolve()
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True,relative_remap=False)
    print('ARTWORK',path,len(meshes),'mesh objects',flush=True)
if __name__=='__main__':finish(bpy.context.scene)
