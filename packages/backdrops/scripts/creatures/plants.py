"""python3 plants.py : 海草と海藻6種類の絵（1024×512、透け付き）を計算する。Blender は使わない。
葉や枝を立体の帯と粒で組み、正面から平行に写す（影は付けず、色は式で決める）。4倍の細かさで塗って縮める。
書くもの：作業フォルダの check/plants.rgba（生の画素、plants_webp.ts が WebP にして消す）、glb/plants.json（升目の表。描く側の表は src/themes/submarine/growth/pictures.ts）。"""
import json, math, os
import numpy as np

WORK = os.environ.get("MODELS_WORK") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../verification-reports/models/creatures")
W, H, SS = 1024, 512, 4
TAU = 2 * math.pi

# name (the form it dresses), cell (x, y, width, height) in pixels with y downward, real width / height
def cell(x, y, h, aspect):
    return (x, y, int(round(h * aspect)), h)
CELLS = {
    "kelp": (cell(4, 4, 504, 0.85 / 1.1), 0.85 / 1.1),
    "turf": (cell(402, 4, 248, 1.6), 1.6),
    "blades": (cell(815, 4, 248, 0.75), 0.75),
    "ribbon": (cell(430, 260, 248, 0.55), 0.55),
    "whips": (cell(610, 260, 248, 0.65), 0.65),
    "pen": (cell(815, 260, 248, 0.45), 0.45),
}

def V(*a):
    return np.array(a, float)

def noise(x, y, seed=0):
    """Value noise, 0..1, for arrays of any one shape."""
    x = np.asarray(x, float); y = np.asarray(y, float)
    ix = np.floor(x); iy = np.floor(y); fx = x - ix; fy = y - iy
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    def h(a, b):
        v = np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453
        return v - np.floor(v)
    return (h(ix, iy) * (1 - fx) + h(ix + 1, iy) * fx) * (1 - fy) + (h(ix, iy + 1) * (1 - fx) + h(ix + 1, iy + 1) * fx) * fy

def mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t

def muted(c, k):
    """Toward its own grey by k."""
    c = np.asarray(c, float)
    return c * (1 - k) + (c @ V(0.30, 0.55, 0.15))[..., None] * k

def bezier(points, n):
    """A curve through the control points (any number), n samples."""
    p = [np.asarray(q, float) for q in points]
    t = np.linspace(0, 1, n)[:, None]
    q = [np.broadcast_to(a, (n, 3)) for a in p]
    while len(q) > 1:
        q = [a * (1 - t) + b * t for a, b in zip(q, q[1:])]
    return q[0]

class Plant:
    """Triangles in the plant's own frame: x right, y up (the foot at 0,0; 1 = the cell's height), z toward the eye."""
    def __init__(self):
        self.p, self.c = [], []

    def grid(self, pts, cols):
        """pts (n, m, 3), cols (n, m, 3): two triangles to each square."""
        for a, b, c in (((0, 0), (1, 0), (1, 1)), ((0, 0), (1, 1), (0, 1))):
            tri = lambda g: np.stack([g[i:g.shape[0] - 1 + i, j:g.shape[1] - 1 + j] for i, j in (a, b, c)], axis=2).reshape(-1, 3, 3)
            self.p.append(tri(pts)); self.c.append(tri(cols))

    def ribbon(self, path, half, paint, m=13, twist=None, ruffle=None):
        """A flat leaf along `path` (n, 3). half (n,): half its breadth. paint(t, s) -> colours, t along, s -1..1 across.
        twist (n,): turned about its midrib (radians). ruffle(t, s) -> push across."""
        n = len(path)
        t = np.linspace(0, 1, n)[:, None] * np.ones((1, m))
        s = np.ones((n, 1)) * np.linspace(-1, 1, m)[None, :]
        d = np.gradient(path, axis=0)
        side = np.stack([d[:, 1], -d[:, 0], np.zeros(n)], axis=1)
        side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
        roll = np.zeros(n) if twist is None else twist
        across = side * np.cos(roll)[:, None] + V(0, 0, 1) * np.sin(roll)[:, None]
        wide = half[:, None] * s
        if ruffle is not None:
            wide = wide * (1 + ruffle(t, s))
        pts = path[:, None, :] + across[:, None, :] * wide[:, :, None]
        # The side turned from the eye is a little deeper in colour.
        cols = paint(t, s) * (0.8 + 0.2 * np.abs(np.cos(roll)))[:, None, None]
        self.grid(pts, cols)

    def blob(self, centre, rx, ry, turn, inner, outer, n=18):
        """An oval bead: pale toward its upper left, darker at the rim."""
        c, s = math.cos(turn), math.sin(turn)
        a = np.linspace(0, TAU, n + 1)
        rim = np.stack([centre[0] + c * np.cos(a) * rx - s * np.sin(a) * ry, centre[1] + s * np.cos(a) * rx + c * np.sin(a) * ry,
                        np.full(n + 1, centre[2])], axis=1)
        mid = np.asarray(centre, float) + V(-rx * 0.15, ry * 0.2, 0.001)
        tri = np.stack([np.broadcast_to(mid, (n, 3)), rim[:-1], rim[1:]], axis=1)
        col = np.stack([np.broadcast_to(inner, (n, 3)), np.broadcast_to(outer, (n, 3)), np.broadcast_to(outer, (n, 3))], axis=1)
        self.p.append(tri); self.c.append(col)

