"""クジラ・イルカ・サメ4種（sperm, dolphin, whaleshark, hammerhead）の共通部品。

胴の断面の曲線（Body）、ひれ（fin, limb）、絵の割り付け（Atlas）、目、背骨の波と重み。
向きは Blender の +X 頭、+Y 左、+Z 上。`s` は口先からの距離（全長 1、x = 0.5 - s）。
"""
import math
import numpy as np
from lib import *
from rig import turn, Pose, follow, share

def gauss(d, w):
    return np.exp(-(np.asarray(d, float) / w) ** 2)

def band(a, b, c, d, x):
    """0 → 1 between a and b, 1 → 0 between c and d."""
    return smooth(a, b, x) * (1 - smooth(c, d, x))

# ---------------- the trunk ----------------
class Body:
    """A trunk of superellipse rings. Curves are (s, value) tables: top and bottom heights, half
    width, the height of the widest line, and how square the ring is above and below it."""
    def __init__(self, top, bottom, wide, widest, n_top, n_bottom, start=0.0, shear=None):
        self.top, self.bottom, self.wide = pchip(top), pchip(bottom), pchip(wide)
        self.widest, self.n_top, self.n_bottom = pchip(widest), pchip(n_top), pchip(n_bottom)
        self.start, self.end = start, top[-1][0]
        self.shear = shear   # x to add, by (s, z): a face that leans

    def point(self, s, theta):
        """The skin at s, theta round it (0 its left side, pi/2 the back, -pi/2 the belly)."""
        s = np.asarray(s, float); theta = np.asarray(theta, float)
        c = np.cos(theta); sn = np.sin(theta)
        up = sn >= 0
        n = np.where(up, self.n_top(s), self.n_bottom(s))
        zc = self.widest(s)
        high = np.where(up, self.top(s) - zc, zc - self.bottom(s))
        y = np.sign(c) * np.abs(c) ** (2 / n) * self.wide(s)
        z = zc + np.sign(sn) * np.abs(sn) ** (2 / n) * high
        x, y, z = np.broadcast_arrays(0.5 - s, y, z)
        if self.shear is not None:
            x = x + self.shear(np.broadcast_to(s, z.shape), z)
        return np.stack([x, y, z], axis=-1)

    def side_point(self, s, z, side=1):
        """The point of the skin at s and height z, on the left (side 1) or right (-1)."""
        zc = float(self.widest(s))
        up = z >= zc
        n = float(self.n_top(s) if up else self.n_bottom(s))
        high = float(self.top(s) - zc if up else zc - self.bottom(s))
        rel = min(abs(z - zc) / high, 0.999)
        x = 0.5 - s
        if self.shear is not None:
            x += float(self.shear(np.array(s), np.array(z)))
        return np.array([x, side * float(self.wide(s)) * (1 - rel ** n) ** (1 / n), z])

    def build(self, name="body", nu=420, nv=192):
        k = np.linspace(0, 1, nu)
        s = self.start + (self.end - self.start) * (0.5 * k + 0.5 * (0.5 - 0.5 * np.cos(np.pi * k)))
        theta = np.linspace(0, 2 * np.pi, nv, endpoint=False)
        verts, faces = grid_mesh(self.point(s[:, None], theta[None, :]))
        obj = new_object(name, verts, faces, True)
        return obj, np.zeros((len(obj.data.vertices), 3))

    def frame(self, p):
        """For points on the trunk: s, around (-1 the belly's middle, 0 the widest line, 1 the back's),
        height share (0 belly, 1 back), and |y| against the half width."""
        s = np.clip(0.5 - p[:, 0], self.start, self.end)
        top, bottom, zc = self.top(s), self.bottom(s), self.widest(s)
        w = np.maximum(self.wide(s), 1e-4)
        up = p[:, 2] >= zc
        high = np.maximum(np.where(up, top - zc, zc - bottom), 1e-4)
        rel = np.abs(p[:, 1]) / w
        around = np.arctan2((p[:, 2] - zc) / high, rel) / (np.pi / 2)
        height = np.clip((p[:, 2] - bottom) / np.maximum(top - bottom, 1e-4), 0, 1)
        return s, np.clip(around, -1, 1), height, rel

# ---------------- fins ----------------
def closed(name, pts, attr):
    verts, faces = grid_mesh(pts)
    obj = new_object(name, verts, faces, True)
    a = np.concatenate([attr.reshape(-1, 3), [[attr[0, 0, 0], 0.5, 0], [attr[-1, 0, 0], 0.5, 0]]])
    return obj, a

def fin(name, le, te, thick, normal):
    pts, attr = wing(le, te, thick, normal)
    return closed(name, pts, attr)

def limb(name, root, span, back, sign, length, chord, lead, thick, droop=0.0, inside=0.03, nu=100):
    """A paired fin: from `root` along `span`, its chord along `back`; chord, lead (how far the
    leading edge is set back) and thick are (u, value) tables. attr: u from the root, v from the
    leading edge, side +1 above."""
    u = np.linspace(0, 1, nu)
    chord, lead, thick = pchip(chord)(u), pchip(lead)(u), pchip(thick)(u)
    span = unit(span); back = np.asarray(back, float)
    back = unit(back - span * np.dot(back, span))
    up = np.cross(span, back) * sign
    along = -inside + u * (length + inside)
    base = np.asarray(root, float) + span * along[:, None] + up * (droop * u ** 2)[:, None]
    le = base + back * lead[:, None]
    te = base + back * (lead + chord)[:, None]
    pts, attr = wing(le, te, thick, up)
    return closed(name, pts, attr)

