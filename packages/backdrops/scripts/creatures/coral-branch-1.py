"""枝サンゴ1（鹿の角形）。blender --background --factory-startup --python coral-branch-1.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_branch import *

g = Grove(104, gap=0.016)
roots = []
for i in range(6):
    yaw = i * TAU / 6 + 0.35 * g.rng.standard_normal()
    up = [1.25, 0.6, 0.85, 0.55, 1.05, 0.7][i]
    foot = V(math.cos(yaw) * 0.055, math.sin(yaw) * 0.055, 0.025)
    roots.append(g.limb(foot, lean(yaw, up), 0.27, 0.058, 0.041, 0, None, lift=0.45, spread=0.3))
for root in roots:
    one, two = g.parted(root, 1.25, 0.22, 0.037, 0.028, lift=0.5)
    longer = one if one.pts[2][2] > two.pts[2][2] else two
    g.parted(longer, 1.1, 0.17, 0.028, 0.022, lift=0.45)

colour = shades((0.27, 0.20, 0.15), (0.57, 0.43, 0.30), (0.82, 0.76, 0.62), 4)
near, far = Mesh(), Mesh()
skin_tree(near, roots, colour, 5, flare=1.8)
def keep(limb):
    if limb.depth == 0:
        fork = [k for k in limb.kids if k.kids]
        return fork + ([k for k in limb.kids if not k.kids] if limb is roots[0] else [])
    return [max(limb.kids, key=lambda k: k.pts[2][2])] if limb.kids else []
skin_far(far, roots, colour, keep=keep)
done("coral-branch-1", near, far, shade=0.3)
