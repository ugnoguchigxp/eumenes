"""チョウチンアンコウ（雌）。blender --background --factory-startup --python angler.py

体長1、下顎と光る玉の先が +X 側、尾びれの端が -0.5。球に近い体を尾の付け根から口の縁まで1枚に編み、
口の中は別の面でくぼませる。歯は細い三角錐。皮のいぼは絵（色と凹凸）で付ける。
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib import *
from rig import *
from pieces import Sheet, round_piece

fresh(".")
sheet = Sheet((256, 256), rough=0.47, glow=True)

def loop(points):
    """A closed smooth curve through evenly spaced points: v 0..1 -> (n, 3)."""
    p = np.array(points, float); n = len(p)
    def f(v):
        k = (np.asarray(v, float) % 1.0) * n
        i = np.floor(k).astype(int); t = (k - i)[:, None]
        a, b, c, d = p[(i - 1) % n], p[i % n], p[(i + 1) % n], p[(i + 2) % n]
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    return f

def path(points):
    """An open smooth curve through points, u 0..1 by their spacing."""
    p = np.array(points, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); d /= d[-1]
    fx = [pchip(list(zip(d, p[:, i]))) for i in range(3)]
    return lambda u: np.stack([f(u) for f in fx], axis=1)

# ---------------- the outline ----------------
TOP = pchip([(-0.31, 0.040), (-0.25, 0.060), (-0.18, 0.112), (-0.08, 0.195), (0.04, 0.255), (0.14, 0.268), (0.22, 0.256), (0.29, 0.224), (0.36, 0.172), (0.45, 0.085)])
BOTTOM = pchip([(-0.31, -0.040), (-0.25, -0.060), (-0.18, -0.118), (-0.08, -0.215), (0.04, -0.272), (0.14, -0.282), (0.23, -0.255), (0.31, -0.208), (0.39, -0.130), (0.45, -0.015)])
WIDE = pchip([(-0.31, 0.020), (-0.25, 0.034), (-0.18, 0.078), (-0.08, 0.162), (0.04, 0.220), (0.13, 0.232), (0.22, 0.215), (0.31, 0.172), (0.39, 0.112), (0.45, 0.040)])
TAIL_X = -0.31

# The mouth's rim: v 0 left corner, 0.25 the upper lip's middle, 0.5 right corner, 0.75 the chin.
RIM = loop([(0.135, 0.190, -0.055), (0.262, 0.142, 0.096), (0.305, 0.0, 0.190), (0.262, -0.142, 0.096),
            (0.135, -0.190, -0.055), (0.352, -0.142, -0.030), (0.448, 0.0, 0.062), (0.352, 0.142, -0.030)])
THROAT = np.array([0.075, 0.0, -0.035])
MOUTH_AXIS = unit(np.array([0.34, 0.0, 0.06]) - THROAT)

def section(x, v):
    a = 2 * np.pi * v; c, s = np.cos(a), np.sin(a)
    top, bot, w = TOP(x), BOTTOM(x), WIDE(x)
    zc = (top + bot) / 2; h = (top - bot) / 2
    n = 2.15
    y = np.sign(c) * np.abs(c) ** (2 / n) * w
    z = zc + np.sign(s) * np.abs(s) ** (2 / n) * h
    return np.stack([x, y, z], axis=1)

def skin_point(u, v):
    """u: 0 the tail's root .. 1 the lip."""
    u = np.clip(np.asarray(u, float), 0, 1); v = np.asarray(v, float)
    rim = RIM(v)
    x = TAIL_X + (rim[:, 0] - TAIL_X) * u
    k = smooth(0.52, 1.0, u)[:, None]
    p = section(x, v) * (1 - k) + rim * k
    # The lip stands out a little all round.
    out = p - np.stack([p[:, 0], 0 * u, 0 * u], axis=1)
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
    p = p + out * (0.010 * np.exp(-((u - 0.93) / 0.05) ** 2) * (1 - smooth(0.93, 1.0, u)))[:, None]
    # Loose, lumpy skin.
    lump = 0.0075 * fbm(p * 15.0, 41, 2) * smooth(0.02, 0.2, u) * (1 - smooth(0.85, 1.0, u))
    return p + out * lump[:, None]

