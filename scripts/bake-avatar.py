"""Blender offline bake for the two embedded GLBs. See docs/avatar.md."""

import json
import math
from pathlib import Path
import struct
import sys

from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np


# Bake each set separately so a moving arm cannot leave a shadow on the torso.
# Mesh positions in these exports share a bind space in metres.
GROUPS = (
    ("Apron", "Bodice", "BowStreamers", "Brooch", "Collar", "Cravat", "Flounce",
     "Hem", "Knot", "Pearl4", "Petticoat", "Pinafore", "Placket", "RibbonTie",
     "Sash", "Shoulder", "Skirt", "Waist", "BackSeams", "Binding", "BreastPocket",
     "Buttonhole", "Coat", "Darts", "HipFlaps", "HipWelts", "Jacket", "Lapels",
     "Lining", "PocketLip", "Roll_", "Vents", "Vest", "Felt_", "CenterBack",
     "Necktie", "Shirt", "TieBar", "TieKnot"),
    ("Cuff", "Puffs", "Sleeve"),
    ("Fly_", "FlyStitch", "Hips_", "Seat_", "Trousers"),
)
TYPES = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"VEC3": 3, "VEC4": 4, "SCALAR": 1}


def samples(count):
    # Cosine-weighted hemisphere with deterministic azimuths.
    for i in range(count):
        t = (i + 0.5) / count
        a = i * math.pi * (3 - math.sqrt(5))
        yield Vector((math.sqrt(t) * math.cos(a), math.sqrt(t) * math.sin(a),
                      math.sqrt(1 - t)))


def visibility(positions, normals, triangles):
    tree = BVHTree.FromPolygons(positions.tolist(), triangles.tolist(), all_triangles=True)
    rays = list(samples(48))
    up = Vector((0, 0, 1))
    values = np.ones(len(positions), dtype=np.float32)
    radius = 0.028
    for i, (position, normal) in enumerate(zip(positions, normals)):
        n = Vector(normal)
        if n.length_squared < 1e-12:
            continue
        n.normalize()
        origin = Vector(position) + n * 0.00025
        orient = up.rotation_difference(n)
        blocked = 0.0
        for ray in rays:
            distance = tree.ray_cast(origin, orient @ ray, radius)[3]
            if distance is not None:
                blocked += 1 - distance / radius
        values[i] -= 0.48 * blocked / len(rays)
    # Suppress undersampling symmetrically without mixing separate pieces of clothing.
    a = np.concatenate([triangles.ravel(), triangles.ravel()])
    b = np.concatenate([
        np.roll(triangles, 1, axis=1).ravel(),
        np.roll(triangles, -1, axis=1).ravel(),
    ])
    count = np.maximum(1, np.bincount(a, minlength=len(values)))
    for _ in range(2):
        total = np.bincount(a, values[b] - values[a], minlength=len(values))
        values += 0.4 * total / count
    return values


def bake(source, target):
    data = source.read_bytes()
    magic, version, length, size, tag = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, length, tag) == (b"glTF", 2, len(data), b"JSON")
    doc = json.loads(data[20:20 + size])
    assert "avatarAO" not in doc["asset"].get("extras", {}), "Use the unbaked source"
    binary = bytearray(data[28 + size:])
    assert len(doc["buffers"]) == 1 and len(binary) == doc["buffers"][0]["byteLength"]
    views, accessors = doc["bufferViews"], doc["accessors"]

    def array(index):
        acc = accessors[index]
        view = views[acc["bufferView"]]
        assert "sparse" not in acc
        dtype = np.dtype(TYPES[acc["componentType"]])
        width = WIDTH[acc["type"]]
        offset = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        return np.ndarray((acc["count"], width), dtype, binary, offset,
                          (view.get("byteStride", width * dtype.itemsize), dtype.itemsize))

    # Keep the source's animation, skin, morph, texture and index buffers intact.
    binary.extend(b"\0" * (-len(binary) % 4))
    extra = bytearray()
    for group in GROUPS:
        meshes = [m for m in doc["meshes"] if m["name"].startswith(group)]
        parts = [p for m in meshes for p in m["primitives"]]
        if not parts:
            continue
        positions, normals, faces = [], [], []
        offset = 0
        for p in parts:
            assert p.get("mode", 4) == 4
            positions.append(array(p["attributes"]["POSITION"]))
            normals.append(array(p["attributes"]["NORMAL"]))
            faces.append(array(p["indices"]).astype(np.int32).reshape(-1, 3) + offset)
            offset += len(positions[-1])
        ao = visibility(np.vstack(positions), np.vstack(normals), np.vstack(faces))
        print("AO", len(parts), len(ao), float(ao.min()), float(ao.mean()), flush=True)
        offset = 0
        for p, points in zip(parts, positions):
            n = len(points)
            factor = ao[offset:offset + n, None]
            offset += n
            attrs = p["attributes"]
            if "COLOR_0" in attrs:
                rgb = array(attrs["COLOR_0"])[:, :3]
                values = rgb * factor
                if rgb.dtype.kind == "f":
                    rgb[:] = values
                else:
                    rgb[:] = np.clip(np.rint(values), 0, np.iinfo(rgb.dtype).max)
            else:
                # Normalized bytes with an opaque fourth channel for alignment.
                colors = np.full((n, 4), 255, dtype=np.uint8)
                colors[:, :3] = np.clip(np.rint(factor * 255), 0, 255)
                attrs["COLOR_0"] = len(accessors)
                accessors.append(dict(bufferView=len(views), componentType=5121,
                                      normalized=True, type="VEC4", count=n))
                views.append(dict(buffer=0, target=34962, byteLength=colors.nbytes,
                                  byteOffset=len(binary) + len(extra)))
                extra.extend(colors.tobytes())

    eyes = [m for m in doc["materials"] if m["name"].startswith(("deep_Iris", "Eyes  |"))]
    assert eyes and any(m["name"].startswith(GROUPS[0]) for m in doc["meshes"])
    skin_ids = {i for i, m in enumerate(doc["materials"]) if m["name"] == "skin"}
    if skin_ids:
        face_nose = 0
        for mesh in doc["meshes"]:
            for prim in mesh["primitives"]:
                if prim.get("material") not in skin_ids:
                    continue
                over = int((array(prim["attributes"]["POSITION"])[:, 2] > 0.101).sum())
                if mesh["name"].startswith("Face"):
                    face_nose += over
                else:
                    assert over == 0, f"Unexpected skin vertex past z=0.101 on {mesh['name']}"
        assert face_nose > 0, "Expected Face skin vertices past z=0.101 for nose shading"
    for material in eyes:
        material["pbrMetallicRoughness"]["roughnessFactor"] = 0.24
        material["extensions"]["KHR_materials_specular"]["specularFactor"] = 1.0
    doc["asset"].setdefault("extras", {})["avatarAO"] = "COLOR_0"
    total = len(binary) + len(extra)
    doc["buffers"][0]["byteLength"] = total
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    header += b" " * (-len(header) % 4)
    with target.open("xb") as output:
        output.write(struct.pack("<4sIII4s", magic, 2, 28 + len(header) + total, len(header), tag))
        output.write(header)
        output.write(struct.pack("<I4s", total, b"BIN\0"))
        output.write(binary)
        output.write(extra)


if __name__ == "__main__":
    bake(*map(Path, sys.argv[sys.argv.index("--") + 1:]))
