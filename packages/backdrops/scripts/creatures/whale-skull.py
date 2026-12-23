"""クジラの頭骨（ヒゲクジラ）。長い三角の吻、後ろの丸い後頭部、横へ張り出した頬の骨、左右の下顎。bun make.ts whale-skull
吻が +X、足元が原点、長さ1。動きなし。色は風化した淡い灰褐色で、下ほど汚れて暗い。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.85)

ivory = rgb(0.74, 0.69, 0.58)
pale = rgb(0.84, 0.80, 0.70)
dirt = rgb(0.38, 0.32, 0.23)
crack = rgb(0.46, 0.40, 0.31)
dark = rgb(0.10, 0.085, 0.07)

def bone(P, tone=1.0, seed=2):
    """Weathered bone: blotched, seamed, stained darker toward the ground."""
    P = np.atleast_2d(P)
    c = np.broadcast_to(ivory, (len(P), 3)) * np.asarray(tone, float).reshape(-1, 1) * (1 + 0.16 * fbm(P * 13, seed, 3))[:, None]
    c = mix(c, crack, smooth(0.58, 0.82, vnoise(P * 24, seed + 5)) * 0.65)
    return np.clip(mix(c, dirt, smooth(0.125, 0.015, P[:, 2]) * 0.82), 0, 1)

def strip(rows, up, tone=1.0, seed=2):
    """A band of faces between the lines of points in rows[i] (same number in each), turned toward `up`."""
    rows = np.asarray(rows, float); n, m = rows.shape[:2]
    verts = rows.reshape(-1, 3)
    faces = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)]
    total = 0.0
    for f in faces:
        q = verts[list(f)]
        total += (np.cross(q[1] - q[0], q[2] - q[0]) + np.cross(q[2] - q[0], q[3] - q[0])) @ np.asarray(up, float)
    if total < 0:
        faces = [f[::-1] for f in faces]
    tones = np.broadcast_to(np.asarray(tone, float), (m,))
    s.part(verts, faces, bone(verts, np.tile(tones, n), seed))

# ---------- the rostrum: two broad jaw plates, two bars along the middle and the gutter between ----------
XS = [-0.10, 0.02, 0.14, 0.26, 0.37, 0.45, 0.50]
half = pchip([(-0.10, 0.150), (-0.01, 0.128), (0.09, 0.108), (0.19, 0.086), (0.29, 0.064), (0.38, 0.044), (0.45, 0.027), (0.50, 0.006)])
topz = pchip([(-0.10, 0.160), (0.09, 0.128), (0.29, 0.092), (0.45, 0.064), (0.50, 0.052)])
deep = pchip([(-0.10, 0.075), (0.09, 0.050), (0.29, 0.032), (0.45, 0.019), (0.50, 0.010)])
for sg in (1, -1):
    w = half(XS); z = topz(XS); t = deep(XS)
    inner = [(x, sg * min(0.026, a * 0.5), h) for x, a, h in zip(XS, w, z)]
    mid = [(x, sg * a * 0.66, h + 0.004 - k * 0.18) for x, a, h, k in zip(XS, w, z, t)]
    edge = [(x, sg * a, h - k * 0.45) for x, a, h, k in zip(XS, w, z, t)]
    under = [(x, sg * a * 0.92, h - k) for x, a, h, k in zip(XS, w, z, t)]
    belly = [(x, sg * min(0.020, a * 0.4), h - k * 1.05) for x, a, h, k in zip(XS, w, z, t)]
    strip(np.stack([inner, mid, edge], axis=1), (0, 0, 1), tone=[0.90, 0.98, 1.10])
    strip(np.stack([edge, under], axis=1), (0, sg, 0), tone=[0.95, 0.66])
    strip(np.stack([under, belly], axis=1), (0, 0, -1), tone=[0.66, 0.55])
    # the bar beside the middle: rounded, paler, standing proud
    bx = [-0.09, 0.02, 0.14, 0.27, 0.39, 0.495]
    path = np.array([(x, sg * (0.026 - 0.020 * smooth(0.3, 0.5, x)), float(topz(x)) + 0.004) for x in bx])
    rr = rings_along(path, [0.020, 0.022, 0.019, 0.015, 0.010, 0], 3, spin=math.pi / 2)
    v, f = loft(rr, orient=False)
    s.part(v, f, bone(v, 1.14, 4))
# the gutter down the middle
gx = [-0.09, 0.05, 0.19, 0.33, 0.46]
gutter = [[(x, sg * 0.030 * (1 - smooth(0.25, 0.5, x)), float(topz(x)) - 0.014) for sg in (1, -1)] for x in gx]
strip(gutter, (0, 0, 1), tone=0.36)

# ---------- the braincase: broad, rounded behind ----------
N = 10
def section(x, wide, low, high):
    a = 2 * np.pi * np.arange(N) / N + np.pi / 2            # from the crown round
    mid = (low + high) / 2; h = (high - low) / 2
    c, sn = np.cos(a), np.sin(a)
    return np.stack([np.full(N, x), c * wide, mid + np.where(sn > 0, sn * h, sn * h * 0.8)], axis=1)
rings = [V(-0.462, 0, 0.105)[None, :], section(-0.445, 0.092, 0.040, 0.165), section(-0.385, 0.150, 0.018, 0.200),
         section(-0.270, 0.170, 0.022, 0.208), section(-0.165, 0.150, 0.045, 0.190), section(-0.075, 0.120, 0.070, 0.158)]
v, f = loft(rings)
s.part(v, f, bone(v, 0.93, 6))
# the great back-of-the-head shield, pointing forward, with its ridge
rim = [(-0.085, 0.000, 0.178), (-0.165, 0.050, 0.212), (-0.270, 0.105, 0.222), (-0.375, 0.135, 0.206), (-0.438, 0.085, 0.184)]
ridge = [(-0.085, 0.000, 0.180), (-0.165, 0.000, 0.246), (-0.270, 0.000, 0.262), (-0.375, 0.000, 0.238), (-0.446, 0.000, 0.190)]
for sg in (1, -1):
    flank = [(x, sg * y, z) for x, y, z in rim]
    hollow = [(x, sg * y * 0.52, z - 0.010) for (x, y, _), (_, _, z) in zip(rim, ridge)]
    strip(np.stack([ridge, hollow, flank], axis=1), (0, 0, 1), tone=[1.18, 0.82, 1.08], seed=8)
    strip(np.stack([flank, [(x, sg * y * 0.96, z - 0.040) for x, y, z in rim]], axis=1), (-0.2, sg, 0), tone=[0.92, 0.62], seed=8)

def disc(centre, normal, rx, ry, n, colour, dome=0.0, spin=0.0, middle=None):
    centre = np.asarray(centre, float); normal = norm(normal)
    u = norm(np.cross(normal, (1, 0, 0) if abs(normal[0]) < 0.9 else (0, 0, 1))); w = np.cross(normal, u)
    a = 2 * np.pi * np.arange(n) / n + spin
    ring = centre + u * (np.cos(a) * rx)[:, None] + w * (np.sin(a) * ry)[:, None]
    verts = np.concatenate([ring, [centre + normal * dome]])
    faces = [(i, (i + 1) % n, n) for i in range(n)]
    if np.cross(verts[1] - verts[0], verts[n] - verts[0]) @ normal < 0:
        faces = [f[::-1] for f in faces]
    cols = colour(verts) if callable(colour) else np.tile(colour, (n + 1, 1))
    if middle is not None:
        cols = np.array(cols); cols[n] = middle
    s.part(verts, faces, cols)

# the hole for the spinal cord and the two knobs beside it
disc((-0.466, 0, 0.108), (-1, 0, 0), 0.030, 0.030, 6, dark)
for sg in (1, -1):
    disc((-0.456, sg * 0.052, 0.092), (-1, sg * 0.25, 0), 0.026, 0.042, 6, lambda P: bone(P, 1.1, 9), dome=0.038)
# the nostrils on top, in front of the shield
for sg in (1, -1):
    disc((-0.040, sg * 0.040, 0.182), (0.25, sg * 0.1, 1), 0.018, 0.040, 5, dark, dome=-0.006)

# ---------- the bones over the eyes and the cheek arches ----------
for sg in (1, -1):
    # over the eye: a broad flat wing standing out sideways, sloping down to its thick end
    front = [(-0.035, 0.085, 0.172), (-0.075, 0.170, 0.138), (-0.092, 0.238, 0.108)]
    back = [(-0.175, 0.085, 0.186), (-0.165, 0.170, 0.142), (-0.160, 0.250, 0.108)]
    side = lambda pts, dz: [(x, sg * y, z - dz) for x, y, z in pts]
    crown = [(x, sg * y, z + 0.010) for x, y, z in [(-0.105, 0.085, 0.190), (-0.120, 0.170, 0.147), (-0.126, 0.246, 0.114)]]
    strip(np.stack([side(front, 0), crown, side(back, 0)], axis=1), (0, 0, 1), tone=[1.12, 0.92, 1.06], seed=12)
    strip(np.stack([side(back, 0), side(back, 0.028)], axis=1), (-1, 0, 0), tone=[0.90, 0.6], seed=12)
    strip(np.stack([side(back, 0.028), side(front, 0.028)], axis=1), (0, 0, -1), tone=0.55, seed=12)
    strip(np.stack([side(front, 0.028), side(front, 0)], axis=1), (1, 0, 0), tone=[0.6, 0.95], seed=12)
    peak = crown[2]
    strip(np.stack([[side(front, 0)[2], side(front, 0.028)[2]], [peak, (peak[0], peak[1], peak[2] - 0.038)],
                    [side(back, 0)[2], side(back, 0.028)[2]]]), (0, sg, 0), tone=[1.0, 0.7], seed=12)
    # the cheek: a thick arch from behind, out and forward toward the wing
    path = bezier([(-0.385, sg * 0.120, 0.095), (-0.350, sg * 0.245, 0.085), (-0.260, sg * 0.258, 0.085), (-0.180, sg * 0.238, 0.090)], 5)
    rr = rings_along(path, [0.050, 0.044, 0.033, 0.028, 0.030], 5, spin=math.pi / 2)
    rr.append((path[-1] + V(0.022, 0, 0.002))[None, :])
    v, f = loft(rr)
    s.part(v, f, bone(v, 1.02, 14))

# ---------- the two lower jaws, bowed out and lying beside the skull ----------
for sg in (1, -1):
    path = bezier([(-0.415, sg * 0.235, 0.048), (-0.300, sg * 0.325, 0.020), (0.020, sg * 0.305, 0.022),
                   (0.330, sg * 0.165, 0.028), (0.492, sg * 0.022, 0.040)], 10)
    path[0, 2] = 0.050
    radii = [(0.022, 0.030), (0.030, 0.054), (0.029, 0.047), (0.023, 0.037), (0.022, 0.034), (0.021, 0.032),
             (0.020, 0.030), (0.018, 0.028), (0.015, 0.024), (0.010, 0.014)]
    rr = rings_along(path, radii, 5, spin=math.pi / 2)
    rr = [(path[0] + norm(path[0] - path[1]) * 0.018)[None, :]] + rr + [(path[-1] + norm(path[-1] - path[-2]) * 0.012)[None, :]]
    v, f = loft(rr)
    s.part(v, f, bone(v, np.where(v[:, 2] > 0.045, 1.10, 0.95), 16))

P = np.concatenate([p[0] for p in s.pieces])
fit(s, 1.0, centre=True)
s.finish("whale-skull", far=False, shade=0.45)
