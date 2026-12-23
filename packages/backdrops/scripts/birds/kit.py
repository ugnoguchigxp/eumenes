"""遠くから見る鳥の部品箱（Blender の Python、numpy 同梱）。

1羽 = 1つの GLB。飛ぶ形 `<ID>_fly` と止まる形 `<ID>_perch` の2つのメッシュが、1枚の絵と1組の骨を分け合う。
骨 `flight` の下に飛ぶ形の骨、`stand` の下に止まる形の骨。`stand` は大きさ0で書き出し、動き `perch` が
`flight` を0、`stand` を1にする。だから動きを選ぶだけで、飛ぶ姿と止まる姿が入れ替わる。

単位はメートル（実物大）。頭 +X、体の左 +Y、上 +Z。飛ぶ形の原点は体の中央、止まる形の原点は足の裏。
"""
import math, os, time
import numpy as np
import bpy
from mathutils import Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("MODELS_WORK") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../verification-reports/models/birds")
T0 = time.time()
def log(*a):
    print("[%5.1fs]" % (time.time() - T0), *a, flush=True)

# ---------- 数の道具 ----------
def pchip(xs, ys):
    """行き過ぎない曲線。ys は (n,) か (n, k)。"""
    xs = np.asarray(xs, float); ys = np.asarray(ys, float)
    flat = ys.ndim == 1
    if flat: ys = ys[:, None]
    h = np.diff(xs)[:, None]; d = np.diff(ys, axis=0) / h
    m = np.zeros_like(ys)
    same = d[:-1] * d[1:] > 0
    m[1:-1] = np.where(same, 2 * d[:-1] * d[1:] / np.where(same, d[:-1] + d[1:], 1), 0)
    m[0], m[-1] = d[0], d[-1]
    def f(x):
        x = np.clip(np.atleast_1d(np.asarray(x, float)), xs[0], xs[-1])
        i = np.clip(np.searchsorted(xs, x, side="right") - 1, 0, len(xs) - 2)
        t = ((x - xs[i]) / h[i, 0])[:, None]; t2 = t * t; t3 = t2 * t
        out = ((2*t3 - 3*t2 + 1) * ys[i] + (t3 - 2*t2 + t) * h[i] * m[i] + (-2*t3 + 3*t2) * ys[i+1] + (t3 - t2) * h[i] * m[i+1])
        return out[:, 0] if flat else out
    return f

def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def mix(a, b, t):
    return a + (b - a) * t

def rgb(text):
    return np.array([int(text[i:i+2], 16) / 255 for i in (0, 2, 4)])

def over(base, colour, t):
    """base (n,3) に colour を t (n,) だけ重ねる。"""
    c = rgb(colour) if isinstance(colour, str) else np.asarray(colour, float)
    t = np.clip(np.asarray(t, float), 0, 1)[..., None]
    return base * (1 - t) + c * t

def spot(x, y, cx, cy, rx, ry, soft=0.35):
    """楕円のしみ。中 1、外 0。"""
    d = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
    return 1 - smooth(1 - soft, 1 + soft, d)

def noise(x, y, seed=0):
    """なめらかなむら 0..1。"""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - ix, y - iy
    fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
    def h(a, b):
        n = (a * 374761393 + b * 668265263 + seed * 1274126177) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((n ^ (n >> 16)) & 0xFFFF) / 65535
    return mix(mix(h(ix, iy), h(ix+1, iy), fx), mix(h(ix, iy+1), h(ix+1, iy+1), fx), fy)

# ---------- 絵の割り付け（256×256、左下が原点） ----------
SIZE = 256
RECT = {
    "body": (0, 180, 256, 256), "top": (0, 118, 256, 176), "under": (0, 56, 256, 114),
    "fold": (0, 0, 150, 52), "tail": (154, 16, 200, 52), "tailunder": (204, 16, 250, 52), "leg": (154, 0, 250, 12),
}
def place(rect, a, b):
    x0, y0, x1, y1 = RECT[rect]
    return ((x0 + 0.5 + (x1 - x0 - 1) * a) / SIZE, (y0 + 0.5 + (y1 - y0 - 1) * b) / SIZE)

