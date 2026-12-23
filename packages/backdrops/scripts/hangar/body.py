"""Head, neck, chest, belly, hips and the pack on the back, traced from the sheet."""
from tools import MID, P, Part, V, ball, box, cable, lathe, loft, piston, prism, shell, skin, slab, tube

X = V((1, 0, 0))
Z = V((0, 0, 1))


def head():
    h = Part("head", P(MID, 122, 806), "neck")
    # The crest: one long blade from over the brow down to the chin.
    def across(sf, yf, sb, yb, wf, wb):
        s, y = sf + (sb - sf) * 0.35, yf + (yb - yf) * 0.35
        return [P(MID + k * w, b, a) for a, b, w, k in (
            (sf, yf, wf, -1), (sf, yf, wf, 1), (s, y, wb, 1), (sb, yb, wb, 1), (sb, yb, wb, -1), (s, y, wb, -1))]
    loft(h, [across(796, 59, 813, 64, 9.3, 11.2), across(775, 92, 791, 100, 9.2, 11.2),
             across(757.5, 118, 770, 127, 7.4, 9), across(751.5, 129, 760, 133.5, 6.5, 7.2)],
         "white", kind="armour", bevel=0.5, bolts=0.5)
    # Beside it, a groove's width off, the cheeks, bent out about their middles.
    rows = [((797, 79), (806, 82), 14.6, 17.5), ((790, 88), (804, 93), 14.2, 23.0), ((779, 104), (796, 107), 13.4, 25.2),
            ((768, 121), (783, 124), 12.6, 23.4), ((762, 131), (770, 135), 12.4, 19.0)]
    rings = []
    for (sf, yf), (sb, yb), a, b in rows:
        s, y = sf + (sb - sf) * 0.45, yf + (yb - yf) * 0.45
        rings.append([P(MID - a, yf, sf), P(MID - a - (b - a) * 0.55, yf, sf), P(MID - b, y, s), P(MID - b + 1.2, yb, sb), P(MID - a, yb, sb)])
    loft(h, rings, "white", kind="armour", bevel=0.45, both=True, bolts=0.3)
    # Two slits in each cheek; dark grooves between them and the blade.
    for a, b in (((793, 91), (770, 124)), ((797.5, 93), (776, 124))):
        for side in (1,):
            p, q = P(MID - 23.6, a[1], a[0]), P(MID - 22.6, b[1], b[0])
            m = (p + q) / 2 + V((1.6, 0, 0))
            tube(h, [p + V((0.4, 0, 0)), m, q + V((0.4, 0, 0))], 0.95, "black", 4, "armour", both=True)
    prism(h, [(792, 82), (800, 84), (771, 128), (764, 126)], MID - 14.4, MID + 14.4, "black", bevel=0)
    # The skull behind: dark, with an ear plate, a jaw plate and a cap.
    prism(h, [(801, 83), (820, 80), (827, 96), (820, 111), (797, 123), (781, 128), (789, 106)], MID - 17, MID + 17, "dark", inset=3, foot=3, step=4, bevel=0.6)
    prism(h, [(806, 85), (812, 80), (822.5, 84), (818, 100), (810, 109), (802, 105), (801, 93)], MID - 15, MID - 25.5, inset=2.6, step=4, bevel=0.45, both=True, bolts=0.35)
    prism(h, [(801, 101), (788, 113), (777, 126), (785, 129.5), (794, 118), (803, 107)], MID - 17, MID - 26.5, inset=1.8, step=3, bevel=0.4, both=True)
    prism(h, [(812.5, 63), (817, 65.5), (829, 76), (824, 85), (811, 80)], MID - 12.6, MID + 12.6, inset=2, foot=2, step=3, bevel=0.45, bolts=0.4)
    # Behind: the blade's other end, and a plate to either side of it.
    loft(h, [[P(MID + a * w, y, s) for a, s in ((-1, s1), (1, s1), (1, s1 - 10), (-1, s1 - 10))] for y, w, s1 in ((74, 9.6, 828.5), (86, 10.4, 831), (104, 9.2, 828), (117, 7.4, 820))], "white", kind="armour", bevel=0.5, bolts=0.6)
    loft(h, [[P(MID - x, y, s) for x, s in ((13, s1), (o, s1 - 4), (o, s1 - 11), (13, s1 - 11))] for y, o, s1 in ((82, 17, 826), (92, 22.5, 829), (106, 22, 827), (117, 17, 819))], "white", kind="armour", bevel=0.45, both=True, bolts=0.3)
    lathe(h, P(MID - 14, 98, 825), X, [(8.5, 0), (9, 3), (8.2, 6), (5.5, 6.6), (5.2, 5.6), (0, 5.6)], "dark", 18, both=True)
    ball(h, P(MID - 19, 112, 807), 5.2, "dark", 12, both=True)
    return h


