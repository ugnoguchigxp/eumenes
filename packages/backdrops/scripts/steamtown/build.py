"""Builds the steampunk town's props and writes each as plain lists (make.ts packs them):
    blender -b --factory-startup --python-exit-code 1 -P build.py -- <out directory> [name...]

The tools are the megacity's (../megacity/kit.py).
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "megacity"))
sys.path.insert(0, str(here))

import kit  # noqa: E402

import greens  # noqa: E402
import iron  # noqa: E402
import mast  # noqa: E402
import seats  # noqa: E402
import stonework  # noqa: E402
import stores  # noqa: E402

makers = {
    **stores.makers,
    **greens.makers,
    **seats.makers,
    **iron.makers,
    **stonework.makers,
    **mast.makers,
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


def finished(mesh, planes=(), reach=0.3, ends=None):
    """Shaded, and written out as lists. `ends`: (axis, length) of a piece laid end to end."""
    copies = []
    if ends:
        axis, length = ends
        copies = [tuple(s * length if k == axis else 0.0 for k in range(3)) for s in (-1, 1)]
    open_, lit = kit.openness(mesh, planes, reach, copies)
    if ends:
        join_ends(mesh, open_, *ends)
    return kit.dump(mesh, open_, lit)


def build(name):
    """Near by with the pieces that stand in it over and over, and plain for far off."""
    near, about = makers[name](False)
    far, far_about = makers[name](True)
    pieces = [{
        "shape": finished(piece),
        "places": [[*place, kit.light_at(near, place[:3])] for place in places],
    } for piece, places in near.repeats]
    return {"near": finished(near, **about), "far": finished(far, **far_about), "pieces": pieces}


arguments = sys.argv[sys.argv.index("--") + 1:]
out = Path(arguments[0])
out.mkdir(parents=True, exist_ok=True)
for name in arguments[1:] or list(makers):
    shapes = build(name)
    (out / f"{name}.json").write_text(json.dumps(shapes))
    print(name, len(shapes["near"]["index"]) // 3, len(shapes["far"]["index"]) // 3)
