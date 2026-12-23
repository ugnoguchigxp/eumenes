"""Wear the outfit in every clip and measure it: does a leg come through the cloth, do the soles keep
to the ground, does the hood keep clear of the hair, the sleeves and the pilot's seat.
check.py MAID.glb OUTFIT.glb OUTFIT.npz COCKPIT.glb [0/4]   (unpacked; the .npz is the cut; 0/4 is
the first of four shares of the clips)"""
import json
import re
import sys

import moves  # first: it keeps numpy to one thread
import numpy as np
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree

from io3d import add, arr, read, skeleton
from rig import bones

SHOW = 2.0  # mm of a leg outside the cloth
PATCH = 12  # so many points of it together are seen; a few beside a fold or a seam are misjudged
SINK = 12.0  # mm of a sole under the ground
HOOD, HAIR = 3.5, 4.0  # mm between the points of the hood and of the hair
TOUCH = 32.0  # square centimetres of the hood that something goes into; her hair does as her head tilts


class Surface:
    """Points spread evenly over the faces of a mesh, however large the faces are, with their bones."""

    def __init__(self, p, n, tri, shares, step, pick=None, seat=None):
        a, b, c = p[tri[:, 0]], p[tri[:, 1]], p[tri[:, 2]]
        face = np.cross(b - a, c - a)
        size = np.linalg.norm(face, axis=1) / 2
        end = np.cumsum(size)
        count = int(end[-1] / step**2)
        at = np.searchsorted(end, (np.arange(count) + 0.5) * end[-1] / count)
        # An even sequence over the triangle, the same in every run.
        u, v = np.mod(np.outer([0.7548776662, 0.5698402910], np.arange(count)) + 0.5, 1)
        u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
        mix = csr_matrix((np.stack([1 - u - v, u, v], 1).ravel(), tri[at].ravel(), np.arange(count + 1) * 3), shape=(count, len(p)))
        out = unit(face[at] if n is None else mix @ n)
        if pick is not None:
            chosen = pick(mix @ p, out)
            mix, out = mix[chosen], out[chosen]
        self.p, self.n, self.shares = (mix @ p).astype("f"), out.astype("f"), (mix @ shares).astype("f")
        self.seat = None if seat is None else tuple((mix @ x).astype("f") for x in seat)

    @classmethod
    def of(cls, g, b, node, step, pick=None, joint=None):
        """A mesh of a file; joint: the numbers of its bones in the outfit's file."""
        pr = g["meshes"][node["mesh"]]["primitives"][0]
        a = pr["attributes"]
        w, j = arr(g, b, a["WEIGHTS_0"]).astype(float), arr(g, b, a["JOINTS_0"]).astype(int)
        names = [g["nodes"][i]["name"] for i in g["skins"][node.get("skin", 0)]["joints"]]
        j = j if joint is None else np.array([joint[k] for k in names])[j]
        shares = csr_matrix(((w / w.sum(1)[:, None]).ravel(), j.ravel(), np.arange(len(w) + 1) * w.shape[1]), shape=(len(w), len(joint or names)))
        seat = next(((real(g, b, x["POSITION"]) * 1000, real(g, b, x["NORMAL"])) for x in pr.get("targets", []) if "extras" in g["meshes"][node["mesh"]] and g["meshes"][node["mesh"]]["extras"].get("targetNames") == ["Seated"]), None)
        return cls(real(g, b, a["POSITION"]) * 1000, real(g, b, a["NORMAL"]), arr(g, b, pr["indices"]).reshape(-1, 3).astype(int), shares, step, pick, seat)

    def posed(self, r, s, seated=False):
        turn = (self.shares @ r.reshape(-1, 9)).reshape(-1, 3, 3)
        p, n = self.p, self.n
        if seated and self.seat:
            p, n = p + self.seat[0], n + self.seat[1]
        q = np.einsum("nab,nb->na", turn, p) + self.shares @ s
        m = np.einsum("nab,nb->na", turn, n)
        return q, m / np.linalg.norm(m, axis=1)[:, None]


