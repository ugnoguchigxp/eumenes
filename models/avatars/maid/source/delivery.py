"""Pack the three tracing guides and set up a self-contained Blender file."""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import *
import studio

def guide_collection(sc,name):
    c=bpy.data.collections.new(name)
    sc.collection.children.link(c)
    c.hide_render=True
    return c

def guides(sc):
    # Local XY on each sheet is right and up in that view. Orthographic
    # front is seen from -Y, profile from +X and rear from +Y.
    views=[
      ('front','Front',(0,1078.,512),(pi/2,0,0)),
      ('side','Profile',(-320,D0,512),(pi/2,0,pi/2)),
      ('back','Back',(0,458.,512),(pi/2,0,pi))]
    traces=json.loads((ROOT/'tracings.json').read_text())
    refs=guide_collection(sc,'REF  |  三面図')
    refs.color_tag='COLOR_05'
    outlines=guide_collection(sc,'TRACE  |  原図の輪郭')
    outlines.color_tag='COLOR_04'
    for i,(id,label,center,rot) in enumerate(views):
        img=bpy.data.images.load(str(OUT/'references'/(id+'.png')),check_existing=True)
        assert tuple(img.size)==(512,1024)
        img.name='Guide • '+label
        img.pack()
        img.filepath_raw='//references/'+id+'.png'
        for source in img.packed_files:source.filepath=img.filepath_raw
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
    for id,label in [('turnaround','Original • Turnaround'),('expressions','01 • 表情と開口'),
                     ('emotions','02 • 感情'),('jitome-akire','03 • ジト目と呆れ'),('phonemes','04 • 母音')]:
        img=bpy.data.images.load(str(OUT/'references'/(id+'.png')),check_existing=True)
        img.name=label
        img.use_fake_user=True
        img.pack();img.filepath_raw='//references/'+id+'.png'
        for source in img.packed_files:source.filepath=img.filepath_raw

def select_colors(mesh):
    ca=mesh.color_attributes
    tint=ca.get('Tint')
    if tint is None:
        col=ca.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        c=np.array(mesh.materials[0].diffuse_color,dtype='f')
        col.data.foreach_set('color',np.tile(c,len(mesh.vertices)))
    ca.active_color_index=ca.find('Tint')
    ca.render_color_index=ca.find('Tint')

def studio_view(sc,face):
    for o in sc.objects:
        if o.type in {'CAMERA','LIGHT'}:
            o.hide_set(True)
        o.select_set(False)
    bpy.context.view_layer.objects.active=face
    bpy.context.view_layer.update()
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='PROPERTIES' and screen.name.startswith('Layout'):
                try:area.spaces.active.context='DATA'
                except TypeError:pass
            if area.type!='VIEW_3D':continue
            sp=area.spaces.active
            sp.clip_start=.001
            sp.clip_end=100.
            sp.lens=50.
            rd=sp.region_3d
            rd.view_rotation=mathutils.Quaternion((1,0,0),pi*.5)
            rd.view_perspective='ORTHO'
            rd.view_location=(0,0,.8096)
            rd.view_distance=2.62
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
            sp.shading.show_specular_highlight=False
            sp.overlay.show_floor=False
            sp.overlay.show_axis_x=False
            sp.overlay.show_axis_y=False
            sp.overlay.show_axis_z=False
            sp.overlay.show_cursor=False
            sp.overlay.show_relationship_lines=False
            sp.overlay.show_text=True
            sp.overlay.show_object_origins=False
            sp.overlay.show_outline_selected=False
            sp.overlay.show_overlays=True
            sp.overlay.show_extras=True
    face.select_set(True)
    bpy.context.view_layer.objects.active=face
    face.active_shape_key_index=face.data.shape_keys.key_blocks.find('Jitome')

def organize(sc):
    main=bpy.data.collections['AI Maid-san']
    main.color_tag='COLOR_05'
    def pivot(name,pt,size,style,parent=None):
        obj=bpy.data.objects.new(name,None)
        main.objects.link(obj)
        obj.empty_display_size=size
        obj.empty_display_type=style
        obj.location=world(pt)
        if parent:obj.parent=parent
        obj.hide_set(True)
        return obj
    master=pivot('AI Maid-san',(0,D0,GROUND),.09,'CIRCLE')
    master['Height including headpiece (m)']=1.6204
    master['Reference centers (px)']=[321,768,1217]
    master['Scale (mm per drawing px)']=1.6
    master['Pose']='Relaxed standing / facial morphs'
    head=pivot('Head • pivot',(0,759,178.),.047,'PLAIN_AXES',master)
    head['Use']='Small adjustments only / pivots the whole head around the base of the skull'
    face=sc.objects['Face']
    existing=list(main.children)
    labels=['顔・表情','髪','カチューシャ・髪飾り','スカート','エプロン・肩ひも','身頃・胸リボン',
            '腰帯・背中リボン','袖・カフス','手・爪','ストッキング','ストラップ靴']
    tags=[2,3,7,5,7,5,7,5,2,6,5]
    for index,label in enumerate(labels):
        key='%02d'%(index+1)
        matching=[item for item in existing if item.name.startswith(key+'  /')]
        assert matching
        name=key+'  |  '+label
        if len(matching)==1:
            c=matching[0];main.children.unlink(c);c.name=name;main.children.link(c)
        else:
            c=bpy.data.collections.new(name)
            main.children.link(c)
            for item in matching:
                main.children.unlink(item)
                c.children.link(item)
        c.color_tag='COLOR_%02d'%tags[index]
        for obj in c.all_objects:
            if obj.type!='MESH':continue
            position=obj.location.copy()
            parent=head if index<3 and obj.name!='Neck' else master
            obj.parent=parent
            obj.location=position-parent.location
            select_colors(obj.data)
    face['表情の使い方']='シェイプキーを1つ選択して値を0から1に。基本に戻すときは全て0にします。'
    return face
