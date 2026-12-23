"""The tools the megacity's props are built with. Run inside Blender (see make.ts).

Everything is in glTF's axes and metres: +y up, +z the front, x = 0 the middle. A wall prop has its
back at z = 0, a floor prop stands on y = 0. A corner carries its colour (linear), how much of the
placer's tint it takes, how much it shines, and (worked out at the end) how open it is to the sky.
"""
import math
from typing import NamedTuple

from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree


class Paint(NamedTuple):
    rgb: tuple
    tint: float = 0.0
    glow: float = 0.0


def linear(value):
    v = value / 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def ink(r, g, b, tint=0.0, glow=0.0):
    """A paint from sRGB numbers."""
    return Paint((linear(r), linear(g), linear(b)), tint, glow)


def shade(paint, by, glow=None):
    return Paint(tuple(min(1.0, c * by) for c in paint.rgb), paint.tint,
                 paint.glow if glow is None else glow)


def painted(level=0.9, tint=1.0):
    """A face for the placer's paint: light grey that only keeps the dirt."""
    return Paint((level, level, level), tint, 0.0)


steel = ink(92, 88, 94)
steel_dark = ink(58, 55, 62)
steel_light = ink(138, 134, 134)
black = ink(30, 28, 34)
rubber = ink(42, 40, 44)
rust = ink(128, 84, 62)
ochre = ink(178, 142, 76)
brick = ink(136, 68, 62)
teal = ink(84, 124, 126)
plum = ink(132, 90, 124)
sage = ink(108, 122, 96)
cream = ink(178, 170, 156)
warm_light = ink(236, 188, 116, glow=0.85)
lamp_light = ink(244, 218, 176, glow=1.0)
cool_light = ink(150, 204, 214, glow=0.8)

AXES = "xyz"


def V(p):
    return Vector((float(p[0]), float(p[1]), float(p[2])))


class Mesh:
    def __init__(self):
        self.p, self.n, self.paint, self.tris = [], [], [], []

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
                t = math.tau * (k + turn) / sides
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
        angles = [math.tau * (k + turn) / sides for k in range(sides)]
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
        angles = [math.tau * (k + turn) / sides for k in range(sides)]
        outer = [c + (u * math.cos(t) + v * math.sin(t)) * radius for t in angles]
        if not inner:
            self.face(outer, paint, n)
            return
        o = [self.vert(p, n, paint) for p in outer]
        i = [self.vert(c + (u * math.cos(t) + v * math.sin(t)) * inner, n, paint) for t in angles]
        for k in range(sides):
            j = (k + 1) % sides
            self.quad_i(o[k], o[j], i[j], i[k], n)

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


def drip(mesh, x, y, z, length, width, under):
    """A run of rust on a face towards +z at `z`, fading into the paint `under` it."""
    head = Paint(mix(rust.rgb, under.rgb, 0.08), under.tint * 0.06, 0.0)
    out = (0, 0, 1)
    z += 0.003
    mesh.face([(x - width / 2, y, z), (x + width / 2, y, z), (x + width * 0.12, y - length, z)],
              [head, head, under], out)


# ---- weathering ------------------------------------------------------------------------------
def smooth(edge0, edge1, x):
    t = min(1.0, max(0.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def weathered(mesh, grime=0.0, grime_height=0.5, blotch=0.12, streaks=(), top_rust=0.0,
              period=None):
    """Colours after use: dirt from below, broad blotches, rust on what faces up and runs of it down.
    `streaks`: (x, y of its top, z, length, half width, strength). Nothing that shines is touched."""
    colours = []
    for p, n, paint in zip(mesh.p, mesh.n, mesh.paint):
        rgb = paint.rgb
        if paint.glow == 0:
            at = p.copy()
            if period:
                axis, length = period
                # (The same at both ends, so copies laid end to end show no seam.)
                t = math.tau * at[axis] / length
                at = at.copy()
                at[axis] = math.sin(t) * length / math.tau
                if axis == 1:
                    at.x += math.cos(t) * length / math.tau * 0.7
                else:
                    at.y += math.cos(t) * length / math.tau * 0.7
            wave = noise.noise(at * 2.3)
            rgb = tuple(c * (1 - blotch * max(0.0, wave + 0.25)) for c in rgb)
            if grime:
                k = grime * (1 - smooth(0.0, grime_height, p.y))
                rgb = mix(rgb, tuple(c * 0.55 for c in (rgb[0], rgb[1] * 0.93, rgb[2] * 0.86)), k)
            if top_rust and n.y > 0.7:
                k = top_rust * smooth(-0.15, 0.35, noise.noise(at * 4.1 + Vector((7, 3, 1))))
                rgb = mix(rgb, rust.rgb, k)
            for x, y, z, length, half, strength in streaks:
                if abs(p.z - z) < 0.06 and y - length - 0.01 <= p.y <= y + 0.01:
                    k = max(0.0, 1 - abs(p.x - x) / half) * (1 - 0.7 * (y - p.y) / length)
                    rgb = mix(rgb, rust.rgb, strength * max(0.0, k))
        colours.append(tuple(min(1.0, max(0.0, c)) for c in rgb))
    return colours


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


def openness(mesh, planes, reach, copies=(), rays=64, lowest=0.16):
    """For every corner: 1 open, 0 shut in. `planes`: "wall" (z = 0) and "floor" (y = 0) shade too.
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
    result = []
    for i, found in enumerate(spots):
        total, weight = 0.0, 0.0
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
    return result


def dump(mesh, colours, open_):
    """The shape as plain lists, for make.ts to pack. Openness in 31 steps packs much better."""
    return {
        "position": [round(v, 5) for p in mesh.p for v in p],
        "normal": [round(v, 4) for n in mesh.n for v in n],
        "color": [v for c, paint in zip(colours, mesh.paint) for v in (*c, paint.tint)],
        "uv": [v for paint, o in zip(mesh.paint, open_)
               for v in (paint.glow, round(o * 31) / 31)],
        "index": [i for t in mesh.tris for i in t],
    }
