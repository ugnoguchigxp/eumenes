"""Non-destructive drawing contours. Optional, isolated camera-only shells.

The surface groups contain no extra faces. Independent Geometry Nodes references
read the evaluated shapes, so lids, jaw, and the contours of the hands update
when the user moves the original geometry. Transparent for exterior hits.
"""
from core import *
import re
specs=[
 ('Porcelain','8c4943',.735,r'^Face$',True),
 ('Hands','915049',.714,r'^(Neck|Auricle |Hand • palm)',False),
 ('Chestnut','583330',.456,r'^(Bob • |Fringe • |Temple • |Forelock • |Nape • |Lining [0-9]|Ahoge • |Reverse • )',False),
 ('Silk','8d716a',.643,r'^(Cap • gathered|Collar • pointed|Apron • gathered|Apron • 16|Bib • pin|Sash • hanging|Sash • centre|Sash • folded|Waist • silk|Waist • fan\.|Cuff • starched|Sleeve • apron|Strap • over)',False),
 ('Dress','191729',.768,r'^(Alice band • velvet|Dress • |Sleeve • fitted|Sleeve • puff|Hosiery|Shoe • (sole|vamp)|Heel • (lift|block)|Mary Jane • strap)',False),
 ('Bow','22323d',.572,r'^Spruce • (streamer|wing\.)',False),
 ('Metalwork','71402c',.385,r'( • chased gold|Buckle • frame|Cufflink • surround|Button • seat)',False)]
def line_material(title,tone):
    m=bpy.data.materials.new('Ink • '+title)
    m.use_nodes=True
    nt=m.node_tree
    nodes=nt.nodes;nodes.clear()
    def new(key,x,y):
        n=nodes.new('ShaderNode'+key);n.location=(x,y);return n
    g=new('NewGeometry',-375,264)
    clear=new('BsdfTransparent',-93,-118)
    ink=new('Emission',-93,-270)
    ink.inputs[0].default_value=rgba(tone)
    mix=new('MixShader',148,87)
    nt.links.new(clear.outputs[0],mix.inputs[1]);nt.links.new(ink.outputs[0],mix.inputs[2])
    nt.links.new(g.outputs['Backfacing'],mix.inputs[0])
    nt.links.new(mix.outputs[0],new('OutputMaterial',393,87).inputs[0])
    return m
def install(sc):
    group('INK  |  Render outlines',None)
    multiplier=float(os.getenv('INK_SCALE',1.))
    main=[o for o in bpy.data.collections['AI Maid-san'].all_objects if o.type=='MESH']
    for title,tone,px,pattern,face in specs:
        selected=[o for o in main if re.search(pattern,o.name)]
        if not selected:continue
        mat=line_material(title,tone)
        name='Contour • '+title
        me=bpy.data.meshes.new(name)
        o=place(bpy.data.objects.new(name,me))
        for kind in ['shadow','diffuse','glossy','transmission','volume_scatter']:
            setattr(o,'visible_'+kind,False)
        o.hide_select=True;o.hide_set(True)
        o['Purpose']='Render lines / adjustable, excluded from interchange'
        mod=o.modifiers.new('Ink','NODES');mod.show_viewport=False
        nt=bpy.data.node_groups.new(name,'GeometryNodeTree')
        nt.interface.new_socket(name='Geometry',in_out='OUTPUT',socket_type='NodeSocketGeometry')
        nt.interface.new_socket(name='Geometry',in_out='INPUT',socket_type='NodeSocketGeometry')
        width=nt.interface.new_socket(name='Width (mm)',in_out='INPUT',socket_type='NodeSocketFloat')
        width.default_value=px*1.6*multiplier;width.min_value=.01;width.max_value=4.
        def node(kind,x,y):
            n=nt.nodes.new(kind);n.location=(x,y);return n
        link=nt.links.new
        join=node('GeometryNodeJoinGeometry',-351,229)
        for j,target in enumerate(selected):
            info=node('GeometryNodeObjectInfo',-930,422-j*75)
            info.transform_space='RELATIVE';info.inputs[0].default_value=target
            info.hide=True;info.label=target.name
            link(info.outputs['Geometry'],join.inputs[0])
        geo=join.outputs[0]
        if face:
            choice=node('GeometryNodeMaterialSelection',-375,-66)
            choice.inputs[0].default_value=bpy.data.materials['Porcelain • blush & rose']
            cut=node('GeometryNodeSeparateGeometry',-145,242);cut.domain='FACE'
            link(geo,cut.inputs[0]);link(choice.outputs[0],cut.inputs[1]);geo=cut.outputs[0]
        norm=node('GeometryNodeInputNormal',-75,-148)
        units=node('ShaderNodeMath',-77,-294);units.operation='MULTIPLY';units.inputs[1].default_value=.001
        link(node('NodeGroupInput',-317,-290).outputs['Width (mm)'],units.inputs[0])
        vec=node('ShaderNodeVectorMath',129,-96);vec.operation='SCALE'
        link(norm.outputs[0],vec.inputs[0]);link(units.outputs[0],vec.inputs['Scale'])
        dis=node('GeometryNodeSetPosition',341,241)
        link(geo,dis.inputs['Geometry']);link(vec.outputs[0],dis.inputs['Offset'])
        assign=node('GeometryNodeSetMaterial',558,241);assign.inputs[2].default_value=mat
        link(dis.outputs[0],assign.inputs[0]);link(assign.outputs[0],node('NodeGroupOutput',780,241).inputs[0])
        mod.node_group=nt
    sc.cycles.transparent_max_bounces=28
    bpy.context.view_layer.update()
