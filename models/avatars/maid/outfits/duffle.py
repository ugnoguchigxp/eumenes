"""The second set: a camel duffle coat with its hood down, a blue scarf, navy trousers and black
laced boots with a padded top."""
from cloth import *  # noqa: F403

CAMEL, SHADE, GLOW = "c2925f", "7d532f", "d3a878"
STITCH = "8f6339"
BLUE, BLUE_DARK, BLUE_LIGHT = "5f7a98", "33465c", "93a9bd"
HORN, HORN_DARK, CORD = "4c3b34", "1f1715", "2d2523"
NAVY, NAVY_DARK, NAVY_LIGHT = "343b5c", "191d35", "4b5379"
BLACK, INK = "3a393b", "131214"


def materials():
    from materials import paint
    paint("melton", "Coat • camel melton", CAMEL, rough=0.88, spec=0.07)
    paint("facing", "Coat • lining", "5b4030", rough=0.8, spec=0.07)
    paint("scarf", "Scarf • blue wool", BLUE, rough=0.9, spec=0.06)
    paint("cream", "Knit • cream", "f1e7da", rough=0.85, spec=0.08)
    paint("denim", "Trousers • navy twill", NAVY, rough=0.8, spec=0.08)
    paint("horn", "Toggle • dark horn", HORN, rough=0.32, spec=0.35)
    paint("patch", "Leather • toggle patch", "40312b", rough=0.5, spec=0.25)
    paint("rope", "Seam • toggle cord", CORD, rough=0.7, spec=0.1)
    paint("seamline", "Seam • coat", STITCH, rough=0.8, spec=0.06)
    paint("hide", "Leather • black", BLACK, rough=0.4, spec=0.3)
    paint("lug", "Leather • lug sole", "29282a", rough=0.65, spec=0.18)
    paint("padding", "Knit • boot collar", "57514f", rough=0.92, spec=0.05)
    paint("laces", "Seam • laces", "242325", rough=0.7, spec=0.12)
    paint("steel", "Steel • eyelets", "8d8b88", rough=0.35, metal=0.65, spec=0.6)


# ---- the coat ---------------------------------------------------------------------------------
COAT = table([
    (190, 28, 730, 757, 786, .97), (196, 38, 726, 757, 790, .94), (201, 52, 722.5, 758, 793, .9), (206, 66, 719, 759.7, 796.5, .86),
    (214, 81, 714, 761, 801, .81), (224, 87, 708.5, 761, 804.5, .81), (237, 86.5, 701.5, 759, 806.5, .86), (249, 84, 693.5, 756, 807.5, .874),
    (262, 82.5, 685, 751.5, 807.5, .86), (280, 83, 674.5, 745, 806, .84), (296, 84, 669, 742, 805, .84), (320, 85.5, 667, 741, 804, .88),
    (350, 88.5, 665, 740.5, 804, .93), (400, 96, 660, 741, 807, .97), (450, 105.5, 654.5, 742.5, 813, 1), (520, 118, 647.5, 745, 822.5, 1),
    (600, 130.5, 641, 747, 832, 1), (690, 141.5, 635.5, 748.5, 841.5, 1)])
HEM = 684.0


def coat(a, h, off=0.0):
    """The cloth: heavy, so only wide shallow folds, and more of them to the hem."""
    a, h = np.asarray(a, float), np.asarray(h, float)
    t = smooth(330, 684, h)
    front = smooth(0.55, 0.95, np.cos(a))
    wave = 3.2 * t * np.cos(6 * a + 0.4) * (1 - front) + 1.4 * t * np.cos(3 * a + 1.9) * (1 - front)
    x, d = section(COAT(h), a, off + wave)
    down = np.maximum(0, (221 - h) / 31) * (7.5 + 13.78 * np.maximum(0, np.cos(a)) ** 2)
    return np.stack(np.broadcast_arrays(x, d, h + down), -1), t * (1 - front) * np.clip(-np.cos(6 * a + 0.4), 0, 1) ** 2


def fall(a, h):
    """The cloth that swings below the hips, for fall.py."""
    return coat(a, h)[0]


def hem(a):
    return HEM + 0 * a


def turn_at(x, h, off=0.0):
    """The angle where the coat's front is x wide."""
    w, _, _, _, p = np.moveaxis(COAT(h), -1, 0)
    return np.sign(x) * np.arcsin(np.clip(np.abs(x) / (w + off), 0, 1) ** (1 / p))


OPEN = 18.0   # the edge of the overlap, on her left
OVER = 2.6    # and how far it stands out


def lifted(a):
    """The overlapping front lies on top."""
    return OVER * smooth(-0.75, -0.35, a)