def real(g, b, k):
    """An accessor's values as numbers, whatever they are stored as."""
    a = g["accessors"][k]
    x = arr(g, b, k).astype(float)
    return x / {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}.get(a["componentType"], 1) if a.get("normalized") else x


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1), 1e-9)[..., None]


def depth(solid, normal, points):
    """How far points lie inside a closed surface, 0 outside; the surface as points that face out."""
    if len(solid) < 3 or not len(points):
        return np.zeros(len(points))
    far, at = cKDTree(solid).query(points, k=3, distance_upper_bound=25)
    near = np.isfinite(far[:, 2])
    out = np.einsum("nka,nka->nk", points[near][:, None] - solid[at[near]], normal[at[near]])
    deep = np.zeros(len(points))
    deep[near] = np.where((out < 0).all(1), far[near, 0], 0)
    return deep


def covered(tree, points, normal):
    """Which points of a leg have cloth over them after all: they lie behind a fold that is tucked in
    at the hips, or inside the trunk above it."""
    way = np.arange(5, 400, 7.5)
    far, _ = tree.query((points[:, None] + normal[:, None] * way[:, None]).reshape(-1, 3), distance_upper_bound=6)
    return np.isfinite(far).reshape(len(points), len(way)).any(1)


def joints(g, b, clip, t):
    """Rotation and shift of each joint, frames x joints."""
    names = [g["nodes"][i]["name"].removesuffix("_JNT") for i in g["skins"][0]["joints"]]
    back = -arr(g, b, g["skins"][0]["inverseBindMatrices"]).astype(float).reshape(-1, 4, 4)[:, 3, :3] * 1000
    w = skeleton(g, b, clip, t)
    r = np.stack([np.broadcast_to(w[k][1], (len(t), 3, 3)) for k in names], 1)
    v = np.stack([np.broadcast_to(w[k][0] * 1000, (len(t), 3)) for k in names], 1)
    return r, v - np.einsum("fjab,jb->fja", r, back)


def clips(g, b, og, ob):
    """Each clip as she plays it in the outfit, whose own tracks take the place of hers bone by bone,
    as in the browser: name, length, whether the cloth is computed, and the merged file and clip."""
    joint = {n["name"]: i for i, n in enumerate(og["nodes"])}
    own = {a["name"]: a for a in og["animations"]}
    for a in g["animations"]:
        if not a["name"].startswith(("motion_", "emotion_")):
            continue
        hers = own.get(a["name"], {"channels": [], "samplers": []})
        said = {(c["target"]["node"], c["target"]["path"]) for c in hers["channels"]}
        both, extra = {**og, "accessors": [*og["accessors"]], "bufferViews": [*og["bufferViews"]]}, bytearray(ob)
        clip = {"channels": [], "samplers": []}
        for c in a["channels"]:
            name, path = g["nodes"][c["target"]["node"]]["name"], c["target"]["path"]
            if path == "weights" or name not in joint or (joint[name], path) in said:
                continue
            s = a["samplers"][c["sampler"]]
            clip["samplers"].append({"input": add(both, extra, arr(g, b, s["input"]), "SCALAR"), "output": add(both, extra, arr(g, b, s["output"]), "VEC4" if path == "rotation" else "VEC3")})
            clip["channels"].append({"sampler": len(clip["samplers"]) - 1, "target": {"node": joint[name], "path": path}})
        for c in hers["channels"]:
            if c["target"]["path"] != "weights":
                clip["samplers"].append(hers["samplers"][c["sampler"]])
                clip["channels"].append({"sampler": len(clip["samplers"]) - 1, "target": c["target"]})
        end = max(arr(g, b, s["input"]).max() for s in a["samplers"])
        yield a["name"], end, any("Cloth" in og["nodes"][n]["name"] for n, _ in said), both, extra, clip


