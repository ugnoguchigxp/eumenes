"""アオウミガメ。bun make.ts turtle [--shape] から作る。

体長1（くちばし +0.5 から尾の先 -0.5 まで）。+X 頭、+Z 背、+Y 左。
甲羅（盛り上がった背と平たい腹甲、間に薄い縁）、首と頭、目のふくらみ、前ひれ、後ろひれ、尾を重ねてつなぐ。
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from lib import _hash
from rig import *
from finish import finish

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGE = argv[0] if argv else "full"
fresh(".")

# ---------------- the shell ----------------
S0, S1 = -0.455, 0.270
WIDE = pchip([(S0, 0.004), (-0.43, 0.050), (-0.38, 0.112), (-0.30, 0.188), (-0.18, 0.260), (-0.05, 0.292),
              (0.08, 0.282), (0.17, 0.243), (0.23, 0.182), (0.26, 0.108), (S1, 0.040)])
TOP = pchip([(S0, 0.004), (-0.40, 0.040), (-0.28, 0.088), (-0.14, 0.120), (0.0, 0.132), (0.12, 0.118),
             (0.20, 0.090), (0.25, 0.058), (S1, 0.030)])
BOTTOM = pchip([(S0, -0.006), (-0.40, -0.030), (-0.30, -0.060), (-0.10, -0.078), (0.10, -0.076), (0.20, -0.060),
                (0.25, -0.044), (S1, -0.020)])
RIM = pchip([(S0, 0.0), (-0.3, -0.004), (-0.05, -0.012), (0.1, -0.008), (0.2, 0.004), (S1, 0.006)])

def shell_width(x):
    """With the rear edge's shallow scallops."""
    return WIDE(x) * (1 + 0.022 * (1 - smooth(-0.22, -0.10, x)) * (np.abs(np.sin((x + 0.45) * np.pi / 0.052)) - 0.6))

