"""What grows on the farm's shelves, for the row one walks by: each a piece of a trough 0.97 m long with
two rows of plants in it, about its middle; laid end to end they fill a shelf. The front is +z.

A leaf is a bent sheet with its rib in another colour. Its colours are calm, and take the placer's tint,
so that no two shelves are of quite the same green. A file keeps a leaf, a stem or a fruit once, and where
each stands."""
import math

from base import rolling, smooth
from kit import TAU, Mesh, Stuff, V, ink, painted, shade

LONG = 0.97
RAFT = ink(150, 156, 154, stuff=Stuff.PLASTIC)
CUP = ink(40, 44, 42, stuff=Stuff.PLASTIC)


def green(r, g, b):
    return ink(r, g, b, tint=1.0, stuff=Stuff.CLOTH)


LETTUCE, LETTUCE_RIB = green(114, 142, 76), green(158, 176, 118)
CHARD, CHARD_RIB = green(78, 88, 62), green(128, 70, 74)
TOMATO, TOMATO_RIB = green(74, 98, 62), green(112, 130, 84)
BEAN, BEAN_RIB = green(82, 108, 64), green(122, 142, 88)
IVY, IVY_RIB = green(92, 116, 72), green(124, 144, 92)
STEM = green(104, 122, 78)
CANE = ink(158, 142, 106, stuff=Stuff.WOOD_UP)
RIPE = [ink(176, 66, 50, stuff=Stuff.PLASTIC), ink(184, 98, 54, stuff=Stuff.PLASTIC), ink(136, 148, 78, stuff=Stuff.PLASTIC)]
POD = green(128, 144, 82)


def blade(m, foot, turn, long_, wide, paint, rib, rise=1.0, droop=1.2, steps=3, cup=0.25, ruffle=0.0, shape=0.8,
          seed=0.0, ribbed=0.1, both=True):
    """A leaf from `foot` that leaves to `turn` about y, at first `rise` (0 level, 1 upright) and bending over by
    `droop` radians to its tip. `cup`: how far its sides stand up; `ruffle`: how far its edge waves; `shape`:
    where it is widest (more: nearer its tip)."""
    out = V((math.sin(turn), 0, math.cos(turn)))
    side = V((math.cos(turn), 0, -math.sin(turn)))
    up = V((0, 1, 0))
    spine, lean = [V(foot)], rise * math.pi / 2
    ways = []
    # (Closer together towards its tip, or that would be a point.)
    along = [1 - (1 - i / steps) ** 1.55 for i in range(steps + 1)]
    for i in range(steps + 1):
        a = lean - droop * along[i] ** 1.3
        way = out * math.cos(a) + up * math.sin(a)
        ways.append(way)
        if i < steps:
            spine.append(spine[-1] + way * long_ * (along[i + 1] - along[i]))
    columns = (-1.0, -ribbed, ribbed, 1.0) if ribbed else (-1.0, 0.0, 1.0)
    rows = []
    for i, (at, way) in enumerate(zip(spine, ways)):
        v = along[i]
        half = wide / 2 * max(0.0, math.sin(math.pi * min(1.0, 0.06 + 0.94 * v) ** shape)) ** 0.7
        half = max(half, wide * (0.05 if i == 0 else 0.07))
        over = side.cross(way).normalized() * -1
        if over.y < 0:
            over = -over
        rows.append([at + side * half * c + over * (abs(c) * half * cup + (ruffle * math.sin(seed + 5.1 * v * steps + c * 2.0) if abs(c) == 1 else 0))
                     for c in columns])
    normals = []
    for i, row in enumerate(rows):
        a, b = rows[max(0, i - 1)], rows[min(steps, i + 1)]
        line = []
        for k in range(len(columns)):
            across = row[min(len(columns) - 1, k + 1)] - row[max(0, k - 1)]
            n = (b[k] - a[k]).cross(across)
            n = n.normalized() if n.length > 1e-9 else up
            line.append(n if n.dot(side.cross(ways[i])) * -1 >= 0 else -n)
        normals.append(line)
    for sign in ((1, -1) if both else (1,)):
        ids = []
        for i, row in enumerate(rows):
            v = along[i]
            line = []
            for k, p in enumerate(row):
                own = rib if ribbed and 0 < k < len(columns) - 1 else paint
                own = shade(own, (0.72 + 0.4 * v) * (1.0 if sign > 0 else 0.82))
                line.append(m.vert(p, normals[i][k] * sign, own))
            ids.append(line)
        for i in range(steps):
            for k in range(len(columns) - 1):
                m.quad_i(ids[i][k], ids[i][k + 1], ids[i + 1][k + 1], ids[i + 1][k], normals[i][k] * sign)


