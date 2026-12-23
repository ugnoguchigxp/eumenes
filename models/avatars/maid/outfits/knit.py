"""The first set: a brick-red cable jumper with a turned-down high collar, a wrapped tartan skirt
with two buckled straps, dark tights and chestnut ankle boots."""
from cloth import *  # noqa: F403

WOOL, DEEP, LIGHT = "934446", "55201f", "b05c58"
LEATHER, LEATHER_DARK = "5d3830", "2f1b18"
BRASS, BRASS_DARK = "c69a58", "7c5628"


def materials():
    from materials import paint
    paint("wool", "Knit • brick cable", WOOL, rough=0.86, spec=0.08)
    paint("rib", "Knit • ribbing", WOOL, rough=0.88, spec=0.08)
    paint("tartan", "Skirt • tartan wool", "4e3a34", rough=0.84, spec=0.08)
    paint("lining", "Skirt • lining", "2c2220", rough=0.8, spec=0.06)
    paint("tights", "Tights • charcoal", "4b4045", rough=0.7, spec=0.1)
    paint("leather", "Leather • chestnut", LEATHER, rough=0.42, spec=0.3)
    paint("tread", "Leather • stacked sole", "2f2624", rough=0.6, spec=0.2)
    paint("thread", "Seam • waxed thread", "a87a5c", rough=0.6, spec=0.1)
    paint("brass", "Brass • antique", BRASS, rough=0.34, metal=0.7, spec=0.7)


# ---- the jumper ------------------------------------------------------------------------------
# h: half width, front, side seam, back, roundness. Her own bodice with the room of a loose knit,
# which hangs straight from the bust and blouses over the waistband.
BODY = table([
    (190, 25, 732, 757, 783, .97), (196, 34, 728.5, 757, 787, .94), (201, 47.5, 725.5, 758, 790, .9),
    (206, 61, 722.5, 759.7, 793, .86), (214, 76, 718, 761, 797, .81), (224, 82, 712.5, 761, 800.5, .81),
    (237, 81, 705.5, 759, 802.5, .86), (249, 77.5, 697.5, 756, 803.5, .874), (262, 75.5, 688, 751.5, 803.5, .86),
    (274, 76, 679.5, 746.5, 802, .84), (284, 77, 672.5, 743.5, 800, .82), (296, 77, 669, 741.5, 798.5, .8),
    (307, 76, 668.5, 740, 797, .81), (320, 74.5, 669.5, 739, 795, .84), (335, 74, 671.5, 738, 793.5, .88),
    (350, 75, 672, 737, 792.5, .92), (362, 75.5, 674, 737, 791.5, .94), (371, 73.5, 677.5, 737, 789.5, .95),
    (378, 67, 684, 737, 785.5, .96), (383, 60, 690, 737, 781, .97)])


def body():
    a = np.linspace(0, TAU, 400, endpoint=False)
    h = np.r_[np.linspace(190, 376, 156), np.linspace(377, 383, 7)]
    A, H = np.meshgrid(a, h)
    turn = A / TAU * 8
    H = H + along_cables(turn) * smooth(190, 212, H) * smooth(379, 366, H)
    rise, shade = cables(turn, H)
    # Plain at the neck, where the collar lies, and drawn together above the waistband.
    k = smooth(196, 208, H) * smooth(382, 372, H)
    gather = np.cos(A * 34 + 0.6 * np.sin(5 * A)) * smooth(358, 379, H)
    soft = (1.6 * np.sin(3 * A + 0.045 * H) * smooth(300, 345, H) * smooth(383, 372, H)
            + 1.3 * bell(H - 338 + 9 * np.cos(2 * A), 5.5) - 1.2 * bell(H - 349 + 9 * np.cos(2 * A), 5))
    off = 3.0 * rise * k + soft + 0.9 * gather
    x, d = section(BODY(H), A, off)
    # The neckline is cut lower in front.
    down = np.maximum(0, (221 - H) / 31) * (7.5 + 13.78 * np.maximum(0, np.cos(A)) ** 2)
    P = np.stack([x, d, H + down], -1)
    dark = shade * k + 0.45 * np.clip(-gather, 0, 1) * smooth(360, 380, H)
    dark = dark + 0.25 * bell(H - 383, 8) + 0.18 * bell(np.abs(np.sin(A)) - 1, 0.25)
    C = blend(blend(WOOL, LIGHT, np.clip(rise, 0, 1) * 0.45 * k), DEEP, dark * 0.86)
    sheet("Jumper • body", P, "wool", C)
    tag("torso")


