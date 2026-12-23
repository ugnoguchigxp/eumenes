"""Hang one outfit on her skeleton. A net of small bones carries the swinging cloth in the clips that
move her legs, and one shape lays it over the seat. rig.py MAID.glb OUTFIT.npz MOVES.npz OUT.glb   (MAID.glb unpacked, millimetres inside)"""
import json
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gait"))
import numpy as np
from io3d import add, write
from scipy.ndimage import map_coordinates
from scipy.spatial.transform import Rotation as Rot

from fall import Legs
from moves import CLIPS, Figure, balls, ease, leg_shares

TURN, DOWN = 12, 4  # the net of cloth bones: round, and from the hips to the hem
NAMES = {"knit": ("ニット", "Knit"), "duffle": ("ダッフルコート", "Duffle coat")}
KEEP = re.compile(r"^Face|_head(_001)?$|^Pin_|^Porcelain_skin_dress|^Blush_lacquer")
HEADWEAR = re.compile(r"^(Alice_band|Cap_|Dress_.*_head|Ecru_.*_head)")


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1), 1e-12)[..., None]


# ---- bones ------------------------------------------------------------------------------------
def bones(rig, p, rest):
    """Share of each bone at each point."""
    x, y, z = p.T
    out = {}

    def put(k, w):
        out[k] = out.get(k, 0) + w * np.ones(len(p))
    side = rig[-2:].replace(".", "_") if rig[-2:] in (".L", ".R") else ""
    if rig in ("torso", "torso-long", "coat", "shoulders", "skirt", "scarf-end"):
        a, b, c = ease(1020, 1080, y), ease(1068, 1151, y), ease(1130, 1210, y)
        d = 0.34 * ease(55, 125, abs(x)) * ease(1140, 1240, y)
        belt = 1 - ease(1002, 1051, y) if rig != "torso" else 0 * y
        put("Hips", (1 - a) * (1 - belt))
        put("Skirt", (1 - a) * belt)
        put("Spine", a - b)
        if rig == "scarf-end":
            # It sways a little with the ribbon of the maid's dress.
            free = 0.30 * ease(1235, 1090, y)
            put("Chest", b - c)
            put("Thorax", c * (1 - free))
            put("Ribbon", c * free)
            return out
        put("Chest", b - c)
        put("Thorax", c - d)
        put("Shoulder_L", d * (x >= 0))
        put("Shoulder_R", d * (x < 0))
    elif rig == "neck":
        a = 0.62 * ease(1262, 1335, y)
        put("Thorax", 1 - a)
        put("Neck", a)
    elif rig.startswith("sleeve"):
        up, elbow, wrist = rest["UpperArm" + side], rest["Forearm" + side], rest["Wrist" + side]
        u = (p - up) @ unit(elbow - up)
        low = (p - elbow) @ unit(wrist - elbow)
        arm = ease(-52, 62, u)
        chest = 0.62 * ease(100, 52, abs(x)) * (1 - arm)
        put("Thorax", chest)
        put("Shoulder" + side, 1 - arm - chest)
        a, b, c = ease(-60, 0, low), ease(0, 60, low), ease(45, 160, low)
        put("UpperArm" + side, arm * (1 - a))
        put("ElbowFold" + side, arm * (a - b))
        put("Forearm" + side, arm * (b - c))
        put("Twist" + side, arm * c)
    elif rig.startswith("cuff"):
        put("Twist" + side, 1)
    elif rig == "leg":
        for s in ("_L", "_R"):
            for k, w in zip(("Thigh", "Shin", "Foot"), leg_shares(y)):
                put(k + s, w * ((x >= 0) == (s == "_L")))
    elif rig.startswith("boot"):
        _, shin, foot = leg_shares(np.minimum(y, 420))
        toe = foot * ease(80, 128, z) * ease(110, 70, y)
        put("Shin" + side, shin)
        put("Foot" + side, foot - toe)
        put("Toe" + side, toe)
    else:
        raise ValueError(rig)
    return out


