"""骨組みと繰り返しの動き。

骨はどれも真上に向けて（ロール0）置く。書き出した GLB では全部の骨が回転なしになり、位置だけを持つ。
姿勢（Pose）は世界の軸で書けばよく、骨の軸への置き換えは build() がする。座標は Blender の +X 頭、+Y 左、+Z 上。

  rig = Rig()
  rig.bone("body", None, (0, 0, 0))
  rig.bone("tail1", "body", (-0.1, 0, 0))
  clip = Clip("swim", seconds=6, keys=16, pose=lambda t: {"tail1": Pose(rot=turn("y", 0.2 * sin(t)))})
pose の t は 0..2π。最後のコマは最初と同じ姿勢になるので、必ずつながる。
拡大縮小は子へ伝わるので、枝先の骨（子のない骨）だけに使う。
"""
import math
import numpy as np
import bpy
from mathutils import Quaternion, Vector
from lib import smooth, log

AXES = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}

def turn(axis, angle):
    """A turn of `angle` radians about a world axis ("x", "y", "z" or a vector)."""
    return Quaternion(AXES[axis] if isinstance(axis, str) else Vector(axis).normalized(), angle)

class Pose:
    __slots__ = ("rot", "loc", "scale")
    def __init__(self, rot=None, loc=None, scale=None):
        self.rot, self.loc, self.scale = rot, loc, scale

class Clip:
    def __init__(self, name, seconds, keys, pose):
        self.name, self.seconds, self.keys, self.pose = name, seconds, keys, pose

class Rig:
    """Every rig has `root` at the origin over all other bones; it never moves (the viewer places and
    sizes the animal by it). `body`, its child, carries the to and fro of a beat."""
    def __init__(self):
        self.names, self.parent, self.at = ["root"], {"root": None}, {"root": np.zeros(3)}
    def bone(self, name, parent, at):
        parent = parent or "root"
        self.names.append(name); self.parent[name] = parent; self.at[name] = np.array(at, float)
        return name
    def chain(self, prefix, parent, points):
        """Bones from joint to joint; returns their names. The last point is only where the last bone ends."""
        out = []
        for i, p in enumerate(points):
            out.append(self.bone(f"{prefix}{i + 1}", parent, p)); parent = out[-1]
        return out

def share(values, stops, soft=0.5):
    """How much each bone of a chain carries a point: `values` how far along the point lies, `stops`
    where each bone begins (rising). Adds up to 1. `soft`: how far a joint's bend spreads (0..0.5)."""
    values = np.asarray(values, float); n = len(stops)
    if n == 1:
        return [np.ones(len(values))]
    gaps = np.diff(stops)
    c = [np.ones(len(values))]
    for i in range(1, n):
        h0 = soft * gaps[i - 1]; h1 = soft * (gaps[i] if i < n - 1 else gaps[i - 1])
        c.append(smooth(stops[i] - h0, stops[i] + h1, values))
    c.append(np.zeros(len(values)))
    return [c[i] - c[i + 1] for i in range(n)]

def follow(rest, target, axis):
    """Turns for a chain so that it lies along `target`: rest and target are the joints' points
    (n + 1, 3), the last being the end. Returns n turns, each relative to the bone before it."""
    k = {"x": 0, "y": 1, "z": 2}[axis]
    a, b = [(1, 2), (2, 0), (0, 1)][k]
    rest = np.asarray(rest, float); target = np.asarray(target, float)
    d0 = np.diff(rest, axis=0); d1 = np.diff(target, axis=0)
    whole = np.arctan2(d1[:, b], d1[:, a]) - np.arctan2(d0[:, b], d0[:, a])
    whole = (whole + np.pi) % (2 * np.pi) - np.pi
    own = np.diff(whole, prepend=0.0)
    return [turn(axis, float(v)) for v in own]