def raster(plant, box):
    """(h, w, 4) straight colour and cover of one cell, painted SS times finer and averaged."""
    x, y, w, h = box
    W2, H2 = w * SS, h * SS
    P = np.concatenate(plant.p); C = np.clip(np.concatenate(plant.c), 0, 1)
    px = W2 / 2 + P[:, :, 0] * H2; py = H2 - P[:, :, 1] * H2
    depth = np.full((H2, W2), -1e9); img = np.zeros((H2, W2, 3), np.float32); cover = np.zeros((H2, W2), bool)
    spill = 0
    for k in range(len(P)):
        xs, ys = px[k], py[k]
        x0, x1 = int(max(0, math.floor(xs.min()))), int(min(W2, math.ceil(xs.max()) + 1))
        y0, y1 = int(max(0, math.floor(ys.min()))), int(min(H2, math.ceil(ys.max()) + 1))
        if xs.min() < 0 or xs.max() > W2 or ys.min() < 0:
            spill += 1
        if x1 <= x0 or y1 <= y0:
            continue
        area = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])
        if abs(area) < 1e-6:
            continue
        gx = np.arange(x0, x1) + 0.5; gy = (np.arange(y0, y1) + 0.5)[:, None]
        w1 = ((gx - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (gy - ys[0])) / area
        w2 = ((xs[1] - xs[0]) * (gy - ys[0]) - (gx - xs[0]) * (ys[1] - ys[0])) / area
        w0 = 1 - w1 - w2
        z = w0 * P[k, 0, 2] + w1 * P[k, 1, 2] + w2 * P[k, 2, 2]
        inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6) & (z > depth[y0:y1, x0:x1])
        if not inside.any():
            continue
        col = w0[..., None] * C[k, 0] + w1[..., None] * C[k, 1] + w2[..., None] * C[k, 2]
        depth[y0:y1, x0:x1][inside] = z[inside]
        img[y0:y1, x0:x1][inside] = col[inside]
        cover[y0:y1, x0:x1][inside] = True
    a = cover.reshape(h, SS, w, SS).mean(axis=(1, 3))
    summed = (img * cover[..., None]).reshape(h, SS, w, SS, 3).sum(axis=(1, 3))
    rgb = summed / np.maximum(cover.reshape(h, SS, w, SS).sum(axis=(1, 3)), 1)[..., None]
    return rgb, a, spill

