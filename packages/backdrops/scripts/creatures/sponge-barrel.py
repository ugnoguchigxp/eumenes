"""樽形の海綿：縦の深い溝、広い口、暗い内側。bun make.ts sponge-barrel"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

# radius, height, depth of the grooves, shade on a ridge, shade in the groove beside it
OUT, LIP, IN = V(0.60, 0.42, 0.33), V(0.78, 0.64, 0.52), V(0.23, 0.15, 0.13)

def build(around, profile, floor, seed):
    rng = np.random.default_rng(seed)
    torn = fbm(np.array([[math.cos(TAU * k / around) * 2.2, math.sin(TAU * k / around) * 2.2, 0.3] for k in range(around)]), 15, 2)
    m = Mesh()
    loops = []
    for i, (r, z, ridge, high, low, tear) in enumerate(profile):
        ids = []
        for k in range(around):
            crest = k % 2 == 0
            a = TAU * k / around + 0.11 * math.sin(z * 4.5) + 0.05 * math.sin(z * 8.0 + TAU * k / around * 2)   # the ridges wander together
            d = np.array([[math.cos(a) * 1.8, math.sin(a) * 1.8, z * 2.5]])
            r2 = r * (1 + (ridge if crest else -ridge) * (0.82 + 0.36 * rng.random())) * (1 + 0.1 * fbm(d, 16, 2)[0])
            z2 = z + torn[k] * tear + (rng.random() - 0.5) * 0.02 * (z > 0)
            ids.append(m.point((r2 * math.cos(a), r2 * math.sin(a), z2), high if crest else low))
        loops.append(ids)
    for a, b in zip(loops, loops[1:]):
        m.band(a, b, V(0, 0, 1))
    apex = m.point((0, 0, floor), IN * 0.6)
    m.fan(loops[-1], apex)
    P = np.array(m.p)
    col = tint(np.array(m.c), P, 63, patch=0.12, speck=0.11, warm=0.04)
    m.c = list(col * (0.68 + 0.32 * smooth(0.0, 0.45, P[:, 2]))[:, None])
    return m

near = build(30, [(0.30, 0.00, 0.06, OUT * 0.75, OUT * 0.45, 0), (0.40, 0.15, 0.12, OUT * 0.95, OUT * 0.55, 0),
                  (0.475, 0.37, 0.15, OUT * 1.05, OUT * 0.55, 0), (0.50, 0.62, 0.16, OUT * 1.08, OUT * 0.56, 0),
                  (0.475, 0.87, 0.14, OUT * 1.15, OUT * 0.62, 0.03), (0.425, 1.02, 0.09, LIP, OUT * 0.95, 0.11),
                  (0.345, 1.02, 0.05, LIP * 0.94, LIP * 0.72, 0.11), (0.29, 0.83, 0.07, IN * 1.5, IN, 0.05),
                  (0.20, 0.50, 0.07, IN, IN * 0.7, 0)], 0.36, 5)
far = build(14, [(0.32, 0.00, 0.06, OUT * 0.7, OUT * 0.5, 0), (0.49, 0.5, 0.14, OUT * 1.05, OUT * 0.58, 0),
                 (0.42, 1.02, 0.08, LIP, OUT * 0.95, 0.09), (0.28, 0.85, 0.04, IN * 1.3, IN, 0.04)], 0.5, 5)
done("sponge-barrel", near, far, shade=0.4, rough=0.95)
