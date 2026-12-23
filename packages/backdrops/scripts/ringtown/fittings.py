"""What stands about in the station's rooms, close to where one walks: a cart, a lantern in the woods, the gate over
the works' belt, a stretcher, the water works' pump, a board that shows the way, and what is kept for a fire.
Each keeps to few corners: a file is to stay under 10,000 bytes or so, and what is there more than once is kept once."""
import math

from kit import TAU, Mesh, Stuff, V, about, bent, black, chrome, chrome_dark, graphite, ink, shade, steel, steel_light, warm_light

FLOOR = ("floor",)
SHELL = ink(204, 208, 206, stuff=Stuff.PLASTIC)
SHELL_LOW = ink(150, 156, 158, stuff=Stuff.PLASTIC)
CLOTH = ink(112, 142, 142, stuff=Stuff.CLOTH)
SHEET = ink(196, 200, 196, stuff=Stuff.CLOTH)
BLUE = ink(92, 122, 140, stuff=Stuff.PLASTIC)
HANDLE = ink(176, 128, 86, stuff=Stuff.PLASTIC)
FIRE = ink(150, 72, 60, stuff=Stuff.PLASTIC)
WOOD = ink(104, 82, 62, stuff=Stuff.WOOD_UP)
WOOD_DARK = ink(74, 60, 48, stuff=Stuff.WOOD_UP)
TEAL = ink(122, 190, 184, glow=0.8)
COOL = ink(176, 208, 218, glow=0.87)
SCREEN = ink(26, 40, 52, glow=0.27)


def caster(size):
    """A wheel in its fork, its top at `size` metres over the floor."""
    m = Mesh()
    r = size * 0.36
    m.turned((-0.014, r, 0.02), [(0.0, 0.0), (r, 0.0), (r, 0.028), (0.0, 0.028)], 10, black, axis=(1, 0, 0), smooth=30)
    for x in (-0.022, 0.022):
        m.beam((x, r, 0.02), (x, size * 0.9, 0.0), 0.006, r * 0.9, steel_light, up=(0, 0, 1))
    m.box((-0.035, size * 0.9, -0.035), (0.035, size, 0.035), steel_light, skip="+y")
    return m


def cart(far):
    """Pushed by a bar at its left end; what lies on it is the placer's."""
    m = Mesh()
    if far:
        m.box((-0.72, 0.17, -0.35), (0.72, 0.25, 0.35), SHELL)
        m.box((-0.78, 0.25, -0.28), (-0.74, 0.95, 0.28), steel, skip="-y")
        m.box((-0.6, 0.0, -0.28), (0.6, 0.17, 0.28), black, skip="+y -y")
        return m, dict(planes=FLOOR, reach=0.3)
    m.slab((-0.7, 0.19, -0.335), (0.7, 0.25, 0.335), SHELL, 0.05, steps=2)
    # A bumper of rubber runs round it.
    m.slab((-0.72, 0.172, -0.355), (0.72, 0.205, 0.355), black, 0.07, steps=2)
    frame = bent([(-0.67, 0.25, -0.28), (-0.73, 0.95, -0.28), (-0.73, 0.95, 0.28), (-0.67, 0.25, 0.28)], 0.09, 3)
    m.tube(frame, 0.016, 7, steel_light)
    m.tube([(-0.73, 0.95, -0.16), (-0.73, 0.95, 0.16)], 0.021, 7, black, cap0=True, cap1=True)
    m.beam((-0.7, 0.6, -0.28), (-0.7, 0.6, 0.28), 0.012, 0.14, SHELL_LOW)
    m.repeat(caster(0.172), [(x, 0, z, 0.5 * x * z * 20, 0, 1.0, 0.7) for x in (-0.58, 0.58) for z in (-0.26, 0.26)])
    return m, dict(planes=FLOOR, reach=0.3)


