"""What melts the scrap down, each a file of its own as plain lists (make.ts packs them):
    -- <out directory> [name...]

In metres, +z up, the front (to the way) to -y, each about its middle on the floor. All of it is the same to its left
and to its right, for it stands on either side of the way. What glows in it is put there by ../../src/parts/hangar/scrap.ts.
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

import tools  # noqa: E402
from cut import dump, joined, looked, openness, roofed, tree_of  # noqa: E402
from metres import K, UP, X, block, m, pipe, sheet, turned  # noqa: E402
from tools import MATS, Part, loft  # noqa: E402

began = time.time()
args = sys.argv[sys.argv.index("--") + 1:]
out = Path(args[0])
out.mkdir(parents=True, exist_ok=True)
wanted = set(args[1:])
TAU = math.tau


def ring(part, r, z, thick, mat, seg=20, y=0.0):
    """A pipe laid round it."""
    pipe(part, [(math.sin(TAU * k / seg) * r, y - math.cos(TAU * k / seg) * r, z) for k in range(seg + 1)], thick, mat, 6)


def about(part, a, r0, r1, wide, z0, z1, mat, bevel=0.6, slope=0.0):
    """A block that stands out from r0 to r1 at the angle `a` from the front; its outer face is `slope` further out at the top."""
    u, w = V((math.sin(a), -math.cos(a), 0)), V((math.cos(a), math.sin(a), 0))
    loft(part, [[(u * (r + (slope if k else 0) * (r == r1)) + w * s + V((0, 0, z))) * K for r, s in ((r0, -wide / 2), (r0, wide / 2), (r1, wide / 2), (r1, -wide / 2))] for k, z in enumerate((z0, z1))], mat, bevel=bevel)


# ---- The furnace: five metres across, its rim 4.5 m up --------------------------------------------------
#: The door on either side: half as wide, from where to where; its frame stands out so far. The spout's lip: how far out and how high.
DOOR, FRAME = (0.72, 3.0, 4.2), 2.98
LIP = (3.62, 2.08)


def furnace(d):
    # The cradle it is tipped in: two rockers on their beds.
    for x in (-1.55, 1.55):
        block(d, x - 0.42, x + 0.42, -2.3, 2.3, 0.0, 0.34, "dark", 1.4, 0.5)
        arc = [(2.15 * math.sin(a), 2.5 - 2.12 * math.cos(a)) for a in (math.radians(k) for k in range(-52, 53, 13))]
        sheet(d, [*arc, (1.7, 1.75), (-1.7, 1.75)], x - 0.2, x + 0.2, "ochre", 1.2, 0.4)
    # Its vessel: a dish below, plates above it.
    turned(d, (0, 0, 0), UP, ((0, 0.98), (1.1, 1.04), (1.8, 1.3), (2.24, 1.72), (2.42, 2.12), (2.62, 2.12), (2.62, 2.3), (2.44, 2.3), (2.44, 4.24), (2.66, 4.24), (2.66, 4.44), (2.3, 4.44)), "gray", 28,
           ["dark", "dark", "dark", "dark", "steel", "steel", "steel", "gray", "steel", "steel", "steel"])
    for z, r in ((2.62, 0.055), (3.96, 0.075), (4.1, 0.055)):
        # (Water runs round it. They stop at the doors' frames, which hide where they end.)
        for side in (1, -1):
            for a0, a1 in ((0.0, 1.22), (1.92, math.pi)):
                pipe(d, [(side * math.sin(a) * 2.53, -math.cos(a) * 2.53, z) for a in (a0 + (a1 - a0) * k / 7 for k in range(8))], r, "dark", 6)
    for k in range(20):
        a = TAU * (k + 0.5) / 20
        if abs(abs(math.sin(a)) - 1) > 0.09:
            about(d, a, 2.38, 2.56, 0.11, 2.3, 4.24, "gray", 0.5)
    # A door on either side, in a heavy frame.
    half, low, high = DOOR
    for sx in (1, -1):
        for y in (-1, 1):
            block(d, *sorted((sx * 2.2, sx * FRAME)), *sorted((y * half, y * (half + 0.24))), low - 0.22, high + 0.24, "ochre", 1.2, 0.5)
        block(d, *sorted((sx * 2.2, sx * FRAME)), -half, half, high, high + 0.24, "ochre", 1.0, 0.5)
        block(d, *sorted((sx * 2.2, sx * (FRAME + 0.16))), -half, half, low - 0.22, low, "steel", 1.0)
        block(d, *sorted((sx * 2.3, sx * 2.46)), -half, half, low, high, "coke", 0)
        # The lid that shuts it, drawn up on two chains.
        block(d, *sorted((sx * (FRAME + 0.02), sx * (FRAME + 0.16))), -half - 0.06, half + 0.06, high + 0.02, high + 0.66, "hull", 1.0, 0.6)
    # The spout: a trough of brick in iron, from the hole in its side.
    far, lip = LIP
    fall = 0.17
    def across(y, half_, z0, z1):
        return [m(x, y, z) for x, z in ((-half_, z0), (half_, z0), (half_, z1), (-half_, z1))]
    for a0, a1, z0, z1, mat in ((-0.42, 0.42, -0.36, -0.1, "dark"), (0.24, 0.42, -0.1, 0.16, "brick"), (-0.42, -0.24, -0.1, 0.16, "brick")):
        loft(d, [[m(x, -y, lip + (far - y) * fall + z) for x, z in ((a0, z0), (a1, z0), (a1, z1), (a0, z1))] for y in (2.1, far)], mat, bevel=0.8)
    loft(d, [across(-2.3, 0.62, 1.95, 2.95), across(-2.62, 0.5, 2.05, 2.85)], "steel", bevel=1.0, bolts=0.6)
    loft(d, [across(-2.6, 0.24, 2.18, 2.62), across(-2.66, 0.24, 2.18, 2.62)], "coke", bevel=0)
    for sx in (1, -1):
        # Struts below it, and rams that tip the whole.
        pipe(d, [(sx * 0.3, -far + 0.35, lip - 0.24), (sx * 0.3, -2.2, 1.6)], 0.06, "steel", 6)
        tools.piston(d, m(sx * 0.85, -2.05, 0.16), m(sx * 0.85, -1.86, 1.72), 0.15 * K, mat="dark")
        block(d, sx * 0.85 - 0.24, sx * 0.85 + 0.24, -2.3, -1.8, 0.0, 0.18, "dark", 0.8)


#: The electrodes: where in the lid, and how high up each is held. (The one in front lies between the arms of the others.)
RODS = ((0.0, -0.58, 7.3), (-0.56, 0.36, 6.7), (0.56, 0.36, 6.7))
MAST = 3.0


def furnacetop(d):
    turned(d, (0, 0, 0), UP, ((2.6, 4.44), (2.6, 4.62), (2.42, 4.66), (2.05, 4.92), (1.25, 5.16), (1.12, 5.18), (1.12, 5.32), (0, 5.36)), "gray", 28,
           ["steel", "steel", "gray", "gray", "steel", "steel", "brick"])
    for k in range(12):
        a = TAU * (k + 0.5) / 12
        u, w = V((math.sin(a), -math.cos(a), 0)), V((math.cos(a), math.sin(a), 0))
        loft(d, [[(u * r + w * s + V((0, 0, z + by))) * K for s, by in ((-0.05, -0.06), (0.05, -0.06), (0.05, 0.07), (-0.05, 0.07))] for r, z in ((1.15, 5.18), (2.05, 4.92), (2.5, 4.64))], "steel", bevel=0)
    for x, y, z in RODS:
        turned(d, (x, y, 5.3), UP, ((0.34, 0), (0.34, 0.12), (0.27, 0.22), (0.21, 0.22)), "steel", 14)
        turned(d, (x, y, 0), UP, ((0.2, 5.4), (0.2, z + 0.7), (0.2, z + 1.05), (0.17, z + 1.08), (0.0, z + 1.08)), "coke", 14)
        # The clamp round it, and the arm that it hangs from.
        turned(d, (x, y, z), UP, ((0.21, 0), (0.33, 0), (0.33, 0.34), (0.21, 0.34)), "steel", 12)
        side = x * 1.55
        def plan(y_, x_, half, z0, z1):
            return [m(x_ + a, y_, b) for a, b in ((-half, z0), (half, z0), (half, z1), (-half, z1))]
        loft(d, [plan(y + 0.22, x, 0.13, z + 0.04, z + 0.3), plan(y + 0.9, x + (side - x) * 0.4, 0.14, z - 0.02, z + 0.36), plan(MAST + 0.3, side, 0.17, z - 0.08, z + 0.42)], "ochre", bevel=0.8, bolts=0.4)
        # Its mast, which goes up and down in a sleeve, and the cables from the wall.
        block(d, side - 0.19, side + 0.19, MAST - 0.19, MAST + 0.19, 3.4, z + 0.6, "steel", 0.8)
        block(d, side - 0.29, side + 0.29, MAST - 0.29, MAST + 0.29, 0.0, 3.7, "ochre", 1.0, 0.4)
        for by in (-0.09, 0.09):
            tools.cable(d, [m(side + by, MAST + 0.3, z + 0.2), m(side + by, MAST + 1.0, z - 0.7), m(side + by, MAST + 1.9, z - 0.9), m(side + by, MAST + 2.6, z - 0.3)], 0.055 * K, "coke", seg=5)
    block(d, -1.3, 1.3, MAST - 0.42, MAST + 0.42, 0.0, 0.3, "dark", 1.0, 0.4)
    # The smoke goes out through the lid beside them, and through the wall.
    line = [(1.42, 0.62, 4.9), (1.42, 0.62, 5.5), (1.42, 0.86, 5.98), (1.42, 1.4, 6.18), (1.42, 5.6, 6.18)]
    pipe(d, line, 0.46, "gray", 14)
    for y in (1.5, 3.3, 5.1):
        turned(d, (1.42, y, 6.18), (0, 1, 0), ((0.46, 0), (0.55, 0), (0.55, 0.12), (0.46, 0.12)), "steel", 14)
    turned(d, (1.42, 0.62, 4.86), UP, ((0.6, 0), (0.6, 0.1), (0.46, 0.14)), "steel", 14)
    for y in (3.3,):
        pipe(d, [(1.42, y + 0.06, 5.7), (1.42, y + 0.06, 0.0)], 0.09, "steel", 8)


# ---- What the melt goes on in ---------------------------------------------------------------------------
def ladle(d):
    """A bucket on a car for rails 1.44 m apart; its rim is 1.26 m up, and brick lies inside it."""
    for y in (-0.72, 0.72):
        block(d, -1.5, 1.5, y - 0.11, y + 0.11, 0.26, 0.5, "ochre", 1.0, 0.5)
        for x in (-1.0, 1.0):
            turned(d, (x, y - 0.07, 0.22), (0, 1, 0), ((0, 0), (0.22, 0), (0.22, 0.14), (0, 0.14)), "steel", 14)
    for sx in (1, -1):
        block(d, *sorted((sx * 1.28, sx * 1.5)), -0.61, 0.61, 0.28, 0.48, "ochre", 1.0)
        block(d, *sorted((sx * 1.5, sx * 1.62)), -0.3, 0.3, 0.3, 0.46, "dark", 0.8)
        # It hangs in two forks by its pins.
        for y in (-0.2, 0.2):
            block(d, *sorted((sx * 1.16, sx * 1.36)), y - 0.07, y + 0.07, 0.48, 0.98, "ochre", 0.6)
        turned(d, (sx * 0.8, 0, 0.88), X * sx, ((0.17, 0), (0.17, 0.2), (0.11, 0.2), (0.11, 0.6), (0.16, 0.6), (0.16, 0.66), (0, 0.66)), "steel", 12)
    turned(d, (0, 0, 0), UP, ((0, 0.36), (0.62, 0.36), (0.76, 0.46), (0.86, 0.8), (0.93, 0.8), (0.95, 0.96), (0.9, 0.96), (0.95, 1.14), (1.03, 1.14), (1.03, 1.26), (0.88, 1.26), (0.84, 1.08), (0, 1.08)), "gray", 24,
           ["dark", "dark", "gray", "steel", "steel", "steel", "gray", "steel", "steel", "brick", "brick", "coke"])


def mould(d):
    """Cast iron, 0.66 m along the way and 1.7 m across it; what is poured in stands up to 0.36 m."""
    def level(z, a, b):
        return [m(x, y, z) for x, y in ((-a, -b), (a, -b), (a, b), (-a, b))]
    loft(d, [level(0.0, 0.3, 0.82), level(0.36, 0.33, 0.85), level(0.42, 0.33, 0.85), level(0.42, 0.25, 0.76), level(0.3, 0.21, 0.71)], "dark", bevel=0.5)
    for y in (-0.5, 0.5):
        block(d, -0.35, 0.35, y - 0.05, y + 0.05, 0.02, 0.38, "dark", 0.4)
    for sy in (1, -1):
        pipe(d, [(-0.14, sy * 0.84, 0.16), (-0.14, sy * 0.95, 0.18), (0.14, sy * 0.95, 0.18), (0.14, sy * 0.84, 0.16)], 0.025, "steel", 6)


def ingots(d):
    """Four layers of four on two bearers, each across the one below: 1 m square and 0.76 m high."""
    for y in (-0.32, 0.32):
        block(d, -0.52, 0.52, y - 0.06, y + 0.06, 0.0, 0.1, "dark", 0.4)
    dice = tools.Dice(17)
    for row in range(4):
        for k in range(4):
            if row == 3 and k == 3:
                continue
            z = 0.1 + 0.165 * row
            mid, off = -0.375 + 0.25 * k + (dice() - 0.5) * 0.02, (dice() - 0.5) * 0.05
            def level(z_, a, b):
                spots = ((-a, -b), (a, -b), (a, b), (-a, b))
                return [m(mid + x, off + y, z_) if row % 2 else m(off + y, mid + x, z_) for x, y in spots]
            loft(d, [level(z, 0.115, 0.5), level(z + 0.03, 0.118, 0.503), level(z + 0.163, 0.082, 0.455)], "ingot", bevel=0.35)


def slagpot(d):
    turned(d, (0, 0, 0), UP, ((0, 0.18), (0.4, 0.18), (0.56, 0.3), (0.86, 0.98), (0.96, 0.98), (0.97, 1.06), (0.9, 1.06), (1.0, 1.3), (1.0, 1.36), (0.9, 1.36), (0.84, 1.2), (0.4, 1.27), (0, 1.24)), "dark", 20,
           ["dark", "dark", "dark", "steel", "steel", "steel", "dark", "steel", "steel", "dark", "coke", "coke"])
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        about(d, a, 0.3, 0.74, 0.16, 0.0, 0.62, "dark", 0.8)
    for sx in (1, -1):
        turned(d, (sx * 0.8, 0, 0.92), X * sx, ((0.13, 0), (0.13, 0.36), (0.18, 0.36), (0.18, 0.42), (0, 0.42)), "steel", 12)


MADE = (furnace, furnacetop, ladle, mould, ingots, slagpot)
#: What is left of their triangles from afar: this share, but never fewer than so many.
FAR, LEAST = 0.06, 90
#: From where they are seen: always from the way before them, however far along it, and never from behind.
EYES = [V((x, y, 1.6)) for y in (-5.4, -7.6, -10.4, -14) for x in (-30, -15, -8, -4, -1.5, 1.5, 4, 8, 15, 30)]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
materials = [bpy.data.materials.new(name) for name in MATS]
parts = {make.__name__: Part(make.__name__, m(0, 0, 0)) for make in MADE}
for make in MADE:
    make(parts[make.__name__])
tools.objects(parts.values(), materials)
bpy.context.view_layer.update()
pieces = {name: [o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.split(".")[0] == name] for name in parts}
ground = bpy.data.meshes.new("ground")
ground.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
ground = bpy.data.objects.new("ground", ground)
bpy.context.scene.collection.objects.link(ground)
bpy.context.view_layer.update()
for name, there in pieces.items():
    if wanted and name not in wanted:
        continue
    # (The furnace and its lid are always together.)
    whose = [*pieces["furnace"], *pieces["furnacetop"]] if name.startswith("furnace") else there
    tree = tree_of([*whose, ground])
    seen = looked(there, tree, EYES)
    whole = joined(there, seen, lambda o: 1)
    share = min(1, max(FAR, LEAST / len(whole.tris)))
    shapes = [whole, joined(there, seen, lambda o: share)]
    print(f"[file] {name}: triangles {len(shapes[0].tris)}, corners {len(shapes[0].p)}, from afar {len(shapes[1].tris)}, {time.time() - began:.0f} s", flush=True)
    near, far = (dump(shape, openness(shape, tree), roofed(shape, tree)) for shape in shapes)
    (out / f"{name}.json").write_text(json.dumps({"near": near, "far": far, "pieces": []}))
