"""The tools the megacity's props are built with. Run inside Blender (see make.ts).

Everything is in glTF's axes and metres: +y up, +z the front, x = 0 the middle. A wall prop has its
back at z = 0, a floor prop stands on y = 0. A corner carries its colour (linear), how much of the
placer's tint it takes, what it is made of (`Stuff`), how much it shines, and, worked out at the
end, how open it is to the sky and how much of the prop's own lamps falls on it.
"""
import math
from typing import NamedTuple

from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau


class Stuff:
    """What a face is made of: ../../src/parts/megacity/load.ts has the same list."""
    PAINT, METAL, STEEL, WOOD, WOOD_UP, CLOTH, PLASTIC, RUBBER, GLASS, LEAF, PICTURE, STONE = range(12)


class Paint(NamedTuple):
    rgb: tuple
    tint: float = 0.0
    glow: float = 0.0
    stuff: int = Stuff.PAINT


def linear(value):
    v = value / 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def ink(r, g, b, tint=0.0, glow=0.0, stuff=Stuff.PAINT):
    """A paint from sRGB numbers."""
    return Paint((linear(r), linear(g), linear(b)), tint, glow, stuff)


def shade(paint, by, glow=None):
    return paint._replace(rgb=tuple(min(1.0, c * by) for c in paint.rgb),
                          glow=paint.glow if glow is None else glow)


def painted(level=0.9, tint=1.0, stuff=Stuff.PAINT):
    """A face for the placer's paint: light grey that only keeps the dirt."""
    return Paint((level, level, level), tint, 0.0, stuff)


def art(u, v, glow=0.0):
    """A corner of a picture: its place on the sheet (../../src/parts/megacity/prop-art.ts), 0 to 255."""
    return Paint((u / 255, v / 255, 0.0), 0.0, glow, Stuff.PICTURE)


steel = ink(112, 108, 114, stuff=Stuff.METAL)
steel_dark = ink(66, 63, 70, stuff=Stuff.METAL)
steel_light = ink(158, 154, 154, stuff=Stuff.METAL)
chrome = ink(186, 184, 184, stuff=Stuff.STEEL)
chrome_dark = ink(120, 118, 122, stuff=Stuff.STEEL)
copper = ink(172, 112, 82, stuff=Stuff.STEEL)
black = ink(30, 28, 34, stuff=Stuff.PLASTIC)
grey = ink(96, 94, 100, stuff=Stuff.PLASTIC)
rubber = ink(38, 36, 40, stuff=Stuff.RUBBER)
ochre = ink(186, 144, 70)
warm_light = ink(240, 196, 124, glow=0.87)
lamp_light = ink(246, 222, 182, glow=1.0)
# The city's own make: shells of pale or dark composite, thin lines of light.
shell = ink(186, 188, 190, stuff=Stuff.PLASTIC)
graphite = ink(58, 60, 68, stuff=Stuff.PLASTIC)
line_cool = ink(132, 200, 218, glow=0.93)
line_warm = ink(240, 186, 116, glow=0.93)
cool_light = ink(166, 212, 220, glow=0.8)

AXES = "xyz"


def V(p):
    return Vector((float(p[0]), float(p[1]), float(p[2])))


