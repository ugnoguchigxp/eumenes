"""What is under the armour, from the machine at the left of reference-parts.png: light ribs, beams with
slots in them, rods and rams. Points are read off that picture and brought to the sheet by R()."""
import math

from limbs import ELBOW, KNEE, SHOULDER, WRIST, along
from tools import MID, Limb, P, V, ball, box, cable, lathe, loft, piston, tube

X = V((1, 0, 0))
DOWN = ((28, 60), (112, 138), (140, 160), (237, 250), (318, 330), (400, 408), (583, 597), (640, 642), (745, 745), (805, 791), (897, 872))


def R(f, y, s, by=0.0):
    return P(MID + (f - 319) * 0.935 + by, along(y, DOWN), s)


def strut(part, a, b, w, deep, mat="bone", front=None, both=False, bevel=0.35, w2=None, bolts=0):
    """A flat bar from a to b, w wide across the way it faces."""
    d = (b - a).normalized()
    n = V(front or (0, -1, 0))
    n = (n - d * n.dot(d)).normalized()
    side = n.cross(d)
    rings = [[p + side * x * k / 2 + n * z * deep / 2 for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p, k in ((a, w), (b, w2 or w))]
    loft(part, rings, mat, both=both, bevel=bevel, bolts=bolts, kind="frame")


def chain(part, points, w, deep, mat="bone", eyes=True, **more):
    """Bars one after another, an eye with its pin where they meet."""
    for a, b in zip(points, points[1:]):
        strut(part, a, b, w, deep, mat, **more)
    if eyes:
        n = V(more.get("front") or (0, -1, 0)).normalized()
        for p in points:
            lathe(part, p - n * deep * 0.62, n, [(w * 0.72, 0), (w * 0.72, deep * 1.2), (w * 0.5, deep * 1.24), (w * 0.42, deep * 1.1), (0, deep * 1.1)], mat, 8, both=more.get("both", False),
                  mats=[mat, mat, "dark", "steel", "steel"])


def slotted(part, a, b, w0, w1, deep, holes, front=None, mat="bone"):
    """A beam with long holes: two rails and what crosses between them."""
    d = (b - a).normalized()
    n = V(front or (0, -1, 0))
    n = (n - d * n.dot(d)).normalized()
    side = n.cross(d)
    long = (b - a).length

    def at(t, k):
        return a + d * long * t + side * k * (w0 + (w1 - w0) * t) / 2
    for k in (-1, 1):
        strut(part, at(0, k * 0.78), at(1, k * 0.78), w0 * 0.24, deep, mat, tuple(n), w2=w1 * 0.24)
    edges = [0, *(t for h in holes for t in h), 1]
    for i in range(0, len(edges), 2):
        if edges[i + 1] - edges[i] > 0.005:
            strut(part, at(edges[i], 0), at(edges[i + 1], 0), w0 * 0.8, deep * 0.82, mat, tuple(n), w2=w1 * 0.8, bolts=0.4)


def add(parts):
    chest(parts["chest"])
    arm(parts["shoulder"], parts["upperarm"], parts["forearm"])
    hip(parts["hips"], parts["belly"])
    leg(parts["thigh"], parts["shin"])


def chest(c):
    more = dict(both=True, bolts=0.4)
    # The truss: a bar under the collar, out to the shoulders, in to the foot of the hatch.
    strut(c, R(302, 140, 760), R(319, 141, 757), 7, 3, both=True)
    chain(c, [R(302, 140, 760), R(284, 137, 770), R(262, 168, 777), R(303, 222, 747)], 5, 3, **more)
    chain(c, [R(262, 168, 777), R(246, 168, 789)], 4.5, 3, **more)
    chain(c, [R(284, 137, 770), R(268, 124, 784), R(256, 128, 796), R(246, 168, 789)], 3.4, 2.6, **more)
    strut(c, R(303, 226, 745), R(319, 227, 743), 9, 3.4, both=True)
    chain(c, [R(289, 146, 770), R(289, 190, 758)], 4.4, 3, mat="gray", **more)
    chain(c, [R(246, 172, 792), R(246, 200, 790), R(262, 214, 778), R(300, 232, 756)], 3.4, 2.6, **more)
    # Tanks, lines and rams in the bays between.
    for f, y, s, r, long in ((270, 150, 789, 6.6, 26), (258, 186, 784, 5.2, 20), (276, 186, 776, 5, 26)):
        lathe(c, R(f, y, s), V((0, 0, -1)), [(r * 0.5, -1.6), (r, 0), (r, 3), (r * 1.08, 3), (r * 1.08, 5), (r, 5), (r, long - 3), (r * 0.6, long), (0, long)], "dark", 10, both=True,
              mats=["dark", "dark", "steel", "steel", "steel", "dark", "dark", "dark", "dark"])
    for k in range(4):
        cable(c, [R(252 + 3 * k, 206, 781), R(262 + 4 * k, 196 + 2 * k, 773), R(278 + 3 * k, 204 + 3 * k, 766), R(292 + 2 * k, 222, 756)], 1.1, "black" if k % 2 else "bone", both=True, seg=5)
    for y in (150, 170, 190):
        strut(c, R(262, y, 830), R(300, y - 4, 830), 3, 3, "gray", both=True)
    # Ribs round the side to the back.
    for y, w in ((168, 74), (186, 73), (204, 70), (222, 64)):
        z = along(y, DOWN)
        tube(c, [P(MID - w + 5, z, 790), P(MID - w, z, 804), P(MID - w, z, 836), P(MID - w + 9, z, 856), P(MID - w + 28, z, 866)], 2.0, "bone", 5, both=True)


def arm(shoulder, upper, fore):
    # A band of plates over the wheel of the shoulder.
    last = None
    for i in range(8):
        a = math.radians(-14 + 29 * i)
        p = V((SHOULDER.x + math.cos(math.radians(180) - a) * -1 * -27, SHOULDER.y - 6, SHOULDER.z + math.sin(a) * 27))
        if last:
            way = ((p + last) / 2 - SHOULDER).normalized()
            strut(shoulder, last, p, 26, 2.2, "bone", tuple(way), bolts=0.4)
        last = p
    m = Limb(SHOULDER, ELBOW)
    strut(upper, m.at(22, 0, 10), m.at(64, 0, 10), 14, 6, "gray", tuple(m.v), w2=12, bolts=0.6)
    for u, v in ((13.5, 4), (-13.5, 4), (12, -12), (-12, -12)):
        piston(upper, m.at(14, u * 0.8, v), m.at(68, u, v), 2.8, 0.6)
    strut(upper, m.at(26, 15.5, -4), m.at(66, 15.5, -4), 9, 2, "bone", tuple(m.u), bolts=0.5)
    strut(upper, m.at(30, -16, -4), m.at(72, -14, -4), 9, 2, "bone", tuple(-m.u), bolts=0.5)
    m = Limb(ELBOW, WRIST)
    chain(fore, [m.at(-12, 23, 0), m.at(26, 25, 0), m.at(70, 23, 0), m.at(108, 19, 0)], 6, 2.4, "bone", front=tuple(m.u), bolts=0.4)
    chain(fore, [m.at(-4, -19, 0), m.at(34, -21, 0), m.at(60, -16, 0)], 6, 2.4, "bone", front=tuple(-m.u), bolts=0.4)
    for t, w in ((44, 34), (100, 28)):
        strut(fore, m.at(t, w / 2, 9), m.at(t, -w / 2, 9), 8, 3, "bone", tuple(m.v), bolts=0.6)
        strut(fore, m.at(t, w / 2, -9), m.at(t, -w / 2, -9), 8, 3, "bone", tuple(-m.v), bolts=0.6)
    for k in range(3):
        cable(fore, [m.at(24, -8 + 8 * k, 16), m.at(52, -10 + 9 * k, 17), m.at(84, -8 + 8 * k, 15), m.at(116, -5 + 5 * k, 13)], 1.1, "black")


def hip(h, b):
    for s, way in ((783, -1), (851, 1)):
        chain(h, [P(283, 305, s), P(265, 305, s), P(259, 316, s), P(268, 324, s)], 4.4, 2.4, "bone", front=(0, way, 0), both=True, eyes=False, bolts=0.4)
        chain(h, [P(283, 305, s), P(289, 326, s), P(285, 339, s)], 4.4, 2.4, "bone", front=(0, way, 0), both=True, eyes=False, bolts=0.4)
        chain(h, [P(289, 313, s), P(MID, 322, s)], 5, 2.6, "bone", front=(0, way, 0), both=True, eyes=False, bolts=0.4)
    for f in (264, 283):
        strut(h, P(f, 305, 783), P(f, 305, 851), 5, 2, "bone", (0, 0, 1), both=True, bolts=0.4)
    slotted(h, P(MID, 306, 757), P(MID, 372, 754), 26, 17, 3, ((0.12, 0.42), (0.52, 0.86)))
    slotted(b, P(MID, 252, 772), P(MID, 300, 774), 30, 24, 3, ((0.14, 0.44), (0.56, 0.88)), mat="gray")
    for k in range(4):
        strut(b, P(MID - 14, 256 + 12 * k, 773), P(MID - 32 + 3 * k, 260 + 12 * k, 784), 3.4, 2, "bone", both=True)


def leg(t, s):
    # The bone of the thigh: a beam with two long holes, a yoke at its head, one at its foot.
    slotted(t, P(260, 374, 776), P(231, 562, 818), 22, 17, 7, ((0.13, 0.36), (0.42, 0.66), (0.8, 0.9)))
    slotted(t, P(258, 378, 846), P(231, 562, 852), 20, 16, 5, ((0.16, 0.42), (0.5, 0.78)), front=(0, 1, 0), mat="gray")
    strut(t, P(243, 378, 780), P(277, 378, 780), 12, 7, "bone", bolts=0.6)
    strut(t, P(217, 556, 818), P(246, 556, 818), 10, 7, "bone", bolts=0.6)
    # The rod that runs down outside, over its knuckle; the plate within.
    lathe(t, P(238, 372, 806), X, [(9, 0), (9, 9), (7, 10), (7, 12), (3, 12.4), (0, 11.4)], "dark", 16, mats=["dark", "steel", "steel", "dark", "steel", "steel"])
    piston(t, P(228, 380, 806), P(214, 456, 812), 4.4, 0.5, "steel")
    chain(t, [P(214, 456, 812), P(208, 500, 822), P(209, 552, 836)], 9, 3.4, "bone", front=(1, 0, 0), bolts=0.4)
    chain(t, [P(284, 440, 822), P(281, 486, 828), P(256, 560, 842)], 11, 2.6, "bone", front=(-1, 0, 0), bolts=0.4)
    piston(t, P(280, 384, 818), P(284, 440, 822), 3.6)
    # Muscles: long dark cylinders, a ball half way down.
    for f0, y0, s0, f1, y1, s1, r in ((238, 392, 812, 222, 548, 830, 5.2), (270, 392, 806, 246, 548, 830, 5.8), (262, 394, 832, 242, 552, 846, 5), (244, 394, 834, 226, 552, 846, 4.6)):
        piston(t, P(f0, y0, s0), P(f1, y1, s1), r, 0.6, seg=14)
    ball(t, P(219, 506, 834), 7.6, "dark", 14)
    ball(t, P(264, 508, 838), 6.6, "dark", 14)
    for k in range(3):
        cable(t, [P(250 + 4 * k, 384, 790), P(240 + 5 * k, 430, 790 + 3 * k), P(234 + 6 * k, 490, 804 + 2 * k), P(226 + 6 * k, 550, 822)], 1.2, "black")
    # The shin: a fork that takes the knee, a beam, rods from the calf to the ankle.
    slotted(s, P(213, 654, 838), P(203, 750, 846), 15, 11, 9, ((0.2, 0.44), (0.56, 0.8)))
    for f in (206.5, 233):
        chain(s, [P(f, 616, 842), P(f - 1, 634, 836), P(219.5 + (f - 220) * 0.5, 654, 838)], 5, 4, "bone", bolts=0.4)
    strut(s, P(206, 650, 836), P(231, 650, 836), 8, 5, "bone", bolts=0.6)
    chain(s, [P(205, 618, 852), P(196, 648, 856), P(199, 682, 856), P(203, 704, 856)], 7, 3.4, "gray", front=(1, 0, 0), bolts=0.4)
    piston(s, P(203, 704, 856), P(193, 774, 858), 2.4, 0.4, "steel")
    chain(s, [P(236, 620, 852), P(238, 652, 856), P(230, 684, 856), P(222, 706, 856)], 7, 3.4, "gray", front=(-1, 0, 0), bolts=0.4)
    piston(s, P(222, 706, 856), P(211, 776, 858), 2.4, 0.4, "steel")
    strut(s, P(193, 756, 846), P(212, 756, 846), 8, 6, "bone", bolts=0.6)
