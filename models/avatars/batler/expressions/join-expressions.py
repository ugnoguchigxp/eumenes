"""Keep the released clip samplers, replacing only the head's weight channels."""
import copy
import json
import struct
import sys
from pathlib import Path

import numpy as np

skin, old, curves, label_path, output, profile = map(Path, sys.argv[sys.argv.index("--") + 1 :])
HEAD = "01  Head • continuous face"
REMOVED = "01  Cupid’s bow • smile"


def glb(file):
    raw = file.read_bytes()
    magic, version, length, json_length, kind = struct.unpack_from("<4sIIII", raw)
    assert (magic, version, length, kind) == (b"glTF", 2, len(raw), 0x4E4F534A)
    binary_length, binary_kind = struct.unpack_from("<II", raw, 20 + json_length)
    assert binary_kind == 0x004E4942 and binary_length == len(raw) - 28 - json_length
    return json.loads(raw[20:20 + json_length]), raw[28 + json_length:]


document, new_binary = glb(skin)
previous, source = glb(old)
body = bytearray(new_binary)
lookup = {node["name"]: index for index, node in enumerate(document["nodes"])}
old_nodes = previous["nodes"]
assert len(lookup) == len(document["nodes"])
assert len(document["skins"]) == len(previous["skins"]) == 1
old_joints = previous["skins"][0]["joints"]
new_joints = document["skins"][0]["joints"]
assert len(old_joints) == len(new_joints) == 68
for index, name in zip(old_joints, [document["nodes"][j]["name"] for j in new_joints]):
    assert old_nodes[index]["name"] == name
    for key, identity in (("translation", [0, 0, 0]), ("rotation", [0, 0, 0, 1]), ("scale", [1, 1, 1])):
        assert np.allclose(old_nodes[index].get(key, identity),
                           document["nodes"][lookup[name]].get(key, identity), atol=1e-6), (name, key)
for material in document["materials"]:
    material["name"] = material["name"].replace("Midnight wool", "Navy wool")

transferred_views = {}
transferred_accessors = {}


def append_view(data, template):
    body.extend(b"\0" * (-len(body) % 4))
    view = dict(template, buffer=0, byteOffset=len(body), byteLength=len(data))
    body.extend(data)
    document["bufferViews"].append(view)
    return len(document["bufferViews"]) - 1


def copy_accessor(index):
    if index not in transferred_accessors:
        acc = copy.deepcopy(previous["accessors"][index])
        assert "sparse" not in acc
        view_index = acc["bufferView"]
        if view_index not in transferred_views:
            view = previous["bufferViews"][view_index]
            begin = view.get("byteOffset", 0)
            end = begin + view["byteLength"]
            transferred_views[view_index] = append_view(source[begin:end], view)
        acc["bufferView"] = transferred_views[view_index]
        document["accessors"].append(acc)
        transferred_accessors[index] = len(document["accessors"]) - 1
    return transferred_accessors[index]


def floats(values, bounds=False):
    values = np.asarray(values, dtype="<f4")
    assert values.ndim == 1 and np.isfinite(values).all()
    record = dict(bufferView=append_view(values.tobytes(), {}), componentType=5126,
                  count=len(values), type="SCALAR")
    if bounds:
        record.update(min=[float(values.min())], max=[float(values.max())])
    document["accessors"].append(record)
    return len(document["accessors"]) - 1


labels = json.loads(label_path.read_text())["motions"]
face_frames = json.loads(curves.read_text())["clips"]
head_index = lookup[HEAD]
targets = document["meshes"][document["nodes"][head_index]["mesh"]]["extras"]["targetNames"]
animations = []
for old_animation in previous["animations"]:
    name = old_animation["name"]
    samplers, channels = [], []
    for item in old_animation["channels"]:
        target = dict(item["target"])
        old_name = old_nodes[target["node"]]["name"]
        if old_name in (HEAD, REMOVED) and target["path"] == "weights":
            continue
        sampler = dict(old_animation["samplers"][item["sampler"]])
        for field in ("input", "output"):
            sampler[field] = copy_accessor(sampler[field])
        target["node"] = lookup[old_name]
        channels.append(dict(sampler=len(samplers), target=target))
        samplers.append(sampler)
    clip = face_frames[name]
    weights = clip["face"][HEAD]
    assert set(weights) == set(targets)
    frame_count = clip["samples"]
    values = np.asarray([weights[key] for key in targets]).T
    assert values.shape == (frame_count, len(targets))
    channels.append(dict(sampler=len(samplers), target=dict(node=head_index, path="weights")))
    samplers.append(dict(input=floats(np.arange(frame_count) / 30, bounds=True),
                         output=floats(values.ravel()), interpolation="LINEAR"))
    animations.append(dict(name=name, channels=channels, samplers=samplers))
assert {a["name"] for a in animations} == {motion["clip"] for motion in labels}
document["animations"] = animations
document["buffers"][0]["byteLength"] = len(body)

settings = dict(version=1, focus=[0, 1.69, .021], portraitHeight=1.095,
                follow="Thorax_JNT", motions=labels, inputs=[])
facial = {"Eye_R_JNT", "Eye_L_JNT", "Brow_R_JNT", "Brow_L_JNT"}


def shape(identifier, label, target, values, default, interval=(0, 1)):
    nodes = []
    for node in document["nodes"]:
        if "mesh" in node and target in document["meshes"][node["mesh"]].get("extras", {}).get("targetNames", []):
            nodes.append(dict(name=node["name"], targetName=target, weights=values))
            facial.add(node["name"])
    assert nodes, target
    settings["inputs"].append(dict(id=identifier, label=label, range=interval, default=default, targets=nodes))


shape("ParamEyeLOpen", "左目の開き", "Blink.L", [1, 0], 1)
shape("ParamEyeROpen", "右目の開き", "Blink.R", [1, 0], 1)
shape("ParamMouthOpenY", "口の開き", "ParamMouthOpenY", [0, 1], 0)
shape("ParamMouthForm", "口角", "Mouth form", [-1, 1], 0, (-1, 1))
shape("SpeechSpread", "口の横開き", "SpeechSpread", [0, 1], 0)
shape("SpeechRound", "口の丸め", "SpeechRound", [0, 1], 0)
shape("SoftSurprise", "控えめな驚き", "SoftSurprise", [0, 1], 0)
settings["expressionNodes"] = sorted(facial)
profile.write_text(json.dumps(settings, ensure_ascii=False, indent=2))
header = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
output.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(header) + len(body),
                               len(header), 0x4E4F534A) + header
                   + struct.pack("<II", len(body), 0x004E4942) + body)
print("Retained", len(animations), "clips and", len(new_joints), "joints with their original samplers.")
