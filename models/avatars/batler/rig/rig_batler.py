"""Fit Midnight r46's hierarchy and motion to the batler light mesh in Blender."""
import sys
import json
import math
from math import radians, pi, sin, cos, sqrt
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

source_json, anatomy, destination = map(Path, sys.argv[sys.argv.index('--')+1:])
sys.path.insert(0, str(anatomy.resolve()))
from core import S, world, px
from hands import digits, side as palm_side, spec as finger_specs
from physiognomy import CX, EYE_C, EYE_H, EYE_Y, INNER, OUTER, lids, cornea, smile, face_y

source = json.loads(source_json.read_text())
scene = bpy.context.scene
parts = bpy.data.collections["batler"]
body = bpy.data.objects["batler"]
assert scene.name == "batler" and body.type == 'EMPTY'
assert len([ob for ob in parts.all_objects if ob.type == 'MESH']) == 381
assert not any(o.type == 'ARMATURE' for o in parts.all_objects)
rigdata = bpy.data.armatures.new("batler • skeleton")
rig = bpy.data.objects.new("batler Rig", rigdata)
parts.objects.link(rig)
rig.parent = body
rig.show_in_front = True
rigdata.display_type = 'STICK'
fps = 30
scene.render.fps = fps
SCENE_AXIS = Quaternion((1,0,0), pi/2)
IDENTITY = Quaternion()
def name(base, side=''):
    return f"{base}{'_' + side if side else ''}_JNT"

def clamp_smooth(lo, hi, values):
    u = np.clip((values-lo)/(hi-lo), 0, 1)
    return u*u*(3-2*u)

def rotation(axis, angle):
    return Quaternion(axis, radians(angle))

def source_quaternion(values):
    x, y, z, w = values
    return Quaternion((w,x,y,z)).normalized()

drawing = {}
ends = {}
parents = {}
categories = {}
def joint(base, point, parent=None, side='', end=None, category='Body', parent_side=None):
    id = name(base, side)
    drawing[id] = point
    parents[id] = name(parent, side if parent_side is None else parent_side) if parent else None
    ends[id] = end
    categories[id] = category
    return id

joint("Root", (0,1055,465), end=(0,1055,422))
joint("Waist", (0,1058,382), "Root")
joint("Spine", (0,1056,332), "Waist")
joint("Thorax", (0,1060,257), "Spine")
joint("Chest", (0,1073,197), "Thorax")
joint("Neck", (.46,1070,142), "Chest")
joint("Head", (.46,1067,108), "Neck", end=(.46,1067,41))
joint("Fringe", (-8,1026,37), "Head", end=(-25,1019,55), category='Face and accessories')
joint("Tie", (.5,1008,170), "Chest", end=(.5,992,234), category='Face and accessories')
joint("Hem", (0,1058,388), "Waist", end=(0,1059,467), category='Face and accessories')
digit_names = ('Index','Middle','Ring','Pinky','Thumb')
digit_knuckles = [(498,521.9,536),(499,524.95,539.23),(498,523,536.79),
                  (495,517.78,527.8),(476,490,503.33)]
for side, sign in [('L',1),('R',-1)]:
    shoulder = (sign*42,1071,179)
    arm = (sign*93,1077,195)
    elbow = (sign*116,1077,317)
    wrist = palm_side(sign,(153,1040,450))
    joint("Shoulder", shoulder,"Chest",side,end=arm, category='Arms',parent_side='')
    joint("UpperArm", arm,"Shoulder",side,end=elbow,category='Arms')
    joint("Forearm", elbow,"UpperArm",side,end=wrist,category='Arms')
    def lerp_point(a,b,t):
        return tuple(Vector(a).lerp(Vector(b),t))
    joint("ForearmRoll",lerp_point(elbow,wrist,.43),"Forearm",side,
          end=lerp_point(elbow,wrist,.73),category='Arms')
    joint("CuffRoll",lerp_point(elbow,wrist,.74),"ForearmRoll",side,end=wrist,category='Arms')
    joint("Wrist",wrist,"CuffRoll",side,end=palm_side(sign,(164,1029,497)),category='Hands')
    joint("ElbowFold",elbow,"UpperArm",side,end=lerp_point(elbow,wrist,.31),category='Arms')
    joint("Scapula",(sign*75,1092,189),"Shoulder",side,end=(sign*86,1097,216),category='Arms')
    for i,digit in enumerate(digit_names):
        chain = ['Base','Middle','Tip']
        heights = (*digit_knuckles[i],digits[i][-1][0] + 0.2)
        points = [palm_side(sign,(*finger_specs[i](height)[:2],height)) for height in heights]
        for j, suffix in enumerate(chain):
            joint(digit+suffix,points[j],digit+chain[j-1] if j else 'Wrist',side,end=points[j+1],category='Hands')
    hip = (sign*43,1059,440)
    knee = (sign*50,1055,682)
    ankle = (sign*52,1058,907)
    toe = (sign*61,990,947)
    joint("Thigh", hip,"Root",side,end=knee,category='Legs',parent_side='')
    joint("Shin", knee,"Thigh",side,end=ankle,category='Legs')
    joint("Foot", ankle,"Shin",side,end=toe,category='Legs')
    joint("Toe", toe,"Foot",side,end=(sign*66,960,951),category='Legs')
    joint("Eye",(CX+sign*(EYE_C-.37),EYE_Y,EYE_H),"Head",side,
          end=(CX+sign*(EYE_C-.37),EYE_Y-14,EYE_H),category='Face and accessories',parent_side='')
    joint("Brow",(CX+sign*15.5,1021,70),"Head",side,
          end=(CX+sign*15.5,1021,61),category='Face and accessories',parent_side='')

