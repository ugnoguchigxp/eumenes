"""ジンベエザメ。blender --background --factory-startup --python whaleshark.py -- [shape|full]

One unit long (snout to the tip of the upper tail lobe), +X to the head, +Z up, +Y to its left.
`s` is the distance from the snout.
"""
import sys, os, math
import numpy as np
from mathutils import Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import *
from rig import *
from finish import finish
from whales_kit import *

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGE = argv[0] if argv else "full"
fresh(".")

# ---------------- the outline ----------------
BODY = Body(
    top=[(0, 0.008), (0.006, 0.016), (0.025, 0.026), (0.07, 0.038), (0.14, 0.057), (0.23, 0.076), (0.33, 0.083),
         (0.44, 0.072), (0.55, 0.054), (0.65, 0.037), (0.74, 0.022), (0.80, 0.017), (0.84, 0.012)],
    bottom=[(0, -0.022), (0.006, -0.031), (0.025, -0.040), (0.07, -0.048), (0.14, -0.058), (0.23, -0.072),
            (0.33, -0.075), (0.44, -0.062), (0.55, -0.044), (0.65, -0.029), (0.74, -0.018), (0.80, -0.014), (0.84, -0.010)],
    # A very broad flat head, its front nearly straight across.
    wide=[(0, 0.060), (0.006, 0.072), (0.025, 0.083), (0.06, 0.088), (0.12, 0.087), (0.20, 0.084), (0.30, 0.088),
          (0.40, 0.078), (0.50, 0.060), (0.60, 0.044), (0.70, 0.029), (0.77, 0.020), (0.84, 0.010)],
    widest=[(0, -0.006), (0.1, -0.006), (0.3, -0.014), (0.5, -0.008), (0.84, 0.0)],
    n_top=[(0, 2.9), (0.1, 2.6), (0.3, 2.3), (0.6, 2.0), (0.84, 1.8)],
    n_bottom=[(0, 3.2), (0.1, 3.0), (0.3, 2.6), (0.6, 2.1), (0.84, 1.8)])

MOUTH_Z = -0.008
EYE = BODY.side_point(0.040, 0.000)
EYE_R = 0.0058
GILLS = [0.172, 0.190, 0.208, 0.226, 0.243]
# The three ridges of each flank, as `around` (0 the widest line, 1 the back) by s.
RIDGES = [pchip([(0.17, 0.62), (0.35, 0.60), (0.55, 0.52), (0.72, 0.40), (0.80, 0.25)]),
          pchip([(0.25, 0.34), (0.40, 0.30), (0.55, 0.20), (0.70, 0.08), (0.80, 0.02)]),
          pchip([(0.27, 0.08), (0.40, 0.00), (0.55, -0.06), (0.70, -0.04), (0.80, 0.0)])]

def build_caudal():
    # A crescent with a long upper lobe: stations from the lower tip to the upper one.
    rows = [(-1.00, 0.928, -0.098, 0.944, -0.100, 0.0046),
            (-0.60, 0.860, -0.064, 0.908, -0.062, 0.008),
            (-0.25, 0.800, -0.028, 0.872, -0.024, 0.014),
            (0.00, 0.782, 0.001, 0.860, 0.004, 0.018),
            (0.25, 0.805, 0.032, 0.884, 0.034, 0.015),
            (0.55, 0.868, 0.078, 0.928, 0.066, 0.011),
            (0.80, 0.932, 0.122, 0.966, 0.108, 0.0075),
            (1.00, 0.996, 0.158, 1.000, 0.154, 0.0046)]
    rows = [(q, 0.5 - ls, lz, 0.5 - ts, tz, th) for q, ls, lz, ts, tz, th in rows]
    obj, attr = blade("caudal", rows, [0, 1, 0])
    return obj, attr

def build_dorsal1():
    return upright("dorsal", 0.465, float(BODY.top(0.53)) - 0.012, 0.118,
                   chord=[(0, 0.125), (0.25, 0.082), (0.55, 0.052), (0.85, 0.028), (1, 0.008)],
                   lead=[(0, -0.008), (0.25, 0.030), (0.55, 0.064), (0.85, 0.096), (1, 0.110)],
                   thick=[(0, 0.022), (0.5, 0.011), (1, 0.0046)], nu=70)

