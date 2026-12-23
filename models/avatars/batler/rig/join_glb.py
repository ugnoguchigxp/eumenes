"""Attach Blender-exported NLA curves to the corresponding Blender GLB skin."""
from copy import deepcopy
from pathlib import Path
import json,math,struct,sys

skin,animation,ref,destination,mapping=map(Path,sys.argv[1:])
def load_glb(path):
    data=path.read_bytes()
    magic,version,total,json_length,kind=struct.unpack_from('<4sIIII',data)
    assert (magic,version,total,kind)==(b'glTF',2,len(data),0x4e4f534a)
    start=20+json_length
    body_length,body_kind=struct.unpack_from('<II',data,start)
    assert body_kind==0x004e4942 and body_length==len(data)-(start+8)
    return json.loads(data[20:start]),data[start+8:]

mesh,mesh_bin=load_glb(skin)
motion,motion_bin=load_glb(animation)
labels=json.loads(ref.read_text())['motions']
assert not mesh.get('animations') and len(motion['animations'])==len(labels)==10
assert len(mesh['skins'])==1 and len(mesh['skins'][0]['joints'])==68
nodes=mesh['nodes']
lookup={n['name']:i for i,n in enumerate(nodes)}
assert len(nodes)==len(lookup)
offset=len(mesh_bin)
assert offset%4==0
maps={}
def copied_view(i):
    if i not in maps:
        view=deepcopy(motion['bufferViews'][i])
        assert view['buffer']==0 and not view.get('extensions')
        start=view.get('byteOffset',0)
        stop=start+view['byteLength']
        view['byteOffset']=len(buf)
        maps[i]=len(mesh['bufferViews'])
        mesh['bufferViews'].append(view)
        buf.extend(motion_bin[start:stop])
        buf.extend(b'\0'*((-len(buf))%4))
    return maps[i]

buf=bytearray(mesh_bin)
accessors={}
def accessor(i):
    if i not in accessors:
        a=deepcopy(motion['accessors'][i])
        assert not a.get('sparse') and 'bufferView'in a
        a['bufferView']=copied_view(a['bufferView'])
        accessors[i]=len(mesh['accessors'])
        mesh['accessors'].append(a)
    return accessors[i]

def names(doc,node):
    m=doc['meshes'][node['mesh']]
    return m['extras']['targetNames']

clips=[]
for action in motion['animations']:
    current=deepcopy(action)
    for sampler in current['samplers']:
        sampler['input']=accessor(sampler['input'])
        sampler['output']=accessor(sampler['output'])
    for ch in current['channels']:
        target=ch['target']
        original=motion['nodes'][target['node']]
        key=original['name']
        i=lookup[key]
        final=nodes[i]
        if target['path']=='weights':
            assert names(motion,original)==names(mesh,final),(key,names(motion,original),names(mesh,final))
        else:
            assert key.endswith('_JNT') or key=='batler Rig',key
            for attr,default in [('translation',[0,0,0]),('scale',[1,1,1]),('rotation',[0,0,0,1])]:
                u=original.get(attr,default);v=final.get(attr,default)
                if attr=='rotation' and sum(a*b for a,b in zip(u,v))<0:u=[-a for a in u]
                assert all(abs(a-b)<1.e-5 for a,b in zip(u,v)),(key,attr,u,v)
        target['node']=i
    duration=max(mesh['accessors'][item['input']]['max'][0] for item in current['samplers'])
    start=min(mesh['accessors'][item['input']]['min'][0] for item in current['samplers'])
    assert abs(start)<.001,(action['name'],start)
    assert 3.1<=duration<=15.01,(action['name'],duration)
    assert sum(ch['target']['path']=='weights' for ch in current['channels'])>=5
    print(current['name'],round(duration,3),len(current['channels']))
    clips.append(current)
by_name={a['name']:a for a in clips}
mesh['animations']=[by_name[a['clip']]for a in labels]
mesh['buffers'][0]['byteLength']=len(buf)

controls=dict(version=1,focus=[0,1.69,.021],portraitHeight=1.095,follow="Thorax_JNT",motions=labels,inputs=[])
facial=set()
def shape(id,label,key,range,default,weights):
    targets=[]
    for node in nodes:
        if 'mesh' not in node:continue
        shape_names=mesh['meshes'][node['mesh']].get('extras',{}).get('targetNames',[])
        if key in shape_names:
            targets.append(dict(name=node['name'],targetName=key,weights=weights))
            facial.add(node['name'])
    assert targets,key
    controls['inputs'].append(dict(id=id,label=label,range=range,default=default,targets=targets))
shape('ParamEyeLOpen','左目の開き','Blink.L',[0,1],1,[1,0])
shape('ParamEyeROpen','右目の開き','Blink.R',[0,1],1,[1,0])
shape('ParamMouthOpenY','口の開き','Mouth open',[0,1],0,[0,1])
shape('ParamMouthForm','口角','Mouth form',[-1,1],0,[-1,1])
controls['expressionNodes']=sorted(facial|{'Eye_R_JNT','Eye_L_JNT','Brow_R_JNT','Brow_L_JNT'})
mapping.write_text(json.dumps(controls,ensure_ascii=False,indent=2))
raw=json.dumps(mesh,ensure_ascii=False,separators=(',',':')).encode()
raw+=b' '*((-len(raw))%4)
destination.write_bytes(struct.pack('<4sIIII',b'glTF',2,28+len(raw)+len(buf),len(raw),0x4e4f534a)+raw+struct.pack('<II',len(buf),0x004e4942)+buf)