class Mesh:
    def __init__(self):
        self.p, self.n, self.paint, self.tris = [], [], [], []
        # Its own lamps: (place, strength, metres to half of it).
        self.lamps = []
        # Pieces that stand in it many times over: (Mesh, [(x, y, z, turn, lean, size, open)]).
        self.repeats = []

    # ---- corners and faces -------------------------------------------------------------------
    def vert(self, p, n, paint):
        self.p.append(V(p))
        self.n.append(V(n).normalized())
        self.paint.append(paint)
        return len(self.p) - 1

    def tri(self, a, b, c, out=None):
        """Counter-clockwise from outside; with `out`, turned so that it faces that way."""
        pa, pb, pc = self.p[a], self.p[b], self.p[c]
        face = (pb - pa).cross(pc - pa)
        if face.length < 1e-9:
            return
        if out is None:
            out = self.n[a] + self.n[b] + self.n[c]
        if face.dot(V(out)) < 0:
            b, c = c, b
        self.tris.append((a, b, c))

    def quad_i(self, a, b, c, d, out=None):
        self.tri(a, b, c, out)
        self.tri(a, c, d, out)

    def face(self, points, paint, out):
        """A flat polygon (convex), its corners in order, facing `out`."""
        pts = [V(p) for p in points]
        n = Vector((0, 0, 0))
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x),
                         (a.x - b.x) * (a.y + b.y)))
        if n.dot(V(out)) < 0:
            n = -n
        paints = paint if isinstance(paint, list) else [paint] * len(pts)
        ids = [self.vert(p, n, c) for p, c in zip(pts, paints)]
        for i in range(1, len(ids) - 1):
            self.tri(ids[0], ids[i], ids[i + 1], n)
        return ids

    def grid(self, origin, du, dv, nu, nv, paint, out, jitter=None):
        """A flat panel cut into nu x nv pieces; `paint` may be a function of (i, j)."""
        o, du, dv = V(origin), V(du), V(dv)
        n = du.cross(dv)
        if n.dot(V(out)) < 0:
            n = -n
        ids = []
        for j in range(nv + 1):
            row = []
            for i in range(nu + 1):
                c = paint(i, j) if callable(paint) else paint
                row.append(self.vert(o + du * (i / nu) + dv * (j / nv), n, c))
            ids.append(row)
        for j in range(nv):
            for i in range(nu):
                self.quad_i(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i], n)

    # ---- solids ------------------------------------------------------------------------------
    def box(self, lo, hi, paint, skip="", chamfer=0.0, open_="", wear=None, faces=None):
        """A box. `skip`: faces left away, as "-z +y". `open_`: faces whose corners are made (so the
        bevel meets them) but not filled; their corner numbers are answered. `wear`: the paint of
        the bevels. `faces`: paints of single faces."""
        skip, open_ = skip.split(), open_.split()
        faces = faces or {}
        lo, hi = V(lo), V(hi)
        there = {(a, s) for a in range(3) for s in (-1, 1)
                 if f"{'-' if s < 0 else '+'}{AXES[a]}" not in skip}
        corner = {}

        def at(face, signs):
            """The corner of `face` nearest the box's corner `signs`."""
            key = (face, signs)
            if key not in corner:
                a, s = face
                p = [lo[k] if signs[k] < 0 else hi[k] for k in range(3)]
                for k in range(3):
                    if k != a and chamfer and (k, signs[k]) in there:
                        p[k] -= signs[k] * chamfer
                n = [0, 0, 0]
                n[a] = s
                name = f"{'-' if s < 0 else '+'}{AXES[a]}"
                corner[key] = self.vert(p, n, faces.get(name, paint))
            return corner[key]

        opened = {}
        for a, s in sorted(there):
            b, c = [k for k in range(3) if k != a]
            quad = []
            for sb, sc in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                signs = [0, 0, 0]
                signs[a], signs[b], signs[c] = s, sb, sc
                quad.append(at((a, s), tuple(signs)))
            n = [0, 0, 0]
            n[a] = s
            name = f"{'-' if s < 0 else '+'}{AXES[a]}"
            if name in open_:
                opened[name] = quad
            else:
                self.quad_i(*quad, out=n)
        if not chamfer:
            return opened
        worn = {}

        def bevel_vert(i):
            if wear is None:
                return i
            if i not in worn:
                worn[i] = self.vert(self.p[i], self.n[i], wear)
            return worn[i]

        for c in range(3):  # edges running along axis c
            a, b = [k for k in range(3) if k != c]
            for sa in (-1, 1):
                for sb in (-1, 1):
                    if (a, sa) not in there or (b, sb) not in there:
                        continue
                    ids = []
                    for face, sc in (((a, sa), -1), ((a, sa), 1), ((b, sb), 1), ((b, sb), -1)):
                        signs = [0, 0, 0]
                        signs[a], signs[b], signs[c] = sa, sb, sc
                        ids.append(bevel_vert(at(face, tuple(signs))))
                    out = [0, 0, 0]
                    out[a], out[b] = sa, sb
                    self.quad_i(*ids, out=out)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    signs = (sx, sy, sz)
                    if all((k, signs[k]) in there for k in range(3)):
                        ids = [bevel_vert(at((k, signs[k]), signs)) for k in range(3)]
                        self.tri(*ids, out=signs)
        return opened

    def beam(self, a, b, w, h, paint, up=(0, 1, 0), caps=False):
        """A square bar from a to b, w across and h along `up`."""
        a, b = V(a), V(b)
        d = (b - a).normalized()
        u = V(up)
        u = (u - d * u.dot(d))
        if u.length < 1e-6:
            u = Vector((1, 0, 0)) - d * d.x
        u.normalize()
        r = d.cross(u)
        ring = [(r * sx * w / 2 + u * sy * h / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i in range(4):
            p, q = ring[i], ring[(i + 1) % 4]
            self.face([a + p, a + q, b + q, b + p], paint, (p + q))
        if caps:
            self.face([a + p for p in ring], paint, -d)
            self.face([b + p for p in ring], paint, d)

    def tube(self, path, radius, sides, paint, cap0=False, cap1=False, turn=0.0,
             d0=None, d1=None):
        """A round bar along `path`; `radius` and `paint` may be lists, one to each point."""
        pts = [V(p) for p in path]
        count = len(pts)
        radii = radius if isinstance(radius, list) else [radius] * count
        paints = paint if isinstance(paint, list) else [paint] * count
        dirs = []
        for i in range(count):
            d = pts[min(i + 1, count - 1)] - pts[max(i - 1, 0)]
            dirs.append(d.normalized())
        if d0:
            dirs[0] = V(d0)
        if d1:
            dirs[-1] = V(d1)
        ref = Vector((0, 0, 1)) if abs(dirs[0].z) < 0.9 else Vector((0, 1, 0))
        u = (ref - dirs[0] * ref.dot(dirs[0])).normalized()
        rings = []
        for i in range(count):
            u = (u - dirs[i] * u.dot(dirs[i])).normalized()
            v = dirs[i].cross(u)
            ring = []
            for k in range(sides):
                t = TAU * (k + turn) / sides
                n = u * math.cos(t) + v * math.sin(t)
                ring.append(self.vert(pts[i] + n * radii[i], n, paints[i]))
            rings.append(ring)
        for i in range(count - 1):
            for k in range(sides):
                j = (k + 1) % sides
                self.quad_i(rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k])
        for wanted, i, sign in ((cap0, 0, -1), (cap1, count - 1, 1)):
            if wanted:
                self.face([self.p[k] for k in rings[i]], paints[i], dirs[i] * sign)

    def lathe(self, centre, profile, sides, paint, top=None, turn=0.0):
        """Turned about an upright line: `profile` is (radius, y) from the bottom up, hard between
        its pieces. `top`: the paint of a lid at the last radius."""
        c = V(centre)
        angles = [TAU * (k + turn) / sides for k in range(sides)]
        paints = paint if isinstance(paint, list) else [paint] * (len(profile) - 1)
        for (r0, y0), (r1, y1), col in zip(profile, profile[1:], paints):
            slope = Vector((y1 - y0, r0 - r1)).normalized()
            rings = []
            for r, y in ((r0, y0), (r1, y1)):
                rings.append([
                    self.vert(c + Vector((math.cos(t) * r, y, math.sin(t) * r)),
                              (math.cos(t) * slope.x, slope.y, math.sin(t) * slope.x), col)
                    for t in angles
                ])
            for k in range(sides):
                j = (k + 1) % sides
                self.quad_i(rings[0][k], rings[0][j], rings[1][j], rings[1][k])
        if top is not None:
            r, y = profile[-1]
            self.face([c + Vector((math.cos(t) * r, y, math.sin(t) * r)) for t in angles], top,
                      (0, 1, 0))

    def disc(self, centre, radius, sides, paint, normal=(0, 0, 1), inner=0.0, turn=0.0):
        """A flat round (or a ring) facing `normal`."""
        c, n = V(centre), V(normal).normalized()
        u = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
        u = (u - n * u.dot(n)).normalized()
        v = n.cross(u)
        angles = [TAU * (k + turn) / sides for k in range(sides)]
        outer = [c + (u * math.cos(t) + v * math.sin(t)) * radius for t in angles]
        if not inner:
            self.face(outer, paint, n)
            return
        o = [self.vert(p, n, paint) for p in outer]
        i = [self.vert(c + (u * math.cos(t) + v * math.sin(t)) * inner, n, paint) for t in angles]
        for k in range(sides):
            j = (k + 1) % sides
            self.quad_i(o[k], o[j], i[j], i[k], n)

    def slab(self, lo, hi, paint, radius, axis="y", steps=4, edge=0.0, skip="", rows=(), rings=1):
        """A box whose four edges along `axis` are round, its two ends rounded by `edge` in `rings`
        pieces. `skip`: "lo" and "hi" leave an end away, "front" the flat of its +z side. `rows`: where
        along the axis (0 to 1) to cut its sides."""
        lo, hi = V(lo), V(hi)
        a = AXES.index(axis)
        b, c = [k for k in range(3) if k != a]
        mid, half = (lo + hi) / 2, (hi - lo) / 2
        radius = min(radius, half[b] - 1e-4, half[c] - 1e-4)
        outline = []  # (offset b, offset c, normal b, normal c)
        for sb, sc, from_ in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
            for i in range(steps + 1):
                t = (from_ + i / steps) * math.pi / 2
                nb, nc = math.cos(t), math.sin(t)
                outline.append((sb * (half[b] - radius) + nb * radius,
                                sc * (half[c] - radius) + nc * radius, nb, nc))

        def ring(at, inset, lean):
            """`lean`: how far the rounding has turned to the end, -1 to 1."""
            ids = []
            for ob, oc, nb, nc in outline:
                p, n = [0, 0, 0], [0, 0, 0]
                p[a], p[b], p[c] = at, mid[b] + ob - nb * inset, mid[c] + oc - nc * inset
                side = math.cos(lean * math.pi / 2)
                n[a], n[b], n[c] = math.sin(lean * math.pi / 2), nb * side, nc * side
                ids.append(self.vert(p, n, paint))
            return ids

        skips = skip.split()
        cut_lo = 0.0 if "lo" in skips else edge
        cut_hi = 0.0 if "hi" in skips else edge
        first, last = lo[a] + cut_lo, hi[a] - cut_hi
        count = len(outline)

        def join(low, high, sides=False):
            for k in range(count):
                j = (k + 1) % count
                if sides and "front" in skips and outline[k][3] > 0.999 and outline[j][3] > 0.999:
                    continue
                self.quad_i(low[k], low[j], high[j], high[k])

        around = [ring(first + (last - first) * t, 0, 0) for t in (0.0, *rows, 1.0)]
        for low, high in zip(around, around[1:]):
            join(low, high, True)
        for name, at, end, side in (("lo", first, -1, around[0]), ("hi", last, 1, around[-1])):
            if name in skips:
                continue
            cap = side
            if edge:
                for i in range(1, rings + 1):
                    t = i / rings * math.pi / 2
                    after = ring(at + end * edge * math.sin(t), edge * (1 - math.cos(t)), end * i / rings)
                    join(cap, after)
                    cap = after
            else:
                cap = ring(at, 0, end)
            out = [0, 0, 0]
            out[a] = end
            # (From two sides at once: no fan of slivers.)
            i, j = 0, count - 1
            while j - i > 1:
                self.tri(cap[i], cap[i + 1], cap[j], out)
                i += 1
                if j - i > 1:
                    self.tri(cap[i], cap[j - 1], cap[j], out)
                    j -= 1

    def turned(self, centre, profile, sides, paint, axis=(0, 1, 0), smooth=42, turn=0.0, arc=1.0,
               inward=False):
        """Turned about a line through `centre` along `axis`: `profile` is (radius, along) from one end
        to the other, its outside to the right of the way it goes up. Pieces that meet at less than
        `smooth` degrees share their corners. `paint`: one, or one to each piece. `arc`: the share of
        the round."""
        c, way = V(centre), V(axis).normalized()
        u = Vector((1, 0, 0)) if abs(way.x) < 0.9 else Vector((0, 0, 1))
        u = (u - way * u.dot(way)).normalized()
        v = way.cross(u)
        whole = arc >= 1.0
        stops = sides if whole else sides + 1
        angles = [TAU * arc * (k + turn) / sides for k in range(stops)]
        rays = [u * math.cos(t) - v * math.sin(t) for t in angles]
        pieces = len(profile) - 1
        paints = paint if isinstance(paint, list) else [paint] * pieces
        normals = []
        for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
            n = Vector((y1 - y0, r0 - r1))
            normals.append((n.normalized() if n.length > 1e-9 else Vector((1, 0))) * (-1 if inward else 1))
        limit = math.cos(math.radians(smooth))

        def ring(at, n, col):
            r, y = profile[at]
            if r < 1e-6:
                return [self.vert(c + way * y, way * (1 if n.y >= 0 else -1), col)] * stops
            return [self.vert(c + ray * r + way * y, ray * n.x + way * n.y, col) for ray in rays]

        before = None
        for i in range(pieces):
            n = normals[i]
            low = before
            if low is None:
                low = ring(i, n, paints[i])
            joined = i + 1 < pieces and n.dot(normals[i + 1]) >= limit
            top = (n + normals[i + 1]).normalized() if joined else n
            high = ring(i + 1, top, paints[i])
            out = 1 if not inward else -1
            for k in range(stops if whole else stops - 1):
                j = (k + 1) % stops
                middle = rays[k] + rays[j]
                face = (middle.normalized() * n.x + way * n.y)
                self.quad_i(low[k], low[j], high[j], high[k], face)
            if joined and paints[i + 1] == paints[i]:
                before = high
            elif joined:
                before = ring(i + 1, top, paints[i + 1])
            else:
                before = None

    def drawn(self, profile, x0, x1, paint, smooth=35, caps=True):
        """A bar along x with the convex outline `profile`, (y, z) by (y, z) round it. Sides that meet at
        less than `smooth` degrees share their corners."""
        count = len(profile)
        middle = V((0, sum(p[0] for p in profile) / count, sum(p[1] for p in profile) / count))
        normals = []
        for (ya, za), (yb, zb) in zip(profile, profile[1:] + profile[:1]):
            n = V((0, zb - za, ya - yb)).normalized()
            if n.dot(V((0, (ya + yb) / 2, (za + zb) / 2)) - middle) < 0:
                n = -n
            normals.append(n)
        limit = math.cos(math.radians(smooth))
        for i in range(count):
            j = (i + 1) % count
            n = normals[i]
            before, after = normals[i - 1], normals[j]
            na = (n + before).normalized() if n.dot(before) >= limit else n
            nb = (n + after).normalized() if n.dot(after) >= limit else n
            (ya, za), (yb, zb) = profile[i], profile[j]
            ids = [self.vert((x0, ya, za), na, paint), self.vert((x1, ya, za), na, paint),
                   self.vert((x1, yb, zb), nb, paint), self.vert((x0, yb, zb), nb, paint)]
            self.quad_i(*ids, out=n)
        if caps:
            for x, s in ((x0, -1), (x1, 1)):
                self.face([(x, y, z) for y, z in profile], paint, (s, 0, 0))

    def torus(self, centre, radius, thick, around, sides, paint, axis=(0, 0, 1), arc=1.0, turn=0.0):
        """A ring of round bar about `axis`."""
        c, way = V(centre), V(axis).normalized()
        u = Vector((1, 0, 0)) if abs(way.x) < 0.9 else Vector((0, 0, 1))
        u = (u - way * u.dot(way)).normalized()
        v = way.cross(u)
        whole = arc >= 1.0
        stops = around if whole else around + 1
        rings = []
        for i in range(stops):
            t = TAU * (arc * i / around + turn)
            ray = u * math.cos(t) + v * math.sin(t)
            rings.append([self.vert(c + ray * (radius + math.cos(q) * thick) + way * math.sin(q) * thick,
                                    ray * math.cos(q) + way * math.sin(q), paint)
                          for q in (TAU * k / sides for k in range(sides))])
        for i in range(stops if whole else stops - 1):
            j = (i + 1) % stops
            for k in range(sides):
                m = (k + 1) % sides
                self.quad_i(rings[i][k], rings[i][m], rings[j][m], rings[j][k])

    def sheet(self, at, nu, nv, paint, back=None, thick=0.0, out=None):
        """A bent sheet: `at(u, v)` for u and v from 0 to 1 is its place. Seen from both sides when
        `back` is a paint for the other one, `thick` metres behind. `out`: which way its front looks."""
        e = 1e-3

        def normal(u, v):
            a, b = V(at(min(1, u + e), v)) - V(at(max(0, u - e), v)), V(at(u, min(1, v + e))) - V(
                at(u, max(0, v - e)))
            n = a.cross(b)
            return n.normalized() if n.length > 1e-12 else Vector((0, 1, 0))

        flip = 1.0
        if out is not None and normal(0.5, 0.5).dot(V(out)) < 0:
            flip = -1.0
        for sign, col in ((1, paint), (-1, back)):
            if col is None:
                continue
            ids = []
            for j in range(nv + 1):
                row = []
                for i in range(nu + 1):
                    n = normal(i / nu, j / nv) * flip * sign
                    p = V(at(i / nu, j / nv))
                    if sign < 0:
                        p += n * thick
                    row.append(self.vert(p, n, col(i, j) if callable(col) else col))
                ids.append(row)
            for j in range(nv):
                for i in range(nu):
                    self.quad_i(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i])

    def picture(self, corners, rect, glow=0.0, out=(0, 0, 1)):
        """A picture from the sheet on a flat quad: `corners` from its lower left round to the upper
        left, `rect` (left, top, width, height) on the sheet."""
        x, y, w, h = rect
        paints = [art(x, y + h, glow), art(x + w, y + h, glow), art(x + w, y, glow), art(x, y, glow)]
        self.face(corners, paints, out)

    def picture_z(self, x0, x1, y0, y1, z, rect, glow=0.0):
        """A picture facing the front."""
        self.picture([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], rect, glow)

    def wrap(self, centre, radius, y0, y1, sides, rect, glow=0.0, from_=0.0, arc=1.0):
        """A label round an upright cylinder, its middle to the front."""
        c = V(centre)
        x, y, w, h = rect
        low, high = [], []
        for k in range(sides + 1):
            t = from_ + (k / sides - 0.5) * TAU * arc
            n = (math.sin(t), 0, math.cos(t))
            at = x + w * k / sides
            low.append(self.vert(c + Vector((n[0] * radius, y0, n[2] * radius)), n, art(at, y + h, glow)))
            high.append(self.vert(c + Vector((n[0] * radius, y1, n[2] * radius)), n, art(at, y, glow)))
        for k in range(sides):
            self.quad_i(low[k], low[k + 1], high[k + 1], high[k])

    def bolt(self, at, radius, paint=None, axis=(0, 0, 1), high=0.6):
        """A bolt's head, six-sided and rounded."""
        self.turned(at, [(radius, 0.0), (radius, radius * high * 0.6), (radius * 0.6, radius * high),
                         (0.0, radius * high)], 6, paint or steel_light, axis=axis, smooth=60)

    def repeat(self, piece, places):
        """`piece` stands at each of `places` (x, y, z, turn about y, lean, size, how open), kept once in
        the file. It is lit as brightly as the prop's own lamps light the place."""
        self.repeats.append((piece, places))

    def placed(self, start, matrix):
        """Moves and turns all corners made since `start`."""
        turn = matrix.to_3x3()
        for i in range(start, len(self.p)):
            self.p[i] = matrix @ self.p[i]
            self.n[i] = (turn @ self.n[i]).normalized()


