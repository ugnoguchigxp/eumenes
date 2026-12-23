"""小さな丸いサンゴ：丸い塊に、小さなポリプの粒を絵で。bun make.ts coral-head"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_dome import *

dome = Dome(lambda d: 0.46 * (1 + 0.09 * fbm(d * 1.9, 8, 2)) * (1 - 0.07 * d[:, 2] ** 2), 2.05, draw_in=0.12)
net = dome.net([1, 7, 12, 16, 17, 16])
# The cups: spread evenly over the dome, each a little off its place.
rng = np.random.default_rng(5)
count = 72
k = np.arange(count)
theta = np.arccos(1 - (k + 0.5) / count * (1 - math.cos(dome.reach)))
phi = k * 2.39996
cups = dome.point(theta + (rng.random(count) - 0.5) * 0.09, phi + (rng.random(count) - 0.5) * 0.12)

def picture(u, v):
    P = dome.at(u, v)
    first = np.full(len(P), 9.0); second = np.full(len(P), 9.0)
    for c in cups:                      # one cup at a time: nothing of size points x cups
        d = np.linalg.norm(P - c, axis=1)
        second = np.minimum(second, np.maximum(first, d)); first = np.minimum(first, d)
    wall = smooth(0.05, 0.0, second - first)                 # the seam between neighbours
    rim = smooth(0.03, 0.045, first) * (1 - smooth(0.06, 0.085, first))
    pit = smooth(0.034, 0.014, first)
    col = mix(V(0.54, 0.41, 0.35), V(0.79, 0.69, 0.56), rim)
    col = mix(col, V(0.34, 0.25, 0.22), pit)
    col = mix(col, V(0.40, 0.30, 0.26), wall * 0.8)
    col = tint(col, P, 21, patch=0.1, speck=0.07, warm=0.04)
    h = smooth(dome.level, dome.level + 0.45, P[:, 2])
    return np.clip(col * (0.7 + 0.3 * h)[:, None], 0, 1)

done_painted("coral-head", net, None, picture, 128)
