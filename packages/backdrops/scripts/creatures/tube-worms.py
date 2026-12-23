"""チューブワームの束。少し曲がった白い管6本の口の襟から、先の丸い赤い房のえらが出る。bun make.ts tube-worms
足元が原点、高さが1。idle：えらが別々に揺れ、ときどき2本が順に引っ込んで、ゆっくり出てくる。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.6)
rng = np.random.default_rng(12)

white = rgb(0.83, 0.80, 0.73)
grime = rgb(0.45, 0.40, 0.34)
red = rgb(0.66, 0.17, 0.16)
deep = rgb(0.40, 0.08, 0.11)
rose = rgb(0.84, 0.42, 0.36)

# (foot, how the mouth stands off it, height of the mouth, thickness, gill length)
TUBES = [((0.00, 0.01), (0.02, -0.03), 0.70, 0.047, 0.31), ((0.11, 0.06), (0.14, 0.05), 0.52, 0.043, 0.28),
         ((-0.09, 0.08), (-0.14, 0.10), 0.59, 0.044, 0.29), ((-0.08, -0.08), (-0.11, -0.15), 0.40, 0.040, 0.26),
         ((0.08, -0.09), (0.16, -0.12), 0.31, 0.037, 0.24), ((0.01, 0.12), (0.01, 0.19), 0.23, 0.034, 0.22)]
MOUTH = []
for i, ((fx, fy), (mx, my), high, thick, gill) in enumerate(TUBES):
    foot = V(fx, fy, 0.02)
    mouth = V(fx + mx, fy + my, high)
    bow = V(rng.uniform(-0.045, 0.045), rng.uniform(-0.045, 0.045), 0)
    mid = V(fx + mx * 0.25, fy + my * 0.25, high * 0.52) + bow
    way = norm(mouth - mid)
    rings = rings_along(np.array([foot, mid, mouth - way * 0.030, mouth]),
                        [thick * 1.05, thick * 0.92, thick * 0.98, thick * 1.48], 5, spin=i)     # the collar flares
    rings.append((mouth - way * thick * 0.9)[None, :])                   # the dark inside the mouth
    v, f = loft(rings, orient=False)
    tone = rng.uniform(0.92, 1.05)
    s.part(v, f, ring_colours(rings, [mix(grime, white, 0.15), white * 0.80 * tone, white * 0.86 * tone,
                                      white * 1.14 * tone, rgb(0.20, 0.07, 0.07)]), "body")

    # ---- the gill: a soft, thick tuft, swelling in the middle and round at its end ----
    root = mouth - way * 0.025
    curl = V(rng.uniform(-1, 1), rng.uniform(-1, 1), 0) * gill * 0.16
    U = np.array([0.0, 0.22, 0.52, 0.80, 0.95, 1.0])
    path = np.array([root + way * gill * u + curl * u * u for u in U])
    thickest = thick * 1.12
    rr = rings_along(path, [thickest * k for k in (0.62, 0.90, 1.08, 0.94, 0.58, 0.0)], 6, spin=i * 0.7)
    v, f = loft(rr, orient=False)
    streak = np.array([1.22, 0.74, 1.10, 0.80, 1.18, 0.70])             # fine lengthwise lines of the lamellae
    shades = [deep, mix(deep, red, 0.75), red, mix(red, rose, 0.35), mix(red, rose, 0.75), rose]
    cols = np.concatenate([np.clip(c[None, :] * (streak[:, None] if len(r) == 6 else 1.0), 0, 1) for r, c in zip(rr, shades)])
    s.part(v, f, cols, f"gill{i + 1}")
    MOUTH.append((root, way))

# the clump the tubes grow from
N = 7
a = 2 * np.pi * np.arange(N) / N
rim = np.stack([(0.20 + 0.045 * np.cos(a * 3)) * np.cos(a), (0.19 + 0.04 * np.sin(a * 2)) * np.sin(a), np.zeros(N)], axis=1)
rings = [rim, V(0.01, 0.01, 0.085)[None, :]]
v, f = loft(rings, orient=False)
s.part(v, f, mottled(ring_colours(rings, [grime * 0.8, grime]), v, 0.3, 20, 3), "body")

k, shift = fit(s, 1.0)
at = lambda p: np.asarray(p, float) * k + shift
R = Rig()
R.bone("body", None, at((0, 0, 0.05)))
for i, (root, way) in enumerate(MOUTH):
    R.bone(f"gill{i + 1}", "body", at(root))

def hide(c, start):
    """0 out .. 1 drawn in: quickly in, a short wait, slowly out. c: 0..1 through the loop."""
    q = (c - start) % 1.0
    return float(smooth(0.0, 0.09, q) * (1 - smooth(0.20, 0.46, q)))

def breathe(t):
    c = t / (2 * math.pi)
    out = {}
    for i, (root, way) in enumerate(MOUTH):
        phase = [0.0, 2.3, 4.4, 1.2, 3.3, 5.4][i]
        sway = turn("x", 0.15 * math.sin(t + phase) + 0.05 * math.sin(2 * t + phase * 2)) @ turn("y", 0.14 * math.sin(t + phase + 1.7))
        swirl = turn(way, 0.20 * math.sin(t + phase * 1.3))
        q = hide(c, 0.08) if i == 1 else hide(c, 0.56) if i == 3 else 0.0
        out[f"gill{i + 1}"] = Pose(rot=sway @ swirl, loc=tuple(-way * q * 0.05 * k),
                                   scale=(1 - 0.50 * q, 1 - 0.50 * q, 1 - 0.80 * q))
    return out

s.finish("tube-worms", R, [Clip("idle", 5.0, 16, breathe)], far=False, shade=0.20)
