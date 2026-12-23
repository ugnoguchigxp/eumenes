"""フクロウナギ。bun make.ts gulper

体長1、口先が +X、尾の先の光る器官が -X の端。むちのような尾から口の縁までを1枚の皮に編み、
下顎の下は大きくたるむ袋。口の中は別の面でくぼませる。
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib import *
from rig import *
from pieces import Sheet, round_piece

fresh(".")
sheet = Sheet((256, 256), rough=0.42, glow=True)

def loop(points):
    p = np.array(points, float); n = len(p)
    def f(v):
        k = (np.asarray(v, float) % 1.0) * n
        i = np.floor(k).astype(int); t = (k - i)[:, None]
        a, b, c, d = p[(i - 1) % n], p[i % n], p[(i + 1) % n], p[(i + 2) % n]
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    return f

# ---------------- the outline ----------------
TOP = pchip([(-0.5, 0.0018), (-0.42, 0.0032), (-0.32, 0.0060), (-0.20, 0.0120), (-0.07, 0.025), (0.06, 0.050), (0.17, 0.068), (0.27, 0.072), (0.37, 0.062), (0.45, 0.044), (0.50, 0.022)])
BOTTOM = pchip([(-0.5, -0.0018), (-0.42, -0.0032), (-0.32, -0.0060), (-0.20, -0.0125), (-0.07, -0.032), (0.02, -0.070), (0.10, -0.140), (0.19, -0.202), (0.28, -0.214), (0.36, -0.186), (0.43, -0.138), (0.50, -0.090)])
WIDE = pchip([(-0.5, 0.0018), (-0.42, 0.0030), (-0.32, 0.0054), (-0.20, 0.0108), (-0.07, 0.024), (0.03, 0.048), (0.13, 0.082), (0.24, 0.101), (0.34, 0.097), (0.42, 0.072), (0.47, 0.040), (0.50, 0.012)])
WIDEST = pchip([(-0.5, 0.0), (-0.07, -0.003), (0.03, -0.012), (0.12, -0.048), (0.22, -0.070), (0.32, -0.082), (0.42, -0.070), (0.50, -0.02)])

# The mouth's rim: v 0 left corner, 0.25 the snout's tip, 0.5 right corner, 0.75 the lower jaw's tip.
RIM = loop([(0.205, 0.078, -0.006), (0.375, 0.062, 0.012), (0.500, 0.0, 0.020), (0.375, -0.062, 0.012),
            (0.205, -0.078, -0.006), (0.362, -0.094, -0.078), (0.470, 0.0, -0.096), (0.362, 0.094, -0.078)])
THROAT = np.array([0.085, 0.0, -0.045])
MOUTH_AXIS = unit(np.array([0.40, 0.0, -0.040]) - THROAT)
NECK, NECK_U = 0.01, 0.40   # where the whip of the tail ends, and how much of the picture's length it gets

def section(x, v):
    a = 2 * np.pi * v; c, s = np.cos(a), np.sin(a)
    zc = WIDEST(x); w = WIDE(x)
    high = np.where(s >= 0, TOP(x) - zc, zc - BOTTOM(x))
    n = np.where(s >= 0, 2.2, 1.9)
    y = np.sign(c) * np.abs(c) ** (2 / n) * w
    z = zc + np.sign(s) * np.abs(s) ** (2 / n) * high
    return np.stack([x, y, z], axis=1)

def skin_point(u, v):
    """u: 0 the tail's tip .. 1 the lip."""
    u = np.clip(np.asarray(u, float), 0, 1); v = np.asarray(v, float)
    rim = RIM(v)
    f = np.clip((u - NECK_U) / (1 - NECK_U), 0, 1)
    x = np.where(u < NECK_U, -0.497 + (NECK + 0.497) * u / NECK_U, NECK + (rim[:, 0] - NECK) * f)
    low = smooth(0.15, -0.45, np.sin(2 * np.pi * v))
    k = smooth(0.30 + 0.28 * low, 1.0, f)[:, None]
    p = section(x, v) * (1 - k) + rim * k
    # The jaw's bone: a ridge along the whole rim.
    out = p - np.stack([p[:, 0], 0 * u, WIDEST(p[:, 0])], axis=1)
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
    p = p + out * (0.0070 * np.exp(-((f - 0.93) / 0.055) ** 2) * (1 - smooth(0.93, 1.0, f)))[:, None]
    # The slack pouch folds along its length.
    fold = np.cos(2 * np.pi * v * 6) * low * smooth(0.05, 0.4, f) * (1 - smooth(0.7, 0.95, f))
    return p + out * (0.0042 * fold)[:, None]

