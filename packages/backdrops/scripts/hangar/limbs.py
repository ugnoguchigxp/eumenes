"""Arms and legs, traced from the sheet: the side at the left of the front view, which is mirrored."""
import math

from tools import Limb, Matrix, P, Part, V, ball, box, cable, lathe, level, limb, loft, piston, prism, shell, slab, tube

X = V((1, 0, 0))
SHOULDER, ELBOW, WRIST = P(226, 160, 817), P(190, 252, 833), P(128, 384, 804)
HIP, KNEE, ANKLE = P(272, 330, 815), P(229, 597, 850), P(193, 791, 863)


def along(x, points):
    """The line through points (x, y), level beyond its ends."""
    if x <= points[0][0]:
        return points[0][1]
    for (a, b), (c, d) in zip(points, points[1:]):
        if x <= c:
            return b + (d - b) * (x - a) / (c - a)
    return points[-1][1]


def lift(*heights):
    return [V((0, 0, h)) for h in heights]


def shoulder():
    s = Part("shoulder", SHOULDER, "chest", pair=True)
    # The dome: ribs from the inner end to the lip, each an arch from front to back.
    ribs = [((261, 122), (253, 165), 38), ((243, 114.5), (241, 163.5), 41), ((224, 116.5), (226, 161), 42), ((204, 127), (210, 165), 42),
            ((189, 143), (195, 173), 41), ((179, 159), (182, 182), 39), ((173.5, 170), (170.5, 189.5), 36)]
    steps = 9
    pts, faces = {}, []
    for i, ((fr, yr), (ff, yf), deep) in enumerate(ribs):
        for k in range(-steps, steps + 1):
            t = abs(k) / steps * math.pi / 2
            down = 1 - math.cos(t)
            back = 5 if k > 0 else 0
            pts[(i, k)] = P(fr + (ff - fr) * down, yr + (yf + back - yr) * down, 817 + math.copysign(deep * math.sin(t), k))
    for i in range(len(ribs) - 1):
        for k in range(-steps, steps):
            faces.append(((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)))

    def arch(d):
        """The band hangs lower toward both ends of the dome, behind more than before."""
        return ((d - 817) / 42) ** 2 * (12 if d > 817 else 4)

    def upper(f, y, d):
        return y - along(f, ((172, 159), (178, 157.5), (192, 154.5), (205, 154), (220, 155.5), (238, 160))) - arch(d)

    def lower(f, y, d):
        return y - along(f, ((172, 176.5), (187, 171), (200, 167), (215, 163), (238, 160.2))) - arch(d)
    shell(s, pts, faces, thick=3, bevel=0.6, inside=P(225, 170, 817), flat=0, bolts=0, least=24,
          splits=[lambda f, y, d: f - 229 - (y - 140) * 0.02, lambda f, y, d: f - 199 - (y - 140) * 0.25],
          cuts=[upper, lower], paint=lambda f, y, d, c: "green" if upper(f, y, d) > 0 > lower(f, y, d) else None)
    # A rib along its crown, proud of the rest.
    crown = [(261, 121.4), (243, 113.6), (224, 115.4), (204, 126), (190, 141.5)]
    rings = []
    for (f, y), w in zip(crown, (7, 8, 8, 7, 4)):
        rings.append([P(f + 1.5, y + 2.5, 817 - w - 3), P(f, y - 0.6, 817 - w), P(f, y - 0.6, 817 + w), P(f + 1.5, y + 2.5, 817 + w + 3)])
    loft(s, rings, "white", kind="armour", bevel=0.4, bolts=0.4)
    lathe(s, P(240, 157, 779), V((0, -1, 0)), [(2, 0), (2, 1.4), (1.2, 1.6), (0, 1.0)], "gray", 10, "armour")
    # The joint under it: a drum with its rings, seen from the front as a wheel.
    lathe(s, P(248, 160, 817), X, [(12, 0), (12, 4), (17, 5), (18, 8), (18, 20), (16, 23), (16, 30), (12, 32), (0, 32)], "dark", 24, mats=["dark", "dark", "steel", "dark", "dark", "steel", "dark", "dark", "dark"])
    lathe(s, P(227, 160, 802), V((0, -1, 0)), [(16.5, 0), (18, 2), (18, 6), (15.5, 7), (15.5, 8.6), (13, 9), (12, 7.6), (8, 7.8), (7.4, 10), (4.6, 10.6), (4, 12.4), (0, 12.8)], "dark", 28,
          mats=["dark", "steel", "steel", "dark", "steel", "steel", "dark", "dark", "steel", "dark", "steel", "steel"])
    lathe(s, P(227, 160, 832), V((0, 1, 0)), [(16.5, 0), (18, 2), (18, 6), (15.5, 7), (12, 8), (0, 8)], "dark", 24, mats=["dark", "steel", "steel", "dark", "dark", "dark"])
    ball(s, P(214, 170, 800), 7.5, "dark", 14)
    ball(s, P(235, 176, 808), 6.6, "dark", 14)
    for k in range(3):
        cable(s, [P(246, 172, 800 + 12 * k), P(234, 181, 798 + 13 * k), P(222, 182, 800 + 12 * k), P(214, 176, 804 + 10 * k)], 1.5)
    return s