def pack_bones(shares, order):
    w = np.zeros((len(next(iter(shares.values()))), len(order)))
    for k, v in shares.items():
        w[:, order.index(k)] += v
    assert w.min() > -1e-9 and abs(w.sum(1) - 1).max() < 1e-6, (w.min(), abs(w.sum(1) - 1).max())
    j = np.argsort(-w, axis=1, kind="stable")[:, :4]
    w = np.take_along_axis(w, j, 1)
    q = np.rint(w / w.sum(1)[:, None] * 65535).astype(int)
    q[:, 0] += 65535 - q.sum(1)
    j[q == 0] = 0
    return j, q


# ---- cloth ------------------------------------------------------------------------------------
class Sheet:
    """The even grid of the free cloth as a smooth surface over (row 0..1, turn 0..1)."""

    def __init__(self, dense):
        self.dense = dense

    @staticmethod
    def look(grid, k, a):
        """Smooth values of a grid that closes sideways; frames of it, if there are any, stay last."""
        r, c = grid.shape[:2]
        pad = 6
        flat = grid.reshape(r, c, -1)
        wide = np.concatenate([flat[:, -pad:], flat, flat[:, :pad]], 1)
        at = np.stack([np.clip(k, 0, 1) * (r - 1), np.mod(a, 1) * c + pad])
        got = np.stack([map_coordinates(wide[..., i], at, order=3, mode="nearest") for i in range(flat.shape[-1])], -1)
        return got.reshape(len(k), *grid.shape[2:])

    def frame(self, grid, k, a):
        e, f = 1e-3, 1e-3
        kk = np.clip(k, e, 1 - e)
        down = unit(self.look(grid, kk + e, a) - self.look(grid, kk - e, a))
        turn = self.look(grid, kk, a + f) - self.look(grid, kk, a - f)
        turn = unit(turn - down * (turn * down).sum(-1)[:, None])
        return np.stack([down, turn, np.cross(down, turn)], -1)

    def find(self, p):
        """Row and turn of points near the sheet, at their own height."""
        d = self.dense
        top, low = d[0, :, 1], d[-1, :, 1]
        n = d.shape[1]
        k0 = np.clip((top[None] - p[:, 1, None]) / (top - low)[None], 0, 1)
        i = np.rint(k0 * (d.shape[0] - 1)).astype(int)
        flat = d[..., [0, 2]].astype("f")
        a = np.concatenate([((flat[i[j : j + 8000], np.arange(n)[None]] - p[j : j + 8000, None, [0, 2]].astype("f")) ** 2).sum(-1).argmin(1) for j in range(0, len(p), 8000)]) / n

        def row(a):
            h = self.look(np.stack([top, low], -1)[None].repeat(2, 0), 0 * a, a)
            return (h[:, 0] - p[:, 1]) / (h[:, 0] - h[:, 1])
        for _ in range(8):
            k = row(a)
            s = self.look(d, k, a)
            t = (self.look(d, k, a + 1e-3) - self.look(d, k, a - 1e-3)) / 2e-3
            t[:, 1] = 0
            step = ((p - s) * t).sum(-1) / np.maximum((t * t).sum(-1), 1e-6)
            a = a + np.clip(step, -0.01, 0.01)
        return row(a), a


def net(k, a):
    """Each point's share of the skirt bone (first) and of the cloth bones around it."""
    c, r = np.mod(a, 1) * TURN, np.clip(k, 0, 1) * DOWN
    c0 = np.floor(c).astype(int)
    r0 = np.minimum(np.floor(r).astype(int), DOWN - 1)
    f, g = ease(0, 1, c - c0), ease(0, 1, r - r0)
    w = np.zeros((len(k), 1 + TURN * DOWN))
    for dc, wc in ((0, 1 - f), (1, f)):
        for dr, wr in ((0, 1 - g), (1, g)):
            row = r0 + dr
            np.add.at(w, (np.arange(len(k)), np.where(row == 0, 0, 1 + (row - 1) * TURN + (c0 + dc) % TURN)), wc * wr)
    return w


