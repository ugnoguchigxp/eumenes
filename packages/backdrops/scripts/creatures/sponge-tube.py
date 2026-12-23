"""筒形の海綿：高さの違う筒4本、口の縁が薄い。bun make.ts sponge-tube"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

rng = np.random.default_rng(77)
SIDES = 8
BODY, LIP, IN = V(0.52, 0.41, 0.56), V(0.80, 0.72, 0.76), V(0.17, 0.12, 0.19)
m = Mesh()
# foot (x, y), where its mouth leans to (x, y), height, radius
TUBES = [((0.0, 0.0), (0.03, -0.02), 1.00, 0.105), ((0.15, 0.07), (0.31, 0.13), 0.72, 0.090),
         ((-0.14, 0.09), (-0.27, 0.17), 0.84, 0.086), ((-0.02, -0.16), (-0.03, -0.34), 0.46, 0.080)]
for t, (foot, mouth, high, radius) in enumerate(TUBES):
    foot, mouth = V(*foot, 0), V(*mouth, 0)
    at = lambda s: foot + (mouth - foot) * s ** 1.4 + V(0, 0, high * s)
    way = lambda s: norm(at(min(s + 0.05, 1.05)) - at(max(s - 0.05, 0)))
    # height along it, radius, colour, lumpiness: the last three make the round lip and the throat
    profile = [(0.0, 1.05, BODY * 0.55, 0.16), (0.68, 0.93, BODY * 0.95, 0.3), (0.975, 1.2, LIP * 0.97, 0.0),
               (1.0, 0.95, LIP * 0.74, 0.0), (0.74, 0.76, IN, 0.0)]
    loops = []
    for i, (s, fat, c, lump) in enumerate(profile):
        wob = rng.random(SIDES)
        ids = m.loop(at(s), way(min(s, 0.975) if i > 1 else s), radius * fat, SIDES, V(1, 0.21, 0), phase=t + (0.2 if i == 0 else 0),
                     wobble=lambda k: 1 - lump / 2 + lump * wob[k])
        m.paint(ids, [c * (0.92 + 0.16 * rng.random()) for _ in ids])
        loops.append(ids)
    for a, b in zip(loops, loops[1:]):
        m.band(a, b, way(0.5))
    apex = m.point(at(0.5), IN * 0.6)
    m.fan(loops[-1], apex)
P = np.array(m.p)
m.c = list(tint(np.array(m.c), P, 83, patch=0.12, speck=0.1, warm=0.04))
done("sponge-tube", m, shade=0.45, rough=0.95)