def neck():
    n = Part("neck", P(MID, 142, 800), "chest")
    lathe(n, P(MID, 146, 800), V((0, -0.18, 1)), [(18, -4), (18.5, 6), (15, 10), (15.6, 12), (13, 20), (13, 32), (0, 32)], "dark", 20)
    for f, s, k in ((312, 786, 4), (318, 780, 2), (306, 800, 6)):
        cable(n, [P(f - 3, 146, s), P(f - 3 + k * 0.2, 136, s - 2), P(f + 4, 126, s - 1), P(f + 7, 117, s + 2)], 1.7, "black", both=True)
    for f, s in ((311, 818), (303.5, 806)):
        piston(n, P(f, 146, s), P(f + 8, 118, s - 2), 2.6, both=True)
    # The collar it stands in.
    lathe(n, P(MID, 149.5, 800), Z, [(25.6, 0), (25.6, 2), (24.8, 2.6), (24.8, 4.2), (25.6, 4.8), (25.6, 7), (21, 7.4), (19, 5), (0, 5)], "steel", 32,
          mats=["steel", "dark", "dark", "dark", "steel", "steel", "dark", "dark", "dark"])
    return n


def chest():
    c = Part("chest", P(MID, 250, 818), "belly")
    inside = P(MID, 195, 800)
    # The plates to either side of the hatch (cabin.py), the green across them.
    side = {
        "h": P(273, 143.5, 779), "i": P(294, 146, 766), "j": P(259.5, 160, 777), "k": P(252, 180, 769), "l": P(296.5, 208.5, 741.5),
        "m": P(262, 151, 784), "e": P(302.5, 190.5, 734.5), "f": P(300, 166, 755), "g": P(309, 219.5, 734.5),
        "x": P(288, 166.5, 753), "y": P(278.5, 184, 758)}
    shell(c, side, [(("h", "i", "f", "x"), "white"), (("x", "f", "e"), "white"), (("m", "h", "j"), "green"), (("h", "x", "y", "j"), "green"),
                    (("x", "e", "l", "y"), "green"), (("e", "g", "l"), "green"), (("j", "y", "k"), "white"), (("y", "l", "k"), "white")],
          thick=2.5, both=True, inside=inside, bolts=0.35, splits=[lambda f, y, s: (f - 262) * 0.62 + (y - 168) * 0.78 - 13])
    # Its flank: from the outer corner back under the arm.
    shell(c, {"m": P(262, 151, 785), "j": P(259, 160, 778.5), "k": P(251.5, 180, 770.5), "p": P(257, 156, 800), "q": P(252, 176, 796), "r": P(253, 190, 784)},
          [("m", "j", "q", "p"), ("j", "k", "r", "q")], thick=2, both=True, inside=inside, bolts=0)
    # The rail round the collar, the blocks on the shoulders, two posts.
    shell(c, {"a": P(304, 149, 764), "b": P(314, 154.8, 752), "c": P(MID, 154.8, 751), "d": P(MID, 149, 762), "e": P(300, 151, 766), "f": P(303, 157, 754)},
          [("a", "d", "c", "b"), ("e", "a", "b", "f")], thick=2, sym=True, inside=P(MID, 180, 780), bolts=0.3)
    slab(c, [(279, 139.5), (290.5, 134), (294, 137), (294, 147), (280, 147.5)], 788, 770, inset=1.4, step=3, both=True, bolts=0.5)
    slab(c, [(295.5, 137), (299, 135), (302, 138), (302, 154), (296, 156)], 786, 768, "gray", inset=0.8, step=2, both=True)
    prism(c, [(832, 112), (845, 117), (864, 138), (850, 141), (836, 125)], 316, 303, inset=1.5, step=3, both=True, bolts=0.5)
    # The body under it all.
    def ring(y, w, front, back, k=10):
        return [P(MID + a * x, y, s) for a, x, s in ((-1, w - k, front), (1, w - k, front), (1, w, front + k), (1, w, back - k), (1, w - k, back), (-1, w - k, back), (-1, w, back - k), (-1, w, front + k))]
    # (Before the cabin's back wall it is open in the middle.)
    loft(c, [ring(150, 46, 819, 862), ring(172, 62, 819, 866), ring(206, 62, 819, 866), ring(232, 48, 819, 862), ring(250, 32, 819, 852)], "dark", bevel=0.8)
    loft(c, [[P(MID - x, y, d) for x, d in ((28, f), (w - 10, f), (w, f + 10), (w, 822), (28, 822))] for y, w, f in ((151, 44, 792), (172, 56, 788), (206, 58, 774), (223, 50, 766))], "dark", both=True, bevel=0.8)
    loft(c, [[P(MID + a * w, y, d) for a, d in ((-1, f), (1, f), (1, 822), (-1, 822))] for y, w, f in ((224, 48, 762), (236, 42, 760), (250, 30, 764))], "dark", bevel=0.8)
    loft(c, [[P(MID + a * w, y, d) for a, d in ((-1, f), (1, f), (1, 822), (-1, 822))] for y, w, f in ((150, 30, 772), (157.5, 30, 763))], "dark", bevel=0.8)
    # The intakes below: a frame round a dark mouth with its slats.
    mouth = {"A": P(256.5, 184, 768), "B": P(299, 212.5, 742), "C": P(305, 222, 738), "D": P(296.5, 245, 748), "E": P(277, 234, 757), "F": P(262, 219.5, 765),
             "G": P(252.5, 204.5, 771), "1": P(264.5, 195, 760), "2": P(297.5, 212.5, 744.5), "3": P(291.5, 226.5, 747.5), "4": P(262, 208.5, 762)}
    shell(c, mouth, [("A", "B", "2", "1"), ("B", "C", "3", "2"), ("C", "D", "E", "3"), ("E", "F", "4", "3"), ("F", "G", "4"), ("G", "A", "1", "4")],
          thick=3.5, both=True, inside=inside, bolts=0.3)
    hole = [P(264, 194.5, 768), P(298, 212, 752), P(292, 227.5, 755), P(261.5, 209, 770)]
    loft(c, [hole, [p + V((0, 5, 0)) for p in hole]], "black", both=True, bevel=0)
    for k in range(3):
        t = 0.16 + 0.3 * k
        a, b = hole[0].lerp(hole[1], t), hole[3].lerp(hole[2], t)
        a2, b2 = hole[0].lerp(hole[1], t + 0.2), hole[3].lerp(hole[2], t + 0.2)
        off = V((0, -3.5, 0))
        loft(c, [[a, a2, b2, b], [p.lerp((a + b2) / 2, 0.12) + off for p in (a, a2, b2, b)]], "dark", both=True, bevel=0.4)
    # The skirt from the mouth round to the back.
    shell(c, {"F": P(262, 220, 766), "E": P(277, 234.5, 758), "5": P(272, 242, 768), "4": P(266, 247.5, 786), "1": P(255, 222, 786), "2": P(255, 226, 812), "3": P(264, 248, 812),
              "6": P(259, 228, 838), "7": P(268, 247, 838), "0": P(254, 206, 772), "8": P(250, 208, 788)},
          [("F", "E", "5"), ("F", "5", "4", "1"), ("1", "4", "3", "2"), ("2", "3", "7", "6"), ("0", "F", "1", "8")], thick=2.2, both=True, inside=inside, bolts=0.4)
    slab(c, [(248, 201), (254, 206), (254, 232), (247, 223), (245.5, 209)], 822, 798, "gray", inset=1.2, step=3, both=True)
    slab(c, [(248.5, 187), (257.5, 186), (258.5, 203), (250, 202)], 812, 786, "dark", inset=1.6, step=4, bevel=0.9, both=True)
    # The plate that closes it below.
    shell(c, {"a": P(309, 221, 734), "a0": P(MID, 221, 732.5), "b": P(309.5, 253, 743), "b0": P(MID, 253, 742), "c": P(304.5, 224, 739), "d": P(296.5, 246, 750), "e": P(303, 251, 748)},
          [("a", "a0", "b0", "b"), ("c", "a", "b", "e", "d")], thick=3, sym=True, inside=inside, bolts=0.6)
    # Where the arms are hung: a drum, and what moves it.
    lathe(c, P(272, 160, 818), X, [(15, 0), (15, 6), (12.5, 7), (12.5, 13), (14.5, 14), (14.5, 22), (11, 23), (11, 34), (0, 34)], "dark", 22, both=True,
          mats=["dark", "dark", "steel", "dark", "dark", "dark", "steel", "dark", "dark"])
    ball(c, P(247, 178, 812), 8.5, "dark", 14, both=True)
    ball(c, P(241, 171, 826), 7, "dark", 12, both=True)
    piston(c, P(262, 188, 800), P(243, 170, 806), 4, both=True)
    piston(c, P(262, 186, 838), P(240, 168, 832), 4, both=True)
    for k in range(3):
        cable(c, [P(276, 148 + 2 * k, 800 + 10 * k), P(262, 143 + 2 * k, 804 + 10 * k), P(247, 147 + 2 * k, 808 + 9 * k), P(236, 154, 812 + 6 * k)], 1.7, both=True)
    return c