def spread(rgb, a):
    """Carries the leaves' colours out into the clear parts (push-pull), so no pale or dark fringe shows."""
    levels = [(rgb * a[..., None], a.copy())]
    while min(levels[-1][1].shape) > 1:
        c, w = levels[-1]
        c = np.pad(c, ((0, c.shape[0] % 2), (0, c.shape[1] % 2), (0, 0)), mode="edge")
        w = np.pad(w, ((0, w.shape[0] % 2), (0, w.shape[1] % 2)), mode="edge")
        n, m = w.shape[0] // 2, w.shape[1] // 2
        levels.append((c.reshape(n, 2, m, 2, 3).sum(axis=(1, 3)), w.reshape(n, 2, m, 2).sum(axis=(1, 3))))
    c, w = levels[-1]
    fill = c / np.maximum(w, 1e-9)[..., None]
    for c, w in levels[-2::-1]:
        fill = np.repeat(np.repeat(fill, 2, axis=0), 2, axis=1)[:w.shape[0], :w.shape[1]]
        fill = np.where((w > 1e-6)[..., None], c / np.maximum(w, 1e-9)[..., None], fill)
    return np.where((a > 0)[..., None], rgb, fill)

# ---------- the plants ----------
def blades(rng):
    """Sea grass: flat veined leaves from one crown, some upright, some bent over by the water."""
    p = Plant()
    count = 13
    order = rng.permutation(count)
    for k in range(count):
        side = (order[k] + 0.5) / count * 2 - 1
        tall = (0.55 + 0.42 * rng.random()) * (1 - 0.18 * abs(side))
        foot = V(side * 0.055, 0, (rng.random() - 0.5) * 0.2)
        lean = side * (0.21 + 0.09 * rng.random()) + (rng.random() - 0.5) * 0.1
        droop = 0.22 * rng.random() if rng.random() < 0.35 else 0
        tip = V(max(-0.33, min(0.33, lean * 1.5 + side * droop * 0.4)), tall - droop, foot[2] + (rng.random() - 0.5) * 0.15)
        path = bezier([foot, foot + V(lean * 0.15, tall * 0.5, 0), foot + V(lean * 0.75, tall * 1.08, 0), tip], 60)
        t = np.linspace(0, 1, 60)
        half = (0.017 + 0.006 * rng.random()) * np.where(t < 0.86, 0.75 + 0.25 * np.minimum(1, t * 3), np.sqrt(np.maximum(0.03, 1 - ((t - 0.86) / 0.14) ** 2)))
        twist = (rng.random() - 0.5) * 2.4 * t + (rng.random() - 0.5) * 0.6
        shade = 0.78 + 0.3 * rng.random()
        brown = rng.random() < 0.4
        def paint(t, s, shade=shade, brown=brown, k=k):
            c = mix(V(0.17, 0.22, 0.15), V(0.34, 0.45, 0.27), t * 1.8)
            c = mix(c, V(0.55, 0.60, 0.38), (t - 0.55) * 1.7)
            if brown:
                c = mix(c, V(0.53, 0.43, 0.28), (t - 0.84) * 8)
            veins = 1 + 0.11 * np.cos(s * 9.5) - 0.14 * np.abs(s) ** 6
            blotch = 0.86 + 0.28 * noise(t * 17 + k, s * 1.6, 3)
            speck = np.where(noise(t * 90, s * 7 + k * 5, 9) > 0.8, 1.22, 1.0)
            return c * (shade * veins * blotch * speck)[..., None]
        p.ribbon(path, half, paint, m=9, twist=twist)
    return p