class Hood:
    """The hood and what might run into it: her hair, the sleeves, the back of the pilot's seat."""

    def __init__(self, g, b, og, cut, cockpit):
        joint = {og["nodes"][n]["name"]: i for i, n in enumerate(og["skins"][0]["joints"])}
        order = [k.removesuffix("_JNT") for k in joint]
        middle = -arr(g, b, g["skins"][0]["inverseBindMatrices"]).astype(float).reshape(-1, 4, 4)[:, 3, :3] * 1000
        rest = {g["nodes"][i]["name"].removesuffix("_JNT"): v for i, v in zip(g["skins"][0]["joints"], middle)}
        info = json.loads(str(cut["info"]))

        def part(pattern, step):
            made = []
            for i, o in enumerate(info):
                if re.search(pattern, o["name"]):
                    p = cut[f"{i}p"].astype(float) * 1000
                    shares = bones(o["rig"], p, rest)
                    w = np.zeros((len(p), len(joint)))
                    for k, v in shares.items():
                        w[:, order.index(k)] += v
                    made.append(Surface(p, cut[f"{i}n"].astype(float), cut[f"{i}t"], csr_matrix(w), step))
            return made
        self.hood = part("hood$", HOOD)
        self.sleeves = part("sleeve", 5.0)
        p, n = (np.concatenate(x) for x in zip(*((c.p, c.n) for c in self.hood)))
        # The rim and the outside: not what lies on the shoulders and the back.
        self.shows = (n[:, 1] > 0.35) | (n[:, 2] < -0.5)
        self.hair = [Surface.of(g, b, n, HAIR, joint=joint) for n in g["nodes"] if "mesh" in n and re.search("^(Hair|Bob|Milk_tea|Blush_feather)", n["name"])]
        cg, cb = read(cockpit)
        self.seat = []
        for n in cg["nodes"]:
            if n.get("name") == "Cockpit":
                for m in [cg["nodes"][i] for i in n["children"] if "mesh" in cg["nodes"][i]] + ([n] if "mesh" in n else []):
                    scale = np.array(m.get("scale", [1, 1, 1]), float)
                    for pr in cg["meshes"][m["mesh"]]["primitives"]:
                        p = real(cg, cb, pr["attributes"]["POSITION"]) * scale * 1000
                        self.seat.append(Surface(p, None, arr(cg, cb, pr["indices"]).reshape(-1, 3).astype(int), csr_matrix((len(p), 1)), 5.0))
        assert self.hood and self.sleeves and self.hair and self.seat

    def touches(self, r, s, seated):
        """The deepest each comes into the hood, and how much of it, in square centimetres."""
        hood, out = (np.concatenate(x) for x in zip(*(c.posed(r, s) for c in self.hood)))
        low, high = hood.min(0) - 30, hood.max(0) + 30
        found = {}
        for name, parts in (("hair", self.hair), ("sleeve", self.sleeves), *((("seat", self.seat),) if seated else ())):
            p, n = (np.concatenate(x) for x in zip(*((c.p, c.n) if name == "seat" else c.posed(r, s) for c in parts)))
            close = ((p > low) & (p < high)).all(1)
            if name == "hair":
                deep, step = depth(hood, out, p[close]), HAIR
            else:
                # What of the hood that shows from outside goes under.
                deep, step = depth(p[close], n[close], hood[self.shows]), HOOD
            found[name] = deep.max(initial=0), (deep > 2).sum() * step**2 / 100
        return found