def upper_arm():
    a = Part("upperarm", SHOULDER, "shoulder", pair=True)
    m = Limb(SHOULDER, ELBOW)
    d = m.d
    rings = [m.ring(14, 11, 12, 15, 18, 5), m.ring(27, 15.5, 17, 18, 22, 7), m.ring(38, 18, 20, 21, 24, 8), m.ring(56, 18.5, 20.5, 20, 22, 8), m.ring(66, 17, 17.5, 16.5, 17, 6.5)]
    limb(a, rings, [d * k for k in (0, 0, 4, 4, 0, 0, 0, 4, 4, 0)], [d * k for k in (9, 14, -3, -3, 13, 6, 13, -3, -3, 14)], thick=2.4, inside=m.at(45), bolts=0.4, bevel=0.55,
         splits=[lambda f, y, s: s - 831])
    # Plates that stand off its outside: one across the top, notched, a tongue below it, a flap to either side.
    def plate(rows, thick, mat="white", **more):
        """Rows of (t, u of its face, from v, to v)."""
        loft(a, [[m.at(t, u, v) for u, v in ((u1 - thick, v0), (u1, v0 + 1), (u1, v1 - 1), (u1 - thick, v1))] for t, u1, v0, v1 in rows], mat, kind="armour", **more)
    plate([(15, 15.5, -8, 8), (25, 20.4, -12, 12), (38, 22, -13, 13)], 4.5, bevel=0.55, bolts=0.5)
    plate([(16.5, 16.8, -4.4, 4.4), (28, 21.6, -5.6, 5.6), (33, 22.2, -3, 3)], 3, "gray", bevel=0.4)
    plate([(40, 22, -8.6, 8.6), (56, 21.8, -8, 8), (69, 19, -5.6, 5.6)], 4.5, bevel=0.55, bolts=0.6)
    plate([(41.5, 20.4, 10, 17.5), (52, 20, 9.6, 16.5), (61, 17.8, 8.6, 13)], 3.5, bevel=0.5, bolts=0.5)
    plate([(41.5, 20.4, -18.5, -10), (57, 20, -17.5, -9.6), (68, 17.4, -13.5, -8)], 3.5, bevel=0.5, bolts=0.5)
    # A key plate down its front and the sleeve it hangs from.
    loft(a, [[m.at(t, u, 17.5 if t < 20 else 21) for u in (-w, w)] + [m.at(t, u, 12) for u in (w, -w)] for t, w in ((6, 6), (17, 7), (29, 7.5))], "gray", bevel=0.5)
    lathe(a, m.at(2), d, [(12, 0), (15, 1), (15, 8), (13, 9), (13, 60), (0, 60)], "dark", 20, mats=["dark", "steel", "steel", "dark", "dark", "dark"])
    # The elbow: a yoke, a wheel between its cheeks.
    box(a, m.at(74, 0, 0), (17, 26, 24), "dark", m.way(), bevel=1)
    loft(a, [[m.at(t, u, v) for u, v in ((-7, -11), (7, -11), (7, 13), (-7, 13))] for t in (62, 84)], "gray", bevel=0.8)
    lathe(a, ELBOW - m.u * 14, m.u, [(7, 0), (9.5, 1), (9.5, 7), (11.5, 7.6), (11.5, 20.4), (9.5, 21), (9.5, 27), (7, 28)], "dark", 22, mats=["steel", "dark", "dark", "gray", "dark", "dark", "steel", "steel"])
    for u in (-12, 12):
        piston(a, m.at(66, u, -10), m.at(98, u * 0.9, -13), 2.6)
    cable(a, [m.at(60, 8, 13), m.at(76, 12, 15), m.at(92, 10, 12), m.at(106, 6, 8)], 1.5)
    cable(a, [m.at(60, -8, 13), m.at(76, -12, 14), m.at(92, -11, 11), m.at(106, -7, 8)], 1.5)
    return a