def collar():
    a = np.linspace(0, TAU, 288, endpoint=False)
    # Up inside, over the fold and down outside: radius across, radius deep, height.
    prof_ = np.array([(23.5, 24, 216), (24.5, 25.5, 200), (25.5, 27.5, 186), (27.0, 29.5, 176.5), (29.6, 32, 172.2),
                      (32.6, 34.8, 172.0), (35.0, 37, 175), (36.2, 38.2, 182), (37, 39, 192), (38, 40, 202),
                      (39.4, 41.4, 210), (40.2, 42.2, 214), (39.6, 41.6, 216.2), (37.4, 39.6, 216), (35.6, 37.8, 213)])
    v = np.linspace(0, len(prof_) - 1, 64)
    prof_ = np.stack([np.interp(v, range(len(prof_)), c) for c in prof_.T], -1)
    rx, rd, h = (c[:, None] for c in prof_.T)
    w, shade = ribs(a[None] / TAU * 44)
    out = smooth(0, 34, v * 0 + np.arange(64))[:, None]
    grow = 0.95 * w * (0.4 + 0.6 * out)
    front = np.maximum(0, np.cos(a))[None]
    x = (rx + grow) * np.sin(a)
    d = 758.5 - (rd + grow) * np.cos(a) - 2.5 * front
    # It sits lower in front, under the chin, and on the shoulders at the sides.
    H = h + 12.5 * front**1.6 + 2.0 * np.sin(3 * a + 0.7)[None] * smooth(195, 214, h)
    under = np.linspace(0, 1, 64)[:, None]
    dark = 0.62 * shade + 0.55 * smooth(0.3, 0.0, under) + 0.3 * bell(under - 0.97, 0.06)
    C = blend(blend(WOOL, LIGHT, 0.3 * (w > 0)), DEEP, dark * 0.85)
    sheet("Jumper • collar", np.stack([x, d + 0 * h, H], -1), "rib", C, out=np.stack([0 * h[:, 0], 758.5 + 0 * h[:, 0], h[:, 0]], -1))
    tag("neck")


ARM = [(42, 758.5, 227), (54, 759, 230), (65.5, 759.5, 238), (75, 760, 253), (83.5, 760, 277), (92.5, 760, 312),
       (102.5, 760, 355), (118, 755.5, 388), (135, 749, 421), (150, 744, 447), (163.5, 739.3, 471)]