def turf(rng):
    """Turf algae: a low cushion of short forking threads, a few reddish among the green-brown."""
    p = Plant()
    def thread(start, way, long, half, z, tone, depth):
        bend = V((rng.random() - 0.5) * 0.14, long * 0.15, 0)
        end = start + way * long + bend * 0.4
        path = bezier([start, start + way * long * 0.5 + bend, end], 14)
        t = np.linspace(0, 1, 14)
        def paint(t, s, tone=tone, depth=depth):
            c = mix(tone * 0.55, tone, t * 1.4 + depth * 0.3)
            c = mix(c, tone * 1.4, (t - 0.65) * 2.2 if depth else (t - 0.8))
            return c * (1 - 0.18 * np.abs(s) ** 2)[..., None]
        p.ribbon(path, half * (1 - 0.35 * t), paint, m=3)
        if depth < 2:
            for j in range(2 if depth == 0 else 1):
                i = int(5 + 7 * rng.random())
                turn = (1 if (j + (rng.random() < 0.5)) % 2 else -1) * (0.45 + 0.5 * rng.random())
                c, s = math.cos(turn), math.sin(turn)
                d = V(way[0] * c - way[1] * s, abs(way[0] * s + way[1] * c), 0)
                thread(path[i] + V(0, 0, 0.001), d, long * (0.45 + 0.2 * rng.random()), half * 0.72, z, tone, depth + 1)
        elif rng.random() < 0.35:
            p.blob(path[-1] + V(0, 0, 0.002), half * 1.7, half * 1.7, 0, tone * 1.6, tone * 1.15, n=9)
    tones = [V(0.36, 0.42, 0.25), V(0.45, 0.39, 0.24), V(0.48, 0.32, 0.29), V(0.30, 0.38, 0.27)]
    count = 78
    for k in range(count):
        x = ((k + rng.random()) / count - 0.5) * 1.48
        dome = max(0.2, 1 - (x / 0.82) ** 2)
        z = rng.random()
        way = V(x * 0.55 + (rng.random() - 0.5) * 0.45, 1, 0); way /= np.linalg.norm(way)
        thread(V(x * 0.82, 0.005 + 0.03 * rng.random(), z), way, dome * (0.20 + 0.34 * rng.random() ** 1.5), 0.0105 + 0.004 * rng.random(), z,
               tones[rng.integers(4)] * (0.75 + 0.35 * z), 0)
    # The matted foot.
    for k in range(150):
        x = (rng.random() - 0.5) * 1.34
        y = rng.random() * 0.12 * (1 - (x / 0.72) ** 2)
        p.blob(V(x, y + 0.012, -0.2 + 0.1 * rng.random()), 0.025 + 0.02 * rng.random(), 0.012 + 0.008 * rng.random(), (rng.random() - 0.5),
               V(0.30, 0.30, 0.19), V(0.20, 0.20, 0.14), n=9)
    return p

def ribbon(rng):
    """A broad seaweed: ruffled ribbons with a midrib, rising from a short stalk."""
    p = Plant()
    leaves = [(-1, 0.035, -0.17, 0.66), (1, 0.06, 0.18, 0.74), (-1, 0.13, -0.13, 0.90), (1, 0.17, 0.10, 0.82), (1, 0.21, 0.015, 0.975), (-1, 0.02, -0.11, 0.45), (1, 0.03, 0.14, 0.42)]
    for k, (side, y0, x1, y1) in enumerate(leaves):
        z = (k % 3) * 0.08 + rng.random() * 0.03
        path = bezier([V(side * 0.008, y0, z), V(x1 * 1.15, y0 + (y1 - y0) * 0.3, z), V(x1 * 0.35, y0 + (y1 - y0) * 0.75, z), V(x1, y1, z)], 90)
        t = np.linspace(0, 1, 90)
        broad = 0.050 + 0.022 * rng.random()
        half = broad * np.sin(math.pi * np.clip(0.04 + 0.92 * t, 0, 1)) ** 0.6
        phase = rng.random() * TAU
        twist = 0.9 * np.sin(t * 5 + phase) * t
        shade = 0.8 + 0.3 * rng.random()
        def paint(t, s, shade=shade, phase=phase, k=k):
            c = mix(V(0.24, 0.20, 0.11), V(0.50, 0.42, 0.21), t * 1.7)
            c = mix(c, V(0.64, 0.55, 0.30), (t - 0.6) * 1.8)
            rib = np.where(np.abs(s) < 0.18, 1.22, 1.0)
            frill = 1 + 0.2 * np.sin(t * 46 + phase + s * 2) * np.abs(s) ** 1.5
            blotch = 0.85 + 0.3 * noise(t * 22 + k, s * 2.5, 11)
            return c * (shade * rib * frill * blotch)[..., None]
        p.ribbon(path, half, paint, m=11, twist=twist, ruffle=lambda t, s, ph=phase: 0.24 * np.sin(t * 46 + ph + s * 1.7) * np.abs(s) ** 2)
    p.ribbon(bezier([V(0, 0, 0.3), V(0.004, 0.1, 0.3), V(-0.004, 0.22, 0.02)], 16), np.linspace(0.016, 0.008, 16),
             lambda t, s: mix(V(0.22, 0.18, 0.11), V(0.36, 0.30, 0.16), t) * (1 - 0.3 * np.abs(s) ** 2)[..., None], m=5)
    return p

