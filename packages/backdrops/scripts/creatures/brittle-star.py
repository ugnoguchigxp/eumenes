"""クモヒトデ。小さな丸い盤と、細くうねる腕5本。bun make.ts brittle-star
足元が原点、差し渡し1、腕の1本が +X。walk：前の腕が伸びて引き、左右の腕がかき、後ろの腕がうねる。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.7)

wine = rgb(0.54, 0.25, 0.23)
band = rgb(0.84, 0.70, 0.54)
dusk = rgb(0.34, 0.15, 0.17)

# ---------- the disc ----------
N = 10
a = 2 * np.pi * np.arange(N) / N                       # even: arm roots; odd: the lobes between them
r = np.where(np.arange(N) % 2 == 0, 0.100, 0.116)
rim = np.stack([np.cos(a) * r, np.sin(a) * r, np.full(N, 0.020)], axis=1)
rings = [rim, V(0, 0, 0.074)[None, :]]
v, f = loft(rings, orient=False)
s.part(v, f, ring_colours(rings, [np.array([band * 0.82 if j % 2 == 0 else wine for j in range(N)]), mix(wine, dusk, 0.6)]), "body")

# ---------- five wriggling arms ----------
# angle of the arm, how it lies: swing of its wriggle (+ to its left) at the four joints and the tip
ARMS = [("lead", 0.0, (0.000, 0.030, -0.026, -0.012, 0.036)),
        ("left", 2 * math.pi / 5, (0.000, -0.030, -0.012, 0.050, 0.030)),
        ("lrear", 4 * math.pi / 5, (0.000, 0.034, -0.030, -0.036, 0.030)),
        ("rrear", -4 * math.pi / 5, (0.000, -0.030, 0.040, 0.024, -0.042)),
        ("right", -2 * math.pi / 5, (0.000, 0.028, 0.020, -0.046, -0.026))]
OUT = [0.060, 0.165, 0.285, 0.395, 0.485, 0.555]
LINE = {}
for name, angle, bend in ARMS:
    d = V(math.cos(angle), math.sin(angle), 0); side = V(-math.sin(angle), math.cos(angle), 0)
    path = [d * OUT[i] + side * bend[i] for i in range(5)]
    path.append(d * OUT[5] + side * (bend[4] + (bend[4] - bend[3]) * 0.8))
    LINE[name] = dict(path=path, d=d, side=side)
    half = [0.033, 0.026, 0.021, 0.017, 0.012]
    high = [0.042, 0.038, 0.032, 0.026, 0.0]
    verts, cols, stations, along = [], [], [], []
    for i in range(5):
        t = norm(path[i + 1] - path[max(i - 1, 0)]); w = V(-t[1], t[0], 0)
        base = path[i] + V(0, 0, 0.004)
        if i < 4:
            here = [base + w * half[i], base + V(0, 0, high[i]), base - w * half[i]]
        else:
            here = [base + w * half[i] + V(0, 0, 0.008), base - w * half[i] + V(0, 0, 0.008)]
        stations.append(list(range(len(verts), len(verts) + len(here))))
        verts += here; along += [OUT[i]] * len(here)
        c = [wine, band, wine * 0.95, band * 0.94, wine][i]
        cols += ([c * 0.75, c, c * 0.75] if i < 4 else [c, c])
    tip = len(verts); verts.append(path[5] + V(0, 0, 0.006)); cols.append(dusk); along.append(OUT[5])
    faces = []
    for i in range(3):
        (l0, t0, r0), (l1, t1, r1) = stations[i], stations[i + 1]
        faces += [(l0, t0, t1, l1), (t0, r0, r1, t1), (r0, l0, l1, r1)]
    (l0, t0, r0), (l1, r1) = stations[3], stations[4]
    faces += [(l0, t0, l1), (t0, r1, l1), (t0, r0, r1), (r0, l0, l1, r1), (l1, r1, tip)]
    verts = np.array(verts); along = np.array(along)
    # all faces look up but the two underneath, which look down
    out_faces = []
    under = {faces[2], faces[5], faces[8], faces[-2]}
    for face in faces:
        q = verts[list(face)]
        n = np.cross(q[1] - q[0], q[2] - q[0]) + (np.cross(q[2] - q[0], q[3] - q[0]) if len(face) == 4 else 0)
        up = -1.0 if face in under else 1.0
        out_faces.append(face if n[2] * up > 0 else tuple(reversed(face)))
    bones = 2 if name in ("lead", "left", "right") else 1
    if name == "lead":
        w = chain_weights(along, ["lead1", "lead2"], [0.07, 0.29], 0.5, "body", 0.14)
    elif bones == 2:
        w = chain_weights(along, [f"{name}1", f"{name}2"], [0.07, 0.29], 0.5, "body", 0.14)
    else:
        k = smooth(0.07, 0.42, along)
        w = {f"{name}1": k, "body": 1 - k}
    s.part(verts, out_faces, np.array(cols), w)

k, shift = fit(s, 1.0)
at = lambda p: np.asarray(p, float) * k + shift
R = Rig()
R.bone("body", None, at((0, 0, 0.03)))
for name, angle, _ in ARMS:
    p = LINE[name]["path"]
    R.bone(f"{name}1", "body", at(p[0] + V(0, 0, 0.02)))
    if name in ("lead", "left", "right"):
        R.bone(f"{name}2", f"{name}1", at(p[2] + V(0, 0, 0.02)))

def lift_axis(name):
    d = LINE[name]["d"]
    return tuple(np.cross(d, (0, 0, 1)))             # a turn about this raises the arm's end

def walk(t):
    out = {"body": Pose(loc=(0.016 * math.sin(t - 1.6), 0.006 * math.sin(t), 0.008 * max(math.sin(t - 1.6), 0)),
                        rot=turn("z", 0.05 * math.sin(t + 0.5)))}
    # the leading arm reaches out raised, sets down and hauls in an S
    reach = math.sin(t)
    out["lead1"] = Pose(rot=turn(lift_axis("lead"), 0.26 * max(math.cos(t), 0)) @ turn("z", 0.30 * reach))
    out["lead2"] = Pose(rot=turn(lift_axis("lead"), 0.20 * max(math.cos(t - 0.9), 0)) @ turn("z", -0.62 * math.sin(t - 0.9)))
    # the two beside it row: forward in the air, back along the ground
    for name, sg, lag in (("left", 1, 0.0), ("right", -1, 0.55)):
        p = t - lag
        swing = 0.42 * math.sin(p - 1.2)              # + toward the front
        out[f"{name}1"] = Pose(rot=turn("z", -sg * swing) @ turn(lift_axis(name), 0.22 * max(math.cos(p - 1.2), 0)))
        out[f"{name}2"] = Pose(rot=turn("z", sg * 0.55 * math.sin(p - 2.3)) @ turn(lift_axis(name), 0.14 * max(math.cos(p - 2.0), 0)))
    for name, lag in (("lrear", 2.2), ("rrear", 3.9)):
        out[f"{name}1"] = Pose(rot=turn("z", 0.26 * math.sin(t - lag)) @ turn(lift_axis(name), 0.06 * max(math.sin(t - lag), 0)))
    return out

s.finish("brittle-star", R, [Clip("walk", 2.4, 12, walk)], far=False, shade=0.20)