def sleeves():
    n = 190
    path = even(ARM, n)
    s = length(path)
    a = np.linspace(0, TAU, 200, endpoint=False)
    f = s / s[-1]
    # Loose, fullest below the elbow, and gathered into the cuff.
    r = table([(0, 14, 24), (.05, 18, 30.5), (.11, 22.5, 34.5), (.18, 25.5, 36), (.27, 26.8, 34), (.42, 27, 30), (.56, 28, 29.5),
               (.70, 31.5, 31.5), (.80, 33.5, 33.5), (.88, 32, 32), (.94, 26.5, 26.5), (.98, 20.5, 20.5), (1, 18, 18)])(f)
    A, S = np.meshgrid(a, s)
    S = np.clip(S + along_cables(A / TAU * 4 - 0.27, 13.5) * (smooth(0.03, 0.12, S / s[-1]) * smooth(0.99, 0.92, S / s[-1])), 0, s[-1])
    F = S / s[-1]
    rise, shade = cables(A / TAU * 4 - 0.27, S, 13.5)
    k = smooth(0.06, 0.13, F) * smooth(0.995, 0.93, F)
    # The wool sinks on to the cuff, and folds inside the elbow.
    sag = 3.4 * bell(F - 0.86, 0.08) * -np.cos(A - np.pi / 2)
    fold = sum(amp * bell(F - at - lean * np.sin(A), 0.016) * around(A, c, 1.1)
               for at, lean, c, amp in [(.44, .02, -0.6, 2.0), (.50, -.015, -0.9, 2.3), (.55, .02, -0.4, 1.7),
                                        (.17, .035, -1.4, 1.8), (.76, .02, 2.6, 1.5), (.83, -.02, 0.4, 1.4)])
    gather = np.cos(A * 21) * smooth(0.86, 0.975, F)
    off = 3.0 * rise * k + sag - fold + 0.9 * gather
    P = tube(path, (0 * A + 1, 0 * A + 1), a)
    # The grid slides along the arm with the stitches: take centre, axes and radius where each point is.
    C0 = np.stack([np.interp(F, f, c) for c in path.T], -1)
    U = P - path[:, None]
    row = np.clip(F, 0, 1) * (n - 1)
    i0 = np.clip(row.astype(int), 0, n - 2)
    t0 = (row - i0)[..., None]
    col_ = np.broadcast_to(np.arange(len(a)), A.shape)
    U = U[i0, col_] * (1 - t0) + U[i0 + 1, col_] * t0
    ex = np.stack([np.interp(F, f, c) for c in r.T], -1)
    P = C0 + U * ((ex[..., :1] * np.sin(A)[..., None] ** 2 + ex[..., 1:] * np.cos(A)[..., None] ** 2) + off[..., None])
    dark = shade * k * 0.92 + 0.22 * fold + 0.4 * np.clip(-gather, 0, 1) * smooth(.88, .98, F) + 0.12 * smooth(0.12, 0.0, F)
    C = blend(blend(WOOL, LIGHT, np.clip(rise, 0, 1) * 0.45 * k), DEEP, dark * 0.86)
    # The cuff: ribs, turned in at the wrist.
    axis = path[-1] - path[-4]
    axis /= np.linalg.norm(axis)
    m = 34
    t = np.linspace(-3, 27, m)
    cuff = path[-1] + axis * t[:, None]
    rc = table([(-3, 15.5), (0, 17.6), (4, 18.7), (14, 18.6), (22, 18.0), (25.5, 17.3), (27, 16.0)])(t)[:, None]
    ac = np.linspace(0, TAU, 168, endpoint=False)
    w, sh = ribs(ac[None] / TAU * 28)
    R = rc + 0.85 * w * smooth(-2, 3, t)[:, None] * smooth(27.5, 24, t)[:, None]
    Q = tube(cuff, (R, R), ac)
    CC = blend(blend(WOOL, LIGHT, 0.3 * (w > 0) + 0 * R), DEEP, (0.6 * sh + 0.5 * bell(t, 4)[:, None] + 0.35 * bell(t - 27, 2.5)[:, None]) * 0.85)
    for side in (1, -1):
        m_ = [side, 1, 1]
        sheet("Jumper • sleeve" + suffix(side), P * m_, "wool", C, out=path * m_)
        tag("sleeve" + suffix(side))
        sheet("Jumper • cuff" + suffix(side), Q * m_, "rib", CC, out=cuff * m_, thick=1.7)
        tag("cuff" + suffix(side))


# ---- the skirt -------------------------------------------------------------------------------
SKIRT = table([
    (374, 60.5, 688.5, 735, 781.5, 1), (384, 62.5, 687, 736, 784.5, 1), (400, 68, 683, 737, 791, 1), (430, 79.5, 674.5, 739, 803, 1),
    (470, 93, 664.5, 742, 819, 1), (520, 106.5, 654, 745, 834, 1), (580, 120, 645, 748, 848, 1), (640, 131, 638.5, 750, 858, 1),
    (700, 141, 633.5, 751.5, 866, 1), (724, 144.5, 632, 752, 869, 1)])
WAIST, HEM = 374.0, 707.0
SETT = Tartan([(12.5, "5d483f"), (2.0, "b98659"), (3.4, "5d483f"), (2.0, "b98659"), (6.5, "5d483f"), (14.5, "3d3230"), (1.6, "95483a"),
               (4.5, "3d3230"), (1.6, "95483a"), (11.5, "3d3230"), (7.5, "8f6a4e")])
SHIFT = 0.37
AROUND = 13


