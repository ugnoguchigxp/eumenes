import json
import struct
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial.transform import Slerp

D = Path(__file__).resolve().parent


def read(file):
    with open(file, "rb") as f:
        f.seek(12)
        n, _ = struct.unpack("<II", f.read(8))
        g = json.loads(f.read(n))
        size, _ = struct.unpack("<II", f.read(8))
        b = bytearray(f.read(size))
    return g, b


def write(file, g, b):
    b += b"\0" * (-len(b) % 4)
    g["buffers"] = [{"byteLength": len(b)}]
    a = json.dumps(g, ensure_ascii=False, separators=(",", ":")).encode()
    a += b" " * (-len(a) % 4)
    file.write_bytes(
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(a) + len(b), len(a), b"JSON")
        + a
        + struct.pack("<I4s", len(b), b"BIN\0")
        + b
    )


types = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5122: "<i2", 5121: "u1", 5120: "i1"}


def arr(g, b, k):
    a = g["accessors"][k]
    n = {"SCALAR": 1, "VEC3": 3, "VEC2": 2, "VEC4": 4, "MAT4": 16}[a["type"]]

    def block(a, dtype, count, n):
        view = g["bufferViews"][a["bufferView"]]
        t = np.dtype(dtype)
        return np.ndarray(
            (count, n),
            t,
            b,
            view.get("byteOffset", 0) + a.get("byteOffset", 0),
            (view.get("byteStride", n * t.itemsize), t.itemsize),
        ).copy()

    t = types[a["componentType"]]
    r = (
        block(a, t, a["count"], n)
        if "bufferView" in a
        else np.zeros((a["count"], n), t)
    )
    if "sparse" in a:
        s = a["sparse"]
        i = s["indices"]
        idx = block(i, types[i["componentType"]], s["count"], 1).ravel()
        r[idx] = block(s["values"], t, s["count"], n)
    return r


def add(g, b, x, kind="VEC3", typ=5126, bounds=False):
    a = np.ascontiguousarray(x, dtype=types[typ])
    assert np.isfinite(a).all()
    b += b"\0" * (-len(b) % 4)
    view = {"buffer": 0, "byteOffset": len(b), "byteLength": a.nbytes}
    b += a.tobytes()
    acc = {
        "bufferView": len(g["bufferViews"]),
        "type": kind,
        "componentType": typ,
        "count": len(a),
    }
    if bounds:
        acc.update(
            min=a.reshape(len(a), -1).min(0).tolist(),
            max=a.reshape(len(a), -1).max(0).tolist(),
        )
    g["bufferViews"].append(view)
    g["accessors"].append(acc)
    return len(g["accessors"]) - 1


def parent(g):
    return {c: i for i, o in enumerate(g["nodes"]) for c in o.get("children", [])}


def skeleton(g, b, anim=None, t=None):
    t = np.asarray([0.0] if t is None else t)
    p = parent(g)
    nodes = g["nodes"]
    skin = g["skins"][0]
    names = {nodes[i]["name"].replace("_JNT", ""): i for i in skin["joints"]}
    data = {}
    if anim is not None:
        for c in anim["channels"]:
            key = c["target"]["path"]
            i = c["target"]["node"]
            if key == "weights":
                continue
            s = anim["samplers"][c["sampler"]]
            src = arr(g, b, s["input"]).ravel()
            y = arr(g, b, s["output"]).astype(float)
            if len(src) == 1:
                data[i, key] = np.tile(y, (len(t), 1))
            elif key == "rotation":
                data[i, key] = Slerp(src, Rot.from_quat(y))(
                    np.clip(t, src[0], src[-1])
                ).as_quat()
            else:
                data[i, key] = np.array([np.interp(t, src, col) for col in y.T]).T
    cache = {}

    def ev(i):
        if i not in cache:
            node = nodes[i]
            v = np.broadcast_to(
                data.get((i, "translation"), node.get("translation", [0, 0, 0])),
                (len(t), 3),
            )
            r = Rot.from_quat(
                np.broadcast_to(
                    data.get((i, "rotation"), node.get("rotation", [0, 0, 0, 1])),
                    (len(t), 4),
                )
            ).as_matrix()
            if i in p:
                pv, pr = ev(p[i])
                v = pv + (pr @ v[..., None])[..., 0]
                r = pr @ r
            cache[i] = (v, r)
        return cache[i]

    return {k: ev(i) for k, i in names.items()}
