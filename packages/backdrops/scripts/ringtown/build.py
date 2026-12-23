"""Builds the space station's props and writes each as plain lists (make.ts packs them):
    blender -b --factory-startup --python-exit-code 1 -P build.py -- <out directory> [name...]

The tools are the megacity's (../megacity/kit.py), and a few of the steampunk town's (../steamtown/base.py).
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
for tools in (here.parent / "megacity", here.parent / "steamtown", here):
    sys.path.insert(0, str(tools))

import kit  # noqa: E402

import crops  # noqa: E402
import fittings  # noqa: E402
import models  # noqa: E402
import tank  # noqa: E402
import works  # noqa: E402

makers = {**crops.makers, **works.makers, **fittings.makers, **models.makers, **tank.makers}


def finished(mesh, planes=(), reach=0.3):
    """Shaded, and written out as lists."""
    return kit.dump(mesh, *kit.openness(mesh, planes, reach))


def build(name):
    """Near by with the pieces that stand in it over and over, and plain for far off."""
    near, about = makers[name](False)
    far, far_about = makers[name](True)
    pieces = [{
        "shape": finished(piece, reach=about.get("reach", 0.3)),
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
