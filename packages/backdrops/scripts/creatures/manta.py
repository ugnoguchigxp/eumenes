"""マンタ。blender --background --factory-startup --python manta.py -- [shape|full]

体長1（頭びれの先 +0.5 から尾の先 -0.5 まで）。+X 頭、+Z 背、+Y 左。
体と翼は1枚の盤（翼の差し渡しに沿った断面の重ね）で作り、頭びれ、目のふくらみ、背びれ、腹びれ、尾を足してつなぐ。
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

# ---------------- the outline, by the distance out along the span ----------------
SPAN = 0.68
# Leading edge (x): a broad blunt head, a notch where the eyes sit, then the long bowed front of the wing.
LEAD = pchip([(0, 0.346), (0.055, 0.346), (0.09, 0.337), (0.112, 0.308), (0.14, 0.290), (0.20, 0.272),
              (0.29, 0.244), (0.39, 0.190), (0.49, 0.120), (0.57, 0.050), (0.63, -0.012), (0.68, -0.072)])
# Trailing edge: hollow, the tips swept behind it.
TRAIL = pchip([(0, -0.150), (0.05, -0.138), (0.09, -0.100), (0.15, -0.068), (0.24, -0.042), (0.34, -0.026),
               (0.44, -0.030), (0.53, -0.046), (0.61, -0.064), (0.68, -0.078)])
# Half-heights above and below the middle: a thick body running out into thin wings.
UP = pchip([(0, 0.064), (0.045, 0.061), (0.09, 0.046), (0.14, 0.033), (0.21, 0.024), (0.30, 0.0165), (0.42, 0.0105),
            (0.55, 0.0058), (0.68, 0.0022)])
DOWN = pchip([(0, 0.048), (0.06, 0.046), (0.10, 0.034), (0.15, 0.022), (0.22, 0.015), (0.32, 0.0105), (0.45, 0.0072),
              (0.58, 0.0048), (0.68, 0.0022)])
FOIL = pchip([(0, 0.0), (0.012, 0.16), (0.04, 0.27), (0.10, 0.40), (0.22, 0.495), (0.32, 0.50), (0.48, 0.42),
              (0.66, 0.26), (0.84, 0.12), (1, 0.0)])
BLUNT = pchip([(0, 0.0), (0.008, 0.27), (0.022, 0.375), (0.06, 0.445), (0.15, 0.495), (0.30, 0.50), (0.48, 0.42),
               (0.68, 0.24), (0.86, 0.09), (1, 0.0)])
MOUTH_Z = -0.004

def camber(a):
    return 0.010 * (np.asarray(a, float) / SPAN) ** 2

def disc_point(y, c, side):
    a = np.abs(y)
    lead, trail = LEAD(a), np.minimum(TRAIL(a), LEAD(a) - 0.004)
    x = lead + (trail - lead) * c
    head = 1 - smooth(0.075, 0.125, a)
    f = FOIL(c) * (1 - head) + BLUNT(c) * head
    # Never thinner than the voxels can hold, or the wing's edge comes out ragged.
    least = 0.0023 * np.minimum(1, np.sqrt(np.clip(np.minimum(c, 1 - c) * 60, 0, 1)))
    z = camber(a) + np.where(side >= 0, np.maximum(UP(a) * f / 0.5, least), -np.maximum(DOWN(a) * f / 0.5, least))
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)

def build_disc():
    half = np.concatenate([np.linspace(0, 0.14, 36)[:-1], np.linspace(0.14, SPAN - 0.02, 80)[:-1],
                           SPAN - 0.02 * np.cos(np.linspace(0, np.pi / 2, 12))[:-1], [SPAN]])
    half = np.unique(np.round(half, 6))
    y = np.concatenate([-half[::-1][:-1], half])
    nv = 160
    ang = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    c = (1 - np.cos(ang)) / 2
    side = np.where(np.sin(ang) >= 0, 1.0, -1.0)
    pts = disc_point(y[:, None], c[None, :], side[None, :])
    verts, faces = grid_mesh(pts)
    return new_object("disc", verts, faces, True)

def tube(name, axis, ry, rz, roll, nu=60, nv=24):
    """A flat tube along axis(u), its section turned by roll(u): the head fins and the tail."""
    u = np.linspace(0, 1, nu)
    a = axis(u)
    d = np.gradient(a, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    side = np.cross(np.broadcast_to([0, 0, 1.0], d.shape), d); side /= np.linalg.norm(side, axis=1, keepdims=True)
    top = np.cross(d, side)
    ph = roll(u)[:, None]
    s2 = side * np.cos(ph) + top * np.sin(ph); t2 = top * np.cos(ph) - side * np.sin(ph)
    ang = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    pts = a[:, None, :] + s2[:, None, :] * (np.cos(ang)[None, :, None] * ry(u)[:, None, None]) + t2[:, None, :] * (np.sin(ang)[None, :, None] * rz(u)[:, None, None])
    verts, faces = grid_mesh(pts)
    obj = new_object(name, verts, faces, True)
    attr = np.stack([np.repeat(u, nv), np.tile(np.arange(nv) / nv, nu), np.zeros(nu * nv)], axis=1)
    return obj, np.concatenate([attr, [[0, 0.5, 0], [1, 0.5, 0]]])

def path(points):
    """A smooth line through points, evenly spaced in u."""
    p = np.array(points, float); t = np.linspace(0, 1, len(p))
    f = [pchip(list(zip(t, p[:, k]))) for k in range(3)]
    return lambda u: np.stack([f[k](u) for k in range(3)], axis=1)

def build_horn(sign):
    # The head fins: broad flaps at the root, rolled forward into horns.
    axis = path([(0.300, 0.078 * sign, -0.010), (0.362, 0.092 * sign, -0.010), (0.418, 0.096 * sign, -0.014),
                 (0.464, 0.082 * sign, -0.024), (0.494, 0.058 * sign, -0.030)])
    rz = lambda u: np.interp(u, [0, 0.3, 0.55, 0.78, 0.93, 1], [0.032, 0.033, 0.027, 0.017, 0.010, 0.005])
    ry = lambda u: np.interp(u, [0, 0.3, 0.7, 0.93, 1], [0.012, 0.0085, 0.0072, 0.0058, 0.0036])
    return tube("horn", axis, ry, rz, lambda u: sign * 2.2 * smooth(0.3, 1.0, u), 90, 28)

def build_tail():
    axis = path([(-0.085, 0, 0.012), (-0.17, 0, 0.010), (-0.28, 0, 0.006), (-0.40, 0, 0.002), (-0.497, 0, 0.0)])
    r = lambda u: np.interp(u, [0, 0.12, 0.25, 0.6, 1], [0.022, 0.0135, 0.0085, 0.0052, 0.0034])
    return tube("tail", axis, r, r, lambda u: 0 * u, 90, 16)

def build_dorsal():
    u = np.linspace(0, 1, 30)
    lead = -0.088 - 0.055 * u
    chord = 0.068 * (1 - u ** 2) ** 0.8 + 0.008
    z = 0.018 + 0.040 * u
    le = np.stack([lead, 0 * u, z], axis=-1)
    te = np.stack([lead - chord + 0.012 * np.sin(np.pi * u), 0 * u, z - 0.004 * (1 - u)], axis=-1)
    pts, attr = wing(le, te, np.maximum(0.0045, 0.013 * (1 - u)), [0, 1, 0])
    verts, faces = grid_mesh(pts)
    return new_object("dorsal", verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

def build_pelvic(sign):
    u = np.linspace(0, 1, 30)
    lead = -0.085 - 0.075 * u
    chord = 0.052 * np.sqrt(np.maximum(1 - u ** 2, 0)) + 0.008
    y = sign * (0.022 + 0.030 * u)
    le = np.stack([lead, y, -0.012 - 0.006 * u], axis=-1)
    te = np.stack([lead - chord, y * 1.06, -0.012 - 0.006 * u], axis=-1)
    pts, attr = wing(le, te, np.maximum(0.0046, 0.014 * (1 - u)), [0, 0, 1])
    verts, faces = grid_mesh(pts)
    return new_object("pelvic", verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

EYE = np.array([0.300, 0.116, 0.004])
def build_eye(sign):
    """The stalk-like swelling at the corner of the head that carries the eye."""
    nu, nv = 30, 32
    th = np.linspace(0.04, np.pi - 0.04, nu); ph = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    c = EYE * [1, sign, 1] - [0, 0.006 * sign, 0]
    pts = c + np.stack([np.sin(th)[:, None] * np.cos(ph)[None, :] * 0.024,
                        np.cos(th)[:, None] * np.ones((1, nv)) * 0.019 * sign,
                        np.sin(th)[:, None] * np.sin(ph)[None, :] * 0.019], axis=-1)
    verts, faces = grid_mesh(pts)
    obj = new_object("eye", verts, faces, True)
    return obj, np.zeros((len(obj.data.vertices), 3))

# ---------------- the surface's details ----------------
GILLS = [(0.262, 0.036, 0.098), (0.228, 0.038, 0.106), (0.194, 0.040, 0.108), (0.161, 0.042, 0.104), (0.131, 0.040, 0.092)]

def upness(p):
    """1 on the back, 0 on the belly."""
    a = np.abs(p[:, 1])
    return smooth(-0.35, 0.35, (p[:, 2] - camber(a)) / np.maximum(UP(a), 0.002))

def gill_lines(p, width):
    x, a = p[:, 0], np.abs(p[:, 1])
    out = np.zeros(len(p))
    for gx, a0, a1 in GILLS:
        k = np.clip((a - a0) / (a1 - a0), 0, 1)
        line = gx - 0.020 * k ** 2 + 0.006 * k
        ends = smooth(a0 - 0.006, a0 + 0.008, a) * (1 - smooth(a1 - 0.008, a1 + 0.006, a))
        out = np.maximum(out, np.exp(-((x - line) / width) ** 2) * ends)
    return out * (1 - upness(p))

def mouth(p):
    """How deep in the mouth's slot a point is, 0..1."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    zm = MOUTH_Z - 0.9 * y * y
    return np.exp(-((z - zm) / 0.0150) ** 4) * (1 - smooth(0.064, 0.082, np.abs(y))) * smooth(0.294, 0.324, x)