def kelp(rng):
    """A frond of the kelp forest: one stipe, great wrinkled blades each on its own float."""
    p = Plant()
    stipe = bezier([V(0, 0, 0), V(-0.035, 0.27, 0), V(0.04, 0.51, 0), V(-0.005, 0.70, 0)], 100)
    bark = lambda t, s: muted(mix(V(0.23, 0.18, 0.09), V(0.46, 0.36, 0.17), t), 0.25) * (1.12 - 0.42 * np.abs(s) ** 2 + 0.12 * (noise(t * 60, s * 3, 5) - 0.5))[..., None]
    p.ribbon(stipe, np.linspace(0.019, 0.009, 100), bark, m=7)
    # where on the stipe, to which side, the tip it reaches, half breadth
    blades_at = [(0.12, -1, (-0.33, 0.37), 0.068), (0.28, 1, (0.34, 0.50), 0.072), (0.47, -1, (-0.34, 0.66), 0.074),
                 (0.64, 1, (0.33, 0.78), 0.070), (0.82, -1, (-0.27, 0.93), 0.062), (0.995, 1, (0.085, 0.985), 0.066)]
    for k, (at, side, tip, broad) in enumerate(blades_at):
        root = stipe[int(at * 99)]
        z = 0.05 + 0.05 * ((k * 3) % 4) + 0.02 * rng.random()
        neck = root + (V(side * 0.045, 0.028, z) if at < 0.95 else V(0, 0.022, z))
        p.ribbon(bezier([root, root + V(side * 0.02, 0.02, z * 0.5), neck], 10), np.full(10, 0.0065), bark, m=5)
        way = V(tip[0] - neck[0], tip[1] - neck[1], 0)
        heel = neck + way / np.linalg.norm(way) * 0.075
        turn = math.atan2(way[1], way[0])
        sag = V(0, 0.07, 0) if tip[1] < 0.9 else V(0, 0.0, 0)
        path = bezier([heel, heel + way * 0.3 + sag, V(tip[0], tip[1], z) - way * 0.25 + sag * 0.6, V(tip[0], tip[1], z)], 100)
        t = np.linspace(0, 1, 100)
        half = broad * np.sin(math.pi * np.clip(0.035 + 0.945 * t, 0, 1)) ** 0.7 * (1 - 0.35 * t)
        half *= 1.12
        phase = rng.random() * TAU
        shade = 0.82 + 0.28 * rng.random()
        def paint(t, s, shade=shade, phase=phase, k=k):
            c = mix(V(0.38, 0.29, 0.13), V(0.55, 0.43, 0.19), t * 2)
            c = mix(c, V(0.66, 0.55, 0.28), (t - 0.55) * 1.6)
            c = mix(c, V(0.40, 0.30, 0.16), (t - 0.92) * 12)
            # Furrows running out and forward from the midline.
            furrow = 1 + 0.10 * np.sin(t * 48 - np.abs(s) * 3.0 + phase + 7.0 * noise(t * 8, s * 2.5, 13))
            rib = np.where(np.abs(s) < 0.1, 1.15, 1.0)
            edge = 1 - 0.18 * np.abs(s) ** 8
            blotch = 0.84 + 0.32 * noise(t * 13 + k * 3, s * 2.2, 17)
            return muted(c, 0.28) * (shade * furrow * rib * edge * blotch)[..., None]
        saw = lambda t, s, ph=phase: (0.14 * np.sin(t * 40 + ph + s * 2.2) + 0.09 * np.maximum(0, np.sin(t * 150 + ph + s * 7)) ** 4) * np.abs(s) ** 3
        p.ribbon(path, half, paint, m=15, twist=0.55 * np.sin(t * 4.2 + phase) * t, ruffle=saw)
        mid = (neck + heel) / 2
        p.blob(V(mid[0], mid[1], z + 0.06), 0.045, 0.025, turn, V(0.70, 0.63, 0.42), V(0.38, 0.31, 0.18), n=24)
    return p

