"""リュウグウノツカイ。bun make.ts oarfish から作る。

体長1（突き出た口 +0.5 から尾の先 -0.5 まで）。+X 頭、+Z 背、+Y 左。静止の姿はまっすぐ。
帯のような体、頭から尾まで続く赤い背びれ（体の輪と同じ細かさの帯）、頭の上の赤い条、先が櫂になった2本の腹びれ。
背骨の鎖が体の波を、その子の骨が背びれの速く細かい波を出す。
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from pieces import Sheet, round_piece

fresh(".")
sheet = Sheet((512, 128), (256, 64), rough=0.42)

def col(*c):
    return np.array(c, float)

# ---------------- the outline, by the share s of the way from the mouth to the tail ----------------
TOP = pchip([(0.022, 0.010), (0.030, 0.022), (0.045, 0.031), (0.075, 0.0345), (0.14, 0.033), (0.30, 0.030),
             (0.50, 0.025), (0.70, 0.0185), (0.85, 0.0112), (0.95, 0.0062), (1.0, 0.0016)])
BOTTOM = pchip([(0.022, -0.013), (0.032, -0.021), (0.055, -0.027), (0.10, -0.031), (0.18, -0.0315), (0.35, -0.028),
                (0.55, -0.022), (0.72, -0.016), (0.87, -0.0095), (0.96, -0.0048), (1.0, -0.0016)])
WIDE = pchip([(0.022, 0.0070), (0.04, 0.0110), (0.09, 0.0122), (0.20, 0.0108), (0.45, 0.0092), (0.70, 0.0068),
              (0.88, 0.0042), (1.0, 0.0010)])
FIN_H = pchip([(0.035, 0.010), (0.07, 0.026), (0.12, 0.031), (0.35, 0.031), (0.60, 0.028), (0.80, 0.022),
               (0.93, 0.013), (0.99, 0.004)])

_top, _bottom, _wide = TOP, BOTTOM, WIDE
TOP = lambda s: _top(s) * 0.86
BOTTOM = lambda s: _bottom(s) * 0.86
WIDE = lambda s: _wide(s) * 0.86

# ---------------- bones ----------------
R = Rig()
JOINTS = [0.18, 0.262, 0.344, 0.426, 0.508, 0.590, 0.672, 0.754, 0.836, 0.918, 1.0]
R.bone("body", None, (0.5 - JOINTS[0], 0, 0))
SPINE = R.chain("spine", "body", [(0.5 - s, 0, 0) for s in JOINTS[:-1]])
SPINE_STOPS = [0.0] + JOINTS[:-1]
FIN_S = [0.060 + i * 0.0825 for i in range(12)]
FIN = []
for i, s in enumerate(FIN_S):
    under = "body" if s < JOINTS[0] else SPINE[max(k for k in range(len(SPINE)) if JOINTS[k] <= s)]
    FIN.append(R.bone(f"fin{i + 1}", under, (0.5 - s, 0, float(TOP(s)) - 0.002)))
CREST = [R.bone("crest1", "body", (0.5 - 0.038, 0, 0.030)), R.bone("crest2", "body", (0.5 - 0.070, 0, 0.033))]
PEL_ROOT = np.array([0.5 - 0.095, 0.004, -0.0225])
PEL = {}
for side, sg in (("L", 1), ("R", -1)):
    PEL[side] = R.chain("pelvic" + side, "body", [tuple(PEL_ROOT * [1, sg, 1]), (0.5 - 0.215, 0.026 * sg, -0.088)])

def spine_weights(s):
    return dict(zip(["body"] + SPINE, share(s, SPINE_STOPS, 0.5)))

def body_weights(P, u, v):
    return spine_weights(0.5 - P[:, 0])

# ---------------- colour ----------------
def silver(P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    s = 0.5 - x
    broad = fbm(P * 9.0, 11, 3); mid = fbm(P * np.array([40.0, 60.0, 60.0]), 12, 3)
    c = mix(col(0.69, 0.715, 0.735), col(0.415, 0.465, 0.525), smooth(0.000, 0.026, z + 0.008 * broad))
    c = mix(c, col(0.79, 0.80, 0.80), smooth(-0.004, -0.022, z + 0.006 * mid))
    c = c * (1 + 0.09 * broad + 0.022 * mid)[:, None]
    # Dark slanting spots and short strokes along the flanks, thinning towards the tail.
    a = x * 0.80 + z * 0.60; b = z * 0.80 - x * 0.60
    strokes = smooth(0.70, 0.80, vnoise(np.stack([a * 150.0, b * 46.0, y * 0.0], axis=1), 13))
    dots = smooth(0.74, 0.83, vnoise(np.stack([x * 100.0, z * 125.0, y * 0.0], axis=1), 14))
    band = smooth(-0.026, -0.012, z) * (1 - smooth(0.016, 0.028, z))
    where = smooth(0.09, 0.16, s) * (1 - 0.65 * smooth(0.55, 0.95, s))
    c = mix(c, col(0.175, 0.200, 0.255), np.clip(strokes + dots, 0, 1) * band * where * 0.88)
    return c

def head_paint(P):
    x, z = P[:, 0], P[:, 2]
    s = 0.5 - x
    c = silver(P)
    # A dark forehead, the edge of the gill cover, the slant of the jaw.
    c = mix(c, col(0.30, 0.34, 0.41), smooth(0.012, 0.030, z) * (1 - smooth(0.07, 0.13, s)))
    gill = np.hypot((s - 0.070) / 1.15, z + 0.002) - 0.031
    c = mix(c, col(0.25, 0.27, 0.32), 0.85 * np.exp(-(gill / 0.0022) ** 2) * smooth(0.075, 0.095, s))
    c = mix(c, col(0.84, 0.84, 0.82), 0.6 * np.exp(-((gill + 0.0045) / 0.0022) ** 2) * smooth(0.075, 0.095, s))
    jaw = np.exp(-((z - (-0.004 - 0.55 * (s - 0.022))) / 0.0024) ** 2) * (1 - smooth(0.048, 0.060, s))
    return mix(c, col(0.19, 0.19, 0.23), 0.8 * jaw)

RED, RED_DARK, RED_PALE = col(0.655, 0.270, 0.250), col(0.455, 0.170, 0.175), col(0.760, 0.475, 0.425)

# ---------------- the body ----------------
RINGS = np.array([0.022, 0.030, 0.040, 0.050, 0.062, 0.076, 0.093, 0.115, 0.140]
                 + list(np.linspace(0.18, 0.93, 30)) + [0.965, 1.0])
def body(u, v):
    a = 2 * np.pi * v - np.pi / 2
    mid, high = (TOP(u) + BOTTOM(u)) / 2, (TOP(u) - BOTTOM(u)) / 2
    return np.stack([0.5 - u, np.cos(a) * WIDE(u), mid + np.sin(a) * high], axis=1)
def skin_bumps(P, u, v):
    return 0.00024 * fbm(P * 150.0, 5, 2) + 0.00030 * np.sin((P[:, 0] * 0.8 + P[:, 2] * 0.6) * 2 * np.pi / 0.011) * smooth(0.12, 0.2, u)
sheet.add(body, len(RINGS), 10, (0.0, 0.40, 1.0, 1.0), body_weights, lambda P, u, v: head_paint(P), skin_bumps,
          far=([0.022, 0.045, 0.09, 0.18, 0.30, 0.42, 0.54, 0.66, 0.78, 0.89, 1.0], 6), us=RINGS, cap=(True, True))

# ---------------- the mouth that is thrust out ----------------
mouth = round_piece(lambda u: np.stack([0.466 + 0.034 * u, 0 * u, -0.0055 + 0.0062 * u ** 1.4], axis=1),
                    lambda u: (np.interp(u, [0, 0.55, 0.85, 1], [0.0090, 0.0070, 0.0078, 0.0058]),
                               np.interp(u, [0, 0.55, 0.85, 1], [0.0150, 0.0100, 0.0105, 0.0078])))
def mouth_paint(P, u, v):
    c = head_paint(P)
    c = mix(c, col(0.62, 0.50, 0.50), smooth(0.66, 0.84, u))
    return mix(c, col(0.075, 0.050, 0.065), smooth(0.93, 0.99, u))
sheet.add(mouth, 4, 8, (0.66, 0.0, 0.78, 0.12), "body", mouth_paint, far=(2, 4), cap=(False, True))

# ---------------- eyes ----------------
EYE_R, EYE_S, EYE_Z = 0.0132, 0.047, 0.006
for sg in (1, -1):
    ey = float(WIDE(EYE_S)) - 0.0028
    def eye(u, v, sg=sg, ey=ey):
        a = u * np.pi * 0.56; b = 2 * np.pi * v
        return np.stack([0.5 - EYE_S + EYE_R * np.sin(a) * np.cos(b), sg * (ey + EYE_R * np.cos(a) * 0.52), EYE_Z + EYE_R * np.sin(a) * np.sin(b)], axis=1)
    def eye_paint(P, u, v):
        c = mix(col(0.025, 0.028, 0.040), col(0.80, 0.77, 0.62), smooth(0.44, 0.52, u))
        c = mix(c, col(0.22, 0.25, 0.30), smooth(0.76, 0.84, u))
        d = np.hypot(u * np.cos(2 * np.pi * v) - 0.20, u * np.sin(2 * np.pi * v) - 0.22)
        return mix(c, col(0.95, 0.96, 0.97), np.exp(-(d / 0.11) ** 2))
    sheet.add(eye, 5, 10, (0.52, 0.0, 0.64, 0.12), "body", eye_paint, far=(3, 5), paint=sg > 0)

# ---------------- the fin along the whole back ----------------
FIN_RINGS = np.concatenate([[0.035, 0.050, 0.068, 0.090], np.linspace(0.118, 0.955, 50), [0.975, 0.990]])
def ragged(s):
    """The rays' tips stand a little apart from the web between them."""
    return 1 + 0.11 * np.cos(s * 2 * np.pi / 0.0335) * (1 - smooth(0.90, 0.98, s))
