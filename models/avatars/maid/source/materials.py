"""Painted shading with a small grazing-angle line, short contact shadows and layered textiles."""
from core import *
def paint(key,label,tone,weight=.55,rough=.57,spec=.18,metal=0,coat=0.,rim=.26,reach=.006,ao=.32,fabric=0.,sheen=0.,lit=1.,ink=.085):
    m=mats[key]=bpy.data.materials.new(label)
    m.use_nodes=True
    m.diffuse_color=rgba(tone)
    m.roughness=rough;m.metallic=metal
    nt=m.node_tree;nodes=nt.nodes;nodes.clear()
    def new(t,x,y,label=''):
        v=nodes.new('ShaderNode'+t);v.location=(x,y);v.label=label
        return v
    def link(a,b):nt.links.new(a,b)
    def wire(x,s):
        if hasattr(x,'is_output'):link(x,s)
        else:s.default_value=x
    def op(code,a,b,x,y):
        v=new('Math',x,y);v.operation=code;wire(a,v.inputs[0]);wire(b,v.inputs[1])
        return v.outputs[0]
    def scale_color(s,fac,k,x,y,title):
        v=new('MixRGB',x,y,title);v.blend_type='MULTIPLY';v.inputs[0].default_value=k
        wire(s,v.inputs[1]);wire(fac,v.inputs[2])
        return v.outputs[0]
    vertex=new('VertexColor',-1230,355,'Painted colours')
    vertex.layer_name='Tint';t=vertex.outputs[0]
    if key in ('ecru','ivory','taffeta','stitch','seam','pearl'):
        # Preserve the tonal range of warm whites in the studio.
        k={'ecru':.697,'ivory':.707,'taffeta':.678,'seam':.752,'stitch':.741,'pearl':.717}[key]
        t=scale_color(t,(k,k,k*1.037,1),1,-923,371,'Warm linen calibration')
    if key in ('skin','nail'):
        t=scale_color(t,(.762,.713,.722,1),1,-920,360,'Porcelain value')
    if fabric>0:
        coord=new('TexCoord',-1570,35)
        noise=new('TexNoise',-1270,-120,'Fine weave')
        link(coord.outputs['Object'],noise.inputs['Vector']);noise.inputs['Scale'].default_value=2100
        noise.inputs['Detail'].default_value=2
        twill=new('TexWave',-1260,-490,'Twill')
        twill.wave_type='BANDS';twill.bands_direction='DIAGONAL';twill.inputs['Scale'].default_value=745
        twill.inputs['Distortion'].default_value=.5
        link(coord.outputs['Object'],twill.inputs['Vector'])
        blend=new('MixRGB',-985,-120)
        blend.inputs[0].default_value=.34
        link(noise.outputs[0],blend.inputs[1]);link(twill.outputs[0],blend.inputs[2])
        t=scale_color(t,op('MULTIPLY',blend.outputs[0],2.,-765,-70),fabric,-559,146,'Weave modulation')
        bump=new('Bump',-335,-262)
        bump.inputs['Strength'].default_value=.18;bump.inputs['Distance'].default_value=.000062
        link(blend.outputs[0],bump.inputs['Height'])
    if reach and ao:
        v=new('AmbientOcclusion',-716,642,'Contact');v.samples=4;v.inputs['Distance'].default_value=reach
        t=scale_color(t,v.outputs['AO'],ao,-312,368,'Tucks and intersections')
    if rim:
        g=new('NewGeometry',-1204,1040)
        dot=new('VectorMath',-959,1036,'Incidence');dot.operation='DOT_PRODUCT'
        link(g.outputs['Normal'],dot.inputs[0]);link(g.outputs['Incoming'],dot.inputs[1])
        mp=new('MapRange',-709,1020,'Soft contour');mp.interpolation_type='SMOOTHSTEP'
        link(dot.outputs['Value'],mp.inputs[0]);mp.inputs[1].default_value=0.
        mp.inputs[2].default_value=ink;mp.inputs[3].default_value=0.;mp.inputs[4].default_value=1.
        t=scale_color(t,mp.outputs[0],rim,-61,517,'Grazing tone')
    p=new('BsdfPrincipled',278,168,'Studio light')
    for k,v in [('Roughness',rough),('IOR',1.46),('Metallic',metal),('Specular IOR Level',spec),('Sheen Weight',sheen),('Sheen Roughness',.67),('Coat Weight',coat),('Coat Roughness',rough*.7)]:
        p.inputs[k].default_value=v
    link(t,p.inputs['Base Color'])
    if fabric:link(bump.outputs['Normal'],p.inputs['Normal'])
    emiss=new('Emission',309,550,'Local colour')
    link(t,emiss.inputs[0]);emiss.inputs[1].default_value=lit
    mx=new('MixShader',678,477,'Illustrated fill')
    mx.inputs[0].default_value=weight;link(emiss.outputs[0],mx.inputs[1]);link(p.outputs[0],mx.inputs[2])
    if key=='patent':
        # Shape the grazing response so the leather still reads as deep indigo
        # under the long, pale softboxes used to reveal the seams.
        angle=new('LayerWeight',241,-225,'Patent edge')
        response=new('MapRange',476,-194,'Retain the dark edging')
        response.interpolation_type='SMOOTHSTEP'
        link(angle.outputs['Facing'],response.inputs[0])
        for idx,val in enumerate((.34,.92,weight,.174)):response.inputs[idx+1].default_value=val
        link(response.outputs[0],mx.inputs[0])
    out=new('OutputMaterial',910,470);link(mx.outputs[0],out.inputs['Surface'])
    return m

