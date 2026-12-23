"""枝サンゴ。先に骨組み（互いに当たらない二又の枝）を育て、輪を溶接して1枚の皮にする。"""
from coral_kit import *

class Limb:
    def __init__(self, pts, radii, depth):
        self.pts, self.radii, self.depth = pts, radii, depth   # pts: start, middle, end
        self.kids = []

    def tangent(self):
        return norm(self.pts[2] - self.pts[1])

def samples(pts, radii, start=0.0):
    out = []
    for t in np.linspace(start, 1, 9):
        k = 0 if t < 0.5 else 1
        f = (t - 0.5 * k) * 2
        out.append((pts[k] * (1 - f) + pts[k + 1] * f, radii[k] * (1 - f) + radii[k + 1] * f))
    return out

class Grove:
    """Grows limbs that keep clear of one another."""
    def __init__(self, seed, gap=0.012):
        self.rng = np.random.default_rng(seed)
        self.limbs = []
        self.gap = gap
        self.near = 0.3   # how far along a limb the check against its sibling begins

    def clearance(self, pts, radii, parent):
        worst = 1.0
        for other in self.limbs:
            if other is parent:
                continue
            sib = parent is not None and other in parent.kids
            joined = sib or (parent is None and not other.depth)
            mine = samples(pts, radii, self.near if joined else 0.3)
            theirs = samples(other.pts, other.radii, self.near if joined else 0.0)
            for p, r in mine:
                for q, s in theirs:
                    worst = min(worst, np.linalg.norm(p - q) - r - s)
            if pts[2][2] < 0.02:
                worst = min(worst, -1)
        return worst

    def limb(self, start, way, length, r0, r1, depth, parent, lift=0.35, spread=0.0, tries=40):
        """spread: how much the heading may wander to find room. Returns the limb or None."""
        best = None
        for k in range(tries):
            d = norm(way + (self.rng.standard_normal(3) * spread * (0.3 + k / tries) if k else 0))
            d2 = norm(d + V(0, 0, lift))
            side = norm(np.cross(d, self.rng.standard_normal(3)))
            long = length * (0.85 + 0.3 * self.rng.random())
            mid = start + d * long * 0.55 + side * long * 0.07
            pts = [np.asarray(start, float), mid, mid + d2 * long * 0.45]
            radii = [r0, (r0 + r1) / 2, r1]
            c = self.clearance(pts, radii, parent)
            if best is None or c > best[0]:
                best = (c, pts, radii)
            if c > self.gap:
                break
        if best[0] < 0.004:
            return None
        made = Limb(best[1], best[2], depth)
        self.limbs.append(made)
        if parent:
            parent.kids.append(made)
        return made

    def parted(self, parent, angle, length, r0, r1, lift=0.35, turn=None, spread=0.25):
        """Two children of `parent`, set apart by `angle` radians. turn: the way the fork lies open."""
        t = parent.tangent()
        for _ in range(12):
            a = self.rng.standard_normal(3) if turn is None else np.asarray(turn, float) + self.rng.standard_normal(3) * 0.3
            s = norm(a - t * np.dot(a, t))
            before = len(self.limbs)
            one = self.limb(parent.pts[2], t * math.cos(angle / 2) + s * math.sin(angle / 2), length, r0, r1, parent.depth + 1, parent, lift, spread)
            two = self.limb(parent.pts[2], t * math.cos(angle / 2) - s * math.sin(angle / 2), length * (0.8 + 0.3 * self.rng.random()), r0, r1,
                            parent.depth + 1, parent, lift, spread) if one else None
            if one and two:
                return one, two
            del self.limbs[before:]
            parent.kids.clear()
        return None, None