def maw_point(t, v):
    t = np.clip(np.asarray(t, float), 0, 1)
    rim = RIM(np.asarray(v, float))
    s = np.interp(t, [0, 0.10, 0.35, 0.65, 1.0], [0, 0.07, 0.33, 0.66, 1.0])
    p = rim + (THROAT - rim) * s[:, None]
    d = p - THROAT
    away = d - MOUTH_AXIS * (d @ MOUTH_AXIS)[:, None]
    away /= np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-6)
    low = smooth(0.15, -0.45, np.sin(2 * np.pi * np.asarray(v, float)))
    bulge = (0.012 + 0.030 * low) * np.sin(np.pi * s) - 0.008 * np.exp(-((t - 0.09) / 0.08) ** 2) * smooth(0.0, 0.09, t)   # meets the skin at the lip
    return p + away * bulge[:, None]

# ---------------- bones ----------------
JOINTS = [0.20, 0.11, 0.035, -0.04, -0.115, -0.19, -0.265, -0.335, -0.40, -0.45, -0.50]
R = Rig()
R.bone("body", None, (JOINTS[0], 0, 0))
TAIL = R.chain("tail", "body", [(x, 0, float(WIDEST(x))) for x in JOINTS[1:-1]])
R.bone("jaw1", "body", (0.20, 0, -0.008))
R.bone("jaw2", "jaw1", (0.335, 0, -0.062))
R.bone("pouch", "jaw1", (0.25, 0, -0.045))
R.bone("finL", "body", (0.035, 0.046, -0.022)); R.bone("finR", "body", (0.035, -0.046, -0.022))

def spine(x):
    """The chain's share of each point by how far back it lies."""
    w = share(-np.asarray(x, float), [-1.0] + [-j for j in JOINTS[1:-1]], 0.5)
    return dict(zip(["body"] + TAIL, w))

def jaw_line(x):
    """Height of the lower jaw's bone, hinge to tip."""
    return np.interp(x, [0.205, 0.362, 0.47], [-0.006, -0.078, -0.096])

def mouth_weights(P, low):
    """low: 1 on the lower half of the mouth (jaw and pouch), 0 on the upper."""
    x, z = P[:, 0], P[:, 2]
    jaw = low * smooth(0.19, 0.31, x)
    front = smooth(0.29, 0.40, x)
    # What hangs under the jaw's bone balloons.
    pouch = low * smooth(0.0, 0.085, jaw_line(x) - z + 0.012) * smooth(0.02, 0.12, x) * (1 - smooth(0.40, 0.47, x))
    jaw = jaw + (1 - jaw) * pouch * smooth(0.08, 0.2, x)
    w = {"jaw1": jaw * (1 - front) * (1 - pouch), "jaw2": jaw * front * (1 - pouch), "pouch": pouch}
    rest = 1 - w["jaw1"] - w["jaw2"] - w["pouch"]
    for n, k in spine(x).items():
        w[n] = k * rest
    return w

def skin_weights(P, u, v):
    return mouth_weights(P, smooth(0.22, -0.30, np.sin(2 * np.pi * v)))

def maw_weights(P, u, v):
    low = smooth(0.22, -0.30, np.sin(2 * np.pi * v)) * (1 - 0.6 * smooth(0.5, 1.0, u))
    return mouth_weights(P, low)

# ---------------- colours ----------------
BLACK = np.array([0.225, 0.210, 0.245]); SOOT = np.array([0.320, 0.280, 0.305]); SHEEN = np.array([0.420, 0.390, 0.425])

def hide(P):
    big = fbm(P * 9.0, 13, 3); mid = fbm(P * 28.0, 14, 3); fine = fbm(P * 90.0, 15, 2)
    c = mix(BLACK, SOOT, smooth(-0.15, 0.45, big))
    c = mix(c, SHEEN, smooth(0.15, 0.6, mid) * 0.35)
    # A darker back and a paler belly, so the round of it can be read in the dim water.
    under = smooth(0.05, -0.13, P[:, 2])
    return c * (0.82 + 0.34 * under + 0.10 * fine)[:, None]