def body():
    q = np.r_[np.linspace(0, 0.09, 26), np.linspace(0.095, 0.90, 200), np.linspace(0.905, 1, 26)]
    v = np.r_[0, 0.004, 0.012, np.linspace(0.025, 0.97, 128), 0.985, 0.995, 1]
    Q, V = np.meshgrid(q, v)
    H = 190 + (HEM - 190) * V
    e = turn_at(OPEN, np.maximum(H, 224))
    A = e - Q * (TAU + 1.55 * e)
    # Open at the throat.
    near = np.abs((A + np.pi) % TAU - np.pi)
    top = 190 + 62 * smooth(0.55, 0.05, near)
    H = top + (HEM - top) * V
    P, fold = coat(A, H, lifted(A))
    wool = 0.05 * np.sin(A * 37 + 3 * np.sin(H * 0.11)) * np.sin(H * 0.23 + 2 * np.sin(A * 9))
    dark = 0.42 * fold + 0.30 * bell(H - HEM, 5) + 0.20 * bell(H - top, 5) + 0.28 * bell(np.abs(np.sin(A)) - 1, 0.22) * smooth(480, 300, H)
    dark = dark + 0.42 * bell(Q * 700, 1.6) + np.clip(wool, 0, 1) + 0.16 * bell(H - 330, 22) * (np.cos(A) > 0)
    glow = 0.35 * smooth(0.2, 0.9, np.cos(A - 0.3)) * bell(H - 290, 60) + np.clip(-wool, 0, 1) + 0.12 * smooth(300, 680, H)
    C = blend(blend(CAMEL, GLOW, glow), SHADE, dark * 0.9)
    sheet("Coat • body", P, "melton", C, closed=False, thick=1.9, out=np.stack([0 * v, 748 + 0 * v, H.mean(1)], -1))
    # Topstitching: down the overlap, along the hem, and the seam of the back.
    h = np.linspace(262, HEM - 3, 160)
    for x, label in [(OPEN - 4, "edge"), (-19.0, "facing")]:
        line = coat(turn_at(x, h), h, OVER + 0.3)[0]
        cord(f"Coat • {label} seam", line, 0.42, "seamline", STITCH, sides=6)
    a = np.linspace(turn_at(OPEN - 3, HEM) - TAU + 0.35, turn_at(OPEN - 3, HEM), 260)
    cord("Coat • hem seam", coat(a, HEM - 9 + 0 * a, lifted(a) + 0.25)[0], 0.42, "seamline", STITCH, sides=6)
    h = np.linspace(300, HEM - 1, 120)
    cord("Coat • back seam", coat(np.pi + 0 * h, h, 0.15)[0], 0.55, "seamline", "7a5430", sides=6)
    # Storm flap over the shoulders.
    for s in (1, -1):
        a = np.linspace(0.30, 1.95, 60)
        v = np.r_[np.linspace(0, 0.9, 22), 0.95, 0.98, 1]
        A, V = np.meshgrid(a, v)
        low = 279 - 4 * np.cos(2 * A)
        H = 206 + (low - 206) * V
        P, _ = coat(s * A, H, lifted(s * A) + 1.0 + 0.7 * smooth(0, 0.3, V))
        C = blend(blend(CAMEL, GLOW, 0.3 * bell(A - 0.7, 0.4)), SHADE, 0.55 * bell(V - 1, 0.035) + 0.45 * bell(A - 0.30, 0.02))
        sheet("Coat • storm flap" + suffix(s), P, "melton", C, closed=False, thick=1.4, out=np.stack([0 * v, 750 + 0 * v, H.mean(1)], -1))
        q_ = np.linspace(0.30, 1.9, 60)
        cord("Coat • flap seam" + suffix(s), coat(s * q_, 275.5 - 4 * np.cos(2 * q_), lifted(s * q_) + 1.95)[0], 0.38, "seamline", STITCH, sides=6)
    # What shows at the open throat.
    a = np.linspace(-0.75, 0.75, 60)
    h = np.linspace(204, 292, 40)
    A, H = np.meshgrid(a, h)
    P, _ = coat(A, H, -4.2)
    w, sh = ribs(A / TAU * 60)
    sheet("Vest • cream knit", P, "cream", blend("f4ebdf", "b9a48f", 0.55 * sh + 0.3 * bell(np.abs(A) - 0.75, 0.2)), closed=False, thick=0.8,
          out=np.stack([0 * h, 750 + 0 * h, h], -1))
    tag("torso-long")


def pad(name, s, a0, a1, h0, h1, lift, mat, tone, dark, corner=11.0, top_corner=0.0, base=0.0, slope=0.0):
    """A sewn-on piece with rounded corners: a pocket or its flap."""
    w = COAT((h0 + h1) / 2)[0]
    half, mid_ = (a1 - a0) / 2 * w, (a0 + a1) / 2
    tall = h1 - h0
    v = np.r_[0, 0.008, 0.03, np.linspace(0.07, 0.93, 26), 0.97, 0.992, 1] * tall
    u = np.r_[-1, -0.985, -0.95, np.linspace(-0.88, 0.88, 30), 0.95, 0.985, 1]
    U, V = np.meshgrid(u, v)
    low = np.clip(corner - (tall - V), 0, corner)
    up = np.clip(top_corner - V, 0, top_corner)
    reach = half - corner + np.sqrt(np.maximum(0, corner**2 - low**2))
    if top_corner:
        reach = reach - (top_corner - np.sqrt(np.maximum(0, top_corner**2 - up**2)))
    X = U * reach
    edge = np.minimum(np.minimum(reach - np.abs(X), tall - V), V + 0.0)
    H = h0 + V + slope * X / half
    P, _ = coat(s * (mid_ + X / w), H, base + 0.4 + lift * smooth(-0.5, 4.5, edge))
    C = blend(blend(tone, GLOW, 0.22 * smooth(6, 20, edge)), dark, 0.62 * smooth(1.6, 0, edge) + 0.16 * smooth(4, 1.5, edge))
    sheet(name + suffix(s), P, mat, C, closed=False, thick=1.5, out=np.stack([0 * v, 748 + 0 * v, H.mean(1)], -1))
    # The seam runs just inside the edge.
    r = max(1.0, corner - 4)
    x = half - 4.2
    y1 = tall - 4.2
    arc_ = np.linspace(0, np.pi / 2, 9)
    start = 4.2 if top_corner else 1
    down = [start + (y1 - r - start) * q for q in np.linspace(0, 0.97, 12)]
    flat_ = [(-x + r) + 2 * (x - r) * q for q in np.linspace(0.03, 0.97, 12)]
    pts = [*[(-x, y) for y in down], *[(-x + r - r * np.cos(q), y1 - r + r * np.sin(q)) for q in arc_], *[(q, y1) for q in flat_],
           *[(x - r + r * np.sin(q), y1 - r + r * np.cos(q)) for q in arc_], *[(x, y) for y in down[::-1]]]
    pts = np.asarray(even([(*p, 0.0) for p in pts], 180))
    line = coat(s * (mid_ + pts[:, 0] / w), h0 + pts[:, 1] + slope * pts[:, 0] / half, base + 0.65 + lift * 0.98)[0]
    cord(name + " seam" + suffix(s), line, 0.38, "seamline", STITCH, sides=6)