assert set(source['rig']) <= set(drawing)
for ob in bpy.context.selected_objects: ob.select_set(False)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for id,point in drawing.items():
    bone = rigdata.edit_bones.new(id)
    bone.head = world(point)
    if ends[id]:
        tail = ends[id]
    else:
        tail = next(drawing[k] for k in drawing if parents[k] == id and 'Hem' not in k)
    bone.tail = world(tail)
    if parents[id]:
        bone.parent = rigdata.edit_bones[parents[id]]
    if abs((bone.tail-bone.head).normalized().dot(Vector((0,-1,0)))) < .91:
        bone.align_roll(Vector((0,-1,0)))
bpy.ops.object.mode_set(mode='OBJECT')
for id,category in categories.items():
    collection = rigdata.collections.get(category) or rigdata.collections.new(category)
    collection.assign(rigdata.bones[id])
    rig.pose.bones[id].rotation_mode = 'QUATERNION'
rigdata.collections.active = rigdata.collections['Body']

rest = {b.name:b.matrix_local.copy() for b in rigdata.bones}
bq = {key:mat.to_quaternion() for key,mat in rest.items()}
pw = {key:Vector(world(pt)) for key,pt in drawing.items()}
def coordinates(obj):
    buf = np.zeros((len(obj.data.vertices),3), dtype=np.float32)
    obj.data.vertices.foreach_get('co',buf.ravel())
    return buf @ np.array(obj.matrix_world.to_3x3()).T + np.array(obj.matrix_world.translation)

def drawing_coords(obj):
    x,y,z = coordinates(obj).T
    return x/S, y/S+1055, 963.4-z/S

def attach(obj, id):
    matrix = obj.matrix_world.copy()
    obj.parent = rig
    obj.parent_type = 'BONE'
    obj.parent_bone = id
    obj.matrix_world = matrix

def skin(obj, weights):
    size = len(obj.data.vertices)
    entries = list(weights)
    influence = np.stack([np.broadcast_to(weights[n], (size,)) for n in entries], axis=-1)
    if len(entries)>4:
        to_drop = np.argsort(influence,axis=-1)[:,:-4]
        np.put_along_axis(influence,to_drop,0,axis=-1)
    influence[influence < .0015] = 0
    totals = influence.sum(axis=1)
    assert np.all(totals > 0), obj.name
    influence /= totals[:,None]
    for id,column in zip(entries,influence.T):
        indices = np.flatnonzero(column)
        if not len(indices): continue
        group = obj.vertex_groups.new(name=id)
        values = np.rint(column[indices]*4096).astype(np.int32)
        for value in np.unique(values):
            if value:
                group.add(indices[values==value].tolist(),value/4096,'REPLACE')
    modifier = obj.modifiers.new("batler • skin",'ARMATURE')
    modifier.object = rig
    # Linear skinning matches the browser. Middle joints distribute the folds.
    modifier.use_deform_preserve_volume = False

def sleeves(obj,s,x,h):
    x = np.abs(x)
    arm = clamp_smooth(166,238,h)
    # The cap on the outside follows the upper arm, blending into the sewn edge.
    arm = np.maximum(arm,.65*clamp_smooth(77,112,x)*clamp_smooth(170,196,h))
    blend = clamp_smooth(282,356,h)
    fold = .84*4*blend*(1-blend)
    fore = np.maximum(0,blend-.5*fold)
    up = np.maximum(0,1-blend-.5*fold)
    roll1 = clamp_smooth(342,408,h)
    roll2 = clamp_smooth(407,443,h)
    return {name('Shoulder',s):1-arm,name('UpperArm',s):arm*up,
            name('ElbowFold',s):arm*fold,name('Forearm',s):arm*fore*(1-roll1),
            name('ForearmRoll',s):arm*fore*roll1*(1-roll2),name('CuffRoll',s):arm*fore*roll1*roll2}

