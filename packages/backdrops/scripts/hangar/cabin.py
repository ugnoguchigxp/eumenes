"""The hatch in the chest and the cabin behind it (reference-cockpit.png). The hatch turns about its foot."""
import math

from tools import MID, P, Part, V, ball, box, cable, lathe, loft, piston, prism, rounded, shell, slab, tube

X = V((1, 0, 0))
HINGE = P(MID, 222, 737)


def hatch():
    h = Part("hatch", HINGE, "chest")
    inside = P(MID, 195, 800)
    # The hood: a keel down its middle, raised over the rest; the prow below it.
    hood = {"a": P(314, 155.5, 750), "a0": P(MID, 155.5, 749), "b": P(306, 157, 752.5), "c": P(MID, 178, 721.5), "d": P(MID, 208, 723), "e": P(302.5, 190.5, 732),
            "f": P(300, 164, 754)}
    shell(h, hood, [("a", "a0", "c"), ("b", "a", "c"), ("f", "b", "c", "e"), ("e", "c", "d")], thick=2.4, sym=True, inside=inside, bolts=0.3)
    prow = {"d": P(MID, 206.5, 725.5), "e": P(303.5, 190, 735), "g": P(309.5, 219.5, 733), "g0": P(MID, 219.5, 731), "m": P(319, 219.5, 731.5)}
    shell(h, prow, [("e", "d", "m", "g"), ("d", "g0", "m")], thick=2, sym=True, inside=inside, bolts=0)
    slab(h, [(303.5, 166), (307, 164), (309.5, 178), (308, 181), (304, 180)], 747, 740.5, "gray", inset=0.7, bevel=0.3, kind="armour", both=True)
    # Its inner face: a frame, a board in it, and what the board shows.
    def on(x, t, deep):
        """Across, from the foot (0) to the head (1), into the cabin."""
        return P(MID - x, 220 - 61 * t, 738 + 18 * t) + V((0, 0.96, 0.28)) * deep
    ring = [(-25, 0), (25, 0), (26, 0.5), (24, 1), (-24, 1), (-26, 0.5)]
    loft(h, [[on(x, t, -1.5) for x, t in ring], [on(x, t, 1.6) for x, t in ring]], "gray", bevel=0.5, bolts=0.5)
    for a, b in (((-24.4, 0.02), (-25, 0.5)), ((-25, 0.5), (-23, 0.98)), ((24.4, 0.02), (25, 0.5)), ((25, 0.5), (23, 0.98)), ((-23, 0.985), (23, 0.985))):
        tube(h, [on(*a, 2.0), on(*b, 2.0)], 1.0, "bone", 4)
    board = [(-17, 0.12), (17, 0.12), (17, 0.88), (-17, 0.88)]
    loft(h, [[on(x * 1.06, 0.5 + (t - 0.5) * 1.07, 1) for x, t in board], [on(x * 1.06, 0.5 + (t - 0.5) * 1.07, 3) for x, t in board]], "dark", bevel=0.4)
    loft(h, [[on(x, t, 2.5) for x, t in board], [on(x, t, 3.15) for x, t in board]], "black", bevel=0)
    line = dict(r=0.09, mat="lamp", seg=4)
    tube(h, [on(-15, 0.5, 3.2), on(15, 0.5, 3.2)], **line)
    for r, a, b in ((6, 0.3, 2.6), (12, -0.6, 1.2), (12, 2.4, 3.6)):
        tube(h, [on(math.cos(a + (b - a) * k / 10) * r, 0.5 + math.sin(a + (b - a) * k / 10) * r / 64, 3.2) for k in range(11)], **line)
    tube(h, [on(-1.6, 0.47, 3.2), on(1.6, 0.53, 3.2)], **line)
    for x in (-14.6, 14.6):
        for t in (0.17, 0.83):
            loft(h, [[on(x + a, t + b, d) for a, b in ((-1.1, -0.012), (1.1, -0.012), (1.1, 0.012), (-1.1, 0.012))] for d in (3.1, 3.25)], "lamp", bevel=0)
    # Its rams, and its half of the hinges.
    lathe(h, HINGE + X * 20, X, [(2.2, 0), (2.6, 0.4), (2.6, 4.6), (2.2, 5)], "steel", 16, both=True)
    box(h, HINGE + V((22.5, 0.4, 2.6)), (4, 2.4, 5), "gray", both=True)
    return h