# ---------- skin ----------
def skin_tree(mesh, roots, colour, sides, flare=1.6, sink=0.02, round_tip=0.7, tip_fat=1.08):
    """colour(points (n, 3), along 0..1 per point) -> colours. along: 0 at the foot, 1 at a tip."""
    along = []
    def mark(ids, a):
        for i in ids:
            while len(along) <= i:
                along.append(0.0)
            along[i] = a
    deepest = max(d for r in roots for d in _depths(r)) + 1
    def grow(limb, base, a0):
        t = norm(limb.pts[1] - limb.pts[0])
        tip = not limb.kids
        a2 = 1.0 if tip else a0 + (1 - a0) * (1 / (deepest - limb.depth))
        ref = norm(np.cross(t, V(0.21, 0.55, 0.8)))
        rmid = limb.radii[1] * (1.04 if tip else 1.0)
        mid = mesh.loop(limb.pts[1], norm(limb.pts[2] - limb.pts[0]), rmid, sides, ref)
        mark(mid, a0 + (a2 - a0) * (0.45 if tip else 0.5))
        mesh.band(base, mid, t)
        t2 = limb.tangent()
        end = mesh.loop(limb.pts[2], t2, limb.radii[2] * (tip_fat if tip else 1.0), sides, ref)
        mark(end, a0 + (a2 - a0) * (0.9 if tip else 1.0))
        mesh.band(mid, end, t2)
        if tip:
            apex = mesh.point(limb.pts[2] + t2 * limb.radii[2] * round_tip)
            mark([apex], 1.0)
            mesh.fan(end, apex)
            return
        one, two = limb.kids
        loops = mesh.fork(end, t2, [norm(k.pts[1] - k.pts[0]) for k in (one, two)], 0.9)
        mark([loops[0][-1]], a2)
        for kid, loop in zip((one, two), loops):
            grow(kid, loop, a2)
    for root in roots:
        t = norm(root.pts[1] - root.pts[0])
        ref = norm(np.cross(t, V(0.21, 0.55, 0.8)))
        start = root.pts[0] - V(0, 0, sink)
        base = mesh.loop(start, norm(t + V(0, 0, 1.2)), root.radii[0] * flare, sides, ref)
        mark(base, 0.0)
        grow(root, base, 0.0)
    P = np.array(mesh.p)
    mesh.paint(range(len(mesh.p)), colour(P, np.array(along)))

def _depths(limb):
    yield limb.depth
    for k in limb.kids:
        yield from _depths(k)

def skin_far(mesh, roots, colour, thick=1.35, keep=lambda limb: limb.kids, sink=0.02):
    """Three-sided sticks along the same limbs; a limb's children are cut to `keep(limb)`."""
    along = []
    deepest = max(d for r in roots for d in _depths(r)) + 1
    def grow(limb, base, a0, t0):
        kids = keep(limb) if limb.kids else []
        t = limb.tangent()
        a1 = a0 + (1 - a0) / (deepest - limb.depth)
        ref = norm(np.cross(t0, V(0.21, 0.55, 0.8)))
        end = mesh.loop(limb.pts[2], norm(limb.pts[2] - limb.pts[0]), limb.radii[2] * thick, 3, ref)
        along.extend([a1 if kids else 0.85] * 3)
        mesh.band(base, end, norm(limb.pts[2] - limb.pts[0]))
        if not kids:
            apex = mesh.point(limb.pts[2] + t * limb.radii[2] * 1.3); along.append(1.0)
            mesh.fan(end, apex)
        for i, kid in enumerate(kids):
            if i == 0:
                grow(kid, end, a1, t)
            else:
                tk = norm(kid.pts[1] - kid.pts[0])
                loop = mesh.loop(limb.pts[2], tk, kid.radii[0] * thick, 3, norm(np.cross(tk, V(0.21, 0.55, 0.8))))
                along.extend([a1] * 3)
                grow(kid, loop, a1, tk)
    for root in roots:
        t = norm(root.pts[2] - root.pts[0])
        base = mesh.loop(root.pts[0] - V(0, 0, sink), norm(t + V(0, 0, 1.2)), root.radii[0] * thick * 1.2, 3, norm(np.cross(t, V(0.21, 0.55, 0.8))))
        along.extend([0.0] * 3)
        grow(root, base, 0.0, t)
    mesh.paint(range(len(mesh.p)), colour(np.array(mesh.p), np.array(along)))

def shades(foot, body, tip, seed):
    """Dark at the foot, the coral's own colour along the limbs, pale at the growing tips."""
    def colour(P, a):
        c = mix(np.asarray(foot), np.asarray(body), smooth(0.02, 0.55, a))
        c = mix(c, np.asarray(tip), smooth(0.68, 0.98, a))
        return tint(c, P, seed, patch=0.1, speck=0.075, warm=0.035)
    return colour

def lean(yaw, up):
    return V(math.cos(yaw) * math.cos(up), math.sin(yaw) * math.cos(up), math.sin(up))