def whips(rng):
    """Sea whips: a bunch of long wires from one foot, beaded with polyps, a few forked."""
    p = Plant()
    def whip(path, half, tone, z):
        n = len(path)
        t = np.linspace(0, 1, n)
        p.ribbon(path, half * (1.15 - 0.4 * t), lambda t, s: mix(tone * 0.62, tone * 1.12, t) * (1.1 - 0.35 * np.abs(s) ** 2)[..., None], m=5)
        for i in range(4, n, 3):
            d = path[min(i + 1, n - 1)] - path[i - 1]
            d /= max(np.linalg.norm(d), 1e-9)
            for side in (-1, 1):
                at = path[i] + V(d[1], -d[0], 0) * side * half * 1.15 + V(0, 0, 0.004) + d * side * 0.006
                pale = 1.08 + 0.24 * t[i] + 0.12 * rng.random()
                p.blob(at, half * 0.75, half * 0.62, math.atan2(d[1], d[0]), tone * pale * 1.12, tone * pale * 0.9, n=8)
    count = 12
    for k in range(count):
        spread_ = (k + rng.random() * 0.7 + 0.15) / count - 0.5
        tall = (0.74 + 0.24 * rng.random()) * (1 - 0.3 * abs(spread_))
        z = rng.random() * 0.3
        tone = muted(V(0.60, 0.37, 0.35) if k % 4 else V(0.63, 0.47, 0.34), 0.2) * (0.82 + 0.32 * rng.random())
        path = bezier([V(spread_ * 0.07, 0, z), V(spread_ * 0.50 + (rng.random() - 0.5) * 0.1, tall * 0.28, z),
                       V(spread_ * 0.42 + (rng.random() - 0.5) * 0.14, tall * 0.72, z), V(spread_ * 0.52 + (rng.random() - 0.5) * 0.1, tall, z)], 56)
        whip(path, 0.0085, tone, z)
        if k % 3 == 0:
            a = path[24]; side = 1 if spread_ >= 0 else -1
            whip(bezier([a + V(0, 0, 0.002), a + V(side * 0.08, 0.05, 0), a + V(side * 0.07, tall * 0.35, 0)], 28), 0.0072, tone, z)
    p.blob(V(0, 0.012, 0.4), 0.07, 0.022, 0, V(0.34, 0.24, 0.22), V(0.24, 0.17, 0.16), n=20)
    return p

def pen(rng):
    """A sea pen: a fleshy stalk in the mud and two rows of toothed leaves up it, like a quill."""
    p = Plant()
    spine = bezier([V(0, 0, 0), V(-0.05, 0.38, 0), V(-0.02, 0.69, 0), V(0.03, 0.93, 0)], 120)
    pairs = 15
    for k in range(pairs):
        u = k / (pairs - 1)
        at = spine[int((0.27 + 0.69 * u) * 119)]
        reach = 0.175 * math.sin(math.pi * (0.13 + 0.77 * u)) ** 0.7
        for side in (-1, 1):
            tip = at + V(side * reach * (0.92 + 0.14 * rng.random()), reach * 0.62, -0.02)
            path = bezier([at, at + V(side * reach * 0.6, reach * 0.04, 0.03), tip], 40)
            t = np.linspace(0, 1, 40)
            half = 0.0135 * np.sin(math.pi * np.clip(0.08 + 0.86 * t, 0, 1)) ** 0.5
            def paint(t, s, u=u):
                c = mix(V(0.58, 0.40, 0.36), V(0.76, 0.56, 0.43), t * 1.4 + u * 0.2)
                c = mix(c, V(0.86, 0.74, 0.62), (t - 0.72) * 3)
                return c * (1.06 - 0.22 * np.abs(s) ** 2)[..., None]
            p.ribbon(path, half, paint, m=5)
            # The polyps, a comb along the upper edge.
            for i in range(5, 40, 4):
                d = path[min(i + 1, 39)] - path[i - 1]
                d /= np.linalg.norm(d)
                up = V(-d[1], d[0], 0) * side
                base = path[i] + up * half[i] * 0.7
                end = base + up * 0.017 + d * 0.008
                p.ribbon(bezier([base, (base + end) / 2, end], 5) + V(0, 0, 0.002), np.linspace(0.0042, 0.0026, 5),
                         lambda t, s: mix(V(0.80, 0.63, 0.52), V(0.93, 0.85, 0.75), t), m=3)
    t = np.linspace(0, 1, 120)
    half = np.where(t < 0.24, 0.017 + 0.019 * np.sin(math.pi * np.clip(t / 0.24, 0, 1)), 0.017 * (1.25 - t))
    p.ribbon(spine + V(0, 0, 0.06), half, lambda t, s: mix(V(0.55, 0.36, 0.30), V(0.83, 0.66, 0.52), t * 2.2)
             * (1.08 - 0.34 * np.abs(s) ** 2 + 0.16 * (noise(t * 70, s * 3, 23) - 0.5))[..., None], m=9)
    return p