def hem(a):
    return HEM + 9.0 * np.maximum(0, np.cos(a)) ** 2 + 1.6 * np.cos(5 * a + 0.8)


def drape(a, h, off=0.0):
    """The wool in folds: smooth in front, gathered at the back."""
    t = smooth(385, 700, h)
    back = smooth(0.25, -0.55, np.cos(a))
    side = np.sin(a) ** 2
    wave = (1.0 + 4.4 * t) * back * np.cos(11 * a + 0.35)
    wave = wave + 2.6 * t * side * np.cos(8 * a + 1.1) * (1 - back) + 1.2 * t * np.cos(3 * a - 0.5) * (1 - back)
    pinch = back * bell(h - 392, 26) * np.cos(22 * a)
    x, d = section(SKIRT(h), a, off + wave + 0.8 * pinch)
    fold = np.clip(-np.cos(11 * a + 0.35), 0, 1) ** 2 * back * (0.25 + 0.45 * t) + 0.30 * np.clip(-pinch, 0, 1)
    fold = fold + 0.32 * np.clip(-np.cos(8 * a + 1.1), 0, 1) ** 2 * side * (1 - back) * t
    return np.stack([x, d, h + 0 * x], -1), fold


def fall(a, h):
    """The cloth that swings below the hips, for fall.py."""
    return drape(a, h)[0]


def plaid(turn, run, shade):
    """Twill: half the warp, half the weft."""
    c = 0.5 * (SETT(turn) + SETT(run))
    return c * (1 - 0.62 * np.clip(shade, 0, 1))[..., None]


EDGE = table([(374, 1.72), (430, 1.46), (471, 0.93), (520, 0.63), (580, 0.44), (640, 0.31), (720, 0.17)])


def skirt():
    step = 0.21
    u = SETT.lines(0, AROUND, step)[:-1]
    down = SETT.repeat * 1.03
    v = SETT.lines(0, (HEM - 386) / down, step)
    a = u / AROUND * TAU

    def cloth_at(a_, v_, off=0.0):
        k = v_ / v[-1]
        h = 386 + (hem(a_) - 386) * k
        return drape(a_, h, off), h

    A, V = np.meshgrid(a, v)
    (P, fold), H = cloth_at(A, V)
    sheet("Skirt • tartan", P, "tartan", plaid(A / TAU * AROUND, V, fold + 0.35 * bell(H - 386, 7)), thick=1.5)
    # The wrap: a second layer whose edge falls from her left hip to the middle of the hem.
    b = SETT.lines(-0.31 * AROUND + SHIFT, 0.30 * AROUND + SHIFT, step) - SHIFT
    B, W = np.meshgrid(b / AROUND * TAU, v)
    _, H0 = cloth_at(B, W)
    e = EDGE(H0)
    B = np.minimum(B, e)
    lift = 0.4 + 2.5 * smooth(-1.75, -0.9, B)
    (P, fold), H = cloth_at(B, W, lift)
    near = (e - B) * SKIRT(H)[..., 0]
    P[..., 2] += 3.2 * smooth(-0.9, 0.2, B) * W / v[-1]
    sheet("Skirt • wrap", P, "tartan", plaid(B / TAU * AROUND + SHIFT, W, fold + 0.62 * bell(near, 1.3)), closed=False, thick=1.5,
          out=np.stack([0 * v, 750 + 0 * v, H.mean(1)], -1))
    run = np.linspace(400, 714, 220)
    edge = EDGE(run)
    line, _ = drape(edge - 6.5 / SKIRT(run)[:, 0], run, 3.35)
    stitches("Skirt • wrap stitching", line, "thread", "8b6a52", r=0.28, on=3.2, off=2.0)
    # The shade that the wrap throws on the layer below makes its edge read.
    line, _ = drape(edge + 0.5 / SKIRT(run)[:, 0], run, 1.0)
    cord("Skirt • wrap shadow", line, 1.15, "lining", "140e0d", sides=6)
    # Waistband.
    ab = a
    hb = np.array([371, 372, 374, 380, 386, 391, 393.5, 394.2, 393])
    ob = np.array([-1, 1.2, 2.2, 2.6, 2.6, 2.4, 1.8, 0.6, -1.2])
    AB, HB = np.meshgrid(ab, hb)
    x, d = section(SKIRT(HB), AB, ob[:, None])
    sheet("Skirt • waistband", np.stack([x, d, HB], -1), "tartan",
          plaid(AB / TAU * AROUND, HB * 0 + 0.42, 0.25 + 0.5 * bell(HB - 394, 3)))
    # What shows from below.
    al = np.linspace(0, TAU, 120, endpoint=False)
    AL, KL = np.meshgrid(al, np.linspace(0, 1, 40))
    HL = 392 + (hem(AL) - 8 - 392) * KL
    PL, _ = drape(AL, HL, -3.6)
    sheet("Skirt • lining", PL, "lining", np.broadcast_to(linear("2a201e"), (*PL.shape[:2], 3)), thick=0.8)
    tag("skirt")


