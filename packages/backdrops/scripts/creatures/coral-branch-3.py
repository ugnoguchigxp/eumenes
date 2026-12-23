"""枝サンゴ3（まばらに横へ伸びる）。blender --background --factory-startup --python coral-branch-3.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_branch import *

g = Grove(331, gap=0.02)
roots = []
for yaw, up, long, r0 in [(0.2, 0.3, 0.40, 0.050), (2.35, 0.42, 0.36, 0.046), (4.2, 0.22, 0.38, 0.046), (5.4, 0.85, 0.27, 0.042), (1.3, 1.3, 0.24, 0.040), (3.3, 0.72, 0.28, 0.042), (0.95, 0.16, 0.30, 0.040)]:
    foot = V(math.cos(yaw) * 0.04, math.sin(yaw) * 0.04, 0.03)
    roots.append(g.limb(foot, lean(yaw, up), long, r0, r0 * 0.75, 0, None, lift=0.15, spread=0.2))
for i, root in enumerate(roots):
    t = root.tangent()
    # The fork lies flat on the long limbs: one arm runs on, the other leaves to the side.
    one, two = g.parted(root, 1.1, 0.24, 0.031, 0.024, lift=0.35, turn=np.cross(t, V(0, 0, 1)))
    if i < 5:
        kid = one if i % 2 else two
        g.parted(kid, 1.0, 0.15, 0.025, 0.022, lift=0.75, turn=V(0, 0, 1))

colour = shades((0.22, 0.20, 0.17), (0.50, 0.48, 0.30), (0.80, 0.78, 0.60), 13)
near, far = Mesh(), Mesh()
skin_tree(near, roots, colour, 5)
def keep(limb):
    if limb.depth == 0:
        return limb.kids
    return []
skin_far(far, roots[:4], colour, thick=1.4, keep=keep)
done("coral-branch-3", near, far, shade=0.3)
