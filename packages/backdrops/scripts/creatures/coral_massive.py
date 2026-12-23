"""塊状サンゴ2形。なめらかな塊に、うねる溝の迷路を色の絵と凹凸の絵で持たせる。
溝は、円の絵の上で帯の幅の揺れを何度も強めて育てる（うねって枝分かれする縞になる）。"""
from coral_dome import *

GRID = 256

def mounds_radius(mounds, seed):
    def radius(dirs):
        return reach_of(mounds, dirs)[0] * (1 + 0.055 * fbm(dirs * 2.2, seed, 3))
    return radius

def reach_of(mounds, dirs):
    """Distance from the point at the foot to the outside of the mounds, and how deep in a crease."""
    hits = []
    for centre, radius, tall in mounds:
        s = V(1, 1, tall)
        o = -np.asarray(centre) / s; d = dirs / s
        a = (d * d).sum(1); b = 2 * (d @ o); c = o @ o - radius ** 2
        disc = b * b - 4 * a * c
        hits.append(np.where(disc > 0, (-b + np.sqrt(np.maximum(disc, 0))) / (2 * a), 0.0))
    hits = np.array(hits)
    k = 34.0
    far = np.log(np.exp(k * hits).sum(0)) / k
    two = np.sort(hits, axis=0)
    crease = np.clip(1 - (two[-1] - two[-2]) / 0.1, 0, 1) if len(mounds) > 1 else np.zeros(len(dirs))
    return far, crease

def labyrinth(seed, period):
    """A GRID x GRID picture, -1 in the winding grooves .. 1 on the ridges. period: in grid squares."""
    rng = np.random.default_rng(seed)
    k = np.hypot(np.fft.fftfreq(GRID)[:, None], np.fft.fftfreq(GRID)[None, :])
    a = rng.standard_normal((GRID, GRID))
    # Two bands of different breadth, taken by turns across the picture, so that no width repeats.
    bands = [np.exp(-((k - 1 / p) / (0.3 / p)) ** 2) for p in (period * 0.84, period * 1.2)]
    xy = np.stack([*np.meshgrid(np.arange(GRID) / 46.0, np.arange(GRID) / 46.0), np.zeros((GRID, GRID))], axis=-1).reshape(-1, 3)
    share = smooth(0.3, 0.7, vnoise(xy, seed + 4)).reshape(GRID, GRID)
    for _ in range(14):
        spec = np.fft.fft2(a)
        one, two = (np.real(np.fft.ifft2(spec * b)) for b in bands)
        a = one / one.std() * (1 - share) + two / two.std() * share
        a = np.tanh(2.6 * a)
    return a

def sample(grid, u, v):
    x = np.clip(u * GRID - 0.5, 0, GRID - 1.001); y = np.clip(v * GRID - 0.5, 0, GRID - 1.001)
    i = x.astype(int); j = y.astype(int); fx = x - i; fy = y - j
    return ((grid[j, i] * (1 - fx) + grid[j, i + 1] * fx) * (1 - fy) + (grid[j + 1, i] * (1 - fx) + grid[j + 1, i + 1] * fx) * fy)

def build(name, seed, mounds, ridge, furrow, size, apart=0.135, depth=0.02):
    dome = Dome(mounds_radius(mounds, seed), 2.05)
    near = dome.net([1, 7, 13, 19, 24, 28, 30, 30, 28, 26])
    far = dome.net([1, 7, 12, 14, 14, 12])
    # A groove and its ridge together span `apart` of the surface.
    maze = labyrinth(seed, apart / dome.length * 0.485 * GRID)
    def groove(uu, vv):
        # The lines bend a little more than the growth alone gives them.
        p = np.stack([uu * 9, vv * 9, np.zeros(len(uu))], axis=1)
        du = (vnoise(p, seed + 1) - 0.5) * 0.03; dv = (vnoise(p, seed + 2) - 0.5) * 0.03
        wide = (vnoise(p * 0.8, seed + 3) - 0.5) * 0.7
        return smooth(0.45, -0.55, sample(maze, uu + du, vv + dv) + wide)
    def picture(u, v):
        P = dome.at(u, v)
        g = groove(u, v)
        # Some of the depth is in the colour too (the far shape and a distant view): a pale crest down each ridge.
        deep = sample(maze, u, v)
        col = mix(np.asarray(ridge) * 0.9, np.asarray(furrow), g)
        col = col * (1 + 0.14 * smooth(0.55, 0.98, deep) * (1 - g))[:, None]
        col = tint(col, P, seed, patch=0.12, speck=0.035, warm=0.04)
        d = P / np.linalg.norm(P, axis=1, keepdims=True)
        crease = reach_of(mounds, d)[1]
        h = smooth(dome.level, dome.level + 0.45, P[:, 2])
        return np.clip(col * (0.7 + 0.3 * h)[:, None] * (1 - 0.3 * crease)[:, None], 0, 1)
    done_painted(name, near, far, picture, size, relief=(dome, lambda u, v: -depth * groove(u, v), size // 2))