MAKE = {"kelp": kelp, "turf": turf, "blades": blades, "ribbon": ribbon, "whips": whips, "pen": pen}
SEED = {"kelp": 7, "turf": 11, "blades": 3, "ribbon": 5, "whips": 13, "pen": 17}

if __name__ == "__main__":
    out = np.zeros((H, W, 4), np.float32)
    table = []
    boxes = [c for c, _ in CELLS.values()]
    for i, (x, y, w, h) in enumerate(boxes):
        assert x >= 0 and y >= 0 and x + w <= W and y + h <= H, ("cell outside", x, y, w, h)
        for X, Y, W_, H_ in boxes[i + 1:]:
            assert x + w + 8 <= X or X + W_ + 8 <= x or y + h + 8 <= Y or Y + H_ + 8 <= y, ("cells too close", (x, y, w, h), (X, Y, W_, H_))
    # Each cell fills its share of the sheet for the colour to run into (the margins take the nearest cell's).
    for name, (box, aspect) in CELLS.items():
        x, y, w, h = box
        plant = MAKE[name](np.random.default_rng(SEED[name]))
        rgb, a, spill = raster(plant, box)
        rows = np.nonzero(a.any(axis=1))[0]; cols = np.nonzero(a.any(axis=0))[0]
        foot = np.nonzero(a[-4:].any(axis=0))[0]
        print(name, box, "triangles", sum(len(t) for t in plant.p), "spill", spill,
              "used x %d..%d of %d, top %d, foot centre %.2f" % (cols[0], cols[-1], w, rows[0], (foot.mean() + 0.5) / w if len(foot) else -1))
        pad = 4
        x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
        big_rgb = np.zeros((y1 - y0, x1 - x0, 3)); big_a = np.zeros((y1 - y0, x1 - x0))
        big_rgb[y - y0:y - y0 + h, x - x0:x - x0 + w] = rgb; big_a[y - y0:y - y0 + h, x - x0:x - x0 + w] = a
        out[y0:y1, x0:x1, :3] = spread(big_rgb, big_a); out[y0:y1, x0:x1, 3] = big_a
        table.append({"name": name, "x0": round(x / W, 6), "y0": round(y / H, 6), "x1": round((x + w) / W, 6), "y1": round((y + h) / H, 6), "aspect": round(aspect, 4)})
    # What no cell reaches takes the sheet's mean leaf colour.
    reached = out[..., :3].any(axis=2)
    out[~reached, :3] = (out[..., :3] * out[..., 3:]).sum(axis=(0, 1)) / out[..., 3].sum()
    for d in ("check", "glb"): os.makedirs(os.path.join(WORK, d), exist_ok=True)
    (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8).tofile(os.path.join(WORK, "check", "plants.rgba"))
    with open(os.path.join(WORK, "glb", "plants.json"), "w") as f:
        json.dump({"image": "plants.webp", "width": W, "height": H, "origin": "top-left", "root": "bottom-centre of each cell",
                   "plants": table}, f, ensure_ascii=False, indent=1)
        f.write("\n")
