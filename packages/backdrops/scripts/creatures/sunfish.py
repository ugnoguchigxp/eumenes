"""マンボウ。bun make.ts sunfish [--shape] から作る。

体長1（口 +0.5 から舵びれの縁 -0.5 まで）。+X 頭、+Z 背、+Y 左。
厚みのある円盤の体、付け根の太い背びれと尻びれ、波形の舵びれ、小さな胸びれ、目のふくらみ。
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from finish import finish

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGE = argv[0] if argv else "full"
fresh(".")

# ---------------- the disc ----------------
BACK = -0.405
TOP = pchip([(BACK, 0.205), (-0.33, 0.232), (-0.22, 0.268), (-0.10, 0.298), (0.05, 0.305), (0.19, 0.277),
             (0.30, 0.232), (0.38, 0.184), (0.44, 0.122), (0.478, 0.072), (0.495, 0.030), (0.50, 0.000)])
BOTTOM = pchip([(BACK, -0.205), (-0.33, -0.233), (-0.22, -0.268), (-0.07, -0.304), (0.09, -0.296), (0.24, -0.248),
                (0.35, -0.198), (0.43, -0.138), (0.475, -0.092), (0.495, -0.058), (0.50, -0.030)])
WIDE = pchip([(BACK, 0.022), (-0.36, 0.031), (-0.28, 0.054), (-0.15, 0.087), (0.0, 0.110), (0.16, 0.108),
              (0.30, 0.087), (0.40, 0.062), (0.46, 0.042), (0.49, 0.029), (0.50, 0.016)])

def build_body():
    nu, nv = 260, 180
    k = np.linspace(0, 1, nu)
    x = BACK + (0.50 - BACK) * (0.4 * k + 0.6 * (0.5 - 0.5 * np.cos(np.pi * k)))
    th = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    c, sn = np.cos(th)[None, :], np.sin(th)[None, :]
    X = x[:, None] * np.ones((1, nv))
    top, bottom = TOP(X), BOTTOM(X)
    mid = (top + bottom) / 2
    y = np.sign(c) * np.abs(c) ** (2 / 2.0) * WIDE(X)
    z = mid + np.sign(sn) * np.abs(sn) ** (2 / 2.15) * (top - mid)
    pts = np.stack(np.broadcast_arrays(X, y, z), axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("body", verts, faces, True)

# ---------------- the two tall fins and the rudder ----------------
def tall(name, sign, lead, trail, reach):
    nu = 120
    u = np.linspace(0, 1, nu)
    z = sign * (0.170 + (reach - 0.170) * u)
    lx, tx = lead(u), trail(u)
    # The tip is rounded off.
    last = smooth(0.90, 1.0, u)
    mid = (lx + tx) / 2
    lx = lx + (mid - 0.006 + 0.006 - lx) * last ** 2 * 0.7
    tx = tx + (mid - tx) * last ** 2 * 0.7
    le = np.stack([lx, 0 * u, z], axis=-1); te = np.stack([tx, 0 * u, z], axis=-1)
    thick = np.interp(u, [0, 0.18, 0.4, 0.7, 1], [0.086, 0.056, 0.032, 0.018, 0.008])
    pts, attr = wing(le, te, thick, [0, 1, 0], 64)
    verts, faces = grid_mesh(pts)
    return new_object(name, verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

D_LEAD = pchip([(0, -0.075), (0.2, -0.150), (0.45, -0.228), (0.7, -0.300), (1, -0.392)])
D_TRAIL = pchip([(0, -0.372), (0.25, -0.352), (0.5, -0.366), (0.75, -0.398), (1, -0.434)])
A_LEAD = pchip([(0, -0.070), (0.2, -0.146), (0.45, -0.226), (0.7, -0.300), (1, -0.390)])
A_TRAIL = pchip([(0, -0.374), (0.25, -0.354), (0.5, -0.368), (0.75, -0.398), (1, -0.432)])
D_REACH, A_REACH = 0.720, 0.690

def build_clavus():
    """The rudder that stands in place of a tail: a low flap with a scalloped edge."""
    nu = 180
    q = np.linspace(-1, 1, nu)
    z = q * 0.218
    edge = -0.500 + 0.062 * np.abs(q) ** 2.4
    wave = np.abs(np.cos(q * np.pi * 4.5)) ** 0.7
    tx = edge + 0.020 * (1 - wave)
    lx = -0.355 - 0.0 * q
    tx = np.minimum(tx, lx - 0.030)
    le = np.stack([lx, 0 * q, z * 0.93], axis=-1); te = np.stack([tx, 0 * q, z], axis=-1)
    thick = np.maximum(0.010, 0.040 * (1 - np.abs(q) ** 3))
    pts, attr = wing(le, te, thick, [0, 1, 0], 48)
    attr[:, :, 0] = q[:, None]
    verts, faces = grid_mesh(pts)
    return new_object("clavus", verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[-1, 0.5, 0], [1, 0.5, 0]]])

PEC_ROOT = np.array([0.172, 0.101, -0.028])
def build_pectoral(sign):
    nu = 50
    u = np.linspace(0, 1, nu)
    m = np.array([1.0, sign, 1.0])
    axis = unit([-0.70, 0.54, 0.47])
    base = PEC_ROOT + [0.006, -0.004, -0.006]
    chord = 0.092 * np.sqrt(np.clip(1 - ((u - 0.42) / 0.60) ** 2, 0.03, 1))
    back = unit([-0.70, 0.0, -0.70])
    line = base + axis * (0.128 * u)[:, None]
    le = (line - back * (chord * 0.45)[:, None]) * m
    te = (line + back * (chord * 0.55)[:, None]) * m
    normal = unit(np.cross(axis, back)) * m
    pts, attr = wing(le, te, np.interp(u, [0, 0.4, 1], [0.022, 0.012, 0.006]), normal, 40)
    verts, faces = grid_mesh(pts)
    return new_object("pectoral", verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

EYE = np.array([0.352, 0.0, 0.048])
EYE_Y = float(WIDE(0.352)) * 0.99
def build_eye(sign):
    nu, nv = 36, 40
    th = np.linspace(0.04, np.pi - 0.04, nu); ph = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    c = EYE + [0, (EYE_Y - 0.010) * sign, 0]
    pts = c + np.stack([np.sin(th)[:, None] * np.cos(ph)[None, :] * 0.047,
                        np.cos(th)[:, None] * np.ones((1, nv)) * 0.019 * sign,
                        np.sin(th)[:, None] * np.sin(ph)[None, :] * 0.047], axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("eye", verts, faces, True)

# ---------------- the surface's details ----------------
MOUTH_Z = -0.018
GILL = np.array([0.212, -0.022])

def mouth(p):
    """The little round mouth: how deep in the hole (0..1) and how far from its middle."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    r = np.hypot(y / 0.9, (z - MOUTH_Z) / 0.95)
    return np.exp(-(r / 0.0200) ** 4) * smooth(0.440, 0.470, x), r