def main(maid, outfit, cut, cockpit, share="0/1"):
    g, b = read(maid)
    og, ob = read(outfit)
    worn = [n for n in og["nodes"] if "mesh" in n]
    named = lambda pattern: [n for n in worn if re.search(pattern, n["name"])]
    # The cloth has two sides; the one that faces away from her tells inside from outside. Its cut
    # edges face along the cloth and tell nothing.
    away = lambda p, n: (n[:, [0, 2]] * (p[:, [0, 2]] - [0, 17])).sum(1) > 0.7 * np.hypot(p[:, 0], p[:, 2] - 17)
    cloth = [Surface.of(og, ob, n, 5.0, away) for n in named("^(Skirt_tartan|Coat_camel)")]
    legs = [Surface.of(og, ob, n, 5.0, lambda p, _: (p[:, 1] > 560) & (p[:, 1] < 900)) for n in named("^(Tights|Trousers)")]
    soles = [Surface.of(og, ob, n, 4.0, lambda p, _: p[:, 1] < 30) for n in named("(stacked|lug)_sole")]
    assert cloth and legs and soles
    # In the seat the thigh turns up at the hip. What is further before the joint than below it is
    # folded in between the lap and the trunk, where nothing shows.
    names = [g["nodes"][i]["name"] for i in g["skins"][0]["joints"]]
    _, hip, middle = -arr(g, b, g["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4)[names.index("Thigh_L_JNT"), 3, :3] * 1000
    thigh = np.concatenate([c.p for c in legs])
    folded = hip - thigh[:, 1] < thigh[:, 2] - middle
    parts = np.load(cut)
    hood = Hood(g, b, og, parts, cockpit) if "hood" in str(parts["info"]) else None
    # The hem's own edge, all round: what is nearest to it is under the hem, not through the cloth.
    rest = np.concatenate([c.p for c in cloth])
    turn = ((np.arctan2(rest[:, 0], rest[:, 2] - 17) / np.pi + 1) * 36).astype(int) % 72
    edge = rest[:, 1] < np.array([rest[turn == i, 1].min(initial=9999) for i in range(72)])[turn] + 12
    first, of = map(int, share.split("/"))
    bad = seen = 0
    for i, (name, end, computed, both, extra, clip) in enumerate(clips(g, b, og, ob)):
        if i % of != first:
            continue
        seen += 1
        seated = "cockpit" in name
        # Where the cloth is not computed she stands or sits still from the hips down.
        t = np.linspace(0, end, 24 if computed else 7)
        r, s = joints(both, extra, clip, t)
        worst, low, spot, met = 0, [], None, {}
        for f in range(len(t)):
            if computed or f in (0, 3, 6):
                q, m = (np.concatenate(x) for x in zip(*(c.posed(r[f], s[f], seated) for c in cloth)))
                leg, side = (np.concatenate(x) for x in zip(*(c.posed(r[f], s[f]) for c in legs)))
                tree = cKDTree(q)
                far, at = tree.query(leg, k=4, distance_upper_bound=40)
                near = far[:, 3] < 40
                near[near] = ~edge[at[near]].any(1)
                out = np.einsum("nka,nka->nk", leg[near][:, None] - q[at[near]], m[at[near]]).min(1)
                out[far[near, 0] > 1.6 * np.abs(out) + 4] = 0
                if seated:
                    out[(side[near][:, 1] < -0.3) | folded[near]] = 0  # it lies on the seat, or in the fold
                through = np.flatnonzero(out > SHOW)
                out[through[covered(tree, leg[near][through], side[near][through])]] = 0
                shown = (out > SHOW).sum()
                if shown > worst:
                    worst, spot = shown, (t[f], rest[at[near][out.argmax(), 0]])
                low.append(min(c.posed(r[f], s[f])[0][:, 1].min() for c in soles))
            if hood and (not computed or f % 4 == 0):
                for k, v in hood.touches(r[f], s[f], seated).items():
                    met[k] = max(met.get(k, (0, 0)), v, key=lambda x: x[1])
        wrong = worst >= PATCH or (not seated and min(low) < -SINK) or any(area > TOUCH for _, area in met.values())
        bad += wrong
        where = f"  << at {spot[0]:.2f} s, by {spot[1].round()}" if wrong and spot else ""
        said = "".join(f"  {k} {d:.0f} mm, {area:.1f} cm2" for k, (d, area) in met.items())
        print(f"  {name:22} {worst:3} points of a leg outside   soles at {min(low):5.1f}..{max(low):5.1f} mm{'   in the hood:' + said if said else ''}{where}", flush=True)
    assert seen, "no clip was looked at"
    return bad


if __name__ == "__main__":
    sys.exit(1 if main(*sys.argv[1:]) else 0)
