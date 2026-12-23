"""サンゴと海綿の共通部品（このフォルダーの coral-*.py、sponge-*.py、bamboo-coral.py だけが使う）。
仕上げ（頂点の色の陰り、書き出し）は共用の pieces.Sheet(None) のまま。網の作り方だけを差し替え、
頂点を1つずつ置く：太さの違う輪の帯、二又のつなぎ目、球を分けた丸い塊。
座標は +Z が上。仕上げの前に、足元を z=0、差し渡しか高さの大きい方を1にそろえる。"""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib import *
from pieces import Sheet

TAU = 2 * math.pi

def V(*a):
    return np.array(a, float)

def norm(v):
    v = np.asarray(v, float)
    return v / max(np.linalg.norm(v), 1e-12)

def grain(points, seed=0, size=0.035):
    """Unevenness from vertex to vertex, about -1..1: near neighbours differ."""
    p = np.asarray(points, float).reshape(-1, 3)
    return vnoise(p / size + 7.31, seed + 91) * 2 - 1

def cloud(points, seed=0, size=0.22):
    """Broad patches, about -1..1."""
    p = np.asarray(points, float).reshape(-1, 3)
    return fbm(p / size + 3.17, seed + 5, 3)

def tint(base, points, seed=0, patch=0.07, speck=0.055, warm=0.025):
    """A colour (n, 3) mottled by patches and specks, so nothing looks moulded."""
    base = np.broadcast_to(np.asarray(base, float), (len(points), 3))
    light = 1 + patch * 1.6 * cloud(points, seed)[:, None] + speck * grain(points, seed)[:, None]
    hue = cloud(points, seed + 40, 0.16)[:, None] * warm * V(1.0, 0.0, -1.0)
    return np.clip(base * light + hue, 0, 1)

class Mesh:
    """Vertices with their colours, and faces. Loops go anticlockwise about the way they grow."""
    def __init__(self):
        self.p, self.c, self.f = [], [], []

    def point(self, p, c=(0.5, 0.5, 0.5)):
        self.p.append(np.asarray(p, float)); self.c.append(np.asarray(c, float))
        return len(self.p) - 1

    def face(self, *ids):
        ids = [i for k, i in enumerate(ids) if i != ids[k - 1]]
        if len(ids) >= 3:
            self.f.append(tuple(ids))

    def paint(self, ids, colours):
        for i, c in zip(ids, colours):
            self.c[i] = np.asarray(c, float)

    def loop(self, centre, axis, radius, n, ref, phase=0.0, wobble=None):
        """n points round `centre`, square to `axis`; `ref` keeps the start from twisting."""
        axis = norm(axis)
        side = ref - axis * np.dot(ref, axis)
        side = norm(side)
        top = np.cross(axis, side)
        out = []
        for k in range(n):
            a = TAU * k / n + phase
            r = radius * (wobble(k) if wobble else 1.0)
            out.append(self.point(centre + side * math.cos(a) * r + top * math.sin(a) * r))
        return out

    def _angles(self, ids, axis, ref):
        pts = np.array([self.p[i] for i in ids])
        mid = pts.mean(axis=0)
        side = norm(ref - axis * np.dot(ref, axis)); top = np.cross(axis, side)
        d = pts - mid
        a = np.arctan2(d @ top, d @ side)
        out = [a[0]]
        for x in a[1:]:
            step = (x - out[-1]) % TAU
            if step > TAU * 0.92:
                step -= TAU
            out.append(out[-1] + step)
        return np.array(out)

    def band(self, a, b, axis=None):
        """Triangles between two loops of any sizes; faces outward when both go anticlockwise about `axis`."""
        if axis is None:
            axis = np.mean([self.p[i] for i in b], axis=0) - np.mean([self.p[i] for i in a], axis=0)
        axis = norm(axis)
        ref = norm(np.cross(axis, V(0.3, 0.9, 0.31)))
        aa = self._angles(a, axis, ref); bb = self._angles(b, axis, ref)
        start = int(np.argmin(np.abs((bb - aa[0] + math.pi) % TAU - math.pi)))
        b = b[start:] + b[:start]
        bb = self._angles(b, axis, ref)
        bb += TAU * round((aa[0] - bb[0]) / TAU)
        aa = np.append(aa, aa[0] + TAU); bb = np.append(bb, bb[0] + TAU)
        na, nb = len(a), len(b)
        i = j = 0
        while i < na or j < nb:
            if j >= nb or (i < na and aa[i + 1] <= bb[j + 1]):
                self.face(a[i % na], a[(i + 1) % na], b[j % nb]); i += 1
            else:
                self.face(a[i % na], b[(j + 1) % nb], b[j % nb]); j += 1

    def fan(self, loop, apex):
        for k in range(len(loop)):
            self.face(loop[k], loop[(k + 1) % len(loop)], apex)

    def fork(self, ring, tangent, ways, rise):
        """Parts a tube's end loop into two loops for two children heading `ways`. Returns (loop, loop)."""
        pts = np.array([self.p[i] for i in ring]); mid = pts.mean(axis=0)
        t = norm(tangent)
        s = ways[0] - ways[1]; s = norm(s - t * np.dot(s, t))
        score = (pts - mid) @ s
        n = len(ring)
        half = n // 2 + n % 2
        # The run of `half` points that lean furthest toward the first child.
        start = max(range(n), key=lambda i: sum(score[(i + k) % n] for k in range(half)))
        one = [ring[(start + k) % n] for k in range(half)]
        two = [ring[(start + k) % n] for k in range(half, n)]
        radius = np.linalg.norm(pts - mid, axis=1).mean()
        crotch = self.point(mid + t * radius * rise)
        self.c[crotch] = np.mean([self.c[i] for i in ring], axis=0)
        self.face(one[-1], two[0], crotch)
        self.face(two[-1], one[0], crotch)
        return one + [crotch], two + [crotch]