def paint(painters):
    """painters[場所](a, b) -> (n, 3)。a は横 0..1、b は縦 0..1。場所の外は端の色を伸ばす（にじみ止め）。"""
    k = 3; n = SIZE * k
    ys, xs = np.meshgrid((np.arange(n) + 0.5) / k, (np.arange(n) + 0.5) / k, indexing="ij")
    out = np.zeros((n, n, 3)); best = np.full((n, n), 1e9)
    for name, (x0, y0, x1, y1) in RECT.items():
        far = np.maximum(np.maximum(x0 - xs, xs - x1), np.maximum(y0 - ys, ys - y1))
        own = far < best
        a = np.clip((xs[own] - x0) / (x1 - x0), 0, 1); b = np.clip((ys[own] - y0) / (y1 - y0), 0, 1)
        out[own] = np.clip(painters[name](a, b), 0, 1); best[own] = far[own]
    return out.reshape(SIZE, k, SIZE, k, 3).mean(axis=(1, 3))

# ---------- 編む ----------
class Weave:
    """頂点・面・UV・重みをためて、1つのメッシュにする。1頂点に UV は1つ（切れ目は頂点を分けてある）。"""
    def __init__(self):
        self.p, self.uv, self.w, self.f = [], [], [], []
    def point(self, p, uv, w):
        self.p.append(tuple(float(x) for x in p)); self.uv.append(uv); self.w.append(w)
        return len(self.p) - 1
    def face(self, *ids):
        ids = [i for k, i in enumerate(ids) if i != ids[k - 1]]
        if len(ids) >= 3: self.f.append(tuple(ids))
    def strip(self, rows, flip=False):
        """同じ長さの点の列をつなぐ。"""
        for a, b in zip(rows, rows[1:]):
            for j in range(len(a) - 1):
                q = (a[j], a[j+1], b[j+1], b[j])
                self.face(*(reversed(q) if flip else q))
    def object(self, name, material):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.p, [], self.f)
        layer = mesh.uv_layers.new(name="UVMap")
        ids = np.empty(len(mesh.loops), np.int32); mesh.loops.foreach_get("vertex_index", ids)
        layer.data.foreach_set("uv", np.array(self.uv, np.float32)[ids].ravel())
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.materials.append(material); mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj

AROUND = 8
class Body:
    """横顔の数表から作る胴。輪 = (u, 背の点 x,z, 腹の点 x,z, 半幅)。u は 0 くちばしの先 .. 1 尾の付け根で、絵の横と同じ。"""
    def __init__(self, rings):
        self.rings = np.array(rings, float)
        self.at = pchip(self.rings[:, 0], self.rings[:, 1:])
    def surface(self, u, turn, swell=1.0):
        """turn は背 0 .. 腹 π（左が正）。"""
        r = self.at(u); turn = np.broadcast_to(np.asarray(turn, float), (len(r),))
        c = np.stack([(r[:, 0] + r[:, 2]) / 2, np.zeros(len(r)), (r[:, 1] + r[:, 3]) / 2], 1)
        half = np.stack([(r[:, 0] - r[:, 2]) / 2, np.zeros(len(r)), (r[:, 1] - r[:, 3]) / 2], 1)
        side = np.stack([np.zeros(len(r)), r[:, 4], np.zeros(len(r))], 1)
        s = np.asarray(swell, float); s = s[:, None] if s.ndim else s
        return c + (half * np.cos(turn)[:, None] + side * np.sin(turn)[:, None]) * s
    def centre(self, u):
        return self.surface([u], [math.pi / 2], 0.0)[0]
    def weave(self, w, weights, low=1.0):
        """low：腹の中央を絵のどこまで下げて塗るか。暗い体では1未満にして、隣の絵の色がにじまないようにする。"""
        rows = []
        for r in self.rings:
            u = r[0]; held = weights(u)
            if r[5] == 0:
                i = w.point((r[1], 0, r[2]), place("body", u, 0.5), held); rows.append([i] * (AROUND + 1)); continue
            own = []
            for j in range(AROUND):
                a = 2 * math.pi * j / AROUND
                p = np.array([(r[1]+r[3])/2 + math.cos(a)*(r[1]-r[3])/2, math.sin(a)*r[5], (r[2]+r[4])/2 + math.cos(a)*(r[2]-r[4])/2])
                own.append(w.point(p, place("body", u, (1 - abs(1 - 2 * j / AROUND)) * low), held))
            rows.append(own + own[:1])
        w.strip(rows)
        end = self.rings[-1]
        c = w.point((mix(end[1], end[3], .5) - 0.15 * end[5], 0, mix(end[2], end[4], .5)), place("body", 1, 0.3), weights(1))
        for j in range(AROUND):
            w.face(rows[-1][j], rows[-1][j+1], c)

