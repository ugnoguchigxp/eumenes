import re

import numpy as np
from io3d import D, add, arr, parent, read, skeleton, write
from scipy.spatial.transform import Rotation as Rot


def mv(r, x):
    return np.einsum("...ij,...j->...i", r, x)


def inv(r):
    return r.swapaxes(-2, -1)


def rot(axis, deg):
    return Rot.from_euler(axis, np.asarray(deg)[..., None], degrees=True).as_matrix()


def bank(r):
    q = Rot.from_matrix(r).as_quat()
    q[1:] *= np.cumprod(np.where(np.sum(q[1:] * q[:-1], axis=1) < 0, -1, 1))[:, None]
    if q[0, 3] < 0:
        q *= -1
    return q


def step(a, b, x):
    w = np.clip((x - a) / (b - a), 0, 1)
    return w * w * (3 - 2 * w)


def norm(x):
    return np.linalg.norm(x, axis=-1)


def unit(x):
    return x / np.maximum(1.0e-8, norm(x)[..., None])


def arc(a, b):
    a, b = np.broadcast_arrays(unit(a), unit(b))
    c = np.cross(a, b)
    return Rot.from_rotvec(
        unit(c) * np.arctan2(norm(c), (a * b).sum(-1))[..., None]
    ).as_matrix()


class Model:
    def __init__(self, file):
        g, b = read(file)
        self.g = g
        self.b = b
        skin = g["skins"][0]
        self.ids = {
            g["nodes"][i]["name"].removesuffix("_JNT"): i for i in skin["joints"]
        }
        lookup = {i: k for k, i in self.ids.items()}
        pa = parent(g)
        self.tree = {k: lookup.get(pa.get(i)) for k, i in self.ids.items()}
        self.bind = {
            k: np.array(g["nodes"][i].get("translation", [0, 0, 0])) * 1000
            for k, i in self.ids.items()
        }
        self.rest = (
            -arr(g, b, skin["inverseBindMatrices"])
            .astype(float)
            .reshape(-1, 4, 4)[:, 3, :3]
            * 1000
        )
        self.groups = dict(np.load(D / "groups.npz"))
        self.pieces = {}
        self.lookup = lookup
        for n, keys in self.groups.items():
            node = g["nodes"][int(n)]
            pr = g["meshes"][node["mesh"]]["primitives"][0]

            def attr(k, pr=pr):
                return arr(g, b, pr["attributes"][k])

            pts = attr("POSITION").astype(float) * 1000
            assert len(pts) == len(keys)
            self.pieces[int(n)] = (
                pr,
                pts,
                attr("JOINTS_0").astype(int),
                attr("WEIGHTS_0") / 65535.0,
                arr(g, b, pr["indices"]).reshape(-1, 3).astype(int),
                keys,
            )

    def mesh(self, group):
        parts = []
        tris = []
        offset = 0
        morph = []
        for node_id, (pr, pts, j, w, ix, k) in self.pieces.items():
            use = np.isin(k, list(group))
            ids = np.flatnonzero(use)
            if not len(ids):
                continue
            if "targets" in pr:
                deltas = (
                    np.stack(
                        [arr(self.g, self.b, t["POSITION"])[use] for t in pr["targets"]]
                    ).astype(float)
                    * 1000
                )
                if np.max(abs(deltas)) > 1.0e-6:
                    morph.append((node_id, slice(offset, offset + len(ids)), deltas))
            sel = use[ix[:, 0]]
            new = np.cumsum(use) - 1
            tris.append(new[ix[sel]] + offset)
            offset += len(ids)
            parts.append((pts[use], j[use], w[use], k[use]))
        p, j, w, k = [np.concatenate(xs) for xs in zip(*parts)]
        return Mesh(p, j, w, k, np.concatenate(tris).astype("int32"), self, morph)

    def world(self, p, r):
        world = {}

        def ev(k):
            if k not in world:
                v, h = p[k], r[k]
                if self.tree[k]:
                    x, b = ev(self.tree[k])
                    v = x + mv(b, v)
                    h = b @ h
                world[k] = v, h
            return world[k]

        return {k: ev(k) for k in self.ids}

    def matrices(self, world):
        v = np.stack([world[k][0] for k in self.ids], axis=1)
        r = np.stack([world[k][1] for k in self.ids], axis=1)
        return np.concatenate([r, (v - mv(r, self.rest))[..., None]], axis=-1)

    def read_clip(self, a, t):
        return {
            k: (v * 1000, r) for k, (v, r) in skeleton(self.g, self.b, a, t).items()
        }

    def emit(self, mode, p, r, length, config, weights=None, label=None):
        g, b = self.g, self.b
        a = {
            "name": "motion_" + mode,
            "channels": [],
            "samplers": [],
            "extras": {"gait": config} if label is None else {"lab": config},
        }
        n = len(p["Root"])
        t = np.linspace(0, length, n)
        assert n > 1
        time = add(g, b, t, "SCALAR", bounds=True)

        def track(i, key, x, kind):
            if np.max(abs(x[0] - x[-1])) > 1.0e-5:
                raise ValueError(("open loop", i, key, np.max(abs(x[0] - x[-1]))))
            x = x.copy()
            x[-1] = x[0]
            if key == "weights":
                x = x.ravel()
            output = add(g, b, x, kind)
            a["channels"].append(
                {"sampler": len(a["samplers"]), "target": {"node": i, "path": key}}
            )
            a["samplers"].append(
                {"input": time, "output": output, "interpolation": "LINEAR"}
            )

        for k, i in self.ids.items():
            if np.max(abs(p[k] - self.bind[k])) > 0.0001:
                track(i, "translation", p[k] * 0.001, "VEC3")
            if np.max(abs(r[k] - np.eye(3))) > 1.0e-7:
                track(i, "rotation", bank(r[k]), "VEC4")
        ctrl = g["extras"]["formaControls"]
        if weights is not None:
            for i in ctrl["expressionNodes"]:
                track(i, "weights", weights, "SCALAR")
        g["animations"].append(a)
        ctrl["motions"].insert(
            len(ctrl["motions"]) if label else int(mode == "run"),
            {
                "group": "motion",
                "key": mode,
                "label": label or {"walk": "歩き", "run": "走り"}[mode],
                "clip": a["name"],
            },
        )
        return a

    def save(self, path):
        g = self.g
        used = set()
        for i, o in enumerate(g["nodes"]):
            if "mesh" not in o:
                continue
            name = o["name"]
            clean = re.sub("[^a-zA-Z0-9]+", "_", name).strip("_")[:56]
            if clean in used:
                clean += "_" + str(i)
            assert clean and clean[0].isalpha() and clean not in used
            used.add(clean)
            if clean != name:
                o.setdefault("extras", {})["sourceName"] = name
                o["name"] = clean
        write(path, g, self.b)


