import numpy as np
from model import COLLECTIONS, add, arr, inv, mv, step, unit
from scipy.ndimage import gaussian_filter1d


# The waist remains sewn. Make a continuous arc through the pleats, lining,
# binding, apron and stitches, with the same weights at every material seam.
def fabric(v, keys, action):
    x, y, z = v.T
    target = np.zeros_like(v)
    if action == "BowFit":
        loop = np.isin(keys, COLLECTIONS["loops"])
        target[:, 2] = (
            -loop.astype(float)
            * (7.6 + 25 * step(1041, 959, y))
            * (0.57 + 0.43 * step(-92, -32, z))
        )
        return target
    cloth = np.isin(keys, COLLECTIONS["skirt"])
    if action == "Train":
        a = step(16, -126, z) * step(1020, 800, y) * 6.0
    else:
        side = 1 if action == "ApronL" else -1
        blend = 0.5 + 0.5 * np.tanh((side * x) / 95)
        a = (
            -19.0
            * step(32, 143, z)
            * step(1040, 875, y)
            * step(332, 158, abs(x))
            * blend
        )
    a = np.deg2rad(a * cloth)
    c, s = np.cos(a), np.sin(a)
    dy, dz = y - 1026, z - 35
    target[:, 1] = (c - 1) * dy - s * dz
    target[:, 2] = s * dy + (c - 1) * dz
    return target


def tailor(m):
    g, b = m.g, m.b
    for i, (pr, v, j, w, ix, keys) in m.pieces.items():
        mesh = g["meshes"][g["nodes"][i]["mesh"]]
        actions = []
        for name in ["ApronL", "ApronR", "Train", "BowFit"]:
            d = fabric(v, keys, name)
            if np.abs(d).max() < 1e-6:
                continue
            # Transform normals by the inverse transpose of the local deformation.
            N = unit(arr(g, b, pr["attributes"]["NORMAL"]).astype(float))
            deriv = np.stack(
                [
                    (fabric(v + e, keys, name) - fabric(v - e, keys, name)) / 0.02
                    for e in np.eye(3) * 0.01
                ],
                axis=1,
            ) + np.eye(3)
            assert np.linalg.det(deriv).min() > 0
            newN = unit(np.linalg.solve(deriv, N[..., None])[..., 0])
            pr.setdefault("targets", []).append(
                {
                    "POSITION": add(g, b, d * 0.001, bounds=True),
                    "NORMAL": add(g, b, newN - N),
                }
            )
            actions.append(name)
        if actions:
            mesh.setdefault("extras", {})["targetNames"] = actions
            mesh["weights"] = [0.0] * len(actions)


def dress(m, clip, p, r, knees, t, run):
    g, b = m.g, m.b
    delta = p["Hips"] + p["Root"]
    local = {s: mv(inv(r["Hips"]), v - delta) for s, v in knees.items()}

    def lift(s):
        z = local[s][:, 2]
        # Anticipate a rising knee, then follow its drop more slowly.
        x = step(32, 256, z) * (0.86 if run else 0.77)
        v = gaussian_filter1d(x[:-1], (len(t) - 1) * 0.038, mode="wrap")
        v = (
            0.09
            + v * 0.61
            + 0.24 * np.roll(v, round(0.058 * len(v)))
            + 0.15 * np.roll(v, -round(0.04 * len(v)))
        )
        return np.r_[v, v[0]]

    curves = {
        "ApronL": lift("_L"),
        "ApronR": lift("_R"),
        "Train": (
            (0.48 if run else 0.24)
            + (0.18 if run else 0.08) * np.cos(4 * np.pi * t + 0.14)
        ),
        "BowFit": np.ones_like(t),
    }
    for i in m.pieces:
        node = g["nodes"][i]
        mesh = g["meshes"][node["mesh"]]
        names = mesh.get("extras", {}).get("targetNames", [])
        if not names:
            continue
        y = np.array([curves[k] for k in names]).T
        assert abs(y[0] - y[-1]).max() < 1.0e-6
        y[-1] = y[0]
        clip["channels"].append(
            {"sampler": len(clip["samplers"]), "target": {"node": i, "path": "weights"}}
        )
        clip["samplers"].append(
            {
                "input": clip["samplers"][0]["input"],
                "output": add(g, b, y.ravel(), "SCALAR"),
                "interpolation": "LINEAR",
            }
        )


def controls(m):
    g = m.g
    inputs = g["extras"]["formaControls"]["inputs"]
    extras = []
    for s, prefix in [("L", "左"), ("R", "右")]:
        for name, label, deg in [
            ("Thigh", "腿の振り", [-65, 42]),
            ("Shin", "膝の曲げ", [0, 125]),
            ("Foot", "足首の角度", [-65, 82]),
            ("Hem", "裾の揺れ", [-18, 18]),
        ]:
            k = name + "_" + s
            extras.append(
                {
                    "id": k,
                    "label": prefix + label,
                    "range": deg,
                    "default": 0,
                    "targets": [
                        {
                            "node": m.ids[k],
                            "name": k + "_JNT",
                            "axis": "X",
                            "degrees": deg,
                        }
                    ],
                }
            )
    for name, label, axis, deg in [
        ("Ties", "背中のリボンの浮き", "X", [-3, 23]),
        ("Ties", "背中のリボンの揺れ", "Z", [-12, 12]),
    ]:
        extras.append(
            {
                "id": name + axis,
                "label": label,
                "range": deg,
                "default": 0,
                "targets": [
                    {
                        "node": m.ids[name],
                        "name": name + "_JNT",
                        "axis": axis,
                        "degrees": deg,
                    }
                ],
            }
        )
    for name, label in [
        ("ApronL", "前裾の持ち上げ・左"),
        ("ApronR", "前裾の持ち上げ・右"),
        ("Train", "後ろ裾の広がり"),
    ]:
        targets = []
        for i in m.pieces:
            mesh = g["meshes"][g["nodes"][i]["mesh"]]
            names = mesh.get("extras", {}).get("targetNames", [])
            if name in names:
                targets.append(
                    {"node": i, "morph": names.index(name), "targetName": name}
                )
        extras.append(
            {
                "id": name,
                "label": label,
                "range": [0, 1],
                "default": 0,
                "targets": targets,
            }
        )
    inputs[:0] = extras


def expressions(m, name, t):
    keys = m.g["meshes"][m.g["nodes"][25]["mesh"]]["extras"]["targetNames"]
    out = np.zeros((len(t), len(keys)))
    out[:, keys.index("Happy")] = (0.17 if name == "walk" else 0.1) + 0.015 * np.sin(
        4 * np.pi * t - 0.5
    )
    return out
