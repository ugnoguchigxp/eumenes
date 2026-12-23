"""Create short expression previews on the real Face morphs, without a scene rig.
Run against a temporary GLB exported by interchange.py before bun run glb:pack.
"""
import json,struct,sys,math
from pathlib import Path
S=Path(__file__).resolve().parent
names=json.loads((S/'captions.json').read_text())
def read(p):
    b=p.read_bytes()
    magic,version,total,nj,c=struct.unpack_from('<4sIII4s',b)
    assert magic==b'glTF' and version==2 and total==len(b) and c==b'JSON'
    g=json.loads(b[20:20+nj])
    m,t=struct.unpack_from('<I4s',b,20+nj)
    assert not g.get('animations') and t==b'BIN\0' and m==len(b)-28-nj and len(g['buffers'])==1
    return g,bytearray(b[28+nj:])
def write(g,bin,path):
    g['buffers'][0]['byteLength']=len(bin)
    data=json.dumps(g,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
    data+=b' '*((-len(data))%4)
    with path.open('wb') as f:
        f.write(struct.pack('<4sIII4s',b'glTF',2,28+len(bin)+len(data),len(data),b'JSON'))
        f.write(data);f.write(struct.pack('<I4s',len(bin),b'BIN\0'));f.write(bin)
def build(source,target,mapping):
    g,b=read(source)
    idx,= [i for i,n in enumerate(g['nodes']) if n.get('name')=='Face']
    mesh=g['meshes'][g['nodes'][idx]['mesh']]
    keys=mesh['extras']['targetNames']
    assert keys==list(names)[1:] and all(len(p['targets'])==len(keys) for p in mesh['primitives'])
    g['animations']=[]
    from web_paint import paint
    paint(g,b,idx,keys)
    def floats(values):
        raw=struct.pack('<%df'%len(values),*values)
        views=g['bufferViews'];acc=g['accessors']
        assert len(b)%4==0
        views.append(dict(buffer=0,byteOffset=len(b),byteLength=len(raw)));b.extend(raw)
        acc.append(dict(bufferView=len(views)-1,componentType=5126,type='SCALAR',count=len(values),
                        min=[min(values)],max=[max(values)]))
        return len(acc)-1
    # The face crop in animation mode is 21.5 percent of portraitHeight.
    profile=dict(version=1,focus=[0,1.418,.083],portraitHeight=.988,expressionNodes=['Face'],inputs=[],motions=[])
    for key in keys:
        is_eye=key in ('Blink.L','Blink.R')
        id='ParamEye'+key[-1]+'Open' if is_eye else ('ParamMouthOpenY' if key=='Talk' else ('Vowel'+key if len(key)==1 else 'Face'+key))
        item=dict(name='Face',targetName=key)
        if is_eye:item['weights']=[1,0]
        label=('左' if key.endswith('L') else '右')+'目の開き' if is_eye else ('口の開き' if key=='Talk' else names[key])
        profile['inputs'].append(dict(id=id,label=label,range=[0,1],default=int(is_eye),targets=[item]))
    def clip(key,k,label,samples,group='motion'):
        name=group+'_'+k;ts=[];values=[]
        for t,wt in samples:
            assert not ts or t>ts[-1]
            assert sum(wt.values())<=1.00001 and all(0<=v<=1 for v in wt.values())
            ts.append(t);values.extend([wt.get(x,0) for x in keys])
        sf=dict(input=floats(ts),interpolation='LINEAR',output=floats(values))
        g['animations'].append(dict(name=name,channels=[dict(sampler=0,target=dict(node=idx,path='weights'))],samplers=[sf]))
        profile['motions'].append(dict(group=group,key=k,label=label,clip=name))
    # A resting stance with an occasional blink. No body transforms are authored.
    clip('Basis','neutral','基本',[(0,{}),(2.1,{}),(2.16,{'Blink':.72}),(2.21,{'Blink':1}),(2.27,{'Blink':.88}),(2.345,{'Blink':.21}),(2.405,{}),(4.5,{})])
    clip('Talk','speaking','会話',[(0,{}),(.1,{'Talk':.45}),(.21,{'Talk':1}),(.3,{'Talk':.69}),(.41,{'Talk':.23}),(.54,{'Talk':.79}),(.75,{}),(.92,{}),(1.12,{'Talk':.85}),(1.22,{'Talk':.48}),(1.35,{'Talk':.96}),(1.54,{}),(1.9,{})])
    for key in keys[1:]:
        mode='emotion' if keys.index(key)<keys.index('Blink.L') else 'motion'
        leading,hold,release=.32,1.32,.36
        if key in ('Surprise','Astonished'):leading=.175
        if key.startswith('Blink'):leading,hold,release=.127,.45,.18
        if len(key)==1:leading,hold,release=.141,.77,.16
        samples=[]
        for i in range(7):
            v=.5-.5*math.cos(math.pi*i/6)
            samples.append((leading*i/6,{key:v}))
        for i in range(7):
            v=.5+.5*math.cos(math.pi*i/6)
            samples.append((leading+hold+release*i/6,{key:v}))
        samples.append((leading+hold+release+.26,{}))
        clip(key,key.replace('.','_').lower(),names[key],samples,mode)
    write(g,b,target)
    mapping.write_text(json.dumps(profile,indent=2,ensure_ascii=False)+'\n')
    print(len(profile['inputs']),'expression inputs /',len(profile['motions']),'clips')
if __name__=='__main__':
    src,dest,cfg=map(lambda s:Path(s).resolve(),sys.argv[1:4])
    assert src!=dest and src!=cfg and dest!=cfg
    build(src,dest,cfg)
