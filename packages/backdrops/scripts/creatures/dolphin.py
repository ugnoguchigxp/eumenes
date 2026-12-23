"""ハンドウイルカ。blender --background --factory-startup --python dolphin.py -- [shape|full]

One unit long, +X to the tip of the beak, +Z up, +Y to its left. `s` is the distance from the tip.
"""
import sys, os, math
import numpy as np
from mathutils import Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from finish import finish
from whales_kit import *

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGE = argv[0] if argv else "full"
fresh(".")

# ---------------- the outline ----------------
BODY = Body(
    # A short stout beak, a crease, and the melon rising from it.
    top=[(0, -0.012), (0.005, -0.006), (0.020, -0.001), (0.050, 0.003), (0.070, 0.006), (0.078, 0.014), (0.092, 0.035),
         (0.115, 0.053), (0.150, 0.066), (0.20, 0.076), (0.28, 0.090), (0.38, 0.097), (0.48, 0.091), (0.58, 0.075),
         (0.68, 0.055), (0.76, 0.041), (0.84, 0.030), (0.90, 0.020), (0.945, 0.008)],
    bottom=[(0, -0.022), (0.005, -0.028), (0.020, -0.033), (0.070, -0.042), (0.12, -0.056), (0.18, -0.072),
            (0.25, -0.087), (0.34, -0.096), (0.44, -0.093), (0.54, -0.076), (0.64, -0.054), (0.74, -0.037),
            (0.84, -0.025), (0.90, -0.017), (0.945, -0.008)],
    wide=[(0, 0.004), (0.005, 0.012), (0.020, 0.018), (0.050, 0.021), (0.072, 0.024), (0.095, 0.040), (0.13, 0.053),
          (0.20, 0.066), (0.30, 0.077), (0.40, 0.077), (0.50, 0.067), (0.60, 0.048), (0.70, 0.029), (0.80, 0.015),
          (0.88, 0.0095), (0.945, 0.009)],
    widest=[(0, -0.017), (0.07, -0.018), (0.12, -0.012), (0.3, -0.006), (0.6, -0.004), (0.945, 0.0)],
    n_top=[(0, 2.0), (0.1, 2.0), (0.4, 2.1), (0.7, 1.7), (0.88, 1.5), (0.945, 1.9)],
    n_bottom=[(0, 2.2), (0.1, 2.1), (0.4, 2.1), (0.7, 1.7), (0.88, 1.5), (0.945, 1.9)])

# The mouth's line, seen from the side: nearly straight along the beak, turned up at its corner.
MOUTH = pchip([(0, -0.0165), (0.03, -0.0175), (0.07, -0.021), (0.11, -0.027), (0.135, -0.027), (0.150, -0.022), (0.160, -0.016)])
EYE = BODY.side_point(0.180, -0.008)
EYE_R = 0.0066
DORSAL_BASE = 0.435

def build_flipper(sg):
    return limb("flipper", (0.5 - 0.272, 0.058 * sg, -0.062), (-0.58, 0.62 * sg, -0.54), (-0.92, 0.0, 0.05), sg,
                length=0.130,
                chord=[(0, 0.054), (0.25, 0.052), (0.5, 0.045), (0.75, 0.032), (0.92, 0.017), (1, 0.005)],
                lead=[(0, 0), (0.3, 0.000), (0.55, 0.008), (0.8, 0.028), (1, 0.062)],
                thick=[(0, 0.015), (0.6, 0.008), (1, 0.0046)])

def build_flukes():
    q = np.linspace(-1, 1, 201)
    a = np.abs(q)
    lead = pchip([(0, 0.868), (0.12, 0.888), (0.4, 0.920), (0.7, 0.950), (0.9, 0.974), (1, 0.997)])(a)
    trail = pchip([(0, 0.962), (0.04, 0.972), (0.12, 0.978), (0.35, 0.976), (0.6, 0.978), (0.85, 0.989), (1, 1.001)])(a)
    thick = np.maximum(0.0044, 0.016 * (1 - a) ** 0.8 + 0.0034)
    z = -0.006 * a ** 2
    le = np.stack([0.5 - lead, q * 0.122, z], axis=-1)
    te = np.stack([0.5 - trail, q * 0.122, z - 0.001], axis=-1)
    pts, attr = wing(le, te, thick, [0, 0, 1])
    attr = attr.copy(); attr[:, :, 0] = a[:, None]
    verts, faces = grid_mesh(pts)
    obj = new_object("flukes", verts, faces, True)
    return obj, np.concatenate([attr.reshape(-1, 3), [[1, 0.5, 0], [1, 0.5, 0]]])

def build_dorsal():
    # Falcate: a long sweeping leading edge, a hollow trailing edge, the tip behind the base.
    return upright("dorsal", DORSAL_BASE, float(BODY.top(0.50)) - 0.014, 0.112,
                   chord=[(0, 0.150), (0.2, 0.104), (0.45, 0.074), (0.7, 0.052), (0.9, 0.028), (1, 0.006)],
                   lead=[(0, -0.012), (0.2, 0.030), (0.45, 0.062), (0.7, 0.096), (0.9, 0.132), (1, 0.156)],
                   thick=[(0, 0.019), (0.5, 0.009), (1, 0.0045)], nu=80)