def build_small(name, base_s, base_z, height, chord, sign=1):
    return upright(name, base_s, base_z, height,
                   chord=[(0, chord), (0.5, chord * 0.52), (1, 0.006)], lead=[(0, 0), (0.5, chord * 0.48), (1, chord * 0.92)],
                   thick=[(0, 0.012), (1, 0.0044)], sign=sign, nu=30)

def build_pectoral(sg):
    return limb("pectoral", (0.5 - 0.262, 0.074 * sg, -0.048), (-0.50, 0.82 * sg, -0.30), (-1.0, 0.0, -0.05), sg,
                length=0.180,
                chord=[(0, 0.090), (0.25, 0.073), (0.5, 0.057), (0.75, 0.040), (0.92, 0.024), (1, 0.008)],
                lead=[(0, -0.008), (0.3, 0.004), (0.55, 0.020), (0.8, 0.048), (1, 0.085)],
                thick=[(0, 0.018), (0.6, 0.009), (1, 0.0046)])

def build_pelvic(sg):
    return limb("pelvic", (0.5 - 0.615, 0.030 * sg, -0.033), (-0.62, 0.55 * sg, -0.56), (-1.0, 0.0, 0.0), sg,
                length=0.045, chord=[(0, 0.045), (0.6, 0.028), (1, 0.008)], lead=[(0, 0), (1, 0.030)],
                thick=[(0, 0.010), (1, 0.0045)], inside=0.02, nu=40)

def mouth_line(p):
    """A wide slot across the front of the head, its corners turning back under the eyes."""
    s = 0.5 - p[:, 0]
    w = float(BODY.wide(0.01))
    z = MOUTH_Z - 0.006 * smooth(0.012, 0.040, s)
    return (1 - smooth(0.036, 0.046, s)) * gauss(p[:, 2] - z, 0.0036)

def ridge_field(p):
    s, around, height, rel = BODY.frame(p)
    out = np.zeros(len(p))
    for i, line in enumerate(RIDGES):
        a, b = line_ends = ((0.17, 0.80), (0.25, 0.80), (0.27, 0.82))[i]
        show = band(a, a + 0.07, b - 0.05, b, s)
        out = np.maximum(out, show * gauss(around - line(np.clip(s, a, b)), 0.055 + 0.03 * smooth(0.6, 0.8, s)))
    return out

def gill_field(p):
    """(the slit's dark, the flap's pale edge) on each side behind the head."""
    s, around, height, rel = BODY.frame(p)
    lean = s - 0.016 * around
    slit = np.zeros(len(p)); edge = np.zeros(len(p))
    for i, g in enumerate(GILLS):
        tall = band(-0.50 - 0.02 * i, -0.34, 0.22, 0.42 - 0.02 * i, around)
        slit = np.maximum(slit, gauss(lean - g, 0.0030) * tall)
        edge = np.maximum(edge, gauss(lean - g + 0.0065, 0.0032) * tall)
    side = smooth(0.4, 0.65, rel)
    return slit * side, edge * side