def coarse(p, part, attr):
    body = (part == 0).astype(float)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    h = -0.026 * mouth(p) * body
    zm = MOUTH_Z - 0.9 * y * y
    # The lower lip and the brow over the mouth.
    front = smooth(0.309, 0.334, x) * (1 - smooth(0.065, 0.095, np.abs(y))) * body
    h += front * (0.0040 * np.exp(-((z - zm + 0.026) / 0.009) ** 2) + 0.0030 * np.exp(-((z - zm - 0.028) / 0.010) ** 2))
    h -= 0.0045 * gill_lines(p, 0.0042) * body
    # The shoulders' two swellings beside the spine.
    h += body * upness(p) * 0.004 * np.exp(-((x - 0.17) / 0.10) ** 2 - ((np.abs(y) - 0.055) / 0.028) ** 2)
    return h

def fine(p, part, attr):
    h = 0.0005 * fbm(p * 45.0, 3, 3) + 0.00022 * fbm(p * 230.0, 5, 2)
    h -= 0.0030 * gill_lines(p, 0.0032) * (part == 0)
    a = np.abs(p[:, 1])
    # A faint ridge down the spine and soft folds over the muscles of the wings.
    h += (part == 0) * upness(p) * 0.0018 * np.exp(-(p[:, 1] / 0.008) ** 2) * (1 - smooth(0.2, 0.28, p[:, 0]))
    fold = np.sin((p[:, 0] + 0.45 * a) * 2 * np.pi * 17 + 2.0 * fbm(p * 8.0, 8, 2))
    h += (part == 0) * upness(p) * 0.00035 * fold * smooth(0.10, 0.2, a) * (1 - smooth(0.45, 0.6, a))
    return h

