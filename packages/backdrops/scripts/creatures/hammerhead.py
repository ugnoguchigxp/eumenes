"""シュモクザメ。blender の起動は bun make.ts hammerhead から。

One unit long (the front of the hammer to the tip of the upper tail lobe), +X to the head, +Z up,
+Y to its left. `s` is the distance from the front.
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
    top=[(0.025, 0.006), (0.05, 0.020), (0.09, 0.034), (0.15, 0.050), (0.23, 0.064), (0.31, 0.068), (0.41, 0.058),
         (0.52, 0.043), (0.63, 0.030), (0.72, 0.019), (0.78, 0.015), (0.82, 0.010)],
    bottom=[(0.025, -0.012), (0.05, -0.023), (0.09, -0.033), (0.15, -0.045), (0.23, -0.056), (0.33, -0.056),
            (0.42, -0.046), (0.52, -0.033), (0.63, -0.022), (0.72, -0.014), (0.78, -0.012), (0.82, -0.008)],
    wide=[(0.025, 0.018), (0.05, 0.029), (0.09, 0.038), (0.15, 0.049), (0.23, 0.057), (0.32, 0.056), (0.42, 0.046),
          (0.52, 0.034), (0.63, 0.023), (0.72, 0.015), (0.78, 0.0095), (0.82, 0.008)],
    widest=[(0.025, -0.006), (0.15, -0.006), (0.35, -0.006), (0.82, 0.0)],
    n_top=[(0.025, 2.4), (0.1, 2.2), (0.3, 2.0), (0.6, 1.8), (0.82, 1.8)],
    n_bottom=[(0.025, 3.0), (0.15, 2.7), (0.35, 2.3), (0.6, 2.0), (0.82, 1.8)],
    start=0.025)

SPAN = 0.138                 # half the hammer's width
# Its front edge, scalloped: a notch in the middle and one on each side; then the hind edge.
LEAD = pchip([(0, 0.0075), (0.12, 0.0005), (0.34, 0.0045), (0.48, 0.0095), (0.64, 0.0085), (0.80, 0.0140),
              (0.92, 0.0215), (1, 0.0310)])
TRAIL = pchip([(0, 0.124), (0.16, 0.103), (0.30, 0.080), (0.50, 0.069), (0.80, 0.071), (1, 0.066)])
EYE = np.array([0.5 - 0.046, SPAN + 0.0014, -0.0085])   # at the skin of the end, a low bulge included
EYE_R = 0.0068
MIRROR = np.array([1, -1, 1])
GILLS = [0.166, 0.181, 0.196, 0.211, 0.225]
DORSAL_S = 0.262

def build_hammer():
    q = np.linspace(-1, 1, 241)
    a = np.abs(q)
    lead, trail = LEAD(a), TRAIL(a)
    thick = pchip([(0, 0.031), (0.2, 0.023), (0.45, 0.0155), (0.7, 0.0135), (1, 0.0140)])(a)
    z = -0.005 - 0.003 * a
    le = np.stack([0.5 - lead, q * SPAN, z], axis=-1)
    te = np.stack([0.5 - trail, q * SPAN, z - 0.001], axis=-1)
    pts, attr = wing(le, te, thick, [0, 0, 1])
    attr = attr.copy(); attr[:, :, 0] = a[:, None]
    verts, faces = grid_mesh(pts)
    obj = new_object("hammer", verts, faces, True)
    return obj, np.concatenate([attr.reshape(-1, 3), [[1, 0.5, 0], [1, 0.5, 0]]])

def build_caudal():
    # A long upper lobe with its notch near the tip, a short lower one.
    rows = [(-1.00, 0.850, -0.078, 0.866, -0.080, 0.0046),
            (-0.55, 0.806, -0.046, 0.848, -0.040, 0.0075),
            (-0.20, 0.766, -0.022, 0.836, -0.018, 0.012),
            (0.00, 0.752, -0.002, 0.830, -0.002, 0.014),
            (0.22, 0.778, 0.022, 0.846, 0.018, 0.012),
            (0.50, 0.842, 0.062, 0.890, 0.050, 0.009),
            (0.72, 0.908, 0.104, 0.942, 0.088, 0.0068),
            (0.83, 0.940, 0.124, 0.956, 0.109, 0.0056),
            (0.90, 0.964, 0.137, 0.980, 0.119, 0.0056),
            (1.00, 0.992, 0.152, 1.000, 0.142, 0.0048)]
    rows = [(q, 0.5 - ls, lz, 0.5 - ts, tz, th) for q, ls, lz, ts, tz, th in rows]
    return blade("caudal", rows, [0, 1, 0])

def build_dorsal():
    return upright("dorsal", DORSAL_S, float(BODY.top(0.32)) - 0.014, 0.142,
                   chord=[(0, 0.130), (0.2, 0.086), (0.5, 0.058), (0.8, 0.036), (1, 0.008)],
                   lead=[(0, -0.012), (0.2, 0.022), (0.5, 0.056), (0.8, 0.092), (1, 0.116)],
                   thick=[(0, 0.019), (0.5, 0.0095), (1, 0.0046)], nu=80)

def build_small(name, base_s, base_z, height, chord, sign=1):
    return upright(name, base_s, base_z, height,
                   chord=[(0, chord), (0.5, chord * 0.5), (1, 0.006)], lead=[(0, 0), (0.5, chord * 0.55), (1, chord * 1.05)],
                   thick=[(0, 0.011), (1, 0.0044)], sign=sign, nu=30)

def build_pectoral(sg):
    return limb("pectoral", (0.5 - 0.250, 0.048 * sg, -0.042), (-0.56, 0.76 * sg, -0.34), (-1.0, 0.0, -0.04), sg,
                length=0.122,
                chord=[(0, 0.066), (0.3, 0.052), (0.6, 0.037), (0.85, 0.023), (1, 0.007)],
                lead=[(0, -0.006), (0.4, 0.006), (0.7, 0.022), (1, 0.056)],
                thick=[(0, 0.015), (0.6, 0.008), (1, 0.0045)])

def build_pelvic(sg):
    return limb("pelvic", (0.5 - 0.555, 0.022 * sg, -0.027), (-0.66, 0.52 * sg, -0.54), (-1.0, 0.0, 0.0), sg,
                length=0.038, chord=[(0, 0.038), (0.6, 0.024), (1, 0.008)], lead=[(0, 0), (1, 0.026)],
                thick=[(0, 0.009), (1, 0.0045)], inside=0.016, nu=40)

def mouth_line(p):
    """A crescent under the head, its horns turned back."""
    s = 0.5 - p[:, 0]
    y = np.abs(p[:, 1])
    at = 0.076 + 0.030 * (y / 0.030) ** 2
    return gauss(s - at, 0.0034) * (1 - smooth(0.028, 0.034, y)) * (1 - smooth(-0.024, -0.016, p[:, 2]))

def nostrils(p):
    s = 0.5 - p[:, 0]
    y = np.abs(p[:, 1])
    return gauss(s - (0.0215 + 0.15 * (y - 0.100)), 0.0028) * gauss(y - 0.100, 0.010) * (1 - smooth(-0.010, -0.005, p[:, 2]))

def gill_field(p):
    s, around, height, rel = BODY.frame(p)
    lean = s - 0.013 * around
    slit = np.zeros(len(p))
    for i, g in enumerate(GILLS):
        slit = np.maximum(slit, gauss(lean - g, 0.0030) * band(-0.55, -0.38, 0.14, 0.36 - 0.015 * i, around))
    return slit * smooth(0.4, 0.65, rel)

def coarse(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    h = -0.0040 * mouth_line(p) - 0.0016 * nostrils(p)
    h += -0.0022 * gill_field(p) * body
    e = np.minimum(np.linalg.norm(p - EYE, axis=1), np.linalg.norm(p - EYE * MIRROR, axis=1))
    h += (part == 1) * (0.0030 * gauss(e, 0.0095) - 0.0014 * gauss(e - 0.0100, 0.0028))
    return h

def fine(p, part, attr):
    return (0.00018 * fbm(p * 26.0, 3, 2)
            - 0.0010 * mouth_line(p) - 0.0009 * gill_field(p) * (part == 0))

def paint(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    n = len(p)
    broad = fbm(p * 7.0, 21, 4); mid = fbm(p * 26.0, 22, 2)
    back = np.array([0.395, 0.362, 0.318]); white = np.array([0.775, 0.770, 0.740])
    col = np.broadcast_to(back, (n, 3)) * (1 + 0.075 * broad + 0.028 * mid)[:, None]
    # White below: along the flank on the trunk, the whole underside of the hammer and the paired fins.
    edge = pchip([(0.025, -0.02), (0.12, -0.08), (0.22, -0.12), (0.34, -0.06), (0.50, -0.10), (0.66, -0.14), (0.82, -0.02)])(s)
    under = 1 - smooth(-0.10, 0.10, around + 0.06 * mid + 0.05 * broad - edge)
    under = np.where(part == 1, 1 - smooth(-0.0075, -0.0035, p[:, 2] + 0.003 * np.abs(p[:, 1]) / SPAN + 0.0015 * mid), under)
    under = np.where(part == 2, (attr[:, 2] < 0) * (1 - 0.6 * smooth(0.72, 0.92, attr[:, 0])), under)
    under = np.where((part == 3) | (part == 4), 0.0, under)
    under = np.where(part == 5, smooth(-0.002, -0.012, p[:, 2]) * 0.25, under)
    col = mix(col, white * (1 + 0.025 * mid)[:, None], under)
    # The fins' tips, a little dusky.
    dusk = (part == 2) * smooth(0.75, 0.95, attr[:, 0]) * (attr[:, 2] >= 0) + (part == 3) * smooth(0.11, 0.155, p[:, 2])
    dusk = dusk + (part == 4) * smooth(0.14, 0.175, p[:, 2])
    col = col * (1 - 0.30 * np.clip(dusk, 0, 1))[:, None]
    col = mix(col, np.array([0.13, 0.11, 0.10]), np.clip(mouth_line(p) * 1.4, 0, 1))
    col = mix(col, np.array([0.20, 0.18, 0.16]), np.clip(nostrils(p) * 1.3, 0, 1))
    col = mix(col, np.array([0.22, 0.20, 0.18]), 0.75 * gill_field(p) * body)
    col = paint_eye(col, p, [EYE, EYE * MIRROR], EYE_R, (0.70, 0.66, 0.50), lid=1.75)
    return np.clip(col, 0, 1)

# ---------------- the picture (256 square) ----------------
# parts: 0 body, 1 hammer, 2 pectorals, 3 caudal, 4 first dorsal, 5 other small fins
atlas = Atlas()
# The two ends of the hammer, seen from the side: the eyes need their own patch there.
atlas.eye((0.010, 0.180, 0.122, 0.292), EYE, reach=0.016, half=0.032)
atlas.eye((0.136, 0.180, 0.248, 0.292), EYE * MIRROR, reach=0.016, half=0.032)
for up, rect in ((True, (0.010, 0.308, 0.493, 0.470)), (False, (0.507, 0.308, 0.990, 0.470))):
    atlas.add(rect,
              lambda c, n, part, attr, up=up: (part == 1) & ((n[:, 2] >= 0) == up),
              lambda q, ip: (0.5 + q[:, 1] / 0.290, (q[:, 0] - 0.370) / 0.135))
for left, rect in ((True, (0.010, 0.745, 0.990, 0.990)), (False, (0.010, 0.485, 0.990, 0.730))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 0) & ((c[:, 1] >= 0) == left),
              lambda q, ip: (np.interp(0.5 - q[:, 0], [0.025, 0.25, 0.82], [0, 0.34, 1]), (BODY.frame(q)[1] + 1) / 2))
for i, (sg, up) in enumerate(((1, True), (1, False), (-1, True), (-1, False))):
    atlas.add((0.010 + 0.165 * i, 0.012, 0.160 + 0.165 * i, 0.095),
              lambda c, n, part, attr, sg=sg, up=up: (part == 2) & ((c[:, 1] > 0) == (sg > 0)) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (ip(2)[:, 0], ip(2)[:, 1]))
for left, rect in ((True, (0.672, 0.155, 0.826, 0.292)), (False, (0.840, 0.155, 0.990, 0.292))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 3) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.74) / 0.27, (q[:, 2] + 0.085) / 0.245))
for left, rect in ((True, (0.264, 0.170, 0.455, 0.292)), (False, (0.469, 0.170, 0.658, 0.292))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 4) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.23) / 0.20, (q[:, 2] - 0.035) / 0.165))
for left, rect in ((True, (0.672, 0.012, 0.826, 0.140)), (False, (0.840, 0.012, 0.990, 0.140))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 5) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.53) / 0.19, (q[:, 2] + 0.062) / 0.115))

# ---------------- bones and motion ----------------
R = Rig()
AXIS = lambda s: (0.5 - s, 0.0, float(BODY.widest(min(s, 0.82))))
R.bone("body", None, AXIS(0.34))
R.bone("head", "body", AXIS(0.19))
TAIL_S = [0.46, 0.57, 0.67, 0.76]
TAIL = R.chain("tail", "body", [AXIS(s) for s in TAIL_S])
R.bone("caudal", TAIL[-1], (0.5 - 0.815, 0.0, 0.0))
R.bone("caudaltip", "caudal", (0.5 - 0.900, 0.0, 0.085))
for side, sg in (("L", 1), ("R", -1)):
    R.bone("pectoral" + side, "body", (0.5 - 0.250, 0.052 * sg, -0.043))

def weights(p, part, attr):
    s = np.clip(0.5 - p[:, 0], 0, 1)
    w = spine_weights(np.where(part == 3, np.minimum(s, 0.78), s), ["head", "body"] + TAIL, [0.0, 0.26] + TAIL_S)
    taken = {}
    tail = np.where(part == 3, smooth(0.775, 0.860, s + 0.25 * np.abs(p[:, 2])), 0.0)
    tip = np.where(part == 3, smooth(0.045, 0.125, p[:, 2]), 0.0)
    taken["caudal"] = tail * (1 - tip)
    taken["caudaltip"] = tail * tip
    for side, sg in (("L", 1), ("R", -1)):
        taken["pectoral" + side] = np.where((part == 2) & (p[:, 1] * sg > 0), smooth(0.04, 0.38, attr[:, 0]), 0.0)
    return give_way(w, taken)

STOPS = [0.34] + TAIL_S + [1.0]
def pose(t):
    lag = 3.4
    turns, loc = beat(t, STOPS, lambda s: 0.008 + 0.082 * smooth(0.26, 1.0, s) ** 1.45, lag, "y")
    # The broad head sweeps a little from side to side as it searches.
    out = {"body": Pose(rot=turns[0], loc=loc),
           "head": Pose(rot=Quaternion().slerp(turns[0].inverted(), 0.55) @ turn("z", 0.075 * math.sin(t + 2.2)))}
    for n, q in zip(TAIL, turns[1:]):
        out[n] = Pose(rot=q)
    out["caudal"] = Pose(rot=turn("z", 0.22 * math.cos(t - lag * (0.84 - 0.34) - 0.2)))
    out["caudaltip"] = Pose(rot=turn("z", 0.16 * math.cos(t - lag * (0.95 - 0.34) - 0.5)) @ turn("x", 0.09 * math.cos(t - lag * 0.55)))
    for side, sg in (("L", 1), ("R", -1)):
        out["pectoral" + side] = Pose(rot=turn("x", sg * 0.065 * math.sin(t - 1.0 - 0.5 * sg)) @ turn("y", 0.04 * math.cos(t - 1.0)))
    return out

finish("hammerhead", STAGE,
       [(*BODY.build(nu=380, nv=168), 0), (*build_hammer(), 1), (*build_pectoral(1), 2), (*build_pectoral(-1), 2),
        (*build_caudal(), 3), (*build_dorsal(), 4),
        (*build_small("dorsal2", 0.640, float(BODY.top(0.665)) - 0.007, 0.030, 0.038), 5),
        (*build_small("anal", 0.650, float(BODY.bottom(0.67)) + 0.005, 0.028, 0.038, -1), 5),
        (*build_pelvic(1), 5), (*build_pelvic(-1), 5)],
       coarse, fine, paint, atlas.chart, atlas.uv, R, weights, [Clip("swim", 1.6, 16, pose)],
       near=1150, far=250, colour_size=(256, 256), normal_size=(256, 256))