def body_colour(P, u, v):
    c = hide(P)
    low = smooth(0.15, -0.45, np.sin(2 * np.pi * v))
    f = np.clip((u - NECK_U) / (1 - NECK_U), 0, 1)
    # The stretched membrane of the pouch: thinner, browner, streaked along its folds.
    pouch = low * smooth(0.02, 0.3, f) * (1 - smooth(0.82, 0.92, f))
    c = mix(c, np.array([0.400, 0.295, 0.305]), 0.62 * pouch * (0.75 + 0.25 * fbm(P * 20.0, 21, 3)))
    streak = np.exp(-(((v * 20) % 1.0 - 0.5) / 0.14) ** 2)
    c = mix(c, BLACK * 0.65, 0.55 * streak * pouch)
    vein = 1 - smooth(0.0, 0.07, np.abs(fbm(P * 24.0, 23, 2)))
    c = mix(c, np.array([0.50, 0.34, 0.36]), 0.30 * vein * pouch)
    # The jaw's bone, and a row of tiny sense organs along each side.
    c = mix(c, np.array([0.45, 0.39, 0.42]), 0.55 * np.exp(-((f - 0.93) / 0.03) ** 2))
    side = np.exp(-((v - 0.035) / 0.012) ** 2) + np.exp(-((v - 0.465) / 0.012) ** 2)
    dots = np.exp(-(((P[:, 0] * 40) % 1.0 - 0.5) / 0.16) ** 2)
    return mix(c, np.array([0.55, 0.52, 0.56]), np.clip(side * dots, 0, 1) * (1 - smooth(0.12, 0.2, P[:, 0])) * smooth(-0.45, -0.3, P[:, 0]) * 0.7)

def body_height(P, u, v):
    low = smooth(0.15, -0.45, np.sin(2 * np.pi * v))
    f = np.clip((u - NECK_U) / (1 - NECK_U), 0, 1)
    streak = np.exp(-(((v * 20) % 1.0 - 0.5) / 0.16) ** 2)
    return -0.0024 * streak * low * smooth(0.02, 0.3, f) * (1 - smooth(0.82, 0.92, f)) + 0.0012 * fbm(P * 45.0, 29, 3)

# where the rings sit: along the tail, then from the neck to the lip
us = [NECK_U * (x + 0.497) / (NECK + 0.497) for x in (-0.497, -0.47, -0.435, -0.385, -0.33, -0.27, -0.20, -0.125, -0.055)]
us += [NECK_U + (1 - NECK_U) * f for f in (0.0, 0.10, 0.21, 0.32, 0.43, 0.54, 0.65, 0.74, 0.82, 0.89, 0.945, 1.0)]
far_us = [us[i] for i in (0, 3, 6, 9, 11, 13, 15, 17, 19, 20)]
sheet.add(skin_point, len(us), 24, (0.0, 0.012, 1.0, 0.550), skin_weights, body_colour, body_height, us=us, far=(far_us, 8))

def maw_colour(P, u, v):
    c = mix(np.array([0.45, 0.30, 0.32]), np.array([0.205, 0.128, 0.155]), smooth(0.04, 0.34, u))
    c = mix(c, np.array([0.030, 0.022, 0.032]), smooth(0.34, 0.85, u))
    fold = np.exp(-(((v * 16) % 1.0 - 0.5) / 0.18) ** 2)
    c = c * (1 - 0.28 * fold * (1 - u))[:, None]
    # tiny teeth along the lip
    teeth = smooth(0.55, 0.8, vnoise(np.stack([v * 130, u * 0, u * 0], axis=1), 31)) * np.exp(-((u - 0.05) / 0.03) ** 2)
    return mix(c, np.array([0.66, 0.62, 0.60]), teeth)
sheet.add(maw_point, 5, 24, (0.0, 0.575, 0.40, 0.80), maw_weights, maw_colour,
          lambda P, u, v: 0.0022 * np.sin(v * 2 * np.pi * 16) * smooth(0.12, 0.4, u) * (1 - u), us=[0, 0.10, 0.35, 0.65, 1.0], flip=True, far=([0, 0.4, 1.0], 8))

