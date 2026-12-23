"""ウミユリ。節のある細い茎と、上を向いて開いた羽のような腕10本。bun make.ts sea-lily
足元が原点、高さが1。idle：茎がしなり、冠と腕が遅れて揺れる。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.7, double=True)      # the feathered arms are thin blades
rng = np.random.default_rng(17)

bone_ = rgb(0.78, 0.69, 0.53)
joint = rgb(0.47, 0.38, 0.28)
gold = rgb(0.76, 0.55, 0.28)
amber = rgb(0.60, 0.36, 0.22)
cream = rgb(0.90, 0.82, 0.62)

# ---------- the stalk: joints like a string of beads ----------
TOP = 0.60
def stem(z):
    u = z / TOP
    return V(0.085 * math.sin(u * 2.4) - 0.02 * u, 0.025 * math.sin(u * 3.7), z)
heights = np.linspace(0, TOP, 17)
path = np.array([stem(z) for z in heights])
radii = [0.050] + [0.021 if i % 2 else 0.0125 for i in range(1, 16)] + [0.017]
rings = rings_along(path, radii, 5)
v, f = loft(rings, orient=False)
stalk_w = lambda P: chain_weights(P[:, 2], ["stalk1", "stalk2", "crown"], [0.0, 0.28, 0.57], 0.5)
s.part(v, f, ring_colours(rings, [joint * 0.8] + [bone_ if i % 2 else joint for i in range(1, 16)] + [bone_]), stalk_w)
# little roots that hold it down
for i in range(4):
    a = 2 * math.pi * i / 4 + 0.5
    rr = rings_along(np.array([V(0.012 * math.cos(a), 0.012 * math.sin(a), 0.04), V(0.12 * math.cos(a), 0.12 * math.sin(a), 0.0)]), [0.018, 0], 3)
    v, f = loft(rr, orient=False)
    s.part(v, f, ring_colours(rr, [joint, joint * 0.7]), "stalk1")

# ---------- the cup ----------
C = stem(TOP)
def circle(r, z, n=8):
    a = 2 * np.pi * np.arange(n) / n
    return C + np.stack([np.cos(a) * r, np.sin(a) * r, np.full(n, z)], axis=1)
cup = [circle(0.016, -0.004), circle(0.060, 0.050), circle(0.066, 0.078), (C + V(0, 0, 0.062))[None, :]]
v, f = loft(cup, orient=False)
s.part(v, f, ring_colours(cup, [joint, np.array([amber if j % 2 else bone_ for j in range(8)]), gold, amber * 0.55]), "crown")

# ---------- ten feathered arms ----------
ARMS = []
for i in range(10):
    a = 2 * math.pi * i / 10 + rng.uniform(-0.09, 0.09)
    d = V(math.cos(a), math.sin(a), 0); across = V(-math.sin(a), math.cos(a), 0)
    tall = rng.uniform(0.93, 1.07); wide = (1.0 if i % 2 == 0 else 0.78) * rng.uniform(0.92, 1.08)
    ctrl = [C + d * 0.052 + V(0, 0, 0.066), C + d * 0.22 * wide + V(0, 0, 0.085),
            C + d * 0.36 * wide + V(0, 0, 0.23 * tall), C + d * (0.33 if i % 2 == 0 else 0.20) * wide + across * rng.uniform(-0.06, 0.06) + V(0, 0, 0.40 * tall)]
    line = bezier(ctrl, 33)
    at = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27]          # rows: a long barb, then the bare rib, by turns
    broad = [0.008, 0.062, 0.006, 0.080, 0.006, 0.080, 0.006, 0.068, 0.005, 0.044]
    verts, cols, u = [], [], []
    for n, (j, w) in enumerate(zip(at, broad)):
        p = line[j]; t = norm(line[min(j + 1, 32)] - line[max(j - 1, 0)])
        inward = norm(np.cross(across, t))
        if inward[:2] @ d[:2] > 0:
            inward = -inward
        barb = n % 2 == 1
        for e in (-1, 0, 1):
            q = p + across * w * e
            if e:
                q = q + inward * w * 0.50 + t * (0.075 * min(w / 0.07, 1.0) if barb else 0.0)
            else:
                q = q - inward * 0.008
            verts.append(q)
            base = mix(amber * 1.3, gold * 1.08, min(j / 14, 1))
            cols.append((cream if barb else base) if e else mix(joint, bone_, 0.35 + 0.4 * (n % 2 == 0)))
            u.append(j / 32)
    tip = len(verts); verts.append(line[32]); cols.append(cream); u.append(1.0)
    faces = []
    for n in range(len(at) - 1):
        o, q = 3 * n, 3 * n + 3
        faces += [(o, o + 1, q + 1, q), (o + 1, o + 2, q + 2, q + 1)]
    last = 3 * (len(at) - 1)
    faces += [(last, last + 1, tip), (last + 1, last + 2, tip)]
    group = i // 2
    k = smooth(0.0, 0.75, np.array(u))
    s.part(np.array(verts), faces, np.array(cols), {f"arms{group + 1}": k, "crown": 1 - k})
    ARMS.append(a)

k, shift = fit(s, 1.0)
at_ = lambda p: np.asarray(p, float) * k + shift
R = Rig()
R.bone("stalk1", None, at_(stem(0.0)))
R.bone("stalk2", "stalk1", at_(stem(0.28)))
R.bone("crown", "stalk2", at_(stem(0.57)))
MID = []
for g in range(5):
    a = (ARMS[2 * g] + ARMS[2 * g + 1]) / 2
    MID.append(a)
    R.bone(f"arms{g + 1}", "crown", at_(C + V(0.055 * math.cos(a), 0.055 * math.sin(a), 0.07)))

def current(t):
    out = {"stalk1": Pose(rot=turn("y", 0.085 * math.sin(t)) @ turn("x", 0.045 * math.sin(t + 1.3))),
           "stalk2": Pose(rot=turn("y", 0.11 * math.sin(t - 0.8)) @ turn("x", 0.060 * math.sin(t + 0.5))),
           "crown": Pose(rot=turn("y", -0.09 * math.sin(t - 1.7)) @ turn("x", -0.06 * math.sin(t - 0.4)) @ turn("z", 0.14 * math.sin(t - 2.0)))}
    for g, a in enumerate(MID):
        across = (-math.sin(a), math.cos(a), 0)
        p = t - 2.2 - g * 1.26                       # each pair late by its own time
        opening = 0.17 * math.sin(p) + 0.05 * math.sin(2 * t + g * 2.1)
        out[f"arms{g + 1}"] = Pose(rot=turn(across, opening) @ turn("y", -0.10 * math.sin(t - 2.4)) @ turn("z", 0.08 * math.sin(p + 1.0)))
    return out

s.finish("sea-lily", R, [Clip("idle", 6.0, 12, current)], far=False, shade=0.10)
