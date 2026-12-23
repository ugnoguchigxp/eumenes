"""Edit vertex colours on the original rig while preserving shape and skinning."""

import numpy as np
from io3d import add, arr, types
from model import step


def colour_view(model, index):
    a = model.g["accessors"][index]
    view = model.g["bufferViews"][a["bufferView"]]
    t = np.dtype(types[a["componentType"]])
    assert a["type"] == "VEC4" and "sparse" not in a
    return np.ndarray(
        (a["count"], 4),
        dtype=t,
        buffer=model.b,
        offset=view.get("byteOffset", 0) + a.get("byteOffset", 0),
        strides=(view.get("byteStride", 4 * t.itemsize), t.itemsize),
    )[:, :3]


def tint(rgb, target, amount):
    # The rig stores linear-light, normalized 16-bit colours.
    linear = ((np.array(target) / 255 + 0.055) / 1.055) ** 2.4
    w = np.asarray(amount)[..., None]
    rgb[:] = np.rint(rgb * (1 - w) + 65535 * linear * w)


def complexion(model, cheek_fade, lip_pink):
    if not (0 <= cheek_fade <= 1 and 0 <= lip_pink <= 1):
        raise ValueError("cheekFade and lipPink must be between 0 and 1.")
    for mesh in model.g["meshes"]:
        p = mesh["primitives"][0]
        name = mesh["name"]
        mat = model.g["materials"][p["material"]]["name"]
        if (
            name not in {"Face", "Face_Lip", "Face_LipEdge"}
            and mat != "Blush • feather"
        ):
            continue
        rgb = colour_view(model, p["attributes"]["COLOR_0"])
        if name == "Face":
            # Express distances in the face builder's coordinates (1.6 mm/unit).
            x, y, z = (
                arr(model.g, model.b, p["attributes"]["POSITION"]).astype(float).T
                / 0.0016
            )
            a, h = np.abs(x), 1016 - y
            front = step(27, 43, z)
            cheek = np.exp(-(((a - 29.5) / 14) ** 2) - ((h - 144.7) / 8.1) ** 2)
            cheek *= front * step(4, 15, a) * step(134, 140, h) * step(157, 151, h)
            tint(rgb, [255, 202, 190], cheek_fade * cheek)
            # Reduce only the colour deltas; expression and speech positions stay intact.
            for key, target in zip(mesh["extras"]["targetNames"], p["targets"]):
                if key in {"Shy", "Pout", "Angry", "Happy"}:
                    delta = colour_view(model, target["COLOR_0"])
                    delta *= 1 - 0.65 * cheek_fade

            # Follow the closed lip seam. These vertices follow the mouth when speaking.
            u = a / 8.91
            dh = h - (161.79 - 1.88 * u**2)
            width = np.where(dh < 0, 1.13, 1.48) * (1 - 0.5 * np.minimum(u, 1) ** 2)
            lip = front * step(1.03, 0.46, u) * np.exp(-((dh / width) ** 2))
            tint(rgb, [255, 105, 150], lip_pink * lip)
        elif name == "Face_Lip":
            tint(rgb, [255, 161, 189], lip_pink)
        elif name == "Face_LipEdge":
            tint(rgb, [219, 102, 138], 0.72 * lip_pink)
        else:
            tint(rgb, [255, 209, 200], cheek_fade)


def remove_nose_light(model):
    """Take the small lamp off the tip of her nose; the ones on her cheeks stay."""
    g, b = model.g, model.b
    mesh = next(n["mesh"] for n in g["nodes"] if n.get("name") == "Pearl lights • head")
    primitive = g["meshes"][mesh]["primitives"][0]
    assert "targets" not in primitive
    assert g["materials"][primitive["material"]]["name"] == "Pearl lights"
    attrs = primitive["attributes"]
    x, y, z = arr(g, b, attrs["POSITION"]).T
    drop = (abs(x) < 0.003) & (y > 1.394) & (y < 1.400) & (z > 0.105)
    tri = arr(g, b, primitive["indices"]).reshape(-1, 3)
    assert drop.sum() == 314 and len(x) == 910
    assert np.all(drop[tri].sum(1) % 3 == 0) and drop[tri[:, 0]].sum() == 624
    keep = ~drop
    for key, i in {**attrs, "indices": primitive["indices"]}.items():
        old = g["accessors"][i]
        data = (
            (keep.cumsum() - 1)[tri[keep[tri[:, 0]]]].ravel()
            if key == "indices"
            else arr(g, b, i)[keep]
        )
        add(g, b, data, old["type"], old["componentType"], key == "POSITION")
        new = g["accessors"].pop()
        if old.get("normalized"):
            new["normalized"] = True
        g["accessors"][i] = new