def raft(m, spots, far=False):
    """The white lid the plants stand in, a dark cup round the foot of each."""
    m.box((-LONG / 2, 0.0, -0.33), (LONG / 2, 0.026, 0.33), RAFT, skip="-y -x +x")
    if not far:
        for x, z in spots:
            m.disc((x, 0.0275, z), 0.034, 8, CUP, normal=(0, 1, 0))


def rows_of(count, front=0.15, back=-0.17):
    """Places in two rows, those behind half-way between those before."""
    step = LONG / count
    return ([(-LONG / 2 + step * (i + 0.5) - step * 0.22, front) for i in range(count)]
            + [(-LONG / 2 + step * (i + 0.5) + step * 0.22, back) for i in range(count)])


def mound(m, count, high, wide, paint, sides=5):
    """What is left of them from afar."""
    for x, z in rows_of(count):
        m.turned((x, 0.02, z), [(wide * 0.3, 0.0), (wide * 0.5, high * 0.55), (wide * 0.3, high * 0.9), (0.0, high)],
                 sides, paint, smooth=80)


def spread(m, plant, count, seed, sizes=(0.86, 0.26)):
    """The same plant at every place, turned another way and of another size at each."""
    random = rolling(seed)
    m.repeat(plant, [(x + (random() - 0.5) * 0.02, 0.026, z + (random() - 0.5) * 0.02, random() * TAU, 0,
                      sizes[0] + sizes[1] * random(), 0.72 + 0.28 * (z > 0)) for x, z in rows_of(count)])


def lettuce(far):
    """Loose heads of a pale green, their leaves waved at the edge."""
    m = Mesh()
    raft(m, rows_of(4), far)
    if far:
        mound(m, 4, 0.22, 0.27, shade(LETTUCE, 0.9))
        return m, dict(reach=0.2)
    head = Mesh()
    random = rolling(3)
    for i in range(17):
        t = i / 16
        blade(head, (0, 0.012 + 0.05 * (1 - t), 0), i * 2.4 + 0.4 * random(), 0.15 + 0.045 * t, 0.12 + 0.09 * t,
              shade(LETTUCE, 1.25 - 0.4 * t), shade(LETTUCE_RIB, 1.1 - 0.2 * t), rise=1.0 - 0.74 * t, droop=-0.2 + 0.55 * t,
              cup=0.45 - 0.25 * t, ruffle=0.008 + 0.014 * t, shape=1.5, seed=3 + i * 1.7, ribbed=0.09)
    spread(m, head, 4, 5)
    return m, dict(reach=0.22)


def chard(far):
    """Tall leaves on red stalks."""
    m = Mesh()
    raft(m, rows_of(4), far)
    if far:
        mound(m, 4, 0.36, 0.22, shade(CHARD, 0.95))
        return m, dict(reach=0.2)
    plant = Mesh()
    random = rolling(5)
    for i in range(13):
        t = i / 12
        turn = i * 2.4 + 0.5 * random()
        rise = 0.97 - 0.42 * t
        stalk = 0.07 + 0.05 * random()
        way = V((math.sin(turn) * math.cos(rise * math.pi / 2), math.sin(rise * math.pi / 2),
                 math.cos(turn) * math.cos(rise * math.pi / 2)))
        foot = V((math.sin(turn) * 0.014, 0, math.cos(turn) * 0.014))
        top = foot + way * stalk
        plant.tube([foot, top], [0.0075, 0.005], 3, CHARD_RIB)
        # (Red where they are young, green where they have opened.)
        young = CHARD._replace(rgb=tuple(a + (b - a) * 0.22 * (1 - t) for a, b in zip(CHARD.rgb, CHARD_RIB.rgb)))
        blade(plant, top, turn, 0.17 + 0.07 * random(), 0.125 + 0.035 * random(), shade(young, 0.85 + 0.35 * random()), CHARD_RIB,
              rise=rise, droop=0.5 + 1.15 * t, steps=4, cup=0.16 - 0.2 * t, ruffle=0.013, shape=0.62, seed=5 + 2.1 * i, ribbed=0.05)
    spread(m, plant, 4, 11)
    return m, dict(reach=0.24)