def torso(layer,x,y,h):
    # Both garment layers share the same height-based spine interpolation.
    pelvis = clamp_smooth(345,406,h)
    waist = clamp_smooth(295,378,h)
    spine = clamp_smooth(236,318,h)
    thorax = clamp_smooth(176,253,h)
    remaining = np.ones_like(h)
    weights = {}
    if layer == 3:
        edge = clamp_smooth(58,100,np.abs(x))*clamp_smooth(255,196,h)*clamp_smooth(144,171,h)
        for s,sign in [('L',1),('R',-1)]:
            factor = edge*(x*sign>0)
            weights[name('Shoulder',s)] = .62*factor
            weights[name('Scapula',s)] = .29*factor*clamp_smooth(1056,1080,y)
            remaining -= weights[name('Shoulder',s)]+weights[name('Scapula',s)]
    hem = pelvis*clamp_smooth(390,465,h)*(0.62 if layer==3 else 0.11)
    weights[name('Hem')] = hem*remaining
    weights[name('Waist')] = (waist-hem)*remaining
    weights[name('Spine')] = np.clip(spine-waist,0,1)*remaining
    weights[name('Thorax')] = np.clip(thorax-spine,0,1)*remaining
    weights[name('Chest')] = (1-thorax)*remaining
    return weights

def tie_weights(x,y,h):
    # The bottom tip stays under the waistcoat while the visible silk moves.
    f = .24*clamp_smooth(170,190,h)*clamp_smooth(233,211,h)
    weights = {key:value*(1-f) for key,value in torso(4,x,y,h).items()}
    weights[name('Tie')] = f
    return weights

def pants(x,h):
    hips = clamp_smooth(416,525,h)
    shin = clamp_smooth(647,724,h)
    ankle = .78*clamp_smooth(863,919,h)
    left = clamp_smooth(-9,9,x)
    weights = {name('Root'):1-hips}
    for s,m in [('L',left),('R',1-left)]:
        weights[name('Thigh',s)] = hips*m*(1-shin)
        weights[name('Shin',s)] = hips*m*shin*(1-ankle)
        weights[name('Foot',s)] = hips*m*shin*ankle
    return weights

def hand_weights(s,x,y,h):
    points = np.array([x,y,h]).T
    distances = []
    for i,digit in enumerate(digit_names):
        ids = [name(digit+suffix,s) for suffix in ('Base','Middle','Tip')]
        chain = np.array([drawing[k] for k in ids]+[ends[ids[-1]]])
        errors = []
        for a,b in zip(chain[:-1],chain[1:]):
            v = b-a
            t = np.clip((points-a)@v/(v@v),0,1)
            errors.append(np.linalg.norm(points-(a+t[:,None]*v),axis=-1))
        distance = np.min(errors,axis=0)
        # The thumb portal branches off along the inside of the palm.
        if i == 4:
            sign = 1 if s=='L' else -1
            distance += 11*clamp_smooth(147,161,x*sign)
        distances.append(distance)
    nearest = np.argmin(distances,axis=0)
    weights = {}
    for i,digit in enumerate(digit_names):
        idx = nearest==i
        ids = [name(digit+suffix,s) for suffix in ('Base','Middle','Tip')]
        levels = [drawing[n][2] for n in ids]
        base = clamp_smooth(levels[0]-4,levels[0]+7,h)*idx
        a = clamp_smooth(levels[1]-5.7,levels[1]+5.7,h)
        b = clamp_smooth(levels[2]-4.1,levels[2]+4.1,h)
        weights[ids[0]] = base*(1-a)
        weights[ids[1]] = base*a*(1-b)
        weights[ids[2]] = base*a*b
    flex = sum(weights.values())
    forearm = 1-clamp_smooth(438,461,h)
    weights[name('CuffRoll',s)] = (1-flex)*forearm
    weights[name('Wrist',s)] = (1-flex)*(1-forearm)
    return weights

faces = {}
for collection in parts.children:
    layer = int(collection.name[:2])
    for obj in list(collection.all_objects):
        if obj.type != 'MESH': continue
        x,y,h = drawing_coords(obj)
        s = obj.name[-1] if obj.name.endswith(('.L','.R')) else ('L' if x.mean()>=0 else 'R')
        if layer == 1:
            if 'Neck •' in obj.name:
                head = clamp_smooth(140,111,h)
                chest = clamp_smooth(144,167,h)
                skin(obj,{name('Head'):head,name('Neck'):(1-head)*(1-chest),name('Chest'):chest})
            elif any(tag in obj.name for tag in ('Globe','Iris •','Studio glint')):
                attach(obj,name('Eye',s))
            elif any(tag in obj.name for tag in ('Brow arch','Eyebrow hairs')):
                attach(obj,name('Brow',s))
            else:
                attach(obj,name('Head'))
            faces[obj.name] = obj
        elif layer == 2:
            if 'Finishing strokes' in obj.name or 'Frontal • brushed peak' in obj.name:
                f = .72*clamp_smooth(48,19,h)*clamp_smooth(1049,1025,y)
                skin(obj,{name('Fringe'):f,name('Head'):1-f})
            else:
                attach(obj,name('Head'))
        elif layer == 3 or layer == 4:
            if layer==4 and any(tag in obj.name for tag in ('blade','Gold tie','Slide •')):
                skin(obj,tie_weights(x,y,h))
            else:
                skin(obj,torso(layer,x,y,h))
        elif layer == 5:
            skin(obj,sleeves(obj,s,x,h))
        elif layer == 6:
            skin(obj,pants(x,h))
        elif layer == 7:
            f = clamp_smooth(1000,973,y)
            if f.max() <= .001:
                attach(obj,name('Foot',s))
            else:
                skin(obj,{name('Foot',s):1-f,name('Toe',s):f})
        elif 'Nail • ' in obj.name:
            digit = obj.name.split(' • ')[1][:-2].replace('Little','Pinky')
            attach(obj,name(digit+'Tip',s))
        else:
            skin(obj,hand_weights(s,x,y,h))