def pockets():
    for s in (1, -1):
        pad("Pocket • patch", s, 0.50, 1.36, 452, 560, 2.4, "melton", CAMEL, SHADE, corner=15, slope=0)
        pad("Pocket • flap", s, 0.48, 1.38, 446, 482, 2.6, "melton", "c79866", SHADE, corner=7, top_corner=2.5, base=2.6)
    tag("coat")


def toggles():
    for i, h0 in enumerate((296.0, 374.0, 448.0)):
        def on(x, y, up=0.0, h0=h0):
            h = h0 + y
            return tuple(coat(turn_at(x, h, OVER), h, OVER + 0.5 + up)[0])
        for s in (1, -1):
            shape = [(24.5, -9), (31, -9.4), (37, -7.2), (43.5, -2.4), (43.5, 2.4), (37, 7.2), (31, 9.4), (24.5, 9)]
            shape = np.asarray(sample(shape, 5, True))
            slab(f"Toggle {i} • patch" + suffix(s), [(s * x + (0 if s < 0 else 1), y) for x, y in shape],
                 lambda x, y, u: on(x, y, u), "patch", "4a3932", 2.0, "1d1513", dome=0.5)
            line = [on(s * (33 + (x - 33) * 0.74) + (s > 0), y * 0.74, 2.45) for x, y in np.r_[shape, shape[:1]]]
            stitches(f"Toggle {i} • patch seam" + suffix(s), line, "seamline", "8a6b57", r=0.24, on=1.7, off=1.2)
            # Two cords from each patch; her right side's make the loop round the toggle.
            for k in (-1, 1):
                end = 1.5 if s < 0 else 6
                pts = even([on(s * 34, k * 3.4, 2.2), on(s * 27, k * 3.2, 3.4), on(s * 18, k * 2.6, 3.8), on(s * end, k * (2.0 if s < 0 else 0.6), 4.2)], 18)
                cord(f"Toggle {i} • cord {k}" + suffix(s), pts, 1.25, "rope", CORD, sides=8)
        # The horn: a tapered peg, slightly bent, a little askew.
        t = np.linspace(-1, 1, 44)
        pts = [on(18.5 * q + 1, -2.6 * q + 1.5 * q * q, 6.3 - 1.0 * q * q) for q in t]
        rad = np.maximum(0.25, 4.9 * np.sqrt(np.clip(1 - np.abs(t) ** 3.2, 0, 1)) * (1 - 0.13 * t))
        ob = pipe(f"Toggle {i} • horn", pts, rad.tolist(), "horn", sides=18)
        n = len(ob.data.vertices)
        ring = np.arange(n) // 18
        tt = t[np.clip(ring, 0, 43)]
        c = blend(blend(HORN, "8b7263", 0.55 * bell(np.abs(tt) - 0.75, 0.16)), HORN_DARK, 0.6 * bell(tt, 0.2))
        ob.data.color_attributes.new(name="Tint", type="FLOAT_COLOR", domain="POINT").data.foreach_set("color", np.c_[c, np.ones(n)].astype("f").ravel())
    tag("coat")


ARM = [(44, 758.5, 228), (56, 759, 231), (67, 759.5, 239), (76, 760, 254), (84, 760, 278), (92.5, 760, 312),
       (102.5, 760, 355), (118, 755.5, 388), (135, 749, 421), (150, 744, 447), (163.5, 739.3, 471), (173, 735.8, 488.5)]