def lantern(far):
    """A post of wood by the path, its light behind slats under a small roof."""
    m = Mesh()
    if far:
        m.box((-0.06, 0.0, -0.06), (0.06, 0.6, 0.06), WOOD, skip="-y +y")
        m.box((-0.06, 0.6, -0.01), (0.06, 0.76, 0.01), warm_light, skip="-y +y -x +x")
        m.box((-0.12, 0.76, -0.12), (0.12, 0.84, 0.12), WOOD_DARK, skip="-y")
        return m, dict(planes=FLOOR, reach=0.2)
    m.box((-0.085, 0.0, -0.085), (0.085, 0.05, 0.085), graphite, skip="-y", chamfer=0.01)
    m.box((-0.06, 0.05, -0.06), (0.06, 0.58, 0.06), WOOD, skip="-y +y", chamfer=0.012)
    m.box((-0.08, 0.58, -0.08), (0.08, 0.605, 0.08), WOOD_DARK, chamfer=0.006)
    m.box((-0.045, 0.605, -0.045), (0.045, 0.755, 0.045), warm_light, skip="-y +y")
    slat = Mesh()
    slat.box((-0.008, 0.0, -0.007), (0.008, 0.15, 0.007), WOOD, skip="-y +y")
    m.repeat(slat, [(math.sin(t) * 0.068 + math.cos(t) * off, 0.605, math.cos(t) * 0.068 - math.sin(t) * off, t, 0, 1.0, 1.0)
                    for t in (0, TAU / 4, TAU / 2, TAU * 3 / 4) for off in (-0.062, 0.0)])
    # The roof: a course with its eaves, then a hip that comes to a knob.
    m.turned((0, 0, 0), [(0.1, 0.755), (0.168, 0.762), (0.17, 0.782), (0.052, 0.842), (0.0, 0.85)], 4, WOOD_DARK, turn=0.5, smooth=20)
    m.box((-0.018, 0.84, -0.018), (0.018, 0.88, 0.018), graphite, skip="-y")
    m.lamps.append(((0, 0.68, 0), 0.5, 0.12))
    return m, dict(planes=FLOOR, reach=0.2)


def scanner(far):
    """Stands over the belt (which runs along x) and looks each thing over: a hood on two legs, flaps at both its mouths."""
    m = Mesh()
    if far:
        for z in (-0.86, 0.86):
            m.box((-0.35, 0.0, z - 0.12), (0.35, 2.1, z + 0.12), SHELL, skip="-y +y")
        m.box((-0.45, 2.08, -1.0), (0.45, 2.6, 1.0), SHELL)
        m.box((-0.4, 1.56, -0.7), (0.4, 2.08, 0.7), black, skip="+y")
        return m, dict(planes=FLOOR, reach=0.5)
    for z in (-0.86, 0.86):
        m.slab((-0.33, 0.07, z - 0.11), (0.33, 2.12, z + 0.11), SHELL, 0.06, steps=2, skip="lo hi")
        m.box((-0.38, 0.0, z - 0.14), (0.38, 0.07, z + 0.14), graphite, skip="-y", chamfer=0.012)
    m.slab((-0.45, 2.08, -1.0), (0.45, 2.6, 1.0), SHELL, 0.13, axis="z", steps=3, edge=0.03)
    # A dark seam round the hood, lines of light along its lower edges, and one across its front.
    m.box((-0.452, 2.2, -0.9), (0.452, 2.215, 0.9), black, skip="-z +z -y +y")
    m.box((-0.24, 2.05, -0.62), (0.24, 2.08, 0.62), COOL, skip="+y")
    m.box((-0.28, 2.3, 0.99), (0.28, 2.36, 1.008), TEAL, skip="-z")
    # Its board on the leg one walks by.
    m.box((-0.2, 1.12, 0.96), (0.2, 1.62, 1.0), graphite, skip="-z", chamfer=0.012)
    m.box((-0.165, 1.3, 0.995), (0.165, 1.585, 1.004), SCREEN, skip="-z")
    bar = Mesh()
    bar.box((-0.016, 0.0, 0.0), (0.016, 0.1, 0.004), TEAL, skip="-z -y")
    m.repeat(bar, [(-0.12 + 0.048 * i, 1.34, 1.003, 0, 0, s, 1.0) for i, s in enumerate((0.7, 1.2, 0.9, 1.6, 1.3, 1.9))])
    for i, paint in enumerate((TEAL, HANDLE, SHELL_LOW)):
        m.box((-0.15 + 0.08 * i, 1.18, 0.998), (-0.1 + 0.08 * i, 1.23, 1.01), paint, skip="-z")
    slot = Mesh()
    slot.box((-0.17, 0.0, 0.0), (0.17, 0.018, 0.006), black, skip="-z")
    m.repeat(slot, [(0, 0.3 + 0.045 * i, 0.968, 0, 0, 1.0, 1.0) for i in range(5)])
    # Flaps of rubber, each a little askew.
    flap = Mesh()
    flap.box((-0.004, -0.5, -0.082), (0.004, 0.0, 0.082), black, skip="+y")
    m.repeat(flap, [(x + 0.012 * (-1) ** i, 2.09, -0.61 + 0.174 * i, 0.05 * math.sin(i * 2.3 + x), 0, 0.96 + 0.04 * (i % 2), 0.8)
                    for x in (-0.36, 0.36) for i in range(8)])
    return m, dict(planes=FLOOR, reach=0.5)