def about(centre, axis, angle):
    c = V(centre)
    return Matrix.Translation(c) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-c)


def arc(centre, a, b, steps):
    """Points of a quarter bend about `centre`, from centre + a to centre + b."""
    c, a, b = V(centre), V(a), V(b)
    return [c + a * math.cos(t) + b * math.sin(t)
            for t in (math.pi / 2 * i / steps for i in range(steps + 1))]


def bent(points, radius, steps=4):
    """A path through `points` with its corners made round."""
    pts = [V(p) for p in points]
    out = [pts[0]]
    for before, at, after in zip(pts, pts[1:], pts[2:]):
        a, b = (before - at), (after - at)
        r = min(radius, a.length * 0.49, b.length * 0.49)
        from_, to = at + a.normalized() * r, at + b.normalized() * r
        for i in range(steps + 1):
            t = i / steps
            out.append(from_ * (1 - t) ** 2 + at * 2 * t * (1 - t) + to * t * t)
    out.append(pts[-1])
    return out


# ---- how open each corner is -------------------------------------------------------------------
def directions(count):
    """Cosine-weighted ways over the half ball about +z, the same every time."""
    golden = math.pi * (3 - math.sqrt(5))
    out = []
    for i in range(count):
        r = math.sqrt((i + 0.5) / count)
        t = golden * i
        out.append(Vector((r * math.cos(t), r * math.sin(t), math.sqrt(max(0.0, 1 - r * r)))))
    return out