def fin(u, v):
    q = 1 - np.abs(2 * v - 1)                  # 0 at the foot on either side, 1 at the edge
    side = np.where(v < 0.5, 1.0, -1.0) * (1 - q)
    s = u + 0.010 * q                            # the rays lean aft
    foot = TOP(u) - 0.0030
    return np.stack([0.5 - s, side * np.minimum(0.0026, WIDE(u) * 0.6), foot + (FIN_H(u) * ragged(u) + 0.0030) * q], axis=1)
def fin_weights(P, u, v):
    q = 1 - np.abs(2 * v - 1)
    out = smooth(0.0, 0.85, q)
    w = {n: x * (1 - out) for n, x in spine_weights(u).items()}
    for n, x in zip(FIN, share(u, [0.0] + [(FIN_S[i - 1] + FIN_S[i]) / 2 for i in range(1, 12)], 0.5)):
        w[n] = x * out
    return w
def fin_paint(P, u, v):
    q = 1 - np.abs(2 * v - 1)
    ray = 0.5 + 0.5 * np.cos((u + 0.010 * q * 0.0) * 2 * np.pi / 0.01675)
    c = mix(RED, RED_PALE, smooth(0.35, 0.9, q) * (1 - smooth(0.3, 0.7, ray)) * 0.85)
    c = mix(c, RED_DARK, smooth(0.55, 0.95, ray) * 0.65 + 0.5 * smooth(0.86, 0.98, q))
    return mix(c, col(0.56, 0.44, 0.47), 0.65 * (1 - smooth(0.02, 0.30, q)))
