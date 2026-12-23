"""小さな枝サンゴ。bun make.ts coral-sprig"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_branch import *

g = Grove(52, gap=0.006)
g.near = 0.7
a = g.limb(V(0, 0, 0.05), V(0.02, -0.05, 1), 0.28, 0.080, 0.060, 0, None, lift=0.3)
one, two = g.parted(a, 1.35, 0.25, 0.054, 0.042, lift=0.55, turn=V(-0.5, 0.87, 0), spread=0.15)
g.parted(one if one.pts[2][2] > two.pts[2][2] else two, 1.3, 0.20, 0.042, 0.036, lift=0.5, turn=V(1, 0.2, 0), spread=0.15)
b = g.limb(V(0.09, -0.02, 0.03), V(0.85, -0.2, 0.6), 0.25, 0.064, 0.048, 0, None, lift=0.6)
g.parted(b, 1.35, 0.21, 0.044, 0.038, lift=0.65, turn=V(0.2, -1, 0.3), spread=0.15)
c = g.limb(V(-0.08, -0.06, 0.03), V(-0.6, -0.65, 0.55), 0.32, 0.066, 0.040, 0, None, lift=0.8)
colour = shades((0.28, 0.21, 0.18), (0.62, 0.45, 0.32), (0.85, 0.75, 0.58), 17)
m = Mesh()
skin_tree(m, [a, b], colour, 4, flare=1.5, round_tip=1.0, tip_fat=0.98)
# A short young shoot beside them, three-sided.
skin_far(m2 := Mesh(), [c], colour, thick=1.0)
n = len(m.p); m.p += m2.p; m.c += m2.c; m.f += [tuple(i + n for i in f) for f in m2.f]
done("coral-sprig", m, shade=0.3)