def belly():
    b = Part("belly", P(MID, 306, 815), "hips")
    inside = P(MID, 275, 810)
    shell(b, {"a": P(313, 254.5, 758), "a0": P(MID, 254.5, 757), "b": P(314, 275, 760), "b0": P(MID, 275, 759), "c": P(292.5, 250.5, 772), "d": P(297, 263, 774), "e": P(307, 271.5, 766)},
          [("a", "a0", "b0", "b"), ("c", "a", "b", "e", "d")], thick=2.6, sym=True, inside=inside, bolts=0.5)
    shell(b, {"a": P(314, 276.5, 762.5), "a0": P(MID, 276.5, 761.5), "b": P(312.5, 302, 762), "b0": P(MID, 302, 761), "c": P(307, 273.5, 768), "d": P(299, 267, 775), "e": P(286, 258.5, 786),
              "f": P(289, 274, 786), "g": P(301, 294, 773), "h": P(308.5, 301.5, 766)},
          [("a", "a0", "b0", "b"), ("c", "a", "b", "h", "g"), ("e", "d", "c", "g", "f")], thick=2.6, sym=True, inside=inside, bolts=0.45)
    # A column of discs, and the four that bend it.
    for k in range(5):
        y = 254 + 11.5 * k
        lathe(b, P(MID, y + 9, 816), Z, [(15, 0), (17.5, 1.5), (17.5, 7), (15, 8.5)], "dark", 20)
        lathe(b, P(MID, y + 11.5, 816), Z, [(12.5, 0), (12.5, 3)], "steel", 16)
    slab(b, [(MID - 15, 250), (MID + 15, 250), (MID + 13, 300), (MID - 13, 300)], 838, 850, "gray", inset=3, step=4)
    ball(b, P(279, 245, 798), 10.5, "dark", 18, both=True)
    lathe(b, P(279, 251, 798), P(278, 284, 797) - P(279, 251, 798), [(7, 0), (7.4, 2), (6.2, 3), (6.2, 19), (7.4, 20), (7.4, 26), (5, 27), (5, 34)], "dark", 14, both=True,
          mats=["steel", "dark", "dark", "dark", "steel", "steel", "dark", "dark"])
    ball(b, P(289, 297, 800), 12.3, "dark", 20, both=True)
    lathe(b, P(289, 297, 790), V((0, -1, 0)), [(6, 0), (6, 4), (4.4, 4.6), (0, 4.6)], "steel", 14, both=True)
    prism(b, [(784, 291), (806, 288), (812, 308), (792, 314)], 312, 299, "dark", inset=2, step=4, bevel=0.8, both=True)
    ball(b, P(292, 262, 797), 9, "dark", 16, both=True)
    ball(b, P(296, 270, 786), 6.6, "dark", 14, both=True)
    ball(b, P(291, 283, 794), 6.6, "dark", 14, both=True)
    piston(b, P(286, 250, 838), P(293, 300, 836), 4.6, both=True)
    slab(b, [(274, 281), (278, 279), (278, 299), (274, 298)], 812, 800, "gray", both=True)
    return b


