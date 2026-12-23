"""クジラの肋骨1本。弓形に曲がり、付け根が太い。bun make.ts whale-rib
太い付け根が原点にあって立ち、体の左（+Y）へふくらんで先が内へ戻る。端から端までの長さ（高さ）が1。動きなし。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.85)

ivory = rgb(0.74, 0.69, 0.58)
dirt = rgb(0.34, 0.29, 0.21)

path = bezier([(0.0, 0.0, 0.0), (0.0, 0.33, 0.20), (0.0, 0.47, 0.72), (0.0, 0.08, 1.0)], 9)
# (thickness across the bow, breadth along the body)
radii = [(0.062, 0.078), (0.045, 0.063), (0.036, 0.055), (0.031, 0.053), (0.028, 0.052),
         (0.026, 0.050), (0.025, 0.046), (0.022, 0.038), (0.017, 0.027)]
rr = rings_along(path, radii, 4, spin=math.pi / 4, up=(1, 0, 0))
rr = [(path[0] - norm(path[1] - path[0]) * 0.030)[None, :]] + rr + [(path[-1] + norm(path[-1] - path[-2]) * 0.035)[None, :]]
v, f = loft(rr)
along = np.concatenate([np.full(len(r), i) for i, r in enumerate(rr)])
tone = 1 + 0.18 * fbm(v * 9, 3, 3) + 0.10 * np.where(along % 2 == 0, 1, -1) * smooth(1, 3, along)
c = np.broadcast_to(ivory, (len(v), 3)) * tone[:, None]
c = np.clip(mix(c, dirt, smooth(0.45, 0.0, v[:, 2]) * 0.82), 0, 1)
s.part(v, f, c)
fit(s, 1.0)
s.finish("whale-rib", far=False, shade=0.30)