def forearm():
    a = Part("forearm", ELBOW, "upperarm", pair=True)
    m = Limb(ELBOW, WRIST)
    d = m.d
    rings = [m.ring(32, 31, 24, 25, 25, 12, 11), m.ring(56, 30, 26.5, 28, 27, 11, 11), m.ring(80, 29, 25.5, 28, 26, 10, 10), m.ring(112, 27.5, 22, 25, 23, 9, 9), m.ring(124, 26.5, 20, 23, 21, 8, 8)]

    def upper(f, y, s):
        return y - (282 + (f - 139) * 0.92 - (s - 818) * 0.45 - 12)

    def lower(f, y, s):
        return y - (308 + (f - 127) * 1.18 - (s - 818) * 0.45 - 12)
    limb(a, rings, [d * k for k in (-5, -33, -1, 2, -20, -8, -20, 2, -1, -33)], [d * k for k in (12, 18, -8, -8, 11, 8, 11, -8, -8, 17)], thick=2.6, inside=m.at(75), bolts=0.4,
         bevel=0.55, splits=[lambda f, y, s: (P(f, y, s) - m.a).dot(m.u) - 17.5, lambda f, y, s: (P(f, y, s) - m.a).dot(m.d) - 97],
         cuts=[upper, lower], paint=lambda f, y, s, c: "green" if upper(f, y, s) > 0 > lower(f, y, s) else None)
    # A rail along the outside, with a slot.
    loft(a, [[m.at(t, u, v) for u, v in ((26, -7), (32.4, -5), (32.4, 5), (26, 7))] for t in (-2, 26)], "white", kind="armour", bevel=0.5, bolts=0.3)
    loft(a, [[m.at(t, u, v) for u, v in ((-20, -6), (-27.8, -4), (-27.8, 4), (-20, 6))] for t in (44, 100)], "gray", bevel=0.5)
    # Within: the fork that holds the wheel, two rods to the wrist, the cuff.
    loft(a, [[m.at(t, u, v) for u, v in ((-w, -11), (w, -11), (w, 11), (-w, 11))] for t, w in ((6, 7.5), (36, 8.5), (60, 10))], "gray", bevel=0.8)
    for u in (-9.6, 9.6):
        loft(a, [[m.at(t, u + k, v) for k, v in ((-1.6, -8), (1.6, -8), (1.6, 8), (-1.6, 8))] for t in (-8, 30)], "dark", bevel=0.6)
    for u, v in ((13, 12), (-12, 12), (13, -12), (-12, -12)):
        piston(a, m.at(38, u, v), m.at(126, u * 0.75, v * 0.75), 3.6)
    lathe(a, m.at(40), d, [(10, 0), (10, 40), (8, 42), (8, 72), (12, 74), (12, 92), (10, 93), (10, 97), (11.5, 98), (11.5, 104), (0, 104)], "dark", 20,
          mats=["dark", "dark", "steel", "dark", "gray", "dark", "steel", "dark", "steel", "dark", "dark"])
    box(a, m.at(120, 0, 9), (17, 8, 24), "gray", m.way(), bevel=0.8)
    return a


def hand():
    h = Part("hand", WRIST, "forearm", pair=True)
    m = Limb(WRIST, P(110, 424, 791))
    ball(h, m.at(4), 9.5, "dark", 18)
    # The palm lies in the plane of the arm's side: its back looks outward.
    def block(rows, mat="gray", bevel=0.7, kind="frame", bolts=0):
        loft(h, [[m.at(t, u, v) for u, v in ((u0, v0), (u1, v0 + 1), (u1, v1 - 1), (u0, v1))] for t, u0, u1, v0, v1 in rows], mat, bevel=bevel, kind=kind, bolts=bolts)
    block([(6, -8, 7, -9, 9), (14, -9, 9, -13, 13), (30, -8, 8, -14.5, 14.5), (34, -6, 6, -14, 14)], "dark", 1.2)
    block([(4, 7, 11.5, -7, 7), (12, 8, 13.5, -11, 11), (32, 7, 12.5, -12, 12), (37, 7, 10, -11, 11)], "gray", 0.6, "frame", 0.4)
    # Fingers: three links each, curled a little inward.
    def finger(at, way, side, links, r, curl):
        d = way.normalized()
        u = (side - d * side.dot(d)).normalized()
        v = d.cross(u)
        for i, long in enumerate(links):
            w = r * (1 - 0.1 * i)
            ball(h, at, w * 1.02, "dark", 10)
            end = at + d * long
            loft(h, [[at + d * (long * t) + u * (a * w * k) + v * (b * w * k) for a, b in ((-0.8, -0.5), (-0.5, -0.85), (0.5, -0.85), (0.9, -0.5), (0.9, 0.5), (0.5, 0.85), (-0.5, 0.85), (-0.8, 0.5))]
                     for t, k in ((0.14, 0.86), (0.24, 1.06), (0.8, 1.0), (0.92 if i < 2 else 1.0, 0.7))], "gray" if i < 2 else "dark", bevel=0.35)
            at = end
            turn = Matrix.Rotation(-curl, 3, v)
            d, u = turn @ d, turn @ u
    for k, v in enumerate((11, 3.8, -3.6, -10.6)):
        finger(m.at(35, 0, v), m.d + m.v * (0.035 * (1.5 - k)), m.u, ((15, 12.5, 10), (17, 13, 10.5), (16, 12.5, 10), (13, 10.5, 9))[k], (4.1, 4.2, 4.0, 3.6)[k], 0.5)
    finger(m.at(12, -6, 12), m.d * 0.9 - m.u * 0.35 + m.v * 0.35, m.u, (13, 11, 10), 4.2, -0.12)
    return h


