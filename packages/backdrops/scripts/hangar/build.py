"""Builds the machine that stands in the hangar, and writes each of its files as plain lists (make.ts packs them):
    -- <out directory> [file...]

It is traced from a sheet of three views (./tools.py) as some forty pieces, each its armour and its frame. Any of its
groups may stand there with the armour off while the others wear theirs: each is written once with it and once without,
what can be seen from the way in any such company (./cut.py), and of some the armour alone, as it hangs from a crane.
Without names it writes all of them.
"""
import json
import math
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
for tools_ in (here.parent / "megacity", here):
    sys.path.insert(0, str(tools_))

import bpy  # noqa: E402
from mathutils import Vector as V  # noqa: E402

from cut import dump, joined, lamplit, looked, openness, roofed, tree_of  # noqa: E402
from machine import machine  # noqa: E402
from tools import MATS  # noqa: E402

began = time.time()
args = sys.argv[sys.argv.index("--") + 1:]
out = Path(args[0])
out.mkdir(parents=True, exist_ok=True)
wanted = set(args[1:])

#: Degrees that the open hatch hangs forward.
TILT = 104
#: What keeps its plates with the armour off, in bare metal.
STAYS = ("hips", "head", "foot", "ankle")
#: The files, and the pieces in each: with the armour on, off, and the armour alone.
WHOLE = {
    "head": ["neck", "head"], "torso": ["chest"], "hatch": ["hatch"], "belly": ["belly"], "hips": ["hips"], "pack": ["pack"], "bells": ["bells"], "cabin": ["cabin"],
    "shoulder": ["shoulder"], "upperarm": ["upperarm"], "forearm": ["forearm"], "hand": ["hand"], "thigh": ["thigh"], "shin": ["shin"], "foot": ["foot", "ankle"]}
BARE = {
    "barehead": ["neck", "head"], "baretorso": ["chest"], "barecabin": ["cabin", "hatch"], "barepack": ["pack", "bells"], "barebelly": ["belly"], "barehips": ["hips"],
    "barearm": ["shoulder", "upperarm"], "barehand": ["forearm", "hand"], "barethigh": ["thigh"], "bareshin": ["shin"], "barefoot": ["foot", "ankle"]}
PLATES = {"platechest": ["chest"], "platearm": ["shoulder", "upperarm"], "platehand": ["forearm"], "platethigh": ["thigh"], "plateshin": ["shin"]}
#: What takes its armour off together (../../src/parts/hangar/machines.ts, `groups`).
GROUPS = [["neck", "head"], ["chest", "cabin", "hatch"], ["belly"], ["hips"], ["pack", "bells"], ["shoulder", "upperarm"], ["forearm", "hand"], ["thigh"], ["shin"], ["foot", "ankle"]]
#: What is left of a frame's triangles, and of all from afar.
FRAME, FAR = 0.5, 0.047
#: Metres off the middle of the way that it stands, looking straight at it (../../src/parts/hangar/kinds.ts, `ASIDE`).
AT = 7.4
#: Where one may be, seen from it: along the way, off the way's middle, and how high.
EYES = [V((y, -AT + x, z)) for z in (1.6, 14.4) for y in (-30, -14, -6.5, -2, 2, 6.5, 14, 30) for x in ((-2.4, 0, 2.4) if z < 2 else (0,))]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
scene = bpy.context.scene
materials = [bpy.data.materials.new(name) for name in MATS]
made = machine(materials)
pieces = [o for o in scene.objects if o.type == "MESH"]


def piece_of(o):
    return o.name.split(".")[0].removesuffix("-bones")


def armoured(o):
    """Whether it is there with the armour on, and whether with it off."""
    inner = o.name.split(".")[0].endswith("-bones")
    return not inner, o["kind"] == "frame" or piece_of(o) in STAYS