def maw_point(t, v):
    """The inside of the mouth: t 0 the lip .. 1 the throat."""
    t = np.clip(np.asarray(t, float), 0, 1)
    rim = RIM(np.asarray(v, float))
    s = np.interp(t, [0, 0.10, 0.30, 0.55, 0.80, 1.0], [0, 0.07, 0.30, 0.58, 0.84, 1.0])
    p = rim + (THROAT - rim) * s[:, None]
    d = p - THROAT
    away = d - MOUTH_AXIS * (d @ MOUTH_AXIS)[:, None]
    away /= np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-6)
    bulge = 0.026 * np.sin(np.pi * s) - 0.010 * np.exp(-((t - 0.08) / 0.08) ** 2) * smooth(0.0, 0.08, t)   # meets the skin at the lip
    return p + away * bulge[:, None]

# ---------------- bones ----------------
R = Rig()
R.bone("body", None, (0.02, 0, 0))
R.bone("jaw", "body", (0.14, 0, -0.07))
R.bone("tail1", "body", (-0.17, 0, 0)); R.bone("tail2", "tail1", (-0.31, 0, 0))
R.bone("rod1", "body", (0.195, 0, 0.255)); R.bone("rod2", "rod1", (0.255, 0, 0.368)); R.bone("rod3", "rod2", (0.375, 0, 0.405))
R.bone("finL", "body", (0.0, 0.195, -0.09)); R.bone("finR", "body", (0.0, -0.195, -0.09))

def jaw_part(P, v):
    low = smooth(0.30, -0.55, np.sin(2 * np.pi * v))
    return low * smooth(0.08, 0.34, P[:, 0])

def body_weights(P, u, v):
    j = jaw_part(P, v)
    t = smooth(-0.08, -0.26, P[:, 0])
    return {"jaw": j, "tail1": t * (1 - j), "body": (1 - t) * (1 - j)}

def maw_weights(P, u, v):
    # The throat stays with the head; the lips go with their jaw.
    lip = RIM(v)
    j = jaw_part(lip, v) * (1 - 0.8 * smooth(0.25, 1.0, u))
    return {"jaw": j, "body": 1 - j}

# ---------------- colours ----------------
SKIN = np.array([0.395, 0.305, 0.262]); DEEP = np.array([0.245, 0.192, 0.180]); BLOOM = np.array([0.525, 0.452, 0.418])

def warts(P):
    a = smooth(0.66, 0.82, vnoise(P * 34.0, 7))
    b = smooth(0.70, 0.86, vnoise(P * 68.0, 8))
    return a, b

def hide(P):
    big = fbm(P * 7.0, 3, 3); mid = fbm(P * 19.0, 4, 3); fine = fbm(P * 70.0, 5, 2)
    c = mix(SKIN, DEEP, smooth(-0.15, 0.35, big))
    c = mix(c, BLOOM, smooth(0.05, 0.50, mid) * 0.55)
    a, b = warts(P)
    c = mix(c, BLOOM * 1.12, 0.38 * a + 0.20 * b)
    # A darker back and a paler belly, so the round of the body can be read in the dim water.
    under = smooth(0.17, -0.22, P[:, 2] + 0.035 * big)
    return c * (0.80 + 0.40 * under + 0.09 * fine)[:, None]

def hide_height(P, u, v):
    a, b = warts(P)
    return 0.0052 * a + 0.0024 * b + 0.0012 * fbm(P * 34.0, 9, 2)

