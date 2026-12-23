"""イソギンチャク。低い柱、先細りの触手の冠、中央の口。blender --background --factory-startup --python anemone.py
足元が原点、差し渡しか高さの大きい方が1。idle：触手の束が6組、うねりが冠を回る。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.7)
rng = np.random.default_rng(41)

# ---------- the column, the disc and the mouth: one skin, striped by turns ----------
N = 8
def circle(r, z, spin=0.0, wave=0.0):
    a = 2 * np.pi * np.arange(N) / N + spin
    rr = r * (1 + wave * np.cos(a * 4))
    return np.stack([rr * np.cos(a), rr * np.sin(a), np.full(N, z)], axis=1)
skin_dark, skin_light = rgb(0.46, 0.27, 0.25), rgb(0.66, 0.45, 0.38)
def striped(a, b):
    return np.array([a if j % 2 == 0 else b for j in range(N)])
column = [circle(0.262, 0.0, wave=0.10), circle(0.200, 0.10), circle(0.236, 0.275, wave=0.05)]
col_c = [striped(skin_dark * 0.75, skin_dark), striped(skin_dark, skin_light), striped(skin_light * 1.06, rgb(0.66, 0.49, 0.42))]
v, f = loft(column, orient=False)
s.part(v, f, ring_colours(column, col_c), "body")
# the disc: its own points at the collar, so the lip is a crisp edge
disc = [circle(0.232, 0.275, wave=0.05), circle(0.150, 0.325), circle(0.070, 0.362), circle(0.042, 0.335), V(0, 0, 0.29)[None, :]]
disc_c = [striped(rgb(0.70, 0.54, 0.45), rgb(0.58, 0.40, 0.34)), striped(rgb(0.48, 0.34, 0.33), rgb(0.68, 0.56, 0.48)),
          rgb(0.80, 0.68, 0.55), rgb(0.30, 0.13, 0.13), rgb(0.06, 0.03, 0.035)]
v, f = loft(disc, orient=False)
s.part(v, f, ring_colours(disc, disc_c), "body")

# ---------- tentacles: every one bent its own way ----------
SECTOR = 6
def held_by(sectors):
    """Weights for a tentacle: the column holds the root, one or two sector bones the rest."""
    def f(u):
        k = smooth(0.0, 0.85, u)
        w = {"body": 1 - k}
        for name, share_ in sectors:
            w[name] = w.get(name, 0) + k * share_
        return w
    return f
def sector_of(angle, shift=0):
    x = (angle / (2 * np.pi) * SECTOR) % SECTOR
    i = int(math.floor(x)); t = x - i
    a, b = (i + shift) % SECTOR, (i + 1 + shift) % SECTOR
    return [(f"t{a + 1}", 1 - t), (f"t{b + 1}", t)]

def tentacle(angle, base_r, base_z, points, curl, r0, shift, tone):
    """points: (radius, height) of the control points after the base; curl: swing sideways, radians."""
    ctrl = [(base_r, base_z)] + points
    turns = [0, curl * 0.15, curl * 0.55, curl]
    pts = [V(r * math.cos(angle + t), r * math.sin(angle + t), z) for (r, z), t in zip(ctrl, turns)]
    fine = bezier(pts, 41)
    at = [0, 13, 26, 38, 40]
    path = fine[at].copy()
    path[4] = path[3] + norm(path[3] - path[2]) * r0 * 0.75          # a blunt, rounded end
    radii = [r0, r0 * 0.82, r0 * 0.66, r0 * 0.60, 0]
    rings = rings_along(path, radii, 3, spin=rng.uniform(0, 2))
    v, f = loft(rings, orient=False)
    mauve = mix(rgb(0.64, 0.38, 0.36), rgb(0.60, 0.44, 0.52), tone)
    rose = mix(rgb(0.84, 0.60, 0.54), rgb(0.78, 0.64, 0.68), tone)
    cols = [mauve * 0.85, mauve * 1.08, rose * 0.93, rose * 1.10, rgb(0.93, 0.86, 0.78)]
    u = np.concatenate([np.full(len(r), x) for r, x in zip(rings, [0, 0.33, 0.66, 0.95, 1.0])])
    s.part(v, f, ring_colours(rings, cols), held_by(sector_of(angle % (2 * np.pi), shift))(u))

for i in range(10):     # outer ring: long, arching out and drooping at the tips
    a = 2 * np.pi * i / 10 + rng.uniform(-0.13, 0.13)
    L = rng.uniform(0.86, 1.12)
    tip_z = rng.uniform(0.36, 0.56)
    tentacle(a, 0.198, 0.292, [(0.35 * L, 0.38), (0.46 * L, tip_z + 0.10), (0.50 * L, tip_z)],
             rng.uniform(0.25, 0.75) * (1 if i % 3 else -1), 0.050, 0, rng.uniform(0, 0.7))
for i in range(7):      # inner ring: shorter, reaching up
    a = 2 * np.pi * (i + 0.5) / 7 + rng.uniform(-0.2, 0.2)
    L = rng.uniform(0.85, 1.15)
    tip_r = rng.uniform(0.20, 0.34)
    tentacle(a, 0.118, 0.332, [(0.14, 0.50 * L), (0.19, 0.67 * L), (tip_r, 0.66 * L + rng.uniform(-0.05, 0.05))],
             rng.uniform(0.3, 1.0) * (-1 if i % 2 else 1), 0.046, 3, rng.uniform(0.3, 1.0))

k, shift = fit(s, 1.0)
R = Rig(); R.bone("body", None, V(0, 0, 0.25) * k + shift)
for i in range(SECTOR):
    a = 2 * np.pi * i / SECTOR
    R.bone(f"t{i + 1}", "body", V(0.17 * math.cos(a), 0.17 * math.sin(a), 0.32) * k + shift)

def sway(t):
    out = {"body": Pose(rot=turn("x", 0.025 * math.sin(t)) @ turn("y", 0.025 * math.cos(t)))}
    for i in range(SECTOR):
        a = 2 * np.pi * i / SECTOR
        radial = (math.cos(a), math.sin(a), 0); across = (-math.sin(a), math.cos(a), 0)
        p = t - a                                   # the wave goes round the crown
        open_ = 0.20 * math.sin(p) + 0.07 * math.sin(2 * t + i * 2.3)
        swing = 0.24 * math.sin(p + 1.9) + 0.08 * math.sin(2 * t + i * 4.1)
        out[f"t{i + 1}"] = Pose(rot=turn("z", swing) @ turn(across, open_) @ turn(radial, 0.10 * math.sin(p * 1.0 + i * 1.7)))
    return out

s.finish("anemone", R, [Clip("idle", 6.0, 12, sway)], far=False, shade=0.45)