class Mesh:
    def __init__(self, v, j, w, k, tri, m, morph):
        self.morph = morph
        self.v, self.j, self.w, self.k, self.tri, self.m = (
            v,
            j,
            w,
            k,
            np.ascontiguousarray(tri, dtype="int32"),
            m,
        )
        self.v4 = np.column_stack([v, np.ones(len(v))])
        self.influences = [
            (ids, j[ids, i], (self.v4[ids] * w[ids, i, None]))
            for i in range(4)
            if len(ids := np.flatnonzero(w[:, i]))
        ]

    def skin(self, M, weights=None):
        pts = np.empty_like(self.v)
        influences = self.influences
        if self.morph and weights:
            base = self.v4.copy()
            for index, sel, deltas in self.morph:
                if index in weights:
                    base[sel, :3] += np.einsum("i,ijk->jk", weights[index], deltas)
            influences = [
                (ids, j, base[ids] * self.w[ids, i, None])
                for i, (ids, j, v) in enumerate(self.influences)
            ]

        for i, (ids, j, v) in enumerate(influences):
            if not i:
                pts[ids] = mv(M[j], v)
            else:
                pts[ids] += mv(M[j], v)
        return pts


COLLECTIONS = {
    "skirt": range(518, 530),
    "outer": range(518, 523),
    "lining": range(523, 525),
    "apron": range(525, 530),
    "tails": [*range(603, 609), *range(612, 618)],
    "loops": [*range(609, 612), *range(618, 621)],
    "knot": [621],
    "arms": range(622, 666),
    "hands": range(654, 666),
    "sleeves": range(622, 654),
    "legs": [666, 667],
    "shoes": range(669, 711),
}


def motion(m, c):
    n = len(c)
    assert c.shape == (n, len(m.ids), 4)
    p = {k: np.tile(m.bind[k], (n, 1)) for k in m.ids}
    r = {k: Rot.from_quat(c[:, j, :]).as_matrix() for j, k in enumerate(m.ids)}
    return p, r, np.linspace(0, 2 * np.pi, n)


COLLECTIONS.update(
    {
        "legL": [666],
        "legR": [667],
        "shoeL": [
            669,
            670,
            671,
            672,
            673,
            679,
            680,
            681,
            682,
            683,
            689,
            690,
            691,
            692,
            693,
            694,
            695,
            696,
            697,
            698,
            699,
        ],
        "shoeR": [
            674,
            675,
            676,
            677,
            678,
            684,
            685,
            686,
            687,
            688,
            700,
            701,
            702,
            703,
            704,
            705,
            706,
            707,
            708,
            709,
            710,
        ],
    }
)


def morph_weights(m, clip, t):
    out = {}
    for channel in clip["channels"]:
        if channel["target"]["path"] != "weights":
            continue
        i = channel["target"]["node"]
        if i not in m.pieces:
            continue
        sampler = clip["samplers"][channel["sampler"]]
        ts = arr(m.g, m.b, sampler["input"]).ravel()
        values = arr(m.g, m.b, sampler["output"]).reshape(len(ts), -1)
        out[i] = np.column_stack([np.interp(t, ts, v) for v in values.T])
    return [{k: v[j] for k, v in out.items()} for j in range(len(t))]