def cabin(c):
    """Goes into the chest, whose body is left open for it."""
    front, back = 751, 816
    arch = [(24, 221), (26, 214), (26.5, 178), (21, 163), (0, 160.5)]
    pts, faces = {}, []
    for i, s in enumerate((front, 772, 794, back)):
        for k, (x, y) in enumerate(arch):
            pts[(i, k)] = P(MID - x, y, s)
        pts[(i, 5)] = P(MID, 221, s)
    for i in range(3):
        faces += [(((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)), "dark") for k in range(4)]
        faces.append((((i, 5), (i, 0), (i + 1, 0), (i + 1, 5)), "black"))
    faces.append((tuple((3, k) for k in (0, 1, 2, 3, 4, 5)), "dark"))
    shell(c, pts, faces, "dark", thick=2, bevel=0.3, sym=True, inside=P(MID, 192, 785), bolts=0.25, kind="frame", hollow=True)
    # The frame of the door.
    rim = [P(MID - x, y, front - 1.5) for x, y in arch[:4]]
    tube(c, [*rim, P(MID + 21, 163, front - 1.5), *(P(MID + x, y, front - 1.5) for x, y in reversed(arch[:3]))], 1.5, "gray", 6)
    for s in (772, 794):
        tube(c, [P(MID - x, y, s) for x, y in arch], 0.9, "gray", 5, both=True)
    # Lights: one overhead, one on either wall.
    slab(c, [(MID - 6, 161.2), (MID + 6, 161.2), (MID + 6, 162.4), (MID - 6, 162.4)], 780, 785, "light", bevel=0)
    prism(c, [(784, 180), (791, 180), (791, 182), (784, 182)], MID - 26.2, MID - 25.4, "light", bevel=0, both=True)
    # Pipes round the wall, a panel, a box with a switch.
    for k in range(3):
        cable(c, [P(MID - 24.6, 217, 756 + 3 * k), P(MID - 25.4, 206, 757 + 3 * k), P(MID - 25.2, 182, 757 + 3 * k), P(MID - 21.5, 168, 759 + 3 * k), P(MID - 14, 162.8, 764 + 3 * k)], 0.8, "bone" if k == 1 else "black", both=True)
    prism(c, [(770, 186), (791, 186), (791, 212), (770, 212)], MID - 26.2, MID - 25.2, "gray", inset=0.8, bevel=0.2, both=True, bolts=0.8)
    prism(c, [(775, 190), (780, 190), (780, 198), (775, 198)], MID - 25.4, MID - 23.4, "dark", inset=0.6, bevel=0.3, both=True)
    # The floor: rails, and the ribs of its mat.
    for x in (17, 20):
        tube(c, [P(MID - x, 220.4, front - 6), P(MID - x, 220.4, back - 12)], 0.6, "steel", 4, both=True)
    for k in range(17):
        slab(c, [(MID - 15.5, 219.9), (MID + 15.5, 219.9), (MID + 15.5, 220.8), (MID - 15.5, 220.8)], front - 3 + 2.6 * k, front - 1.7 + 2.6 * k, "dark", bevel=0)
    # The seat: its base, pan, back and head, belts and buckles.
    leather = dict(mat="black", bevel=1.0)
    slab(c, [(MID - 14, 213), (MID + 14, 213), (MID + 14, 220.6), (MID - 14, 220.6)], 792, 812, "gray", bevel=0.5, bolts=0.6)
    loft(c, [[P(MID + a * w, y, s) for a, s in ((-1, s0), (1, s0), (1, 811), (-1, 811))] for y, w, s0 in ((213, 10.5, 789), (209, 11.5, 786.5), (205.5, 10.5, 788))], **leather)
    for a in (-1, 1):
        loft(c, [[P(MID + a * x, y, s) for x, s in ((7.6, s0), (11.6, s0 - 1), (12, s0 + 5), (7.6, s0 + 6))] for y, s0 in ((206, 802), (196, 803), (186, 806), (182, 808.5))], **leather)
        tube(c, [P(MID + a * 5.6, 182, 807.4), P(MID + a * 5.4, 192, 804), P(MID + a * 3.4, 201, 801.6), P(MID + a * 1.2, 205, 797)], 0.8, "gray", 4)
        box(c, P(MID + a * 5.4, 191, 804), (2.6, 1, 2), "steel", bevel=0.2)
        # Consoles at its sides with a stick on each; the pedals.
        prism(c, [(789, 203), (808, 203), (808, 217), (791, 217)], MID + a * 12.6, MID + a * 18, "gray", inset=0.8, bevel=0.4, bolts=0.6)
        prism(c, [(793, 200.5), (806, 199.5), (807, 203), (793, 203)], MID + a * 12.8, MID + a * 16.6, "black", bevel=0.6)
        tube(c, rounded([P(MID + a * 16.6, 203, 791), P(MID + a * 17, 199, 790), P(MID + a * 17.4, 195, 787.4), P(MID + a * 16, 192.4, 785.6)], 3), 0.95, "black", 7)
        ball(c, P(MID + a * 16, 192.2, 785.4), 0.8, "red", 6)
        loft(c, [[P(MID + a * x, y, s) for x in (2.4, 6.2)] + [P(MID + a * x, y, s + 0.8) for x in (6.2, 2.4)] for y, s in ((212, 787), (219.4, 782.5))], "bone", bevel=0.2)
    loft(c, [[P(MID + a * w, y, s) for a, s in ((-1, s0), (1, s0), (1, 812), (-1, 812))] for y, w, s0 in ((206, 8, 803), (194, 8, 804.4), (184, 8.4, 807), (180.5, 7.4, 808))], **leather)
    loft(c, [[P(MID + a * w, y, s) for a, s in ((-1, s0), (1, s0), (1, 812.5), (-1, 812.5))] for y, w, s0 in ((179, 4.8, 807.4), (177.5, 5.8, 806.4), (171, 5.6, 807), (169.5, 4.6, 808))], **leather)
    box(c, P(MID, 205, 797.4), (3.4, 1.4, 2), "steel", bevel=0.3)
    # The hinges, and the rams that hold the hatch.
    lathe(c, HINGE + X * 25, X, [(2.2, 0), (2.7, 0.4), (2.7, 6), (2.2, 6.4), (2.2, 7), (1.4, 7.1), (0, 6.6)], "steel", 16, both=True)
    lathe(c, HINGE + X * 15, X, [(2.2, 0), (2.6, 0.4), (2.6, 4.4), (2.2, 4.8)], "steel", 16, both=True)
    return c