def segment(x, a, p0, p1, w0, w1):
    """How far inside a tapering stripe from p0 to p1 (x, a) a point is."""
    d = np.array(p1) - np.array(p0)
    k = np.clip(((x - p0[0]) * d[0] + (a - p0[1]) * d[1]) / (d @ d), 0, 1)
    return (w0 + (w1 - w0) * k) - np.hypot(x - p0[0] - d[0] * k, a - p0[1] - d[1] * k)

def paint(p, part, attr):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    a = np.abs(y)
    # The pelvic fins lie below the disc: dark on their own upper face.
    top = np.where(part == 6, 0.8, upness(p))
    broad = fbm(p * 6.0, 21, 3); mid = fbm(p * 24.0, 22, 4); grain = fbm(p * 130.0, 23, 2)
    # Back: dark slate grey, mottled.
    tone = 0.185 + 0.030 * broad + 0.022 * mid + 0.012 * grain
    back = np.stack([tone * 0.95, tone * 1.0, tone * 1.09], axis=-1)
    # The pale shoulder patches, hooked, one on each side of a dark middle.
    wob = 0.012 * fbm(p * 22.0, 25, 3) + 0.004 * fbm(p * 80.0, 26, 2)
    inside = np.maximum(segment(x, a, (0.245, 0.055), (0.212, 0.160), 0.052, 0.046),
                        segment(x, a, (0.212, 0.160), (0.130, 0.300), 0.046, 0.004))
    inside = np.maximum(inside, segment(x, a, (0.235, 0.070), (0.125, 0.060), 0.042, 0.006))
    shoulder = smooth(-0.006, 0.010, inside + wob) * smooth(0.020, 0.040, a + 0.5 * wob)
    pale = mix(np.array([0.60, 0.62, 0.62]), np.array([0.44, 0.47, 0.49]), np.clip(0.5 + mid * 1.4, 0, 1))
    back = mix(back, pale, 0.93 * shoulder)
    # A paler edge along the back of each wing.
    lead, trail = LEAD(np.minimum(a, SPAN)), TRAIL(np.minimum(a, SPAN))
    c = np.clip((lead - x) / np.maximum(lead - trail, 0.004), 0, 1)
    back = mix(back, np.array([0.34, 0.36, 0.39]), 0.55 * smooth(0.90, 0.99, c) * smooth(0.12, 0.2, a))
    # Belly: white, shaded grey toward the tips and the trailing edge, with dark blotches.
    belly = mix(np.array([0.76, 0.76, 0.73]), np.array([0.62, 0.63, 0.63]), np.clip(0.4 + broad + 0.6 * mid, 0, 1))
    margin = np.maximum(smooth(0.80, 0.98, c + 0.10 * broad) * smooth(0.10, 0.22, a), smooth(0.47, 0.60, a + 0.06 * mid))
    margin = np.maximum(margin, 0.7 * (1 - smooth(0.0, 0.07, c + 0.04 * mid)) * smooth(0.14, 0.24, a))
    belly = mix(belly, np.array([0.24, 0.26, 0.29]), margin)
    spot = smooth(0.66, 0.74, vnoise(p * 34.0, 41)) * np.exp(-((x - 0.035) / 0.085) ** 2 - (a / 0.16) ** 2)
    spot = np.maximum(spot, smooth(0.74, 0.80, vnoise(p * 48.0, 43)) * np.exp(-((x - 0.12) / 0.09) ** 2 - ((a - 0.15) / 0.06) ** 2))
    belly = mix(belly, np.array([0.25, 0.26, 0.28]), np.clip(spot, 0, 1))
    belly = mix(belly, np.array([0.16, 0.17, 0.19]), np.clip(1.2 * gill_lines(p, 0.0036), 0, 1))
    skin = mix(belly, back, top)
    # The head's face is dark above the mouth and pale under it.
    front = smooth(0.319, 0.336, x) * (1 - smooth(0.085, 0.11, a)) * (part == 0)
    zm = MOUTH_Z - 0.9 * y * y
    face = mix(np.array([0.50, 0.51, 0.51]), np.array([0.19, 0.20, 0.23]), smooth(-0.012, 0.012, z - zm + 0.006 * mid))
    skin = mix(skin, face, front)
    # Inside the mouth: dark, the pale lips around it.
    deep = mouth(p) * (part == 0)
    skin = mix(skin, np.array([0.55, 0.55, 0.54]), np.clip(np.exp(-((z - zm + 0.019) / 0.0035) ** 2) * front, 0, 1))
    skin = mix(skin, np.array([0.035, 0.035, 0.045]), smooth(0.20, 0.55, deep))
    # The gill rakers glimpsed inside.
    skin = mix(skin, np.array([0.16, 0.13, 0.13]), smooth(0.75, 0.95, deep) * np.clip(np.cos(y * 2 * np.pi / 0.022) * 3 - 1.6, 0, 1))
    # Head fins: dark outside, paler on the inner face.
    horn = part == 1
    inner = smooth(0.25, -0.45, np.cos(2 * np.pi * attr[:, 1]) * np.where(y >= 0, 1.0, -1.0))
    hc = mix(back, np.array([0.56, 0.57, 0.56]), inner * np.clip(0.8 + 0.4 * mid, 0, 1))
    skin = np.where(horn[:, None], hc, skin)
    tail = (part == 2) | (part == 3)
    skin = np.where(tail[:, None], back, skin)
    # The eye: a black ball with a bronze ring and a glint, in a dark socket.
    centre = EYE[None, :] * np.stack([np.ones(len(p)), np.where(y >= 0, 1.0, -1.0), np.ones(len(p))], axis=1)
    d = p - centre
    r = np.hypot(d[:, 0], d[:, 2]); near = smooth(0.0, 0.006, (np.abs(y) - (EYE[1] - 0.012)))
    ring = near * (1 - smooth(0.0140, 0.0165, r))
    skin = mix(skin, np.array([0.46, 0.45, 0.40]), ring)
    ball = near * (1 - smooth(0.0100, 0.0118, r))
    skin = mix(skin, np.array([0.025, 0.028, 0.035]), ball)
    glint = near * np.exp(-((d[:, 0] - 0.0038) ** 2 + (d[:, 2] - 0.0038) ** 2) / 0.0026 ** 2)
    skin = mix(skin, np.array([0.85, 0.88, 0.90]), np.clip(glint, 0, 1))
    return skin

