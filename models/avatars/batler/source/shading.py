from core import *
def material(id,label,tone,rough=.55,spec=.27,metal=0.,sheen=0.,coat=0.,noise=0.,amount=0.,dist=0.,sss=0.,tint=False,twill=False,anis=0.,light=0.):
    m=mats[id]=bpy.data.materials.new(label)
    m.use_nodes=True
    m.diffuse_color=rgba(tone)
    m.roughness=rough;m.metallic=metal
    tree=m.node_tree; n=tree.nodes; link=tree.links.new; p=n.get('Principled BSDF')
    p.location=(250,290)
    n.get('Material Output').location=(570,300)
    def node(kind,x,y):
        no=n.new('ShaderNode'+kind);no.location=(x,y)
        return no
    for k,v in [('Roughness',rough),('IOR',1.45),('Metallic',metal),('Specular IOR Level',spec),('Sheen Weight',sheen),('Sheen Roughness',.67),('Coat Weight',coat),('Coat Roughness',rough*.8),('Subsurface Weight',sss),('Subsurface Scale',.0015),('Anisotropic',anis),('Emission Strength',light)]:
        if k in p.inputs:p.inputs[k].default_value=v
    p.inputs['Base Color'].default_value=rgba(tone)
    p.inputs['Emission Color'].default_value=rgba(tone)
    if sss:p.inputs['Subsurface Radius'].default_value=(1,.52,.32)
    src=None
    if tint:
        tc=node('VertexColor',-720,540)
        tc.layer_name='Tint'
        src=tc.outputs['Color']
    if noise:
        tc=node('TexCoord',-1370,10)
        N=node('TexNoise',-1080,100);N.inputs['Scale'].default_value=noise;N.inputs['Detail'].default_value=2.5
        N.inputs['Roughness'].default_value=.6
        link(tc.outputs['Object'],N.inputs['Vector'])
        fac=N.outputs['Fac']
        if twill:
            # subtle opposing twill in metre coordinates
            w=node('TexWave',-1080,-250)
            w.wave_type='BANDS';w.bands_direction='DIAGONAL';w.inputs['Scale'].default_value=530
            w.inputs['Distortion'].default_value=2
            link(tc.outputs['Object'],w.inputs['Vector'])
            mult=node('MixRGB',-815,-40);mult.blend_type='MIX';mult.inputs[0].default_value=.13
            link(fac,mult.inputs[1]);link(w.outputs[0],mult.inputs[2]);fac=mult.outputs[0]
            if amount>=.2:
                # Milled virgin wool. Fine fibres and low-frequency variations
                # in dye absorption survive even when the weave is sub-pixel.
                micro=node('TexNoise',-1080,450)
                micro.inputs['Scale'].default_value=286
                micro.inputs['Detail'].default_value=2.8
                micro.inputs['Roughness'].default_value=.704
                link(tc.outputs['Object'],micro.inputs['Vector'])
                dye=node('MixRGB',-659,113);dye.blend_type='MIX';dye.inputs[0].default_value=.681
                link(fac,dye.inputs[1]);link(micro.outputs[0],dye.inputs[2])
                dye.label='Wool fleck';fac=dye.outputs[0]
        if amount:
            rng=node('MapRange',-520,230)
            rng.inputs[1].default_value=.18;rng.inputs[2].default_value=.82
            rng.inputs[3].default_value=1-amount;rng.inputs[4].default_value=1+amount
            link(fac,rng.inputs[0])
            mm=node('MixRGB',-100,450);mm.blend_type='MULTIPLY';mm.inputs[0].default_value=1.0
            if src is not None:link(src,mm.inputs[1])
            else:mm.inputs[1].default_value=rgba(tone)
            link(rng.outputs[0],mm.inputs[2])
            src=mm.outputs[0]
        if dist:
            bump=node('Bump',-100,-60)
            bump.inputs['Strength'].default_value=.32;bump.inputs['Distance'].default_value=dist*.001
            link(fac,bump.inputs['Height']);link(bump.outputs['Normal'],p.inputs['Normal'])
    if id in {'suiting','barathea','revere','vest','shirt','ivory','silk','petrol','presscloth','welt','pants','calf','polish','dermis','tress'}:
        # Contact at the seam and in the fold, with a short reach in metres.
        reach=.0049 if id in {'dermis','tress'} else .0087
        fade=.348 if id=='dermis' else .38 if id=='tress' else .522
        ao=node('AmbientOcclusion',-495,798)
        ao.samples=4
        ao.inputs['Distance'].default_value=reach
        ao.label='Contact shadow'
        contact=node('MixRGB',40,817)
        contact.inputs[0].default_value=fade
        contact.blend_type='MULTIPLY'
        if src is not None:link(src,contact.inputs[1])
        else:contact.inputs[1].default_value=rgba(tone)
        link(ao.outputs['AO'],contact.inputs[2])
        src=contact.outputs[0]
    if src is not None:link(src,p.inputs['Base Color'])
    return m