def sprig(m, foot, turn, long_, wide, pairs, paint, rib, random, rise=0.35, droop=1.0):
    """A stalk with leaflets in pairs and one at its end, hanging over. Answers where it ends."""
    out = V((math.sin(turn), 0, math.cos(turn)))
    path, a, at = [V(foot)], rise * math.pi / 2, V(foot)
    for i in range(pairs + 1):
        at = at + (out * math.cos(a) + V((0, 1, 0)) * math.sin(a)) * long_ / (pairs + 1)
        a -= droop / (pairs + 1)
        path.append(at)
    m.tube(path, [0.006 - 0.003 * i / (len(path) - 1) for i in range(len(path))], 3, STEM)
    for i in range(1, pairs + 1):
        for s in (-1, 1):
            blade(m, path[i], turn + s * (1.0 + 0.25 * random()), wide * 1.75 * (0.75 + 0.35 * random()), wide, shade(paint, 0.85 + 0.3 * random()),
                  rib, rise=0.12, droop=0.7 + 0.5 * random(), steps=2, cup=0.18, shape=0.7, ribbed=0.0)
    blade(m, path[-1], turn, wide * 2.1, wide * 1.15, paint, rib, rise=-0.1, droop=0.7, steps=2, cup=0.18, shape=0.7, ribbed=0.0)
    return path


def tomato(far):
    """Tied up to strings, a truss of fruit under every third leaf: the lowest ripe, the highest green."""
    m = Mesh()
    raft(m, [(x, z) for x, z in rows_of(2)], far)
    if far:
        for x, z in rows_of(2):
            m.turned((x, 0.02, z), [(0.07, 0.0), (0.17, 0.3), (0.16, 0.7), (0.0, 1.05)], 5, shade(TOMATO, 0.85), smooth=80)
            for k in range(3):
                m.turned((x + 0.12 * (-1) ** k, 0.25 + 0.24 * k, z + 0.09), [(0.0, 0.0), (0.05, 0.05), (0.0, 0.1)], 4, RIPE[k], smooth=80)
        return m, dict(reach=0.3)
    fruit = [Mesh(), Mesh(), Mesh()]
    for piece, paint in zip(fruit, RIPE):
        piece.turned((0, 0, 0), [(0.0, -0.05), (0.02, -0.047), (0.03, -0.028), (0.026, -0.008), (0.009, -0.003), (0.0, -0.005)], 8, paint, smooth=80)
        for k in range(5):
            t = TAU * k / 5
            piece.tri(piece.vert((0, 0.001, 0), (0, 1, 0), TOMATO), piece.vert((math.sin(t) * 0.02, -0.004, math.cos(t) * 0.02), (0, 1, 0), TOMATO),
                      piece.vert((math.sin(t + 0.5) * 0.006, 0.001, math.cos(t + 0.5) * 0.006), (0, 1, 0), TOMATO), V((0, 1, 0)))
    stem = Mesh()
    line = smooth([(0.006 * math.sin(i * 1.9), i * 0.17, 0.006 * math.cos(i * 1.4)) for i in range(7)], 1)
    stem.tube(line, [0.0095 - 0.004 * i / (len(line) - 1) for i in range(len(line))], 5, STEM)
    sprigs, trusses = [Mesh(), Mesh()], Mesh()
    for sprig_, seed in zip(sprigs, (7, 29)):
        sprig(sprig_, (0, 0, 0), 0, 0.23, 0.072, 2, TOMATO, TOMATO_RIB, rolling(seed), rise=0.42, droop=1.25)
    trusses.tube(smooth([(0, 0.03, 0), (0, 0.03, 0.05), (0, -0.05, 0.075)], 2), 0.0045, 3, STEM)
    stems, leaves, held, hung = [], [[], []], [], [[], [], []]
    random = rolling(41)
    for x, z in rows_of(2):
        way, size, open_ = random() * TAU, 0.92 + 0.14 * random(), 0.75 + 0.25 * (z > 0)
        stems.append((x, 0.026, z, way, 0, size, open_))
        for i in range(10):
            h, turn = 0.1 + 0.092 * i, way + i * 2.4 + 0.4 * random()
            own = 0.62 + 0.38 * math.sin(math.pi * min(1.0, (i + 2) / 11))
            # (Less light comes to the lower ones.)
            leaves[int(random() * 2)].append((x, 0.026 + h * size, z, turn, 0.24 * (random() - 0.5), size * own, open_ * (0.66 + 0.034 * i)))
            if i % 3 != 1:
                continue
            held.append((x, 0.026 + h * size, z, turn + 1.3, 0, size, open_))
            for k in range(4):
                b = turn + 1.3 + 0.45 * (-1) ** k * (k > 1)
                r = (0.062 + 0.022 * (k % 2)) * size
                hung[i // 3].append((x + math.sin(b) * r, 0.026 + (h + 0.012 - 0.03 * k) * size, z + math.cos(b) * r,
                                     random() * TAU, 0.3 * (random() - 0.5), 0.86 + 0.3 * random(), 0.9))
    m.repeat(stem, stems)
    m.repeat(trusses, held)
    for piece, at in zip(sprigs, leaves):
        m.repeat(piece, at)
    for piece, at in zip(fruit, hung):
        m.repeat(piece, at)
    return m, dict(reach=0.26)