def sleeves():
    n = 150
    path = even(ARM, n)
    s = length(path)
    f = s / s[-1]
    a = np.linspace(0, TAU, 120, endpoint=False)
    r = table([(0, 16, 26), (.05, 20.5, 33), (.11, 25.5, 37.5), (.18, 28.8, 39), (.27, 30, 37), (.42, 29.8, 33), (.56, 29, 31), (.70, 28.6, 29.6),
               (.85, 28, 28.6), (.96, 27.2, 27.6), (1, 26.8, 27.2)])(f)
    A, S = np.meshgrid(a, s)
    F = S / s[-1]
    fold = sum(amp * bell(F - at - lean * np.sin(A), 0.022) * around(A, c, 1.2)
               for at, lean, c, amp in [(.44, .02, -0.7, 2.6), (.51, -.02, -0.9, 3.0), (.57, .02, -0.5, 2.0), (.15, .045, -1.5, 2.4), (.33, .02, 2.8, 1.4)])
    swell = 1.2 * bell(F - 0.475, 0.03) * around(A, -0.8, 1.0)
    P = tube(path, (r[:, :1] - fold + swell, r[:, 1:] - fold + swell), a)
    dark = 0.27 * fold + 0.25 * around(A, -np.pi / 2, 0.9) + 0.34 * bell(F - 1, 0.012) + 0.25 * smooth(0.10, 0.0, F)
    C = blend(blend(CAMEL, GLOW, 0.4 * around(A, 0.8, 0.8)), SHADE, dark * 0.9)

    def lay(q, along, up):
        """A point of the sleeve: angle, distance back from its end, height above the cloth."""
        g = np.clip(1 - np.asarray(along, float) / s[-1], 0, 1)
        q, g, up = np.broadcast_arrays(np.asarray(q, float), g, np.asarray(up, float))
        shape = q.shape
        row = g.ravel() * (n - 1)
        i = np.clip(row.astype(int), 0, n - 2)
        t = (row - i)[:, None]
        rr = np.stack([np.interp(g.ravel(), f, c) for c in r.T], -1)
        si, co = np.sin(q.ravel()), np.cos(q.ravel())
        T = np.gradient(path, axis=0)
        T /= np.linalg.norm(T, axis=1)[:, None]
        B = np.array([0, 1.0, 0]) - T * T[:, 1:2]
        B /= np.linalg.norm(B, axis=1)[:, None]
        N = np.cross(B, T)
        N *= np.sign(N[:, :1])
        c_, n_, b_ = (m[i] * (1 - t) + m[i + 1] * t for m in (path, N, B))
        u_ = up.ravel()
        return (c_ + n_ * ((rr[:, 0] + u_) * si)[:, None] - b_ * ((rr[:, 1] + u_) * co)[:, None]).reshape(*shape, 3)
    # The strap round the cuff, pointed, with its button.
    q = np.r_[np.linspace(-1.75, 1.20, 64), np.linspace(1.215, 1.5, 12)]
    y = np.linspace(-1, 1, 11)
    Q, Y = np.meshgrid(q, y)
    half = 8.2 * (1 - 0.93 * smooth(1.18, 1.5, q) ** 1.4)
    Pt = lay(Q, 31 + Y * half, 0.9 + 1.5 * (1 - Y**6))
    Ct = blend(blend("c89a68", GLOW, 0.2 * bell(Y, 0.5)), SHADE, 0.6 * smooth(0.78, 1, np.abs(Y)) + 0.4 * bell(Q + 1.75, 0.04))
    qq = np.linspace(0, TAU, 160, endpoint=False)
    dots = [(1.02 + 5.4 / 28 * np.sin(t), 31 + 5.4 * np.cos(t)) for t in np.linspace(0, TAU, 28, endpoint=False)]
    for side in (1, -1):
        m_ = np.array([side, 1, 1])
        x_ = suffix(side)
        sheet("Coat • sleeve" + x_, P * m_, "melton", C, out=path * m_, thick=2.0)
        cord("Coat • cuff seam" + x_, lay(qq, 7.0, 0.25) * m_, 0.4, "seamline", STITCH, closed=True, sides=6)
        tag("sleeve" + x_)
        sheet("Coat • cuff strap" + x_, Pt * m_, "melton", Ct, closed=False, thick=1.3, out=np.repeat([path[int(n * .88)] * m_], 11, 0))
        for k in (-1, 1):
            cord(f"Coat • cuff strap seam {k}" + x_, lay(q[2:-3], 31 + 0.70 * k * half[2:-3], 2.45) * m_, 0.3, "seamline", STITCH, sides=5)
        slab("Coat • cuff button" + x_, dots, lambda p, z, u, m_=m_: tuple(lay(p, z, 2.3 + u) * m_), "horn", "46362f", 2.0, HORN_DARK, dome=-0.7, rim=0.9)
        for dx, dy in [(-1.4, -1.4), (1.4, -1.4), (-1.4, 1.4), (1.4, 1.4)]:
            hole = [(1.02 + (dx + 0.6 * np.sin(t)) / 28, 31 + dy + 0.6 * np.cos(t)) for t in np.linspace(0, TAU, 8, endpoint=False)]
            slab(f"Coat • button hole {dx}{dy}" + x_, hole, lambda p, z, u, m_=m_: tuple(lay(p, z, 3.45 + u) * m_), "horn", "120c0b", 0.35, "0a0605", rim=0.2, rings=2)
        tag("cuff" + x_)