def thigh():
    t = Part("thigh", HIP, "hips", pair=True)
    rings = [level(360, 234, 254, 280.5, 289.5, 757, 842, 792), level(388, 226, 246, 276, 291, 757.5, 850, 794), level(425, 214, 238.5, 268, 291, 760, 858, 800), level(470, 205, 229, 262, 293.5, 771.5, 861, 812),
             level(520, 200, 221, 251, 280, 787, 861, 826), level(552, 199, 215, 245, 269, 795, 860, 836), level(574, 204, 216, 242.5, 259, 800, 858, 838)]

    # The front half and the back half meet at the middle of either side, and their bands do not.
    ahead, behind = (0, 1, 2, 3, 4), (5, 6, 7, 8, 9)

    def fore(at, slope):
        return lambda f, y, s: y - (at + (f - 229) * slope)

    def aft(at, slope):
        return lambda f, y, s: y - (at + (f - 219) * slope + max(0, 852 - s) * 0.33)
    one, two, three, four = fore(371, 0.85), fore(402, 0.88), fore(411, 0.88), fore(419, 0.88)
    five, six = aft(417, 0.37), aft(438, 0.37)

    def lip(f, y, s):
        """Where the white of the front turns round on to the dark side, and what the side has along its foot."""
        return s - along(y, ((360, 757), (425, 760), (470, 771.5), (520, 787), (552, 795), (590, 803))) - 7.5
    lines = [(fn, ahead) for fn in (one, two, three, four)] + [(lip, (0,)), (lambda f, y, s: y - (588 - max(0, s - 806) * 1.02), (0,))] + [(fn, behind) for fn in (five, six)]

    def paint(f, y, s, c):
        if c in behind:
            if five(f, y, s) > 0 > six(f, y, s):
                return "green"
            return "gray" if c == 7 and six(f, y, s) > 0 else None
        if one(f, y, s) > 0 > two(f, y, s) or (three(f, y, s) > 0 > four(f, y, s) and c < 3):
            return "green"
        if c == 0 and (lip(f, y, s) < 0 or y > 588 - max(0, s - 806) * 1.02):
            return None
        return "gray" if c in (0, 2) and four(f, y, s) > 0 else None
    limb(t, rings, lift(12, 29, 9, 2, 13, -5, -22, -44, -40, -12), lift(12, -20, -15, -15, -9, 0, 4, 10, 12, 12), thick=3, inside=P(245, 460, 812), bolts=0.32, bevel=0.6,
         cuts=lines, paint=paint, seams=(0, 5), blend=0.62, splits=[lambda f, y, s: y - 507 - (f - 240) * 0.12])
    # Edges raised along the dark panels, in front, behind and outside.
    def rail(a, b, out, w=1.1):
        side = (b - a).normalized().cross(out).normalized() * w
        loft(t, [[p - side - out * 0.6, p + side - out * 0.6, p + side + out * 1.1, p - side + out * 1.1] for p in (a, b)], "white", kind="armour", bevel=0.35)
    rail(P(266.8, 446, 764.5), P(244.8, 552, 795.4), V((0, -1, 0.1)))
    # The guard of the knee between the two halves.
    loft(t, [[P(f, y, s) for f, s in ((f0, s0), (f1, s0), (f1 + 2, s0 + 14), (f0 - 2, s0 + 14))] for y, f0, f1, s0 in ((550, 217, 246, 791.5), (568, 214, 245, 796.5), (579, 219, 241, 801))], "gray", bevel=0.7, bolts=0.4)
    # Above, the yoke in the opening, and the ball it turns on.
    ball(t, HIP, 15, "dark", 22)
    loft(t, [[P(f, y, s) for f, s in ((f0, s0), (f1, s0), (f1, 838), (f0, 838))] for y, f0, f1, s0 in ((331, 263, 281, 794), (352, 262, 284, 782), (372, 256, 280, 776))], "gray", bevel=1)
    lathe(t, P(259, 353, 772), X * -1, [(3.4, 0), (3.4, 20), (0, 20)], "steel", 12)
    prism(t, [(796, 332), (812, 327), (824, 336), (822, 352), (800, 352)], 252, 245, "gray", inset=1.5, step=3)
    for f in (259, 283):
        piston(t, P(f, 342, 826), P(f - 6, 392, 822), 4)
    # Behind, at the top: a block with a nozzle, a strut that hangs over it, a small plate.
    slab(t, [(238, 349), (262, 351), (259, 374), (235, 372)], 838, 862, inset=2.2, step=5, bolts=0.6)
    a = P(241, 368, 848)
    lathe(t, a, P(234, 392, 868) - a, [(8, 0), (8, 14), (6.6, 15), (6.6, 19), (8.6, 20), (8.6, 26), (6.8, 26.4), (6, 20), (0, 20)], "dark", 18, mats=["dark", "steel", "dark", "steel", "steel", "steel", "dark", "black", "black"])
    loft(t, [[P(f, y, s) for f, s in ((f0, 852), (f1, 852), (f1 - 1.5, s1), (f0 + 1.5, s1))] for y, f0, f1, s1 in ((346, 265, 280, 868), (380, 259.5, 274.5, 874), (410, 253.5, 269, 872), (419, 254, 267, 866))],
         "white", kind="armour", bevel=0.6, bolts=0.5)
    slab(t, [(276, 382), (287, 385), (283, 405.5), (270, 403)], 846, 864, inset=1.8, step=4, bolts=0.6)
    slab(t, [(277, 360), (290, 364), (288, 384), (274, 382)], 838, 856, "gray", inset=1.6, step=4)
    # Inside, at the back: a dark strip; at the back of the knee a fin.
    prism(t, [(826, 392), (846, 396), (850, 438), (832, 440)], 288, 297, "gray", inset=1.6, step=4)
    prism(t, [(858, 485), (868, 497), (868, 514), (857, 521)], 230, 250, "dark", inset=1.5, foot=1.5, step=3)
    # Below, what goes down to the knee.
    loft(t, [[P(f, y, s) for f, s in ((f0, s0), (f1, s0), (f1, s1), (f0, s1))] for y, f0, f1, s0, s1 in ((540, 219, 247, 806, 852), (562, 217, 246, 812, 856), (576, 219, 242, 826, 860))], "dark", bevel=1)
    lathe(t, KNEE - X * 24, X, [(9, 0), (13, 1), (14.6, 4), (14.6, 11), (12, 12), (12, 36), (14.6, 37), (14.6, 44), (13, 47), (9, 48), (8.4, 47), (0, 47)], "dark", 28,
          mats=["steel", "steel", "steel", "dark", "dark", "dark", "steel", "steel", "steel", "steel", "dark", "steel"])
    lathe(t, KNEE + X * 23.6, X, [(10.6, 0), (10.6, 1.2), (9.4, 1.6), (0, 2)], "gray", 24, mats=["steel", "dark", "gray", "gray"])
    prism(t, [(822, 570), (842, 566), (846, 586), (834, 607), (824, 600)], 216, 243, "dark", inset=2, foot=2, step=4, bevel=1)
    for f in (212, 247):
        piston(t, P(f, 560, 852), P(f, 584, 861), 2.6)
    return t