def finish(sc):
    face=organize(sc)
    guides(sc)
    group('CAMERAS  |  Orthographic',None)
    studio.camera('Expression',0,(0,764,165),211.,422.)
    studio.camera('Eyes and lips',0,(0,758,121),126.,252.)
    studio.camera('Lookbook',0,(0,D0,521),528.,1056.,7.75)
    studio.camera('Lookbook • reverse',180,(0,D0,518),528.,1056.,7.75)
    studio.camera('Three quarter',-27.,(0,760,516),528.,1056.,4.55)
    group('CAMERAS  |  Perspective',None)
    portrait=studio.camera('Portrait lens',0,(0,D0,519.),536.,1072.)
    portrait.data.type='PERSP'
    portrait.data.lens=36.*2430./1072.
    portrait.location=world((0,D0-2430.,240.))
    studio.look(portrait,(0,D0,519.))
    studio_view(sc,face)
    sc.camera=bpy.data.objects['Front']
    sc.render.resolution_x=1536;sc.render.resolution_y=3072
    sc.render.filepath='//renders/AI-Maid-san_'
    sc.render.image_settings.color_depth='8'
    sc.cycles.samples=48;sc.cycles.adaptive_threshold=.013
    sc.cycles.device='CPU'
    sc.render.use_persistent_data=False
    sc['Dimensions']='1.62 m with headpiece / soles on Z = 0'
    sc['Modelled in']='Blender '+bpy.app.version_string+' CLI'
    sc['Artwork']='AI Maid-san / three-view reconstruction'
    text=bpy.data.texts.new('00  |  はじめに')
    labels=json.loads((ROOT/'captions.json').read_text())
    assert list(labels)==[k.name for k in face.data.shape_keys.key_blocks]
    text.write("""AI Maid-san   ／   三面図からの新規モデル

「Face」を選び、メッシュデータプロパティのシェイプキーで表情を変えます。
Jitome がジト目、Akire が呆れ、Happy が嬉しい顔、Surprise が驚いた顔です。
キーを1つ選んで値を 0 → 1 にしてください。全て 0 で基本顔に戻ります。
別の表情へ移るときは前の表情を 0 に戻します。2つを補間する場合は合計1以下を目安にしてください。
左右はキャラクター本人から見た向きです。
合わせて試す例　ジト目で呆れるときは Jitome 0.45 と Akire 0.55 を使います。

テンキー 1 で正面、3 で側面、Ctrl + 1 で背面を表示できます。
F12 は Cycles でレンダリングします。保存時は正面の Front が選ばれています。
Profile は横、Back は後ろ、Lookbook は少し上から、Expression は胸上のアップです。
Eyes and lips で目と口、Portrait lens で遠近のついた立ち姿を確認できます。
INK のカメラアイコンで、レンダー用の輪郭線をまとめて切り替えられます。
REF の目のアイコンで平行投影の各方向に対応する下絵を表示できます。
TRACE には三面の輪郭線が入っています。比較する方向の線を個別にオンにします。
画像エディターでは Original と 01〜04 の設定画を選べます。画像は全て埋め込み済みです。

髪飾りを含めて約162 cm、床は Z = 0 です。表情用の形状を持つ立ち姿のモデルです。
全身を移動する場合は AI Maid-san、頭部だけの微調整には Head • pivot を使います。
全身ボーンや旧ファイルのモーションは入っていません。

""")
    text.write('\n'.join(f'{key:<14}  {value}' for key,value in labels.items()))
    text.cursor_set(0,character=0)
    bpy.context.view_layer.update()
    bpy.context.preferences.filepaths.save_version=0
    out=Path(os.getenv('BLEND_OUT',str(OUT/'AI-Maid-san.blend'))).resolve()
    out.parent.mkdir(parents=True,exist_ok=True)
    if out.exists() and not os.getenv('REPLACE_BUILD'):
        raise FileExistsError(f'New file only. Set BLEND_OUT to another destination: {out}')
    assert bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True,relative_remap=False)=={'FINISHED'}
    print('ARTWORK',out,flush=True)