# The hood hangs down her back as an open bag. Its section, as distance from the neck and height, at
# angles away from the middle of the back: sewn to the neck, the floor of the bag (0-3), up its inner
# wall to the rolled rim (4-7), down the outside (8-10), round the fold and up the coat's back (11-13).
HOOD = [
    (0.00, [(42, 236), (52, 250), (64, 254), (74, 245), (80.5, 231), (85, 222.5), (89, 223.5), (90.5, 231), (81.5, 254), (75, 274), (64, 294), (53, 302), (44, 298), (41, 268)]),
    (0.55, [(43, 232), (53, 246), (65, 251), (76, 242), (83.5, 228), (88, 219), (92, 220), (94, 228), (88.5, 253), (82.5, 274), (72, 293), (60, 300), (48, 296), (43, 264)]),
    (1.00, [(46, 222), (56, 232), (68, 235), (79, 229), (87, 220), (92, 214.5), (96.5, 216), (99.5, 223.5), (98, 242.5), (93, 258.5), (83, 274), (69, 281), (56, 275), (48, 246)]),
    (1.45, [(50, 203), (58, 205), (68, 208), (77, 210.4), (83.5, 208.8), (88.5, 207.5), (93.5, 210), (97.5, 216), (100, 225.2), (99, 231.8), (93, 237), (83, 238), (68, 229), (54, 212)]),
    (1.85, [(52, 207), (60, 208), (68, 209), (75, 210.9), (80, 210.8), (84.5, 211), (89, 213.5), (92.5, 219), (95, 226.2), (94, 232.8), (89, 238), (80, 239), (69, 231), (56, 216)]),
    (2.20, [(58, 217), (64, 217), (69, 217), (74, 216.8), (78, 216.1), (81.5, 216.5), (85, 219), (87.5, 224), (89, 231.4), (88, 238.6), (84, 244), (77, 246), (69, 240), (61, 227)]),
    (2.45, [(63, 231), (64.5, 228), (66.5, 227), (68.5, 226.5), (70.5, 227), (72.5, 228), (74.5, 230), (76, 233.5), (77, 239), (76.5, 245), (74, 250), (70, 251), (66.5, 247), (64, 239)]),
    (2.62, [(58, 241), (58.5, 240), (59.5, 239), (60.5, 238.5), (61.5, 239), (62.5, 239.5), (63.5, 240.5), (64, 242), (64, 244), (63.5, 246), (62, 248), (60.5, 248), (59, 247), (58, 244)]),
]
_rows = [(k, *np.ravel(v)) for k, v in HOOD]
_hood = table([(-k, *r) for k, *r in _rows[:0:-1]] + _rows)


def hood_at(away, t, up=0.0):
    """A point of the hood: the angle from the middle of the back (her left is positive), the place
    on its section (0..14, see HOOD) and the height above the cloth."""
    away, t, up = np.broadcast_arrays(np.asarray(away, float), np.asarray(t, float), np.asarray(up, float))
    keys = _hood(np.abs(away)).reshape(*away.shape, 14, 2)
    i = np.floor(t).astype(int)
    u = (t - i)[..., None]

    def key(k):
        return np.take_along_axis(keys, ((i + k) % 14)[..., None, None], -2)[..., 0, :]
    a, b, c, d = (key(k) for k in (-1, 0, 1, 2))
    q = b + 0.5 * u * ((c - a) + u * ((2 * a - 5 * b + 4 * c - d) + u * (3 * b - a - 3 * c + d)))
    v = 0.5 * ((c - a) + 2 * u * (2 * a - 5 * b + 4 * c - d) + 3 * u * u * (3 * b - a - 3 * c + d))
    n = np.stack([-v[..., 1], v[..., 0]], -1)
    n /= np.maximum(np.linalg.norm(n, axis=-1), 1e-9)[..., None]
    # The weight of the bag draws two soft swags from the shoulders to the middle of the back.
    on = smooth(7.2, 8.6, t) * smooth(11.4, 10.2, t)
    w = np.abs(away)
    swag = on * smooth(0.15, 0.7, w) * smooth(1.75, 1.2, w) * 1.9 * np.sin(2.6 * (t - 7.4) + 2.3 * w - 0.4)
    q = q - n * (up + swag)[..., None]
    r, h = q[..., 0], q[..., 1]
    return np.stack([r * np.sin(np.pi - away), 762 - r * np.cos(np.pi - away), h], -1), swag


def hood():
    a = np.linspace(-2.62, 2.62, 190)
    t = np.linspace(0, 14, 126, endpoint=False)
    T, A = np.meshgrid(t, a)
    P, swag = hood_at(A, T)
    deep = smooth(4.6, 3.0, T) + smooth(12.2, 13.4, T)
    dark = 0.8 * np.clip(deep, 0, 1) + 0.42 * bell(T - 11.4, 0.7) + 0.16 * np.clip(-swag, 0, 2) + 0.12 * bell(T - 7.9, 0.5)
    glow = 0.5 * bell(T - 6.2, 0.9) + 0.22 * np.clip(swag, 0, 2)
    C = blend(blend(CAMEL, GLOW, glow), SHADE, np.clip(dark, 0, 1) * 0.9)
    sheet("Coat • hood", P, "melton", C, out=P.mean(1), caps=True)
    # The seam along the rim, and the two of the middle panel.
    q = np.linspace(-2.36, 2.36, 220)
    cord("Coat • hood rim seam", hood_at(q, 7.75, 0.25)[0], 0.42, "seamline", STITCH, sides=6)
    for s in (1, -1):
        g = np.linspace(5.6, 11.2, 70)
        cord("Coat • hood seam" + suffix(s), hood_at(s * (0.31 + 0.10 * smooth(7, 11, g)), g, 0.25)[0], 0.48, "seamline", "7f5832", sides=6)
    tag("shoulders")
    # From the hood's end the edge of the front is turned back, down to the first toggle.
    v, u = np.linspace(0, 1, 46), np.linspace(0, 1, 15)
    U, V = np.meshgrid(u, v)
    x = (-36 + 44 * V) * (1 - U) + (-55 + 60 * V) * U
    h = (233 + 52 * V) * (1 - U) + (250 + 41 * V) * U
    lift = 1.6 + 2.4 * np.sin(np.pi * np.clip(1 - U, 0, 1) * 0.5) * (1 - 0.7 * V)
    P = coat(turn_at(x, h), h, OVER + lift)[0]
    C = blend(blend(CAMEL, GLOW, 0.4 * bell(U - 0.15, 0.3)), SHADE, 0.55 * bell(U - 1, 0.10) + 0.3 * bell(V, 0.12))
    sheet("Coat • lapel", P, "melton", C, closed=False, thick=1.5, out=np.stack([0 * v, 748 + 0 * v, h.mean(1)], -1))
    e = np.linspace(0.05, 0.94, 60)
    x, h = (-36 + 44 * e) * 0.2 + (-55 + 60 * e) * 0.8, (233 + 52 * e) * 0.2 + (250 + 41 * e) * 0.8
    lift = 1.6 + 2.4 * np.sin(np.pi * 0.1) * (1 - 0.7 * e)
    cord("Coat • lapel seam", coat(turn_at(x, h), h, OVER + lift + 0.3)[0], 0.38, "seamline", STITCH, sides=6)
    tag("torso-long")