bpy.context.view_layer.update()
print("Fitted skeleton and weights", len(rest), flush=True)

# Facial geometry follows masks on the original skin, with independent eyelids.
face_keys = {}
def add_shape(obj, key_name, delta):
    delta = np.asarray(delta,dtype='f')
    if not np.any(delta): return
    if obj.data.shape_keys is None: obj.shape_key_add(name='Basis')
    key = obj.shape_key_add(name=key_name,from_mix=False)
    data = np.empty((len(delta),3),dtype='f')
    obj.data.vertices.foreach_get('co',data.ravel())
    loc_delta = delta @ np.array(obj.matrix_world.to_3x3().inverted()).T
    key.data.foreach_set('co',(data+loc_delta).astype('f').ravel())
    face_keys.setdefault(obj.name,{})[key_name] = key
    key.slider_min = -0.3 if 'blink' in key_name.lower() else -1.0

for obj in faces.values():
    x,y,h = drawing_coords(obj)
    local = x-CX
    u = np.abs(local)
    front = clamp_smooth(1047,1028,y)
    full_face = 'continuous face' in obj.name
    for s,sign in [('L',1),('R',-1)]:
        near_eye = any(k in obj.name for k in ('Lash line','waterline','Eyelashes','Palpebral crease'))
        visual_eye = any(k in obj.name for k in ('Globe','Iris •','Studio glint'))
        if not full_face and not ((near_eye or visual_eye) and obj.name.endswith('.'+s)): continue
        delta = np.zeros((len(x),3))
        if visual_eye:
            # Retract the globe under the eyelid during the last part of closure.
            delta[:,1] = .78*S
        else:
            region = (local*sign>0)&(u>=INNER-.8)&(u<=OUTER+1.2)&(h>68)&(h<86)
            ix = np.flatnonzero(region)
            upper,lower = np.array([lids(sign,a) for a in u[ix]]).T
            middle = (upper+lower)*.5
            aperture = np.maximum(.02,lower-upper)
            edge = clamp_smooth(INNER-.45,INNER+1.15,u[ix])*clamp_smooth(OUTER+.65,OUTER-1.25,u[ix])*front[ix]
            above = h[ix]<middle
            if 'Lash line' in obj.name or 'Palpebral crease' in obj.name: above[:] = True
            if 'waterline' in obj.name: above[:] = False
            taper = np.where(above,clamp_smooth(69.5,upper-.3,h[ix]),clamp_smooth(85.5,lower+.2,h[ix]))
            gap = np.where(above,.785,-.215)*aperture
            if full_face:
                gap = np.where(h[ix] < upper,gap,np.where(h[ix] > lower,gap,gap-(h[ix]-upper-aperture*.5)*.54))
            shift = gap*taper*edge
            delta[ix,2] = -shift*S
            old = np.asarray([cornea(a,b) for a,b in zip(u[ix],h[ix])])
            new = np.asarray([cornea(a,b) for a,b in zip(u[ix],h[ix]+shift)])
            delta[ix,1] = np.clip(new-old,-1.25,1.25)*S*edge
            if full_face:
                delta[ix,1] -= .68*S*edge*np.exp(-((h[ix]-middle)/2.25)**2)
        add_shape(obj,'Blink.'+s,delta)
    if full_face or 'Cupid’s bow' in obj.name:
        delta = np.zeros((len(x),3))
        i = np.flatnonzero((u<22)&(h>97)&(h<128)&(y<1043))
        mid = np.asarray([smile(v) for v in u[i]])
        dh = h[i]-mid
        open_falloff = clamp_smooth(17,4,u[i])*front[i]
        lower = 3.6*clamp_smooth(-.15,2.1,dh)*clamp_smooth(24,7,dh)
        upper = -.73*clamp_smooth(.1,-.95,dh)*clamp_smooth(-8,-2,dh)
        if full_face:
            shift=(lower+upper)*open_falloff
        else:
            # Widen the narrow, existing dark lip seam with the jaw.
            shift=open_falloff*(.96+np.clip((dh+.02)*7.6,-1.53,2.42))
            delta[i,1] -= S*.68*open_falloff
        delta[i,2] -= S*shift
        add_shape(obj,'Mouth open',delta)
        form = np.zeros_like(delta)
        move = 1.17*np.exp(-((u[i]-13.0)/5.7)**2)*np.exp(-(dh/4.7)**2)*front[i]
        form[i,2] = move*S
        form[i,0] = .43*S*np.sign(local[i])*move
        add_shape(obj,'Mouth form',form)
    if full_face:
        for s,sign in [('L',1),('R',-1)]:
            d = np.zeros((len(x),3))
            d[:,2] = S*1.4*(local*sign>0)*np.exp(-((u-15.5)/8.3)**2-((h-68.8)/3.15)**2)*front
            add_shape(obj,'Brow.'+s,d)
