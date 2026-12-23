"""式で面を作る組み立て（腕、触手、膜、板、殻）。上限の頂点数でじかに編み、絵は同じ式から計算して描く。

  s = Sheet((256, 256))
  s.add(surface, nu, nv, rect, weights, colour, height, far=(nu, nv))
surface(u, v) -> (n, 3)：u は長さ方向 0..1、v は周り（closed）か幅 0..1。端の輪が1点に集まれば、そこで閉じる。
rect：絵の中の場所 (x0, y0, x1, y1) 0..1。u が横、v が縦。同じ rect を何度使ってもよい（2度目からは paint=False）。
colour(P, u, v) -> (n, 3) 目に見える色 0..1。height(P, u, v) -> 細かい凹凸の高さ（面の外向き、体長を1として）。
weights(P, u, v) -> {骨の名前: 重み}。骨が1本だけなら名前でもよい。
far：遠い形での編み目 (nu, nv)。nu は輪の数か、輪の場所の並び。None なら遠い形には入れない。
Sheet(None) にすると絵を使わず、頂点の色だけになる（海底の小さな物）。
Sheet(None, blend=True) は透ける物（クラゲ）で、colour は4列目に濃さ（0 透明 .. 1）を返す。
data={"_ALONG": 関数か数}：頂点ごとの数を GLB に残す（名前は _ と大文字）。使う名前は全部の部品で同じにそろえる。
"""
import numpy as np
import bpy
from lib import *
import rig as rigging
from finish import skin, write, written

def round_piece(axis, radius, around=lambda u, v: 1.0, up=(0, 0, 1), spin=0.0):
    """A tube: axis(u) -> (n, 3) its middle line, radius(u) -> thickness (or (across, up) pair),
    around(u, v) a factor round it. `up` keeps the cross-section from twisting."""
    up = np.asarray(up, float)
    def surface(u, v):
        u = np.asarray(u, float); v = np.asarray(v, float)
        e = 1e-3
        d = axis(np.clip(u + e, 0, 1)) - axis(np.clip(u - e, 0, 1))
        d = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-12)
        side = np.cross(np.broadcast_to(up, d.shape), d)
        side = side / np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-12)
        top = np.cross(d, side)
        r = radius(u)
        ry, rz = r if isinstance(r, tuple) else (r, r)
        a = 2 * np.pi * v + spin
        k = around(u, v)
        return axis(u) + side * (np.cos(a) * ry * k)[:, None] + top * (np.sin(a) * rz * k)[:, None]
    return surface