EYE_X, EYE_Z = 0.232, 0.128
def eye_base(sg):
    x = np.array([EYE_X])
    top, bot, w = TOP(x)[0], BOTTOM(x)[0], WIDE(x)[0]
    zc = (top + bot) / 2; h = (top - bot) / 2
    lo, hi = 0.0, 0.25
    u = (EYE_X - TAIL_X)
    # The point of the skin at that height: search round the section.
    vs = np.linspace(0.0, 0.25, 200) if sg > 0 else np.linspace(0.5, 0.25, 200)
    rim = RIM(vs)
    uu = np.clip((EYE_X - TAIL_X) / (rim[:, 0] - TAIL_X), 0, 1)
    pts = skin_point(uu, vs)
    i = int(np.argmin(np.abs(pts[:, 2] - EYE_Z)))
    return pts[i]
EYES = {sg: eye_base(sg) for sg in (1, -1)}
NORMALS = {sg: unit([0.30, 0.82 * sg, 0.45]) for sg in (1, -1)}

def body_colour(P, u, v):
    c = hide(P)
    # Paler, rubbery lip; dark creases round the eyes.
    c = mix(c, np.array([0.42, 0.30, 0.27]), 0.45 * smooth(0.95, 1.0, u))
    for sg in (1, -1):
        r = np.linalg.norm(P - EYES[sg], axis=1)
        c = mix(c, DEEP * 0.7, np.exp(-((r - 0.028) / 0.008) ** 2) * 0.6)
    return c

rings = [0, 0.06, 0.13, 0.22, 0.32, 0.41, 0.50, 0.59, 0.67, 0.75, 0.82, 0.885, 0.935, 0.97, 1.0]
sheet.add(skin_point, len(rings), 24, (0.0, 0.012, 1.0, 0.550), body_weights, body_colour, hide_height, us=rings, far=([0, 0.24, 0.52, 0.80, 1.0], 8))

def maw_colour(P, u, v):
    c = mix(np.array([0.44, 0.27, 0.25]), np.array([0.175, 0.092, 0.098]), smooth(0.04, 0.34, u))
    c = mix(c, np.array([0.030, 0.018, 0.022]), smooth(0.34, 0.85, u))
    fold = fbm(np.stack([v * 30, u * 3, 0 * u], axis=1), 12, 2)
    return c * (1 + 0.28 * fold * (1 - u))[:, None]
sheet.add(maw_point, 6, 24, (0.0, 0.565, 0.36, 0.80), maw_weights, maw_colour,
          lambda P, u, v: 0.0022 * np.sin(v * 2 * np.pi * 17) * smooth(0.12, 0.4, u) * (1 - u), us=[0, 0.10, 0.30, 0.55, 0.80, 1.0], flip=True, far=([0, 0.45, 1.0], 8))

# ---------------- teeth: thin fangs, uneven, curving into the mouth ----------------
def tooth_colour(P, u, v):
    c = mix(np.array([0.46, 0.38, 0.31]), np.array([0.83, 0.80, 0.70]), smooth(0.0, 0.45, u))
    return mix(c, np.array([0.90, 0.89, 0.83]), smooth(0.6, 1.0, u))

def tooth(v, length, lean, side, first=False, far=False, long=True):
    base = maw_point(np.array([0.035]), np.array([v]))[0]
    lower = np.sin(2 * np.pi * v) < -0.05
    inward = np.array([0.20, 0.0, 0.05]) - base
    inward[0] *= 0.3; inward[2] = 0
    inward = unit(inward) if np.linalg.norm(inward) > 1e-3 else np.array([-1.0, 0, 0])
    up = np.array([-0.30, 0.0, 1.0]) if lower else np.array([0.10, 0.0, -1.0])
    d = unit(unit(up) + inward * lean + np.array([0, side, 0]))
    bend = inward - d * (inward @ d); bend = unit(bend)
    start = base - d * 0.006
    def axis(u):
        u = np.asarray(u, float)[:, None]
        return start + d * u * (length + 0.006) + bend * (length * 0.30) * (u ** 2 - u * 0.45)
    r0 = 0.0032 + length * 0.055
    surf = round_piece(axis, lambda u: r0 * (1 - np.asarray(u, float)) ** 0.85, up=(0, 1, 0))
    j = float(jaw_part(RIM(np.array([v])), np.array([v]))[0])
    held = lambda P, u, vv, j=j: {"jaw": np.full(len(P), j), "body": np.full(len(P), 1 - j)}
    sheet.add(surf, 3 if long else 2, 3, (0.0, 0.825, 0.19, 0.99), held, tooth_colour, far=(2, 3) if far else None, paint=first)