def coarse(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    h = -0.0075 * mouth_line(p) * body
    h += body * 0.0026 * gauss(p[:, 2] - (MOUTH_Z + 0.008), 0.0050) * (1 - smooth(0.015, 0.04, s))
    h += body * 0.0048 * ridge_field(p)
    slit, edge = gill_field(p)
    h += body * (0.0016 * edge - 0.0028 * slit)
    e = np.linalg.norm(p - EYE, axis=1)
    mirrored = np.linalg.norm(p - EYE * np.array([1, -1, 1]), axis=1)
    e = np.minimum(e, mirrored)
    h += body * (0.0026 * gauss(e, 0.010) - 0.0018 * gauss(e - 0.0090, 0.0028))
    # The nostrils at the corners of the upper lip.
    h -= body * 0.0022 * gauss(s - 0.004, 0.006) * gauss(np.abs(p[:, 1]) - 0.050, 0.006) * gauss(p[:, 2] - 0.006, 0.004)
    return h

def fine(p, part, attr):
    slit, edge = gill_field(p)
    return (0.00045 * fbm(p * 40.0, 3, 3) + 0.00015 * fbm(p * 210.0, 5, 2)
            - 0.0012 * slit * (part == 0) - 0.0010 * mouth_line(p) * (part == 0))

def spots(p, u, v, du, dv, radius, seed, drop=0.15, jitter=0.28):
    """Irregular spots on a loose lattice: cells du by dv, each spot moved by up to `jitter` of its
    cell, 0.5 to 1.3 times `radius`, a little out of round, and some left out. 0..1 per point."""
    cu = np.floor(u / du).astype(np.int64) + 1000; cv = np.floor(v / dv).astype(np.int64) + 1000
    ragged = 1 + 0.22 * fbm(p * 150.0, seed + 9, 2)
    out = np.zeros(len(u))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            a, b = cu + i, cv + j
            rnd = lambda k: lib._hash(a, b, a * 0, seed + k)
            x = (u / du - (a - 1000) - 0.5 - (rnd(1) - 0.5) * 2 * jitter) * du
            y = (v / dv - (b - 1000) - 0.5 - (rnd(2) - 0.5) * 2 * jitter) * dv
            turn_ = rnd(3) * np.pi
            c, sn = np.cos(turn_), np.sin(turn_)
            long = 0.85 + 0.45 * rnd(4)
            d = np.hypot((c * x + sn * y) / long, (c * y - sn * x) * long) * ragged
            r = radius * (0.5 + 0.8 * rnd(5))
            out = np.maximum(out, (1 - smooth(r * 0.78, r * 1.18, d)) * (rnd(6) >= drop))
    return out

# The lattice runs in cells, not lengths: close and small at the head, wide and large towards the tail.
ALONG = np.linspace(0.0, 0.86, 2000)
PITCH = np.interp(ALONG, [0, 0.06, 0.13, 0.25, 0.50, 0.66, 0.84], [0.012, 0.0145, 0.022, 0.032, 0.040, 0.044, 0.038])
CELL_AT = np.concatenate([[0], np.cumsum((ALONG[1] - ALONG[0]) / PITCH[1:])])

def paint(p, part, attr):
    s, around, height, rel = BODY.frame(p)
    body = part == 0
    n = len(p)
    cloud = fbm(p * 5.0, 21, 3); mid = fbm(p * 22.0, 22, 2)
    # The ground: large uneven patches, never one blue.
    tone = 1 + 0.17 * cloud + 0.04 * mid
    back = np.array([0.235, 0.300, 0.355]); white = np.array([0.775, 0.785, 0.765]); pale = np.array([0.680, 0.720, 0.725])
    col = np.broadcast_to(back, (n, 3)) * tone[:, None]
    left = p[:, 1] >= 0
    bend = fbm(p * 16.0, 27, 2); bend2 = fbm(p * 16.0, 28, 2)
    # The way round as a length, for a flat-topped section: up the flank, then in across the back.
    zc = BODY.widest(s)
    rise = p[:, 2] - zc
    v = rise + np.where(rise >= 0, 1.0, -1.0) * np.maximum(BODY.wide(s) - np.abs(p[:, 1]), 0) + 0.005 * bend2 + np.where(left, 0.0, 0.006)
    u = np.interp(s + 0.005 * bend, ALONG, CELL_AT)
    pitch = np.interp(s, ALONG, PITCH)
    # Pale bars across the trunk only, faint and broken; hardly any line along it.
    across = u + 0.22 * fbm(p * 13.0, 29, 2)
    bars = (1 - smooth(0.04, 0.17, np.abs(across - np.round(across)))) * smooth(0.36, 0.66, vnoise(p * np.array([20.0, 34.0, 34.0]), 63))
    along = v / (pitch * 0.82)
    rows = (1 - smooth(0.03, 0.12, np.abs(along - np.round(along)))) * smooth(0.55, 0.75, vnoise(p * 22.0, 64))
    lattice = band(0.11, 0.19, 0.72, 0.82, s) * body
    col = mix(col, pale * 0.86, np.clip(bars * 0.34 + rows * 0.06, 0, 0.36) * lattice)
    # Spots on the trunk and head: the size follows the lattice's pitch.
    radius = np.interp(s, [0, 0.06, 0.13, 0.25, 0.50, 0.70, 0.84], [0.0027, 0.0030, 0.0042, 0.0060, 0.0074, 0.0077, 0.0062])
    spot = np.zeros(n)
    for side, k in ((left, 100), (~left, 200)):
        if side.any():
            q = p[side]
            spot[side] = spots(q, u[side] * pitch[side], v[side], pitch[side], pitch[side] * 0.82, radius[side], k, 0.15)
    front = s < 0.016      # the blunt front, seen from ahead: there s does not run across the face
    if front.any():
        q = p[front]
        spot[front] = spots(q, q[:, 1], q[:, 2], 0.012, 0.010, 0.0027, 300, 0.12)
    col = mix(col, pale, spot * body * 0.93)
    # The fins: smaller spots, unevenly strewn.
    for k, pick, vv in ((1, part == 1, 1), (2, (part != 0) & (part != 1), 2)):
        if pick.any():
            q = p[pick]
            finspot = spots(q, q[:, 0] + 0.004 * bend[pick], q[:, vv] + 0.004 * bend2[pick], 0.020, 0.018, 0.0036, 400 + k, 0.22)
            col[pick] = mix(col[pick], pale * 0.93, finspot * 0.82)
    # White below: the throat and belly, the edge broken up.
    edge = pchip([(0, -0.22), (0.06, -0.26), (0.17, -0.24), (0.27, -0.30), (0.45, -0.18), (0.65, -0.16), (0.84, -0.12)])(s)
    under = (1 - smooth(-0.09, 0.09, around + 0.07 * mid + 0.06 * cloud - edge)) * body
    under = np.where(part == 1, (attr[:, 2] < 0) * (0.85 - 0.5 * smooth(0.7, 1.0, attr[:, 0])), under)
    col = mix(col, white * (1 + 0.03 * mid)[:, None], under)
    # The mouth: a dark slot under a pale upper lip.
    lip = gauss(p[:, 2] - (MOUTH_Z - 0.010), 0.0042) * (1 - smooth(0.02, 0.04, s)) * body
    col = mix(col, white * 0.92, 0.55 * lip)
    col = mix(col, np.array([0.055, 0.070, 0.085]), np.clip(mouth_line(p) * 1.45, 0, 1) * body)
    slit, edge2 = gill_field(p)
    col = mix(col, pale * 0.9, 0.45 * edge2 * body)
    col = mix(col, np.array([0.085, 0.110, 0.135]), np.clip(slit * 1.2, 0, 1) * body)
    nostril = gauss(s - 0.004, 0.004) * gauss(np.abs(p[:, 1]) - 0.050, 0.0045) * gauss(p[:, 2] - 0.006, 0.0028) * body
    col = mix(col, np.array([0.07, 0.085, 0.10]), 0.85 * nostril)
    col = paint_eye(col, p, [EYE, EYE * np.array([1, -1, 1])], EYE_R, (0.62, 0.66, 0.68), lid=1.75)
    return np.clip(col, 0, 1)

# ---------------- the picture ----------------
# parts: 0 body, 1 pectorals, 2 caudal, 3 first dorsal, 4 other small fins
atlas = Atlas()
atlas.add((0.012, 0.235, 0.300, 0.400),
          lambda c, n, part, attr: (part == 0) & (n[:, 0] > 0.60) & (c[:, 0] > 0.455),
          lambda q, ip: (0.5 + q[:, 1] / 0.170, (q[:, 2] + 0.052) / 0.090))
for left, rect in ((True, (0.012, 0.710, 0.988, 0.988)), (False, (0.012, 0.415, 0.988, 0.690))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 0) & ((c[:, 1] >= 0) == left),
              lambda q, ip: (np.interp(0.5 - q[:, 0], [0, 0.07, 0.25, 0.845], [0, 0.125, 0.34, 1]), (BODY.frame(q)[1] + 1) / 2))
