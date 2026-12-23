"""柱状サンゴ。blender --background --factory-startup --python coral-pillar.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

rng = np.random.default_rng(61)
# x, y, height, thickness, lean
columns = [(0.02, 0.0, 0.98, 0.092), (0.21, 0.08, 0.70, 0.082), (-0.02, 0.235, 0.52, 0.070), (-0.22, 0.09, 0.84, 0.086),
           (-0.16, -0.18, 0.43, 0.078), (0.12, -0.19, 0.62, 0.074)]

def pillar(mesh, x, y, high, thick, sides, stations, seed):
    x, y = x * 0.86, y * 0.86
    out = V(x, y, 0) * 0.62 + V(math.sin(seed * 2.1), math.cos(seed * 3.3), 0) * 0.03
    at = lambda t: V(x, y, 0) + out * t * t * high + V(0, 0, high * t)
    ref = V(1, 0.13, 0)
    loops, ts = [], []
    for k, (t, fat) in enumerate(stations):
        wob = rng.random(sides)
        ids = mesh.loop(at(t), V(out[0] * t * 2, out[1] * t * 2, 1), thick * fat, sides, ref, phase=seed + 0.35 * k,
                        wobble=lambda i: 0.86 + 0.28 * wob[i])
        loops.append(ids); ts.append([t] * sides)
    for a, b in zip(loops, loops[1:]):
        mesh.band(a, b, V(0, 0, 1))
    apex = mesh.point(at(stations[-1][0] + thick * 0.45 / high))
    mesh.fan(loops[-1], apex)
    return [i for l in loops for i in l] + [apex], [t for l in ts for t in l] + [1.05]

def build(sides, stations):
    m = Mesh(); ids, ts = [], []
    for n, (x, y, high, thick) in enumerate(columns):
        a, b = pillar(m, x, y, high, thick if sides > 4 else thick * 1.1, sides, stations, n + 1)
        ids += a; ts += b
    P = np.array([m.p[i] for i in ids]); t = np.array(ts)
    col = mix(V(0.33, 0.28, 0.20), V(0.63, 0.55, 0.37), smooth(0.05, 0.55, t))
    col = mix(col, V(0.80, 0.74, 0.58), smooth(0.78, 1.0, t))
    col = tint(col, P, 33, patch=0.13, speck=0.11, warm=0.04)
    m.paint(ids, col)
    return m

near = build(7, [(0.0, 1.45), (0.26, 0.96), (0.58, 0.98), (0.82, 1.1), (0.95, 0.96)])
far = build(3, [(0.0, 1.3), (0.55, 1.0), (0.92, 1.1)])
done("coral-pillar", near, far, shade=0.5)