def mouth_line(p):
    s = 0.5 - p[:, 0]
    return (1 - smooth(0.152, 0.163, s)) * smooth(-0.002, 0.006, s) * gauss(p[:, 2] - MOUTH(np.clip(s, 0, 0.160)), 0.0022) * smooth(0.002, 0.008, np.abs(p[:, 1]))

def coarse(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    d = p[:, 2] - MOUTH(np.clip(s, 0, 0.160))
    head = body * (1 - smooth(0.125, 0.160, s))
    h = -0.0022 * mouth_line(p) * body * (1 - 0.7 * smooth(0.11, 0.15, s))
    h += head * smooth(0.3, 0.7, rel) * (0.0014 * gauss(d + 0.007, 0.0055) - 0.0008 * gauss(d - 0.008, 0.006))
    # The crease between beak and melon.
    h -= body * smooth(0.55, 0.85, height) * 0.0030 * gauss(s - 0.073, 0.006)
    e = np.hypot(p[:, 0] - EYE[0], p[:, 2] - EYE[2])
    h += body * smooth(0.5, 0.8, rel) * (0.0020 * gauss(e, 0.010) - 0.0013 * gauss(e - 0.0095, 0.0026))
    # The blowhole.
    h -= body * smooth(0.8, 0.95, height) * 0.0030 * gauss(s - 0.150, 0.0045) * gauss(p[:, 1], 0.009)
    return h

def fine(p, part, attr):
    return 0.00028 * fbm(p * 40.0, 3, 3) + 0.00008 * fbm(p * 230.0, 5, 2) - 0.0006 * mouth_line(p) * (part == 0)

def paint(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    broad = fbm(p * 8.0, 21, 4); mid = fbm(p * 30.0, 22, 3); grain = fbm(p * 120.0, 23, 2)
    wobble = 0.035 * broad + 0.020 * mid
    back = np.array([0.245, 0.275, 0.310]); flank = np.array([0.505, 0.525, 0.545]); belly = np.array([0.815, 0.800, 0.785])
    # The dark cape dips low under the back fin and rides high over the head and tail stock.
    cape = pchip([(0, -0.62), (0.07, -0.30), (0.075, 0.10), (0.11, 0.42), (0.18, 0.40), (0.30, 0.42), (0.46, 0.20),
                  (0.58, 0.34), (0.70, 0.42), (0.84, 0.10), (0.945, -0.10)])(s)
    col = mix(np.broadcast_to(flank, p.shape), back, smooth(-0.14, 0.14, around + wobble * 2 - cape))
    pale = pchip([(0, -0.45), (0.07, -0.30), (0.13, -0.16), (0.20, -0.05), (0.35, -0.10), (0.55, -0.18), (0.68, -0.40),
                  (0.78, -0.75), (0.945, -0.90)])(s)
    col = mix(col, belly, 1 - smooth(-0.20, 0.20, around + wobble * 2.4 - pale))
    # A fin starts in the colour of the skin it grows from and darkens outwards.
    own = back * 1.02 + 0.10 * ((part == 1) & (attr[:, 2] < 0))[:, None]
    col = mix(col, flank * 0.92, np.where(part == 1, 0.75, 0.0))
    out = np.where(part == 1, smooth(0.16, 0.50, attr[:, 0]), np.where(part == 2, smooth(0.10, 0.45, attr[:, 0]), np.ones(len(p))))
    col = mix(col, own, np.where(body, 0.0, out))
    # The dark stripe from the eye to the beak's root, and the one down to the flipper.
    d = p[:, 0] - EYE[0]
    stripe = body * smooth(0.0, 0.015, d) * (1 - smooth(0.075, 0.095, d)) * gauss(p[:, 2] - (EYE[2] + 0.22 * d), 0.0052)
    col = mix(col, back * 0.82, 0.42 * stripe * smooth(0.3, 0.6, rel))
    t = np.clip((s - 0.175) / 0.095, 0, 1)
    down = body * band(0.172, 0.19, 0.255, 0.285, s) * gauss(p[:, 2] - mix(EYE[2] - 0.004, -0.058, t), 0.0085)
    col = mix(col, flank * 0.75, 0.55 * down)
    col = col * (1 + 0.055 * broad + 0.04 * mid + 0.02 * grain)[:, None]
    scar = (1 - smooth(0.0, 0.028, np.abs(fbm(p * np.array([10.0, 120.0, 120.0]), 31, 2)))) * smooth(0.2, 0.5, fbm(p * 6.0, 32, 2))
    col = mix(col, np.array([0.62, 0.64, 0.66]), 0.28 * scar * body)
    # The pale lower jaw under the mouth, the line itself, the eye and the blowhole.
    col = mix(col, belly, body * (1 - smooth(0.11, 0.16, s)) * (1 - smooth(-0.009, -0.002, p[:, 2] - MOUTH(np.clip(s, 0, 0.160)))))
    col = mix(col, np.array([0.11, 0.12, 0.14]), 0.88 * np.clip(mouth_line(p), 0, 1) * body)
    col = mix(col, back * 0.6, 0.75 * body * gauss(np.linalg.norm((p - EYE) * np.array([0.8, 1, 1]), axis=1), 0.012))
    col = paint_eye(col, p, [EYE, EYE * np.array([1, -1, 1])], EYE_R, (0.56, 0.59, 0.61), lid=1.55)
    hole = body * smooth(0.8, 0.95, height) * gauss(s - 0.150, 0.0035) * gauss(p[:, 1], 0.0075)
    col = mix(col, np.array([0.07, 0.08, 0.09]), 0.9 * hole)
    return np.clip(col, 0, 1)

# ---------------- the picture ----------------
atlas = Atlas()
for left, rect in ((True, (0.012, 0.710, 0.988, 0.988)), (False, (0.012, 0.415, 0.988, 0.690))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 0) & ((c[:, 1] >= 0) == left),
              # More of the picture for the head, where the mouth and eye are.
              lambda q, ip: (np.interp(0.5 - q[:, 0], [0, 0.13, 0.21, 0.945], [0, 0.19, 0.36, 1]), (BODY.frame(q)[1] + 1) / 2))
for i, (sg, up) in enumerate(((1, True), (1, False), (-1, True), (-1, False))):
    atlas.add((0.012 + 0.165 * i, 0.012, 0.162 + 0.165 * i, 0.120),
              lambda c, n, part, attr, sg=sg, up=up: (part == 1) & ((c[:, 1] > 0) == (sg > 0)) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (ip(1)[:, 0], ip(1)[:, 1]))
for up, rect in ((True, (0.680, 0.205, 0.988, 0.390)), (False, (0.680, 0.012, 0.988, 0.188))):
    atlas.add(rect,
              lambda c, n, part, attr, up=up: (part == 2) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (0.5 + q[:, 1] / 0.260, (q[:, 0] + 0.505) / 0.150))
for left, rect in ((True, (0.290, 0.210, 0.470, 0.390)), (False, (0.485, 0.210, 0.665, 0.390))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 3) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - DORSAL_BASE + 0.02) / 0.20, (q[:, 2] - 0.065) / 0.135))