def follow(figure, moves, legs):
    """Turn the cloth's motion into that of its bones, all in the skirt bone's own frame."""
    rest = moves["grid"].astype(float)
    rows, cols = rest.shape[:2]
    k, a = (m.ravel() for m in np.meshgrid(np.linspace(0, 1, rows), np.arange(cols) / cols, indexing="ij"))
    w = net(k, a)
    at = [(r * (rows - 1) // DOWN, c * cols // TURN) for r in range(1, DOWN + 1) for c in range(TURN)]
    centre = np.array([rest[r, c] for r, c in at])
    solve = np.linalg.pinv(w[:, 1:])

    def frames(x):
        down = unit(np.gradient(x, axis=-3))
        turn = np.roll(x, -1, -2) - np.roll(x, 1, -2)
        turn = unit(turn - down * (turn * down).sum(-1)[..., None])
        return np.stack([down, turn, np.cross(down, turn)], -1)
    f0 = frames(rest)
    points = rest.reshape(-1, 3)
    out = {}
    for clip in CLIPS:
        x = points + moves[f"{clip}.1"]
        t = moves[f"{clip}.0"]
        v, r = figure.world(clip, t)["Skirt"]
        ball = np.einsum("fji,fnj->fni", r, moves[f"{clip}.2"] - v[:, None]) + figure.rest["Skirt"]
        f = frames(x.reshape(-1, *rest.shape))
        q = np.stack([f[:, i, j] @ f0[i, j].T for i, j in at], 1)
        still = points * w[:, :1] + np.einsum("ij,fjab,ijb->fia", w[:, 1:], q, points[:, None] - centre[None], optimize=True)
        goal = x.copy()
        moving = np.linalg.norm(moves[f"{clip}.1"], axis=-1).max(1) > 0.5
        for turn in range(12):
            p = np.einsum("ji,fia->fja", solve, goal - still)
            y = still + np.einsum("ij,fja->fia", w[:, 1:], p)
            deepest = 0
            # Where the coarser net would let a leg through, ask for a little more.
            for n in np.flatnonzero(moving):
                moved, depth = legs.push(y[n].astype("f"), ball[n])
                deepest = max(deepest, depth.max())
                if turn < 11:
                    goal[n] += 1.5 * (moved - y[n])
        first = 0 if clip in ("motion_walk", "motion_run") else None
        if first is not None:
            p[-1], q[-1] = p[0], q[0]
        else:
            for n in (0, -1):
                p[n], q[n] = centre, np.eye(3)
        miss = np.linalg.norm(y - x, axis=-1)
        print(f"  {clip}: bones miss the cloth by {np.sqrt((miss**2).mean()):.1f} mm, a leg comes {deepest:.0f} mm into its clearance")
        out[clip] = t, p, q
    return centre, out


def shade(p, tri):
    """Normals from the triangles, by area."""
    f = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    n = np.stack([np.bincount(tri.ravel(), np.repeat(f[:, i], 3), len(p)) for i in range(3)], -1)
    return unit(n)


# ---- the file ---------------------------------------------------------------------------------
def main(maid, cut, moved, target):
    key = Path(cut).stem
    figure = Figure(maid)
    z, moves = np.load(cut), np.load(moved)
    info = json.loads(str(z["info"]))
    order = [*figure.joints]
    dense = z["cloth"].astype(float)
    sheet = Sheet(dense)
    outline = [(o["rig"], z[f"{i}p"].astype(float) * 1000) for i, o in enumerate(info) if o["rig"] == "leg" or o["rig"].startswith("boot")]
    centre, swings = follow(figure, moves, Legs(balls(outline)))
    lap = moves["seated.1"][0].reshape(moves["grid"].shape)
    # A shift on the coarse grid, added to the fine one.
    fine_k, fine_a = (m.ravel() for m in np.meshgrid(np.linspace(0, 1, dense.shape[0]), np.arange(dense.shape[1]) / dense.shape[1], indexing="ij"))
    seated = dense + Sheet.look(lap, fine_k, fine_a).reshape(dense.shape)
    groups = {}
    for i, o in enumerate(info):
        groups.setdefault(o["material"], []).append(i)

    src = figure.g
    g = {"asset": {"version": "2.0", "generator": "eumenes outfits"}, "accessors": [], "bufferViews": [], "materials": [], "meshes": [], "nodes": [], "skins": [], "animations": [],
         "extensionsUsed": ["KHR_materials_specular", "KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"]}
    b = bytearray()
    for k in order:
        n = src["nodes"][figure.node[k]]
        g["nodes"].append({q: n[q] for q in ("name", "translation", "rotation", "scale") if q in n})
    for k in order:
        if figure.above[k] in order:
            g["nodes"][order.index(figure.above[k])].setdefault("children", []).append(order.index(k))
    own = [f"Cloth{r}_{c}" for r in range(1, DOWN + 1) for c in range(TURN)]
    for k, c in zip(own, centre):
        g["nodes"][order.index("Skirt")].setdefault("children", []).append(len(g["nodes"]))
        g["nodes"].append({"name": k + "_JNT", "translation": ((c - figure.rest["Skirt"]) / 1000).tolist()})
    figure.rest.update(zip(own, centre))
    figure.above.update({k: "Skirt" for k in own})
    order += own
    back = np.tile(np.eye(4), (len(order), 1, 1))
    back[:, 3, :3] = [-figure.rest[k] / 1000 for k in order]
    g["skins"] = [{"name": NAMES[key][1], "joints": list(range(len(order))), "skeleton": order.index("Root"), "inverseBindMatrices": add(g, b, back.reshape(-1, 16), "MAT4")}]
    roots = [i for i, k in enumerate(order) if figure.above[k] not in order]
    swing = []

    def small(x, kind, typ, scale):
        g["accessors"][k := add(g, b, np.rint(np.clip(x, -1, 1) * scale), kind, typ, bounds=kind == "VEC3" and typ == 5122)]["normalized"] = True
        return k
    total = 0
    for material, ids in groups.items():
        first = info[ids[0]]
        kind = 0.78 if first["metallic"] > 0 else 0.44 if material.startswith(("Leather", "Toggle")) else 0.132
        g["materials"].append({"name": material, "pbrMetallicRoughness": {"roughnessFactor": round(first["roughness"], 3), "metallicFactor": round(first["metallic"], 3)},
                               "extensions": {"KHR_materials_specular": {"specularFactor": kind}}})
        p = np.concatenate([z[f"{i}p"].astype(float) * 1000 for i in ids])
        n = unit(np.concatenate([z[f"{i}n"].astype(float) for i in ids]))
        c = np.concatenate([z[f"{i}c"] for i in ids])
        sizes = [len(z[f"{i}p"]) for i in ids]
        start = np.r_[0, np.cumsum(sizes)]
        tri = np.concatenate([z[f"{i}t"] + s for i, s in zip(ids, start)])
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 2] != tri[:, 0])]
        free = np.concatenate([np.full(m, info[i]["rig"] in ("skirt", "torso-long", "coat")) for i, m in zip(ids, sizes)]) & (p[:, 1] < dense[0, 0, 1] + 1)
        if free.any():
            k, a = sheet.find(p[free])
            shares_free = net(k, a)
        joints, shares, seen = [], [], 0
        for i, s, m in zip(ids, start, sizes):
            share = bones(info[i]["rig"], p[s : s + m], figure.rest)
            loose = free[s : s + m]
            if loose.any():
                part = shares_free[seen : seen + loose.sum()]
                seen += loose.sum()
                for name, column in zip(["Skirt", *own], part.T):
                    if name not in share:
                        share[name] = np.zeros(m)
                    share[name] = np.where(loose, 0, share[name])
                    share[name][loose] = column
            j, q = pack_bones(share, order)
            joints.append(j)
            shares.append(q)
        prim = {"attributes": {"POSITION": add(g, b, p / 1000, bounds=True), "NORMAL": small(n, "VEC3", 5122, 32767),
                               "COLOR_0": small(np.c_[c, np.ones(len(c))], "VEC4", 5123, 65535), "JOINTS_0": add(g, b, np.concatenate(joints), "VEC4", 5121),
                               "WEIGHTS_0": add(g, b, np.concatenate(shares), "VEC4", 5123)}, "indices": add(g, b, tri.ravel(), "SCALAR", 5125), "material": len(g["materials"]) - 1}
        g["accessors"][prim["attributes"]["WEIGHTS_0"]]["normalized"] = True
        mesh = {"name": material, "primitives": [prim]}
        if free.any():
            # The seat turns the cloth over, so what is sewn on turns with it.
            s0, f0 = Sheet.look(dense, k, a), sheet.frame(dense, k, a)
            s1, f1 = Sheet.look(seated, k, a), sheet.frame(seated, k, a)
            off = np.einsum("nji,nj->ni", f0, p[free] - s0)
            d = np.zeros_like(p)
            d[free] = s1 + np.einsum("nij,nj->ni", f1, off) - p[free]
            bent = shade(p + d, tri) - shade(p, tri)
            touched = free[tri].any(1)
            near = np.zeros(len(p), bool)
            near[tri[touched].ravel()] = True
            prim["targets"] = [{"POSITION": small(d / 1000, "VEC3", 5122, 32767), "NORMAL": small(bent * near[:, None], "VEC3", 5120, 127)}]
            mesh["extras"] = {"targetNames": ["Seated"]}
            mesh["weights"] = [0]
            swing.append(len(g["nodes"]))
        g["meshes"].append(mesh)
        g["nodes"].append({"name": re.sub("[^a-zA-Z0-9]+", "_", material).strip("_") + "_" + key, "mesh": len(g["meshes"]) - 1, "skin": 0})
        total += len(p)
    print(f"  {total} points, {len(g['meshes'])} meshes, {len(swing)} of them have the seat's shape")

    # ---- clips: only what the outfit changes
    for name in figure.clips:
        if name not in swings and not name.startswith("motion_cockpit"):
            continue
        clip = {"name": name, "channels": [], "samplers": []}
        t = swings[name][0] if name in swings else np.array([0, figure.period(name)])
        time = add(g, b, t, "SCALAR", bounds=True)

        def track(node, path, values, kind, clip=clip, time=time):
            clip["samplers"].append({"input": time, "interpolation": "LINEAR", "output": add(g, b, values, kind)})
            clip["channels"].append({"sampler": len(clip["samplers"]) - 1, "target": {"node": node, "path": path}})

        def turning(r):
            q = Rot.from_matrix(r).as_quat()
            q[1:] *= np.cumprod(np.where((q[1:] * q[:-1]).sum(1) < 0, -1, 1))[:, None]
            return q
        if name in swings:
            _, p, q = swings[name]
            for i, k in enumerate(own):
                track(order.index(k), "translation", (p[:, i] - figure.rest["Skirt"]) / 1000, "VEC3")
                track(order.index(k), "rotation", turning(q[:, i]), "VEC4")
        else:
            for i in swing:
                track(i, "weights", np.ones(2), "SCALAR")
        if name == "motion_greeting":
            nodes = src["nodes"]
            pose = figure.world(name, t)
            for k in [q + s for s in ("_L", "_R") for q in ("UpperArm", "ElbowFold", "Forearm", "Twist", "Wrist")]:
                up = pose[figure.above[k]][1]
                assert "rotation" not in nodes[figure.node[k]] or np.allclose(nodes[figure.node[k]]["rotation"], [0, 0, 0, 1], atol=1e-6)
                track(order.index(k), "rotation", turning(np.einsum("fji,fjk->fik", up, pose[k][1])), "VEC4")
        g["animations"].append(clip)
    worn = [n["name"] for n in src["nodes"] if "mesh" in n and (not KEEP.search(n["name"]) or HEADWEAR.search(n["name"]))]
    g["extras"] = {"outfit": {"version": 1, "key": key, "label": NAMES[key][0], "replaces": worn}}
    g["scenes"] = [{"name": NAMES[key][1], "nodes": [*roots, *range(len(order), len(g["nodes"]))]}]
    g["scene"] = 0
    write(Path(target), g, b)
    print(f"  {len(worn)} meshes of the maid's dress come off, {Path(target).stat().st_size / 1e6:.0f} MB before packing")


if __name__ == "__main__":
    main(*sys.argv[1:])