# (place round the rim, length, lean inward, lean to the side)
LOWER = [(0.548, 0.030, 0.35, 0.0), (0.607, 0.052, 0.30, -0.1), (0.634, 0.028, 0.25, 0.15),
         (0.660, 0.070, 0.25, 0.0), (0.688, 0.026, 0.4, -0.15), (0.716, 0.082, 0.22, 0.08), (0.742, 0.034, 0.35, 0.0),
         (0.768, 0.060, 0.30, -0.06), (0.796, 0.090, 0.20, -0.1), (0.824, 0.024, 0.3, 0.1), (0.850, 0.064, 0.25, 0.05),
         (0.878, 0.030, 0.3, -0.1), (0.905, 0.048, 0.3, 0.1), (0.962, 0.030, 0.35, 0.0)]
UPPER = [(0.045, 0.022, 0.3, 0.0), (0.080, 0.040, 0.25, 0.1), (0.112, 0.024, 0.3, 0.0), (0.145, 0.062, 0.2, -0.1),
         (0.180, 0.030, 0.35, 0.05), (0.213, 0.050, 0.25, 0.1), (0.250, 0.026, 0.3, -0.1), (0.288, 0.056, 0.22, -0.08),
         (0.322, 0.028, 0.3, 0.1), (0.356, 0.066, 0.2, 0.05), (0.392, 0.024, 0.3, 0.0), (0.425, 0.044, 0.25, -0.1), ]
for i, (v, length, lean, side) in enumerate(LOWER + UPPER):
    tooth(v, length, lean, side, first=i == 0, far=v in (0.607, 0.716, 0.796, 0.905, 0.145, 0.356), long=length > 0.040)

# ---------------- eyes: small, with a pupil and a glint ----------------
for sg in (1, -1):
    n = NORMALS[sg]; base = EYES[sg] - n * 0.004
    a1 = unit(np.cross([0, 0, 1], n)) * -sg; a2 = np.cross(n, a1)
    if a2[2] < 0:
        a2 = -a2
    def eye(u, v, n=n, base=base, a1=a1, a2=a2):
        a = np.asarray(u, float) * np.pi * 0.55; b = 2 * np.pi * np.asarray(v, float)
        return base + n * (0.015 * np.cos(a))[:, None] + (a1 * (np.cos(b))[:, None] + a2 * (np.sin(b))[:, None]) * (0.021 * np.sin(a))[:, None]
    def eye_colour(P, u, v):
        c = mix(np.array([0.025, 0.030, 0.045]), np.array([0.40, 0.46, 0.48]), smooth(0.44, 0.52, u))
        c = mix(c, np.array([0.06, 0.05, 0.05]), smooth(0.66, 0.74, u))
        c = mix(c, hide(P), smooth(0.86, 0.95, u))
        # a small light, up and forward
        d = np.hypot(u * np.cos(2 * np.pi * v) - 0.12, u * np.sin(2 * np.pi * v) - 0.20)
        return mix(c, np.array([0.88, 0.92, 0.94]), np.exp(-(d / 0.11) ** 2))
    sheet.add(eye, 4, 8, (0.22, 0.825, 0.38, 0.99), "body", eye_colour, far=None, paint=sg > 0, us=[0, 0.42, 0.72, 1.0])

