"""Bake the crown curl into the character's existing actions."""

import numpy as np
from io3d import add, arr
from model import bank, inv, mv, norm, step
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation


def strand():
    # Centreline of "Ahoge • crown curl" in the original hair builder.
    line = np.array(
        [
            [-0.23, 729, 39.85],
            [9.86, 719.52, 35.18],
            [19.95, 715.56, 29.73],
            [24.1, 715.83, 21.14],
            [23.86, 719.71, 13.64],
            [19.76, 725.63, 7.84],
            [11.46, 730.89, 4.85],
            [4.07, 736.09, 5.18],
            [-2.27, 741.5, 8.17],
            [-3.14, 744.6, 11.48],
            [-2.02, 746.37, 14.61],
        ]
    )
    line = (line[:, [0, 2, 1]] - [0, 1016, 768]) * [1.6, -1.6, -1.6]
    length = np.r_[0, norm(np.diff(line, axis=0)).cumsum()]
    return CubicSpline(length / length[-1], line, axis=0)


def skin_curl(m, guide):
    g, b = m.g, m.b
    skin = g["skins"][0]
    joints = skin["joints"]
    root = m.ids["Ahoge"]
    base, head = joints.index(root), joints.index(m.ids["Head"])
    prev = root
    previous = m.rest[base]
    pivots = guide([0.32, 0.685])
    extra = []
    for name, point in zip(["AhogeBend_JNT", "AhogeTip_JNT"], pivots):
        node = len(g["nodes"])
        g["nodes"][prev].setdefault("children", []).append(node)
        g["nodes"].append(
            {"name": name, "translation": ((point - previous) / 1000).tolist()}
        )
        joints.append(node)
        extra.append(node)
        prev, previous = node, point
    idx = skin["inverseBindMatrices"]
    ibm = np.tile(np.eye(4), (2, 1, 1))
    ibm[:, 3, :3] = -pivots / 1000
    add(g, b, np.vstack([arr(g, b, idx), ibm.reshape(2, 16)]), "MAT4")
    g["accessors"][idx] = g["accessors"].pop()

    # Project the hair and its fine outline onto the same arc. Height alone
    # would make the returning tip follow the middle of the curl.
    u = np.linspace(0, 1, 2049)
    guide_tree = cKDTree(guide(u))
    affected = 0
    for mesh in g["meshes"]:
        for pr in mesh["primitives"]:
            a = pr["attributes"]
            if "JOINTS_0" not in a:
                continue
            ids, weights = (arr(g, b, a[k]) for k in ("JOINTS_0", "WEIGHTS_0"))
            old = np.where(ids == base, weights, 0).sum(axis=1) / 65535
            sel = old > 0
            if not sel.any():
                continue
            assert np.all((ids[sel] == head) | (ids[sel] == base) | (weights[sel] == 0))
            pts = arr(g, b, a["POSITION"])[sel] * 1000
            dist, ix = guide_tree.query(pts)
            assert max(dist) < 6.5
            s = u[ix]
            bend = step(0.151, 0.495, s)
            tip = step(0.508, 0.856, s)
            w = np.column_stack(
                [(1 - old[sel]) * (1 - bend), old[sel] * (1 - bend), bend - tip, tip]
            )
            # Quantise cumulative weights so the integer weights always sum to 65535.
            parts = np.rint(65535 * np.cumsum(w, axis=1)).astype(int)
            weights[sel] = np.diff(parts, prepend=0, axis=1)
            ids[sel] = [head, base, len(joints) - 2, len(joints) - 1]
            assert np.all(weights[sel].sum(axis=1) == 65535)
            for key, values in [("JOINTS_0", ids), ("WEIGHTS_0", weights)]:
                acc = g["accessors"][a[key]]
                view = g["bufferViews"][acc["bufferView"]]
                start = view["byteOffset"]
                assert view["byteLength"] == values.nbytes and not acc.get("byteOffset")
                b[start : start + values.nbytes] = values.tobytes()
            affected += sel.sum()
    assert affected == 628
    return extra, pivots, m.rest[base]


def follow(path, axes, arm, dt, frequency, damping, drag, limit, strength):
    # A damped spring driven by the moving support and air drag. Solve for
    # its periodic response so velocity and pose agree across the loop seam.
    omega = 2 * np.pi * np.fft.rfftfreq(len(path), dt)
    natural = 2 * np.pi * frequency
    response = (omega**2 - 1j * omega * drag) / (
        natural**2 - omega**2 + 2j * damping * natural * omega
    )
    # Suppress the tiny kinks of the original 24 fps keyframe interpolation.
    response *= np.exp(-0.5 * (0.034 * omega) ** 2)
    delta = np.fft.irfft(
        np.fft.rfft(path, axis=0) * response[:, None], n=len(path), axis=0
    )
    spin = np.cross(arm, mv(inv(axes), delta)) * strength / (arm @ arm)
    size = np.maximum(1e-10, norm(spin))
    maximum = np.deg2rad(limit)
    spin *= (maximum * np.tanh(size / maximum) / size)[:, None]
    return Rotation.from_rotvec(spin).as_matrix()


def animate_curl(m, strength=1):
    if not 0 <= strength <= 2:
        raise ValueError("curlSway must be between 0 and 2.")
    guide = strand()
    extra, (bend, tip), pivot = skin_curl(m, guide)
    end = guide(0.989)
    for clip in m.g["animations"]:
        c = next(
            (c for c in clip["channels"] if c["target"]["node"] == m.ids["Ahoge"]), None
        )
        if c is None:
            continue
        keys = clip["samplers"][c["sampler"]]["input"]
        t = arr(m.g, m.b, keys).ravel()
        # Eight samples per original key for conversation, two for the gaits.
        n = max(1, round(192 * t[-1] / (len(t) - 1)))
        times = np.linspace(0, t[-1], n * (len(t) - 1), endpoint=False)
        origin, rot = m.read_clip(clip, times)["Ahoge"]
        point = origin + mv(rot, bend - pivot)
        arm = tip - bend
        dt = float(t[-1]) / len(times)
        arch = follow(point + mv(rot, arm), rot, arm, dt, 3.65, 0.57, 19, 8.4, strength)
        parent = rot @ arch
        path = point + mv(parent, end - bend)
        tail = follow(path, parent, end - tip, dt, 4.1, 0.52, 15, 12, strength)
        for node, angles in zip(extra, [arch, tail]):
            q = bank(angles[::n])
            clip["channels"].append(
                {
                    "sampler": len(clip["samplers"]),
                    "target": {"node": node, "path": "rotation"},
                }
            )
            clip["samplers"].append(
                {
                    "input": keys,
                    "interpolation": "LINEAR",
                    "output": add(m.g, m.b, np.vstack([q, q[0]]), "VEC4"),
                }
            )
