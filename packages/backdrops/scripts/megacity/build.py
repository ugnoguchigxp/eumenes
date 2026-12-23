"""Builds the megacity's props and writes each as plain lists (make.ts packs them):
    blender -b --factory-startup --python-exit-code 1 -P build.py -- <out directory> [name...]
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import kerb  # noqa: E402
import kit  # noqa: E402
import market  # noqa: E402
import stall  # noqa: E402
import wall  # noqa: E402

makers = {
    **wall.makers,
    **kerb.makers,
    **market.makers,
    **stall.makers,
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


def finished(mesh, planes=(), reach=0.3, copies=(), ends=None, cool=0.0):
    """Shaded and lit by its own lamps. `ends`: (axis, length) of a piece laid end to end."""
    open_, lit = kit.openness(mesh, planes, reach, copies)
    if ends:
        join_ends(mesh, open_, *ends)
    return kit.dump(mesh, open_, lit, cool)


def build(name):
    """Near by with the pieces that stand in it over and over, and plain for far off."""
    near, about = makers[name](False)
    far, far_about = makers[name](True)
    pieces = []
    for piece, places in near.repeats:
        # Lit from above by one lamp; each place says how brightly.
        piece.lamps.append(((0.1, 1.0, 0.25), 1.1, 3.0))
        pieces.append({
            "shape": finished(piece, cool=about.get("cool", 0.0)),
            "places": [[*place, kit.light_at(near, place[:3])] for place in places],
        })
    return {"near": finished(near, **about), "far": finished(far, **far_about), "pieces": pieces}


arguments = sys.argv[sys.argv.index("--") + 1:]
out = Path(arguments[0])
out.mkdir(parents=True, exist_ok=True)
for name in arguments[1:] or list(makers):
    shapes = build(name)
    (out / f"{name}.json").write_text(json.dumps(shapes))
    print(name, len(shapes["near"]["index"]) // 3, len(shapes["far"]["index"]) // 3)
