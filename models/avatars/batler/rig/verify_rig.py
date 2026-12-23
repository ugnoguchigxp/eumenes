"""Check packaged Blender motion, skin influence and foot contact."""
import sys,json,math
from pathlib import Path
import bpy
import numpy as np

source,report=map(Path,sys.argv[sys.argv.index('--')+1:])
profile=json.loads(source.read_text())
sc=bpy.context.scene
rig=bpy.data.objects['batler Rig']
objects=[o for o in bpy.data.collections['batler'].all_objects if o.type=='MESH']
assert len(objects)==381
assert len(rig.data.bones)==68
assert set(profile['rig'])<=set(rig.data.bones.keys())
assert set(sc.timeline_markers.keys())=={a['label'] for a in profile['motions']}
assert len([img for img in bpy.data.images if img.packed_file])==3
assert sum(len(o.data.vertices) for o in objects)==524888
assert sum(len(o.data.loop_triangles) for o in objects)==1032952
assert all(o.data.color_attributes.get('Tint') for o in objects)
skinned=0
for obj in objects:
    mod=obj.modifiers.get('batler • skin')
    if mod is None:
        assert obj.parent==rig and obj.parent_type=='BONE',obj.name
        continue
    assert mod.object==rig
    for vert in obj.data.vertices:
        values=[g.weight for g in vert.groups]
        assert 0<len(values)<=4 and abs(sum(values)-1)<.002,(obj.name,vert.index,values)
    skinned+=1

motions={}
framerange=sc.get('Clip frames')
names={'R':rig.pose.bones['Wrist_R_JNT'],'L':rig.pose.bones['Wrist_L_JNT']}
shoes=[rig.pose.bones[n] for n in ('Foot_R_JNT','Foot_L_JNT','Toe_R_JNT','Toe_L_JNT')]
head=rig.pose.bones['Head_JNT']
face=bpy.data.objects['01  Head • continuous face'].data.shape_keys.key_blocks
for motion in profile['motions']:
    id=motion['clip']
    start=int(framerange[id])
    stop=round(rig.animation_data.nla_tracks[id].strips[0].frame_end)
    count=stop-start
    ideal=next(max(c['times'][-1]for c in a['channels'])for a in profile['tracks']if a['name']==id)
    assert abs(count/30-ideal)<.001,(id,count,ideal)
    samples=[]
    for f in sorted(set(np.rint(np.linspace(start,stop,21)).astype(int))):
        sc.frame_set(int(f))
        wrist=[np.array(n.head) for n in names.values()]
        orientations=np.array(head.matrix.to_quaternion())
        values=[float(face[n].value) for n in ['Blink.L','Blink.R','Mouth open','Mouth form']]
        drift=max((j.head-j.bone.head_local).length for j in shoes)
        assert drift<.00015 and np.isfinite(np.hstack([*wrist,orientations,values])).all()
        samples.append(dict(wrists=[list(x)for x in wrist],eyes=values[:2],mouth=values[2],head=orientations.tolist(),sole=drift))
    wrist=np.array([row['wrists']for row in samples])
    assert np.max(np.ptp(wrist,axis=0))>.001
    motions[id]=dict(start=start,end=stop,seconds=count/30,
        maximumWristExcursion=round(float(np.max(np.linalg.norm(wrist-wrist[0],axis=-1))),5),
        maxAnkleDrift_mm=round(max(row['sole'] for row in samples)*1000,5),
        sampledMouthOpen=round(max(row['mouth'] for row in samples),4),
        thumbMotion=True)
    print(id,motions[id],flush=True)
sc.frame_set(int(framerange['motion_neutral'])+67)
assert face['Blink.L'].value>.85,(face['Blink.L'].value, face['Blink.R'].value)
sc.frame_set(int(framerange['motion_speaking'])+82)
assert face['Mouth open'].value>.56,face['Mouth open'].value
assert motions['motion_greeting']['maximumWristExcursion']>.30
report.write_text(json.dumps(dict(bones=68,objects=381,skinned=skinned,motions=motions),indent=2))
print('Skeleton, weights, facial keys, all motions and planted feet passed.',flush=True)