def shin():
    s = Part("shin", KNEE, "thigh", pair=True)
    rings = [level(638, 200, 208, 230, 241, 814, 875, 845, 7, 9, 9), level(666, 198.5, 203, 230, 239, 821, 876, 848, 7, 9, 8), level(684, 198, 202, 226.5, 235, 827, 875, 850, 6, 8, 7),
             level(710, 196, 201, 220.5, 227, 834.5, 871, 852, 5, 7, 6), level(745, 191.5, 199, 214.5, 219, 838, 869, 853, 5, 7, 5), level(767, 187.5, 191.5, 206.5, 213.5, 834, 867, 852, 6, 7, 6)]

    def one(f, y, d):
        return y - (664.5 + (f - 203) * 0.1)

    def two(f, y, d):
        return y - (681.5 + (f - 200) * 0.1)
    limb(s, rings, lift(-6, 26, 3.5, 1, 24, -4, 24, -6, -6, 24), [V((k * 0.18, -k * 0.3 if i in (1, 4) else 0, -k)) for i, k in enumerate((4, 17, 1, 1, 15, 6, 14, 1, 1, 15))], thick=2.6, inside=P(212, 700, 852),
         bolts=0.32, bevel=0.55, splits=[lambda f, y, d: y - 716 + (d - 850) * 0.12], cuts=[one, two], paint=lambda f, y, d, c: "green" if one(f, y, d) > 0 > two(f, y, d) else None)
    green = dict(kind="armour", bolts=0.3)
    # The plates that stand off it: outside, behind, and the dark one within.
    def plate(outline, f0, f1, lo=None, **more):
        """A plate with the band across it."""
        if lo:
            top, bottom = lo
            def cut(side, level_):
                out = []
                n = len(outline)
                for i in range(n):
                    (a, b), (c, e) = outline[i], outline[(i + 1) % n]
                    if (b - level_) * side >= 0:
                        out.append((a, b))
                    if (b - level_) * (e - level_) < 0:
                        k = (level_ - b) / (e - b)
                        out.append((a + (c - a) * k, level_))
                return out
            prism(s, cut(-1, top), f0, f1, "white", **more)
            prism(s, cut(1, top), f0, f1 + 0.01, "green", **more)
        else:
            prism(s, outline, f0, f1, **more)
    plate([(860, 613), (846, 634), (848, 652), (853, 685), (873, 685), (877, 645), (870, 634)], 200, 190.5, (664.5, 683.5), inset=2.2, step=3.5, bolts=0.4)
    prism(s, [(880, 610.5), (868, 622), (873, 641), (883, 631), (884.5, 616)], 214, 200, inset=1.6, foot=1.6, step=3, bolts=0.4)
    prism(s, [(874, 642), (888, 645), (884, 671), (874, 673)], 203, 226, "gray", inset=1.8, foot=1.8, step=3)
    prism(s, [(866, 690), (878, 672), (881, 680), (873, 698)], 206, 222, "gray", inset=1.2, foot=1.2, step=2)
    prism(s, [(838, 636), (866, 634), (868, 662), (852, 679), (840, 668)], 238, 251, "gray", inset=3, step=5, bolts=0.4)
    prism(s, [(842, 615), (860, 612), (864, 630), (846, 632)], 238, 254, inset=2, step=4, bolts=0.4)
    prism(s, [(846, 674), (862, 668), (860, 684), (850, 690)], 234, 244, "green", inset=1.4, step=3)
    prism(s, [(849, 748), (858, 743), (870, 748), (868, 771), (855, 775), (851, 760)], 192, 184.5, inset=1.6, step=3, bolts=0.5)
    prism(s, [(849, 748), (858, 743), (870, 748), (868, 771), (855, 775), (851, 760)], 214, 220.5, "gray", inset=1.6, step=3)
    prism(s, [(868, 747), (874, 750), (877, 772), (870, 776)], 194, 212, "gray", inset=1, foot=1, step=2)
    # The guard over the ankle.
    shell(s, {"a": P(190, 747, 837), "b": P(213, 747, 837), "c": P(208, 769, 830), "d": P(189, 769, 830), "e": P(180, 786, 829), "f": P(181, 772, 838), "g": P(185, 750, 846), "h": P(213, 784, 829), "i": P(217, 770, 838),
              "j": P(218, 750, 846), "k": P(180.5, 789, 842), "l": P(216, 787, 842)},
          [("a", "b", "c", "d"), ("a", "d", "e", "f", "g"), ("b", "j", "i", "h", "c"), ("f", "e", "k"), ("i", "l", "h")], thick=2.2, inside=P(200, 765, 860), bolts=0.4)
    # Within: the head that takes the knee, the bone, two long rods.
    loft(s, [[P(f, y, d) for f, d in ((f0, d0), (f1, d0), (f1, d1), (f0, d1))] for y, f0, f1, d0, d1 in ((584, 222, 236, 838, 861), (612, 220, 234, 830, 862), (640, 216, 232, 826, 860), (668, 212, 226, 836, 860))], "gray", bevel=1)
    lathe(s, P(219, 622, 846), X * -1, [(10, 0), (10, 14)], "gray", 20)
    lathe(s, KNEE - X * 7.5, X, [(13.4, 0), (13.4, 15)], "gray", 24)
    tube(s, [P(216, 660, 850), P(203, 752, 856)], 7, "dark", 10)
    for f, d in ((206, 838), (222, 838), (206, 866), (222, 866)):
        piston(s, P(f + 4, 646, d), P(f - 10, 776, d + 2), 3)
    return s


