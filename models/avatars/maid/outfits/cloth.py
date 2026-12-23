"""What both sets of clothes are cut from: shells by section, sleeves along the arm, stitches,
cables, tartan, straps and boots. Coordinates are the maid's own (source/core.py): x across,
d the depth in the side view (smaller is the front), h the row downwards, 1.6 mm each."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "source"))
import numpy as np
import core
from core import *  # noqa: F403

TAU = 2 * np.pi


# ---- numbers -------------------------------------------------------------------------------
def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x, s):
    return np.exp(-((np.asarray(x, float) / s) ** 2))


def around(a, c, s):
    return bell((np.asarray(a, float) - c + np.pi) % TAU - np.pi, s)


def spow(x, k):
    return np.sign(x) * np.abs(x) ** k


def table(rows):
    """Monotone cubic through a table (core.pchip); takes arrays."""
    rows = np.asarray(rows, float)
    x, y = rows[:, 0], rows[:, 1:]
    h = np.diff(x)
    d = np.diff(y, axis=0) / h[:, None]
    m = np.empty_like(y)
    m[0], m[-1] = d[0], d[-1]
    with np.errstate(divide="ignore", invalid="ignore"):
        m[1:-1] = np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / (d[:-1] + d[1:]), 0)

    def at(q):
        q = np.clip(np.asarray(q, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, q, "right") - 1, 0, len(h) - 1)
        u = ((q - x[i]) / h[i])[..., None]
        k = h[i][..., None]
        w = u * u * (3 - 2 * u)
        v = y[i] + (y[i + 1] - y[i]) * w + k * u * (1 - u) ** 2 * m[i] - k * (1 - u) * u * u * m[i + 1]
        return v[..., 0] if v.shape[-1] == 1 else v
    return at


def linear(c):
    return np.asarray(color(c), float)


def blend(a, b, t):
    a, b = (linear(c) if isinstance(c, str) else np.asarray(c, float) for c in (a, b))
    return a + (b - a) * np.clip(np.asarray(t, float), 0, 1)[..., None]


# ---- surfaces ------------------------------------------------------------------------------
def normals(P, closed):
    """Unit normals of a grid of points, in drawing coordinates."""
    if closed:
        du = np.roll(P, -1, 1) - np.roll(P, 1, 1)
    else:
        du = np.gradient(P, axis=1)
    dv = np.gradient(P, axis=0)
    n = np.cross(du, dv)
    return n / np.maximum(1e-9, np.linalg.norm(n, axis=-1))[..., None]


_tagged = 0


# Below this row the cloth is free to swing.
HIPS = 400.0


def tag(kind):
    """How the rig moves everything made since the last tag."""
    global _tagged
    for o in core.parts[_tagged:]:
        o["rig"] = kind
    _tagged = len(core.parts)


def sheet(name, P, mat, C, closed=True, thick=0.0, out=None, caps=False):
    """A cloth from a grid of points. `out`: a point, or one for each row, that the front faces away
    from. `thick` turns the cloth over at its open edges and gives it an inside."""
    P = np.asarray(P, float)
    r, c, _ = P.shape
    C = np.broadcast_to(np.asarray(C, float), (r, c, 3)).copy()
    N = normals(P, closed)
    ref = P.mean(1, keepdims=True) if out is None else np.asarray(out, float).reshape(-1, 1, 3)
    flip = (N * (P - ref)).sum(-1).mean() < 0
    if flip:
        N = -N
    ids = np.arange(r * c).reshape(r, c)
    nxt = np.roll(ids, -1, 1) if closed else None
    a = ids[:-1] if closed else ids[:-1, :-1]
    b = nxt[:-1] if closed else ids[:-1, 1:]
    d = ids[1:] if closed else ids[1:, :-1]
    e = nxt[1:] if closed else ids[1:, 1:]
    q = np.stack([a, b, e, d], -1).reshape(-1, 4)
    # Three points of a face give its side; make every sheet face outwards.
    w = np.stack([P[..., 0], P[..., 1], -P[..., 2]], -1).reshape(-1, 3)
    wn = np.stack([N[..., 0], N[..., 1], -N[..., 2]], -1).reshape(-1, 3)
    f = np.cross(w[q[:, 1]] - w[q[:, 0]], w[q[:, 3]] - w[q[:, 0]])
    if (f * wn[q[:, 0]]).sum() < 0:
        q = q[:, ::-1]
    # Clamped columns (a slanting edge) leave faces of no size.
    pts = P.reshape(-1, 3)
    size = np.linalg.norm(np.cross(pts[q[:, 2]] - pts[q[:, 0]], pts[q[:, 3]] - pts[q[:, 1]]), axis=1)
    q = q[size > 1e-7]
    near = np.stack([np.abs(pts[q[:, i]] - pts[q[:, (i + 1) % 4]]).max(1) <= 1e-9 for i in range(4)], 1)
    faces_ = list(map(tuple, q[~near.any(1)].tolist()))
    for quad, same in zip(q[near.any(1)], near[near.any(1)]):
        left = tuple(int(i) for i, s in zip(quad, same) if not s)
        if len(left) > 2:
            faces_.append(left)
    verts = pts.tolist()
    cols = C.reshape(-1, 3)
    if caps and not thick:
        ring = [tuple(ids[0]), tuple(ids[-1])]
        faces_ += [ring[0], ring[1][::-1]] if (f * wn[q[:, 0]]).sum() else ring
    lining = None
    if thick:
        lining = (P - N * thick).reshape(-1, 3).tolist()
    return make(name, verts, faces_, mat, colors=cols.tolist(), lining=lining, orient=caps)


def section(row, a, off=0.0):
    """A body section (half width, front, side, back, roundness) at the angle a: 0 is the front,
    a quarter turn her left."""
    w, lo, c, hi, p = np.moveaxis(np.asarray(row, float), -1, 0)
    si, co = np.sin(a), np.cos(a)
    x = (w + off) * spow(si, p)
    r = np.where(co > 0, c - lo, hi - c) + off
    return x, c - r * spow(co, p)


def tube(path, radius, a, tilt=None):
    """Rings along a path. `radius(i, a)` gives (across, deep); a = 0 is the front, a quarter turn
    is away from the body."""
    C = np.asarray(path, float)
    T = np.gradient(C, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    B = np.array([0.0, 1.0, 0.0]) - T * T[:, 1:2]
    B /= np.linalg.norm(B, axis=1)[:, None]
    N = np.cross(B, T)
    N *= np.sign(N[:, :1] + 1e-12)
    rx, rd = radius
    si, co = np.sin(a), np.cos(a)
    return C[:, None] + N[:, None] * (rx * si)[..., None] - B[:, None] * (rd * co)[..., None]


def length(path):
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.asarray(path, float), axis=0), axis=1))]


def even(ctrl, n):
    """A smooth line through the points, n steps of equal length."""
    dense = np.asarray(sample(ctrl, 40), float)
    s = length(dense)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, col) for col in dense.T], -1)


def cord(name, pts, r, mat, tone, closed=False, sides=8, flat=1.0, guide=None):
    o = pipe(name, [tuple(p) for p in np.asarray(pts, float)], r, mat, sides=sides, closed=closed,
             flat=flat, guide=guide, colors=None)
    dye(o, tone)
    return o


def dye(o, tone):
    ca = o.data.color_attributes
    t = ca.get("Tint") or ca.new(name="Tint", type="FLOAT_COLOR", domain="POINT")
    c = np.r_[linear(tone) if isinstance(tone, str) else tone, 1.0]
    t.data.foreach_set("color", np.tile(c.astype("f"), len(o.data.vertices)))
    return o


def stitches(name, pts, mat, tone, r=0.32, on=2.6, off=1.7):
    """A running stitch along a line."""
    pts = np.asarray(pts, float)
    s = length(pts)
    line = Pipes()
    at = 0.4
    while at + on < s[-1]:
        t = np.linspace(at, at + on, 3)
        line.add([tuple(np.interp(v, s, col) for col in pts.T) for v in t], r, sides=5)
        at += on + off
    o = line.finish(name, mat)
    if o:
        dye(o, tone)
    return o


# ---- knitting ------------------------------------------------------------------------------
def cables(turn, v, pitch=13.0):
    """Height (1 = proud) and shade of a cable knit. `turn` counts the repeats around, `v` runs
    along the knitting. In each repeat: a wide plait of stacked leaves, a purl line, a rope."""
    q = (np.asarray(turn, float) + 0.5) % 1 - 0.5
    s = q / 0.29
    dome = np.sqrt(np.clip(1 - s * s, 0, 1))
    phase = v / pitch + 0.86 * np.abs(s)
    leaf = np.abs(np.cos(np.pi * phase)) ** 0.75
    split = bell(s, 0.075)
    plait = dome**0.6 * (0.30 + 0.70 * leaf) - 0.33 * split * dome
    dark = dome**0.35 * (bell(np.cos(np.pi * phase), 0.34) * 0.92 + 0.5 * split) + 0.32 * bell(np.abs(s) - 1, 0.12)
    r = (0.5 - np.abs(q)) * np.sign(q) / 0.125
    dome2 = np.sqrt(np.clip(1 - r * r, 0, 1))
    phase2 = v / (pitch * 1.06) + 0.62 * r
    twist = np.abs(np.cos(np.pi * phase2)) ** 0.62
    rope = dome2**0.6 * (0.25 + 0.6 * twist)
    dark2 = dome2**0.35 * bell(np.cos(np.pi * phase2), 0.36) * 0.8 + 0.3 * bell(np.abs(r) - 1, 0.2)
    inside = np.abs(s) < 1
    height = np.where(inside, plait, np.where(np.abs(r) < 1, rope, 0))
    purl = bell(np.abs(q) - 0.332, 0.018)
    shade = np.where(inside, dark, np.where(np.abs(r) < 1, dark2, 0.42)) + 0.35 * purl
    return height - 0.22 * purl, np.clip(shade, 0, 1)


def along_cables(turn, pitch=13.0):
    """How far to slide the grid down at each turn, so that its lines run along the stitches."""
    q = (np.asarray(turn, float) + 0.5) % 1
    return np.interp(q, [0, .125, .21, .5, .79, .875, 1],
                     np.array([0, .657, -.86, 0, -.86, -.657, 0]) * pitch)


def ribs(turn, depth=1.0):
    """Two-by-two ribbing: height and shade."""
    w = np.cos(TAU * np.asarray(turn, float))
    return depth * np.sign(w) * np.abs(w) ** 0.6, np.clip(0.5 - 0.62 * w, 0, 1)


# ---- tartan --------------------------------------------------------------------------------
class Tartan:
    """Stripes with hard edges: the grid has two lines at each change of colour."""

    def __init__(self, sett):
        """sett: (width, colour) in turn; the widths add up to the repeat."""
        w = np.array([s[0] for s in sett], float)
        self.repeat = w.sum()
        self.edges = np.r_[0, np.cumsum(w)] / self.repeat
        self.tones = np.array([linear(s[1]) for s in sett])

    def lines(self, a, b, step):
        """Grid lines from a to b (in repeats), none further apart than `step`."""
        marks = []
        for k in range(int(np.floor(a)) - 1, int(np.ceil(b)) + 1):
            for i in range(len(self.tones)):
                lo, hi = k + self.edges[i], k + self.edges[i + 1]
                n = max(1, int(np.ceil((hi - lo) / step)))
                marks.append(np.linspace(lo + 5e-4, hi - 5e-4, n + 1))
        m = np.concatenate(marks)
        m = m[(m > a + 1e-6) & (m < b - 1e-6)]
        return np.r_[a, m, b]

    def __call__(self, t):
        i = np.searchsorted(self.edges, np.mod(t, 1.0), "right") - 1
        return self.tones[np.clip(i, 0, len(self.tones) - 1)]


# ---- things sewn on a surface ---------------------------------------------------------------
def frame_on(surface, a, h, eps=0.02):
    """Point, direction across, direction down and outward normal of a surface(a, h)."""
    p = np.asarray(surface(a, h), float)
    u = np.asarray(surface(a + eps, h), float) - np.asarray(surface(a - eps, h), float)
    v = np.asarray(surface(a, h + 1), float) - np.asarray(surface(a, h - 1), float)
    u /= np.linalg.norm(u)
    v -= u * (u @ v)
    v /= np.linalg.norm(v)
    n = np.cross(u, v)
    if n @ (p - np.array([0, 750.0, p[2]])) < 0:
        n = -n
    return p, u, v, n


def slab(name, outline, place_, mat, tone, height, edge="18", dome=0.0, rim=0.6, rings=5):
    """A rounded plate: an outline (x, y) laid by place_(x, y, up) with a soft edge."""
    o = np.asarray(outline, float)
    c = o.mean(0)
    rows, cols = [], []
    prof_ = [(1.0, 0.0), (1.0, height - rim), (0.985, height - rim * 0.35), (0.95, height)]
    prof_ += [(k, height + dome * (1 - k * k)) for k in np.linspace(0.82, 0.06, rings)]
    for k, up in prof_:
        q = c + (o - c) * k
        rows.append([place_(x, y, up) for x, y in q])
        shade = 0.55 * (k > 0.93) + 0.12 * (1 - k)
        cols.append(np.tile(blend(tone, edge, np.array([shade * 0.5]))[0], (len(o), 1)))
    P, C = np.array(rows, float), np.array(cols)
    r, n, _ = P.shape
    f = faces(r, n, True, False)
    f.append(tuple(range((r - 1) * n, r * n)))
    ob = make(name, P.reshape(-1, 3).tolist(), f, mat, colors=C.reshape(-1, 3).tolist(), orient=True)
    return ob


def rounded(x0, y0, x1, y1, r, n=6):
    return rounded_rect(x0, y0, x1, y1, r, n)


# ---- the leg and the foot --------------------------------------------------------------------
import legs  # noqa: E402  the maid's own leg
import shoes  # noqa: E402  and the outline of her sole


SOLE = table([(q, *shoes.solepath(q)) for q in range(0, 181, 3)])


def hosiery(name, mat, light, dark):
    """Her stockings in another colour."""
    before = len(core.parts)
    for s in (1, -1):
        legs.hose(s)
    for o in core.parts[before:]:
        o.name = name + o.name[-2:]
        t = o.data.color_attributes["Tint"]
        c = np.empty(len(o.data.vertices) * 4, "f")
        t.data.foreach_get("color", c)
        c = c.reshape(-1, 4)
        old = c[:, :3].mean(1)
        k = np.clip((old - old.min()) / (np.ptp(old) + 1e-9), 0, 1)
        c[:, :3] = blend(dark, light, k)
        t.data.foreach_set("color", c.ravel())
        o.data.materials.clear()
        o.data.materials.append(core.mats[mat])
        for m in list(o.modifiers):
            m.levels = m.render_levels = 0


class Boot:
    """A boot around her foot. t runs from the toe (0) round the outside (+) or inside (-) to the
    heel (180 degrees); v from the top of the ankle (0) to the welt (1); above it the shaft."""

    def __init__(self, s, top, shaft, ankle=952.0, room=3.2, toe=1.0, sole=1003.0):
        self.s, self.top, self.shaft, self.ankle = s, top, table(shaft), ankle
        self.room, self.toe, self.sole = room, toe, sole

    def outline(self, t, off=0.0):
        """The edge of the sole."""
        u = np.abs(t)
        w, d = np.moveaxis(SOLE(np.degrees(u)), -1, 0)
        mid = np.vectorize(shoes.mid)(d, self.s)
        k = np.sign(np.where(t == 0, 1, t))
        grow = self.room + off
        dd = d - grow * np.cos(u) * (1 + 0.15 * (np.cos(u) > 0))
        return self.s * (mid + k * (w + grow * np.sin(u))), dd

    def ring(self, t, h, off=0.0):
        """A section of the shaft."""
        c, w, lo, dc, hi = np.moveaxis(np.asarray(self.shaft(h), float), -1, 0)
        co, si = np.cos(t), np.sin(t)
        r = np.where(co > 0, dc - lo, hi - dc) + off
        return self.s * (c + (w + off) * si), dc - r * co

    def at(self, t, v, off=0.0):
        """v < 0 is the shaft, -1 its top."""
        t, v = np.broadcast_arrays(np.asarray(t, float), np.asarray(v, float))
        u = np.abs(t)
        front, back = smooth(1.45, 0.25, u), smooth(1.9, 2.8, u)
        h0 = self.ankle + 7 * front - 2 * back
        hs = h0 + (self.top - h0) * np.clip(-v, 0, 1)
        x0, d0 = self.ring(t, hs, off)
        x1, d1 = self.outline(t, off - 1.0)
        w = np.clip(v, 0, 1)
        k = np.sin(np.pi * w)
        # Over the toes the leather first runs forwards, then turns down round the cap.
        h = h0 + (self.sole - h0) * w ** (1 + 0.55 * self.toe * front)
        turn = w + (np.sin(np.pi / 2 * w) - w) * (0.2 + 0.62 * front)
        d = d0 + (d1 - d0) * turn
        x = x0 + (x1 - x0) * w ** (1 - 0.2 * (1 - front) * (1 - back))
        d = d + 1.5 * k * back - 1.2 * self.toe * k * front
        h = h - 2.2 * self.toe * bell(w - 0.74, 0.2) * front
        x = x + self.s * np.sign(np.sin(t)) * 2.0 * k * (1 - back) * (1 - 0.55 * front) * np.abs(np.sin(t))
        # An offset also lifts what lies flat over the toes.
        h = h - off * 0.75 * front * np.clip(v, 0, 1) ** 0.5 * (1 - smooth(0.75, 1, w))
        return np.stack([np.where(v < 0, x0, x), np.where(v < 0, d0, d), np.where(v < 0, hs, h)], -1)

    def skin(self, t, v, off=0.0):
        """The leather itself, with its folds: what is sewn on follows them."""
        t, v = np.broadcast_arrays(np.asarray(t, float), np.asarray(v, float))
        return self.at(t, v, off - self.creases(t, v)[0])

    def upper(self, name, mat, paint, n=112):
        t = np.linspace(-np.pi, np.pi, n, endpoint=False)
        v = np.r_[np.linspace(-1, -0.03, 34), np.linspace(0, 1, 46)]
        T, V = np.meshgrid(t, v)
        crease = self.creases(T, V)
        P = self.at(T, V, -crease[0])
        c = np.stack([P[..., 0].mean(1), P[..., 1].mean(1), P[..., 2].mean(1) + 0 * v], -1)
        return sheet(name + suffix(self.s), P, mat, paint(T, V, crease[1]), thick=1.6, out=c)

    def creases(self, t, v):
        """Folds at the ankle."""
        depth, shade = 0 * t, 0 * t
        for v0, lean, w, amp, a0, reach in [
            (-0.05, 0.10, 0.045, 1.5, 0.0, 1.1), (0.14, -0.05, 0.05, 1.3, 0.0, 0.85),
            (-0.22, 0.12, 0.05, 1.0, 2.6, 1.0), (0.02, -0.12, 0.05, 1.1, 2.9, 1.1),
            (0.33, 0.04, 0.05, 0.8, 0.0, 0.6)]:
            k = bell(v - v0 - lean * np.cos(t * 1.7), w) * around(np.abs(t), a0, reach)
            depth = depth + amp * k
            shade = shade + 0.75 * k
        return depth, np.clip(shade, 0, 1)

    def soleplate(self, name, mat, tone, edge, top=None, lugs=0, heel=742.0, off=1.4):
        """Welt, tread and heel. It touches the floor where her own shoe does."""
        top = self.sole - 1.2 if top is None else top
        n = 180
        t = np.linspace(-np.pi, np.pi, n, endpoint=False)
        x, d = self.outline(t, off)
        c = np.array([self.s * 39.5, 730.0])

        def rise_(d_):
            """A little spring under the toes, as in her own shoes, and the arch before the heel."""
            spring = 6.5 * smooth(697.0, 658.0, d_) ** 1.3
            return spring, 4.6 * smooth(712, 724, d_) * smooth(heel + 1.5, heel - 1.5, d_)
        spring, waist = rise_(d)
        notch = np.zeros(n)
        if lugs:
            run = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(d)))]
            notch = 2.6 * (np.abs((run / lugs) % 1 - 0.5) < 0.17) * (waist < 0.4)
        rows, cols = [], []
        for k, lvl, dark in [(0.965, 0.0, 0.3), (1.0, 0.10, 0.0), (1.0, 0.46, 0.1), (0.988, 0.52, 0.8),
                             (1.0, 0.58, 0.15), (1.0, 0.93, 0.25), (0.985, 1.0, 0.5)]:
            low = 1016.0 - spring - waist - (notch if lvl > 0.55 else 0)
            start = top - 0.55 * spring
            kk = k - (0.018 * (notch > 0) if lvl > 0.55 else 0)
            rows.append(np.stack([c[0] + (x - c[0]) * kk, c[1] + (d - c[1]) * kk, start + (low - start) * lvl], -1))
            cols.append(np.tile(blend(tone, edge, np.array([dark]))[0], (n, 1)))
        for k in (0.92, 0.84, 0.74, 0.62, 0.48, 0.34, 0.2, 0.05):
            dk = c[1] + (d - c[1]) * k
            up, arch = rise_(dk)
            rows.append(np.stack([c[0] + (x - c[0]) * k, dk, 1015.7 - up - arch], -1))
            cols.append(np.tile(linear(edge), (n, 1)))
        P = np.array(rows)
        f = faces(len(rows), n, True, False)
        f.append(tuple(range((len(rows) - 1) * n, len(rows) * n)))
        f.append(tuple(range(n))[::-1])
        return make(name + suffix(self.s), P.reshape(-1, 3).tolist(), f, mat,
                    colors=np.array(cols).reshape(-1, 3).tolist(), orient=True)


def buckle(name, at, size, metal, tone, dark, width=None):
    """A frame with its bar and pin; at(x, y, up) lays it on the strap."""
    w, h = size
    cord(name + " frame", [at(x, y, 1.5) for x, y in rounded(-w, -h, w, h, min(w, h) * 0.34, 6)],
         1.15, metal, tone, closed=True, sides=10)
    cord(name + " bar", [at(-0.12 * w, y, 0.7) for y in np.linspace(-h, h, 9)], 0.7, metal, dark)
    cord(name + " pin", [at(x, 0.0, u) for x, u in [(-0.12 * w, 1.6), (0.25 * w, 2.4), (0.7 * w, 2.5), (1.06 * w, 2.2)]],
         0.75, metal, tone)