# ---------------- the picture ----------------
# Two plans of the disc (back above, belly below); the empty corners ahead of the wings hold the rest.
def chart(centre, normal, part, attr):
    x, y = centre[:, 0], centre[:, 1]
    c = np.where(normal[:, 2] >= 0, 0, 1)
    face = (part == 0) & (x > 0.302) & (normal[:, 0] > 0.42) & (np.abs(y) < 0.098)
    c = np.where(face, 2, c)
    # The head fins from the side: the face turned out, and the face turned to the mouth.
    c = np.where(part == 1, 3 + (normal[:, 1] * np.sign(y) < 0), c)
    c = np.where((part == 2), 7 + (normal[:, 2] < 0), c)
    c = np.where(part == 3, 9 + (y < 0), c)
    c = np.where(part == 5, 11 + (y < 0), c)
    return c

def uv(p, c, in_part):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    U = 0.5 + y / 1.37 * 0.99
    V = np.where(c == 0, 0.505, 0.005) + np.clip((x + 0.22) / 0.60, 0, 1) * 0.49
    f = c == 2
    U = np.where(f, 0.008 + (y + 0.11) / 0.22 * 0.19, U); V = np.where(f, 0.866 + (z + 0.066) / 0.14 * 0.128, V)
    f = (c == 3) | (c == 4)
    U = np.where(f, 0.806 + 0.186 * np.clip((x - 0.27) / 0.24, 0, 1), U)
    V = np.where(f, 0.868 + 0.064 * (c - 3) + 0.056 * np.clip((z + 0.052) / 0.084, 0, 1), V)
    f = (c == 7) | (c == 8)
    U = np.where(f, 0.008 + 0.19 * (-x - 0.07) / 0.44, U); V = np.where(f, 0.366 + 0.064 * (c - 7) + 0.054 * np.clip((y + 0.024) / 0.048, 0, 1), V)
    f = (c == 9) | (c == 10)
    U = np.where(f, 0.806 + 0.092 * (c - 9) + 0.086 * np.clip((-x - 0.07) / 0.16, 0, 1), U); V = np.where(f, 0.366 + 0.128 * np.clip((z + 0.005) / 0.085, 0, 1), V)
    f = (c == 11) | (c == 12)
    centre_x, centre_z = EYE[0], EYE[2]
    U = np.where(f, 0.204 + 0.052 * (c - 11) + 0.048 * np.clip((x - centre_x + 0.03) / 0.06, 0, 1), U)
    V = np.where(f, 0.936 + 0.058 * np.clip((z - centre_z + 0.024) / 0.048, 0, 1), V)
    return np.stack([U, V], axis=1)