# ---- the scarf --------------------------------------------------------------------------------
CHECK = Tartan([(9.5, BLUE), (1.0, BLUE_LIGHT), (3.0, "54708e"), (1.0, BLUE_LIGHT), (9.5, BLUE), (6.0, "4d6682")])
# Each turn round the neck: radius across and deep, thickness outwards and upwards, height, drop in front.
TURNS = [(45.0, 39.0, 15.5, 17.0, 199.0, 7.5, 0.0), (55.0, 46.5, 19.5, 23.5, 216.0, 8.0, 1.3)]


def scarf():
    for i, (rx, rd, thick_, tall, h0, drop, phase) in enumerate(TURNS):
        u = CHECK.lines(0, 14, 0.12)[:-1] / 14 * TAU
        v = CHECK.lines(0, 4, 0.10)[:-1] / 4 * TAU
        V, U = np.meshgrid(v, u)
        front = np.maximum(0, np.cos(U))
        # Soft folds run round with the cloth and drift across it.
        fold = 0.105 * np.cos(4 * V + U + phase) + 0.07 * np.cos(7 * V - 2 * U + 2 * phase) + 0.05 * np.cos(3 * U + phase)
        r = 1 + fold
        out = np.sin(V)
        up = np.cos(V)
        x = (rx + thick_ * r * out) * np.sin(U)
        d = 757.5 - (rd + thick_ * r * out) * np.cos(U) - 1.5 * front
        h = h0 + drop * front**1.5 - tall * r * up + 2.2 * np.sin(U + 0.6 + phase) + 0.10 * np.abs(x) * (i == 1) * smooth(0, 1, np.abs(np.sin(U)))
        crease = np.clip(-np.cos(4 * V + U + phase), 0, 1) ** 2 * 0.55 + np.clip(-np.cos(7 * V - 2 * U + 2 * phase), 0, 1) ** 3 * 0.35
        crease = crease + 0.7 * smooth(0.1, -0.8, out) + 0.35 * bell(up + 1, 0.4)
        c = 0.5 * (CHECK(U / TAU * 14) + CHECK(V / TAU * 4))
        C = c + (linear(BLUE_DARK) - c) * np.clip(crease * 0.85, 0, 1)[..., None]
        P = np.stack([x, d, h], -1)
        P = np.concatenate([P, P[:1]], 0)
        C = np.concatenate([C, C[:1]], 0)
        c0 = np.stack([rx * np.sin(np.r_[u, u[:1]]), 757.5 - rd * np.cos(np.r_[u, u[:1]]), h0 + drop * np.maximum(0, np.cos(np.r_[u, u[:1]])) ** 1.5], -1)
        sheet(f"Scarf • turn {i}", P, "scarf", C, out=c0)
    tag("neck")
    # The end that hangs in front, on her left.
    u = CHECK.lines(-1.0, 1.0, 0.09)
    v = CHECK.lines(0, 4.2, 0.10)
    U, V = np.meshgrid(u, v)
    k = V / 4.2
    h = 214 + 121 * k
    x = 41 + 7.5 * smooth(0, 0.5, k) + U * (17 + 13.5 * smooth(0, 0.5, k)) + 2.2 * np.sin(3 * k + 1) * k
    pleat = 2.6 * np.cos(U * 5.2 + 0.6) * (1 - 0.55 * k) + 1.2 * np.cos(U * 2.1 - 1 + 2 * k)

    def hang(x_, h_, up):
        a = turn_at(x_, np.maximum(h_, 226))
        d_ = coat(a, np.maximum(h_, 226), OVER)[0][..., 1] - up
        # It is drawn out of the lower turn, from the middle of the roll.
        roll = 759.5 - 46.5 * np.sqrt(1 - np.clip(np.asarray(x_, float) / 62, 0, 0.95) ** 2)
        q_ = smooth(216, 231, h_)
        return np.stack(np.broadcast_arrays(np.asarray(x_, float), roll + (d_ - roll) * q_, h_), -1)
    lift = 8.4 + pleat * smooth(0.1, 0.4, k)
    P = hang(x, h, lift)
    c = 0.5 * (CHECK(U) + CHECK(V))
    dark = 0.5 * np.clip(-np.cos(U * 5.2 + 0.6), 0, 1) ** 2 * (1 - 0.4 * k) + 0.55 * smooth(0.36, 0.18, k) + 0.25 * smooth(0.93, 1, np.abs(U))
    C = c + (linear(BLUE_DARK) - c) * np.clip(dark * 0.8, 0, 1)[..., None]
    sheet("Scarf • end", P, "scarf", C, closed=False, thick=2.2, out=np.stack([45.5 + 0 * v, 760 + 0 * v, h.mean(1)], -1))
    m = 15
    for i in range(m):
        q = -0.95 + 1.9 * i / (m - 1)
        x0 = 48.5 + 2.2 * np.sin(4) + q * 30.0
        y = np.linspace(0, 1, 12)
        xs = x0 + 1.6 * np.sin(2.4 * y + i * 1.7) * y + 1.2 * q * y
        up = 8.4 + 2.6 * np.cos(q * 5.2 + 0.6) * 0.45 + 1.2 * np.cos(q * 2.1 + 1) + 0.8 * np.sin(i * 2.3) * y - 1.1
        pts = hang(xs, 333.5 + (17.5 + 1.2 * np.sin(i * 3.1)) * y, up)
        rad = np.interp(y, [0, 0.12, 0.2, 0.7, 1], [1.5, 1.75, 1.35, 1.9, 1.15])
        ob = pipe(f"Scarf • tassel {i:02d}", [tuple(p) for p in pts], rad.tolist(), "scarf", sides=8)
        dye(ob, ["4c6581", "587390", "647f9c"][i % 3])
    tag("scarf-end")