def stretcher(far):
    """Left by a door: its head raised, a rail on either side, a drip on its pole."""
    m = Mesh()
    if far:
        m.box((-0.95, 0.6, -0.34), (0.95, 0.78, 0.34), CLOTH)
        m.box((-0.8, 0.0, -0.26), (0.8, 0.3, 0.26), SHELL_LOW, skip="-y")
        m.box((-0.2, 0.3, -0.12), (0.2, 0.6, 0.12), SHELL_LOW, skip="-y +y")
        m.box((0.86, 0.6, -0.33), (0.89, 1.85, -0.3), steel, skip="-y")
        return m, dict(planes=FLOOR, reach=0.4)
    # The chassis: a shell between its wheels, two columns that lift it.
    m.slab((-0.72, 0.2, -0.22), (0.72, 0.31, 0.22), SHELL_LOW, 0.08, steps=2)
    m.repeat(caster(0.2), [(x, 0, z, 0.6 * x, 0, 1.0, 0.7) for x in (-0.64, 0.64) for z in (-0.2, 0.2)])
    for x in (-0.42, 0.42):
        m.turned((x, 0.3, 0), [(0.075, 0.0), (0.075, 0.16), (0.055, 0.165), (0.055, 0.31)], 10, [SHELL_LOW, chrome_dark, chrome], smooth=30)
    m.box((-0.94, 0.6, -0.3), (0.94, 0.645, 0.3), graphite, chamfer=0.01)
    # The mattress in two, a pillow, a blanket folded at its foot.
    m.slab((-0.93, 0.645, -0.31), (0.29, 0.755, 0.31), CLOTH, 0.07, steps=2, edge=0.02, skip="lo")
    start = len(m.p)
    m.slab((0.3, 0.645, -0.31), (0.95, 0.755, 0.31), CLOTH, 0.07, steps=2, edge=0.02)
    m.slab((0.55, 0.75, -0.2), (0.88, 0.83, 0.2), SHEET, 0.07, steps=2, edge=0.03, skip="lo")
    m.placed(start, about((0.3, 0.66, 0), "Z", 0.42))
    m.slab((-0.86, 0.75, -0.3), (-0.5, 0.815, 0.3), SHEET, 0.05, steps=2, edge=0.025, skip="lo")
    # Boards at its ends, rails at its sides.
    for x in (-0.985, 0.955):
        m.slab((x, 0.52, -0.3), (x + 0.03, 0.98, 0.3), SHELL, 0.09, axis="x", steps=3)
    for z in (-0.345, 0.345):
        m.tube(bent([(-0.32, 0.62, z), (-0.26, 0.93, z), (0.36, 0.93, z), (0.42, 0.62, z)], 0.07, 2), 0.014, 6, steel_light)
        m.tube([(-0.29, 0.79, z), (0.39, 0.79, z)], 0.01, 5, steel_light)
        m.beam((-0.4, 0.622, z * 0.96), (0.5, 0.622, z * 0.96), 0.03, 0.03, steel_light, caps=True)
    # The drip: its pole, two hooks, a bag, and the line that comes down from it.
    pole = V((0.875, 0, -0.315))
    m.tube([pole + V((0, 0.6, 0)), pole + V((0, 1.83, 0))], 0.012, 6, steel_light, cap1=True)
    m.tube([pole + V((-0.11, 1.8, 0)), pole + V((0, 1.77, 0)), pole + V((0.11, 1.8, 0))], 0.008, 5, steel_light)
    m.slab(pole + V((-0.165, 1.5, -0.018)), pole + V((-0.055, 1.74, 0.018)), SHEET, 0.03, axis="z", steps=2, edge=0.0)
    m.box(pole + V((-0.15, 1.52, 0.014)), pole + V((-0.07, 1.64, 0.021)), ink(150, 176, 178, stuff=Stuff.PLASTIC), skip="-z")
    m.tube([pole + V((-0.11, 1.5, 0)), pole + V((-0.1, 1.25, 0.03)), pole + V((-0.2, 0.98, 0.1)), pole + V((-0.32, 0.86, 0.16))], 0.005, 4, SHEET)
    return m, dict(planes=FLOOR, reach=0.4)


