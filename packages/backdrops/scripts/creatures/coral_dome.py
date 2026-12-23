"""なめらかな丸い塊（塊状サンゴ、小さな丸いサンゴ）。模様は小さな絵（色と、要れば凹凸）で持つ。
絵の割り付けは真上から見た円（中心が頂、縁が足元、半径は頂からの弧の長さ）。切れ目が無いので頂点は増えない。
仕上げは共用の pieces.Sheet のまま、網の作り方（_weave）と絵の作り方（_paint）だけを差し替える。"""
from coral_kit import *

class Dome:
    """A surface seen from a point at its foot: radius(dirs) -> distance, down to `reach` radians from the top."""
    def __init__(self, radius, reach, draw_in=0.09):
        self.radius, self.reach, self.draw_in = radius, reach, draw_in
        around = np.linspace(0, TAU, 129)[:-1]
        edge = self._dirs(np.full(128, reach), around)
        self.level = float((edge[:, 2] * radius(edge)).mean())
        # Arc length from the crown down each meridian, and the way back from it to the angle.
        th = np.linspace(0, reach, 97)
        P = self.point(np.repeat(th, 128), np.tile(around, 97)).reshape(97, 128, 3)
        s = np.concatenate([np.zeros((1, 128)), np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2), axis=0)])
        self.share = s / s[-1]
        self.angle = np.stack([np.interp(np.linspace(0, 1, 97), self.share[:, k], th) for k in range(128)], axis=1)
        self.length = float(s[-1].mean())

    def _dirs(self, theta, phi):
        return np.stack([np.sin(theta) * np.cos(phi), np.sin(theta) * np.sin(phi), np.cos(theta)], axis=1)

    def point(self, theta, phi):
        d = self._dirs(theta, phi)
        p = d * self.radius(d)[:, None]
        p[:, :2] *= (1 - self.draw_in * smooth(self.reach - 0.55, self.reach, theta))[:, None]
        k = smooth(self.reach - 0.45, self.reach, theta)
        p[:, 2] = p[:, 2] * (1 - k) + self.level * k
        return p

    def _look(self, table, a, phi):
        """table (97, 128) read at a in 0..1 (rows) and the angle phi (columns, round)."""
        i = np.clip(a, 0, 1) * 96; j = (phi % TAU) / TAU * 128
        i0 = np.minimum(i.astype(int), 95); j0 = j.astype(int) % 128; fi = i - i0; fj = j - np.floor(j); j1 = (j0 + 1) % 128
        return ((table[i0, j0] * (1 - fi) + table[i0 + 1, j0] * fi) * (1 - fj) + (table[i0, j1] * (1 - fi) + table[i0 + 1, j1] * fi) * fj)

    def at(self, u, v):
        """The point of the surface painted at (u, v) of the picture."""
        x, y = (u - 0.5) / 0.485, (v - 0.5) / 0.485
        phi = np.arctan2(y, x)
        return self.point(self._look(self.angle, np.hypot(x, y), phi), phi)

    def net(self, counts):
        """Rings of `counts` points from the crown to the foot, evenly down the surface."""
        m = Mesh(); m.uv = []
        loops = []
        for k, n in enumerate(counts):
            share = k / (len(counts) - 1)
            phi = TAU * np.arange(n) / n + k * 0.53
            theta = self._look(self.angle, np.full(n, share), phi)
            p = self.point(theta, phi)
            loops.append([m.point(q) for q in p])
            m.uv.extend(np.stack([0.5 + 0.485 * share * np.cos(phi), 0.5 + 0.485 * share * np.sin(phi)], axis=1))
        m.fan(loops[1], loops[0][0])
        for upper, lower in zip(loops[1:], loops[2:]):
            m.band(lower, upper, V(0, 0, 1))
        return m

class Painted(Sheet):
    """near, far: nets with .uv per point. picture(u, v) -> (n, 3), the colour there.
    relief: (dome, height(u, v), size) for a picture of the slopes as well."""
    def __init__(self, near, far, picture, size, rough=0.85, relief=None):
        super().__init__((size, size), normal_size=(relief[2], relief[2]) if relief else None, rough=rough, normal=bool(relief))
        self.near, self.far, self.picture, self.relief = near, far, picture, relief

    def _weave(self, far):
        m = self.far if far else self.near
        self.data = {}
        uvs = np.array([m.uv[i] for f in m.f for i in f])
        return np.array(m.p), m.f, uvs, np.ones((len(m.p), 3)), []

    def _paint(self, size, kind):
        W, H = size[0] * 2, size[1] * 2
        X, Y = np.meshgrid((np.arange(W) + 0.5) / W, (np.arange(H) + 0.5) / H)
        if kind == "colour":
            return shrink(self.picture(X.ravel(), Y.ravel()).reshape(H, W, 3))
        dome, height, _ = self.relief
        n = shrink(slopes(dome, height, X.ravel(), Y.ravel(), 1.0 / size[0]).reshape(H, W, 3)) * 2 - 1
        return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5

def slopes(dome, height, u, v, step):
    """A tangent-space picture of height(u, v) over the dome."""
    def slope(ua, va, ub, vb):
        d = np.linalg.norm(dome.at(ub, vb) - dome.at(ua, va), axis=1)
        return (height(ub, vb) - height(ua, va)) / np.maximum(d, 1e-5)
    n = np.stack([-np.clip(slope(u - step, v, u + step, v), -2.5, 2.5), -np.clip(slope(u, v - step, u, v + step), -2.5, 2.5), np.ones(len(u))], axis=1)
    return n / np.linalg.norm(n, axis=1, keepdims=True) * 0.5 + 0.5

def done_painted(name, near, far, picture, size, rough=0.85, relief=None):
    settle(near, far)
    log(name, "near", len(near.p), "far", len(far.p) if far else 0)
    fresh(".")
    Painted(near, far, picture, size, rough, relief).finish(name, far=far is not None)