def gill(p):
    r = np.hypot((p[:, 0] - GILL[0]) / 0.62, p[:, 2] - GILL[1])
    return r

def folds(p):
    """Creases of the thick hide: round the mouth, before the rudder, round the fins' roots."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    wave = fbm(p * 9.0, 71, 2)
    # The seam where the rudder begins, wavy.
    seam = np.exp(-((x + 0.352 - 0.012 * np.sin(z * 58.0) - 0.006 * wave) / 0.0065) ** 2) * (np.abs(z) < 0.235)
    r = np.hypot(x - GILL[0], z - GILL[1])
    round_gill = np.clip(np.sin((r - 0.030) * 2 * np.pi / 0.020), 0, 1) * smooth(0.028, 0.040, r) * (1 - smooth(0.065, 0.095, r)) * smooth(-0.3, 0.2, GILL[0] - x + 0.0)
    jaw = np.exp(-((z - MOUTH_Z + 0.55 * (0.47 - x) + 0.008 * wave) / 0.0050) ** 2) * smooth(0.385, 0.41, x) * (1 - smooth(0.465, 0.48, x))
    lengthwise = np.abs(fbm(p * np.array([5.0, 20.0, 46.0]), 73, 2))
    fine_lines = (1 - smooth(0.0, 0.07, lengthwise)) * smooth(-0.30, -0.20, x) * (1 - smooth(0.25, 0.40, x))
    return seam, round_gill, jaw, fine_lines

def coarse(p, part, attr):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    h = np.zeros(len(p))
    hole, r = mouth(p)
    front = smooth(0.445, 0.475, x)
    h -= 0.030 * hole
    h += front * 0.0075 * np.exp(-((r - 0.028) / 0.0085) ** 2)
    h -= 0.0100 * np.exp(-(gill(p) / 0.020) ** 4) * (np.abs(y) > 0.04)
    seam, round_gill, jaw, lines = folds(p)
    h -= (part == 0) * 0.0030 * seam + (part == 2) * 0.0030 * seam
    h -= (part == 0) * 0.0022 * jaw
    # The eye's thick rim.
    d = np.hypot(x - EYE[0], z - EYE[2])
    out = smooth(0.55, 0.85, np.abs(y) / np.maximum(WIDE(np.clip(x, BACK, 0.5)), 0.01))
    h += out * 0.0058 * np.exp(-((d - 0.043) / 0.0090) ** 2)
    # A bump of bone on the brow and on the chin.
    h += (part == 0) * 0.010 * np.exp(-((x - 0.425) / 0.035) ** 2 - ((z - 0.118) / 0.035) ** 2 - (y / 0.05) ** 2)
    return h

def fine(p, part, attr):
    x = p[:, 0]
    h = 0.0007 * fbm(p * 40.0, 3, 3) + 0.00028 * fbm(p * 170.0, 5, 2)
    seam, round_gill, jaw, lines = folds(p)
    h -= (part == 0) * (0.0008 * round_gill + 0.0008 * lines)
    h -= 0.0022 * seam * ((part == 0) | (part == 2))
    # Rays in the fins and in the rudder.
    fin = (part == 1) | (part == 4)
    rays = np.sin((attr[:, 1] + 0.10 * attr[:, 0]) * 2 * np.pi * 13)
    h += fin * 0.00055 * rays * smooth(0.12, 0.4, attr[:, 0])
    claw = np.cos(attr[:, 0] * np.pi * 4.5 * 2)
    h += (part == 2) * 0.0010 * claw * smooth(-0.40, -0.45, x)
    h += (part == 3) * 0.0005 * np.sin(attr[:, 1] * 2 * np.pi * 8)
    return h

def paint(p, part, attr):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    col = lambda *c: np.array(c, float)
    broad = fbm(p * 5.0, 21, 3); mid = fbm(p * 16.0, 22, 4); small = fbm(p * 60.0, 23, 2)
    # Silver grey, darker and bluer along the back, pale under.
    high = z + 0.05 * broad + 0.025 * mid
    skin = mix(col(0.62, 0.63, 0.63), col(0.335, 0.375, 0.420), smooth(0.02, 0.24, high))
    skin = mix(skin, col(0.70, 0.695, 0.665), smooth(-0.08, -0.23, high))
    skin = skin * (1 + 0.10 * mid + 0.055 * small)[:, None]
    # Cloudy blotches, darker ones and pale spots.
    blot = smooth(0.14, 0.42, fbm(p * np.array([9.0, 9.0, 11.0]), 31, 3))
    skin = mix(skin, col(0.355, 0.375, 0.395), 0.55 * blot * smooth(-0.22, 0.05, z))
    spots = smooth(0.70, 0.80, vnoise(p * 42.0, 41))
    where = smooth(-0.05, 0.25, -x + 0.04 * broad) * 0.75 + 0.20
    skin = mix(skin, col(0.79, 0.80, 0.80), 0.75 * spots * where)
    seam, round_gill, jaw, lines = folds(p)
    skin = mix(skin, col(0.26, 0.285, 0.31), 0.75 * seam + 0.12 * round_gill + 0.30 * jaw + 0.07 * lines)
    # The fins: dark slate, mottled at their roots into the body's colour.
    fin_dark = mix(col(0.255, 0.290, 0.330), col(0.385, 0.415, 0.445), np.clip(0.45 + 1.2 * mid + 0.5 * small, 0, 1))
    fin = (part == 1) | (part == 4)
    k = smooth(0.06, 0.34, attr[:, 0] + 0.09 * mid)
    c = np.where(fin[:, None], mix(skin, fin_dark, k), skin)
    # The rudder: paler scallops behind the seam.
    rud = mix(col(0.40, 0.43, 0.46), col(0.64, 0.66, 0.66), smooth(0.2, 0.9, np.abs(np.cos(attr[:, 0] * np.pi * 4.5)) + 0.3 * mid))
    c = np.where((part == 2)[:, None], mix(c, rud, smooth(-0.352, -0.40, x + 0.012 * mid)), c)
    ray = np.clip(np.cos(attr[:, 1] * 2 * np.pi * 8) * 1.6, 0, 1)
    paddle = mix(col(0.56, 0.58, 0.60), col(0.285, 0.320, 0.360), np.clip(smooth(0.25, 0.75, attr[:, 0]) + 0.35 * ray * smooth(0.1, 0.4, attr[:, 0]), 0, 1))
    c = np.where((part == 3)[:, None], paddle, c)
    # The mouth: pale lips and the dark within.
    hole, r = mouth(p)
    front = smooth(0.450, 0.475, x)
    c = mix(c, col(0.66, 0.63, 0.60), 0.85 * front * np.exp(-((r - 0.028) / 0.0080) ** 2))
    c = mix(c, col(0.055, 0.050, 0.055), np.clip(hole * 1.6, 0, 1))
    c = mix(c, col(0.070, 0.075, 0.085), np.exp(-(gill(p) / 0.0170) ** 4) * (np.abs(y) > 0.04))
    # The eye: a dark ball, a silver ring round the pupil, a glint; the lid round it.
    ex, ez = x - EYE[0], z - EYE[2]
    d = np.hypot(ex, ez)
    out = smooth(0.55, 0.85, np.abs(y) / np.maximum(WIDE(np.clip(x, BACK, 0.5)), 0.01))
    c = mix(c, col(0.30, 0.32, 0.35), out * np.exp(-((d - 0.046) / 0.0080) ** 2))
    c = mix(c, col(0.075, 0.075, 0.085), out * (1 - smooth(0.0315, 0.0340, d)))
    c = mix(c, col(0.60, 0.57, 0.47), out * (1 - smooth(0.0250, 0.0270, d)))
    c = mix(c, col(0.022, 0.024, 0.030), out * (1 - smooth(0.0172, 0.0195, d)))
    glint = out * np.exp(-((ex - 0.0085) ** 2 + (ez - 0.0090) ** 2) / 0.0052 ** 2)
    c = mix(c, col(0.92, 0.94, 0.95), np.clip(glint, 0, 1))
    return c

# ---------------- the picture ----------------
# One side view of the body and rudder for both sides; under it the fins, each face on the other,
# the pectoral, and the face seen from ahead.
def chart(centre, normal, part, attr):
    x, y = centre[:, 0], centre[:, 1]
    c = np.where(y >= 0, 0, 1)
    face = ((part == 0)) & (x > 0.455) & (normal[:, 0] > 0.35)
    c = np.where(face, 2, c)
    left = normal[:, 1] >= 0
    c = np.where(part == 1, np.where(left, 3, 4), c)
    c = np.where(part == 4, np.where(left, 5, 6), c)
    c = np.where(part == 3, 7 + (normal[:, 1] * np.sign(y) < 0), c)
    return c

def uv(p, c, in_part):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    U = 0.005 + np.clip((x + 0.505) / 1.01, 0, 1) * 0.99
    V = 0.375 + np.clip((z + 0.315) / 0.630, 0, 1) * 0.620
    def place(f, u, v, box):
        nonlocal U, V
        U = np.where(f, box[0] + np.clip(u, 0, 1) * (box[1] - box[0]), U)
        V = np.where(f, box[2] + np.clip(v, 0, 1) * (box[3] - box[2]), V)
    place(c == 2, (y + 0.06) / 0.12, (z + 0.11) / 0.18, (0.835, 0.995, 0.008, 0.180))
    d = in_part(1)(p)
    place((c == 3) | (c == 4), d[:, 0], d[:, 1], (0.008, 0.635, 0.200, 0.362))
    a = in_part(4)(p)
    # (Clear of the picture's foot: cutting the far mesh down carries places a little past a piece.)
    place((c == 5) | (c == 6), a[:, 0], a[:, 1], (0.008, 0.635, 0.030, 0.182))
    pec = in_part(3)(p)
    place(c == 7, pec[:, 0], pec[:, 1], (0.650, 0.820, 0.008, 0.090))
    place(c == 8, pec[:, 0], pec[:, 1], (0.650, 0.820, 0.100, 0.182))
    return np.stack([U, V], axis=1)

# ---------------- bones and motion ----------------
R = Rig()
R.bone("body", None, (0.02, 0, 0))
DORSAL = R.chain("dorsal", "body", [(-0.235, 0, 0.250), (-0.275, 0, 0.410), (-0.335, 0, 0.560)])
ANAL = R.chain("anal", "body", [(-0.235, 0, -0.250), (-0.273, 0, -0.400), (-0.332, 0, -0.540)])
R.bone("rudder", "body", (-0.355, 0, 0))
RUD = {s: R.bone("rudder" + s, "rudder", (-0.43, 0, 0.11 * g)) for s, g in (("Up", 1), ("Dn", -1))}
PEC = {side: R.bone("pec" + side, "body", (float(PEC_ROOT[0]), sg * float(PEC_ROOT[1]), float(PEC_ROOT[2]))) for side, sg in (("L", 1), ("R", -1))}

def weights(p, part, attr):
    x, z = p[:, 0], p[:, 2]
    w = {}
    for names, k, sg in ((DORSAL, 1, 1), (ANAL, 4, -1)):
        u = np.where(part == k, attr[:, 0], 0.0)
        # The fins' muscles: the body about each root gives way with them a little.
        muscle = 0.42 * np.exp(-((x + 0.235) / 0.11) ** 2 - ((z - 0.245 * sg) / 0.085) ** 2) * ((part == 0) | (part == k))
        hold = np.where(part == k, np.maximum(smooth(0.0, 0.24, u), muscle), muscle)
        for n, s in zip(names, share(u, [0.0, 0.36, 0.66], 0.5)):
            w[n] = hold * s
    taken = sum(w.values())
    rud = smooth(-0.320, -0.425, x) * ((part == 2) | (part == 0)) * (1 - taken)
    edge = smooth(-0.385, -0.475, x) * smooth(0.0, 0.14, np.abs(z))
    w["rudder"] = rud * (1 - edge)
    w[RUD["Up"]] = rud * edge * (z >= 0)
    w[RUD["Dn"]] = rud * edge * (z < 0)
    for side, sg in (("L", 1), ("R", -1)):
        w["pec" + side] = np.where((part == 3) & (p[:, 1] * sg > 0), smooth(0.08, 0.45, attr[:, 0]), 0.0)
    w["body"] = 1 - sum(w.values())
    return w

def scull(t):
    """The two tall fins sweep to the same side together, their tips behind, turned like oars."""
    out = {"body": Pose(rot=turn("z", 0.045 * math.sin(t - 0.3)) @ turn("x", 0.050 * math.sin(t + 0.25)),
                        loc=(0.010 * math.sin(2 * t - 0.8), -0.022 * math.sin(t - 0.1), 0.004 * math.sin(2 * t)))}
    for names, sg, late in ((DORSAL, 1, 0.0), (ANAL, -1, 0.12)):
        for i, n in enumerate(names):
            ph = t - late - (0.0, 0.75, 1.50)[i]
            # Positive about x carries the upper fin to the right and the lower to the left: opposed signs.
            swing = -sg * (0.36, 0.23, 0.24)[i] * math.sin(ph)
            twist = (0.22, 0.14, 0.12)[i] * math.cos(ph)
            out[n] = Pose(rot=turn("x", swing) @ turn("z", twist))
    out["rudder"] = Pose(rot=turn("z", 0.11 * math.sin(t - 1.9)))
    out[RUD["Up"]] = Pose(rot=turn("z", 0.17 * math.sin(t - 2.7)))
    out[RUD["Dn"]] = Pose(rot=turn("z", 0.17 * math.sin(t - 3.2)))
    for side, sg in (("L", 1), ("R", -1)):
        out["pec" + side] = Pose(rot=turn("z", sg * 0.28 * math.sin(2 * t + (0 if sg > 0 else 1.4))) @ turn("y", 0.16 * math.cos(2 * t + (0 if sg > 0 else 1.4))))
    return out

def plain(obj, k):
    return (obj, np.zeros((len(obj.data.vertices), 3)), k)

parts = [plain(build_body(), 0), (*tall("dorsal", 1, D_LEAD, D_TRAIL, D_REACH), 1), (*tall("anal", -1, A_LEAD, A_TRAIL, A_REACH), 4),
         (*build_clavus(), 2), (*build_pectoral(1), 3), (*build_pectoral(-1), 3), plain(build_eye(1), 0), plain(build_eye(-1), 0)]

finish("sunfish", STAGE, parts, coarse, fine, paint, chart, uv, R, weights,
       [Clip("swim", 2.4, 16, scull)], near=1200, far=250, colour_size=(512, 512), normal_size=(256, 256),
       cage=(0.005, 0.014), voxel=0.0028)