# ---------------- bones and motion ----------------
R = Rig()
R.bone("body", None, (0.10, 0, 0))
STOPS = [0.0, 0.085, 0.245, 0.43]
WING = {}
for side, sg in (("L", 1), ("R", -1)):
    for row, c in (("f", 0.22), ("r", 0.78)):
        pts = []
        for a in STOPS[1:]:
            pts.append((float(LEAD(a) + (TRAIL(a) - LEAD(a)) * c), sg * a, float(camber(a))))
        pts.append((pts[-1][0] - 0.05, sg * SPAN, float(camber(SPAN))))
        WING[side, row] = R.chain(f"wing{side}{row}", "body", pts[:-1])
TAIL = R.chain("tail", "body", [(-0.12, 0, 0.010), (-0.29, 0, 0.005)])
HORN = {side: R.bone("horn" + side, "body", (0.32, 0.085 * sg, -0.010)) for side, sg in (("L", 1), ("R", -1))}

def weights(p, part, attr):
    x, a = p[:, 0], np.abs(p[:, 1])
    lead, trail = LEAD(np.minimum(a, SPAN)), TRAIL(np.minimum(a, SPAN))
    c = np.clip((lead - x) / np.maximum(lead - trail, 0.02), 0, 1)
    # Toward the narrow tips both rows carry alike, or the little chord there would be wrung.
    even = smooth(0.20, 0.52, a)
    rear = smooth(0.22, 0.85, c) * (1 - even) + 0.5 * even
    span = share(a, STOPS, 0.5)
    tail = np.where((part == 2) | ((a < 0.03) & (x < -0.10)), 1.0, 0.0) * smooth(0.095, 0.150, -x)
    t1, t2 = share(-x, [0.12, 0.29], 0.5)
    horn = (part == 1) * smooth(0.325, 0.375, x)
    w = {"body": span[0] * (1 - tail) * (1 - horn)}
    w[TAIL[0]] = tail * t1; w[TAIL[1]] = tail * t2
    for side, sg in (("L", 1), ("R", -1)):
        own = p[:, 1] * sg > 0
        w[HORN[side]] = horn * own
        for i in range(3):
            k = span[i + 1] * own * (1 - tail) * (1 - horn)
            w[WING[side, "f"][i]] = k * (1 - rear)
            w[WING[side, "r"][i]] = k * rear
    return w

