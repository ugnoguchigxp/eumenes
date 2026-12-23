"""マッコウクジラ。blender --background --factory-startup --python sperm.py -- [shape|full]

One unit long, +X to the head, +Z up, +Y to its left. `s` is the distance from the front of the head.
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
    top=[(0, 0.017), (0.0015, 0.046), (0.006, 0.064), (0.018, 0.078), (0.045, 0.087), (0.10, 0.090), (0.20, 0.090), (0.28, 0.093),
         (0.36, 0.098), (0.45, 0.095), (0.55, 0.083), (0.64, 0.070), (0.72, 0.054), (0.80, 0.037), (0.87, 0.024),
         (0.925, 0.014), (0.955, 0.008)],
    bottom=[(0, 0.007), (0.0015, -0.022), (0.006, -0.040), (0.018, -0.051), (0.045, -0.057), (0.10, -0.059), (0.18, -0.063),
            (0.25, -0.076), (0.32, -0.095), (0.40, -0.103), (0.50, -0.097), (0.60, -0.079), (0.70, -0.056),
            (0.80, -0.037), (0.87, -0.026), (0.925, -0.016), (0.955, -0.008)],
    # The head is narrower than it is high.
    wide=[(0, 0.003), (0.0015, 0.024), (0.006, 0.042), (0.018, 0.052), (0.05, 0.058), (0.15, 0.062), (0.24, 0.069), (0.32, 0.082),
          (0.40, 0.086), (0.50, 0.076), (0.60, 0.057), (0.70, 0.037), (0.80, 0.020), (0.87, 0.013),
          (0.925, 0.011), (0.955, 0.013)],
    widest=[(0, 0.012), (0.05, 0.008), (0.15, 0.006), (0.3, -0.008), (0.5, -0.008), (0.7, 0.0), (0.955, 0.0)],
    # Square through the head, round behind it.
    n_top=[(0, 2.7), (0.03, 3.5), (0.2, 3.3), (0.34, 2.4), (0.5, 2.1), (0.75, 1.8), (0.9, 1.6), (0.955, 1.9)],
    n_bottom=[(0, 2.7), (0.03, 3.6), (0.2, 3.3), (0.32, 2.4), (0.5, 2.1), (0.75, 1.8), (0.9, 1.6), (0.955, 1.9)],
    # The front of the head leans: its upper part stands furthest forward.
    shear=lambda s, z: -0.022 * smooth(0.03, -0.055, z) * (1 - smooth(0.0, 0.09, s)))

# The lower jaw: a thin rod slung under the head, far short of its front.
JAW_S = (0.052, 0.31)
JAW_Z = pchip([(0.052, -0.0585), (0.075, -0.0630), (0.12, -0.0655), (0.18, -0.0675), (0.25, -0.0705), (0.31, -0.070)])
JAW_W = pchip([(0.052, 0.004), (0.062, 0.010), (0.09, 0.0135), (0.16, 0.0165), (0.22, 0.027), (0.27, 0.040), (0.31, 0.028)])
JAW_H = pchip([(0.052, 0.004), (0.062, 0.0085), (0.09, 0.0105), (0.16, 0.012), (0.22, 0.015), (0.27, 0.017), (0.31, 0.011)])
EYE = BODY.side_point(0.292, -0.046)
EYE_R = 0.0066

def build_jaw():
    s = np.linspace(*JAW_S, 110)
    th = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    x = np.broadcast_to((0.5 - s)[:, None], (len(s), len(th)))
    y = JAW_W(s)[:, None] * np.cos(th)[None, :]
    z = JAW_Z(s)[:, None] + JAW_H(s)[:, None] * np.sin(th)[None, :]
    verts, faces = grid_mesh(np.stack([x, y, z], axis=-1))
    obj = new_object("jaw", verts, faces, True)
    return obj, np.zeros((len(obj.data.vertices), 3))

def build_flipper(sg):
    return limb("flipper", (0.5 - 0.335, 0.062 * sg, -0.068), (-0.56, 0.66 * sg, -0.50), (-0.94, 0.0, -0.05), sg,
                length=0.102,
                chord=[(0, 0.048), (0.3, 0.058), (0.65, 0.054), (0.85, 0.042), (0.95, 0.026), (1, 0.008)],
                lead=[(0, 0), (0.5, 0.001), (0.8, 0.008), (0.93, 0.020), (1, 0.034)],
                thick=[(0, 0.017), (0.6, 0.010), (1, 0.005)])

def build_flukes():
    q = np.linspace(-1, 1, 201)
    a = np.abs(q)
    # Broad triangles: a swept leading edge, a straight trailing edge and one deep notch.
    lead = pchip([(0, 0.878), (0.12, 0.893), (0.4, 0.928), (0.7, 0.956), (0.9, 0.975), (1, 0.990)])(a)
    trail = pchip([(0, 0.966), (0.035, 0.980), (0.09, 0.992), (0.3, 0.996), (0.7, 0.999), (1, 0.997)])(a)
    thick = np.maximum(0.0046, 0.020 * (1 - a) ** 0.8 + 0.0035)
    z = -0.008 * a ** 2
    le = np.stack([0.5 - lead, q * 0.142, z], axis=-1)
    te = np.stack([0.5 - trail, q * 0.142, z - 0.001], axis=-1)
    pts, attr = wing(le, te, thick, [0, 0, 1])
    attr = attr.copy(); attr[:, :, 0] = a[:, None]
    verts, faces = grid_mesh(pts)
    obj = new_object("flukes", verts, faces, True)
    return obj, np.concatenate([attr.reshape(-1, 3), [[1, 0.5, 0], [1, 0.5, 0]]])

def build_hump():
    # A low triangle: a long slope up, a short drop behind.
    return upright("hump", 0.605, float(BODY.top(0.66)) - 0.012, 0.036,
                   chord=[(0, 0.100), (0.5, 0.058), (0.85, 0.022), (1, 0.008)],
                   lead=[(0, 0.0), (0.5, 0.034), (1, 0.064)],
                   thick=[(0, 0.026), (0.6, 0.014), (1, 0.006)], nu=40)

KNUCKLES = [(0.727, 0.0055), (0.765, 0.0050), (0.800, 0.0038), (0.832, 0.0028), (0.860, 0.0020)]

def blowhole(p):
    """The S-shaped slit at the very front of the head, left of the middle."""
    s = 0.5 - p[:, 0]
    along = (s - 0.026) / 0.016
    line = 0.022 - 0.010 * along + 0.0028 * np.sin(along * 2.6)
    top = smooth(0.045, 0.072, p[:, 2])
    return top * (1 - smooth(0.8, 1.15, np.abs(along))) * gauss(p[:, 1] - line, 0.0032)

def gape(p, part):
    """The line of the mouth: where the jaw meets the head, turning up to the corner before the eye."""
    s = 0.5 - p[:, 0]
    jaw_zone = band(0.058, 0.072, 0.245, 0.27, s)
    z = BODY.bottom(np.clip(s, 0, 0.3)) + 0.0006
    # Not lib.mix: on one-dimensional arrays it makes an n-by-n array (tens of gigabytes here).
    z = np.where(s > 0.215, z + (-0.064 - z) * smooth(0.215, 0.275, s), z)
    return jaw_zone * gauss(p[:, 2] - z, 0.0028) * smooth(0.004, 0.010, np.abs(p[:, 1]))

def coarse(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    h = np.zeros(len(p))
    top = smooth(0.55, 0.9, height)
    h += body * 0.0075 * gauss(s - 0.026, 0.019) * gauss(p[:, 1] - 0.021, 0.019) * top
    h -= body * 0.0042 * blowhole(p)
    for at, high in KNUCKLES:
        h += body * top * high * gauss(s - at, 0.013) * gauss(p[:, 1], 0.010)
    h -= ((part == 0) | (part == 4)) * 0.0034 * gape(p, part)
    d = np.linalg.norm(p - EYE, axis=1)
    h += body * (0.0030 * gauss(d, 0.013) + 0.0012 * gauss(d, 0.006) - 0.0016 * gauss(d - 0.0095, 0.0028))
    return h

def wrinkles(p, part):
    """The corrugated skin of the rear two thirds: short furrows, unevenly spaced and tilted, with
    smooth places between. Returns (furrow 0..1, how strongly it shows here)."""
    s, around, height, rel = BODY.frame(p)
    # Warped on two scales, so that neither spacing nor direction holds for long.
    phase = (around * 12.0 + 2.3 * fbm(p * np.array([9.0, 15.0, 15.0]), 41, 2)
             + 1.0 * fbm(p * np.array([30.0, 42.0, 42.0]), 42, 2))
    furrow = 1 - smooth(0.0, 0.74, np.abs(np.sin(np.pi * phase)))
    # Cut into short lengths.
    cut = smooth(0.27, 0.47, vnoise(p * np.array([26.0, 48.0, 48.0]) + fbm(p * 20.0, 44, 2)[:, None] * 0.8, 43))
    patch = smooth(-0.36, -0.04, fbm(p * np.array([9.0, 15.0, 15.0]), 45, 2))
    start = smooth(0.26, 0.50, s + 0.05 * fbm(p * 11.0, 46, 2))
    show = (part == 0) * start * (1 - smooth(0.80, 0.92, s)) * (1 - smooth(0.84, 0.99, np.abs(around)))
    return furrow * cut, show * patch

def fine(p, part, attr):
    furrow, show = wrinkles(p, part)
    s, around, height, rel = BODY.frame(p)
    h = -0.0033 * furrow * show
    h += 0.0007 * fbm(p * 34.0, 3, 3) + 0.00022 * fbm(p * 200.0, 5, 2)
    # Dents and old bites over the great head.
    pit = smooth(0.74, 0.89, vnoise(p * 70.0, 51))
    h -= (part == 0) * (1 - smooth(0.25, 0.34, s)) * 0.0006 * pit
    h -= (part == 0) * 0.0008 * blowhole(p)
    return h

def paint(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    broad = fbm(p * 7.0, 21, 4); mid = fbm(p * 24.0, 22, 4); grain = fbm(p * np.array([60.0, 220.0, 220.0]), 23, 3)
    # Brownish grey, the back a little darker.
    tone = 0.365 - 0.060 * smooth(0.45, 0.95, height) * body + 0.035 * broad + 0.026 * mid + 0.012 * grain
    col = np.stack([tone * 1.085, tone * 0.970, tone * 0.875], axis=-1)
    # Grey clouds on the flank and belly.
    pale = smooth(0.05, 0.55, fbm(p * np.array([9.0, 13.0, 13.0]), 24, 3)) * body * band(0.30, 0.40, 0.66, 0.78, s) * (1 - smooth(0.02, 0.35, height))
    col = mix(col, np.array([0.62, 0.59, 0.55]), 0.75 * pale)
    furrow, show = wrinkles(p, part)
    col = col * (1 + (0.035 - 0.095 * furrow) * show)[:, None]
    # Scars of squid beaks and suckers: pale scratches and rings on the head.
    lines = np.abs(fbm(p * np.array([26.0, 90.0, 40.0]), 31, 2))
    scratch = (1 - smooth(0.0, 0.035, lines)) * smooth(0.10, 0.45, fbm(p * 9.0, 32, 2))
    rings = np.abs(vnoise(p * 62.0, 33) - 0.5)
    ring = (1 - smooth(0.0, 0.016, rings)) * smooth(0.66, 0.78, vnoise(p * 17.0, 34))
    scars = np.maximum(scratch, ring) * body * (1 - smooth(0.30, 0.55, s) * 0.75)
    col = mix(col, np.array([0.56, 0.53, 0.50]), 0.55 * scars)
    # White lips: the jaw's upper edge and the rim of the head over it.
    under = BODY.bottom(np.clip(s, 0, 0.3))
    lips = band(0.058, 0.082, 0.235, 0.285, s) * ((part == 0) | (part == 4))
    near = gauss(p[:, 2] - (under - 0.0035), 0.0075)
    lips = lips * np.clip(near * 1.35 + 0.25 * broad + 0.15 * mid, 0, 1)
    col = mix(col, np.array([0.74, 0.72, 0.68]), lips)
    tip = (part == 4) * (1 - smooth(0.085, 0.14, s)) * smooth(-0.3, 0.5, mid * 2 + 0.3)
    col = mix(col, np.array([0.68, 0.66, 0.62]), 0.85 * tip)
    # Inside the mouth, seen when the jaw drops: the top of the jaw and the roof above it.
    roof = band(0.06, 0.075, 0.23, 0.26, s) * (part == 0) * (1 - smooth(under + 0.000, under + 0.003, p[:, 2])) * (1 - smooth(0.012, 0.018, np.abs(p[:, 1])))
    col = mix(col, np.array([0.72, 0.68, 0.66]), roof)
    col = mix(col, np.array([0.085, 0.065, 0.065]), 0.92 * gape(p, part) * ((part == 0) | (part == 4)))
    col = mix(col, np.array([0.06, 0.05, 0.05]), 0.9 * blowhole(p) * body)
    # Creases round the eye and behind the corner of the mouth.
    d = np.linalg.norm(p - EYE, axis=1)
    col = col * (1 - 0.30 * body * gauss(d - 0.0115, 0.0022))[:, None]
    col = paint_eye(col, p, [EYE, EYE * np.array([1, -1, 1])], EYE_R, (0.47, 0.43, 0.40), lid=1.55)
    # The fins: darker, their edges worn pale.
    col = np.where(((part == 1) | (part == 2) | (part == 3))[:, None], col * (0.90 + 0.06 * mid)[:, None], col)
    return np.clip(col, 0, 1)

# ---------------- the picture ----------------
atlas = Atlas()
# The blunt front of the head, seen from ahead.
atlas.add((0.01, 0.140, 0.215, 0.395),
          lambda c, n, part, attr: (part == 0) & (n[:, 0] > 0.62) & (c[:, 0] > 0.44),
          lambda q, ip: (0.5 + q[:, 1] / 0.150, 0.5 + (q[:, 2] - 0.012) / 0.170))
for left, rect in ((True, (0.01, 0.705, 0.99, 0.990)), (False, (0.01, 0.408, 0.99, 0.693))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 0) & ((c[:, 1] >= 0) == left),
              lambda q, ip: (np.interp(0.5 - q[:, 0], [0, 0.255, 0.330, 0.958], [0, 0.245, 0.385, 1]), (BODY.frame(q)[1] + 1) / 2))
for left, rect in ((True, (0.235, 0.300, 0.625, 0.395)), (False, (0.235, 0.200, 0.625, 0.292))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 4) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.04) / 0.28,
                             np.arctan2((q[:, 2] - JAW_Z(0.5 - q[:, 0])) / JAW_H(0.5 - q[:, 0]), np.abs(q[:, 1]) / JAW_W(0.5 - q[:, 0])) / np.pi + 0.5))
for i, (sg, up) in enumerate(((1, True), (1, False), (-1, True), (-1, False))):
    atlas.add((0.01 + 0.155 * i, 0.010, 0.150 + 0.155 * i, 0.115),
              lambda c, n, part, attr, sg=sg, up=up: (part == 1) & ((c[:, 1] > 0) == (sg > 0)) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (ip(1)[:, 0], ip(1)[:, 1]))
for up, rect in ((True, (0.645, 0.250, 0.990, 0.390)), (False, (0.645, 0.095, 0.990, 0.238))):
    atlas.add(rect,
              lambda c, n, part, attr, up=up: (part == 2) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (0.5 + q[:, 1] / 0.30, (q[:, 0] + 0.502) / 0.130))
for left, rect in ((True, (0.650, 0.010, 0.815, 0.080)), (False, (0.830, 0.010, 0.990, 0.080))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 3) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.60) / 0.12, (q[:, 2] - 0.05) / 0.055))

# ---------------- bones and motion ----------------
R = Rig()
AXIS = lambda s: (0.5 - s, 0.0, float(BODY.widest(min(s, 0.95))))
R.bone("body", None, AXIS(0.42))
R.bone("head", "body", AXIS(0.31))
R.bone("jaw", "head", (0.5 - 0.262, 0.0, -0.070))
TAIL_S = [0.54, 0.65, 0.75, 0.84, 0.915]
TAIL = R.chain("tail", "body", [AXIS(s) for s in TAIL_S])
for side, sg in (("L", 1), ("R", -1)):
    R.bone("fluke" + side, TAIL[-1], (0.5 - 0.955, 0.060 * sg, -0.002))
    R.bone("flipper" + side, "body", (0.5 - 0.335, 0.064 * sg, -0.070))

def weights(p, part, attr):
    s = np.clip(0.5 - p[:, 0], 0, 1)
    w = spine_weights(np.where(part == 2, np.minimum(s, 0.95), s), ["head", "body"] + TAIL, [0.0, 0.36] + TAIL_S)
    taken = {}
    taken["jaw"] = (((part == 0) | (part == 4)) * smooth(0.0005, 0.0065, BODY.bottom(np.clip(s, 0, 0.3)) - p[:, 2])
                    * (1 - smooth(0.185, 0.262, s)) * (s < 0.27))
    for side, sg in (("L", 1), ("R", -1)):
        own = p[:, 1] * sg > 0
        taken["fluke" + side] = np.where((part == 2) & own, smooth(0.20, 0.80, attr[:, 0]), 0.0)
        taken["flipper" + side] = np.where((part == 1) & own, smooth(0.04, 0.34, attr[:, 0]), 0.0)
    return give_way(w, taken)

STOPS = [0.42] + TAIL_S + [1.0]
def stroke(size, paddle, gap, lift):
    def pose(t):
        turns, loc = beat(t, STOPS, lambda s: size * (0.008 + 0.092 * smooth(0.30, 1.0, s) ** 1.5), 2.7, "z")
        # The head keeps nearly level while the tail works.
        out = {"body": Pose(rot=turns[0], loc=loc),
               "head": Pose(rot=Quaternion().slerp(turns[0].inverted(), 0.75) @ turn("y", -0.018 * size * math.cos(t + 0.4))),
               "jaw": Pose(rot=turn("y", gap + lift * (1 - math.cos(t - 0.9))))}
        for n, q in zip(TAIL, turns[1:]):
            out[n] = Pose(rot=q)
        give = -0.34 * size * math.cos(t - 2.7 * (0.93 - 0.42) - 0.25)
        for side, sg in (("L", 1), ("R", -1)):
            out["fluke" + side] = Pose(rot=turn("y", give * 0.6) @ turn("x", sg * give * 0.22))
            out["flipper" + side] = Pose(rot=turn("x", sg * paddle * math.sin(t - 0.9 - 0.25 * sg)) @ turn("y", 0.6 * paddle * math.cos(t - 0.9)))
        return out
    return pose

finish("sperm", STAGE, [(*BODY.build(nu=420, nv=192), 0), (*build_flipper(1), 1), (*build_flipper(-1), 1), (*build_flukes(), 2),
                        (*build_hump(), 3), (*build_jaw(), 4)],
       coarse, fine, paint, atlas.chart, atlas.uv, R, weights,
       [Clip("swim", 4.0, 16, stroke(1.0, 0.10, 0.002, 0.004)), Clip("idle", 9.0, 16, stroke(0.26, 0.14, 0.004, 0.022))],
       near=2600, far=400)