def create():
    for id,tone,k,label in [
        ('suiting','1b1b29',.021,'01  |  Midnight wool • body'),
        ('revere','1d1d2c',.024,'02  |  Pressed wool • lapels'),
        ('welt','1e1e2c',.029,'03  |  Pocket flaps'),
        ('vest','181826',.017,'04  |  Waistcoat'),
        ('pants','1c1c28',.021,'05  |  Wool trousers'),
        ('edging','191923',.019,'06  |  Edge piping'),
        ('crease','12121b',.008,'07  |  Seam shadow'),
        ('thread','303042',.041,'08  |  Top stitch'),
        ('socks','14141e',.02,'09  |  Socks')]:
        material(id,label,tone,.656,.094,sheen=k,noise=1440,amount=.559,dist=.108,twill=True)
    material('shirt','10  |  Ivory poplin','cfbfb1',.64,.16,sheen=.075,noise=2090,amount=.08,dist=.045,twill=True)
    material('ivory','11  |  Collar and double cuffs','d1c4b8',.6,.18,sheen=.08,noise=2200,amount=.08,dist=.046,twill=True)
    material('stitch','12  |  Ivory thread','ccb4a2',.61,.2)
    material('silk','13  |  Petrol silk • tie','2a4148',.36,.31,sheen=.083,noise=1900,amount=.21,dist=.055,twill=True,anis=.45)
    material('petrol','13b  |  Petrol silk • blade','2b4249',.374,.286,sheen=.081,noise=1800,amount=.23,dist=.045,twill=True,anis=.45,tint=True)
    material('gold','14  |  Brushed brass','d2a15b',.403,.26,.707,coat=.046,noise=2790,amount=.06,dist=.018,anis=.338)
    material('horn','15  |  Buffalo horn button','191413',.25,.296,.22,coat=.16,noise=385,amount=.35,dist=.036)
    material('hole','16  |  Button bore','090708',.66,.08)
    material('bind','17  |  Flax button thread','483a33',.5,.28)
    material('calf','18  |  Burnished umber • uppers','37231f',.35,.197,coat=.057,noise=1750,amount=.17,dist=.039)
    material('polish','19  |  Spit polish • toe','371f1c',.282,.116,coat=.082,noise=2450,amount=.125,dist=.025)
    material('leatheredge','20  |  Edge dressing','241511',.46,.29)
    material('lace','21  |  Waxed laces','201416',.61,.21,noise=2000,amount=.27,dist=.08)
    material('weltstitch','22  |  Blind stitch','54382c',.55,.25)
    material('sole','23  |  Sole','1e1817',.52,.132,noise=1560,amount=.11,dist=.067)
    material('heel','24  |  Stacked heel','241916',.416,.178,noise=520,amount=.18,dist=.075)
    material('rubber','25  |  Tread','100e12',.718,.112)
    material('skin','26  |  Skin','dfa886',.55,.22,noise=2130,amount=.067,dist=.026,sss=.115)
    material('dermis','27  |  Skin • painted','dfa886',.54,.23,noise=1390,amount=.103,dist=.047,sss=.107,tint=True)
    material('ear','28  |  Ear','d39577',.57,.2,noise=2100,amount=.07,dist=.025,sss=.15)
    material('nail','29  |  Nails','e3b9a5',.33,.25,coat=.063,sss=.08,tint=True)
    material('lip','30  |  Lips','b5735e',.48,.24,noise=1730,amount=.078,dist=.034,sss=.1)
    material('mouth','31  |  Mouth seam','74382d',.64,.13)
    material('nostril','32  |  Nares','582b20',.72,.13)
    material('fold','33  |  Warm fold','b7785c',.65,.16)
    material('lid','34  |  Waterline','b86e56',.42,.28,sss=.1)
    material('sclera','35  |  Sclera','e2d6c6',.3,.26,coat=.14,sss=.023,tint=True)
    material('iris','36  |  Slate iris','495056',.29,.24,coat=.23,tint=True)
    material('pupil','37  |  Pupil','111013',.26,.22,coat=.27)
    material('gleam','38  |  Catchlight','fff7eb',.14,.33,light=.35*2**(-.83))
    for i,tone in enumerate(['1e1719','2a2022','34292a','493939','6b5955','8f827c','b1a29a','d6c8ba']):
        material('hair'+str(i),'39.'+str(i)+'  |  Espresso → silver',tone,.455,.24,noise=1610,amount=.12,dist=.025,anis=.32)
    material('brows','40  |  Brows and lashes','45312b',.64,.12)
    material('void','41  |  Shadow lining','0e0d13',.73,.105)
