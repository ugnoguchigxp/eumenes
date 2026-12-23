"""鳥5種の数表・塗り・動き。 blender --background --factory-startup --python birds.py -- <ID>…
ID: kite トビ、crow ハシブトガラス、sparrow スズメ、gull カモメ、blacktail ウミネコ"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from math import sin, cos, pi

# ---------- 塗りの共通 ----------
def quills(t, c, wrist, inner, outer):
    """羽の重なりの線 0..1。腕は前後の線、手は指先へ伸びる線。"""
    a = (t / wrist * inner) % 1; b = (c * outer + 0.35 * (t - wrist)) % 1
    line = lambda x: smooth(0.72, 1.0, x)
    arm = line(a) * smooth(0.40, 0.55, c); hand = line(b) * smooth(wrist - .02, wrist + .08, t)
    return np.where(t < wrist, arm, hand)
def rows(c, edges, width=0.05):
    """雨覆いの段の境目。"""
    out = np.zeros_like(c)
    for e in edges: out = np.maximum(out, smooth(e - width, e, c) * (1 - smooth(e, e + 0.012, c)))
    return out
def flat(colour):
    return lambda a, b: np.broadcast_to(rgb(colour), (len(a), 3)).copy()
def eye(base, u, v, at, r, iris, ring=None):
    """目：u の1は v の1より長く見えるので、楕円で丸く見せる。"""
    x, y = at
    if ring: base = over(base, ring, spot(u, v, x, y, r * 1.7, r * 4.6))
    base = over(base, iris, spot(u, v, x, y, r * 1.25, r * 3.5))
    base = over(base, "0d0c0c", spot(u, v, x, y, r * .85, r * 2.4))
    return over(base, "d9dcdf", spot(u, v, x + r * .3, y - r * .9, r * .28, r * .75))

# ---------- 動きの共通 ----------
def stroke(k, p):
    """羽ばたき1回のうち p（0..1）の姿勢。(位相, 肩・肘・手首・指先の角度)。"""
    duty = k["duty"]
    s = pi * p / duty if p < duty else pi + pi * (p - duty) / (1 - duty)      # 0..π 打ち下ろし、π..2π 打ち上げ
    up, down = k["up"], k["down"]
    lift = (up - down) / 2 + (up + down) / 2 * cos(s)
    press = lambda late: sin(s - late)                                       # 正：打ち下ろしで空気に押される
    q = (p - (duty - .06)) / (.97 - (duty - .06))
    fold = sin(pi * min(1, max(0, q)) ** .85) ** 1.5 if 0 < q < 1 else 0.0      # 打ち上げの前半に最もたたむ
    h, f, w = k["fold"]
    hand = k["hand"][0] * max(0, press(.35)) + k["hand"][1] * min(0, press(.35))
    tip = k["tip"][0] * max(0, press(.55)) + k["tip"][1] * min(0, press(.55))
    return s, [(lift, h * fold + k["reach"] * cos(s), k["twist"][0] * press(0)),
               (k["elbow"] * press(.2), -f * fold, k["twist"][1] * press(.1)),
               (hand, w * fold, k["twist"][2] * press(.2)),
               (tip, .22 * w * fold + 3 * press(.6), k["twist"][3] * press(.4))]

def beat(k):
    """羽ばたき1回。打ち下ろしは翼を伸ばして前下へ、打ち上げは手首をたたんで肩から先に上げる。
    手と指先は風に押されて遅れる。胴は打ち下ろしの半ばで最も低く、頭は揺れを打ち消す。"""
    def at(p):
        s, joints = stroke(k, p)
        bob, nod = k["bob"], k["nod"]
        z = -bob * sin(s - .15)
        lean = -nod * sin(s - .3)
        steady = math.degrees(math.atan2(z, k["neck"]))                             # 頭を元の高さに保つ首の角度
        return ({**wings(joints), "body": pose(pitch=lean), "neck": pose(pitch=steady * .8 - lean), "head": pose(pitch=-steady * .8),
                 "tail": pose(pitch=k["tail"] * sin(s - .9))}, {"flight": (0, 0, z)})
    return Clip("fly", k["seconds"]).even(k["keys"], at)

def soar(k):
    """翼を広げたままの滑空。小さな傾きを、翼のひねりと尾で直し続ける。"""
    def wave(p, *parts): return sum(a * sin(2 * pi * (n * p + o)) for n, a, o in parts)
    def at(p):
        roll = k["roll"] * wave(p, (1, .75, 0), (3, .3, .2)); gust = wave(p, (2, .6, .1), (5, .4, .35))
        def side(sign):
            g = k["gust"] * wave(p, (2, .6, .1 + .06 * sign), (5, .4, .35 + .1 * sign))
            (s, sw), (e, es), (h, hs), (t, ts) = k["set"]
            return [(s + g, sw, -sign * roll * .25), (e, es, -sign * roll * .15), (h + 1.2 * g, hs + .8 * g, -sign * roll * .3), (t + 2.2 * g, ts + g, -sign * roll * .3)]
        return ({**wings(side(1), side(-1)), "body": pose(roll=roll, pitch=.8 * gust), "head": pose(roll=-roll * .8, yaw=k["look"] * wave(p, (1, .8, .3), (2, .4, .1)), pitch=k["gaze"]),
                 "tail": pose(roll=-k["rudder"] * wave(p, (1, .7, .06), (3, .45, .24)), pitch=1.5 * gust)}, {})
    return Clip("glide", k["seconds"]).even(k["keys"], at)

def tucked(k):
    """スズメの波状飛行の合間。翼を後ろへ倒して細くし、体の脇につけて弾のように飛ぶ。
    関節は曲げずに肩だけで倒すので、羽の幅を細くしても形がゆがまない。"""
    flap, sweep = k["set"]
    def at(p):
        g = sin(2 * pi * p)
        return ({**wings([(flap + g, sweep, 0), (0, 0, 0), (0, 0, 0), (0, 0, 0)]), "tail": pose(pitch=1.5 * g), "body": pose(pitch=-g)}, {})
    clip = Clip("glide", k["seconds"]).even(k["keys"], at)
    for s in "lr":
        for n in (2, 3, 4): clip.turns[f"wing_{s}{n}"] = [clip.turns[f"wing_{s}{n}"][0], clip.turns[f"wing_{s}{n}"][-1]]
        clip.sizes[f"wing_{s}1"] = [(0, k["size"]), (k["seconds"], k["size"])]
    return clip

def stand(seconds, head, body=(), tail=(), neck=()):
    """止まっている。鳥は目を動かさず頭ごと、すばやく向けて止める。列 (秒, roll, yaw, pitch)。0秒と終わりは同じ姿。"""
    clip = Clip("perch", seconds)
    for bone, keys in (("p_head", head), ("p_body", body), ("p_tail", tail), ("p_neck", neck)):
        if not keys: continue
        keys = [(0, *keys[0][1:])] + [q for q in keys if q[0] > 0] + [(seconds, *keys[0][1:])]
        clip.turns[bone] = [(t, pose(r, y, p)) for t, r, y, p in keys]
    clip.sizes["flight"] = [(0, (0, 0, 0)), (seconds, (0, 0, 0))]
    clip.sizes["stand"] = [(0, (1, 1, 1)), (seconds, (1, 1, 1))]
    return clip
def looks(moves, quick):
    """[(秒, roll, yaw, pitch)…] を「止める→quick 秒で向ける→止める」に開く。"""
    out = [moves[0]]
    for a, b in zip(moves, moves[1:]): out += [(b[0], *a[1:]), (b[0] + quick, *b[1:])]
    out.append((out[-1][0] + .5, *out[-1][1:]))
    return out

# ---------- トビ ----------
def kite():
    def body(u, v):
        n = noise(u * 60, v * 14, 3) * .6 + noise(u * 130, v * 9, 5) * .4
        c = over(np.broadcast_to(rgb("66523f"), (len(u), 3)), "8a745b", smooth(.5, 1, v) * .55 * smooth(.36, .5, u))
        c = over(c, "8f7c66", (1 - smooth(.26, .40, u)) * .75)                                # 頭は淡い
        c = over(c, "3b2f27", smooth(.56, .72, n) * .45)                                       # 縦斑
        c = over(c, "3a2d25", spot(u, v, .215, .50, .045, .15) * .85)                         # 目の後ろの暗い帯
        c = over(c, "b3a68e", (1 - smooth(.10, .135, u)) * smooth(.7, .9, v) * .6)
        c = over(c, "33302f", 1 - smooth(.085, .098, u)); c = over(c, "8f928c", spot(u, v, .095, .4, .014, .5))
        return eye(c, u, v, (.168, .43), .013, "4a3320")
    def top(t, c):
        n = noise(t * 40, c * 10, 7)
        b = over(np.broadcast_to(rgb("5d4a3a"), (len(t), 3)), "8b7259", spot(c, t * 0, .24, 0, .16, 1) * (1 - smooth(.55, .75, t)) * .75)
        b = over(b, "3a2f29", smooth(.44, .54, c) * .8); b = over(b, "2b2422", smooth(.50, .72, t) * .85)
        b = over(b, "2c2320", quills(t, c, .5, 11, 6) * .4); b = over(b, "a18a70", rows(c, (.2, .34, .47)) * (1 - smooth(.5, .7, t)) * .35)
        return over(b, "3b2f27", n * .25)
    def under(t, c):
        b = over(np.broadcast_to(rgb("80674f"), (len(t), 3)), "5b4b3f", smooth(.40, .52, c) * .8)
        b = over(b, "8a7a69", (.5 + .5 * np.sin(c * 60)) * smooth(.55, .62, c) * (1 - smooth(.5, .6, t)) * .3)
        b = over(b, "3a2d26", spot(t, c, .50, .22, .06, .22) * .7)
        b = over(b, "2a2423", smooth(.66, .78, t) * .95)
        b = over(b, "ddd5c4", spot(t, c, .605, .54, .075, .42, .45) * .95)                    # 初列の付け根の白い斑
        return over(b, "2c2320", quills(t, c, .5, 11, 6) * .35)
    def fold(a, b):
        c = over(np.broadcast_to(rgb("66523f"), (len(a), 3)), "927a60", spot(a, b, .30, .5, .32, .45, .6) * .7)
        c = over(c, "2f2622", smooth(.55, .75, a + .25 * (b - .5)) * .9)
        scale = ((a * 9 + .5 * (np.floor(b * 5) % 2)) % 1); c = over(c, "b09a80", smooth(.8, 1, scale) * (1 - smooth(.5, .65, a)) * .45)
        return over(c, "231d1b", smooth(.8, 1, (b * 6 + a) % 1) * smooth(.45, .6, a) * .5)
    def tail(r, c):
        b = over(np.broadcast_to(rgb("6a5442"), (len(r), 3)), "46382e", smooth(.35, .65, .5 + .5 * np.sin(r * 34)) * .5)
        return over(over(b, "3a2e27", smooth(.86, .96, r) * .7), "33291f", smooth(.8, 1, (c * 4) % 1) * .35)
    def tailunder(r, c):
        b = over(np.broadcast_to(rgb("8a7966"), (len(r), 3)), "6a5a4b", smooth(.35, .65, .5 + .5 * np.sin(r * 34)) * .4)
        return over(b, "5c4c40", smooth(.88, .97, r) * .6)
    return dict(
        rough=.85, painters=dict(body=body, top=top, under=under, fold=fold, tail=tail, tailunder=tailunder, leg=flat("a89a63")),
        fly=[(0, .220, -.013, .220, -.013, 0), (.05, .212, .001, .210, -.013, .006), (.10, .196, .012, .196, -.016, .012), (.17, .172, .028, .172, -.022, .023),
             (.24, .148, .034, .148, -.026, .027), (.32, .118, .033, .118, -.031, .029), (.42, .080, .037, .080, -.043, .040), (.55, .020, .039, .020, -.054, .049),
             (.70, -.050, .034, -.050, -.048, .044), (.85, -.110, .023, -.110, -.029, .030), (1, -.155, .010, -.155, -.008, .020)],
        wing=dict(table=[(.02, .078, -.096), (.10, .090, -.112), (.18, .108, -.114), (.28, .138, -.096), (.35, .150, -.082), (.45, .138, -.080), (.535, .118, -.076), (.79, .05, .04)],
                  half=.79, joints=(.045, .165, .345, .52), stations=(.02, .06, .12, .19, .28, .345, .40, .47, .535), z=.018,
                  fingers=[(.124, .690, .017), (.098, .762, .018), (.054, .790, .019), (.004, .772, .020), (-.044, .715, .022), (-.080, .630, .026)], lift=.022),
        tail=dict(root=.020, tip=.088, shape=(.235, .252, .275), arch=.010), tail_at=(-.140, 0, .004), tail_dir=(-1, 0, -.02),
        perch=[(0, .138, .316, .138, .316, 0), (.05, .131, .331, .128, .316, .006), (.10, .114, .341, .114, .314, .013), (.17, .092, .357, .096, .306, .024),
               (.24, .062, .361, .080, .296, .029), (.32, .027, .346, .070, .276, .033), (.42, -.006, .308, .071, .234, .045), (.55, -.044, .238, .064, .158, .061),
               (.70, -.070, .160, .034, .092, .054), (.85, -.084, .095, -.012, .050, .034), (1, -.094, .040, -.060, .022, .018)],
        perch_tail=dict(root=.018, tip=.036, shape=(.225, .235, .250), arch=.008), perch_tail_at=(-.072, 0, .045), perch_tail_dir=(-.42, 0, -.91),
        folded=dict([("from", .40), ("to", .97), ("upper", (.62, .34, .16, .12)), ("lower", (1.75, 2.05, 1.75, 1.2)), ("bulge", .10), ("leave", .52), ("tip", (-.166, .013, -.128)), ("spread", (-.004, -.010, .014))]),
        leg=dict(y=.026, hip=(.004, .118), ankle=(-.004, .038), foot=(.010, .004), thigh=.021, shin=.0055, toe=.040),
        clips=[beat(dict(seconds=.40, keys=16, duty=.53, up=42, down=26, fold=(16, 34, 40), reach=5, hand=(5, 26), tip=(13, 12), elbow=4, twist=(4, 3, 7, 6), bob=.016, nod=1.6, neck=.13, tail=3)),
               soar(dict(seconds=8, keys=24, roll=5, gust=1.1, set=((7, 2), (-1, -5), (-5, 9), (9, 2)), look=22, gaze=12, rudder=17)),
               stand(9, looks([(0, 0, 0, 4), (1.6, 0, 38, 2), (3.1, 4, 52, 14), (4.6, 0, -24, 0), (6.0, -4, -46, 10), (7.6, 0, 0, 4)], .22),
                     body=[(0, 0, 0, 0), (2.2, 0, 0, 1.2), (4.5, 0, 0, 0), (6.8, 0, 0, 1.2)], tail=[(0, 0, 0, 0), (4.6, 0, 0, 0), (4.9, 0, 0, -5), (5.3, 0, 0, 0)])])

# ---------- ハシブトガラス ----------
def crow():
    black = "24262c"
    def body(u, v):
        n = noise(u * 70, v * 12, 2)
        c = over(np.broadcast_to(rgb(black), (len(u), 3)), "3b4150", (1 - smooth(.1, .5, v)) * .55)           # 背のつや
        c = over(c, "15161a", n * .4); c = over(c, "15161a", smooth(.7, 1, v) * .35)
        c = over(c, "2f3034", 1 - smooth(.095, .108, u)); c = over(c, "101013", (1 - smooth(.092, .1, u)) * spot(v, v, .52, .52, .05, .05) * .8)
        return eye(c, u, v, (.168, .40), .012, "2a1d15")
    def wing(t, c):
        b = over(np.broadcast_to(rgb("262932"), (len(t), 3)), "3f4656", spot(c, c, .25, .25, .28, .28, .7) * .5)
        b = over(b, "1b1b1f", smooth(.5, .7, c) * .5); b = over(b, "201f22", smooth(.5, .8, t) * .7)
        b = over(b, "0f1013", quills(t, c, .47, 10, 5) * .7)
        return over(b, "4a5060", rows(c, (.22, .36, .48)) * (1 - smooth(.45, .6, t)) * .45)
    def under(t, c):
        b = over(np.broadcast_to(rgb("222328"), (len(t), 3)), "3a3b41", smooth(.45, .6, c) * .6)
        return over(b, "121216", quills(t, c, .47, 10, 5) * .6)
    def fold(a, b):
        c = over(np.broadcast_to(rgb("262932"), (len(a), 3)), "444c5e", spot(a, b, .35, .4, .4, .5, .7) * .5)
        c = over(c, "191a1e", smooth(.55, .8, a) * .7)
        scale = ((a * 8 + .5 * (np.floor(b * 5) % 2)) % 1); c = over(c, "505869", smooth(.82, 1, scale) * (1 - smooth(.5, .62, a)) * .4)
        return over(c, "0e0f12", smooth(.8, 1, (b * 6 + a) % 1) * smooth(.45, .6, a) * .7)
    def tail(r, c):
        return over(np.broadcast_to(rgb("23252b"), (len(r), 3)), "0f1013", smooth(.8, 1, (c * 4.5) % 1) * .7)
    return dict(
        rough=.5, painters=dict(body=body, top=wing, under=under, fold=fold, tail=tail, tailunder=tail, leg=flat("1d1d20")),
        fly=[(0, .222, -.009, .222, -.009, 0), (.05, .198, .010, .196, -.010, .007), (.10, .168, .018, .168, -.015, .012), (.14, .158, .033, .160, -.019, .020),
             (.20, .140, .041, .142, -.023, .027), (.30, .106, .038, .106, -.031, .030), (.42, .068, .038, .068, -.044, .041), (.55, .012, .038, .012, -.053, .049),
             (.70, -.050, .032, -.050, -.046, .043), (.85, -.105, .022, -.105, -.027, .029), (1, -.145, .010, -.145, -.006, .020)],
        wing=dict(table=[(.015, .074, -.096), (.10, .094, -.114), (.18, .118, -.110), (.245, .130, -.096), (.30, .122, -.088), (.355, .106, -.080), (.51, .04, .03)],
                  half=.51, joints=(.035, .115, .235, .345), stations=(.015, .048, .09, .14, .195, .235, .270, .315, .355), z=.018,
                  fingers=[(.114, .438, .019), (.090, .490, .020), (.048, .510, .021), (.002, .497, .022), (-.044, .452, .025)], lift=.012),
        tail=dict(root=.020, tip=.064, shape=(.205, .200, .172), arch=.010), tail_at=(-.132, 0, .004), tail_dir=(-1, 0, -.02),
        perch=[(0, .206, .264, .206, .264, 0), (.05, .186, .288, .180, .262, .007), (.10, .154, .297, .154, .261, .012), (.14, .143, .312, .147, .255, .020),
               (.20, .122, .322, .133, .246, .028), (.30, .078, .313, .113, .222, .033), (.42, .034, .281, .092, .176, .045), (.55, -.022, .232, .050, .120, .054),
               (.70, -.072, .182, -.008, .092, .047), (.85, -.112, .142, -.064, .092, .031), (1, -.144, .112, -.122, .094, .018)],
        perch_tail=dict(root=.018, tip=.034, shape=(.185, .182, .172), arch=.010), perch_tail_at=(-.126, 0, .106), perch_tail_dir=(-.92, 0, -.39),
        folded=dict([("from", .40), ("to", .97), ("upper", (.70, .38, .18, .12)), ("lower", (1.70, 1.95, 1.70, 1.2)), ("bulge", .10), ("leave", .55), ("tip", (-.268, .011, .061)), ("spread", (.006, -.006, .010))]),
        leg=dict(y=.030, hip=(-.004, .128), ankle=(-.022, .062), foot=(.004, .004), thigh=.017, shin=.0050, toe=.042),
        clips=[beat(dict(seconds=.26, keys=14, duty=.52, up=40, down=32, fold=(18, 44, 52), reach=7, hand=(5, 30), tip=(16, 14), elbow=4, twist=(5, 4, 9, 8), bob=.012, nod=1.8, neck=.12, tail=3)),
               soar(dict(seconds=5, keys=16, roll=4, gust=1.6, set=((9, 3), (0, -7), (-4, 14), (8, 3)), look=8, gaze=4, rudder=6)),
               stand(7, looks([(0, 0, 0, 4), (.9, 10, 42, 2), (1.9, 0, 30, 24), (2.6, -12, -30, 4), (4.2, 0, -56, -4), (5.0, 8, 10, 28), (5.9, 0, 0, 4)], .13),
                     body=[(0, 0, 0, 0), (1.9, 0, 0, 0), (2.1, 0, 0, 5), (2.6, 0, 0, 5), (2.8, 0, 0, 0), (5.0, 0, 0, 0), (5.2, 0, 0, 6), (5.9, 0, 0, 6), (6.1, 0, 0, 0)],
                     tail=[(0, 0, 0, 0), (2.8, 0, 0, 0), (2.92, 0, 0, 8), (3.1, 0, 0, 0), (3.22, 0, 0, 7), (3.4, 0, 0, 0)])])

# ---------- スズメ ----------
def sparrow():
    def body(u, v):
        n = noise(u * 50, v * 10, 4)
        c = np.broadcast_to(rgb("93805f"), (len(u), 3))
        c = over(c, "3f3027", smooth(.72, .95, (v * 13 + n * .5) % 1) * (1 - smooth(.40, .48, v)) * smooth(.40, .46, u) * .8)      # 背の黒い縦斑
        c = over(c, "cfc6b8", smooth(.42, .60, v)); c = over(c, "a8957c", spot(u, v, .72, .62, .22, .16, .6) * .5)            # 腹は灰白、脇は褐色
        head = 1 - smooth(.33, .37, u)
        c = over(c, "d8d2c6", spot(u, v, .355, .5, .035, .60) * .85)                          # 首の白い輪
        c = over(c, "dcd6ca", head * smooth(.36, .44, v))                                    # 白いほお
        c = over(c, "6b4e41", head * (1 - smooth(.34, .40, v)))                               # 栗色の頭
        c = over(c, "231c19", spot(u, v, .262, .60, .028, .12) * .95)                         # ほおの黒い点
        c = over(c, "231c19", spot(u, v, .125, .46, .05, .11) * .9)                           # 目先
        c = over(c, "231c19", (1 - smooth(.20, .24, u)) * smooth(.80, .88, v) * .95)           # のど
        c = over(c, "2a2725", 1 - smooth(.098, .11, u))
        return eye(c, u, v, (.172, .43), .013, "201713")
    def wing(t, c):
        b = over(np.broadcast_to(rgb("7d6450"), (len(t), 3)), "3f322a", smooth(.42, .55, c) * .75)
        b = over(b, "4a3b31", smooth(.42, .6, t) * .6)
        b = over(b, "ded5c6", np.maximum(spot(c, c, .30, .30, .03, .03), spot(c, c, .47, .47, .03, .03)) * (1 - smooth(.42, .52, t)) * .85)
        b = over(b, "a58d72", smooth(.7, 1, (t * 16) % 1) * smooth(.52, .6, c) * (1 - smooth(.42, .5, t)) * .6)
        return over(b, "a58d74", smooth(.75, 1, (c * 6) % 1) * smooth(.45, .55, t) * .45)
    def under(t, c):
        b = over(np.broadcast_to(rgb("c9beb0"), (len(t), 3)), "8f857b", smooth(.42, .58, c) * .8)
        return over(b, "7a7068", quills(t, c, .42, 9, 6) * .5)
    def fold(a, b):
        c = over(np.broadcast_to(rgb("7d6450"), (len(a), 3)), "3d3029", smooth(.42, .6, a + .2 * (.5 - b)) * .7)
        c = over(c, "e0d8ca", np.maximum(spot(a, b, .27, .62, .022, .42), spot(a, b, .42, .62, .022, .42)) * .9)              # 2本の白い帯
        return over(c, "a8917a", smooth(.72, 1, (b * 6 + a * .8) % 1) * smooth(.46, .56, a) * .65)
    def tail(r, c):
        return over(np.broadcast_to(rgb("5c4d42"), (len(r), 3)), "9a8168", smooth(.75, 1, (c * 4) % 1) * .5)
    return dict(
        rough=.9, painters=dict(body=body, top=wing, under=under, fold=fold, tail=tail, tailunder=flat("8f8375"), leg=flat("92786c")),
        fly=[(0, .0520, -.0010, .0520, -.0010, 0), (.06, .0472, .0028, .0472, -.0032, .0024), (.10, .0430, .0048, .0430, -.0044, .0040), (.16, .0375, .0098, .0385, -.0070, .0082),
             (.23, .0300, .0128, .0310, -.0086, .0105), (.32, .0215, .0125, .0215, -.0112, .0115), (.42, .0125, .0130, .0125, -.0146, .0140), (.55, .0005, .0130, .0005, -.0164, .0153),
             (.70, -.0135, .0105, -.0135, -.0132, .0128), (.85, -.0265, .0066, -.0265, -.0078, .0080), (1, -.0375, .0030, -.0375, -.0020, .0048)],
        wing=dict(table=[(.005, .0185, -.0265), (.028, .0245, -.0275), (.050, .0275, -.0245), (.070, .0245, -.0200), (.090, .0150, -.0150), (.105, .0030, -.0115), (.1125, -.0060, -.0100)],
                  half=.1125, joints=(.010, .028, .051, .082), stations=(.005, .014, .024, .034, .045, .055, .068, .084, .100, .1125), z=.0055),
        tail=dict(root=.0050, tip=.0150, shape=(.0530, .0555, .0550), arch=.0020), tail_at=(-.0345, 0, .0010), tail_dir=(-1, 0, -.02),
        perch=[(0, .0445, .0862, .0445, .0862, 0), (.06, .0402, .0906, .0398, .0838, .0026), (.10, .0355, .0926, .0358, .0826, .0044), (.16, .0300, .0983, .0328, .0796, .0092),
               (.23, .0205, .1014, .0292, .0758, .0122), (.32, .0085, .0970, .0268, .0680, .0138), (.42, -.0020, .0880, .0262, .0550, .0168), (.55, -.0130, .0730, .0192, .0360, .0192),
               (.70, -.0225, .0560, .0040, .0235, .0166), (.85, -.0300, .0415, -.0130, .0218, .0106), (1, -.0355, .0300, -.0275, .0232, .0052)],
        perch_tail=dict(root=.0046, tip=.0080, shape=(.0500, .0525, .0525), arch=.0022), perch_tail_at=(-.0310, 0, .0275), perch_tail_dir=(-.88, 0, -.475),
        folded=dict([("from", .40), ("to", .96), ("upper", (.75, .45, .25, .15)), ("lower", (1.65, 1.95, 1.70, 1.2)), ("bulge", .10), ("leave", .55), ("tip", (-.0500, .0035, .0225)), ("spread", (.0020, .0015, .0060))]),
        leg=dict(y=.0070, hip=(.0000, .0300), ankle=(-.0055, .0165), foot=(.0020, .0010), thigh=.0062, shin=.0010, toe=.0095),
        clips=[beat(dict(seconds=.10, keys=10, duty=.50, up=52, down=38, fold=(26, 62, 70), reach=10, hand=(5, 26), tip=(12, 12), elbow=3, twist=(6, 4, 9, 7), bob=.0022, nod=2.0, neck=.030, tail=3)),
               tucked(dict(seconds=.5, keys=4, set=(-46, 77), size=(.44, .72, 1))),
               stand(5, looks([(0, 0, 0, 2), (.45, 8, 46, 0), (.95, -6, 20, 16), (1.35, 0, -40, -4), (2.1, 14, -62, 6), (2.6, 0, 8, 22), (3.0, 0, 30, -6), (3.7, -10, -18, 4), (4.3, 0, 0, 2)], .07),
                     body=[(0, 0, 0, 0), (1.35, 0, 0, 0), (1.42, 0, -9, 0), (2.6, 0, -9, 0), (2.67, 0, 0, 9), (3.0, 0, 0, 9), (3.08, 0, 5, -2), (4.3, 0, 5, -2), (4.38, 0, 0, 0)],
                     tail=[(0, 0, 0, 0), (1.42, 0, 0, 0), (1.5, 0, 0, -13), (1.62, 0, 0, 0), (3.1, 0, 0, 0), (3.18, 0, 0, -12), (3.3, 0, 0, 0)])])

# ---------- カモメとウミネコ ----------
def gull(dark):
    """dark=False カモメ（淡い灰の背、白い尾、黄緑のくちばしと足、翼の先に白い斑）／True ウミネコ（濃い灰の背、尾に黒い帯、くちばしの先が黒と赤）。"""
    mantle, deep = ("565d67", "474d56") if dark else ("98a3ae", "87929e")
    white, bill = "e4e4e0", "bfa548" if dark else "a9a75c"
    k = 1.05 if dark else 1.0
    def body(u, v):
        c = np.broadcast_to(rgb(white), (len(u), 3))
        c = over(c, "cdd0d0", smooth(.75, 1, v) * .35)
        c = over(c, mantle, smooth(.39, .45, u) * (1 - smooth(.78, .86, u)) * (1 - smooth(.30, .40, v)))                      # 背
        if not dark: c = over(c, "a3957f", smooth(.55, .8, noise(u * 90, v * 12, 6)) * spot(u, v, .32, .25, .10, .45, .6) * .55)   # 冬羽の首の斑
        b = over(np.broadcast_to(rgb(bill), (len(u), 3)), "6f6a42", spot(v, v, .52, .52, .06, .06) * .5)
        if dark: b = over(over(b, "1f1c1b", smooth(.030, .040, u) * (1 - smooth(.062, .070, u))), "9c3a30", 1 - smooth(.026, .034, u))
        c = over(c, b, 1 - smooth(.108, .122, u))
        return eye(c, u, v, (.185, .41), .011, "c9b668" if dark else "4a3a28", "8e3d34" if dark else None)
    def top(t, c):
        b = over(np.broadcast_to(rgb(mantle), (len(t), 3)), deep, quills(t, c, .45, 10, 5) * .5)
        b = over(b, white, smooth(.88, .94, c) * (1 - smooth(.52, .64, t)) * .95)                                         # 後ろの白い縁
        b = over(b, "23252a", smooth(.54 if dark else .68, .68 if dark else .80, t + .16 * (.5 - c)))
        return b if dark else over(b, "e8e8e4", spot(t, c, .885, .45, .045, .38) * .95)
    def under(t, c):
        b = over(np.broadcast_to(rgb("dfe0de"), (len(t), 3)), "9a9fa5" if dark else "bcc2c8", smooth(.42, .6, c) * (.8 if dark else .5))
        b = over(b, white, smooth(.86, .93, c) * (1 - smooth(.55, .68, t)) * .9)
        b = over(b, "35373c", smooth(.66 if dark else .76, .82 if dark else .86, t + .14 * (c - .5)) * .95)
        return b if dark else over(b, "e8e8e4", spot(t, c, .895, .45, .035, .35) * .8)
    def fold(a, b):
        c = over(np.broadcast_to(rgb(mantle), (len(a), 3)), deep, smooth(.8, 1, (a * 8 + .5 * (np.floor(b * 5) % 2)) % 1) * .5)
        c = over(c, white, spot(a, b, .605 + .05 * (b - .5), .40, .016, .42) * .9)                               # 三列風切の白い三日月
        c = over(c, "222429", smooth(.63, .67, a))
        for x in (.76, .85, .93): c = over(c, white, spot(a, b, x, .45, .012, .22) * (.55 if dark else .95))
        return c
    def tail(r, c):
        b = np.broadcast_to(rgb(white), (len(r), 3))
        return over(b, "26272b", smooth(.56, .62, r) * (1 - smooth(.88, .93, r))) if dark else over(b, "cfd1d1", smooth(.8, 1, (c * 4) % 1) * .4)
    s = lambda table: [(u, *(x * k for x in rest)) for u, *rest in table]
    v3 = lambda p: tuple(x * k for x in p)
    y = lambda x: x * k
    return dict(
        rough=.8, painters=dict(body=body, top=top, under=under, fold=fold, tail=tail, tailunder=tail, leg=flat("b39c4e" if dark else "9c9a62")),
        fly=s([(0, .192, -.011, .192, -.011, 0), (.05, .176, -.002, .174, -.0115, .0036), (.10, .151, .003, .151, -.0115, .0062), (.15, .140, .019, .142, -.018, .017),
             (.21, .120, .028, .122, -.024, .024), (.31, .088, .027, .088, -.031, .027), (.42, .052, .029, .052, -.041, .037), (.55, .002, .030, .002, -.047, .043),
             (.70, -.052, .025, -.052, -.039, .037), (.85, -.097, .017, -.097, -.022, .025), (1, -.132, .008, -.132, -.005, .016)]),
        wing=dict(table=[v3(q) for q in ((.015, .060, -.078), (.11, .088, -.076), (.20, .118, -.056), (.255, .126, -.046), (.33, .108, -.042), (.42, .062, -.044), (.50, .010, -.052), (.545, -.024, -.057), (.565, -.043, -.061))],
                  half=y(.565), joints=tuple(map(y, (.035, .125, .250, .400))), stations=tuple(map(y, (.015, .05, .10, .15, .205, .25, .295, .35, .42, .49, .54, .565))), z=y(.014)),
        tail=dict(root=y(.016), tip=y(.056), shape=tuple(map(y, (.125, .125, .120))), arch=y(.007)), tail_at=v3((-.122, 0, .003)), tail_dir=(-1, 0, -.02),
        perch=s([(0, .154, .234, .154, .234, 0), (.05, .138, .2445, .135, .2335, .0038), (.10, .114, .249, .114, .2335, .0062), (.15, .104, .265, .107, .226, .018),
               (.21, .084, .275, .095, .216, .025), (.31, .050, .267, .084, .192, .029), (.42, .018, .236, .078, .146, .042), (.55, -.030, .208, .036, .100, .050),
               (.70, -.085, .180, -.030, .096, .043), (.85, -.130, .156, -.090, .110, .027), (1, -.162, .137, -.147, .121, .014)]),
        perch_tail=dict(root=y(.014), tip=y(.026), shape=tuple(map(y, (.108, .108, .104))), arch=y(.007)), perch_tail_at=v3((-.146, 0, .130)), perch_tail_dir=(-.975, 0, -.22),
        folded=dict([("from", .40), ("to", .96), ("upper", (.62, .32, .14, .10)), ("lower", (1.70, 1.90, 1.65, 1.1)), ("bulge", .09), ("leave", .50), ("tip", v3((-.292, .010, .126))), ("spread", v3((.012, .004, .014)))]),
        leg=dict(y=y(.024), hip=v3((-.010, .124)), ankle=v3((-.018, .068)), foot=v3((.004, .004)), thigh=y(.016), shin=y(.0040), toe=y(.036), web=True),
        clips=[beat(dict(seconds=.33 if dark else .31, keys=16, duty=.52, up=40, down=27, fold=(16, 40, 46), reach=5, hand=(6, 34), tip=(15, 14), elbow=5, twist=(4, 3, 8, 7), bob=.013, nod=1.5, neck=.11, tail=2.5)),
               soar(dict(seconds=6, keys=18, roll=5, gust=1.0, set=((15, 2), (-4, -8), (-15, 13), (-5, 3)), look=14, gaze=8, rudder=5)),
               stand(8, looks([(0, 0, 0, 3), (1.4, 0, 34, 2), (2.6, 6, 58, 6), (4.0, 0, -12, 0), (5.2, -5, -44, 10), (6.6, 0, 0, 3)], .20),
                     body=[(0, 0, 0, 0), (2.0, 0, 0, 1), (4.0, 0, 0, 0), (6.0, 0, 0, 1)], tail=[(0, 0, 0, 0), (4.4, 0, 0, 0), (4.5, 0, 8, 0), (4.62, 0, -8, 0), (4.74, 0, 6, 0), (4.88, 0, 0, 0)])])

BIRDS = {"kite": kite, "crow": crow, "sparrow": sparrow, "gull": lambda: gull(False), "blacktail": lambda: gull(True)}

def make(name):
    fresh(); k = BIRDS[name]()
    skin = material(name, paint(k["painters"]), k["rough"])
    fly, perch = Body(k["fly"]), Body(k["perch"])
    def share(prefix):
        names = [prefix + n for n in ("head", "neck", "body")]
        return lambda u: ramp(u, (.31, .42), names, (.045, .06))
    a = Weave(); fly.weave(a, share("")); weave_wing(a, k["wing"], 1); weave_wing(a, k["wing"], -1)
    weave_tail(a, k["tail"], {"tail": 1.0}, k["tail_at"], k["tail_dir"], (0, 0, 1))
    b = Weave(); perch.weave(b, share("p_")); weave_folded(b, perch, k["folded"]); weave_leg(b, k["leg"])
    d = np.array(k["perch_tail_dir"], float); d /= np.linalg.norm(d)
    weave_tail(b, k["perch_tail"], {"p_tail": 1.0}, k["perch_tail_at"], d, (d[2], 0, -d[0]))
    objects = [(a.object(name + "_fly", skin), a), (b.object(name + "_perch", skin), b)]
    t = np.array(k["wing"]["table"], float); edge = pchip(t[:, 0], t[:, 1:]); z = k["wing"]["z"]
    def joint(y, c):
        le, te = edge(y)[0]; return (mix(le, te, c), y, z)
    j = k["wing"]["joints"]; at = [joint(j[0], .3), joint(j[1], .35), joint(j[2], .12), joint(j[3], .25)]
    bones = [("root", None, (0, 0, 0)), ("flight", "root", (0, 0, 0)), ("body", "flight", (0, 0, 0)), ("neck", "body", fly.centre(.44)), ("head", "neck", fly.centre(.31)), ("tail", "body", k["tail_at"])]
    for s, sign in (("l", 1), ("r", -1)):
        for i, p in enumerate(at): bones.append((f"wing_{s}{i+1}", f"wing_{s}{i}" if i else "body", (p[0], sign * p[1], p[2])))
    bones += [("stand", "root", (0, 0, 0)), ("p_body", "stand", (k["leg"]["hip"][0], 0, k["leg"]["hip"][1])), ("p_neck", "p_body", perch.centre(.44)), ("p_head", "p_neck", perch.centre(.29)), ("p_tail", "p_body", k["perch_tail_at"])]
    armature(name, bones, k["clips"], objects)
    write(name)
    log(name, "fly", len(a.p), "perch", len(b.p), "bones", len(bones))

if __name__ == "__main__":
    from ground import GROUND, make_ground                                    # 歩く鳥（ニワトリ、ハト）
    for name in sys.argv[sys.argv.index("--") + 1:] or [*BIRDS, *GROUND]: (make_ground if name in GROUND else make)(name)
