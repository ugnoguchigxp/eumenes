"""卓状サンゴ：短い柱に、縁の不ぞろいな厚みのある板。上面は短い枝の粒立ち。bun make.ts coral-table"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

CORNERS = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)]

def twig(i, k, per):
    """True where a point of the hex lattice stands up as a branchlet's tip (one in three)."""
    if i == 0:
        return True
    s, step = divmod(k, per)
    (q, r), (q2, r2) = CORNERS[s], CORNERS[(s + 1) % 6]
    return ((i * q + step * (q2 - q)) - (i * r + step * (r2 - r))) % 3 == 0

def edge(a):
    """The rim's reach the way `a`: ragged, with two bites broken out."""
    ring = np.array([[math.cos(a), math.sin(a), 0.0]])
    r = 0.5 * (1 + 0.2 * fbm(ring * 2.3, 71, 2)[0] + 0.07 * fbm(ring * 7.0, 72, 2)[0])
    for at, wide, deep in ((1.1, 0.22, 0.17), (4.3, 0.3, 0.11)):
        r *= 1 - deep * max(0.0, 1 - abs((a - at + math.pi) % TAU - math.pi) / wide)
    return r

def table(rows, sectors, under_rows, stalk_sides, seed, bumps):
    rng = np.random.default_rng(seed)
    m = Mesh()
    cols = []
    def top_z(rad, a):
        # Cupped a little, thicker in the middle, tilted as it sought the light.
        return 0.36 + 0.07 * (rad / 0.5) ** 2 + 0.045 * rad * math.cos(a - 0.7) + 0.016 * math.sin(a * 3 + rad * 9)
    def put(p, c):
        return m.point(p, c)
    body, tip, deep = V(0.47, 0.42, 0.29), V(0.80, 0.74, 0.57), V(0.40, 0.35, 0.28)
    rings = []
    for i in range(rows + 1):
        n = max(1, sectors * i)
        ids = []
        for k in range(n):
            a = TAU * k / n + (rng.random() - 0.5) * 0.35 / max(i, 1) * (i < rows)
            share = (i + (rng.random() - 0.5) * 0.25 * (0 < i < rows)) / rows
            rad = edge(a) * share
            up = bumps and twig(i, k, max(i, 1)) and i < rows
            z = top_z(rad, a) + (0.016 + 0.01 * rng.random() if up else (-0.003 if bumps else 0))
            # The fine grain is in the colour: no two tips or hollows alike.
            c = mix(body, tip, 0.5 + 0.5 * rng.random()) if up else body * (0.8 + 0.42 * rng.random())
            if i == rows:
                c = tip if k % 2 or not bumps else body * 1.15
                z += 0.006 * rng.random() - 0.003
            if not bumps and i < rows:
                c = mix(body * 0.72, tip, rng.random())
            ids.append(put((rad * math.cos(a), rad * math.sin(a), z), c))
        rings.append(ids)
    m.fan(rings[1], rings[0][0])
    for inner, outer in zip(rings[1:], rings[2:]):
        m.band(outer, inner, V(0, 0, 1))
    # Under the plate: in from the rim to the top of the stalk.
    loops = [rings[-1]]
    for share, n, drop, c in under_rows:
        ids = []
        for k in range(n):
            a = TAU * k / n
            rad = edge(a) * share
            ids.append(put((rad * math.cos(a), rad * math.sin(a), top_z(rad, a) - drop), c))
        loops.append(ids)
    for above, below in zip(loops, loops[1:]):
        m.band(below, above, V(0, 0, 1))
    # The stalk, off the middle, spreading where it takes hold.
    # A ring of its own for the head of the stalk: the two skins meet at a seam.
    low = [put(m.p[i], m.c[i]) for i in loops[-1]]
    for z, r, c in ((0.17, 0.09, deep * 1.25), (0.0, 0.155, deep)):
        ids = []
        for k in range(stalk_sides):
            a = TAU * k / stalk_sides
            r2 = r * (0.82 + 0.36 * rng.random())
            ids.append(put((0.04 + r2 * math.cos(a), -0.03 + r2 * math.sin(a), z), c))
        m.band(ids, low, V(0, 0, 1))
        low = ids
    P = np.array(m.p)
    col = tint(np.array(m.c), P, 44, patch=0.11, speck=0.09, warm=0.035)
    m.c = list(col)
    return m

mid, dark = V(0.68, 0.60, 0.47), V(0.55, 0.48, 0.39)
near = table(8, 6, [(0.985, 42, 0.042, V(0.72, 0.65, 0.50)), (0.6, 21, 0.07, mid), (0.22, 10, 0.1, dark)], 9, 3, True)
far = table(2, 8, [(0.97, 14, 0.05, mid), (0.22, 5, 0.1, dark)], 5, 3, False)
done("coral-table", near, far, shade=0.14)