def bean(far):
    """Up their canes: leaves in threes, long pods under them."""
    m = Mesh()
    spots = rows_of(3)
    raft(m, spots, far)
    if far:
        for x, z in spots:
            m.turned((x, 0.02, z), [(0.06, 0.0), (0.13, 0.25), (0.12, 0.65), (0.0, 0.93)], 5, shade(BEAN, 0.88), smooth=80)
        return m, dict(reach=0.3)
    pod = Mesh()
    line = [(0, 0, 0), (0.004, -0.03, 0.003), (0.006, -0.075, 0.006), (0.002, -0.12, 0.012)]
    pod.tube(line, [0.0022, 0.0062, 0.0058, 0.0012], 5, POD)
    cane = Mesh()
    cane.tube([(0, 0, 0), (0, 0.95, 0)], 0.007, 5, CANE, cap1=True)
    cane.tube([(math.sin(i * 1.25) * 0.0095, 0.04 * i, math.cos(i * 1.25) * 0.0095) for i in range(23)], 0.0052, 3, STEM)
    # Three leaves on a stalk, in two sorts.
    threes = [Mesh(), Mesh()]
    for three, seed in zip(threes, (13, 37)):
        random = rolling(seed)
        top = V((0, 0.05, 0.085))
        three.tube([(0, 0, 0), (0, 0.035, 0.045), top], 0.0045, 3, STEM)
        for s in (0, -1, 1):
            blade(three, top, s * 1.75, 0.115 if s == 0 else 0.1, 0.092, shade(BEAN, 0.86 + 0.3 * random()), BEAN_RIB,
                  rise=0.1 - 0.12 * random(), droop=0.75 + 0.4 * random(), steps=3, cup=0.2, shape=0.62, ribbed=0.05 if s == 0 else 0.0)
    canes, leaves, hung = [], [[], []], []
    random = rolling(3)
    for x, z in spots:
        way, size, open_ = random() * TAU, 0.9 + 0.14 * random(), 0.75 + 0.25 * (z > 0)
        canes.append((x, 0.026, z, way, 0, size, open_))
        for i in range(10):
            h, turn = 0.07 + 0.086 * i, way + i * 2.4 + 0.5 * random()
            own = 1.05 + 0.42 * math.sin(math.pi * min(1.0, (i + 2.5) / 12))
            leaves[int(random() * 2)].append((x, 0.026 + h * size, z, turn, 0.24 * (random() - 0.5), size * own, open_ * (0.66 + 0.034 * i)))
            for k in range(2 if i % 3 == 1 else 0):
                t = turn + 1.1 + 0.5 * k
                hung.append((x + math.sin(t) * 0.026, 0.026 + (h + 0.02) * size, z + math.cos(t) * 0.026, t, -0.12 - 0.1 * k, 0.85 + 0.35 * random(), 0.85))
    m.repeat(cane, canes)
    for piece, at in zip(threes, leaves):
        m.repeat(piece, at)
    m.repeat(pod, hung)
    return m, dict(reach=0.24)