sheet.add(fin, len(FIN_RINGS), 5, (0.0, 0.16, 1.0, 0.36), fin_weights, fin_paint,
          lambda P, u, v: 0.0007 * np.cos(u * 2 * np.pi / 0.01675), closed=False, us=FIN_RINGS,
          far=([0.035, 0.09, 0.16, 0.24, 0.33, 0.42, 0.51, 0.60, 0.69, 0.78, 0.86, 0.93, 0.99], 3))

# ---------------- the crest's long red rays ----------------
# (where it stands, how high, how far back, how far to the side, width of its flag, bone)
RAYS = [(0.030, 0.150, 0.045, 0.006, 0.0085, 0), (0.037, 0.172, 0.078, -0.008, 0.0095, 0), (0.045, 0.160, 0.112, 0.012, 0.0085, 0),
        (0.054, 0.128, 0.122, -0.012, 0.0070, 1), (0.064, 0.100, 0.122, 0.009, 0.0040, 1), (0.075, 0.075, 0.112, -0.007, 0.0034, 1),
        (0.087, 0.056, 0.095, 0.004, 0.0030, 1)]
for k, (s, up, back, aside, flag, bone) in enumerate(RAYS):
    def axis(u, s=s, up=up, back=back, aside=aside):
        foot = float(TOP(s)) - 0.004
        return np.stack([0.5 - s - back * u ** 1.7, aside * u ** 1.5, foot + up * (1.25 * u - 0.25 * u ** 3)], axis=1)
    wide = lambda u, flag=flag: (0.0011 * (1 - 0.6 * u),
                                 np.interp(u, [0, 0.55, 0.72, 0.87, 1], [0.0038, 0.0024, 0.0026, 1.0, 0.0006]) * 1.0)
    def radius(u, flag=flag):
        across = 0.0012 * (1 - 0.55 * u)
        along = np.interp(u, [0, 0.45, 0.68, 0.86, 1], [0.0042, 0.0026, 0.0028, flag, 0.0008])
        return across, along
    ray = round_piece(axis, radius, up=(1, 0, 0))
    def held(P, u, v, bone=bone):
        k_ = smooth(0.04, 0.45, u)
        return {CREST[bone]: k_, "body": 1 - k_}
    sheet.add(ray, 7, 3, (0.0, 0.0, 0.24, 0.12), held, lambda P, u, v: mix(mix(RED, RED_PALE, 0.35 * smooth(0.3, 0.6, u)), RED_DARK, smooth(0.70, 0.86, u)),
              far=(3, 3) if k in (0, 2, 4) else None, paint=k == 0, us=[0, 0.18, 0.38, 0.58, 0.74, 0.87, 1.0])

