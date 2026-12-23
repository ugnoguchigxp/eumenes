"""ウニ。低い多面体の殻と、長さと向きの違う3面のとげ。暗い紫褐色。bun make.ts urchin
足元が原点、差し渡しが1。idle：とげが6組に分かれてゆっくり傾く。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.7)
rng = np.random.default_rng(3)

shell = rgb(0.19, 0.11, 0.17)
groove = rgb(0.38, 0.24, 0.31)
dark = rgb(0.17, 0.09, 0.14)
plum = rgb(0.43, 0.27, 0.40)
tipc = rgb(0.70, 0.57, 0.63)
rust = rgb(0.45, 0.25, 0.22)

R0, H0, ZC = 0.215, 0.145, 0.17
N = 10
ang = 2 * np.pi * np.arange(N) / N
rings, cols = [V(0, 0, ZC - H0 * 0.85)[None, :]], [shell * 0.7]
for lat, wide in ((-0.55, 1.0), (0.12, 1.03), (0.82, 1.0)):
    rings.append(np.stack([np.cos(ang) * R0 * math.cos(lat) * wide, np.sin(ang) * R0 * math.cos(lat) * wide,
                           np.full(N, ZC + H0 * math.sin(lat))], axis=1))
    cols.append(np.array([groove if j % 2 else shell for j in range(N)]))
rings.append(V(0, 0, ZC + H0)[None, :]); cols.append(rgb(0.55, 0.40, 0.42))
v, f = loft(rings)
s.part(v, f, ring_colours(rings, cols), "body")

# ---------- spines: three faces each, spread over all but the underside ----------
GROUPS = 6
CENTRES = [V(0, 0, 1)] + [V(math.cos(2 * math.pi * i / 5), math.sin(2 * math.pi * i / 5), 0.15) for i in range(5)]
CENTRES = [norm(c) for c in CENTRES]
COUNT = (300 - s.count()) // 4
golden = math.pi * (3 - math.sqrt(5))
for i in range(COUNT):
    z = -0.42 + 1.42 * (i + 0.5) / COUNT
    r = math.sqrt(max(1 - z * z, 0))
    a = golden * i
    d = V(r * math.cos(a), r * math.sin(a), z)
    d = norm(d + rng.normal(0, 0.13, 3))
    short = i % 3 == 1
    long = rng.uniform(0.11, 0.17) if short else rng.uniform(0.27, 0.40) * (1.0 - 0.15 * max(z, 0))
    start = V(d[0] * R0 * 0.93, d[1] * R0 * 0.93, ZC + d[2] * H0 * 0.93)
    end = start + d * long
    end[2] = max(end[2], 0.0)
    rr = rings_along(np.array([start, end]), [0.0125 if short else 0.0155, 0], 3, spin=rng.uniform(0, 2))
    v, f = loft(rr, orient=False)
    base = rust * 0.8 if short else dark
    tip = mix(plum, tipc, rng.uniform(0.0, 0.3)) if short else mix(plum, tipc, rng.uniform(0.2, 0.9))
    group = int(np.argmax([np.dot(d, c) for c in CENTRES]))
    s.part(v, f, ring_colours(rr, [base, tip]), f"spines{group + 1}")

k, shift = fit(s, 1.0)
centre = V(0, 0, ZC) * k + shift
R = Rig()
R.bone("body", None, centre)
for i in range(GROUPS):
    R.bone(f"spines{i + 1}", "body", centre)

def bristle(t):
    out = {}
    for i, c in enumerate(CENTRES):
        axis = norm(np.cross(c, (1, 0, 0) if i == 0 else (0, 0, 1)))
        phase = [0.0, 1.3, 3.7, 5.1, 2.4, 4.4][i]
        lean = 0.13 * math.sin(t + phase)
        swing = 0.10 * math.sin(t + phase + 1.9)
        out[f"spines{i + 1}"] = Pose(rot=turn(tuple(axis), lean) @ turn(tuple(c), swing) @ turn(tuple(np.cross(c, axis)), 0.06 * math.sin(2 * t + phase)))
    return out

s.finish("urchin", R, [Clip("idle", 5.0, 10, bristle)], far=False, shade=0.25)