def flanged(m, at, axis, r, bolts):
    """Two rings bolted to each other."""
    m.turned(at, [(r, -0.03), (r + 0.045, -0.03), (r + 0.045, 0.03), (r, 0.03)], 14, chrome_dark, axis=axis, smooth=20)
    head = Mesh()
    head.turned((0, 0, 0), [(0.012, 0.0), (0.012, 0.012), (0.0, 0.012)], 5, steel_light, smooth=20)
    way = V(axis)
    a = V((0, 0, 1)) if abs(way.z) < 0.5 else V((1, 0, 0))
    b = way.cross(a)
    # (Heads lie on the side that is seen: up, or to the front.)
    lean = 0 if way.y > 0.5 else math.pi / 2
    if lean:
        return
    m.repeat(head, [(*(V(at) + way * 0.03 + (a * math.cos(TAU * i / bolts) + b * math.sin(TAU * i / bolts)) * (r + 0.024)), 0, 0, 1.0, 1.0)
                    for i in range(bolts)])


def circulator(far):
    """Motor, coupling and pump in a line on their skid; its pipes go into the floor, and back to the wall."""
    m = Mesh()
    if far:
        m.box((-0.72, 0.0, -0.28), (0.5, 0.14, 0.28), graphite, skip="-y")
        m.turned((-0.62, 0.45, 0), [(0.0, 0.0), (0.21, 0.0), (0.21, 0.55), (0.0, 0.55)], 8, BLUE, axis=(1, 0, 0), smooth=50)
        m.turned((0.1, 0.45, 0), [(0.0, 0.0), (0.29, 0.0), (0.29, 0.22), (0.0, 0.22)], 8, SHELL_LOW, axis=(1, 0, 0), smooth=50)
        m.box((0.13, 0.7, -0.78), (0.29, 1.1, 0.08), SHELL_LOW)
        m.box((0.6, 0.0, -0.08), (0.76, 0.52, 0.08), SHELL_LOW, skip="-y")
        return m, dict(planes=FLOOR, reach=0.4)
    for z in (-0.24, 0.24):
        m.box((-0.72, 0.0, z - 0.045), (0.5, 0.1, z + 0.045), graphite, skip="-y", chamfer=0.01)
    m.box((-0.7, 0.1, -0.26), (0.48, 0.125, 0.26), steel, skip="-y")
    # The motor: a barrel with ribs, a cowl over its fan, a box for its wires.
    axis = (1, 0, 0)
    m.turned((-0.66, 0.45, 0), [(0.0, 0.0), (0.13, 0.0), (0.2, 0.03), (0.2, 0.13), (0.172, 0.135), (0.172, 0.5), (0.2, 0.505), (0.2, 0.54), (0.06, 0.58)],
             16, [black, BLUE, BLUE, BLUE, shade(BLUE, 0.9), BLUE, BLUE, BLUE], axis=axis, smooth=30)
    rib = Mesh()
    rib.box((0.0, 0.168, -0.011), (0.36, 0.196, 0.011), BLUE, skip="-x +x -y")
    m.repeat(rib, [(-0.523, 0.45, 0, 0, TAU * i / 20, 1.0, 0.85) for i in range(12)])
    m.box((-0.46, 0.63, -0.08), (-0.26, 0.74, 0.08), BLUE, skip="-y", chamfer=0.012)
    for z in (-0.13, 0.13):
        m.box((-0.52, 0.125, z - 0.05), (-0.18, 0.3, z + 0.05), graphite, skip="-y +y")
    # A guard over the coupling, then the pump: its bearing, a round casing that leaves upward.
    m.turned((-0.09, 0.45, 0), [(0.1, 0.0), (0.1, 0.15)], 12, HANDLE, axis=axis, smooth=40)
    m.box((-0.07, 0.125, -0.09), (0.04, 0.44, 0.09), HANDLE, skip="-y +y")
    m.turned((0.06, 0.45, 0), [(0.09, 0.0), (0.12, 0.03), (0.25, 0.05), (0.29, 0.08), (0.29, 0.21), (0.25, 0.24), (0.13, 0.25), (0.085, 0.3)], 18, SHELL_LOW,
             axis=axis, smooth=50)
    m.box((0.12, 0.125, -0.1), (0.3, 0.25, 0.1), graphite, skip="-y +y")
    m.tube(bent([(0.21, 0.6, 0.0), (0.21, 1.02, 0.0), (0.21, 1.02, -0.8)], 0.16, 3), 0.08, 10, SHELL_LOW)
    flanged(m, (0.21, 0.8, 0), (0, 1, 0), 0.08, 8)
    m.tube(bent([(0.34, 0.45, 0), (0.68, 0.45, 0), (0.68, 0.0, 0)], 0.15, 3), 0.08, 10, SHELL_LOW)
    flanged(m, (0.44, 0.45, 0), axis, 0.08, 8)
    m.turned((0.68, 0.0, 0), [(0.125, 0.0), (0.125, 0.03), (0.08, 0.035)], 14, chrome_dark, smooth=20)
    # A dial on the pipe, and the wheel that shuts it.
    m.tube([(0.21, 0.92, 0.07), (0.21, 0.92, 0.12)], 0.012, 5, chrome)
    m.turned((0.21, 0.92, 0.115), [(0.058, 0.0), (0.058, 0.03), (0.048, 0.03), (0.0, 0.022)], 12, [chrome, chrome, SHELL], axis=(0, 0, 1), smooth=30)
    m.box((0.207, 0.915, 0.14), (0.213, 0.96, 0.146), FIRE, skip="-z")
    m.tube([(0.56, 0.5, 0), (0.56, 0.68, 0)], 0.012, 5, chrome)
    m.torus((0.56, 0.68, 0), 0.085, 0.011, 14, 5, HANDLE, axis=(0, 1, 0))
    for t in (0, TAU / 4):
        m.beam((0.56 - math.cos(t) * 0.085, 0.68, -math.sin(t) * 0.085), (0.56 + math.cos(t) * 0.085, 0.68, math.sin(t) * 0.085), 0.012, 0.008, HANDLE)
    return m, dict(planes=FLOOR, reach=0.4)