def beat(size, base, lift_body):
    """The wave of a wing beat: out along the wing and back across it, the tips whipping last."""
    def pose(t):
        out = {"body": Pose(rot=turn("y", 0.035 * size * math.sin(t + 0.6)), loc=(0, 0, -lift_body * math.sin(t - 0.35)))}
        for side, sg in (("L", 1), ("R", -1)):
            for row, late in (("f", 0.0), ("r", 0.38)):
                for i, n in enumerate(WING[side, row]):
                    amp = (0.21, 0.23, 0.29)[i] * size
                    ph = t - (0.0, 0.80, 1.65)[i] - late
                    ang = base[i] + amp * (math.sin(ph) + 0.12 * math.sin(2 * ph))
                    out[n] = Pose(rot=turn("x", sg * ang))
            out[HORN[side]] = Pose(rot=turn("z", sg * 0.05 * math.sin(t - 1.0)) @ turn("x", sg * 0.08 * math.sin(t - 0.4)))
        out[TAIL[0]] = Pose(rot=turn("y", 0.07 * size * math.sin(t - 1.2)))
        out[TAIL[1]] = Pose(rot=turn("y", 0.10 * size * math.sin(t - 2.1)))
        return out
    return pose

def closed(obj):
    return (obj, np.zeros((len(obj.data.vertices), 3)))

parts = ([(*closed(build_disc()), 0)] + [(*build_horn(s), 1) for s in (1, -1)]
         + [(*build_tail(), 2), (*build_dorsal(), 3)]
         + [(*build_pelvic(s), 6) for s in (1, -1)] + [(*build_eye(s), 5) for s in (1, -1)])

finish("manta", STAGE, parts,
       coarse, fine, paint, chart, uv, R, weights,
       [Clip("swim", 3.2, 16, beat(1.0, (0.02, 0.01, 0.0), 0.024)), Clip("idle", 6.4, 12, beat(0.22, (0.13, 0.07, 0.04), 0.008))],
       near=1600, far=300, normal_size=(256, 256), cage=(0.005, 0.014), voxel=0.0023)
