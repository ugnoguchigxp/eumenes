"""枝サンゴ2（こんもりした房）。blender --background --factory-startup --python coral-branch-2.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_branch import *

g = Grove(217, gap=0.012)
roots = []
# One stem in the middle, three round it, six lying low on the outside: the tips make one dome.
places = [(0.0, 1.5, 0.21)] + [(i * TAU / 3 + 0.4, 0.95, 0.22) for i in range(3)] + [(i * TAU / 6, 0.38, 0.25) for i in range(6)]
for yaw, up, long in places:
    foot = V(math.cos(yaw), math.sin(yaw), 0) * (0.11 * math.cos(up)) + V(0, 0, 0.03)
    r = g.limb(foot, lean(yaw, up), long, 0.050, 0.040, 0, None, lift=0.5, spread=0.25)
    if r:
        roots.append(r)
for root in roots:
    g.parted(root, 1.05, 0.17, 0.038, 0.033, lift=0.7)

colour = shades((0.24, 0.20, 0.17), (0.56, 0.38, 0.38), (0.84, 0.72, 0.68), 7)
near, far = Mesh(), Mesh()
skin_tree(near, roots, colour, 5, flare=1.5)
def keep(limb):
    return [max(limb.kids, key=lambda k: k.pts[2][2])] if limb.kids else []
skin_far(far, roots[:9], colour, thick=1.5, keep=keep)
done("coral-branch-2", near, far, shade=0.45)
