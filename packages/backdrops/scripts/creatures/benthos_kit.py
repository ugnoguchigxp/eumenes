"""海底の小さな物（動物とクジラの骨）の部品箱。頂点の色だけで描く。

格子に当てはまらない形（脚、殻、骨、ひれ状の帯）を、頂点と面をそのまま並べて作る。
部品ごとに頂点が分かれるので、部品の境目は角が立つ。仕上げ（陰の焼き込み、骨、書き出し）は
共用の pieces.Sheet.finish をそのまま使う（編む所 _weave だけを差し替える）。
"""
import math
import numpy as np
from lib import *
from rig import *
from pieces import Sheet


def V(*a):
    return np.array(a, float)


def norm(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rgb(r, g, b):
    return np.array((r, g, b), float)


def mottled(c, P, amount=0.12, freq=9.0, seed=3):
    """The colour with cloudy lighter and darker patches."""
    c = np.broadcast_to(np.asarray(c, float), (len(P), 3))
    return np.clip(c * (1 + amount * fbm(np.asarray(P, float) * freq, seed, 3))[:, None], 0, 1)


class Parts(Sheet):
    def __init__(self, rough=0.8, double=False):
        super().__init__(None, rough=rough, double=double)

    def part(self, verts, faces, colour, weight=None):
        """colour: (3,) / (n, 3) / f(P). weight: a bone's name, {bone: (n,)} or f(P)."""
        verts = np.asarray(verts, float)
        c = colour(verts) if callable(colour) else np.broadcast_to(np.asarray(colour, float), (len(verts), 3))
        w = weight(verts) if callable(weight) else weight
        if isinstance(w, str):
            w = {w: np.ones(len(verts))}
        self.pieces.append((verts, [tuple(f) for f in faces], np.clip(c, 0, 1), w or {}))
        return verts

    def count(self):
        return sum(len(p[0]) for p in self.pieces)

    def _weave(self, far):
        self.data = {}
        verts, faces, colours, held, at = [], [], [], [], 0
        for v, f, c, w in self.pieces:
            verts.append(v); colours.append(c); held.append((len(v), w))
            faces += [tuple(i + at for i in face) for face in f]
            at += len(v)
        uvs = np.zeros((sum(len(f) for f in faces), 2))
        return np.concatenate(verts), faces, uvs, np.concatenate(colours), held


def loft(rings, closed=True, orient=True, flip=False):
    """rings: each (k, 3), or one point (3,); neighbours are stitched. Returns (verts, faces).
    orient: turn the faces outward by the enclosed volume."""
    verts, rows = [], []
    for r in rings:
        r = np.atleast_2d(np.asarray(r, float))
        rows.append(list(range(len(verts), len(verts) + len(r))))
        verts.extend(r)
    verts = np.array(verts)
    faces = []
    for a, b in zip(rows, rows[1:]):
        n = max(len(a), len(b))
        for j in range(n if closed else n - 1):
            k = (j + 1) % n
            if len(a) == 1:
                faces.append((a[0], b[k], b[j]))
            elif len(b) == 1:
                faces.append((a[j], a[k], b[0]))
            else:
                faces.append((a[j], a[k], b[k], b[j]))
    if orient:
        mid = verts.mean(axis=0); vol = 0.0
        for f in faces:
            q = verts[list(f)] - mid
            for t in range(1, len(f) - 1):
                vol += np.dot(q[0], np.cross(q[t], q[t + 1]))
        if vol < 0:
            faces = [tuple(reversed(f)) for f in faces]
    if flip:
        faces = [tuple(reversed(f)) for f in faces]
    return verts, faces


def frames(path, up=(0, 0, 1)):
    """Along a path: direction, side and top at every point, carried along without twisting."""
    path = np.asarray(path, float)
    d = np.zeros_like(path)
    d[1:-1] = norm(path[2:] - path[:-2]); d[0] = norm(path[1] - path[0]); d[-1] = norm(path[-1] - path[-2])
    side = np.zeros_like(path)
    s = np.cross(np.asarray(up, float), d[0])
    if np.linalg.norm(s) < 1e-3:
        s = np.cross((1.0, 0, 0), d[0])
    for i in range(len(path)):
        s = s - d[i] * np.dot(s, d[i])
        s = norm(s)
        side[i] = s
    return d, side, np.cross(d, side)


def rings_along(path, radii, sides, spin=0.0, up=(0, 0, 1)):
    """A list of rings round a path, for loft. A radius of 0 makes a point. radii: per point r or (side, top)."""
    path = np.asarray(path, float)
    _, side, top = frames(path, up)
    out = []
    for i, p in enumerate(path):
        r = radii[i]
        ry, rz = r if isinstance(r, (tuple, list)) else (r, r)
        if ry == 0 and rz == 0:
            out.append(p[None, :])
            continue
        a = 2 * np.pi * np.arange(sides) / sides + spin
        out.append(p + side[i] * (np.cos(a) * ry)[:, None] + top[i] * (np.sin(a) * rz)[:, None])
    return out


def ring_colours(rings, per_ring):
    """One colour (or one per corner) for each ring -> (n, 3) in loft's order."""
    out = []
    for r, c in zip(rings, per_ring):
        c = np.asarray(c, float)
        out.append(np.broadcast_to(c, (len(r), 3)))
    return np.concatenate(out)


def bezier(points, n):
    """n points along the Bezier curve with these control points."""
    pts = np.asarray(points, float)
    t = np.linspace(0, 1, n)
    out = np.zeros((n, pts.shape[1]))
    m = len(pts) - 1
    for i, p in enumerate(pts):
        out += math.comb(m, i) * ((1 - t) ** (m - i) * t ** i)[:, None] * p
    return out


def chain_weights(values, bones, stops, soft=0.5, root=None, root_to=0.0):
    """Weights of a chain for points lying at `values` along it. root: a bone that holds the first part,
    fading out by `root_to`."""
    w = dict(zip(bones, share(values, stops, soft)))
    if root:
        k = smooth(0.0, root_to, values)
        w[bones[0]] = w[bones[0]] * k
        w[root] = w.get(root, 0) + 1 - k
    return w


def size_report(parts):
    P = np.concatenate([p[0] for p in parts.pieces])
    lo, hi = P.min(axis=0), P.max(axis=0)
    log("parts", parts.count(), "size", np.round(hi - lo, 3).tolist(), "low", np.round(lo, 3).tolist(), "high", np.round(hi, 3).tolist())


def fit(parts, size=1.0, floor=True, centre=False):
    """Scales everything so that the greatest of width and height is `size`, feet at z = 0.
    Returns (scale, shift) so that bones can be placed the same way: at' = at * scale + shift."""
    P = np.concatenate([p[0] for p in parts.pieces])
    lo, hi = P.min(axis=0), P.max(axis=0)
    k = size / float((hi - lo).max())
    shift = V(0, 0, -lo[2] * k if floor else 0)
    if centre:
        shift[:2] = -(lo[:2] + hi[:2]) / 2 * k
    parts.pieces = [(v * k + shift, f, c, w) for v, f, c, w in parts.pieces]
    size_report(parts)
    return k, shift