# ---------- round bodies ----------
def geodesic(freq):
    """A sphere of nearly even triangles: (points (n, 3) of length 1, triangles outward)."""
    g = (1 + 5 ** 0.5) / 2
    base = np.array([(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g),
                     (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)], float)
    base = base / np.linalg.norm(base[0])
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2),
             (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5),
             (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    pts, seen, tris = [], {}, []
    def at(p):
        p = p / np.linalg.norm(p)
        key = tuple(np.round(p, 5))
        if key not in seen:
            seen[key] = len(pts); pts.append(p)
        return seen[key]
    for a, b, c in faces:
        A, B, C = base[a], base[b], base[c]
        grid = {(i, j): at(A + (B - A) * i / freq + (C - A) * j / freq) for i in range(freq + 1) for j in range(freq + 1 - i)}
        for i in range(freq):
            for j in range(freq - i):
                tris.append((grid[i, j], grid[i + 1, j], grid[i, j + 1]))
                if i + j < freq - 1:
                    tris.append((grid[i + 1, j], grid[i + 1, j + 1], grid[i, j + 1]))
    pts = np.array(pts)
    # Turned a little, so that no ring of the solid lies level.
    ax, ay = 0.31, 0.22
    rx = np.array([[1, 0, 0], [0, math.cos(ax), -math.sin(ax)], [0, math.sin(ax), math.cos(ax)]])
    ry = np.array([[math.cos(ay), 0, math.sin(ay)], [0, 1, 0], [-math.sin(ay), 0, math.cos(ay)]])
    return pts @ (ry @ rx).T, tris

def cap_of_sphere(freq, count):
    """The `count` or fewer highest points of a geodesic sphere and the faces among them:
    (directions (n, 3), triangles, a mask of the points on the open rim)."""
    pts, tris = geodesic(freq)
    order = np.argsort(-pts[:, 2], kind="stable")
    for n in range(min(count, len(pts)), 0, -1):
        kept = set(order[:n].tolist())
        use = [t for t in tris if all(i in kept for i in t)]
        used = sorted({i for t in use for i in t})
        if len(used) <= count:
            break
    index = {old: new for new, old in enumerate(used)}
    use = [tuple(index[i] for i in t) for t in use]
    edges = {}
    for t in use:
        for k in range(3):
            e = (t[k], t[(k + 1) % 3])
            edges[e] = edges.get(e, 0) + 1
    rim = np.zeros(len(used), bool)
    for (a, b) in edges:
        if (b, a) not in edges:
            rim[a] = rim[b] = True
    return pts[used], use, rim

def neighbours(n, tris):
    near = [set() for _ in range(n)]
    for t in tris:
        for k in range(3):
            near[t[k]].add(t[(k + 1) % 3]); near[t[(k + 1) % 3]].add(t[k])
    return near

# ---------- finishing ----------
class Raw(Sheet):
    """Sheet(None) whose net is the Mesh given, near and far."""
    def __init__(self, near, far=None, **kw):
        super().__init__(None, **kw)
        self.near, self.far = near, far

    def _weave(self, far):
        m = self.far if far else self.near
        self.data = {}
        return np.array(m.p), m.f, np.zeros((0, 2)), np.clip(np.array(m.c), 0, 1), []

def settle(near, far=None, sit=True):
    """Foot at z=0, the larger of breadth and height made 1. The far shape keeps the near's measure."""
    p = np.array(near.p)
    low = p[:, 2].min() if sit else 0.0
    breadth = max(p[:, 0].max() - p[:, 0].min(), p[:, 1].max() - p[:, 1].min())
    k = 1.0 / max(breadth, p[:, 2].max() - low)
    for m in (near, far):
        if m:
            m.p = [(q - V(0, 0, low)) * k for q in m.p]

def done(name, near, far=None, shade=0.55, rough=0.85, **kw):
    settle(near, far)
    log(name, "near", len(near.p), "far", len(far.p) if far else 0)
    fresh(".")
    Raw(near, far, rough=rough, **kw).finish(name, far=far is not None, shade=shade)