for i, (sg, up) in enumerate(((1, True), (1, False), (-1, True), (-1, False))):
    atlas.add((0.012 + 0.165 * i, 0.012, 0.162 + 0.165 * i, 0.118),
              lambda c, n, part, attr, sg=sg, up=up: (part == 1) & ((c[:, 1] > 0) == (sg > 0)) & ((attr[:, 2] >= 0) == up),
              lambda q, ip: (ip(1)[:, 0], ip(1)[:, 1]))
for left, rect in ((True, (0.672, 0.205, 0.828, 0.400)), (False, (0.838, 0.205, 0.988, 0.400))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 2) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.77) / 0.24, (q[:, 2] + 0.105) / 0.27))
for left, rect in ((True, (0.315, 0.235, 0.485, 0.400)), (False, (0.497, 0.235, 0.660, 0.400))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 3) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.44) / 0.17, (q[:, 2] - 0.035) / 0.145))
for left, rect in ((True, (0.672, 0.012, 0.828, 0.190)), (False, (0.838, 0.012, 0.988, 0.190))):
    atlas.add(rect,
              lambda c, n, part, attr, left=left: (part == 4) & ((c[:, 1] >= 0) == left),
              lambda q, ip: ((0.5 - q[:, 0] - 0.59) / 0.19, (q[:, 2] + 0.072) / 0.130))

