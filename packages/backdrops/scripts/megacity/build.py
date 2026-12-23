"""Builds the megacity's props and writes each as plain lists (make.ts packs them):
    blender -b --factory-startup --python-exit-code 1 -P build.py -- <out directory> [name...]
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import kit  # noqa: E402
import street  # noqa: E402
import wall  # noqa: E402

makers = {
    "cooler": wall.cooler,
    "pod": wall.pod,
    "lamp": street.lamp,
    "vending": street.vending,
    "stall": street.stall,
    "bin": street.bin_,
    "pipes": wall.pipes,
    "cables": wall.cables,
}


def join_ends(mesh, values, axis, length):
    """Gives the corners that meet between two pieces laid end to end one and the same value."""
    half = [0.0, length] if axis == 1 else [-length / 2, length / 2]

    def key(i):
        p, n = mesh.p[i], mesh.n[i]
        return tuple(round(v, 3) for k, v in enumerate(p) if k != axis) + tuple(
            round(v, 1) for k, v in enumerate(n) if k != axis)

    low = {key(i): i for i, p in enumerate(mesh.p) if abs(p[axis] - half[0]) < 1e-4}
    for i, p in enumerate(mesh.p):
        if abs(p[axis] - half[1]) < 1e-4 and key(i) in low:
            j = low[key(i)]
            values[i] = values[j] = (values[i] + values[j]) / 2


def build(name, far):
    mesh, wear, shading = makers[name](far)
    colours = kit.weathered(mesh, **wear)
    open_ = kit.openness(mesh, **shading)
    if "period" in wear:
        join_ends(mesh, open_, *wear["period"])
    return kit.dump(mesh, colours, open_)


arguments = sys.argv[sys.argv.index("--") + 1:]
out = Path(arguments[0])
out.mkdir(parents=True, exist_ok=True)
for name in arguments[1:] or list(makers):
    shapes = {"near": build(name, False), "far": build(name, True)}
    (out / f"{name}.json").write_text(json.dumps(shapes))
    print(name, {k: len(v["index"]) // 3 for k, v in shapes.items()})