def wrap_surface(a, h, up=0.0):
    a, h = np.asarray(a, float), np.asarray(h, float)
    return drape(a, h, 0.6 + 2.6 * smooth(0.12, -0.02, a - EDGE(h)) + up)[0]


def straps():
    for i, (h0, tilt) in enumerate([(416.0, 0.0), (447.0, 0.0)]):
        w = SKIRT(h0)[0]
        half = 7.0
        start, stop = 0.26, 1.62

        def on(x, y, up=0.0, h0=h0, w=w):
            """Along the strap from the buckle (towards her left hip), across it, up from it."""
            a = 0.70 + x / (w * 1.0)
            return tuple(wrap_surface(a, h0 + y + 0.03 * x, 0.3 + up))

        # The strap tapers to a point beyond the buckle; the tab that holds the buckle comes from the front.
        for name, x0, x1, point in [("tab", (start - 0.70) * w, 1.5, False), ("strap", -5.5, (stop - 0.70) * w, True)]:
            n = 46
            xs = np.linspace(x0, x1, n)
            ys = np.linspace(-1, 1, 13)
            tip = half * np.ones(n)
            if point:
                tip = half * (1 - 0.5 * smooth(-1.0, -5.5, xs))
            else:
                tip = half * (1 - 0.0 * xs) * np.sqrt(np.clip(1 - np.clip((x0 + 5 - xs) / 5, 0, 1) ** 2, 0.04, 1))
            lift = (1.5 if point else 0.3)
            P = np.array([[on(x, y * t, lift + 1.0 * (1 - y**6)) for y in ys] for x, t in zip(xs, tip)])
            Y = np.broadcast_to(np.abs(ys), P.shape[:2])
            C = blend(blend("6f463b", LEATHER_DARK, 0.9 * smooth(0.82, 1.0, Y)), "8a5d4d", 0.35 * bell(Y - 0.45, 0.3))
            mid = np.array([[0, 750.0, h0]] * n)
            sheet(f"Belt {i} • {name}", P, "leather", C, closed=False, thick=1.6, out=mid)
            for sgn in (-1, 1):
                stitches(f"Belt {i} • {name} seam {sgn}", [on(x, sgn * t * 0.74, lift + 1.35) for x, t in zip(xs[2:-1], tip[2:-1])],
                         "thread", "a97c60", r=0.25, on=2.2, off=1.4)
        buckle(f"Belt {i} • buckle", lambda x, y, u: on(x, y, 1.7 + u), (7.4, 9.6), "brass", BRASS, BRASS_DARK)
        slab(f"Belt {i} • keeper", rounded(12.5, -8.4, 17, 8.4, 1.0, 3), lambda x, y, u: on(x, y, 1.7 + u), "leather", "6a4238", 2.0, LEATHER_DARK)
        for x in (24, 31, 38):
            slab(f"Belt {i} • hole {x}", rounded(x - .9, -.9, x + .9, .9, .85, 3), lambda x, y, u: on(x, y, 2.2 + u), "leather", "1d100e", 0.55, "140a08", rim=0.3, rings=2)
    tag("skirt")


# ---- the boots -------------------------------------------------------------------------------
SHAFT = [(900, 41.0, 24.6, 727, 759, 790.5), (908, 41.0, 24.8, 726.5, 759, 790.5), (922, 40.8, 24.6, 726.5, 759, 790.5),
         (936, 40.4, 24.4, 725, 758, 791.5), (948, 40.1, 24.8, 721.5, 757.5, 793), (962, 39.8, 25.6, 715, 757, 795)]