print('Facial shapes',sum(map(len,face_keys.values())),flush=True)
# Evaluate Midnight's authored keyframes and use its wrist and elbow trajectories.
src_bones = source['rig']
src_rest = {key:source_quaternion(raw['world']) for key,raw in src_bones.items()}
src_local = {key:source_quaternion(raw['local']) for key,raw in src_bones.items()}
src_pts = {key:Vector(raw['point']) for key,raw in src_bones.items()}
src_axis = {key:SCENE_AXIS@q for key,q in src_rest.items()}

def sample_track(channel, time, size):
    frames = channel['times']
    count = len(frames)
    data = channel['values']
    at = np.searchsorted(frames,time,side='right')
    before,after = min(count-1,max(0,at-1)),min(count-1,at)
    w = min(1.,max(0.,(time-frames[before])/max(1.e-8,frames[after]-frames[before])))
    if channel['interpolation']=='CUBICSPLINE':
        values = data.reshape(count,3,size)
        d = frames[after]-frames[before]
        return ((2*w**3-3*w*w+1)*values[before,1]+(w**3-2*w*w+w)*d*values[before,2]
                +(-2*w**3+3*w*w)*values[after,1]+(w**3-w*w)*d*values[after,0])
    data = data.reshape(count,size)
    if channel['interpolation']=='STEP': return data[before]
    if channel['path']=='rotation':
        q = source_quaternion(data[before]).slerp(source_quaternion(data[after]),w)
        return (q.x,q.y,q.z,q.w)
    return data[before]*(1-w)+data[after]*w