def terminal(far):
    """A board on a stand that shows where on the ring one is."""
    m = Mesh()
    lean = about((0, 1.08, 0), "X", -0.42)
    if far:
        m.box((-0.24, 0.0, -0.16), (0.24, 0.04, 0.16), graphite, skip="-y")
        m.box((-0.1, 0.04, -0.05), (0.1, 1.1, 0.05), SHELL, skip="-y")
        start = len(m.p)
        m.box((-0.33, 0.86, -0.01), (0.33, 1.32, 0.05), graphite)
        m.placed(start, lean)
        return m, dict(planes=FLOOR, reach=0.3)
    m.slab((-0.26, 0.0, -0.17), (0.26, 0.035, 0.17), graphite, 0.08, steps=3, skip="lo")
    m.slab((-0.11, 0.035, -0.055), (0.11, 1.1, 0.055), SHELL, 0.05, steps=3, skip="lo")
    m.box((-0.012, 0.12, 0.053), (0.012, 0.84, 0.059), TEAL, skip="-z")
    start = len(m.p)
    m.slab((-0.34, 0.84, -0.015), (0.34, 1.33, 0.045), SHELL, 0.05, axis="z", steps=3, edge=0.008)
    m.slab((-0.315, 0.865, 0.04), (0.315, 1.305, 0.05), SCREEN, 0.035, axis="z", steps=2, skip="lo")
    # On it the ring with its rooms, one of them lit: here one is; and four lines beside it.
    count = 14
    for i in range(count):
        t = TAU * i / count
        way, side = V((math.sin(t), math.cos(t), 0)), V((math.cos(t), -math.sin(t), 0))
        own = TEAL if i % 5 else warm_light
        middle = V((-0.13, 1.085, 0.053))
        m.face([middle + way * r + side * w for r, w in ((0.105, -0.018), (0.105, 0.018), (0.14, 0.024), (0.14, -0.024))], shade(own, 0.7), (0, 0, 1))
    m.disc((-0.13, 1.225, 0.056), 0.02, 8, warm_light)
    m.disc((-0.13, 1.085, 0.053), 0.03, 8, shade(TEAL, 0.5))
    for i, wide in enumerate((0.16, 0.12, 0.2, 0.14)):
        m.face([(0.08, 1.18 - 0.065 * i + y, 0.053) if x == 0 else (0.08 + wide, 1.18 - 0.065 * i + y, 0.053) for x, y in ((0, 0), (1, 0), (1, 0.022), (0, 0.022))],
               shade(COOL, 0.6), (0, 0, 1))
    m.placed(start, lean)
    return m, dict(planes=FLOOR, reach=0.3)