def boots():
    for s in (1, -1):
        b = Boot(s, 901.0, SHAFT, ankle=950.0)

        def paint_(t, v, crease):
            u = np.abs(t)
            dark = 0.75 * crease + 0.55 * bell(v - 1.0, 0.09) + 0.35 * bell(v + 1, 0.05) + 0.22 * smooth(2.0, 3.1, u) * (v > 0)
            shine = 0.55 * bell(u - 0.42, 0.33) * bell(v - 0.46, 0.17) + 0.35 * bell(u - 0.9, 0.3) * bell(v + 0.5, 0.35)
            return blend(blend("6e443a", "9c7262", shine), LEATHER_DARK, dark * 0.85)

        b.upper("Boot • upper", "leather", paint_)
        b.soleplate("Boot • sole", "tread", "3b2e2a", "191211")
        t = np.linspace(-np.pi, np.pi, 160, endpoint=False)
        cord("Boot • welt" + suffix(s), b.skin(t, 0.985, 0.9), 1.15, "leather", "4a2c25", closed=True)
        cord("Boot • top edge" + suffix(s), b.skin(t, -1.0, -0.4), 1.25, "leather", "4a2c25", closed=True)
        # Toe seam and the two seams at the sides.
        q = np.linspace(-1.30, 1.30, 70)
        cord("Boot • toe seam" + suffix(s), b.skin(q, 0.60 - 0.40 * (np.abs(q) / 1.30) ** 2.0, 0.35), 0.5, "leather", "38211c")
        for k in (-1, 1):
            w = np.linspace(0.18, 0.97, 30)
            cord(f"Boot • side seam {k}" + suffix(s), b.skin(k * (1.32 + 0.22 * w), w, 0.3), 0.45, "leather", "38211c")
        # The strap around the ankle, buckled on the outside.
        t = np.linspace(-np.pi, np.pi, 150, endpoint=False)
        y = np.linspace(-1, 1, 11)
        T, Y = np.meshgrid(t, y)
        mid_, half = -0.55, 0.155

        def band(a, y_, up):
            return b.at(a, mid_ + 0.05 * np.cos(a) - half * y_, 1.0 + up)
        P = band(T, Y, 1.5 * (1 - np.abs(Y) ** 5))
        C = blend(blend("6a4137", "93695a", 0.4 * bell(Y - 0.2, 0.4)), LEATHER_DARK, 0.85 * smooth(0.8, 1, np.abs(Y)))
        sheet("Boot • strap" + suffix(s), P[::-1] if s > 0 else P, "leather", C, thick=1.4, out=np.repeat([[s * 40.0, 757.0, 928.0]], 11, 0))
        for k in (-1, 1):
            stitches(f"Boot • strap seam {k}" + suffix(s), band(np.r_[t, t[:1]], 0.72 * k, 1.75), "thread", "a5785e", r=0.24, on=2.2, off=1.5)

        def lay(x, y_, up):
            return tuple(b.at(1.45 + x / 28.0, mid_ + 0.0061 + y_ / 49.0, 2.4 + up))
        buckle("Boot • buckle" + suffix(s), lay, (6.4, 9.2), "brass", BRASS, BRASS_DARK)
        slab("Boot • strap end" + suffix(s), [(-3, -5.6), (9, -5.6), (14.5, -3.2), (16, 0), (14.5, 3.2), (9, 5.6), (-3, 5.6)], lambda x, y_, u: lay(x, y_, u - 0.3), "leather", "744a3e", 1.5, LEATHER_DARK)
        cord("Boot • heel seam" + suffix(s), b.skin(np.pi, np.linspace(-0.98, 0.95, 60), 0.3), 0.55, "leather", "38211c")
        tag("boot" + suffix(s))


def build():
    group("K1  /  Jumper")
    body(); collar(); sleeves()
    group("K2  /  Skirt")
    skirt(); straps()
    group("K3  /  Tights")
    hosiery("Tights", "tights", "5a4c50", "2b2326")
    tag("leg")
    group("K4  /  Boots")
    boots()