# ---------------- eyes: tiny, right at the tip of the snout ----------------
for sg in (1, -1):
    n = unit([0.45, 0.75 * sg, 0.48])
    base = np.array([0.458, 0.0285 * sg, 0.029])
    a1 = unit(np.cross([0, 0, 1], n)) * -sg; a2 = np.cross(n, a1)
    if a2[2] < 0:
        a2 = -a2
    def eye(u, v, n=n, base=base, a1=a1, a2=a2):
        a = np.asarray(u, float) * np.pi * 0.55; b = 2 * np.pi * np.asarray(v, float)
        return base + n * (0.0070 * np.cos(a))[:, None] + (a1 * (np.cos(b))[:, None] + a2 * (np.sin(b))[:, None]) * (0.0102 * np.sin(a))[:, None]
    def eye_colour(P, u, v):
        c = mix(np.array([0.020, 0.025, 0.040]), np.array([0.34, 0.37, 0.40]), smooth(0.50, 0.60, u))
        c = mix(c, hide(P), smooth(0.74, 0.84, u))
        d = np.hypot(u * np.cos(2 * np.pi * v) - 0.10, u * np.sin(2 * np.pi * v) - 0.20)
        return mix(c, np.array([0.92, 0.95, 0.96]), np.exp(-(d / 0.14) ** 2))
    sheet.add(eye, 4, 7, (0.91, 0.575, 0.995, 0.73), "body", eye_colour, far=None, paint=sg > 0, us=[0, 0.44, 0.72, 1.0])

# ---------------- the long low fins along the tail ----------------
def ribbon(x0, x1, height, up):
    """A low membrane from x0 (front) back to x1, three sides round: left root, edge, right root."""
    def surface(u, v):
        u = np.asarray(u, float); v = np.asarray(v, float) % 1.0
        x = x0 + (x1 - x0) * u
        base = (TOP(x) if up > 0 else BOTTOM(x)) - up * 0.004
        rise = height * np.sin(np.pi * np.clip(u * 0.86 + 0.07, 0, 1)) ** 0.6 * (1 - 0.72 * u) * (1 + 0.10 * np.sin(u * 37))
        half = np.minimum(0.0040, WIDE(x) * 0.55)
        y = np.interp(v, [0, 1 / 3, 2 / 3, 1], [1, 0, -1, 1]) * half
        z = base + up * np.interp(v, [0, 1 / 3, 2 / 3, 1], [0, 1, 0, 0]) * (rise + 0.004)
        x = x - np.interp(v, [0, 1 / 3, 2 / 3, 1], [0, 1, 0, 0]) * 0.018 * np.sin(np.pi * u)
        return np.stack([x, y, z], axis=1)
    return surface

def fin_colour(P, u, v):
    edge = np.clip(1 - np.abs((v % 1.0) - 1 / 3) * 3, 0, 1)
    ray = np.exp(-(((u * 34) % 1.0 - 0.5) / 0.15) ** 2)
    c = mix(hide(P), np.array([0.45, 0.35, 0.38]), edge * 0.8)
    return mix(c, BLACK * 0.7, ray * edge * 0.6)
fin_weights = lambda P, u, v: spine(P[:, 0])
sheet.add(ribbon(0.09, -0.36, 0.034, 1), 12, 3, (0.42, 0.575, 0.89, 0.655), fin_weights, fin_colour, far=(5, 3))
sheet.add(ribbon(-0.035, -0.34, 0.022, -1), 9, 3, (0.42, 0.575, 0.89, 0.655), fin_weights, fin_colour, far=None, paint=False)

# ---------------- tiny pectoral paddles ----------------
for name, sg in (("finL", 1), ("finR", -1)):
    def pec(u, v, sg=sg):
        u = np.asarray(u, float); v = np.asarray(v, float) % 1.0
        c = np.where(v <= 0.5, 2 * v, 2 - 2 * v); side = np.sign(0.5 - v)
        root = np.array([0.048, 0.050 * sg, -0.010]) + np.array([-0.024, -0.002 * sg, -0.026]) * c[:, None]
        tip = np.stack([-0.002 - 0.020 * np.sin(np.pi * c), sg * (0.090 + 0.014 * np.sin(np.pi * c)), -0.004 - 0.055 * c], axis=1)
        p = root + (tip - root) * u[:, None]
        p[:, 1] += side * 0.0035 * (1 - 0.8 * u) * np.sin(np.pi * np.clip(c, 0.03, 0.97))
        return p
    sheet.add(pec, 3, 8, (0.42, 0.68, 0.60, 0.80), lambda P, u, v, name=name: {name: smooth(0.1, 0.6, u), "body": 1 - smooth(0.1, 0.6, u)},
              lambda P, u, v: mix(hide(P), np.array([0.46, 0.37, 0.40]), smooth(0.2, 0.8, u)), paint=sg > 0, far=None)