def ramp(value, stops, names, soft):
    """鎖の骨の分け前。stops は骨が替わる所、soft はなじませる幅。"""
    c = [1.0] + [float(smooth(s - k, s + k, value)) for s, k in zip(stops, np.broadcast_to(soft, len(stops)))] + [0.0]
    for i in range(1, len(c)): c[i] = min(c[i], c[i-1])
    out = {}
    for i, n in enumerate(names): out[n] = out.get(n, 0) + c[i] - c[i+1]      # 同じ骨を続けて書いてもよい
    return {n: x for n, x in out.items() if x > 0.01}

def weave_wing(w, k, side):
    """広げた翼。k: table (y, 前縁x, 後縁x)、joints (肩,肘,手首,指先寄り)、stations、z、camber、fingers [(先x, 先y, 幅)]。"""
    s = "l" if side > 0 else "r"
    names = [n.format(s) for n in k.get("bones", ("body", "wing_{}1", "wing_{}2", "wing_{}3", "wing_{}4"))]
    seat = k.get("seat", lambda p: p)                                          # 体への取り付け（位置と傾き）
    t = np.array(k["table"], float); edge = pchip(t[:, 0], t[:, 1:])
    y0, y1 = t[0, 0], k["half"]
    j = k["joints"]
    # 前縁は関節で折れ、後ろへ行くほど広くなじませる（羽が扇のように開閉する）。
    held = lambda y, c=0: ramp(y, j, names, [0.10 * (j[1]-j[0]), (.28 + .40 * c) * (j[2]-j[1]), (.24 + .62 * c) * min(j[2]-j[1], j[3]-j[2]), (.45 + .2 * c) * (j[3]-j[2])])
    flip = side < 0
    chords = k.get("chords", (0, 0.33, 1))
    for under in (False, True):
        rect = "under" if under else "top"
        rows = []
        for y in k["stations"]:
            le, te = edge(y)[0]; chord = le - te
            own = []
            thin = 1 - 0.65 * smooth(j[1], j[3], y)
            level = 1 - smooth(j[3] * .8, k["stations"][-1], y) if k.get("fingers") else 1      # 指の付け根は平らにして隙間を作らない
            for c in chords:
                arch = math.sin(math.pi * min(1, c ** 0.62)) if 0 < c < 1 else 0
                z = k["z"] + arch * chord * ((0.015 if under else 0.085) * thin + 0.012) * level
                own.append(w.point(seat((le - chord * c, side * y, z)), place(rect, (y - y0) / (y1 - y0), c), held(y, c)))
            rows.append(own)
        w.strip(rows, flip=(not under) != flip)
        last = k["stations"][-1]; le, te = edge(last)[0]
        n = len(k.get("fingers", []))
        for i, (tx, ty, wide) in enumerate(k.get("fingers", [])):
            # 指（初列風切）：付け根2点・中ほど2点・先1点。前の指ほど少し高い。
            lift = k.get("lift", 0) * (1 - i / max(1, n - 1)) - (0.0006 if under else 0)
            a, b = i / n, (i + 1) / n
            root = np.array([mix(le, te, (a + b) / 2), last - 0.012, k["z"]])
            tip = np.array([tx, ty, k["z"] + lift]); d = tip - root
            across = np.array([d[1], -d[0], 0]) / np.hypot(d[0], d[1])
            mid = root + d * 0.60 + np.array([0, 0, -lift * 0.25])
            f0 = np.array([mix(le, te, a), last - 0.004, k["z"]]); f1 = np.array([mix(le, te, min(1, b + 0.06)), last - 0.010, k["z"]])
            pts = [f0, f1, mid + across * wide * .5, mid - across * wide * .5, tip]
            q = [w.point(seat((p[0], side * p[1], p[2])), place(rect, (p[1] - y0) / (y1 - y0), mix(.12, .88, (i + [0, 1, 0.1, .9, .5][m]) / n)), held(p[1])) for m, p in enumerate(pts)]
            turn = (not under) != flip
            for f in ((q[0], q[1], q[3], q[2]), (q[2], q[3], q[4])):
                w.face(*(reversed(f) if turn else f))

def weave_tail(w, k, bone, root, along, up):
    """尾羽の扇。root 付け根、along 向き（単位×長さ）、up 上。length(|c|) 端の形。"""
    along = np.asarray(along, float); up = np.asarray(up, float); root = np.asarray(root, float)
    columns = (-1, -0.5, 0, 0.5, 1)
    for under in (False, True):
        rows = []
        for r in (0, 0.5, 1):
            own = []
            for c in columns:
                far = r * np.interp(abs(c), (0, 0.5, 1), k["shape"])
                y = c * mix(k["root"], k["tip"], r ** 0.9)
                ridge = 1 - abs(c) if k.get("tent") else (1 - c * c) * (0.6 + 0.4 * r)      # tent：屋根形に立てた尾（ニワトリ）
                z = ridge * k["arch"] * ((0.12 + 0.88 * r) if k.get("tent") else 1) - (0.0025 * k["tip"] / 0.06 if under else 0)
                own.append(w.point(root + along * far + up * z + np.array([0, y, 0]), place("tailunder" if under else "tail", r, abs(c)), bone))
            rows.append(own)
        w.strip(rows, flip=under)