# ---------------- fins: soft membranes held by rays ----------------
def fin(root, edge, thick, rays):
    """root(c), edge(c): the two borders, c 0..1 across the fin. One closed, thin skin."""
    def surface(u, v):
        u = np.asarray(u, float); v = np.asarray(v, float) % 1.0
        c = np.where(v <= 0.5, 2 * v, 2 - 2 * v)
        side = np.sign(0.5 - v)
        a, b = root(c), edge(c)
        scallop = 1 - 0.09 * np.abs(np.sin(np.pi * c * rays))
        p = a + (b - a) * (u * np.where(u > 0.75, 1 - (1 - scallop) * smooth(0.75, 1.0, u), 1.0))[:, None]
        n = np.cross(edge(np.full(len(c), 1.0)) - root(np.full(len(c), 1.0)), edge(np.full(len(c), 0.0)) - root(np.full(len(c), 0.0)))
        span = root(np.full(len(c), 1.0)) - root(np.full(len(c), 0.0))
        along = edge(np.full(len(c), 0.5)) - root(np.full(len(c), 0.5))
        n = np.cross(span, along); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        t = thick * (1 - 0.82 * u) * np.sin(np.pi * np.clip(c, 0.02, 0.98)) ** 0.5
        wave = 0.006 * np.sin(c * np.pi * rays * 2) * u
        return p + n * (side * t + wave)[:, None]
    return surface

def membrane(rays):
    def colour(P, u, v):
        c = np.where(v % 1.0 <= 0.5, 2 * (v % 1.0), 2 - 2 * (v % 1.0))
        ray = np.exp(-(((c * rays * 2) % 1.0 - 0.5) / 0.17) ** 2)
        base = mix(hide(P), np.array([0.535, 0.420, 0.385]), smooth(0.20, 0.95, u))
        base = mix(base, DEEP * 0.75, (1 - ray) * smooth(0.25, 0.6, u) * 0.65)
        return mix(base, np.array([0.70, 0.585, 0.530]), ray * smooth(0.35, 1.0, u) * 0.60)
    def height(P, u, v):
        c = np.where(v % 1.0 <= 0.5, 2 * (v % 1.0), 2 - 2 * (v % 1.0))
        return 0.0028 * np.exp(-(((c * rays * 2) % 1.0 - 0.5) / 0.2) ** 2) * smooth(0.1, 0.4, u)
    return colour, height

def line(a, b, bulge=(0, 0, 0)):
    a, b, m = np.array(a, float), np.array(b, float), np.array(bulge, float)
    return lambda c: a + (b - a) * np.asarray(c, float)[:, None] + m * np.sin(np.pi * np.asarray(c, float))[:, None]

# tail: a rounded fan
tail_edge_path = path([(-0.445, 0, 0.142), (-0.492, 0, 0.090), (-0.508, 0, 0.0), (-0.492, 0, -0.092), (-0.440, 0, -0.140)])
tail = fin(line((-0.285, 0, 0.046), (-0.285, 0, -0.046)), lambda c: tail_edge_path(np.asarray(c, float)), 0.012, 4)
col, hei = membrane(4)
sheet.add(tail, 4, 16, (0.38, 0.565, 0.66, 0.80),
          lambda P, u, v: {"tail2": smooth(-0.295, -0.36, P[:, 0]), "tail1": 1 - smooth(-0.295, -0.36, P[:, 0])},
          col, hei, us=[0, 0.34, 0.72, 1.0], far=(3, 6))
# dorsal and anal
dorsal = fin(line((-0.065, 0, 0.170), (-0.215, 0, 0.078)), line((-0.185, 0, 0.255), (-0.295, 0, 0.100), (-0.025, 0, 0.020)), 0.009, 3)
col, hei = membrane(3)
sheet.add(dorsal, 3, 12, (0.86, 0.565, 1.0, 0.80),
          lambda P, u, v: {"tail1": smooth(-0.08, -0.22, P[:, 0]), "body": 1 - smooth(-0.08, -0.22, P[:, 0])}, col, hei, far=None)