# ---------------- bones and motion ----------------
R = Rig()
AXIS = lambda s: (0.5 - s, 0.0, float(BODY.widest(min(s, 0.945))))
R.bone("body", None, AXIS(0.38))
R.bone("head", "body", AXIS(0.27))
TAIL_S = [0.50, 0.61, 0.71, 0.80, 0.885]
TAIL = R.chain("tail", "body", [AXIS(s) for s in TAIL_S])
for side, sg in (("L", 1), ("R", -1)):
    R.bone("fluke" + side, TAIL[-1], (0.5 - 0.935, 0.045 * sg, -0.001))
    R.bone("flipper" + side, "body", (0.5 - 0.272, 0.056 * sg, -0.062))

def weights(p, part, attr):
    s = np.clip(0.5 - p[:, 0], 0, 1)
    w = spine_weights(np.where(part == 2, np.minimum(s, 0.93), s), ["head", "body"] + TAIL, [0.0, 0.32] + TAIL_S)
    taken = {}
    for side, sg in (("L", 1), ("R", -1)):
        own = p[:, 1] * sg > 0
        taken["fluke" + side] = np.where((part == 2) & own, smooth(0.15, 0.80, attr[:, 0]), 0.0)
        taken["flipper" + side] = np.where((part == 1) & own, smooth(0.03, 0.34, attr[:, 0]), 0.0)
    return give_way(w, taken)

STOPS = [0.38] + TAIL_S + [1.0]
def pose(t):
    # Supple: a quick wave up and down that grows fast towards the flukes; head and chest answer it.
    turns, loc = beat(t, STOPS, lambda s: 0.010 + 0.098 * smooth(0.28, 1.0, s) ** 1.4, 3.5, "z")
    out = {"body": Pose(rot=turns[0], loc=loc),
           "head": Pose(rot=Quaternion().slerp(turns[0].inverted(), 0.7) @ turn("y", -0.060 * math.cos(t + 0.7)))}
    for n, q in zip(TAIL, turns[1:]):
        out[n] = Pose(rot=q)
    give = -0.42 * math.cos(t - 3.5 * (0.91 - 0.38) - 0.25)
    for side, sg in (("L", 1), ("R", -1)):
        out["fluke" + side] = Pose(rot=turn("y", give * 0.65) @ turn("x", sg * give * 0.20))
        out["flipper" + side] = Pose(rot=turn("x", sg * 0.09 * math.sin(t - 0.9)) @ turn("y", 0.07 * math.cos(t - 1.3)))
    return out

finish("dolphin", STAGE, [(*BODY.build(nu=420, nv=180), 0), (*build_flipper(1), 1), (*build_flipper(-1), 1),
                          (*build_flukes(), 2), (*build_dorsal(), 3)],
       coarse, fine, paint, atlas.chart, atlas.uv, R, weights, [Clip("swim", 0.9, 16, pose)],
       near=1200, far=250, normal_size=(256, 256), rough=0.52)