def trail(far):
    """What hangs from a ledge, 1.1 m along it: shoots of unlike length with a leaf at every joint. Its back is where the
    ledge ends, its top where the leaves begin."""
    m = Mesh()
    high = 0.92
    random = rolling(19)
    shoots = []
    for i in range(11):
        x = -0.5 + 0.1 * i + 0.05 * (random() - 0.5)
        long_ = high * (1.0 if i == 6 else 0.34 + 0.56 * random())
        shoots.append((x, long_, 0.05 + 0.09 * random(), 0.09 * (random() - 0.5)))
    if far:
        for x, long_, out, aside in shoots[::2]:
            m.face([(x - 0.13, high, out), (x + 0.13, high, out), (x + 0.09 + aside, high - long_ * 0.8, out + 0.04), (x + aside, high - long_, out), (x - 0.09 + aside, high - long_ * 0.8, out)],
                   shade(IVY, 0.8), (0, 0, 1))
        return m, dict(reach=0.15)
    leaves = [Mesh(), Mesh()]
    for piece, tone in zip(leaves, (0.86, 1.2)):
        # Broad at its foot with a lobe to either side, folded a little along its rib; it hangs, and faces out.
        rim = [(0.0, 0.0), (0.036, 0.012), (0.05, -0.022), (0.03, -0.05), (0.0, -0.1)]
        for s in (-1, 1):
            for face in (1, -1):
                n = V((s * 0.3, 0.15, 1.0)).normalized() * face
                ids = [piece.vert((s * x, y, 0.008 + (0.0 if x else 0.012) + y * -0.25), n, shade(IVY_RIB if x == 0 and face > 0 else IVY, tone * (1.0 if face > 0 else 0.7)))
                       for x, y in rim]
                for k in range(1, 4):
                    piece.tri(ids[0], ids[k], ids[k + 1], n)
    at = [[], []]
    for x, long_, out, aside in shoots:
        steps = max(4, round(long_ / 0.085))
        path = [V((x, high - 0.03, 0.0)), V((x, high, out * 0.6))]
        path += [V((x + aside * v, high - 0.02 - (long_ - 0.1) * v, out + 0.02 * math.sin(9 * v + x * 7))) for v in (0.06, 0.35, 0.7, 1.0)]
        m.tube(path, [0.005, 0.005, 0.005, 0.004, 0.003, 0.002], 3, STEM)
        for k in range(steps):
            v = (k + 0.4 * random()) / (steps - 1)
            v = min(v, 1.0)
            place = (x + aside * v, high - 0.03 - (long_ - 0.098) * v, out + 0.02 * math.sin(9 * v + x * 7))
            at[int(random() * 1.45)].append((*place, 0.75 * (-1) ** k + 0.7 * (random() - 0.5), -0.35 * random(), (1.25 - 0.5 * v) * (0.85 + 0.3 * random()), 0.72 + 0.28 * v))
    for piece, places in zip(leaves, at):
        m.repeat(piece, places)
    return m, dict(reach=0.15)


DOME = (0.5, 0.52, 0.44)


def dome(across, up, out=1.0):
    """A place on a clipped bush, `across` its turn and `up` 0 at its foot to 1 at its top: the place, and the way out there."""
    a, b = up * math.pi / 2, math.sin(up * math.pi / 2)
    # (Squarer than a ball, as shears leave it.)
    r = math.cos(a) ** 0.55
    square = 1 + 0.1 * math.cos(4 * across + math.pi)
    p = V((math.sin(across) * r * square * DOME[0], b ** 0.8 * DOME[1], math.cos(across) * r * square * DOME[2]))
    n = V((p.x / DOME[0] ** 2, 0.8 * p.y / DOME[1] ** 2 + 0.25, p.z / DOME[2] ** 2)).normalized()
    return p * out, n


def scattered(count, seed, low=0.05):
    """So many places on it, as evenly as a sunflower's seeds."""
    random = rolling(seed)
    for i in range(count):
        up = low + (1 - low) * math.asin((i + 0.5) / count) * 2 / math.pi
        yield (*dome(i * 2.39996 + 0.35 * random(), up), random)