def foot():
    t = Part("foot", ANKLE, "shin", pair=True)
    turn = Matrix.Rotation(math.radians(15), 3, V((0, 0, 1)))

    def Q(q, y, s):
        """Across the foot (outer +), down, along: turned out about the ankle."""
        p = turn @ V((q, s - 863, 0))
        return V((ANKLE.x + 2, ANKLE.y, 0)) + V((p.x, p.y, 872 - y))

    back = turn.inverted()

    def own(f, y, s):
        """Q the other way: across the foot, along it."""
        p = back @ (P(f, y, s) - V((ANKLE.x + 2, ANKLE.y, 0)))
        return p.x, p.y + 863

    def parted(outline, *lines):
        """An outline cut into pieces along lines, each given by two points, a gap left between them."""
        pieces, rest = [], outline
        for (a, b), (c, d) in lines:
            n = math.hypot(c - a, d - b)
            def side(p, a=a, b=b, c=c, d=d, n=n):
                return ((c - a) * (p[1] - b) - (d - b) * (p[0] - a)) / n
            def kept(k):
                got = []
                for p, q in zip(rest, rest[1:] + rest[:1]):
                    u, v = side(p) * k - 0.4, side(q) * k - 0.4
                    if u >= 0:
                        got.append(p)
                    if u * v < 0:
                        got.append((p[0] + (q[0] - p[0]) * u / (u - v), p[1] + (q[1] - p[1]) * u / (u - v)))
                return got
            pieces.append(kept(-1))
            rest = kept(1)
        return pieces + [rest]

    def bar(outline, q0, q1, mat="dark", inset=0.0, foot_=0.0, step=None, **more):
        """An outline along the foot, drawn out across it, on the part in hand."""
        from tools import shrunk
        more.setdefault("kind", "armour" if mat == "white" else "frame")
        rings = [[Q(q0, y, s) for s, y in (shrunk(outline, foot_) if foot_ else outline)]]
        if step and foot_:
            rings.append([Q(q0 + math.copysign(step, q1 - q0), y, s) for s, y in outline])
        if step and inset:
            rings.append([Q(q1 - math.copysign(step, q1 - q0), y, s) for s, y in outline])
        rings.append([Q(q1, y, s) for s, y in (shrunk(outline, inset) if inset else outline)])
        loft(t, rings, mat, **more)
    # The ankle is a part of its own.
    whole, t = t, Part("ankle", ANKLE, "foot", pair=True)
    # Ankle: a wheel, the shank above it, struts before.
    out = (turn @ X).normalized()
    face = [(9, 8.5), (12.6, 9), (13.1, 10), (13.1, 14), (12.4, 15), (9.8, 15.6), (8.9, 14.6), (7.8, 14.6), (7.2, 15.8), (5.6, 16.2), (5.2, 15.2), (4.4, 15.2), (0, 15.8)]
    kinds = ["dark", "steel", "steel", "steel", "steel", "dark", "dark", "steel", "steel", "dark", "steel", "steel", "steel"]
    for way in (1, -1):
        lathe(t, Q(0, 791, 863), out * way, [(8.6, 0), *face], "dark", 28, mats=["dark", *kinds])
    bar([(853, 772), (867, 770), (868, 792), (858, 798), (850, 790)], -6, 6, "gray", bevel=0.8)
    bar([(848, 808), (862, 798), (871, 806), (866, 822), (846, 832), (838, 826)], -10, 10, "dark", 2.5, 2.5, 4, bevel=1)
    ball(t, Q(0, 807, 855), 9.5, "dark", 16)
    for q in (-7.5, 7.5):
        piston(t, Q(q, 780, 846), Q(q * 1.1, 822, 822), 3.7, 0.72, "steel", seg=14)
        piston(t, Q(q * 1.5, 796, 850), Q(q * 1.3, 826, 834), 3.3, 0.7, "steel", seg=14)
        cable(t, [Q(q * 1.4, 784, 846), Q(q * 1.6, 800, 834), Q(q * 1.4, 818, 826)], 1.3)
    loft(t, [[Q(q, y, s) for q, y, s in ((-w, y0, s0), (w, y0, s0), (w, y1, s1), (-w, y1, s1))] for w, y0, s0, y1, s1 in ((4.5, 784, 840, 790, 848), (5.5, 818, 815, 824, 826))], "gray", bevel=0.7)
    ankle, t = t, whole
    # The body of the foot: an arch that shows between the plates.
    bar([(794, 852), (812, 844), (836, 838), (846, 824), (860, 820), (870, 828), (864, 846), (856, 863), (794, 863)], -11.5, 11.5, "dark", 3, 3, 5, bevel=1.2)
    bar([(790, 853), (806, 846), (826, 846), (830, 858), (818, 864), (792, 864)], -14.5, 14.5, "gray", 2.4, 2.4, 3.5, bevel=0.9)
    # The plate over the instep: a roof with steep sides, stepped below.
    top = {}
    for i, (s, y, w, base, low) in enumerate(((830, 818.5, 9, 14, 841), (813, 820, 10.5, 15.5, 845), (791, 834, 12.5, 16.5, 848), (772, 846.5, 14, 17, 857), (759, 853, 14.5, 16.5, 856))):
        for j, (q, h) in enumerate(((-base, low), (-w, y), (w, y), (base, low))):
            top[(i, j)] = Q(q, h, s)
    shell(t, top, [((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)) for i in range(4) for j in range(3)], thick=2.6, inside=Q(0, 870, 810), bolts=0.55, bevel=0.6,
          splits=[lambda f, y, s: own(f, y, s)[0] - 3 - (own(f, y, s)[1] - 759) * 0.02, lambda f, y, s: own(f, y, s)[1] - 773 - own(f, y, s)[0] * 0.35])
    # Two toes, and the segments of the sole.
    for q, lean in ((14.5, 4), (-14, -3)):
        for a, b in ((q - 9, q + 9),):
            rows = [(735, 861.6, 863, 7), (737.5, 858.4, 860.4, 7.4), (773, 849.3, 854, 9.6), (788, 854, 858, 9.4)]
            rings = []
            for s, y, side_, w in rows:
                k = lean * (786 - s) / 50
                rings.append([Q(q + k - w, 869.5, s), Q(q + k - w, side_, s), Q(q + k - w * 0.8, y, s), Q(q + k + w * 0.8, y, s), Q(q + k + w, side_, s), Q(q + k + w, 869.5, s)])
            loft(t, rings, "gray", bevel=0.4, bolts=0.5, least=5)
            # A plate let into its back.
            cap = []
            for s, y, w in ((743, 856.4, 4), (746, 855.3, 5), (766, 850.2, 5.4), (770, 849.2, 4.6)):
                k = lean * (786 - s) / 50
                cap.append([Q(q + k + a * w, y + h, s) for a, h in ((-1, 1.2), (-0.86, -1), (0.86, -1), (1, 1.2))])
            loft(t, cap, "gray", bevel=0.3, bolts=0.6)
            loft(t, [[Q(q + lean * (786 - s) / 50 + a * 6, y, s) for a in (-1, 1) for y in ((869, 871.9) if a < 0 else (871.9, 869))] for s in (742, 782)], "dark", bevel=0.3)
        lathe(t, Q(q - 5, 858, 789), out, [(5, 0), (5, 10)], "steel", 12)
    for a, b, w in ((786, 800, 17.5), (801.5, 814, 16.5), (815.5, 832, 17.5), (834, 852, 15.5), (853.5, 874, 16.5)):
        bar([(a, 864.5), (a + 2, 861.5), (b - 2, 861.5), (b, 864.5), (b, 871.8), (a, 871.8)], -w, w, "gray", 1.4, 1.4, 2, bevel=0.5)
    for q in (-15, 15):
        tube(t, [Q(q, 859, 792), Q(q * 1.06, 855.5, 802), Q(q, 859, 813)], 1.4, "steel", 6)
        cable(t, [Q(q * 0.8, 838, 830), Q(q, 848, 838), Q(q * 0.9, 860, 846)], 1.6)
        piston(t, Q(q * 0.7, 824, 846), Q(q * 0.72, 858, 858), 2.8)
    # The heel: two plates, one behind the other, a dark block, the spur below.
    for piece in parted([(879, 801), (888, 813), (891, 835), (880, 843), (868, 865), (852, 862), (853, 836), (867, 812)], ((860, 814), (892, 817)), ((850, 842), (892, 851))):
        for way in (1, -1):
            bar(piece, 7.5 * way, 16 * way, "white", 1.5, 0, 3, bevel=0.5, bolts=0.6)
    for q in (15.4, -15.4):
        lathe(t, Q(q, 838, 870), out * (1 if q > 0 else -1), [(3.4, 0), (3.4, 1.2), (2.2, 1.6), (0, 1)], "gray", 12, mats=["dark", "steel", "gray", "gray"])
    loft(t, [[Q(q, y, s) for q, s in ((-w, 868), (w, 868), (w, s1), (-w, s1))] for y, w, s1 in ((806, 7.6, 884), (816, 10, 889), (834, 13, 894), (846, 13.5, 893))], "white", kind="armour", bevel=0.55, bolts=0.6)
    bar([(872, 843), (888, 841), (900, 843), (893, 866), (874, 866)], -11.5, 11.5, "gray", 1.6, 1.6, 3, bevel=0.8)
    bar([(876, 865), (901, 865), (902, 871.8), (876, 871.8)], -20, 20, "gray", 1.4, 1.4, 3, bevel=0.6)
    # Where the hangar's lines are plugged in: two sockets at the back of it.
    along_ = (turn @ V((0, 1, 0.25))).normalized()
    for y in (849, 856.5):
        lathe(t, Q(0, y, 895), along_, [(4, 0), (4, 2.6), (3.2, 3), (3.2, 5), (2.6, 5.2), (2.2, 3.4), (0, 3.2)], "dark", 14, mats=["steel", "steel", "dark", "steel", "dark", "black", "black"])
    for q in (-18, 18):
        bar([(884, 858), (897, 858), (899, 871.8), (882, 871.8)], q - 3.5, q + 3.5, "dark", 1, 1, 1.5, bevel=0.5)
    return t, ankle