# ---- trousers and boots -----------------------------------------------------------------------
def trousers():
    # They start under the coat, no higher than the hip joint lets them turn unseen.
    h = np.r_[np.linspace(446, 700, 50), np.linspace(704, 896, 66)]
    a = np.linspace(0, TAU, 96, endpoint=False)
    A, H = np.meshgrid(a, h)
    leg = np.array([legs.sections(v) for v in h])
    c, w, lo, dc, hi = leg[:, :5].T
    t = smooth(690, 830, h)
    w = np.maximum(w + 3.0, 0) * (1 - t) + (30.5 - 2.4 * smooth(800, 876, h) - 6 * smooth(878, 893, h)) * t
    lo = (lo - 3.5) * (1 - t) + (733.5 - 3.0 * smooth(840, 876, h) + 6 * smooth(878, 893, h)) * t
    hi = (hi + 3.5) * (1 - t) + (804 - 9 * smooth(800, 876, h) - 7 * smooth(878, 893, h)) * t
    c = c * (1 - t) + 42.5 * t
    fold = sum(amp * bell(H - at - lean * np.sin(A + 0.4), 4.6) * around(A, q, 1.3) for at, lean, q, amp in
               [(700, 7, np.pi, 1.7), (716, -6, np.pi, 2.0), (733, 8, 2.7, 1.4), (842, 8, 0.3, 1.5), (857, -9, -0.4, 1.9), (871, 8, 0.2, 1.9), (880, -6, 2.8, 1.5)])
    crease = 0.9 * around(A, 0, 0.10) * smooth(520, 640, H) + 0.7 * around(A, np.pi, 0.10)
    si, co = np.sin(A), np.cos(A)
    off = crease - fold
    X = c[:, None] + (w[:, None] + off) * si
    D = dc[:, None] - (np.where(co > 0, (dc - lo)[:, None], (hi - dc)[:, None]) + off) * co
    dark = 0.36 * fold + 0.35 * smooth(700, 640, H) + 0.35 * around(A, -np.pi / 2, 0.7) + 0.5 * smooth(870, 884, H)
    C = blend(blend(NAVY, NAVY_LIGHT, 0.5 * around(A, 0.35, 0.5) + 0.5 * around(A, 0, 0.08)), NAVY_DARK, dark * 0.9)
    for s in (1, -1):
        P = np.stack([s * X, D, H], -1)
        sheet("Trousers" + suffix(s), P, "denim", C, out=np.stack([s * c, dc, h], -1), thick=0.0)
        rows = np.arange(len(h))
        for q, nm in ((24, "outer"), (72, "inner")):
            cord(f"Trousers • {nm} seam" + suffix(s), P[rows, q] + [s * (0.1 if q == 24 else -0.1), 0, 0], 0.45, "denim", "20253f", sides=6)
    tag("leg")


SHAFT = [(876, 41.2, 27.5, 724.5, 759, 793), (890, 41.2, 27.3, 724.5, 759, 793), (905, 41.0, 26.6, 724.5, 759, 792.5), (922, 40.8, 26.0, 724.5, 759, 792),
         (936, 40.4, 25.6, 723, 758, 792.5), (948, 40.1, 25.8, 719.5, 757.5, 793.5), (962, 39.8, 26.2, 713, 757, 795.5)]