def openness(mesh, planes, reach, copies=(), rays=56, lowest=0.12):
    """For every corner: 1 open, 0 shut in, and how much of the prop's own lamps falls there. `planes`: "wall" (z = 0) and "floor" (y = 0) shade too.
    `copies`: offsets at which the shape stands again (for pieces laid end to end)."""
    verts, tris = [], []
    for offset in [(0, 0, 0), *copies]:
        base = len(verts)
        verts += [p + Vector(offset) for p in mesh.p]
        tris += [tuple(base + i for i in t) for t in mesh.tris]
    wide = 12.0
    for plane in planes:
        base = len(verts)
        if plane == "wall":
            verts += [Vector((x, y, -0.004)) for x, y in
                      ((-wide, -wide), (wide, -wide), (wide, wide), (-wide, wide))]
        else:
            verts += [Vector((x, -0.004, z)) for x, z in
                      ((-wide, -wide), (-wide, wide), (wide, wide), (wide, -wide))]
        tris += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
    tree = BVHTree.FromPolygons(verts, tris, all_triangles=True)
    ways = directions(rays)
    spots = [[] for _ in mesh.p]
    for a, b, c in mesh.tris:
        pa, pb, pc = mesh.p[a], mesh.p[b], mesh.p[c]
        face = (pb - pa).cross(pc - pa).normalized()
        middle = (pa + pb + pc) / 3
        area = (pb - pa).cross(pc - pa).length
        for i in (a, b, c):
            to = middle - mesh.p[i]
            step = min(0.45, 0.035 / max(to.length, 1e-6))
            spots[i].append((mesh.p[i] + to * step + face * 0.006, face, area))
    result, lit = [], []
    for i, found in enumerate(spots):
        total, weight = 0.0, 0.0
        shine = 0.0
        if mesh.lamps and found:
            for origin, face, area in sorted(found, key=lambda s: -s[2])[:3]:
                here = 0.0
                for lamp, strength, half in mesh.lamps:
                    to = V(lamp) - origin
                    away = to.length
                    facing = max(0.0, (to / away).dot(face if len(found) == 1 else mesh.n[i]))
                    if facing <= 0 or strength / (1 + (away / half) ** 2) < 0.004:
                        continue
                    hit = tree.ray_cast(origin, to / away, away - 0.03)[0]
                    if hit is None:
                        here += strength * facing / (1 + (away / half) ** 2)
                shine += here * area
        near = sum(s[2] for s in sorted(found, key=lambda s: -s[2])[:3])
        lit.append(min(1.0, shine / near) if near else 0.0)
        for origin, face, area in sorted(found, key=lambda s: -s[2])[:3]:
            u = face.orthogonal().normalized()
            v = face.cross(u)
            hidden = 0.0
            for w in ways:
                d = u * w.x + v * w.y + face * w.z
                hit, normal, _, dist = tree.ray_cast(origin, d, reach)
                if hit is not None:
                    back = normal.dot(d) > 0
                    hidden += (1 - (dist / reach) ** 2) * (0.6 if back else 1.0)
            total += (1 - hidden / rays) * area
            weight += area
        value = total / weight if weight else 1.0
        result.append(max(lowest, min(1.0, value)))
    return result, lit


def light_at(mesh, at):
    """How much of its own lamps comes to a place, whatever stands between."""
    return min(1.5, sum(strength / (1 + ((V(lamp) - V(at)).length / half) ** 2)
                        for lamp, strength, half in mesh.lamps))


def dump(mesh, open_, lit, cool=0.0):
    """The shape as plain lists, for make.ts to pack: `look` is what it is made of, how much it shines
    (15 steps), how open it is and how much its own lamps light it (20 steps, which pack better), and
    how cool their light is."""
    look = []
    for paint, o, l in zip(mesh.paint, open_, lit):
        look += [paint.stuff * 16 + round(paint.glow * 15), round(round(o * 20) * 255 / 20),
                 round(round(l * 20) * 255 / 20), round(cool * 255)]
    return {
        "position": [round(v, 5) for p in mesh.p for v in p],
        "normal": [round(v, 4) for n in mesh.n for v in n],
        "color": [round(v * 255) for paint in mesh.paint for v in (*paint.rgb, paint.tint)],
        "look": look,
        "index": [i for t in mesh.tris for i in t],
    }