def build_shell():
    nu, nv = 260, 240
    k = np.linspace(0, 1, nu)
    x = S0 + (S1 - S0) * (0.5 * k + 0.5 * (0.5 - 0.5 * np.cos(np.pi * k)))
    th = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    th = th - 0.18 * np.sin(2 * th)          # more lines round the rim
    c, sn = np.cos(th)[None, :], np.sin(th)[None, :]
    X = x[:, None] * np.ones((1, nv))
    w = shell_width(X)
    top = sn >= 0
    y = np.sign(c) * np.abs(c) ** np.where(top, 2 / 2.15, 1.0) * w
    rim, hi, lo = RIM(X), TOP(X), BOTTOM(X)
    zt = rim + 0.006 + np.abs(sn) ** (2 / 2.1) * np.maximum(hi - rim - 0.006, 0)
    q = 1 - np.abs(c)
    zb = rim - 0.008 * np.clip(np.abs(sn) * 6, 0, 1) - np.maximum(rim - lo - 0.008, 0) * smooth(0.07, 0.34, q)
    z = np.where(top, zt, zb)
    z = np.where(np.abs(sn) < 1e-9, rim, z)
    pts = np.stack(np.broadcast_arrays(X, y, z), axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("shell", verts, faces, True)

# ---------------- neck and head ----------------
H_W = pchip([(0.16, 0.085), (0.24, 0.068), (0.29, 0.056), (0.33, 0.055), (0.375, 0.068), (0.42, 0.072),
             (0.455, 0.063), (0.48, 0.046), (0.493, 0.029), (0.50, 0.006)])
H_T = pchip([(0.16, 0.055), (0.24, 0.052), (0.29, 0.050), (0.33, 0.055), (0.375, 0.072), (0.42, 0.078),
             (0.455, 0.068), (0.48, 0.047), (0.493, 0.028), (0.50, 0.004)])
H_B = pchip([(0.16, -0.062), (0.24, -0.050), (0.29, -0.042), (0.33, -0.040), (0.375, -0.045), (0.42, -0.042),
             (0.455, -0.035), (0.48, -0.029), (0.493, -0.022), (0.50, -0.008)])
MOUTH = pchip([(0.375, -0.020), (0.40, -0.012), (0.43, -0.007), (0.46, -0.008), (0.485, -0.008), (0.50, -0.012)])

def build_head():
    nu, nv = 200, 128
    x = np.linspace(0.16, 0.50, nu)
    th = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    X = x[:, None] * np.ones((1, nv))
    c, sn = np.cos(th)[None, :], np.sin(th)[None, :]
    mid = 0.004
    big = 1 + 0.07 * smooth(0.30, 0.38, X)
    y = np.sign(c) * np.abs(c) ** (2 / 2.3) * H_W(X) * big
    z = mid + np.sign(sn) * np.abs(sn) ** (2 / 2.2) * np.where(sn >= 0, H_T(X) - mid, mid - H_B(X)) * big
    pts = np.stack(np.broadcast_arrays(X, y, z), axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("head", verts, faces, True)

EYE = np.array([0.436, 0.064, 0.031])
def build_eye(sign):
    nu, nv = 30, 32
    th = np.linspace(0.04, np.pi - 0.04, nu); ph = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    c = EYE * [1, sign, 1] - [0, 0.002 * sign, 0]
    pts = c + np.stack([np.sin(th)[:, None] * np.cos(ph)[None, :] * 0.026,
                        np.cos(th)[:, None] * np.ones((1, nv)) * 0.014 * sign,
                        np.sin(th)[:, None] * np.sin(ph)[None, :] * 0.023], axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("eye", verts, faces, True)

# ---------------- flippers and tail ----------------
def path(points):
    p = np.array(points, float); t = np.linspace(0, 1, len(p))
    f = [pchip(list(zip(t, p[:, k]))) for k in range(3)]
    return lambda u: np.stack([f[k](u) for k in range(3)], axis=1)

FORE_LE = path([(0.175, 0.150, -0.022), (0.212, 0.270, -0.026), (0.185, 0.400, -0.036), (0.105, 0.530, -0.046),
                (-0.010, 0.635, -0.053), (-0.138, 0.705, -0.056)])
FORE_TE = path([(0.060, 0.150, -0.030), (0.060, 0.255, -0.032), (0.022, 0.375, -0.042), (-0.038, 0.500, -0.049),
                (-0.095, 0.605, -0.054), (-0.150, 0.700, -0.056)])
HIND_LE = path([(-0.270, 0.110, -0.040), (-0.322, 0.185, -0.040), (-0.390, 0.245, -0.042), (-0.468, 0.268, -0.043)])
HIND_TE = path([(-0.358, 0.085, -0.044), (-0.420, 0.130, -0.044), (-0.462, 0.185, -0.044), (-0.482, 0.254, -0.043)])

def blade(name, le, te, thick, sign, nu, nv=56):
    u = np.linspace(0, 1, nu)
    m = np.array([1.0, sign, 1.0])
    pts, attr = wing(le(u) * m, te(u) * m, thick(u), [0, 0, 1], nv)
    verts, faces = grid_mesh(pts)
    return new_object(name, verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

def fore_thick(u):
    return np.interp(u, [0, 0.15, 0.3, 0.6, 0.85, 1.0], [0.064, 0.042, 0.027, 0.018, 0.0095, 0.0060])

def hind_thick(u):
    return np.interp(u, [0, 0.3, 0.7, 1.0], [0.040, 0.020, 0.012, 0.0060])

def build_tail():
    nu, nv = 40, 24
    u = np.linspace(0, 1, nu)
    x = -0.40 - 0.099 * u
    r = np.interp(u, [0, 0.4, 0.8, 1], [0.030, 0.018, 0.009, 0.004])
    a = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    pts = np.stack([x[:, None] * np.ones((1, nv)), np.cos(a)[None, :] * r[:, None] * 1.2,
                    -0.022 + 0.012 * u[:, None] + np.sin(a)[None, :] * r[:, None] * 0.8], axis=-1)
    verts, faces = grid_mesh(pts)
    return new_object("tail", verts, faces, True)

# ---------------- the plates of the back ----------------
JOINT_X = [0.232, 0.120, -0.010, -0.140, -0.268, -0.372]
VW_X = [-0.372, -0.322, -0.268, -0.205, -0.140, -0.075, -0.010, 0.055, 0.120, 0.178, 0.232]
VW_Y = [0.030, 0.064, 0.050, 0.100, 0.060, 0.110, 0.062, 0.108, 0.056, 0.076, 0.050]
COSTAL_X = [0.055, -0.075, -0.205]
EDGE = 0.835

def plates(p):
    """For points of the back: how far from the nearest seam, the plate's number and its growth centre."""
    x, a = p[:, 0], np.abs(p[:, 1])
    w = np.maximum(WIDE(np.clip(x, S0, S1)), 0.02)
    u = a / w
    vw = np.interp(x, VW_X, VW_Y)
    inner = u < EDGE
    d = np.abs(u - EDGE) * w
    in_v = inner & (a < vw) & (x < JOINT_X[0]) & (x > JOINT_X[-1])
    d = np.where(inner & (x < JOINT_X[0]) & (x > JOINT_X[-1]), np.minimum(d, np.abs(a - vw) * 0.93), d)
    for jx in JOINT_X:
        curve = jx + 0.014 * np.clip(a / np.maximum(vw, 0.03), 0, 1.3) ** 2 * (1 if jx < 0.2 else 0)
        d = np.where(inner & (a < vw + 0.004), np.minimum(d, np.abs(x - curve)), d)
    ident = np.zeros(len(p))
    cx = np.zeros(len(p)); cy = np.zeros(len(p))
    for i in range(5):
        own = in_v & (x <= JOINT_X[i]) & (x > JOINT_X[i + 1])
        ident = np.where(own, 1 + i, ident)
        cx = np.where(own, JOINT_X[i + 1] + 0.035, cx)
    lines = []
    for jx in COSTAL_X:
        k = np.clip((a - 0.10) / np.maximum(EDGE * w - 0.10, 0.03), 0, 1)
        line = jx - 0.040 * k ** 1.5
        lines.append(line)
        d = np.where(inner & (a >= vw - 0.004), np.minimum(d, np.abs(x - line)), d)
    bounds = [np.full(len(p), 0.40)] + lines + [np.full(len(p), -0.60)]
    for i in range(4):
        own = inner & ~in_v & (x <= bounds[i]) & (x > bounds[i + 1])
        ident = np.where(own, 11 + i + np.where(p[:, 1] >= 0, 0, 10), ident)
        cx = np.where(own, [0.10, -0.02, -0.15, -0.28][i], cx)
        cy = np.where(own, np.sign(p[:, 1]) * [0.125, 0.135, 0.125, 0.095][i], cy)
    # The rim's small plates, twelve a side.
    ang = np.arctan2(a / 0.29, (x + 0.09) / 0.36) / np.pi * 12.0
    f = np.abs(ang - np.round(ang))
    reach = np.hypot(a, (x + 0.09) * 0.8) * np.pi / 12.0
    d = np.where(~inner, np.minimum(d, f * reach), d)
    ident = np.where(~inner, 30 + np.floor(ang) + np.where(p[:, 1] >= 0, 0, 20), ident)
    cx = np.where(~inner, x, cx); cy = np.where(~inner, p[:, 1], cy)
    return d, ident, cx, cy

# ---------------- scales ----------------
def cells(p, size, seed=7):
    """A crazed pattern: how near the border between two cells (0 on it), and each cell's own number."""
    q = p / size
    base = np.floor(q).astype(np.int64)
    d1 = np.full(len(p), 9.0); d2 = np.full(len(p), 9.0); own = np.zeros(len(p))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + [dx, dy, dz]
                k = c + 100000
                jit = np.stack([_hash(k[:, 0], k[:, 1], k[:, 2], seed + i) for i in range(3)], axis=1)
                d = np.linalg.norm(q - (c + 0.15 + 0.7 * jit), axis=1)
                nearer = d < d1
                d2 = np.where(nearer, d1, np.minimum(d2, d))
                own = np.where(nearer, _hash(k[:, 0], k[:, 1], k[:, 2], seed + 5), own)
                d1 = np.minimum(d1, d)
    return (d2 - d1) * size, own

def some_cells(mask, p, size, seed):
    """cells() only where they will be seen."""
    e = np.ones(len(p)); o = np.zeros(len(p))
    if mask.any():
        e[mask], o[mask] = cells(p[mask], size, seed)
    return e, o

def flipper_scales(mask, p):
    """Flattened: the scales lie on the blade, whatever its thickness. Larger along the front edge."""
    q = p * np.array([1.0, 1.0, 0.25])
    lead = FORE_LE(np.linspace(0, 1, 60))
    front = 1 - smooth(0.018, 0.050, np.interp(np.abs(p[:, 1]), lead[:, 1], lead[:, 0]) - p[:, 0])
    e1, o1 = some_cells(mask & (front > 0.5), q * np.array([0.8, 1.15, 1.0]), 0.042, 7)
    e2, o2 = some_cells(mask & (front <= 0.5), q, 0.030, 17)
    pick = front > 0.5
    return np.where(pick, e1, e2), np.where(pick, o1, o2)

# ---------------- heights ----------------
def shell_top(p):
    return smooth(0.004, 0.022, p[:, 2] - RIM(np.clip(p[:, 0], S0, S1)))

def mouth_line(p):
    x, z = p[:, 0], p[:, 2]
    return np.exp(-((z - MOUTH(np.clip(x, 0.375, 0.50))) / 0.0042) ** 2) * smooth(0.385, 0.405, x)

def coarse(p, part, attr):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    h = np.zeros(len(p))
    shell = part == 0
    d, ident, cx, cy = plates(p)
    top = shell_top(p)
    h -= shell * top * 0.0038 * np.exp(-(d / 0.0060) ** 2)
    # A low keel down the back.
    h += shell * top * 0.004 * np.exp(-(y / 0.018) ** 2) * (1 - smooth(0.1, 0.2, x))
    # The hollow where the plastron's two halves meet.
    h -= shell * (1 - top) * (z < RIM(np.clip(x, S0, S1)) - 0.02) * 0.003 * np.exp(-(y / 0.010) ** 2)
    head = (part == 1) | (part == 5)
    h -= head * 0.0065 * mouth_line(p)
    # The hooked tip of the upper jaw and the brow over the eye.
    h += head * 0.004 * np.exp(-((x - 0.492) / 0.010) ** 2 - ((z + 0.004) / 0.008) ** 2 - (y / 0.012) ** 2)
    ex, ez = x - EYE[0], z - EYE[2]
    out = smooth(0.038, 0.052, np.abs(y))
    r = np.hypot(ex / 1.15, ez)
    h += head * out * 0.0042 * np.exp(-((r - 0.0170) / 0.0050) ** 2) * (0.7 + 0.5 * smooth(-0.004, 0.012, ez))
    h -= head * out * 0.0025 * np.exp(-(r / 0.0090) ** 4)
    # The neck's folds.
    neck = head * (1 - smooth(0.33, 0.37, x)) * smooth(0.24, 0.28, x)
    h += neck * 0.0014 * np.sin((x + 0.25 * z) * 2 * np.pi / 0.038)
    return h

def fine(p, part, attr):
    x, z = p[:, 0], p[:, 2]
    h = 0.0004 * fbm(p * 50.0, 3, 3)
    d, ident, cx, cy = plates(p)
    top = shell_top(p)
    h -= (part == 0) * top * 0.0026 * np.exp(-(d / 0.0032) ** 2)
    ang = np.arctan2(p[:, 1] - cy, x - cx)
    rays = vnoise(np.stack([np.cos(ang) * 7, np.sin(ang) * 7, ident * 3.7], axis=1), 61)
    h += (part == 0) * top * 0.0006 * (rays - 0.5)
    skin = (part == 2) | (part == 3) | (part == 4)
    e, o = flipper_scales(skin, p)
    h += skin * (0.0016 * smooth(0.0, 0.006, e) - 0.0008)
    head = (part == 1) | (part == 5)
    face = smooth(0.34, 0.38, x)
    e, o = some_cells(head & (face > 0), p, 0.031, 29)
    h += head * face * (0.0017 * smooth(0.0, 0.006, e) - 0.0008)
    e, o = some_cells(head & (face < 1), p * np.array([1.6, 1.0, 1.0]), 0.021, 31)
    h += head * (1 - face) * (0.0014 * smooth(0.0, 0.005, e) - 0.0007)
    r = np.hypot((x - EYE[0]) / 1.15, z - EYE[2])
    h += head * smooth(0.04, 0.052, np.abs(p[:, 1])) * 0.0012 * np.exp(-((r - 0.0115) / 0.0022) ** 2)
    return h

# ---------------- colour ----------------
def paint(p, part, attr):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    a = np.abs(y)
    broad = fbm(p * 8.0, 21, 3); mid = fbm(p * 28.0, 22, 3)
    col = lambda *c: np.array(c, float)
    cream = mix(col(0.73, 0.68, 0.50), col(0.62, 0.56, 0.40), np.clip(0.4 + broad + 0.5 * mid, 0, 1))
    # ---- the back's plates: olive and brown, rays fanning from where each grew ----
    d, ident, cx, cy = plates(p)
    wig = np.arctan2(y - cy, x - cx) + 0.10 * fbm(p * 30.0, 62, 3)
    ray = vnoise(np.stack([np.cos(wig) * 6.5, np.sin(wig) * 6.5, ident * 3.7], axis=1), 61)
    ray2 = vnoise(np.stack([np.cos(wig) * 10, np.sin(wig) * 10, ident * 1.3], axis=1), 63)
    tone = vnoise(np.stack([ident * 2.3, ident * 0.7, ident * 0.0], axis=1), 64)
    back = mix(col(0.325, 0.290, 0.180), col(0.230, 0.210, 0.140), smooth(0.3, 0.7, tone + 0.5 * broad))
    back = mix(back, col(0.58, 0.44, 0.235), smooth(0.50, 0.76, ray * 0.7 + ray2 * 0.3 + 0.12 * mid) * 0.9)
    back = mix(back, col(0.125, 0.105, 0.075), smooth(0.55, 0.80, (1 - ray) * 0.65 + (1 - ray2) * 0.35 + 0.15 * mid) * 0.8)
    back = back * (1 + 0.07 * mid)[:, None]
    back = mix(back, col(0.58, 0.54, 0.35), 0.75 * np.exp(-((d - 0.0064) / 0.0028) ** 2) * smooth(-0.1, 0.3, mid + 0.3))
    back = mix(back, col(0.095, 0.080, 0.055), np.exp(-(d / 0.0040) ** 2))
    # ---- the plastron: cream with faint seams ----
    seam = np.minimum(np.abs(y), np.min([np.abs(x + 0.02 * np.cos(a * 14) - s) for s in (0.17, 0.08, -0.04, -0.17, -0.28)], axis=0))
    under = mix(cream, col(0.45, 0.40, 0.28), 0.7 * np.exp(-(seam / 0.0040) ** 2) * (a < 0.19))
    shell = mix(under, back, shell_top(p))
    # ---- skin: grey-green scales with pale borders ----
    def scaled(e, o, dark, border, width):
        c = mix(dark, dark * 1.6, smooth(0.45, 1.0, o))
        c = c * (1 + 0.13 * mid)[:, None]
        return mix(c, border, 1 - smooth(width * 0.45, width, e))
    limbs = (part == 2) | (part == 3) | (part == 4)
    fe, fo = flipper_scales(limbs, p)
    fore = scaled(fe, fo, col(0.165, 0.185, 0.145), col(0.66, 0.64, 0.48), 0.0075)
    # The blades' undersides are pale, darkening toward the tips.
    low = smooth(0.2, -0.6, attr[:, 2])
    pale = mix(cream, col(0.34, 0.33, 0.26), np.clip(smooth(0.55, 0.95, attr[:, 0] + 0.25 * mid) + 0.55 * smooth(0.60, 0.74, fo) * smooth(0.25, 0.6, attr[:, 0]), 0, 1))
    pale = mix(pale, cream * 0.93, 1 - smooth(0.001, 0.0045, fe))
    blades = mix(fore, pale, low)
    blades = mix(blades, col(0.63, 0.59, 0.43), 0.8 * smooth(0.90, 0.99, attr[:, 1] + 0.03 * mid))
    # ---- head and neck ----
    head = (part == 1) | (part == 5)
    e, o = some_cells(head, p, 0.031, 29)
    headc = scaled(e, o, col(0.200, 0.180, 0.125), col(0.68, 0.63, 0.44), 0.0066)
    e2, o2 = some_cells(head, p * np.array([1.6, 1.0, 1.0]), 0.021, 31)
    neckc = scaled(e2, o2, col(0.235, 0.250, 0.200), col(0.52, 0.52, 0.40), 0.0048)
    skin = mix(neckc, headc, smooth(0.33, 0.39, x))
    throat = smooth(-0.002, -0.026, z + 0.010 * mid)
    skin = mix(skin, mix(cream, cream * 0.78, 1 - smooth(0.001, 0.004, e)), throat)
    # The horny beak.
    beak = smooth(0.468, 0.486, x + 0.004 * mid)
    skin = mix(skin, mix(col(0.50, 0.43, 0.29), col(0.27, 0.23, 0.17), smooth(-0.006, 0.02, z)), beak)
    jaw = np.exp(-((z - MOUTH(np.clip(x, 0.375, 0.50)) + 0.0090) / 0.0055) ** 2) * smooth(0.40, 0.43, x)
    skin = mix(skin, col(0.76, 0.69, 0.47), 0.75 * jaw)
    skin = mix(skin, col(0.045, 0.034, 0.028), np.clip(mouth_line(p) * 1.35, 0, 1))
    # Nostrils.
    nose = np.exp(-(((x - 0.493) / 0.0042) ** 2 + ((z - 0.014) / 0.0038) ** 2 + ((a - 0.010) / 0.0042) ** 2))
    skin = mix(skin, col(0.05, 0.04, 0.035), np.clip(nose * 1.5, 0, 1))
    # The eye: heavy lids, a dark ball with a bronze ring and a glint.
    ex, ez = x - EYE[0], z - EYE[2]
    r = np.hypot(ex / 1.15, ez)
    out = smooth(0.040, 0.052, a)
    lid = out * (1 - smooth(0.0170, 0.0220, r))
    skin = mix(skin, mix(col(0.60, 0.56, 0.41), col(0.34, 0.31, 0.22), smooth(-0.006, 0.01, ez)), lid)
    skin = mix(skin, col(0.080, 0.060, 0.042), out * (1 - smooth(0.0118, 0.0134, r)))
    skin = mix(skin, col(0.32, 0.23, 0.11), out * (1 - smooth(0.0096, 0.0110, r)))
    skin = mix(skin, col(0.018, 0.016, 0.016), out * (1 - smooth(0.0068, 0.0082, r)))
    glint = out * np.exp(-((ex - 0.0040) ** 2 + (ez - 0.0038) ** 2) / 0.0026 ** 2)
    skin = mix(skin, col(0.90, 0.92, 0.92), np.clip(glint, 0, 1))

    c = np.where((part == 0)[:, None], shell, skin)
    c = np.where(((part == 2) | (part == 3))[:, None], blades, c)
    c = np.where((part == 4)[:, None], scaled(fe, fo, col(0.25, 0.26, 0.20), col(0.62, 0.60, 0.45), 0.005), c)
    return c

# ---------------- the picture ----------------
# Left: the back seen from above, the fore flippers' two faces under it. Right: the head from the
# side, above and below, the plastron, the hind flippers. Left and right sides share places.
def chart(centre, normal, part, attr):
    x, y, z = centre[:, 0], centre[:, 1], centre[:, 2]
    up = normal[:, 2] >= 0
    c = np.where((normal[:, 2] > -0.25) & (z > RIM(np.clip(x, S0, S1)) - 0.010), 0, 1)
    head = (part == 1) | (part == 5)
    side = np.abs(normal[:, 1]) > np.abs(normal[:, 2])
    c = np.where(head, np.where(side, 2 + (y < 0), np.where(up, 4, 5)), c)
    c = np.where(part == 2, np.where(up, 6, 7) + 4 * (y < 0), c)
    c = np.where(part == 3, np.where(up, 8, 9) + 4 * (y < 0), c)
    c = np.where(part == 4, 1, c)
    return c

def uv(p, c, in_part):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    w = np.maximum(shell_width(np.clip(x, S0, S1)), 0.02)
    out = np.abs(y) + 0.9 * np.maximum(TOP(np.clip(x, S0, S1)) - z, 0) * np.clip(np.abs(y) / w, 0, 1) ** 3
    U = 0.005 + np.clip((np.sign(y) * out + 0.395) / 0.79, 0, 1) * 0.62
    V = 0.372 + np.clip((x - S0 + 0.005) / (S1 - S0 + 0.01), 0, 1) * 0.622
    def place(f, u, v, box):
        nonlocal U, V
        U = np.where(f, box[0] + np.clip(u, 0, 1) * (box[1] - box[0]), U)
        V = np.where(f, box[2] + np.clip(v, 0, 1) * (box[3] - box[2]), V)
    under = np.abs(y) + 0.9 * np.maximum(z - BOTTOM(np.clip(x, S0, S1)), 0) * np.clip(np.abs(y) / w, 0, 1) ** 3
    place(c == 1, (np.sign(y) * under + 0.37) / 0.74, (x + 0.505) / 0.78, (0.645, 0.995, 0.125, 0.470))
    hx = (x - 0.16) / 0.34
    place((c == 2) | (c == 3), hx, (z + 0.066) / 0.148, (0.645, 0.995, 0.795, 0.995))
    place(c == 4, hx, (y + 0.090) / 0.180, (0.645, 0.995, 0.640, 0.787))
    place(c == 5, hx, (y + 0.090) / 0.180, (0.645, 0.995, 0.480, 0.632))
    fore = in_part(2)(p)
    place((c == 6) | (c == 10), fore[:, 0], fore[:, 1], (0.008, 0.625, 0.190, 0.362))
    place((c == 7) | (c == 11), fore[:, 0], fore[:, 1], (0.008, 0.625, 0.008, 0.180))
    hind = in_part(3)(p)
    place((c == 8) | (c == 12), hind[:, 0], hind[:, 1], (0.645, 0.815, 0.008, 0.115))
    place((c == 9) | (c == 13), hind[:, 0], hind[:, 1], (0.825, 0.995, 0.008, 0.115))
    return np.stack([U, V], axis=1)

# ---------------- bones and motion ----------------
R = Rig()
R.bone("body", None, (0.0, 0, 0))
R.bone("neck", "body", (0.245, 0, 0.0)); R.bone("head", "neck", (0.355, 0, 0.005))
FORE, HIND = {}, {}
fore_mid = lambda u: FORE_LE(np.array([u]))[0] * 0.6 + FORE_TE(np.array([u]))[0] * 0.4
for side, sg in (("L", 1), ("R", -1)):
    m = np.array([1, sg, 1])
    FORE[side] = R.chain("fore" + side, "body", [tuple(fore_mid(u) * m) for u in (0.03, 0.36, 0.68)])
    HIND[side] = R.chain("hind" + side, "body", [(-0.315, 0.105 * sg, -0.040), (-0.405, 0.190 * sg, -0.042)])

def weights(p, part, attr):
    x = p[:, 0]
    head = (part == 1) | (part == 5)
    neck, hd = share(x, [0.25, 0.355], 0.5)
    k = np.where(head, smooth(0.235, 0.300, x), 0.0)
    w = {"neck": neck * k, "head": hd * k}
    fu = np.where(part == 2, attr[:, 0], 0.0)
    hu = np.where(part == 3, attr[:, 0], 0.0)
    for side, sg in (("L", 1), ("R", -1)):
        own = p[:, 1] * sg > 0
        hold = np.where((part == 2) & own, smooth(0.0, 0.20, fu), 0.0)
        for n, s in zip(FORE[side], share(fu, [0.0, 0.36, 0.68], 0.5)):
            w[n] = hold * s
        hold = np.where((part == 3) & own, smooth(0.05, 0.35, hu), 0.0)
        for n, s in zip(HIND[side], share(hu, [0.0, 0.55], 0.5)):
            w[n] = hold * s
    w["body"] = 1 - sum(w.values())
    return w

def stroke(size, spread):
    """One beat of the fore flippers: down quickly, up slowly, the tips following and twisting."""
    def pose(t):
        ph = t + 0.42 * (1 - math.cos(t))
        out = {"body": Pose(rot=turn("y", -0.045 * size * math.sin(ph - 0.4)), loc=(0.012 * size * math.sin(t - 0.5), 0, 0.022 * size * math.sin(ph - 0.3))),
               "neck": Pose(rot=turn("y", 0.035 * size * math.sin(ph - 0.9) + 0.02 * math.sin(t))),
               "head": Pose(rot=turn("y", 0.030 * size * math.sin(ph - 1.5)) @ turn("z", 0.025 * math.sin(t + 1.0)))}
        for side, sg in (("L", 1), ("R", -1)):
            for i, n in enumerate(FORE[side]):
                late = ph - (0.0, 0.52, 1.05)[i]
                lift = size * (0.55, 0.21, 0.19)[i] * math.cos(late) + spread[i]
                # The leading edge turns down on the way down, up on the way back.
                twist = size * (0.22, 0.12, 0.09)[i] * math.sin(late)
                sweep = size * (0.16, 0.07, 0.06)[i] * math.sin(late - 0.3)
                out[n] = Pose(rot=turn("x", sg * lift) @ turn("z", sg * sweep) @ turn("y", twist))
            for i, n in enumerate(HIND[side]):
                out[n] = Pose(rot=turn("z", sg * (0.10, 0.08)[i] * math.sin(t - 1.6 - 0.7 * i + (0 if sg > 0 else 0.9)) * (0.4 + 0.6 * size))
                              @ turn("x", sg * (0.10, 0.12)[i] * math.sin(t - 2.2 - 0.7 * i) * (0.3 + 0.7 * size)))
        return out
    return pose

def plain(obj, k):
    return (obj, np.zeros((len(obj.data.vertices), 3)), k)

parts = [plain(build_shell(), 0), plain(build_head(), 1), plain(build_eye(1), 5), plain(build_eye(-1), 5), plain(build_tail(), 4)]
for sign in (1, -1):
    parts.append((*blade("fore", FORE_LE, FORE_TE, fore_thick, sign, 130), 2))
    parts.append((*blade("hind", HIND_LE, HIND_TE, hind_thick, sign, 70), 3))

finish("turtle", STAGE, parts, coarse, fine, paint, chart, uv, R, weights,
       [Clip("swim", 2.6, 16, stroke(1.0, (0.06, 0.0, 0.0))), Clip("idle", 5.2, 8, stroke(0.16, (0.10, 0.03, 0.02)))],
       near=1800, far=300, colour_size=(512, 288), normal_size=(256, 128), cage=(0.005, 0.014), voxel=0.0027)
