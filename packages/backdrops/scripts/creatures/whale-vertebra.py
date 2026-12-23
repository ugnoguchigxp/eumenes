"""クジラの背骨の1節。円柱の椎体と、上と左右の突起。bun make.ts whale-vertebra
背骨の向きが X、足元が原点、高さ1。動きなし。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.85)

ivory = rgb(0.74, 0.69, 0.58)
dirt = rgb(0.34, 0.29, 0.21)

def bone(P, tone=1.0, seed=2):
    P = np.atleast_2d(P)
    c = np.broadcast_to(ivory, (len(P), 3)) * np.asarray(tone, float).reshape(-1, 1) * (1 + 0.20 * fbm(P * 6, seed, 3))[:, None]
    return np.clip(mix(c, dirt, smooth(0.42, 0.02, P[:, 2]) * 0.80), 0, 1)

# ---------- the body of the vertebra: a short drum, waisted, with flat ringed ends ----------
N = 8
a = 2 * np.pi * np.arange(N) / N + np.pi / N
R0, ZC = 0.285, 0.265
def ring(x, r):
    return np.stack([np.full(N, x), np.cos(a) * r * 1.08, ZC + np.sin(a) * r], axis=1)
rings = [ring(-0.170, R0), ring(0.0, R0 * 0.84), ring(0.170, R0)]
v, f = loft(rings, orient=False)
v2 = v; s.part(v, f, bone(v, 0.95, 3))
for sg in (1, -1):
    end = ring(sg * 0.170, R0)                                  # its own points, so the edge is crisp
    middle = V(sg * 0.140, 0, ZC)[None, :]                      # dished
    rr = [end, middle] if sg > 0 else [middle, end]
    v, f = loft(rr, orient=False)
    tones = [1.20, 0.60] if sg > 0 else [0.60, 1.20]
    s.part(v, f, bone(v, np.concatenate([np.full(len(r), t) for r, t in zip(rr, tones)]), 4))

def slab(base, tip, tone=(0.92, 1.12), seed=5):
    """A tapering plank from four corners at its root to four at its end."""
    base = np.asarray(base, float); tip = np.asarray(tip, float)
    v, f = loft([base, tip], orient=True)
    faces = list(f)
    end = (4, 5, 6, 7)
    q = v[list(end)]
    if np.cross(q[1] - q[0], q[2] - q[0]) @ (tip.mean(axis=0) - base.mean(axis=0)) < 0:
        end = end[::-1]
    faces.append(end)
    s.part(v, faces, bone(v, np.r_[np.full(4, tone[0]), np.full(4, tone[1])], seed))

def rect(cx, cy, cz, hx, hy, along="z"):
    """Four corners about a point: flat in the plane across `along`."""
    if along == "z":
        return [(cx - hx, cy - hy, cz), (cx + hx, cy - hy, cz), (cx + hx, cy + hy, cz), (cx - hx, cy + hy, cz)]
    return [(cx - hx, cy, cz - hy), (cx + hx, cy, cz - hy), (cx + hx, cy, cz + hy), (cx - hx, cy, cz + hy)]

# the arch over the spinal cord: two posts and the tall spine above them, leaning back
for sg in (1, -1):
    slab(rect(0.0, sg * 0.135, 0.485, 0.095, 0.048), rect(-0.015, sg * 0.038, 0.680, 0.085, 0.036), seed=5)
    # a small joint facing forward
    rr = rings_along(np.array([(0.060, sg * 0.070, 0.640), (0.190, sg * 0.085, 0.725)]), [0.042, 0], 3, spin=sg)
    v, f = loft(rr)
    s.part(v, f, bone(v, 1.02, 6))
    # the side processes
    slab(rect(0.0, sg * 0.270, 0.300, 0.095, 0.070, "y"), rect(-0.020, sg * 0.610, 0.330, 0.072, 0.030, "y"), seed=7)
slab(rect(-0.015, 0.0, 0.650, 0.085, 0.045), rect(-0.085, 0.0, 1.000, 0.055, 0.022), tone=(0.96, 1.16), seed=8)

fit(s, 1.0 * (lambda P: (P.max(axis=0) - P.min(axis=0)).max() / (P[:, 2].max() - P[:, 2].min()))(np.concatenate([p[0] for p in s.pieces])))
s.finish("whale-vertebra", far=False, shade=0.40)