def blade(name, rows, normal, nu=161):
    """A fin given by stations: rows of (q, lead x, lead z, trail x, trail z, thickness), q rising.
    attr: u = q scaled 0..1, v from the leading edge, side."""
    q = np.linspace(rows[0][0], rows[-1][0], nu)
    col = [pchip([(r[0], r[i]) for r in rows])(q) for i in range(1, 6)]
    le = np.stack([col[0], np.zeros(nu), col[1]], axis=-1)
    te = np.stack([col[2], np.zeros(nu), col[3]], axis=-1)
    pts, attr = wing(le, te, col[4], normal)
    return closed(name, pts, attr)

def upright(name, base_s, base_z, height, chord, lead, thick, sign=1, nu=60):
    """A fin standing on the midline (sign -1: hanging). chord, lead: (u, value) tables in s."""
    u = np.linspace(0, 1, nu)
    c, l, t = pchip(chord)(u), pchip(lead)(u), pchip(thick)(u)
    z = base_z + sign * height * u
    le = np.stack([0.5 - (base_s + l), np.zeros(nu), z], axis=-1)
    te = np.stack([0.5 - (base_s + l + c), np.zeros(nu), z - sign * 0.002 * (1 - u)], axis=-1)
    return fin(name, le, te, t, [0, 1, 0])

# ---------------- the picture's islands ----------------
class Atlas:
    """Islands of the picture, tried in order: `select(centre, normal, part, attr)` says which faces
    are its own, `where(p, in_part)` gives their place inside it (0..1, 0..1)."""
    def __init__(self):
        self.rules = []

    def add(self, rect, select, where):
        self.rules.append((rect, select, where))

    def chart(self, centre, normal, part, attr):
        out = np.full(len(centre), -1)
        for i, (_, select, _) in enumerate(self.rules):
            out = np.where((out < 0) & select(centre, normal, part, attr), i, out)
        assert (out >= 0).all(), "face without an island"
        return out

    def uv(self, p, c, in_part):
        out = np.zeros((len(p), 2))
        for i, ((u0, v0, u1, v1), _, where) in enumerate(self.rules):
            m = c == i
            if not m.any():
                continue
            q = p[m]
            a, b = where(q, lambda k: in_part(k)(q))
            out[m, 0] = u0 + (u1 - u0) * np.clip(a, 0, 1)
            out[m, 1] = v0 + (v1 - v0) * np.clip(b, 0, 1)
        return out

    def eye(self, rect, centre, reach=0.014, half=0.030):
        """A patch of its own round an eye, seen from its side, so that the pupil stays crisp."""
        c = np.asarray(centre, float)
        side = 1 if c[1] >= 0 else -1
        self.add(rect,
                 lambda q, n, part, attr: (np.linalg.norm(q - c, axis=1) < reach) & (n[:, 1] * side > 0.3),
                 lambda q, ip: (0.5 + side * (q[:, 0] - c[0]) / (2 * half), 0.5 + (q[:, 2] - c[2]) / (2 * half)))

    def pair(self, rects, part, u_range=(0, 1)):
        """The two faces of a fin made by fin/limb/blade: along the fin across, its chord up."""
        for rect, side in zip(rects, (1, -1)):
            self.add(rect,
                     lambda q, n, pt, attr, side=side: (pt == part) & ((attr[:, 2] >= 0) == (side > 0)),
                     lambda q, ip: ((ip(part)[:, 0] - u_range[0]) / (u_range[1] - u_range[0]), ip(part)[:, 1]))

def eye_marks(p, centre, r, lid=1.9):
    """Masks (pupil, ring round it, glint) for an eye of radius r at `centre` on the skin."""
    c = np.asarray(centre, float)
    d = np.linalg.norm(p - c, axis=1)
    pupil = 1 - smooth(r * 0.88, r * 1.08, d)
    ring = (1 - smooth(r * (lid - 0.3), r * (lid + 0.25), d)) * (1 - pupil)
    glint = 1 - smooth(r * 0.22, r * 0.40, np.linalg.norm(p - (c + np.array([0.36 * r, 0, 0.42 * r])), axis=1))
    return pupil, ring, glint * pupil

def paint_eye(colour, p, centres, r, lid_colour, lid=1.9, pupil_colour=(0.035, 0.035, 0.042)):
    for c in centres:
        pupil, ring, glint = eye_marks(p, c, r, lid)
        colour = mix(colour, np.array(lid_colour), ring)
        colour = mix(colour, np.array(pupil_colour), pupil)
        colour = mix(colour, np.array([0.80, 0.83, 0.85]), glint)
    return colour

# ---------------- the spine ----------------
def beat(t, stops, amp, lag, axis):
    """One phase of a wave running down the spine. `stops`: s of the body joint, of each tail joint and
    of the last bone's end; amp(s) how far the midline swings; lag radians per unit of length. axis "z"
    of the swing: "y" for side to side (sharks), "z" for up and down (whales).
    Returns (turns for [body, tail…], how far the body joint moved)."""
    swing = lambda s: amp(s) * math.sin(t - lag * (s - stops[0]))
    k, about = (2, "y") if axis == "z" else (1, "z")
    rest = np.array([[0.5 - s, 0.0, 0.0] for s in stops])
    aim = rest.copy(); aim[:, k] = [swing(s) for s in stops]
    loc = [0.0, 0.0, 0.0]; loc[k] = swing(stops[0])
    return follow(rest, aim, about), tuple(loc)

def spine_weights(s, names, stops):
    """names = [head, body, tail1…]; stops = where each begins (the first is 0)."""
    return dict(zip(names, share(s, stops)))

def give_way(w, taken):
    """What the fins carry is taken from the spine's bones."""
    held = sum(taken.values())
    over = np.maximum(held, 1.0)
    out = {n: v * np.clip(1 - held, 0, 1) for n, v in w.items()}
    out.update({n: v / over for n, v in taken.items()})
    return out