anal = fin(line((-0.225, 0, -0.086), (-0.095, 0, -0.195)), line((-0.305, 0, -0.112), (-0.205, 0, -0.262), (-0.02, 0, -0.02)), 0.009, 3)
sheet.add(anal, 3, 12, (0.86, 0.565, 1.0, 0.80),
          lambda P, u, v: {"tail1": smooth(-0.08, -0.22, P[:, 0]), "body": 1 - smooth(-0.08, -0.22, P[:, 0])}, col, hei, paint=False, far=None)
# pectorals: small round paddles
col, hei = membrane(4)
for name, sg in (("finL", 1), ("finR", -1)):
    edge_path = path([(-0.075, sg * 0.245, -0.040), (-0.128, sg * 0.272, -0.078), (-0.135, sg * 0.270, -0.130), (-0.105, sg * 0.245, -0.172), (-0.050, sg * 0.215, -0.176)])
    pec = fin(line((0.015, sg * 0.196, -0.066), (0.005, sg * 0.187, -0.128)), lambda c, e=edge_path: e(np.asarray(c, float)), 0.010, 4)
    sheet.add(pec, 4, 12, (0.68, 0.565, 0.84, 0.80),
              lambda P, u, v, name=name: {name: smooth(0.05, 0.45, u), "body": 1 - smooth(0.05, 0.45, u)},
              col, hei, paint=sg > 0, far=(2, 4))

# ---------------- the rod and its light ----------------
rod_line = path([(0.170, 0, 0.190), (0.200, 0, 0.270), (0.232, 0, 0.338), (0.285, 0, 0.398), (0.368, 0, 0.412), (0.428, 0, 0.383), (0.452, 0, 0.352)])
def rod_weights(P, u, v):
    a, b, c = share(u, [0.0, 0.46, 0.73], 0.5)
    k = smooth(0.14, 0.30, u)
    return {"body": 1 - k, "rod1": a * k, "rod2": b * k, "rod3": c * k}
rod = round_piece(rod_line, lambda u: 0.0135 - 0.0078 * np.clip(np.asarray(u, float) * 1.6, 0, 1), up=(0, 1, 0))
sheet.add(rod, 8, 4, (0.40, 0.825, 0.70, 0.90), rod_weights, lambda P, u, v: mix(hide(P), BLOOM, 0.35 * smooth(0.2, 0.9, u)), hide_height, far=(4, 3))

ESCA = np.array([0.466, 0.0, 0.325]); AXIS_E = unit([0.45, 0.0, -0.9])
def esca(u, v):
    u = np.asarray(u, float); b = 2 * np.pi * np.asarray(v, float)
    d = -0.040 + 0.078 * u
    r = np.interp(u, [0, 0.14, 0.34, 0.55, 0.76, 0.91, 1.0], [0.0045, 0.012, 0.028, 0.034, 0.028, 0.016, 0.0])
    a1 = np.array([0.0, 1.0, 0.0]); a2 = np.cross(AXIS_E, a1)
    return ESCA + AXIS_E * d[:, None] + (a1 * np.cos(b)[:, None] + a2 * np.sin(b)[:, None]) * r[:, None]
def esca_colour(P, u, v):
    c = mix(DEEP, np.array([0.76, 0.84, 0.78]), smooth(0.20, 0.40, u))
    c = mix(c, np.array([0.90, 0.95, 0.88]), smooth(0.45, 0.65, u))
    return c
def esca_glow(P, u, v):
    k = smooth(0.24, 0.55, u) * (0.80 + 0.20 * fbm(P * 90.0, 22, 2))
    k = k * (1 - 0.45 * smooth(0.82, 1.0, u))
    return np.array([0.52, 0.86, 0.80]) * k[:, None]