def posed(bare, hatch=0):
    """Those of the pieces that are there with the armour of `bare` off; the hatch hangs `hatch` degrees open."""
    made["hatch"][0].rotation_euler = (math.radians(hatch), 0, 0)
    bpy.context.view_layer.update()
    return [o for o in pieces if armoured(o)[piece_of(o) in bare]]


def merged(into, more):
    for name, found in more.items():
        into.setdefault(name, set()).update(found)


def of(objects, names):
    return [o for o in objects if piece_of(o) in names]


def say(name, shape, far):
    print(f"[file] {name}: triangles {len(shape.tris)}, corners {len(shape.p)}, from afar {len(far.tris)}, {time.time() - began:.0f} s", flush=True)


def write(name, near, far):
    (out / f"{name}.json").write_text(json.dumps({"near": near, "far": far, "pieces": []}))


def near_share(o):
    return FRAME if o["kind"] == "frame" else 1


WHOLE, BARE, PLATES = ({k: v for k, v in files.items() if not wanted or k in wanted} for files in (WHOLE, BARE, PLATES))
everything = [name for group in GROUPS for name in group]
seen = {}
# (What is hidden as it stands whole shows where its neighbours' armour is off.)
for group in GROUPS:
    there = posed([name for name in everything if name not in group])
    merged(seen, looked(of(there, group), tree_of(there), EYES))
opened = posed([], TILT)
open_tree = tree_of(opened)
merged(seen, looked(opened, open_tree, EYES))
hatch_open = made["hatch"][0].matrix_world.copy()
closed = posed([])
closed_tree = tree_of(closed)
hatch_closed = made["hatch"][0].matrix_world.copy()
merged(seen, looked(closed, closed_tree, EYES))
swing = hatch_open @ hatch_closed.inverted()
print(f"[seen] {time.time() - began:.0f} s", flush=True)
for name, names in WHOLE.items():
    dumps = []
    shapes = [joined(of(closed, names), seen, share) for share in (near_share, lambda o: FAR)]
    for shape in shapes:
        inside = name == "cabin"
        if inside:
            open_ = openness(shape, open_tree)
        else:
            open_ = [max(pair) for pair in zip(openness(shape, closed_tree), openness(shape, open_tree, swing if name == "hatch" else None) if name in ("hatch", "torso") else [0.0] * len(shape.p))]
        lamps = roofed(shape, open_tree if inside else closed_tree)
        dumps.append(dump(shape, open_, lamps, lamplit(shape, open_tree) if inside else None))
    say(name, *shapes)
    write(name, *dumps)
if BARE:
    bare = posed(everything)
    bare_tree = tree_of(bare)
    seen = looked(bare, bare_tree, EYES)
for name, names in BARE.items():
    shapes = [joined(of(bare, names), seen, share) for share in (near_share, lambda o: FAR)]
    say(name, *shapes)
    write(name, *(dump(shape, openness(shape, bare_tree), roofed(shape, bare_tree), instead={"white": "bone", "green": "bone"}) for shape in shapes))
# The armour alone, seen from all round: it hangs beside the machine, or stands on the floor.
for name, names in PLATES.items():
    there = [o for o in of(posed([]), names) if o["kind"] == "armour" and not o.name.split(".")[0].endswith("-bones")]
    if any(".L" in o.name for o in there):
        there = [o for o in there if ".L" in o.name]
    middle = sum((o.matrix_world @ V(c) for o in there for c in o.bound_box), V((0, 0, 0))) / (8 * len(there))
    around = [middle + V((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))) * 12 for e in (-0.7, -0.2, 0.3, 0.9) for a in (math.tau * k / 10 for k in range(10))]
    tree = tree_of(there)
    seen = looked(there, tree, around)
    shapes = [joined(there, seen, share) for share in (near_share, lambda o: FAR)]
    say(name, *shapes)
    write(name, *(dump(shape, openness(shape, tree), roofed(shape, tree)) for shape in shapes))
at = hatch_closed.translation
print(f"[hinge] y {at.z:.4f} z {-at.y:.4f}, tilt {TILT}")