def hips():
    h = Part("hips", P(MID, 325, 815))
    # The block in the middle: a lit face above, a long one under it, a dark foot.
    def ring(y, fw, sw, front, bend, back=763):
        return [P(MID + a * w, y, s) for a, w, s in ((-1, sw, back), (-1, sw, bend), (-1, fw, front), (1, fw, front), (1, sw, bend), (1, sw, back))]
    rings = [ring(303, 10.5, 21, 747, 756), ring(315, 10.5, 21, 741, 751), ring(334, 10.5, 20.5, 734, 745), ring(360, 9, 16, 733, 743), ring(378, 8.6, 13.4, 736.5, 743)]
    up = V((0, 0, 11.5))
    skin(h, rings, wrap=False, top=[up * 0, up * 0, up * -1, up * -1, up * 0, up * 0], bottom=[V((0, 0, -14))] * 2 + [V((0, 0, 0))] * 2 + [V((0, 0, -14))] * 2,
         thick=2.6, inside=P(MID, 345, 763), bolts=0.55, bevel=0.55)
    loft(h, [[P(MID + a * w, y, s) for a, s in ((-1, f), (1, f), (1, 760), (-1, 760))] for y, w, f in ((372, 8.6, 739), (392, 9.2, 743.5))], "gray", bevel=0.5)
    slab(h, [(MID - 10, 303), (MID + 10, 303), (MID + 10, 322), (MID - 10, 322)], 772, 747, inset=1, step=2, kind="armour")
    slab(h, [(MID - 18, 306), (MID + 18, 306), (MID + 16, 372), (MID - 16, 372)], 850, 758, "dark", bevel=1)
    # The tail behind.
    tail = [ring(y, fw, sw, f, b, 850) for y, fw, sw, f, b in ((303, 11, 15.5, 872, 868), (334, 11.5, 15.5, 879, 872), (372, 11, 14, 876, 870), (414, 9.5, 11, 869, 865))]
    skin(h, tail, wrap=False, thick=2.6, inside=P(MID, 355, 840), bolts=0.5, bevel=0.55)
    # A saddle over either hip, open below where the leg swings.
    s = {
        "h1": P(262, 297, 775), "h2": P(272, 294.5, 772), "h3": P(281, 297.5, 771), "h4": P(291.5, 312, 768), "h5": P(295.5, 328, 767), "h6": P(290.5, 346.5, 769),
        "h7": P(283, 344.5, 768), "h8": P(275, 331, 766), "h9": P(265.5, 321.5, 767), "h10": P(252.5, 320, 779), "h11": P(254, 308, 782),
        "r1": P(271, 301.5, 764), "r2": P(277, 319, 759),
        "t1": P(261, 295.5, 815), "t2": P(273, 292, 815), "t11": P(250, 307, 815), "t10": P(248.5, 322, 815),
        "b1": P(262, 299, 858), "b2": P(294, 303, 862), "b3": P(302, 330, 866), "b4": P(306, 375, 866), "b5": P(296, 371, 866), "b6": P(287, 345, 868), "b7": P(273.5, 328, 868),
        "b8": P(258, 322, 862), "q": P(281, 312, 871)}
    shell(h, s, [("h11", "h1", "r1", "r2", "h9", "h10"), ("h1", "h2", "r1"), ("h2", "h3", "r1"), ("r1", "h3", "h4", "r2"), ("r2", "h4", "h5"), ("r2", "h5", "h6", "h7", "h8"), ("r2", "h8", "h9"),
                 ("h11", "h10", "t10", "t11"), ("h1", "h11", "t11", "t1"), ("h2", "h1", "t1", "t2"), ("t11", "t10", "b8"), ("t1", "t11", "b8", "b1"), ("t2", "t1", "b1", "b2"),
                 ("b1", "b8", "b7", "q"), ("b1", "q", "b2"), ("q", "b7", "b6"), ("q", "b6", "b5", "b3"), ("b3", "b5", "b4"), ("b2", "q", "b3")],
          thick=2.8, both=True, inside=P(276, 326, 815), bolts=0.4, bevel=0.55)
    # From the hip to the middle, before and behind.
    shell(h, {"a": P(283, 305, 776), "b": P(291, 307, 772), "c": P(309, 317, 764), "d": P(309, 336, 766), "e": P(296, 326, 770)},
          [("a", "b", "e"), ("b", "c", "d", "e")], thick=2, both=True, inside=P(296, 330, 815), bolts=0.4)
    # What lies between: the ball of the hip, its yoke, and the rest of the works.
    lathe(h, P(312, 330, 815), X, [(13, 0), (13, 10), (16, 11), (16, 18), (12, 20), (12, 26), (0, 26)], "dark", 20, both=True, mats=["dark", "steel", "dark", "dark", "steel", "dark", "dark"])
    ball(h, P(298, 341, 795), 10.5, "dark", 16, both=True)
    ball(h, P(306, 361, 786), 8.6, "dark", 14, both=True)
    ball(h, P(297, 365, 800), 8, "dark", 14, both=True)
    lathe(h, P(306, 361, 778.5), V((0, -1, 0)), [(4, 0), (4, 2), (2.6, 2.4), (0, 2.4)], "steel", 10, both=True)
    slab(h, [(303.5, 369.5), (317, 372), (317, 386), (311, 384.5)], 786, 770, inset=1.4, step=3, both=True)
    slab(h, [(293, 372), (302, 369), (311, 385), (294, 389)], 812, 784, "dark", inset=2, step=4, both=True)
    for k in range(3):
        cable(h, [P(312, 324 + 5 * k, 778), P(301, 330 + 7 * k, 770 + 2 * k), P(293, 344 + 6 * k, 778), P(297, 362 + 4 * k, 792)], 1.5, both=True)
    prism(h, [(866, 312), (877, 311), (882, 331), (872, 346)], 303, 291, "gray", inset=2, step=3, both=True)
    return h