def sample_motion(track, f):
    end = track['duration']
    time = min(end, f/fps)
    curves = {}
    for channel in track['channels']:
        kind = channel['path']
        count = len(channel['times'])*(3 if channel['interpolation']=='CUBICSPLINE' else 1)
        curves[channel['name'],kind] = sample_track(channel,time,len(channel['values'])//count)
    kin = {}
    for key,raw in src_bones.items():
        p = raw['parent']
        rot = source_quaternion(curves.get((key,'rotation'),raw['local']))
        movement = curves.get((key,'translation'))
        if p in kin:
            center,axis = kin[p]
            if movement is None:
                loc = src_rest[p].inverted()@(src_pts[key]-src_pts[p])
            else:
                loc = Vector(movement)*3.5
            kin[key] = (center+axis@loc,axis@rot)
        else:
            axis = src_rest[key]@src_local[key].inverted()
            loc = Vector(movement)*3.5 if movement is not None else Vector()
            kin[key] = (src_pts[key]+axis@loc,axis@rot)
    features = {}
    for id,control in source['facial'].items():
        row = curves.get((control["name"],'weights'))
        if row is not None:
            val = row[control["morph"]]
            val -= row[control["negativeMorph"]] if "negativeMorph" in control and control["negativeMorph"]<len(row) else 0
            features[id] = float(val)
    return {key:(SCENE_AXIS@p,SCENE_AXIS@q) for key,(p,q) in kin.items()}, features

def two_link(start,end,pole,l1,l2):
    delta = end-start
    ray = delta.normalized()
    length = min(l1+l2-.003,max(abs(l1-l2)+.003,delta.length))
    at = (l1*l1-l2*l2+length*length)/(2*length)
    bend = pole-start
    bend -= ray*bend.dot(ray)
    if bend.length < .001:
        bend = ray.cross(Vector((1.,0,0)))
    knee = start+ray*at+bend.normalized()*sqrt(max(0,l1*l1-at*at))
    return knee,start+ray*length

def frame_axis(longitudinal,across):
    y = longitudinal.normalized()
    x = (across-y*y.dot(across)).normalized()
    z = x.cross(y).normalized()
    return Matrix((x,y,z)).transposed().to_quaternion()

def key_pose(kin, features, seconds, clip, duration):
    wanted = {}
    def default(k, factor=1., displacement=None):
        p = parents[k]
        if p is None:
            origin,basis = pw[k],IDENTITY
        else:
            center, orientation = wanted[p]
            basis = orientation @ bq[p].inverted()
            origin = center+basis@(pw[k]-pw[p])
        if k in kin:
            old_parent = src_bones[k]['parent']
            motion = kin[k][1] if old_parent not in kin else kin[old_parent][1].inverted()@kin[k][1]
            delta = src_local[k].inverted()@motion if old_parent in kin else src_axis[k].inverted()@motion
            change = src_axis[k]@delta@src_axis[k].inverted()
            basis = basis@IDENTITY.slerp(change,factor)
        wanted[k] = (origin+(displacement if displacement is not None else Vector()),basis@bq[k])
    shift = (kin[name('Root')][0]-SCENE_AXIS@src_pts[name('Root')])*.57
    shift.z = max(-.016,min(.012,shift.z))
    for tag,fac in [('Root',.50),('Waist',.85),('Spine',.95),('Thorax',.92),('Chest',.92),
                    ('Neck',.92),('Head',1.),('Fringe',.58),('Tie',.69),('Hem',.48)]:
        rise = None
        if tag=='Root': rise = shift
        elif tag=='Thorax' and clip=='motion_neutral':
            rise = Vector((0,-.0011*sin(seconds*2*pi/5)**2,.0019*sin(seconds*pi/5)**2))
        default(name(tag),fac,rise)
    # Welcome and idle keep a gentle gaze near the camera's eye level.
    if clip in ('motion_neutral','motion_greeting'):
        head = name('Head')
        point,q = wanted[head]
        pitch = (q@bq[head].inverted()@Vector((0,-1,0))).z
        lift = min(6.0,max(0.,-pitch*57.3)) + .65
        wanted[head] = point, rotation((1,0,0),-lift)@q
    for s,sgn in [('L',1),('R',-1)]:
        shoulder,upper,lower,roll,cuff,wrist,fold,scapula = map(lambda z:name(z,s),
            ('Shoulder','UpperArm','Forearm','ForearmRoll','CuffRoll','Wrist','ElbowFold','Scapula'))
        default(shoulder,.78)
        default(scapula,.36)
        default(upper)
        start = wanted[upper][0]
        old_start = kin[upper][0]
        old_elbow = kin[lower][0]
        old_hand = kin[wrist][0]
        l1,l2 = (pw[lower]-pw[upper]).length,(pw[wrist]-pw[lower]).length
        scale = (l1+l2)/((src_pts[lower]-src_pts[upper]).length+(src_pts[wrist]-src_pts[lower]).length)
        end = start+(old_hand-old_start)*scale
        pole = start+(old_elbow-old_start)*scale
        gl = 0.
        if clip == 'motion_greeting':
            gl = float(clamp_smooth(.30,1.26,seconds)*clamp_smooth(duration-.25,duration-1.05,seconds))
            if s == 'R':
                # The raised palm clears the armhole and is readable from the front.
                wave = sin(2*pi*(seconds-1.18)*1.48)
                lifted = start+Vector((-.115+wave*.039,-.194+wave*.011,.015+wave*.022))
                end = end.lerp(lifted,gl)
                pole = pole.lerp(start+Vector((-.102,-.041,-.232)),gl)
            else:
                end = end.lerp(start+Vector((.133,-.143,-.403)),gl*.84)
                pole = pole.lerp(start+Vector((.080,.01,-.227)),gl*.84)
        if clip=='motion_curious':
            crossed = float(clamp_smooth(.60,1.47,seconds)*clamp_smooth(duration-.48,duration-1.30,seconds))
            target = Vector((-sgn*.108,-.208 if s=='L' else -.160,1.328 if s=='L' else 1.235))
            end = end.lerp(target,crossed*.90)
        # Keep an open palm's sweep in front of the jacket, including in transitions.
        if abs(end.x)<.209 and end.z>1.01:
            end.y=min(end.y,-.157+.022*clamp_smooth(.08,.205,abs(end.x)))
        elbow,hand = two_link(start,end,pole,l1,l2)
        def transported(key,next_key,against,at,to):
            local_rest_arrow = pw[next_key]-pw[key]
            reference_arrow = SCENE_AXIS@(src_pts[next_key]-src_pts[key])
            first = local_rest_arrow.rotation_difference(reference_arrow)
            pose_q = kin[key][1]@src_axis[key].inverted()
            animated_arrow = against
            second = animated_arrow.rotation_difference(to-at)
            return second@pose_q@first@bq[key]
        upper_q = transported(upper,lower,old_elbow-old_start,start,elbow)
        fore_q = transported(lower,wrist,old_hand-old_elbow,elbow,hand)
        # Align directions precisely even when Midnight has animated joint offsets.
        def align(key, target, orientation, translation):
            aim = orientation@Vector((0,1,0))
            return aim.rotation_difference(target-translation)@orientation
        target_upper = align(upper,elbow,upper_q,start)
        pure_upper = (pw[lower]-pw[upper]).rotation_difference(elbow-start)@bq[upper]
        upper_q = pure_upper.slerp(target_upper,.64)
        target_fore = align(lower,hand,fore_q,elbow)
        pure_fore = ((upper_q@bq[upper].inverted())@(pw[wrist]-pw[lower])).rotation_difference(hand-elbow)@(upper_q@bq[upper].inverted()@bq[lower])
        fore_q = pure_fore.slerp(target_fore,.78)
        wanted[upper],wanted[lower] = (start,upper_q),(elbow,fore_q)
        for key in (roll,cuff):
            default(key, .30)
        default(fold,.60)
        fold_base = upper_q@bq[upper].inverted()@bq[fold]
        fold_end = fore_q@bq[lower].inverted()@bq[fold]
        wanted[fold] = elbow,fold_base.slerp(fold_end,.50)
        # The fingers and thumb determine the palm's orientation.
        i,p,m = (name(d+'Base',s) for d in ('Index','Pinky','Middle'))
        old_normal = frame_axis(kin[m][0]-old_hand,kin[i][0]-kin[p][0])
        old_alignment = (old_hand-old_elbow).rotation_difference(hand-elbow)
        batler_hand = frame_axis(pw[m]-pw[wrist],pw[i]-pw[p])
        hand_q = old_alignment @ old_normal @ batler_hand.inverted() @ bq[wrist]
        continuation = fore_q@bq[lower].inverted()@bq[wrist]
        hand_q = continuation.slerp(hand_q,.77)
        if clip=='motion_greeting' and s=='R':
            fingers = Vector((-.136 + .23*sin(seconds*2*pi*1.48),-.046,.988))
            direction = Vector((.99,0.,.05))
            open_palm = frame_axis(fingers,direction)@batler_hand.inverted()@bq[wrist]
            hand_q = hand_q.slerp(open_palm,gl*.93)
        wanted[wrist] = hand,hand_q
        for digit in digit_names:
            for j,suffix in enumerate(('Base','Middle','Tip')):
                key = name(digit+suffix,s)
                if clip=='motion_greeting' and s=='R':
                    default(key,.65*(1-gl))
                else:
                    # Midnight starts with the fingers partly curled. batler's
                    # bind pose already has a relaxed curl.
                    default(key,.50 if j==0 else .62)
        thigh,shin,foot,toe= [name(bit,s) for bit in ('Thigh','Shin','Foot','Toe')]
        default(thigh,.34)
        hip=wanted[thigh][0]
        default(shin,.25)
        default(foot,.15)
        target_foot=pw[foot].copy()
        leg_bend=wanted[shin][0]+Vector((0,-.041,0))
        knee,ankle=two_link(hip,target_foot,leg_bend,(pw[shin]-pw[thigh]).length,(pw[foot]-pw[shin]).length)
        # The comfortable stance is almost straight. A small stretch keeps
        # both soles at their calibrated bind-pose positions.
        thigh_q=(pw[shin]-pw[thigh]).rotation_difference(knee-hip)@bq[thigh]
        shin_q=(pw[foot]-pw[shin]).rotation_difference(target_foot-knee)@bq[shin]
        wanted[thigh]=(hip,thigh_q)
        wanted[shin]=(knee,shin_q)
        wanted[foot]=(target_foot,bq[foot])
        wanted[toe]=(pw[toe],bq[toe])
        eye,brow = name('Eye',s),name('Brow',s)
        eX,eY = (features.get('ParamEyeBall'+a,0) for a in 'XY')
        default(eye)
        eyeloc,eyeq = wanted[eye]
        wanted[eye] = eyeloc, eyeq@bq[eye].inverted()@rotation((0,0,1),-eX*8.5)@rotation((1,0,0),-eY*6.5)@bq[eye]
        default(brow,displacement=(wanted[name('Head')][1]@bq[name('Head')].inverted())@Vector((
            sgn*features.get('ParamBrow'+s+'X',0)*.0008,0,features.get('ParamBrow'+s+'Y',0)*.0021)))
        browloc,browq = wanted[brow]
        angle = features.get('ParamBrow'+s+'Angle',0)*sgn*4.0
        wanted[brow] = browloc,browq@bq[brow].inverted()@rotation((0,1,0),angle)@bq[brow]
    return wanted

def action_curves(owner, samples, title):
    action = bpy.data.actions.new(title if owner==rig else f'{title} • {owner.name}')
    slot = action.slots.new(owner.id_type,owner.name)
    strip = action.layers.new('Keyframes').strips.new(type='KEYFRAME')
    bag = strip.channelbag(slot,ensure=True)
    for (path,index),values in samples.items():
        values = np.asarray(values,dtype='f')
        if np.max(np.abs(values[:,1])) < 1.e-7: continue
        curve = bag.fcurves.new(path,index=index)
        curve.keyframe_points.add(len(values))
        curve.keyframe_points.foreach_set('co',values.ravel())
        for key in curve.keyframe_points: key.interpolation='LINEAR'
        curve.update()
    ad = owner.animation_data_create()
    track = ad.nla_tracks.new()
    track.name=title
    nla = track.strips.new(title,starts[title],action)
    nla.action_slot=slot
    nla.blend_type = 'REPLACE'
    nla.extrapolation = 'NOTHING'
    return action

def add_sample(table, path, frame, values):
    for i,value in enumerate(values):
        table.setdefault((path,i),[]).append((frame,value))

for clip_info in source['tracks']:
    clip_info['duration'] = max(c['times'][-1] for c in clip_info['channels'])
    for channel in clip_info['channels']:
        channel['times'] = np.asarray(channel['times'])
        channel['values'] = np.asarray(channel['values'],dtype='f')

all_durations = {}
starts = {}
next_start = 1
for track in source['tracks']:
    clip = track['name']
    duration = max(c['times'][-1] for c in track['channels'])
    all_durations[clip] = round(duration,4)
    starts[clip] = next_start
    next_start += round(duration*fps)+1
    num = round(duration*fps)
    samples = {}
    morphs = {n:{} for n in face_keys}
    previous = {}
    for frame in range(num+1):
        time = frame/fps
        kin,features = sample_motion(track,frame)
        if clip in ('motion_neutral','motion_greeting'):
            for tag in ('ParamBrowLY','ParamBrowRY'):
                features[tag]=.62*features.get(tag,0)+.08
            for tag in ('ParamEyeBallX','ParamEyeBallY'):
                features[tag]=.64*features.get(tag,0)
            features['ParamMouthForm']=max(.12,.53*features.get('ParamMouthForm',0))
        pose = key_pose(kin,features,time,clip,duration)
        for key,(loc,quat) in pose.items():
            transform=quat.to_matrix().to_4x4()
            transform.translation=loc
            parent = parents[key]
            if parent:
                ploc,pquat = pose[parent]
                parent_matrix = pquat.to_matrix().to_4x4()
                parent_matrix.translation=ploc
                bind_local = rest[parent].inverted()@rest[key]
                local = bind_local.inverted()@parent_matrix.inverted()@transform
            else:
                local=rest[key].inverted()@transform
            off,rot,_=local.decompose()
            if key in previous and rot.dot(previous[key])<0: rot.negate()
            previous[key]=rot.copy()
            path = rig.pose.bones[key].path_from_id()
            add_sample(samples,path+'.rotation_quaternion',frame+1,rot)
            add_sample(samples,path+'.location',frame+1,off)
        for n,keys in face_keys.items():
            for tag,key in keys.items():
                if tag.startswith('Blink.'):
                    s=tag[-1]
                    value=max(-.12,min(1,features.get('ParamEye'+s+'Open',0)
                               +.16*features.get('ParamEye'+s+'Smile',0)))
                elif tag.startswith('Brow.'):
                    value=features.get('ParamBrow'+tag[-1]+'Y',0)
                elif tag=='Mouth open':
                    value=min(1.,max(0.,1.37*features.get('ParamMouthOpenY',0)))
                else:
                    value=features.get('ParamMouthForm',0)
                add_sample(morphs[n],key.path_from_id('value'),frame+1,(value,))
    action_curves(rig,samples,clip)
    for n,curves in morphs.items():
        action_curves(faces[n].data.shape_keys,curves,clip)
    print(clip, round(duration,2), num+1, flush=True)

scene.frame_start=1
scene.frame_end=next_start-1
scene.frame_set(1)
scene.timeline_markers.clear()
for motion in source['motions']:
    scene.timeline_markers.new(motion['label'],frame=starts[motion['clip']])
scene['Clip frames'] = starts
scene['Motion source'] = 'Midnight-r46-Idle.glb'
scene['Motion retarget'] = 'batler'
rig['Guide'] = 'Use the Timeline markers to select one of the ten motions.'
rig['Bones'] = len(rest)
rig.select_set(True)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.overlay.show_bones=False
# Portrait fill is aimed near the viewer to soften shadow under the brows.
key = bpy.data.objects['Key • window']
key.data.energy *= .88
key.data.size *= 1.22
bpy.data.objects['Gloss • soft crescent'].data.energy *= .42
bpy.data.objects['Reflection • Eye'].data.energy *= .57
fill_data = bpy.data.lights.new('Portrait • soft fill','AREA')
fill_data.energy = 64
fill_data.shape = 'DISK'
fill_data.size = 2.75
fill_data.specular_factor = .18
fill_data.color = (1.,.947,.909)
fill = bpy.data.objects.new(fill_data.name,fill_data)
bpy.data.collections['STUDIO  |  Lighting'].objects.link(fill)
fill.location = (.08,-2.22,1.66)
fill.rotation_euler = (Vector((0,0,1.55))-fill.location).to_track_quat('-Z','Y').to_euler()
fill.hide_set(True)
bpy.context.view_layer.update()
bpy.context.preferences.filepaths.save_version=0
destination.parent.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(destination.resolve()),compress=True,relative_remap=False)