def create():
    paint('face','Porcelain • blush & rose','ffe6dc',.184,.65,.115,rim=.58,reach=.005,ao=.215,ink=.17)
    paint('skin','Porcelain • skin','ffe4d8',.335,.62,.185,rim=.49,reach=.005,ao=.28,ink=.146)
    paint('ear','Ear • coral','f4b19d',.29,.66,.14)
    paint('fold','Warm skin crease','cb7768',.19,rim=.12)
    paint('nail','Blush lacquer','ffd4c8',.34,.29,.26,coat=.2)
    paint('brow','Brows • chestnut','78463b',.154,rim=.16)
    paint('lash','Lashes • sepia','371b21',.126,spec=.08,rim=.15,ao=.12)
    paint('lashlow','Lower lash • dusk','824336',.18,spec=.086)
    paint('eye','Sclera • gradient','fffdfc',.09,spec=.10,rim=.19,ao=.135)
    paint('iris','Iris • hand-coloured sapphire','72a6f6',.066,.28,.36,ao=.068,rim=.1)
    paint('shine','Pearl lights','ffffff',.004,.22,.24,lit=1.54,rim=0,ao=0)
    paint('aqua','Eyes • rimlight','bcecff',.04,.235,.34,lit=1.08,rim=.04,ao=.05)
    paint('tear','Inner corner','ec968f',.2)
    paint('blush','Blush • feather','f7a69f',.15,rim=.15,ao=.05)
    paint('lip','Lip • soft vermilion','d17876',.165,ao=.11,rim=.105)
    paint('mouth','Oral cavity • wine','8b383b',.108,rim=.12,ao=.16)
    paint('lipline','Lip edge • muted rosewood','8c403a',.097,rim=.15,ao=.1)
    paint('tongue','Tongue • coral','ff9c9d',.092,rim=.13,ao=.08)
    paint('tooth','Enamel • ivory','fffaf5',.094,rim=.06,ao=.086)
    paint('hair','Milk tea • chestnut','bf8d80',.365,.49,.138,coat=.009,rim=.75,reach=.0087,ao=.64,ink=.22)
    paint('under','Bob • interior','874e52',.389,.526,.108,rim=.63,reach=.008,ao=.43,ink=.18)
    paint('rose','Bob • pink lining','f996a4',.359,.45,.2,rim=.49,ao=.3,ink=.17)
    paint('edge','Hair • contour','613a35',.29,.513,.082,rim=.24,ao=.26)
    paint('honey','Hair • milk glints','efb9a1',.278,.44,.19,rim=.19,ao=.15)
    paint('silk','Hair • rose gold','d79f89',.364,.41,.205,rim=.30,ao=.21)
    paint('navy','Dress • midnight blue','33324e',.496,.712,.047,rim=.56,reach=.012,ao=.43,fabric=.082,sheen=.002,ink=.17)
    paint('navy2','Dress • deep piping','242338',.53,.606,.14,rim=.44,reach=.008,ao=.34,fabric=.058)
    paint('velvet','Velvet • alice band','25253d',.498,.615,.135,rim=.50,reach=.008,ao=.33,sheen=.016,ink=.20)
    paint('tape','Satin • peach pink bias','fa91b4',.357,.459,.185,rim=.41,ao=.32,fabric=.044)
    paint('ecru','Apron • vanilla cotton','f6e8de',.352,.641,.152,rim=.48,reach=.011,ao=.384,fabric=.053,sheen=.023,ink=.158)
    paint('ivory','Ivory • fine batiste','fcf2ea',.347,.614,.17,rim=.40,reach=.008,ao=.324,fabric=.044,ink=.161)
    paint('taffeta','Sash • champagne taffeta','f4e5de',.392,.47,.225,rim=.48,ao=.37,fabric=.041,ink=.16)
    paint('stitch','Ecru • hemstitch','f8e2d4',.481,.572,.132,rim=.26,ao=.19)
    paint('seam','Ecru • shadow piping','cfae9e',.371,.63,.115,rim=.4,ao=.28)
    paint('ribbon','Bow • blue spruce','46707a',.56,.454,.206,rim=.56,ao=.403,fabric=.065,ink=.178)
    paint('rimteal','Bow • binding','2c4654',.48,.46,.22,rim=.30,ao=.32)
    paint('gold','Gold • vermeil','efb455',.756,.266,.429,.68,.15,rim=.32,reach=.003,ao=.216)
    paint('gilt','Gold • burnished','a86630',.737,.382,.32,.65,.079,rim=.42,reach=.004,ao=.26)
    paint('ruby','Pin • raspberry tourmaline','ec4172',.482,.201,.427,.263,.22,rim=.394,reach=.003,ao=.225)
    paint('pearl','Buttons • mother of pearl','f8e7d7',.47,.263,.33,.126,.163,rim=.38,reach=.003,ao=.198)
    paint('hose','Stockings • aubergine','44394e',.538,.675,.13,rim=.501,reach=.015,ao=.39,fabric=.056,sheen=.016,ink=.172)
    paint('patent','Shoes • polished ink','242337',.541,.154,.208,.093,.116,rim=.426,reach=.005,ao=.366,ink=.153)
    paint('calf','Shoes • calfskin','292737',.645,.364,.184,.023,.057,rim=.454,reach=.005,ao=.338)
    paint('sole','Shoes • stacked outsole','1d1b27',.53,.523,.115,rim=.383,reach=.004,ao=.353)
    paint('heel','Shoes • satin heel','292636',.621,.377,.183,rim=.508,ao=.28)
    paint('welt','Shoes • edge','444058',.638,.39,.244,rim=.422,ao=.284)
    paint('ink','Boot • interior','100f1a',.4,rim=.46,ao=.31)

def ensure_tints():
    for ob in parts:
        if ob.type!='MESH':continue
        data=ob.data
        ca=data.color_attributes
        tint=ca.get('Tint')
        if not tint:
            tint=ca.new(name='Tint',type='BYTE_COLOR',domain='POINT')
            tint.data.foreach_set('color',np.tile(np.array(data.materials[0].diffuse_color,dtype='f'),len(data.vertices)))
        ca.active_color_index=ca.render_color_index=ca.find('Tint')