sheet.add(esca, 7, 10, (0.72, 0.825, 0.88, 0.99), "rod3", esca_colour, glow=esca_glow, far=(4, 4), us=[0, 0.14, 0.34, 0.55, 0.76, 0.91, 1.0])
# little skin flags on the light
for i, (d, length, tilt) in enumerate([((0.35, 0.45, 0.85), 0.070, 0.2), ((-0.45, -0.5, 0.70), 0.055, -0.2), ((0.95, -0.1, 0.05), 0.048, 0.1)]):
    d = unit(d)
    def flag_axis(u, d=d, length=length):
        u = np.asarray(u, float)[:, None]
        return ESCA + d * (0.018 + length * u) + np.array([-0.012, 0, 0]) * u ** 2
    flag = round_piece(flag_axis, lambda u: 0.0048 * (1 - np.asarray(u, float)), up=(0, 1, 0))
    sheet.add(flag, 3, 3, (0.90, 0.825, 1.0, 0.99), "rod3", lambda P, u, v: mix(np.array([0.42, 0.40, 0.37]), np.array([0.86, 0.92, 0.86]), u),
              glow=lambda P, u, v: np.array([0.45, 0.76, 0.72]) * smooth(0.55, 1.0, u)[:, None], far=None, paint=i == 0)

# ---------------- motion ----------------
def swimming(t):
    out = {"body": Pose(rot=turn("z", -0.045 * math.sin(t + 0.3)) @ turn("y", 0.018 * math.sin(2 * t + 0.6)),
                        loc=(0, 0.007 * math.sin(t - 0.4), 0.004 * math.sin(2 * t))),
           "tail1": Pose(rot=turn("z", 0.24 * math.sin(t))),
           "tail2": Pose(rot=turn("z", 0.40 * math.sin(t - 1.25))),
           "jaw": Pose(rot=turn("y", 0.055 * math.sin(t - 0.6))),
           "rod1": Pose(rot=turn("y", 0.050 * math.sin(t - 1.0)) @ turn("z", 0.070 * math.sin(t - 1.2))),
           "rod2": Pose(rot=turn("y", 0.085 * math.sin(t - 1.9)) @ turn("z", 0.100 * math.sin(t - 2.1))),
           "rod3": Pose(rot=turn("y", 0.130 * math.sin(t - 2.8)) @ turn("z", 0.140 * math.sin(t - 3.0)))}
    for name, sg, late in (("finL", 1, 0.0), ("finR", -1, 2.2)):
        out[name] = Pose(rot=turn("z", sg * 0.28 * math.sin(2 * t - late)) @ turn("x", sg * 0.16 * math.sin(2 * t - late - 1.1)))
    return out

def waiting(t):
    out = {"body": Pose(rot=turn("y", 0.020 * math.sin(t)), loc=(0, 0, 0.007 * math.sin(t - 0.8))),
           "tail1": Pose(rot=turn("z", 0.06 * math.sin(t + 1.0))),
           "tail2": Pose(rot=turn("z", 0.12 * math.sin(t - 0.2))),
           "jaw": Pose(rot=turn("y", 0.030 * math.sin(2 * t))),
           "rod1": Pose(rot=turn("y", 0.09 * math.sin(2 * t)) @ turn("z", 0.11 * math.sin(t))),
           "rod2": Pose(rot=turn("y", 0.14 * math.sin(2 * t - 0.9)) @ turn("z", 0.17 * math.sin(t - 0.8))),
           "rod3": Pose(rot=turn("y", 0.24 * math.sin(2 * t - 1.8)) @ turn("z", 0.24 * math.sin(t - 1.6)))}
    for name, sg, late in (("finL", 1, 0.0), ("finR", -1, 2.6)):
        out[name] = Pose(rot=turn("z", sg * 0.20 * math.sin(3 * t - late)))
    return out

sheet.finish("angler", R, [Clip("swim", 1.8, 16, swimming), Clip("idle", 6.0, 12, waiting)])