# ---------------- the two thread-like pelvic fins, each ending in an oar ----------------
for side, sg in (("L", 1), ("R", -1)):
    def axis(u, sg=sg):
        return np.stack([PEL_ROOT[0] - 0.235 * u, sg * (PEL_ROOT[1] + 0.050 * u ** 1.3), PEL_ROOT[2] - 0.118 * np.sin(u * 1.45) / np.sin(1.45)], axis=1)
    def radius(u):
        across = np.interp(u, [0, 0.8, 0.92, 1], [0.0022, 0.0013, 0.0016, 0.0006])
        flat = np.interp(u, [0, 0.76, 0.86, 0.94, 1], [0.0022, 0.0013, 0.0085, 0.0095, 0.0012])
        return across, flat
    line = round_piece(axis, radius, up=(0, 0, 1), spin=np.pi / 2)
    def held(P, u, v, side=side):
        a, b = share(u, [0.0, 0.5], 0.5)
        k_ = smooth(0.0, 0.14, u)
        return {PEL[side][0]: a * k_, PEL[side][1]: b * k_, "body": 1 - k_}
    sheet.add(line, 10, 3, (0.26, 0.0, 0.50, 0.12), held, lambda P, u, v: mix(mix(col(0.62, 0.44, 0.45), RED, smooth(0.05, 0.3, u)), RED_DARK, smooth(0.80, 0.9, u)),
              far=([0, 0.45, 0.78, 0.92, 1.0], 3), paint=sg > 0, us=[0, 0.14, 0.30, 0.46, 0.62, 0.76, 0.86, 0.93, 0.97, 1.0])

# ---------------- small pectoral fins ----------------
for sg in (1, -1):
    root = np.array([0.5 - 0.100, sg * 0.0105, -0.012])
    def axis(u, sg=sg, root=root):
        return root + np.outer(u, [-0.028, sg * 0.009, 0.007])
    pec = round_piece(axis, lambda u: (0.0010 * (1 - 0.5 * u), np.interp(u, [0, 0.55, 0.85, 1], [0.0034, 0.0070, 0.0054, 0.0008])))
    sheet.add(pec, 4, 4, (0.80, 0.0, 0.95, 0.12), "body", lambda P, u, v: mix(col(0.55, 0.57, 0.61), col(0.70, 0.50, 0.49), smooth(0.25, 0.95, u)), paint=sg > 0, far=None)

# ---------------- motion ----------------
S = np.array([0.06] + JOINTS)
REST = np.array([[0.5 - s, 0.0, 0.0] for s in S])
def scull(t):
    """A slow S running down the ribbon of the body, and a quicker, finer ripple down the fin."""
    aim = REST.copy()
    grow = 0.010 + 0.048 * smooth(0.10, 1.0, S) ** 1.2
    aim[:, 1] = grow * np.sin(t - 2 * np.pi * S / 0.80)
    aim[:, 2] = (0.008 + 0.046 * smooth(0.10, 0.90, S)) * np.sin(t - 2 * np.pi * S / 0.95 + 1.9)
    side, rise = follow(REST, aim, "z"), follow(REST, aim, "y")
    turns = [b @ a for a, b in zip(side, rise)]
    out = {"body": Pose(rot=turns[0], loc=(0.008 * math.sin(2 * t), float(aim[1, 1]), float(aim[1, 2])))}
    for n, q in zip(SPINE, turns[1:]):
        out[n] = Pose(rot=q)
    for n, s in zip(FIN, FIN_S):
        size = float(0.25 + 0.55 * smooth(0.04, 0.35, s))
        out[n] = Pose(rot=turn("x", size * math.sin(2 * t - 2 * math.pi * s / 0.36)))
    for i, n in enumerate(CREST):
        out[n] = Pose(rot=turn("y", 0.13 * math.sin(t - 0.8 - 0.9 * i)) @ turn("x", 0.20 * math.sin(2 * t - 0.6 - 1.1 * i)))
    for side_, sg in (("L", 1), ("R", -1)):
        late = 0.0 if sg > 0 else 1.7
        for i, n in enumerate(PEL[side_]):
            out[n] = Pose(rot=turn("y", (0.16, 0.11)[i] * math.sin(t - late - 1.2 * i - 0.4)) @ turn("z", sg * (0.17, 0.10)[i] * math.sin(t - late - 1.3 * i - 1.1)))
    return out

sheet.finish("oarfish", R, [Clip("swim", 3.0, 14, scull)])