def boots():
    for s in (1, -1):
        b = Boot(s, 886.0, SHAFT, ankle=950.0, room=3.8, toe=1.05, sole=1000.5)
        x_ = suffix(s)

        def paint_(t, v, crease):
            u = np.abs(t)
            dark = 0.8 * crease + 0.5 * bell(v - 1.0, 0.09) + 0.6 * smooth(0.40, 0.30, u) * smooth(0.52, 0.42, v) + 0.2 * smooth(2.0, 3.1, u) * (v > 0)
            shine = 0.6 * bell(u - 0.35, 0.36) * bell(v - 0.68, 0.12) + 0.4 * bell(u - 1.0, 0.3) * bell(v + 0.4, 0.35)
            return blend(blend(BLACK, "77757a", shine), INK, dark * 0.85)
        b.upper("Combat boot • upper", "hide", paint_)
        b.soleplate("Combat boot • sole", "lug", "302f31", "0f0e10", lugs=9.5, off=2.6)
        t = np.linspace(-np.pi, np.pi, 160, endpoint=False)
        cord("Combat boot • welt" + x_, b.skin(t, 0.985, 1.4), 1.1, "hide", "232224", closed=True)
        q = np.linspace(-1.03, 1.03, 60)
        for k in (0.0, 0.028):
            cord(f"Combat boot • toe cap {k}" + x_, b.skin(q, 0.60 + k - 0.10 * (np.abs(q) / 1.12) ** 2, 0.35), 0.36, "hide", "111012")
        for k in (-1, 1):
            w = np.linspace(0, 1, 40)
            cord(f"Combat boot • quarter seam {k}" + x_, b.skin(k * (0.50 + 0.95 * smooth(0.55, 1, w)), -0.92 + 1.86 * w - 0.55 * smooth(0.6, 1, w) * 0.2, 0.35), 0.45, "hide", "111012")
            cord(f"Combat boot • heel seam {k}" + x_, b.skin(k * (2.55 - 0.25 * w), 0.02 + 0.93 * w, 0.35), 0.4, "hide", "111012")
        # Laces: eyelets in pairs, crossing between them, with a bow at the top.
        vs = np.array([-0.80, -0.58, -0.36, -0.14, 0.08, 0.25, 0.40])
        half = 0.40
        for i, v in enumerate(vs):
            for k in (-1, 1):
                dots = [(k * half + 1.9 / 30 * np.sin(z), v + 1.9 / 62 * np.cos(z)) for z in np.linspace(0, TAU, 14, endpoint=False)]
                slab(f"Combat boot • eyelet {i}{k}" + x_, dots, lambda p, z, u: tuple(b.skin(p, z, 0.3 + u)), "steel", "8b8986", 0.9, "3a3938", rim=0.4, rings=2)
            if i + 1 < len(vs):
                for k in (-1, 1):
                    w = np.linspace(0, 1, 16)
                    cord(f"Combat boot • lace {i}{k}" + x_, b.skin(k * half * (1 - 2 * w), v + (vs[i + 1] - v) * w, 1.6 + (1.1 if k > 0 else 0.2) * np.sin(np.pi * w)), 0.95, "laces", "1f1e20", flat=0.8)
        for k in (-1, 1):
            c0 = b.skin(0.0, vs[0], 2.6)
            out_ = np.array([s, 0, 0.0])
            loop = [c0, c0 + out_ * k * 6 + [0, -4, -3.2], c0 + out_ * k * 12.5 + [0, -2.6, -1.5], c0 + out_ * k * 13 + [0, -1.5, 3.2], c0 + out_ * k * 6 + [0, -3.2, 2.6], c0]
            cord(f"Combat boot • bow {k}" + x_, even(loop, 30), 0.95, "laces", "232224")
            cord(f"Combat boot • lace end {k}" + x_, even([c0, c0 + out_ * k * 3.5 + [0, -3.0, 5], c0 + out_ * k * 6 + [0, -2.6, 13]], 14), 0.95, "laces", "232224")
        ball("Combat boot • knot" + x_, tuple(b.skin(0.0, vs[0], 3.4)), (2.1, 1.8, 1.8), "laces", n=14, m=8)
        dye(core.parts[-1], "1c1b1d")
        # The padded collar, ribbed.
        aa = np.linspace(-np.pi, np.pi, 170, endpoint=False)
        prof_ = np.array([(-3.2, 890), (-3.4, 881), (-2.0, 875.6), (1.2, 873.8), (4.4, 875.6), (6.0, 881), (6.4, 889), (5.8, 897), (4.0, 902.5), (1.0, 904.5), (-0.6, 902)])
        z = np.linspace(0, len(prof_) - 1, 50)
        o_, h_ = (np.interp(z, range(len(prof_)), c)[:, None] for c in prof_.T)
        w_, sh_ = ribs(aa[None] / TAU * 46)
        X, D = b.ring(np.broadcast_to(aa, (50, 170)), np.broadcast_to(h_, (50, 170)), o_ + 0.55 * w_ * smooth(0, 2, o_ + 1))
        P = np.stack([X, D, h_ + 0.5 * np.sin(5 * aa)], -1)
        C = blend(blend("5d5755", "7b7471", 0.4 * bell(h_ - 882, 5) + 0 * aa), "2a2625", 0.45 * sh_ + 0.4 * bell(h_ - 904, 4) + 0.4 * smooth(-1.5, -3.2, o_))
        sheet("Combat boot • collar" + x_, P, "padding", C, out=np.stack([s * 41.2 + 0 * z, 759 + 0 * z, h_[:, 0]], -1))
        tag("boot" + x_)


def build():
    group("D1  /  Coat")
    body(); pockets(); toggles(); sleeves(); hood()
    group("D2  /  Scarf")
    scarf()
    group("D3  /  Trousers")
    trousers()
    group("D4  /  Boots")
    boots()