# ---------------- bones and motion ----------------
R = Rig()
AXIS = lambda s: (0.5 - s, 0.0, float(BODY.widest(min(s, 0.84))))
R.bone("body", None, AXIS(0.36))
R.bone("head", "body", AXIS(0.24))
TAIL_S = [0.47, 0.57, 0.66, 0.74, 0.80]
TAIL = R.chain("tail", "body", [AXIS(s) for s in TAIL_S])
R.bone("caudal", TAIL[-1], (0.5 - 0.845, 0.0, 0.0))
R.bone("caudaltip", "caudal", (0.5 - 0.915, 0.0, 0.085))
for side, sg in (("L", 1), ("R", -1)):
    R.bone("pectoral" + side, "body", (0.5 - 0.262, 0.076 * sg, -0.048))

def weights(p, part, attr):
    s = np.clip(0.5 - p[:, 0], 0, 1)
    w = spine_weights(np.where(part == 2, np.minimum(s, 0.82), s), ["head", "body"] + TAIL, [0.0, 0.30] + TAIL_S)
    taken = {}
    tail = np.where(part == 2, smooth(0.815, 0.885, s + 0.25 * np.abs(p[:, 2])), 0.0)
    tip = np.where(part == 2, smooth(0.045, 0.125, p[:, 2]), 0.0)
    taken["caudal"] = tail * (1 - tip)
    taken["caudaltip"] = tail * tip
    for side, sg in (("L", 1), ("R", -1)):
        taken["pectoral" + side] = np.where((part == 1) & (p[:, 1] * sg > 0), smooth(0.04, 0.36, attr[:, 0]), 0.0)
    return give_way(w, taken)

STOPS = [0.36] + TAIL_S + [1.0]
def pose(t):
    # Side to side, slow and heavy: the wave grows down the tail stock, the tail's tip comes last.
    lag = 3.2
    turns, loc = beat(t, STOPS, lambda s: 0.007 + 0.070 * smooth(0.28, 1.0, s) ** 1.5, lag, "y")
    out = {"body": Pose(rot=turns[0], loc=loc),
           "head": Pose(rot=Quaternion().slerp(turns[0].inverted(), 0.65) @ turn("z", 0.022 * math.sin(t + 2.1)))}
    for n, q in zip(TAIL, turns[1:]):
        out[n] = Pose(rot=q)
    out["caudal"] = Pose(rot=turn("z", 0.20 * math.cos(t - lag * (0.86 - 0.36) - 0.2)))
    out["caudaltip"] = Pose(rot=turn("z", 0.14 * math.cos(t - lag * (0.96 - 0.36) - 0.5)) @ turn("x", 0.08 * math.cos(t - lag * 0.55)))
    for side, sg in (("L", 1), ("R", -1)):
        out["pectoral" + side] = Pose(rot=turn("x", sg * 0.055 * math.sin(t - 1.0 - 0.5 * sg)) @ turn("y", 0.03 * math.cos(t - 1.0)))
    return out

finish("whaleshark", STAGE,
       [(*BODY.build(nu=420, nv=192), 0), (*build_pectoral(1), 1), (*build_pectoral(-1), 1), (*build_caudal(), 2),
        (*build_dorsal1(), 3),
        (*build_small("dorsal2", 0.690, float(BODY.top(0.715)) - 0.008, 0.038, 0.050), 4),
        (*build_small("anal", 0.700, float(BODY.bottom(0.72)) + 0.006, 0.030, 0.042, -1), 4),
        (*build_pelvic(1), 4), (*build_pelvic(-1), 4)],
       coarse, fine, paint, atlas.chart, atlas.uv, R, weights, [Clip("swim", 4.5, 16, pose)],
       near=2400, far=400, normal_size=(256, 256))