def weave_folded(w, body, k):
    """たたんだ翼。体の面に沿って重ね、先は尾の上へ抜く。"""
    along = np.array([0, .14, .34, .55, .74, .9, 1.0]); across = np.array([0, .36, .72, 1.0])
    for side in (1, -1):
        rows = []
        for a in along:
            u = mix(k["from"], k["to"], a)
            hi, lo = np.interp(a, (0, .2, .6, 1), k["upper"]), np.interp(a, (0, .2, .6, 1), k["lower"])
            own = []
            for b in across:
                turn = mix(hi, lo, b)
                bulge = 1.05 + k["bulge"] * math.sin(math.pi * min(1, .15 + .8 * b)) * math.sin(math.pi * min(1, .12 + a * .8))
                p = body.surface([u], [turn], bulge)[0]
                t = float(smooth(k["leave"], 1.0, a))
                tip = np.array(k["tip"]) + np.array(k["spread"]) * (0.5 - b)
                p = mix(p, tip, t)
                own.append(w.point((p[0], side * p[1], p[2]), place("fold", a, b), {"p_body": 1.0}))
            rows.append(own)
        w.strip(rows, flip=side < 0)
        back = [[w.point(w.p[i], w.uv[i], w.w[i]) for i in own] for own in rows[-4:]]   # 後ろ半分は裏も張る（下や反対側から見える）
        w.strip(back, flip=side > 0)

def weave_leg(w, k):
    """腿の羽・すね・指。足の裏は z=0。"""
    grey = lambda a, b=0.5: place("leg", a, b)
    for side in (1, -1):
        y = side * k["y"]
        hip, ankle, foot = (np.array([q[0], y, q[1]]) for q in (k["hip"], k["ankle"], k["foot"]))
        def ring(c, r, n, uv, held, stretch=1.0):
            own = [w.point(c + np.array([math.cos(2*math.pi*i/n) * r * stretch, math.sin(2*math.pi*i/n) * r, 0]), uv(i), held) for i in range(n)]
            return own + own[:1]
        a = ring(hip, k["thigh"], 4, lambda i: place("body", .72, .8), {"p_body": 1.0}, 1.3)
        b = ring(ankle + np.array([0, 0, k["shin"]]), k["shin"] * 1.5, 4, lambda i: place("body", .76, .9), {"stand": 1.0})
        w.strip([a, b], flip=True)
        c = ring(ankle + np.array([0, 0, k["shin"] * 2.5]), k["shin"] * 1.15, 3, lambda i: grey(.1), {"stand": 1.0})
        d = ring(foot + np.array([0, 0, k["shin"]]), k["shin"], 3, lambda i: grey(.5), {"stand": 1.0})
        w.strip([c, d], flip=True)
        toes = [(-32, 1), (0, 1.12), (32, 1), (180, .62)]
        r = k["shin"] * 1.1
        tips = []
        for deg, long in toes:
            t = math.radians(deg); f = np.array([math.cos(t), math.sin(t), 0]); q = np.array([-f[1], f[0], 0])
            base = np.array([foot[0], y, 0])
            i = [w.point(base + q * r, grey(.7), {"stand": 1.0}), w.point(base - q * r, grey(.7), {"stand": 1.0}),
                 w.point(base + np.array([0, 0, r * 2.4]), grey(.6), {"stand": 1.0}), w.point(base + f * k["toe"] * long, grey(.95), {"stand": 1.0})]
            w.face(i[0], i[2], i[3]); w.face(i[2], i[1], i[3]); tips.append(i[3])
        if k.get("web"):
            h = w.point(np.array([foot[0], y, r * 1.2]), grey(.8), {"stand": 1.0})
            w.face(h, tips[0], tips[1]); w.face(h, tips[1], tips[2])