def extinguisher(far):
    """A case on the wall: a bottle in its niche, and under it a door with what is needed for a wound."""
    m = Mesh()
    if far:
        m.box((-0.23, 0.0, 0.0), (0.23, 0.92, 0.16), SHELL, skip="-z")
        m.box((-0.15, 0.36, 0.155), (0.15, 0.82, 0.165), FIRE, skip="-z")
        return m, dict(planes=("wall",), reach=0.3)
    # Its shell: a frame round the niche, open to the front.
    m.slab((-0.23, 0.0, 0.0), (0.23, 0.92, 0.17), SHELL, 0.04, axis="z", steps=2, skip="lo hi")
    lo, hi = (-0.17, 0.33), (0.17, 0.84)
    ring = [(-0.23, 0.0), (0.23, 0.0), (0.23, 0.92), (-0.23, 0.92)]
    ring = [(x * 0.975, 0.006 + y * 0.987) for x, y in ring]
    hole = [(lo[0], lo[1]), (hi[0], lo[1]), (hi[0], hi[1]), (lo[0], hi[1])]
    for i in range(4):
        a, b, c, d = ring[i], ring[(i + 1) % 4], hole[(i + 1) % 4], hole[i]
        m.face([(*a, 0.17), (*b, 0.17), (*c, 0.17), (*d, 0.17)], SHELL, (0, 0, 1))
        inward = V((-(d[0] + c[0]) / 2, 0.585 - (d[1] + c[1]) / 2, 0))
        m.face([(*d, 0.17), (*c, 0.17), (*c, 0.02), (*d, 0.02)], graphite, inward)
    m.face([(*p, 0.02) for p in hole], graphite, (0, 0, 1))
    # The bottle, its band, its valve and lever, the hose down its side.
    m.turned((0.01, 0.345, 0.098), [(0.064, 0.0), (0.07, 0.012), (0.07, 0.3), (0.05, 0.345), (0.022, 0.36), (0.022, 0.385)], 14, FIRE, smooth=50)
    m.turned((0.01, 0.345, 0.098), [(0.0712, 0.14), (0.0712, 0.22)], 14, SHELL, smooth=50)
    m.box((-0.02, 0.73, 0.08), (0.04, 0.755, 0.116), chrome_dark)
    m.beam((0.03, 0.765, 0.098), (-0.085, 0.795, 0.098), 0.02, 0.01, black, caps=True)
    m.beam((0.0, 0.742, 0.098), (-0.085, 0.75, 0.098), 0.02, 0.01, black, caps=True)
    m.tube(bent([(0.04, 0.742, 0.098), (0.115, 0.74, 0.105), (0.115, 0.44, 0.11)], 0.05, 3), 0.011, 6, black, cap1=True)
    # The lower door: a cross, a grip; a line of light over it all.
    m.box((-0.17, 0.05, 0.168), (0.17, 0.27, 0.178), SHELL_LOW, skip="-z", chamfer=0.004)
    for w, h in ((0.055, 0.018), (0.018, 0.055)):
        m.box((-0.07 - w, 0.16 - h, 0.176), (-0.07 + w, 0.16 + h, 0.182), TEAL, skip="-z")
    m.box((0.09, 0.14, 0.176), (0.14, 0.18, 0.19), graphite, skip="-z")
    m.box((-0.14, 0.868, 0.168), (0.14, 0.884, 0.174), warm_light, skip="-z")
    return m, dict(planes=("wall",), reach=0.3)