class Sheet:
    def __init__(self, size=(256, 256), normal_size=None, rough=0.55, double=False, normal=True, glow=False, alpha=False, blend=False):
        self.size = size; self.normal_size = normal_size or size
        self.rough, self.double, self.normal, self.glow, self.alpha = rough, double, normal, glow, alpha
        self.blend = blend
        self.pieces = []

    def add(self, surface, nu, nv, rect=None, weights=None, colour=None, height=None, far=None, closed=True,
            us=None, vs=None, paint=True, flip=False, glow=None, alpha=None, cap=(False, False), only_far=False, data=None, mirror=False):
        """us / vs: where the rings and the lines along the piece sit (0..1), if not even.
        mirror: a closed piece whose two halves share one picture (v 0..0.5 fills the rect's height), so no seam.
        cap: close the first / last ring with a flat fan. flip: turn the faces the other way (open pieces)."""
        self.pieces.append(dict(surface=surface, nu=nu, nv=nv, rect=rect, weights=weights, colour=colour, height=height, far=far,
                                closed=closed, us=us, vs=vs, paint=paint, flip=flip, glow=glow, alpha=alpha, cap=cap, only_far=only_far, data=data or {}, mirror=mirror))

    # ---------- weaving ----------
    def _weave(self, far):
        verts, faces, uvs, colours, held = [], [], [], [], []
        self.data = {n: [] for k in self.pieces for n in k["data"]}
        for k in self.pieces:
            if far:
                if not k["far"]:
                    continue
                nu, nv = k["far"]
                if not np.isscalar(nu):
                    us = np.asarray(nu, float); nu = len(us)
                else:
                    us = np.linspace(0, 1, nu) if k["us"] is None else np.interp(np.linspace(0, 1, nu), np.linspace(0, 1, len(k["us"])), k["us"])
                vs = None
            else:
                if k["only_far"]:
                    continue
                nu, nv = k["nu"], k["nv"]
                us = np.linspace(0, 1, nu) if k["us"] is None else np.asarray(k["us"], float); nu = len(us)
                vs = k["vs"]
            closed = k["closed"]
            columns = np.linspace(0, 1, nv + 1)[:-1] if closed else (np.linspace(0, 1, nv) if vs is None else np.asarray(vs, float))
            nv = len(columns)
            U, V = np.meshgrid(us, columns, indexing="ij")
            P = k["surface"](U.ravel(), V.ravel()).reshape(nu, nv, 3)
            x0, y0, x1, y1 = k["rect"] or (0, 0, 1, 1)
            fold = (lambda v: 1 - abs(1 - 2 * v)) if k["mirror"] else (lambda v: v)
            place = lambda u, v: (x0 + (x1 - x0) * u, y0 + (y1 - y0) * fold(v))
            index = np.zeros((nu, nv), int); own_u, own_v, own_p = [], [], []
            def put(p, u, v):
                own_p.append(p); own_u.append(u); own_v.append(v)
                return len(verts) + len(own_p) - 1
            point = [np.ptp(P[i], axis=0).max() < 1e-6 for i in range(nu)]
            for i in range(nu):
                if point[i]:
                    index[i, :] = put(P[i, 0], us[i], 0.5)
                else:
                    for j in range(nv):
                        index[i, j] = put(P[i, j], us[i], columns[j])
            mine, mine_uv = [], []
            def face(corners):
                mine.append(tuple(c[0] for c in corners)); mine_uv.append([place(c[1], c[2]) for c in corners])
            for i in range(nu - 1):
                for j in range(nv if closed else nv - 1):
                    j2 = (j + 1) % nv
                    v0, v1 = columns[j], (columns[j2] if j2 > j else 1.0)
                    a, b, c, d = (index[i, j], us[i], v0), (index[i + 1, j], us[i + 1], v0), (index[i + 1, j2], us[i + 1], v1), (index[i, j2], us[i], v1)
                    if point[i]:
                        face([(a[0], a[1], (v0 + v1) / 2), b, c])
                    elif point[i + 1]:
                        face([a, (b[0], b[1], (v0 + v1) / 2), d])
                    else:
                        face([a, b, c, d])
            for end, want in enumerate(k["cap"]):
                i = 0 if end == 0 else nu - 1
                if want and not point[i]:
                    m = put(P[i].mean(axis=0), us[i], 0.5)
                    for j in range(nv):
                        j2 = (j + 1) % nv
                        v0, v1 = columns[j], (columns[j2] if j2 > j else 1.0)
                        a, b = (index[i, j], us[i], v0), (index[i, j2], us[i], v1)
                        c = (m, us[i], 0.25 if k["mirror"] else 0.5)
                        face([a, b, c] if end == 0 else [b, a, c])
            # Which way is out: by the volume for a closed tube, by `flip` for an open sheet.
            pts = np.array(own_p); turn = k["flip"]
            if closed:
                vol = 0.0; mid = pts.mean(axis=0)
                for f in mine:
                    q = pts[[i - len(verts) for i in f]] - mid
                    for t in range(1, len(f) - 1):
                        vol += np.dot(q[0], np.cross(q[t], q[t + 1]))
                turn = (vol < 0) != k["flip"]
            if turn:
                mine = [tuple(reversed(f)) for f in mine]; mine_uv = [list(reversed(f)) for f in mine_uv]
            verts.extend(own_p); faces.extend(mine)
            for f in mine_uv:
                uvs.extend(f)
            uu, vv = np.array(own_u), np.array(own_v)
            w = k["weights"]
            w = {w: np.ones(len(pts))} if isinstance(w, str) else (w(pts, uu, vv) if w else {})
            held.append((len(pts), w))
            colours.append(np.clip(k["colour"](pts, uu, vv), 0, 1) if k["colour"] and self.size is None else np.ones((len(pts), 4 if self.blend else 3)))
            for n, rows in self.data.items():
                f = k["data"].get(n, 0.0)
                rows.append(np.broadcast_to(np.asarray(f(pts, uu, vv) if callable(f) else f, float), (len(pts),)))
        return np.array(verts), faces, np.array(uvs), np.concatenate(colours), held

    def _object(self, label, far, bones):
        verts, faces, uvs, colours, held = self._weave(far)
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(verts.tolist(), [], faces); mesh.update()
        obj = bpy.data.objects.new(label, mesh); bpy.context.scene.collection.objects.link(obj)
        if self.size is not None:
            layer = mesh.uv_layers.new(name="UVMap"); layer.data.foreach_set("uv", uvs.astype(np.float32).ravel())
        shade_smooth(obj)
        for n, rows in self.data.items():
            mesh.attributes.new(n, "FLOAT", "POINT").data.foreach_set("value", np.concatenate(rows).astype(np.float32))
        weights = {n: np.zeros(len(verts)) for n in bones}
        at = 0
        for n, w in held:
            for name, values in w.items():
                weights[name][at:at + n] = values
            at += n
        log(label, written(obj), "vertices to write,", sum(len(f) - 2 for f in faces), "triangles")
        return obj, weights, colours

    # ---------- painting ----------
    def _paint(self, size, kind):
        """A picture straight from the formulas, twice as large and averaged down."""
        W, H = size[0] * 2, size[1] * 2
        img = np.zeros((H, W, 4 if kind == "alpha" else 3), np.float32)
        img[:] = (0.5, 0.5, 1.0) if kind == "normal" else 0
        done = np.zeros((H, W), bool)
        touched = np.zeros((H, W), bool)
        for k in self.pieces:
            if not k["paint"] or not k["rect"]:
                continue
            x0, y0, x1, y1 = k["rect"]; pad = 6
            xs = np.arange(max(0, int(x0 * W) - pad), min(W, int(np.ceil(x1 * W)) + pad))
            ys = np.arange(max(0, int(y0 * H) - pad), min(H, int(np.ceil(y1 * H)) + pad))
            X, Y = np.meshgrid(xs, ys)
            u = (X + 0.5) / W; v = (Y + 0.5) / H
            u = ((u - x0) / (x1 - x0)).ravel(); v = ((v - y0) / (y1 - y0)).ravel()
            inside = (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
            free = inside | ~done[Y.ravel(), X.ravel()]
            u = np.clip(u, 0, 1); v = np.clip(v, 0, 1) * 0.5 if k["mirror"] else (v % 1.0) if k["closed"] else np.clip(v, 0, 1)
            P = k["surface"](u, v)
            if kind == "normal":
                e = 2e-3
                h = k["height"]
                if h is None:
                    value = np.broadcast_to(np.array([0.5, 0.5, 1.0]), (len(u), 3))
                else:
                    def slope(ua, va, ub, vb):
                        a, b = k["surface"](ua, va), k["surface"](ub, vb)
                        return (h(b, ub, vb) - h(a, ua, va)) / np.maximum(np.linalg.norm(b - a, axis=1), 1e-5)
                    eu, ev = 0.75 / ((x1 - x0) * W), (0.375 if k["mirror"] else 0.75) / ((y1 - y0) * H)
                    hu = slope(np.clip(u - eu, 0, 1), v, np.clip(u + eu, 0, 1), v)
                    hv = slope(u, v - ev, u, v + ev) if k["closed"] else slope(u, np.clip(v - ev, 0, 1), u, np.clip(v + ev, 0, 1))
                    n = np.stack([-np.clip(hu, -3, 3), -np.clip(hv, -3, 3), np.ones(len(u))], axis=1)
                    value = n / np.linalg.norm(n, axis=1, keepdims=True) * 0.5 + 0.5
            elif kind == "glow":
                value = np.clip(k["glow"](P, u, v), 0, 1) if k["glow"] else np.zeros((len(u), 3))
            else:
                value = np.clip(k["colour"](P, u, v), 0, 1)
                if kind == "alpha":
                    value = np.concatenate([value, (k["alpha"](P, u, v) if k["alpha"] else np.ones(len(u)))[:, None]], axis=1)
            yy, xx = Y.ravel()[free], X.ravel()[free]
            img[yy, xx] = value[free]
            touched[yy, xx] = True
            done[Y.ravel()[inside], X.ravel()[inside]] = True
        if kind in ("colour", "alpha") and done.any():
            img[~touched, :3] = img[done][:, :3].mean(axis=0)   # nothing dark to bleed in from between the islands
        a = shrink(img)
        if kind == "normal":
            n = a * 2 - 1; a = n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5
        return a

    def finish(self, name, rig=None, clips=(), far=True, shade=0.6, lods=None):
        """Weaves, paints, binds and writes. shade: with vertex colours, how dark shut-in places become."""
        bones = rig.names if rig else []
        made = [(name + "_near", False)] + ([(name + "_far", True)] if far else [])
        objs, bound = [], []
        colour = normal = glow = None
        if self.size is not None:
            colour = image_from(name + "-colour", self._paint(self.size, "alpha" if self.alpha else "colour"), "sRGB")
            if self.normal:
                normal = image_from(name + "-normal", self._paint(self.normal_size, "normal"))
            if self.glow:
                glow = image_from(name + "-glow", self._paint(self.size, "glow"), "sRGB")
            log("painted")
        material = skin(name, colour, normal, self.rough, glow, self.double, self.size is None, self.alpha, self.blend)
        for label, is_far in made:
            obj, weights, colours = self._object(label, is_far, bones)
            if self.size is None:
                if shade:
                    is_open = np.clip((bake_open(obj, 64) - 0.15) / 0.6, 0, 1) ** 0.8
                    obj.data.color_attributes.remove(obj.data.color_attributes["open"])
                    colours = np.concatenate([colours[:, :3] * (1 - shade * (1 - is_open))[:, None], colours[:, 3:]], axis=1)
                opaque = colours[:, 3:] if colours.shape[1] > 3 else np.ones((len(colours), 1)); colours = colours[:, :3]
                linear = np.where(colours <= 0.04045, colours / 12.92, ((colours + 0.055) / 1.055) ** 2.4)
                colour_attribute(obj, "Color", np.concatenate([linear, opaque], axis=1))
                obj.data.color_attributes.active_color = obj.data.color_attributes["Color"]
            obj.data.materials.clear(); obj.data.materials.append(material)
            objs.append(obj); bound.append((obj, weights))
        arm = rigging.build(rig, list(clips), bound, name) if rig else None
        write(name, objs, arm)
