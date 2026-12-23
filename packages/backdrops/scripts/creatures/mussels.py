"""イガイの塊。丸みのあるしずく形の貝6個が、尖った殻頂を下と内側にして寄りかかり合う。bun make.ts mussels
足元が原点、差し渡しか高さの大きい方が1。動きなし。
1個は2枚の殻がふくらんで合わさる閉じた形で、面の境で法線を分けない。色は128×128の絵1枚（頂点の色は持たない）：
青黒の地、灰褐色にすり減った殻頂、うすい成長線、縁の合わせ目の淡い線。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")

black = rgb(0.075, 0.090, 0.135)
blue = rgb(0.17, 0.23, 0.36)
worn = rgb(0.52, 0.45, 0.38)
seam = rgb(0.56, 0.60, 0.62)

# along the shell from the pointed end (0) to the round end (1): ventral edge, dorsal edge, half thickness
T = [0.00, 0.10, 0.26, 0.45, 0.66, 0.84, 0.95, 1.00]
VENTRAL = [0.000, 0.045, 0.110, 0.165, 0.210, 0.195, 0.125, 0.000]
DORSAL = [0.000, -0.045, -0.125, -0.215, -0.270, -0.240, -0.150, 0.000]
THICK = [0.000, 0.062, 0.132, 0.180, 0.188, 0.142, 0.080, 0.000]
# where a ring's six corners lie in the picture: by the way round the valve, 0 the back edge, 1 the gaping edge
ROUND = [1.00, 0.80, 0.42, 0.00, 0.42, 0.80]
BANDS = [(0.02, 0.48), (0.52, 0.98)]            # two weathered skins, one above the other in the picture

class Shells(Parts):
    """Parts that carry a place in a picture instead of a colour. Both valves of a shell lie on the same
    picture, so no point is split."""
    def __init__(self):
        super().__init__(rough=0.45)
        self.size = self.normal_size = (128, 128); self.normal = False

    def _weave(self, far):
        self.data = {}
        verts, faces, uvs, held, at = [], [], [], [], 0
        for v, f, uv, w in self.pieces:
            verts.append(v); held.append((len(v), w))
            faces += [tuple(i + at for i in face) for face in f]
            uvs += [uv[i] for face in f for i in face]
            at += len(v)
        return np.concatenate(verts), faces, np.array(uvs), np.ones((at, 3)), held

    def _paint(self, size, kind):
        W, H = size[0] * 2, size[1] * 2
        U, Vv = np.meshgrid((np.arange(W) + 0.5) / W, (np.arange(H) + 0.5) / H)
        u, v = U.ravel(), Vv.ravel()
        img = np.zeros((len(u), 3))
        for n, (lo, hi) in enumerate(BANDS):
            own = (v >= n * 0.5) & (v < (n + 1) * 0.5)
            t = u[own]
            q = np.clip((v[own] - lo) / (hi - lo), 0, 1)                    # round the valve
            w = (q - 0.5) * 0.45
            P = np.stack([t * 3, w * 3, np.full(len(t), n * 5.0)], axis=1)
            c = mix(black, blue, np.clip(np.exp(-((q - 0.55) / 0.30) ** 2) * smooth(0.15, 0.50, t) + 0.20 * fbm(P * 2.2, 3 + n, 3), 0, 1))
            r = np.hypot(t, w * 1.1)                                         # growth lines ring the pointed end
            c = c * (1 + 0.075 * np.sin(r * 2 * np.pi * 7.0 + 2.5 * fbm(P * 1.5, 9 + n, 2)) * smooth(0.30, 0.55, r))[:, None]
            old = 1 - smooth(0.28, 0.60, r + 0.12 * fbm(P * 4, 11 + n, 3))
            c = mix(c, worn * (1 + 0.20 * fbm(P * 7, 13 + n, 2))[:, None], old * (0.95 if n == 0 else 0.80))
            line = smooth(0.945, 0.975, q) * smooth(0.10, 0.35, t)
            c = mix(c, seam, line * 0.65)
            img[own] = np.clip(c, 0, 1)
        return shrink(img.reshape(H, W, 3).astype(np.float32))

s = Shells()

def mussel(umbo, bearing, lean, face, long, skin_):
    """A closed pair of valves from the pointed end at `umbo` toward the round end; `face` is where the
    crown of one valve looks."""
    along = V(math.cos(bearing) * math.sin(lean), math.sin(bearing) * math.sin(lean), math.cos(lean))
    face = V(*face)
    thick = norm(face - along * float(np.dot(face, along))); wide = np.cross(along, thick)
    lo, hi = BANDS[skin_]
    rings, places = [], []
    for i, t in enumerate(T):
        a, b, h = VENTRAL[i], DORSAL[i], THICK[i]
        if i in (0, len(T) - 1):
            corners = [(a, 0.0, 0.5)]
        else:  # round the lens: gaping edge, one valve's shoulder and crown, the back edge, the other valve
            corners = [(w, z, q) for (w, z), q in zip([(a, 0), (a * 0.80, h * 0.64), (b * 0.25, h), (b, 0),
                                                       (b * 0.25, -h), (a * 0.80, -h * 0.64)], ROUND)]
        rings.append(np.array([umbo + (along * t + wide * w + thick * z) * long for w, z, q in corners]))
        places += [(t, lo + (hi - lo) * q) for w, z, q in corners]
    v, f = loft(rings)
    s.pieces.append((v, f, np.array(places), {}))

# (pointed end, bearing and lean of the shell from upright, where one face looks, length, skin)
# the pointed ends are low; two rows stand packed, the front ones resting back on the others, each tilted its own way
mussel(V(-0.08, 0.01, 0.03), 3.00, 0.16, (1.0, 0.20, 0.2), 0.74, 0)      # the tall one, middle of the back row
mussel(V(-0.05, -0.12, 0.04), -1.45, 0.36, (1.0, -0.30, 0.2), 0.63, 1)   # back right
mussel(V(-0.07, 0.13, 0.04), 1.50, 0.40, (0.9, 0.45, 0.2), 0.62, 0)      # back left
mussel(V(0.14, -0.08, 0.05), -2.75, 0.34, (1.0, -0.55, 0.3), 0.59, 0)    # front right
mussel(V(0.12, 0.08, 0.05), 2.10, 0.48, (0.75, 0.75, 0.3), 0.55, 1)      # front left
mussel(V(0.23, 0.17, 0.11), -1.85, 1.34, (0.45, 0.10, 1.0), 0.53, 1)     # one lying across the front

P = np.concatenate([p[0] for p in s.pieces])
s.pieces = [(np.column_stack([v[:, 0], v[:, 1], np.maximum(v[:, 2], 0.0)]), f, uv, w) for v, f, uv, w in s.pieces]
fit(s, 1.0, centre=True)
s.finish("mussels", far=False)