def workpiece(far):
    """What is put together on the works' belt: a motor for the station's axles, upright on its round tray, 0.8 m high."""
    m = Mesh()
    copper = ink(168, 112, 74, stuff=Stuff.METAL)
    if far:
        m.turned((0, 0, 0), [(0.36, 0.0), (0.36, 0.1), (0.28, 0.1), (0.28, 0.5), (0.2, 0.56), (0.2, 0.7), (0.0, 0.7)], 8,
                 [SHELL_LOW, SHELL_LOW, SHELL, SHELL, copper, steel], smooth=20)
        return m, dict(planes=FLOOR, reach=0.2)
    m.turned((0, 0, 0), [(0.33, 0.0), (0.36, 0.03), (0.36, 0.1), (0.0, 0.1)], 12, [graphite, SHELL_LOW, SHELL_LOW], smooth=50)
    # The housing: a flange, three ribs that cool it, a collar.
    skin = [(0.31, 0.1), (0.31, 0.145)]
    for k in range(3):
        y = 0.2 + 0.098 * k
        skin += [(0.25, y), (0.29, y + 0.022), (0.25, y + 0.044)]
    skin += [(0.27, 0.5), (0.27, 0.54), (0.205, 0.54)]
    m.turned((0, 0, 0), skin, 12, SHELL, smooth=16)
    # Its winding shows where the lid is still to come, round the shaft.
    m.turned((0, 0, 0), [(0.205, 0.54), (0.21, 0.61), (0.17, 0.648), (0.11, 0.61)], 12, copper, smooth=70)
    loop = Mesh()
    loop.beam((0.108, 0.0, 0.0), (0.212, 0.0, 0.0), 0.012, 0.012, shade(copper, 0.62))
    m.repeat(loop, [(0, 0.64, 0, TAU * k / 12, 0, 1.0, 1.0) for k in range(12)])
    m.turned((0, 0, 0), [(0.115, 0.56), (0.075, 0.56), (0.075, 0.66), (0.045, 0.67), (0.045, 0.8), (0.0, 0.8)], 8,
             [graphite, steel, steel, chrome, chrome], smooth=30)
    bolt = Mesh()
    bolt.bolt((0, 0, 0), 0.018, axis=(0, 1, 0))
    m.repeat(bolt, [(math.sin(t) * 0.282, 0.145, math.cos(t) * 0.282, t, 0, 1.0, 0.8) for t in (TAU * (k + 0.5) / 8 for k in range(8))])
    # The box its leads come out at, to the front.
    m.box((-0.075, 0.24, 0.24), (0.075, 0.41, 0.325), SHELL_LOW, skip="-z", chamfer=0.012)
    m.box((-0.05, 0.345, 0.32), (0.05, 0.375, 0.329), TEAL, skip="-z")
    m.tube(bent([(0.045, 0.25, 0.29), (0.045, 0.17, 0.3), (0.15, 0.115, 0.29)], 0.04, 3), 0.012, 5, black, cap1=True)
    return m, dict(planes=FLOOR, reach=0.18)


makers = {"cart": cart, "lantern": lantern, "scanner": scanner, "stretcher": stretcher, "circulator": circulator, "terminal": terminal,
          "extinguisher": extinguisher, "workpiece": workpiece}
