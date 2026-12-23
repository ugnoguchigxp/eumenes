"""ナマコ（深海のセンジュナマコ風）。ふくらんだ半透明の体、背の角のような突起2対、腹の太い管足、口の周りの触手。
blender --background --factory-startup --python sea-cucumber.py
頭が +X、足元が原点、長さ1。idle：体が伸び縮みし、管足が後ろから前へ順に持ち上がる。
半透明は頂点の色で描く（透けて見える腸の筋、薄い背の縁）。透過の材質は使わない。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.45)

flesh = rgb(0.74, 0.58, 0.62)
glassy = rgb(0.86, 0.77, 0.80)
deep = rgb(0.80, 0.64, 0.70)
gut = rgb(0.40, 0.15, 0.13)

def along_x(x):
    """Weights of the body and all that grows on it, by place along it."""
    x = np.asarray(x, float)
    f = smooth(0.02, 0.34, x); b = smooth(0.02, 0.34, -x)
    return {"front": f, "back": b, "body": 1 - f - b}

# ---------- the body ----------
N = 8
ANG = np.array([-90, -40, 4, 46, 90, 134, 176, 220]) * np.pi / 180     # from the belly round; two lines along the sides
BODY = [(-0.385, 0.075, 0.062, 0.165), (-0.27, 0.150, 0.112, 0.180), (-0.04, 0.180, 0.150, 0.205),
        (0.18, 0.165, 0.138, 0.198), (0.325, 0.112, 0.102, 0.168)]
def ring(x, wide, high, mid, wind=0.0):
    ang = ANG.copy(); ang[2] += wind; ang[6] -= wind        # the gut winds up and down
    up = np.sin(ang)
    return np.stack([np.full(N, x), np.cos(ang) * wide, mid + up * high * np.where(up < 0, 0.72, 1.0)], axis=1)
rings = [V(-0.43, 0, 0.165)[None, :]] + [ring(*r, wind=w) for r, w in zip(BODY, (-0.30, 0.30, -0.28, 0.30, -0.10))] + [V(0.385, 0, 0.125)[None, :]]
def body_colour(i):
    if i == 0:
        return glassy
    if i == len(rings) - 1:
        return rgb(0.28, 0.13, 0.17)        # the mouth
    c = []
    for j in range(N):
        up = math.sin(ANG[j])
        base = mix(flesh, glassy, max(up, 0.0)) if up > -0.75 else deep
        if j in (1, 3, 5, 7):
            base = glassy if j in (3, 5) else mix(flesh, glassy, 0.6)     # the clear wall about the gut
        if j in (2, 6) and 1 <= i <= 4:      # the gut shows through, winding along the flank
            base = mix(flesh, gut, (0.85, 1.0, 0.92, 0.75)[i - 1])
        if j == 4 and i % 2 == 0:
            base = glassy * 1.05
        c.append(base)
    return np.array(c)
v, f = loft(rings)
s.part(v, f, mottled(ring_colours(rings, [body_colour(i) for i in range(len(rings))]), v, 0.07, 11, 5), along_x(v[:, 0]))

# ---------- two pairs of horns on the back ----------
def horn(x, side, high, lean):
    path = np.array([(x, side * 0.085, 0.315), (x + 0.02 * lean, side * 0.135, 0.315 + high * 0.55),
                     (x + 0.07 * lean, side * 0.170, 0.315 + high * 0.90), (x + 0.115 * lean, side * 0.188, 0.315 + high * 1.14)])
    rr = rings_along(path, [0.040, 0.027, 0.020, 0], 3, spin=0.5 * side)
    v, f = loft(rr)
    u = np.concatenate([np.full(len(r), t) for r, t in zip(rr, [0, 0.45, 0.8, 1.0])])
    w = along_x(v[:, 0]); k = smooth(0.1, 0.9, u)
    w = {n: a * (1 - k) for n, a in w.items()}; w["horns"] = k
    s.part(v, f, ring_colours(rr, [flesh, mix(flesh, glassy, 0.5), glassy, rgb(0.90, 0.80, 0.78)]), w)
for side in (1, -1):
    horn(0.14, side, 0.215 if side > 0 else 0.20, 1.0)
    horn(-0.13, side, 0.165 if side > 0 else 0.18, -0.8)

# ---------- the thick tube feet in two rows ----------
PHASES = 4
for i, x in enumerate([-0.30, -0.17, -0.03, 0.11, 0.245]):
    for n, side in enumerate((1, -1)):
        reach = 0.205 if 0 < i < 4 else 0.175
        path = np.array([(x, side * 0.095, 0.120), (x + 0.012, side * (reach - 0.012), 0.032), (x + 0.022, side * (reach + 0.012), 0.0)])
        rr = rings_along(path[[0, 2]], [0.058, 0.019], 3, spin=1.2 * n + 0.3 * i)
        rr[1] = rings_along(path, [0.058, 0.04, 0.019], 3, spin=1.2 * n + 0.3 * i)[2]
        v, f = loft(rr)
        f = f + [(3, 4, 5) if np.cross(v[4] - v[3], v[5] - v[3]) @ (path[2] - path[1]) > 0 else (5, 4, 3)]
        group = (i + 2 * n) % PHASES
        u = np.concatenate([np.full(len(r), t) for r, t in zip(rr, [0, 1.0])])
        k = u
        w = {m: a * (1 - k) for m, a in along_x(v[:, 0]).items()}; w[f"foot{group + 1}"] = k
        s.part(v, f, ring_colours(rr, [deep, mix(flesh, glassy, 0.45)]), w)

# ---------- short tentacles round the mouth ----------
for i in range(6):
    a = 2 * np.pi * i / 6 + np.pi / 6
    c, sn = math.cos(a), math.sin(a)
    path = np.array([(0.355, 0.048 * c, 0.128 + 0.038 * sn), (0.428 + 0.010 * (i % 2), 0.100 * c, 0.108 + 0.072 * sn)])
    rr = rings_along(path, [0.030, 0.015], 3, spin=a)
    v, f = loft(rr)
    f = f + [(3, 4, 5) if np.cross(v[4] - v[3], v[5] - v[3]) @ (path[1] - path[0]) > 0 else (5, 4, 3)]
    s.part(v, f, ring_colours(rr, [deep, rgb(0.84, 0.64, 0.63)]), "front")

k, shift = fit(s, 1.0, centre=False)
at = lambda x, y, z: V(x, y, z) * k + shift
R = Rig()
R.bone("body", None, at(0, 0, 0.18))
R.bone("front", "body", at(0.2, 0, 0.17))
R.bone("back", "body", at(-0.2, 0, 0.17))
R.bone("horns", "body", at(0, 0, 0.32))
for g in range(PHASES):
    R.bone(f"foot{g + 1}", None, at(0, 0, 0.02))

def creep(t):
    stretch = math.sin(t)
    out = {"body": Pose(loc=(0.010 * math.sin(t - 0.6), 0, 0.012 * max(-stretch, 0))),
           "front": Pose(loc=(0.050 * stretch, 0, -0.006 * stretch), scale=(1.0 + 0.05 * stretch, 1 - 0.07 * stretch, 1 - 0.08 * stretch)),
           "back": Pose(loc=(-0.038 * math.sin(t - 1.3), 0, 0), scale=(1.0, 1 - 0.07 * math.sin(t - 1.3), 1 - 0.08 * math.sin(t - 1.3))),
           "horns": Pose(loc=(0.028 * math.sin(t - 1.4), 0.014 * math.sin(2 * t - 0.5), 0.008 * math.cos(t)))}
    for g in range(PHASES):
        p = t * 2 - g * 2 * math.pi / PHASES
        lift = max(math.sin(p), 0.0)
        out[f"foot{g + 1}"] = Pose(loc=(0.028 * math.cos(p), 0, 0.045 * lift))
    return out

s.finish("sea-cucumber", R, [Clip("idle", 7.0, 16, creep)], far=False, shade=0.05)