# ---------- 骨と動き ----------
def turn(axis, degrees):
    return Quaternion({"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis], math.radians(degrees))
def pose(roll=0, yaw=0, pitch=0):
    """体の骨：roll 左右の傾き、yaw 左右の向き（左が正）、pitch 上下（下向きが正）。"""
    return turn("z", yaw) @ turn("y", pitch) @ turn("x", roll)
def wings(joints, right=None):
    """joints: 肩・肘・手首・指先の順に (上げ, 後ろへ引き, 前縁下げ) 度。右は左の鏡。"""
    out = {}
    for s, sign, own in (("l", 1, joints), ("r", -1, right or joints)):
        for i, (flap, sweep, twist) in enumerate(own):
            out[f"wing_{s}{i+1}"] = turn("x", sign * flap) @ turn("z", sign * sweep) @ turn("y", twist)
    return out

class Clip:
    """keys: 骨 -> [(秒, 値)]。値は Quaternion（回転）。moves は位置、sizes は大きさ。"""
    def __init__(self, name, seconds):
        self.name, self.seconds, self.turns, self.moves, self.sizes = name, seconds, {}, {}, {}
    def even(self, count, at):
        """at(0..1) -> ({骨: 回転}, {骨: 位置})。等間隔の count コマ。最後は最初と同じ。"""
        for i in range(count + 1):
            turns, moves = at((i % count) / count); t = self.seconds * i / count
            for n, q in turns.items(): self.turns.setdefault(n, []).append((t, q))
            for n, p in moves.items(): self.moves.setdefault(n, []).append((t, p))
        return self

def armature(name, bones, clips, objects):
    data = bpy.data.armatures.new(name + "_rig"); arm = bpy.data.objects.new(name + "_rig", data)
    bpy.context.scene.collection.objects.link(arm)
    for o in bpy.context.scene.objects: o.select_set(False)
    arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n, parent, at in bones:
        b = data.edit_bones.new(n); b.head = at; b.tail = np.asarray(at, float) + np.array([0, 0.02, 0]); b.roll = 0   # +Y へ寝かせると向きなし
        if parent: b.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj, weave in objects:
        groups = {n: obj.vertex_groups.new(name=n) for n, _, _ in bones}
        for i, held in enumerate(weave.w):
            total = sum(held.values())
            for n, x in held.items(): groups[n].add([i], x / total, "REPLACE")
        obj.parent = arm; obj.modifiers.new("rig", "ARMATURE").object = arm
    for b in arm.pose.bones: b.rotation_mode = "QUATERNION"
    arm.animation_data_create(); fps = bpy.context.scene.render.fps
    for clip in clips:
        action = bpy.data.actions.new(clip.name); slot = action.slots.new(id_type="OBJECT", name=arm.name)
        bag = action.layers.new("base").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        for path, tracks in (("rotation_quaternion", clip.turns), ("location", clip.moves), ("scale", clip.sizes)):
            for n, keys in tracks.items():
                values = []
                for _, v in keys:
                    v = v.copy() if isinstance(v, Quaternion) else v
                    if isinstance(v, Quaternion) and values: v.make_compatible(values[-1])
                    values.append(v)
                values = np.array([tuple(v) for v in values], float); frames = np.array([t * fps for t, _ in keys])
                for i in range(values.shape[1]):
                    fc = bag.fcurves.new(f'pose.bones["{n}"].{path}', index=i)
                    fc.keyframe_points.add(len(frames))
                    fc.keyframe_points.foreach_set("co", np.stack([frames, values[:, i]], 1).ravel())
                    fc.keyframe_points.foreach_set("interpolation", [1] * len(frames)); fc.update()
        action.use_fake_user = True
        arm.animation_data.action = action; arm.animation_data.action_slot = slot
    first = bpy.data.actions[clips[0].name]
    arm.animation_data.action = first; arm.animation_data.action_slot = first.slots[0]
    return arm

def material(name, picture, rough):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False); img.colorspace_settings.name = "sRGB"
    full = np.ones((SIZE, SIZE, 4), np.float32); full[:, :, :3] = picture
    img.pixels.foreach_set(full.ravel()); img.pack()
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = True
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough; bsdf.inputs["Metallic"].default_value = 0
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = img
    nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    return m

def fresh():
    for kind in (bpy.data.objects, bpy.data.actions, bpy.data.armatures, bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for x in list(kind): kind.remove(x)
    bpy.context.scene.render.fps = 60

def write(name):
    for o in bpy.context.scene.objects: o.select_set(True)
    for d in ("raw", "source"): os.makedirs(os.path.join(ROOT, d), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(ROOT, "raw", name + ".glb"), export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_normals=True, export_tangents=False, export_texcoords=True, export_materials="EXPORT", export_image_format="AUTO",
        export_vertex_color="NONE", export_skins=True, export_influence_nb=4, export_def_bones=False, export_rest_position_armature=True,
        export_morph=False, export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=False, export_optimize_animation_size=False)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "source", name + ".blend"), compress=True)
