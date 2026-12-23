"""フジツボの集まり。殻板の稜が見える円錐台の殻8個と、上に開いた口と中の暗がり。bun make.ts barnacles
足元が原点、差し渡しが1。動きなし。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.75)
rng = np.random.default_rng(7)

chalk = rgb(0.80, 0.77, 0.69)
ash = rgb(0.58, 0.58, 0.55)
stain = rgb(0.38, 0.33, 0.26)
moss = rgb(0.42, 0.42, 0.33)
hole = rgb(0.055, 0.045, 0.04)

# (place, radius of the foot, height per radius, lean, corners)
SHELLS = [((0.00, 0.02), 0.230, 1.15, (0.02, 0.05), 12), ((-0.33, 0.10), 0.180, 1.05, (-0.30, 0.10), 12),
          ((-0.08, -0.30), 0.175, 0.90, (-0.10, -0.42), 8), ((0.30, -0.10), 0.165, 1.30, (0.36, -0.14), 8),
          ((0.13, 0.30), 0.150, 0.85, (0.18, 0.40), 8), ((0.27, -0.33), 0.100, 0.90, (0.34, -0.40), 8),
          ((-0.33, -0.17), 0.120, 1.00, (-0.46, -0.22), 8), ((0.37, 0.18), 0.095, 0.80, (0.46, 0.22), 6)]
for i, ((x, y), r, tall, (lx, ly), n) in enumerate(SHELLS):
    axis = norm(V(lx, ly, 1.0))
    side = norm(np.cross(V(0, 1, 0), axis)); top = np.cross(axis, side)
    x, y = x * 0.86, y * 0.86                                   # crowded against one another
    a = 2 * np.pi * np.arange(n) / n + rng.uniform(0, 6)
    rib = np.where(np.arange(n) % 2 == 0, 1.0, -1.0)
    high = r * tall
    foot = V(x, y, 0) + np.stack([np.cos(a), np.sin(a), np.zeros(n)], axis=1) * (r * (1 + 0.17 * rib + rng.uniform(-0.06, 0.06, n)))[:, None]
    foot[:, 2] = 0
    crown = V(x, y, 0) + axis * high
    ring = lambda rr, up: crown + side * (np.cos(a) * rr)[:, None] + top * (np.sin(a) * rr)[:, None] + axis * np.asarray(up)[..., None]
    lip = ring(r * (0.63 + 0.05 * rib), r * 0.075 * rib)          # the plates' points stand up round the mouth
    inner = ring(r * np.full(n, 0.43), r * (0.02 * rib - 0.05))
    deep = (crown - axis * high * 0.30)[None, :]
    rings = [foot, lip, inner, deep]
    v, f = loft(rings, orient=False)
    body = mix(chalk, ash, rng.uniform(0, 0.9))
    if i in (2, 6):
        body = mix(body, moss, 0.35)
    wall = lambda lo, hi: np.where(rib[:, None] > 0, hi, lo)
    cols = [wall(stain * 0.75, mix(body, stain, 0.45)), wall(body * 0.70, body * 1.18), hole, rgb(0.30, 0.24, 0.19)]
    s.part(v, f, mottled(ring_colours(rings, cols), v, 0.10, 23, i), None)

fit(s, 1.0)
s.finish("barnacles", far=False, shade=0.45)