def shrub(far):
    """A clipped bush of a bed, 1 m wide, all in the placer's green: twigs on the dark of its inside."""
    m = Mesh()
    grey = [painted(level, stuff=Stuff.CLOTH) for level in (0.1, 0.62, 0.86)]
    if far:
        m.turned((0, 0, 0), [(0.46, 0.0), (0.48, 0.28), (0.34, 0.48), (0.0, 0.54)], 8, grey[1], smooth=80)
        for p in m.p:
            p.z *= 0.88
        return m, dict(reach=0.3)
    sides, rows = 9, []
    for up in (0.0, 0.35, 0.7, 1.0):
        rows.append([m.vert(*dome(TAU * k / sides, up, 0.8), grey[0]) for k in range(sides)])
    for a, b in zip(rows, rows[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            m.quad_i(a[k], a[j], b[j], b[k])
    # Two twigs, each with its leaves all round it: a leaf is two faces folded along its rib, seen from both sides.
    twigs = [Mesh(), Mesh()]
    for twig, seed, tone in zip(twigs, (5, 23), (0.9, 1.08)):
        random = rolling(seed)
        for i in range(8):
            turn, high = i * 2.4 + 0.5 * random(), 0.012 * i - 0.03
            rise = 0.15 + 0.12 * i + 0.25 * random()
            way = V((math.sin(turn) * math.cos(rise), math.sin(rise), math.cos(turn) * math.cos(rise)))
            side = V((math.cos(turn), 0.0, -math.sin(turn)))
            over = side.cross(way).normalized()
            over = over if over.y > 0 else -over
            foot, long_ = V((0, high, 0)), 0.082 + 0.03 * random()
            tip, middle = foot + way * long_ - V((0, 0.012, 0)), foot + way * long_ * 0.45
            shine = tone * (0.86 + 0.28 * random())
            for s in (-1, 1):
                edge = middle + side * s * long_ * 0.3 + over * long_ * 0.09
                for face in (1, -1):
                    n = (over * 1.0 - side * s * 0.35) * face
                    ids = [twig.vert(p, n + V((0, 0.35, 0)), shade(grey[2], shine * level * (1.0 if face > 0 else 0.72)))
                           for p, level in ((foot, 0.62), (edge, 1.0), (tip, 1.12))]
                    twig.tri(*ids, n)
    at = [[], []]
    for i, (p, n, random) in enumerate(scattered(72, 41)):
        lean = math.acos(max(-1.0, min(1.0, n.y))) * 0.9
        at[i % 2].append((*(p * (0.9 + 0.1 * random())), math.atan2(n.x, n.z), lean, 0.95 + 0.4 * random(), 0.66 + 0.34 * min(1.0, p.y / 0.3)))
    for twig, places in zip(twigs, at):
        m.repeat(twig, places)
    return m, dict(reach=0.22)


def blossom(far):
    """The flowers on such a bush, in the placer's colour: it stands where the bush does."""
    m = Mesh()
    white = painted(1.0, stuff=Stuff.CLOTH)
    if far:
        for p, n, random in scattered(9, 7, 0.0):
            side = n.orthogonal().normalized() * 0.07
            up = n.cross(side)
            m.face([p + side, p + up, p - side, p - up], white, n)
        return m, dict(reach=0.1)
    flower = Mesh()
    for k in range(5):
        t = TAU * k / 5
        ray, side = V((math.sin(t), 0, math.cos(t))), V((math.cos(t), 0, -math.sin(t)))
        n = V((ray.x * -0.25, 1.0, ray.z * -0.25))
        ids = [flower.vert(p, n, shade(white, level)) for p, level in (
            (ray * 0.004, 0.66), (ray * 0.026 + side * 0.017 + V((0, 0.006, 0)), 0.94), (ray * 0.038 + V((0, 0.01, 0)), 1.0), (ray * 0.026 - side * 0.017 + V((0, 0.006, 0)), 0.94))]
        flower.quad_i(*ids, n)
    flower.turned((0, 0.002, 0), [(0.009, 0.0), (0.006, 0.006), (0.0, 0.007)], 5, ink(196, 172, 106, stuff=Stuff.CLOTH), smooth=80)
    places = []
    for p, n, random in scattered(34, 19, 0.0):
        if len(places) % 5 == 3:
            p = p * 0.97
        places.append((*(p * 1.07 + V((0, 0.006, 0))), math.atan2(n.x, n.z), math.acos(max(-1.0, min(1.0, n.y))) * 0.92, 0.9 + 0.35 * random(), 0.95))
    # A bud that is not yet open.
    m.turned((0, 0, 0.43), [(0.008, 0.0), (0.012, 0.012), (0.0, 0.028)], 5, white, smooth=80)
    m.repeat(flower, places)
    return m, dict(reach=0.1)


makers = {"lettuce": lettuce, "chard": chard, "tomato": tomato, "bean": bean, "trail": trail, "shrub": shrub, "blossom": blossom}
