from facial import *
import eyes,mouth
def build():
    group('01  /  Face • Expressions')
    a=Head()
    borders=shell(a)
    eyes.build(a,borders)
    mouth.build(a,borders[0])
    ob=a.create()
    flush(ob)
    print('Face keys:',[k.name for k in ob.data.shape_keys.key_blocks],flush=True)
    ball('Nose • pinpoint',(-.147,700.526,142.51),(.947,.55,1.062),'shine',n=24,m=14)
    string('Nose • warm tip',[(.14,depth(0,146.5)-.18,146.5,.044),(.33,depth(.33,147.3)-.22,147.3,.289),(.28,depth(.28,148.3)-.21,148.3,.024)],'fold')
    for s in (1,-1):
        for j in range(6):
            x=21.+2.63*j
            pts=[]
            for t in seq(-1,1,7):
                xx=x+.52*t;h=144.-t*1.037+.488*sin(j*.86)
                pts.append((xx*s,depth(xx,h)-.48,h,.052+.056*(1.-t*t)))
            pipe('Cheek • rose '+str(j)+suffix(s),[q[:3] for q in pts],[q[-1] for q in pts],'blush',sides=6)
        for i in range(2):
            x=33.7+i*1.44;h=141.8-.26*i
            ball('Cheek • pearl '+str(i)+suffix(s),(x*s,depth(x,h)-.41,h),.396-.175*i,'shine',n=12,m=8)
    group('01  /  Neck and ears')
    hmesh('Neck',prof([(147,0,762,20,24),(163,0,761,18,22),(179,0,760,17.7,20.3),(191,0,759,17.8,20),(199,0,758,21.5,22.7),(209,0,756,27.5,28.),(216,0,752,26,25),(222,0,750,25,23)],3.),'skin',
        n=64,cf=lambda t,p,row,i:cblend('ffe6d6','c57670',.81*ease(211,170,p[2])+.11*abs(sin(t))))
    for s in (-1,1):
        import auricle; auricle.ear(s)

def flush(ob):
    # Subtle diffuse cheek colour for the shy pose, driven by the native Shy key.
    # Uses no Python callback or externally loaded texture at open/render time.
    m=mats['face'];nt=m.node_tree
    normal=nt.nodes.get('Vertex Color')
    if normal is None:normal=next(n for n in nt.nodes if n.type=='VERTEX_COLOR')
    data=ob.data
    rgb=np.empty(4*len(data.vertices),'f')
    data.color_attributes['Tint'].data.foreach_get('color',rgb)
    rgb=rgb.reshape(-1,4);p=np.empty(3*len(data.vertices),'f')
    data.vertices.foreach_get('co',p)
    pts=(p.reshape(-1,3)+np.array(ob.location))/np.array([S,S,-S])+[0,D0,GROUND]
    x,d,h=pts.T
    w=np.exp(-((h-144.3)/7.3)**2)*np.exp(-(x/38.)**6)
    vals=rgb.copy()
    vals[:,:3]+=((np.array(color('ff948b'))-vals[:,:3])*(w*.637)[:,None])
    attr=data.color_attributes.new(name='Rose',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',vals.ravel())
    node=nt.nodes.new('ShaderNodeVertexColor')
    node.layer_name='Rose';node.location=(-1640,171)
    normal.location=(-1640,449)
    t=nt.nodes.new('ShaderNodeMixRGB');t.location=(-1310,344);t.label='Blush • shy / pout'
    output=normal.outputs['Color']
    downstream=[link.to_socket for link in output.links]
    nt.links.new(output,t.inputs[1]);nt.links.new(node.outputs['Color'],t.inputs[2])
    for socket in downstream:nt.links.new(t.outputs[0],socket)
    curve=t.inputs[0].driver_add('default_value')
    drv=curve.driver;drv.type='SCRIPTED'
    for string in ('Shy','Pout','Angry','Happy'):
        v=drv.variables.new();v.name=string.lower();v.type='SINGLE_PROP'
        target=v.targets[0];target.id_type='KEY';target.id=data.shape_keys
        target.data_path=f'key_blocks["{string}"].value'
    drv.expression='min(1,shy + 0.32*pout + 0.27*angry + 0.14*happy)'