def tidy_weights(weights, names, most=4):
    """(points, bones), at most `most` bones each, adding up to 1."""
    w = np.stack([np.asarray(weights.get(n, 0) if not np.isscalar(weights.get(n, 0)) else np.zeros(len(next(iter(weights.values())))), float) for n in names], axis=1)
    w = np.clip(w, 0, None)
    if w.shape[1] > most:
        cut = np.sort(w, axis=1)[:, -most][:, None]
        w = np.where(w >= cut, w, 0)
    w[w < 0.02] = 0
    total = w.sum(axis=1, keepdims=True)
    if (total <= 0).any():
        raise SystemExit(f"{int((total <= 0).sum())} points belong to no bone")
    return w / total

def build(rig, clips, meshes, name):
    """The armature with its clips; binds each (object, weights) to it."""
    data = bpy.data.armatures.new(name + "_rig")
    arm = bpy.data.objects.new(name + "_rig", data)
    bpy.context.scene.collection.objects.link(arm)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n in rig.names:
        b = data.edit_bones.new(n)
        b.head = rig.at[n]; b.tail = rig.at[n] + np.array([0, 0, 0.03]); b.roll = 0   # straight up: no turn at rest in the GLB
        b.use_deform = True
    for n in rig.names:
        if rig.parent[n]:
            data.edit_bones[n].parent = data.edit_bones[rig.parent[n]]
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj, weights in meshes:
        w = tidy_weights(weights, rig.names, 2 if obj.name.endswith("_far") else 4)
        for i, n in enumerate(rig.names):
            g = obj.vertex_groups.new(name=n)
            own = np.nonzero(w[:, i])[0]
            for v, x in zip(own.tolist(), w[own, i].tolist()):
                g.add([v], x, "REPLACE")
        obj.parent = arm
        obj.modifiers.new("rig", "ARMATURE").object = arm
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    fps = bpy.context.scene.render.fps
    arm.animation_data_create()
    for clip in clips:
        action = bpy.data.actions.new(clip.name)
        slot = action.slots.new(id_type="OBJECT", name=arm.name)
        bag = action.layers.new("base").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        frames = np.arange(clip.keys + 1) * (clip.seconds * fps / clip.keys)
        poses = [clip.pose(2 * math.pi * k / clip.keys) for k in range(clip.keys)]
        poses.append(poses[0])
        for n in rig.names:
            own = [p.get(n) for p in poses]
            if not any(own):
                continue
            tracks = {}
            if any(p and p.rot is not None for p in own):
                q = [(p.rot if p and p.rot is not None else Quaternion()).copy() for p in own]
                for i in range(1, len(q)):
                    q[i].make_compatible(q[i - 1])
                tracks["rotation_quaternion"] = np.array([(r.w, r.x, r.z, -r.y) for r in q])   # world axes to the bone's: its Y is up
            if any(p and p.loc is not None for p in own):
                tracks["location"] = np.array([p.loc if p and p.loc is not None else (0, 0, 0) for p in own], float)[:, [0, 2, 1]] * (1, 1, -1)
            if any(p and p.scale is not None for p in own):
                tracks["scale"] = np.array([p.scale if p and p.scale is not None else (1, 1, 1) for p in own], float)[:, [0, 2, 1]]
            for path, values in tracks.items():
                for i in range(values.shape[1]):
                    fc = bag.fcurves.new(f'pose.bones["{n}"].{path}', index=i)
                    fc.keyframe_points.add(len(frames))
                    fc.keyframe_points.foreach_set("co", np.stack([frames, values[:, i]], axis=1).ravel())
                    fc.keyframe_points.foreach_set("interpolation", [1] * len(frames))   # straight from key to key
                    fc.update()
        action.use_fake_user = True
        arm.animation_data.action = action
        arm.animation_data.action_slot = slot
    if clips:
        first = bpy.data.actions[clips[0].name]
        arm.animation_data.action = first; arm.animation_data.action_slot = first.slots[0]
    log("rig", len(rig.names), "bones,", ", ".join(f"{c.name} {c.seconds}s/{c.keys}" for c in clips))
    return arm