def pack():
    p = Part("pack", P(MID, 190, 866), "chest")
    c = 287.3
    # Two tanks of ten sides with a band round them, cut away below where the bells come out.
    def ring(y, w, front, back, n=15.5, k=9):
        return [P(c - a * x, y, s) for a, x, s in ((1, w, (front + back) / 2), (1, w, back - k), (1, n, back), (-1, n, back), (-1, w, back - k), (-1, w, (front + back) / 2),
                                                   (-1, w, front + k), (-1, n, front), (1, n, front), (1, w, front + k))]
    down = [V((0, 0, d)) for d in (-14, -5, 4.5, 4.5, -5, -14, -30, -33, -33, -30)]
    top = [V((0, 0, d)) for d in (-2, -3, 0, 0, -3, -2, 1, 2, 2, 1)]
    skin(p, [ring(142, 21, 868, 902, 14, 7), ring(149, 24, 867, 909), ring(172, 25.5, 868, 917), ring(195, 25.5, 868, 922), ring(222, 25, 866, 926)],
         bottom=down, top=top, thick=2.6, inside=P(c, 190, 892), both=True, bolts=0.35, bevel=0.6,
         splits=[lambda f, y, s: y - 155 - (s - 890) * 0.1, lambda f, y, s: s - 889 - (y - 180) * 0.12],
         cuts=[lambda f, y, s: y - (172 - (s - 868) * 0.07), lambda f, y, s: y - (195 - (s - 868) * 0.09)],
         paint=lambda f, y, s, k: "green" if 172 - (s - 868) * 0.07 < y < 195 - (s - 868) * 0.09 else None)
    slab(p, [(c - 20, 143), (c + 20, 143), (c + 20, 230), (c - 20, 230)], 872, 908, "black", both=True, bevel=0)
    slab(p, [(c - 14, 142.5), (c + 14, 142.5), (c + 14, 146), (c - 14, 146)], 870, 902, both=True, inset=0.6)
    prism(p, [(862, 127), (890, 131), (898, 140), (900, 146), (868, 146)], c - 8.5, c + 8.5, inset=1.6, foot=1.6, step=2.5, both=True, bolts=0.5)
    prism(p, [(864, 133), (886, 136), (892, 146), (868, 146)], c - 12.5, c + 12.5, "gray", inset=1.4, foot=1.4, step=2, both=True)
    # The spine between them.
    prism(p, [(884, 142), (912, 147), (923, 160), (935, 215), (930, 231), (915, 243), (884, 243)], MID - 10.5, MID + 10.5, "gray", inset=2.2, foot=2.2, step=3, bevel=0.6, bolts=0.4)
    shell(p, {"a": P(313.5, 151, 903), "b": P(316, 137, 893), "c": P(MID, 136, 892), "d": P(MID, 141, 911), "e": P(319, 142, 911), "f": P(317, 152, 916)},
          [("b", "c", "d", "e"), ("a", "b", "e", "f")], thick=2, sym=True, inside=P(MID, 170, 880), bolts=0.3)
    slab(p, [(MID - 3, 162), (MID + 3, 162), (MID + 3, 172), (MID - 3, 172)], 915, 926.6, "black", bevel=0)
    slab(p, [(MID - 8, 240), (MID + 8, 240), (MID + 8.5, 300), (MID - 8.5, 300)], 846, 866, "dark", inset=1.5, step=3)
    for y in (252, 270, 288):
        slab(p, [(MID - 14, y), (MID + 14, y), (MID + 14, y + 5), (MID - 14, y + 5)], 850, 868, "dark", bevel=0.4)
    for y in (160, 205):
        slab(p, [(MID - 22, y), (MID + 22, y), (MID + 22, y + 16), (MID - 22, y + 16)], 858, 890, "dark", bevel=0.8)
    # A small one at either side.
    a, b = P(264, 184, 850), P(247, 219, 857)
    lathe(p, a, b - a, [(6, -6), (8, -2), (8, 5), (9.4, 6), (9.4, 10), (8.4, 11), (8.8, 15), (11, 17), (11, 19), (9.8, 20), (13.6, 41), (14.6, 42), (14.6, 44), (13, 44.2), (11.5, 38), (7, 26), (0, 25)],
          "steel", 24, both=True, mats=["dark"] * 5 + ["steel"] * 8 + ["dark", "black", "black", "black"])
    ball(p, P(265, 178, 846), 8, "dark", 14, both=True)
    box(p, P(270, 182, 856), (12, 26, 18), "dark", both=True, bevel=1)
    return p


def bells():
    """The two large ones under the tanks."""
    p = Part("bells", P(MID, 214, 898), "pack")
    c = 287.3
    way = V((0, 0.235, -1))
    lathe(p, P(c, 214, 898), way, [(13, 0), (13, 9), (16, 10), (16.4, 15), (18.5, 16), (20.5, 26), (27, 29.5), (28, 31.5), (28, 33.5), (25, 36), (20, 37.5), (21, 44), (23.8, 50), (24.6, 50.6), (24.2, 51.6),
                                    (28.2, 60), (29, 60.6), (28.6, 61.6), (31.5, 72), (33.2, 73), (33.2, 74.4), (31.2, 74.6), (30.2, 72), (24, 52), (16, 42), (0, 41)], "steel", 36, both=True,
          mats=["dark", "dark", "dark", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel", "steel",
                "dark", "dark", "black", "black"])
    for k in range(8):
        from math import cos, sin, tau
        a = tau * k / 8
        at = P(c, 214, 898) + way.normalized() * 20
        side = V((cos(a), sin(a) * 0.97, sin(a) * 0.23))
        tube(p, [at + side * 21, at + side * 23 + way * 9, at + side * 19.5 + way * 19], 1.0, "dark", 5, both=True)
    return p