# ---------------- the light at the tail's end ----------------
tip_bone = TAIL[-1]
def organ(u, v):
    u = np.asarray(u, float); b = 2 * np.pi * np.asarray(v, float)
    x = -0.462 - 0.050 * u
    r = np.interp(u, [0, 0.22, 0.45, 0.70, 0.88, 1.0], [0.0035, 0.0095, 0.0150, 0.0125, 0.0050, 0.0])
    return np.stack([x, np.cos(b) * r, np.sin(b) * r], axis=1)
def organ_colour(P, u, v):
    c = mix(BLACK, np.array([0.80, 0.56, 0.62]), smooth(0.14, 0.36, u))
    c = mix(c, np.array([0.95, 0.80, 0.82]), smooth(0.38, 0.52, u) * (1 - smooth(0.66, 0.80, u)))
    return mix(c, SOOT, smooth(0.90, 0.98, u))
def organ_glow(P, u, v):
    k = smooth(0.18, 0.45, u) * (1 - 0.5 * smooth(0.75, 1.0, u)) * (0.85 + 0.15 * fbm(P * 200.0, 41, 2))
    return np.array([0.88, 0.50, 0.60]) * k[:, None]
sheet.add(organ, 6, 8, (0.0, 0.825, 0.40, 0.99), tip_bone, organ_colour, glow=organ_glow, far=(4, 4), us=[0, 0.22, 0.45, 0.70, 0.88, 1.0])
# two thread-like feelers beside the light
for i, sg in enumerate((1, -1)):
    def thread_axis(u, sg=sg):
        u = np.asarray(u, float)
        return np.stack([-0.478 - 0.038 * u, sg * (0.008 + 0.022 * u), sg * (0.008 * u + 0.014 * u * u)], axis=1)
    thread = round_piece(thread_axis, lambda u: 0.0032 * (1 - np.asarray(u, float)) + 0.0004 * (np.asarray(u, float) < 0.999), up=(0, 0, 1))
    sheet.add(thread, 3, 3, (0.42, 0.825, 0.60, 0.99), tip_bone, lambda P, u, v: mix(SOOT, np.array([0.80, 0.60, 0.66]), u),
              glow=lambda P, u, v: np.array([0.55, 0.30, 0.38]) * smooth(0.3, 1.0, u)[:, None], far=None, paint=i == 0)

# ---------------- motion ----------------
def swimming(t):
    def aim(axis):
        rest = np.array([[x, 0, 0] for x in JOINTS], float); out = rest.copy()
        for i, x in enumerate(JOINTS):
            back = np.clip((0.20 - x) / 0.70, 0, 1)
            amp = 0.005 + 0.170 * back ** 1.6
            phase = t - 5.0 * back
            if axis == "z":
                out[i, 1] = amp * math.sin(phase)
            else:
                out[i, 2] = 0.55 * amp * math.sin(phase + 1.5)
        return rest, out
    side = follow(*aim("z"), "z"); lift = follow(*aim("y"), "y")
    q = 0.5 + 0.5 * math.sin(t - 1.2)          # the pouch fills
    bob = (0, 0.004 * math.sin(t), 0.006 * math.sin(t + 1.5))
    out = {"body": Pose(rot=turn("z", -0.3 * 0.05 * math.sin(t)) @ side[0] @ lift[0], loc=bob),
           "jaw1": Pose(rot=turn("y", -0.035 + 0.090 * math.sin(t - 0.4))),
           "jaw2": Pose(rot=turn("y", 0.050 * math.sin(t - 1.1))),
           "pouch": Pose(scale=(1.0 + 0.05 * q, 0.86 + 0.34 * q, 0.86 + 0.30 * q))}
    for n, a, b in zip(TAIL, side[1:], lift[1:]):
        out[n] = Pose(rot=a @ b)
    for name, sg, late in (("finL", 1, 0.0), ("finR", -1, 2.0)):
        out[name] = Pose(rot=turn("z", sg * 0.30 * math.sin(2 * t - late)) @ turn("x", sg * 0.22 * math.sin(2 * t - late - 1.0)))
    return out

sheet.finish("gulper", R, [Clip("swim", 2.6, 16, swimming)])
