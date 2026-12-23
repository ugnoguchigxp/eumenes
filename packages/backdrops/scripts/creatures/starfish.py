"""ヒトデ。太い付け根から丸い先へ伸びる腕5本、ふくらんだ背、縁の明るい粒と中央の筋。bun make.ts starfish
足元が原点、差し渡し1。idle：腕の先を順にゆっくり持ち上げて這う。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.8)
rng = np.random.default_rng(5)

skin_ = rgb(0.71, 0.39, 0.27)
flank = rgb(0.57, 0.25, 0.20)
stripe = rgb(0.86, 0.66, 0.46)
grain = rgb(0.90, 0.79, 0.62)

LONG = [0.515, 0.475, 0.505, 0.455, 0.495]
BEND = [0.10, -0.14, 0.05, 0.16, -0.08]            # each arm curves a little its own way (radians at the tip)
def at(i, r, across, z):
    """A point of arm i: r out along it, across to its left, z up."""
    u = r / LONG[i]
    a = 2 * math.pi * i / 5 + BEND[i] * u * u
    return V(r * math.cos(a) - across * math.sin(a), r * math.sin(a) + across * math.cos(a), z)
def between(i, r, z):
    """Between arm i and the next."""
    a = 2 * math.pi * (i + 0.5) / 5
    return V(r * math.cos(a), r * math.sin(a), z)

verts, cols = [V(0, 0, 0.168)], [skin_ * 0.95]
def add(p, c):
    verts.append(p); cols.append(c)
    return len(verts) - 1
CENTRE = 0
notch = [add(between(i, 0.162, 0.050), flank) for i in range(5)]
inter = [add(between(i, 0.108, 0.128), skin_) for i in range(5)]
ARMS = []
for i, long in enumerate(LONG):
    f = long / 0.5
    # the middle of the back: a pale line with a row of grains
    mid = [add(at(i, 0.115, 0, 0.162), stripe), add(at(i, 0.225 * f, 0, 0.142), grain),
           add(at(i, 0.335 * f, 0, 0.112), stripe), add(at(i, 0.425 * f, 0, 0.085), grain)]
    tip = add(at(i, long, 0, 0.040), mix(grain, skin_, 0.4))
    sides = []
    for sg in (1, -1):
        shoulder = [add(at(i, 0.180 * f, sg * 0.070, 0.112), flank), add(at(i, 0.295 * f, sg * 0.058, 0.094), flank * 1.12),
                    add(at(i, 0.405 * f, sg * 0.047, 0.076), flank)]
        # the margin: broad at the root, round at the end; pale grains by turns
        dim = mix(grain, skin_, 0.55)
        edge = [add(at(i, 0.205 * f, sg * 0.112, 0.046), grain), add(at(i, 0.300 * f, sg * 0.090, 0.042), dim),
                add(at(i, 0.385 * f, sg * 0.072, 0.040), grain), add(at(i, 0.455 * f, sg * 0.056, 0.040), dim),
                add(at(i, 0.494 * f, sg * 0.032, 0.040), grain)]
        sides.append((shoulder, edge))
    ARMS.append(dict(mid=mid, tip=tip, sides=sides))

def zipper(a, ta, b, tb):
    """Triangles between two lines of points that run the same way (indices, and how far along each lies)."""
    i = j = 0; out = []
    while i < len(a) - 1 or j < len(b) - 1:
        if j == len(b) - 1 or (i < len(a) - 1 and ta[i + 1] <= tb[j + 1]):
            out.append((a[i], a[i + 1], b[j])); i += 1
        else:
            out.append((a[i], b[j + 1], b[j])); j += 1
    return [f for f in out if len(set(f)) == 3]

top, under = [], []
for i, arm in enumerate(ARMS):
    for k, sg in enumerate((1, -1)):
        shoulder, edge = arm["sides"][k]
        v = i if sg > 0 else (i - 1) % 5
        rim = [notch[v]] + edge + [arm["tip"]]
        shoulders = [inter[v]] + shoulder + [arm["tip"]]
        spine = arm["mid"] + [arm["tip"]]
        top += zipper(rim, [0.0, 0.3, 0.55, 0.74, 0.88, 0.95, 1.0], shoulders, [-0.1, 0.33, 0.6, 0.82, 1.0])
        top += zipper(shoulders, [0.05, 0.33, 0.6, 0.82, 1.0], spine, [0.0, 0.4, 0.65, 0.84, 1.0])
        top.append((CENTRE, arm["mid"][0], inter[v]))
        low = [rim[0], rim[2], rim[4], rim[-1]]                  # the underside needs fewer faces
        under += list(zip(low[:-1], low[1:]))
bottom = add(V(0, 0, 0.0), flank)
P = np.array(verts)
def facing(f, up):
    n = np.cross(P[f[1]] - P[f[0]], P[f[2]] - P[f[0]])
    return f if n[2] * up > 0 else f[::-1]
faces = [facing(f, 1) for f in top] + [facing((bottom, a, b), -1) for a, b in under]

def held(Q):
    r = np.hypot(Q[:, 0], Q[:, 1])
    ang = np.arctan2(Q[:, 1], Q[:, 0])
    own = np.round((ang - 0.0) / (2 * math.pi / 5)).astype(int) % 5
    k = smooth(0.14, 0.40, r)
    w = {f"arm{n + 1}": k * (own == n) for n in range(5)}
    w["body"] = 1 - k
    return w
cols = mottled(np.array(cols), P, 0.14, 17, 2)
s.part(P, faces, cols, held)

k, shift = fit(s, 1.0)
R = Rig(); R.bone("body", None, V(0, 0, 0.04) * k + shift)
for i in range(5):
    a = 2 * math.pi * i / 5
    R.bone(f"arm{i + 1}", "body", V(0.17 * math.cos(a), 0.17 * math.sin(a), 0.035) * k + shift)

def crawl(t):
    out = {"body": Pose(loc=(0, 0, 0.004 * math.sin(2 * t)))}
    for i in range(5):
        a = 2 * math.pi * i / 5
        across = (math.sin(a), -math.cos(a), 0)                     # a turn about this lifts the tip
        p = t - i * 2.4
        lift = max(math.sin(p), 0.0) ** 2
        out[f"arm{i + 1}"] = Pose(rot=turn(across, 0.02 + 0.34 * lift) @ turn("z", 0.16 * math.sin(p + 1.2)))
    return out

s.finish("starfish", R, [Clip("idle", 9.0, 12, crawl)], far=False, shade=0.30)
