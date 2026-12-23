"""歩く鳥：ニワトリとハト。飛ばない。歩く・ついばむ・その場で羽ばたく・立つ、の4つの動き。

メッシュは1つ（<ID>_perch、原点は足の裏）。たたんだ翼は骨 fold、広げた翼は骨 wing_l1／wing_r1 の下にあり、
広げた翼は大きさ0で書き出す。動き flap だけが、fold を0、wing_* を1にして翼を開く。
"""
import json
from kit import *
from birds import noise, spot, over, quills, rows, flat, eye, stroke, stand, looks
from math import sin, cos, pi, atan2, sqrt, asin, radians, degrees

# ---------- 形 ----------
def weave_walker(w, k):
    """もも・すね・足。leg_*1 もも、leg_*2 すね、leg_*3 指。"""
    tint = lambda a: place("leg", a, .5)
    for s, side in (("l", 1), ("r", -1)):
        one, two, three = ({f"leg_{s}{i}": 1.0} for i in (1, 2, 3)); y = side * k["y"]; r = k["shin"]
        hip, ankle, foot = (np.array([q[0], y, q[1]]) for q in (k["hip"], k["ankle"], k["foot"]))
        def ring(c, r, n, uv, held, stretch=1.0):
            own = [w.point(c + np.array([cos(2*pi*i/n) * r * stretch, sin(2*pi*i/n) * r, 0]), uv, held) for i in range(n)]
            return own + own[:1]
        cloth = [place("body", u, v) for u, v in ((.70, .72), (.72, .82), (.74, .92))]
        w.strip([ring(hip, k["thigh"], 5, cloth[0], one, 1.35), ring(mix(hip, ankle, .55), k["thigh"] * .74, 5, cloth[1], one, 1.15),
                 ring(ankle + np.array([0, 0, r * .6]), r * 1.6, 5, cloth[2], one)], flip=True)
        w.strip([ring(ankle + np.array([0, 0, r * 1.6]), r * 1.1, 3, tint(.05), two), ring(foot, r, 3, tint(.25), two)], flip=True)
        base = np.array([foot[0], y, 0]); b = r * 1.05
        for deg, long in ((-30 * side, 1), (0, 1.15), (34 * side, .92), (180, .5)):
            t = radians(deg); f = np.array([cos(t), sin(t), 0]); q = np.array([-f[1], f[0], 0])
            i = [w.point(base + q * b, tint(.35), three), w.point(base - q * b, tint(.35), three),
                 w.point(base + np.array([0, 0, foot[2] + r]), tint(.30), three), w.point(base + f * k["toe"] * long, tint(.45), three)]
            w.face(i[0], i[2], i[3]); w.face(i[2], i[1], i[3])

def weave_comb(w, k):
    """とさか（ぎざぎざの板）と肉垂。"""
    red = place("leg", .85, .5); held = {"p_head": 1.0}
    for side in (1, -1):
        top = [w.point((x, side * k["thick"] * .35, z), red, held) for x, z in k["top"]]
        low = [w.point((x, side * k["thick"], z), red, held) for x, z in k["low"]]
        w.strip([top, low], flip=side > 0)
        x, y, z, long, r = k["wattle"]; c = np.array([x, side * y, z - long / 2])
        up, down, fore, back, out, into = (w.point(c + np.array(d), red, held) for d in ((0, 0, long/2), (-.2*r, 0, -long/2), (r, 0, -long*.12), (-r, 0, -long*.12), (0, r*.45, -long*.12), (0, -r*.45, -long*.12)))
        for a, b in ((fore, out), (out, back), (back, into), (into, fore)): w.face(up, a, b); w.face(down, b, a)

# ---------- 動き ----------
def bend(a):
    """縦の面（x, z）での回転。正は前へ倒す（下向き）。"""
    c, s = cos(a), sin(a); return lambda v: np.array([v[0] * c + v[1] * s, -v[0] * s + v[1] * c])
heading = lambda v: atan2(-v[1], v[0])

def walk(k, leg):
    """歩き。足は地面についている間、体に対して一定の速さで後ろへ動く（体を speed で進めれば滑らない）。
    頭は1歩ごとに「地面に対して止まる→すばやく前へ出す」をくり返す。"""
    T, d, v = k["seconds"], k["stance"], k["speed"]
    hip, ankle, foot = (np.array(leg[n], float) for n in ("hip", "ankle", "foot"))
    thigh, shin = ankle - hip, foot - ankle; L1, L2 = np.linalg.norm(thigh), np.linalg.norm(shin); travel = v * T * d
    def limb(q, drop):
        if q < d: x, z, toe = travel * (.5 - q / d), 0.0, 0.0
        else:
            r = (q - d) / (1 - d); x = travel * (float(smooth(0, 1, r)) - .5); toe = k["curl"] * sin(pi * r ** .8)
            z = max(k["lift"] * sin(pi * r) ** .9, 1.15 * leg["toe"] * sin(radians(toe)))                          # 指先が地面へ沈まない高さまで足を上げる
        aim = np.array([k["ahead"] + x, foot[1] + z]) - (hip + [0, drop]); far = np.linalg.norm(aim)
        if far > (L1 + L2) * .999: raise SystemExit(f"足が届かない {far:.4f} > {L1 + L2:.4f}")
        inner = math.acos((L1**2 + far**2 - L2**2) / (2 * L1 * far)); a = heading(aim) + inner                 # 曲がりは後ろへ
        joint = L1 * np.array([cos(a), -sin(a)]); b = heading(aim - joint)
        one, two = a - heading(thigh), b - heading(shin)
        return [turn("y", degrees(one)), turn("y", degrees(two - one)), turn("y", toe - degrees(two))]
    span = v * T / 2 * k["hold"] / 2
    def at(p):
        drop = -k["drop"] + k["bob"] * cos(4 * pi * (p - d / 2)); turns = {}
        for s, late in (("l", 0), ("r", .5)):
            for i, q in enumerate(limb((p + late) % 1, drop)): turns[f"leg_{s}{i+1}"] = q
        h = (2 * p + k["when"]) % 1; off = span * (1 - 2 * h / k["hold"]) if h < k["hold"] else span * (2 * float(smooth(k["hold"], 1, h)) - 1)
        lean = degrees(asin(max(-.7, min(.7, off / k["neck"])))) + k["poise"]
        roll, yaw = -k["roll"] * cos(2 * pi * (p - d / 2)), -k["yaw"] * cos(2 * pi * p)
        turns["p_body"] = pose(roll=roll, yaw=yaw); turns["p_neck"] = pose(pitch=lean); turns["p_head"] = pose(roll=-roll, yaw=-yaw, pitch=-lean)
        turns["p_tail"] = pose(yaw=-yaw * 1.4, pitch=k["wag"] * cos(4 * pi * p))
        return turns, {"stand": (0, 0, drop)}
    clip = Clip("walk", T).even(k["keys"], at); clip.speed = v
    return clip

def peck(k, joints):
    """ついばむ。くちばしの先がちょうど地面に届く首の角度を解いて使う。joints：腰・首の付け根・首の中ほど・頭・くちばしの先 (x, z)。"""
    lean, nose = k["lean"], k["nose"]
    def beak(neck):
        a = radians(lean); at = joints[0] + bend(a)(joints[1] - joints[0])
        for i, more in ((2, neck), (3, neck * .55)): a += radians(more); at = at + bend(a)(joints[i] - joints[i-1])
        return (at + bend(radians(nose))(joints[4] - joints[3]))[1]
    def reach(z):
        lo, hi = 0.0, 110.0
        if beak(hi) > z: raise SystemExit(f"くちばしが地面に届かない {beak(hi):.3f}")
        for _ in range(40): lo, hi = ((lo + hi) / 2, hi) if beak((lo + hi) / 2) > z else (lo, (lo + hi) / 2)
        return hi
    touch, lift = reach(k["touch"]), reach(k["raise"]); log("くちばし", f"首 {touch:.0f}度で地面、{lift:.0f}度で {k['raise']*100:.1f} cm")
    clip = Clip("peck", k["seconds"]); tracks = {n: [] for n in ("p_body", "p_neck", "p_neck2", "p_head", "p_tail")}
    for t, body, neck, yaw in k["beats"]:
        n = {"up": 0, "touch": touch, "lift": lift}[neck]; b = lean * body
        for bone, q in (("p_body", pose(pitch=b)), ("p_neck", pose(pitch=n)), ("p_neck2", pose(pitch=n * .55)), ("p_head", pose(yaw=yaw, pitch=(nose - b - n * 1.55) if n else -b)), ("p_tail", pose(pitch=-b * .25))):
            tracks[bone].append((t, q))
    clip.turns = tracks
    return clip

def flap(k):
    """足は地面につけたまま、伸び上がって翼を開き、数回羽ばたいてたたむ。翼は体の傾き tilt に合わせて振る。"""
    T, f, n = k["seconds"], k["rate"], k["times"]; start, end = .34, .34 + n / f; seat = turn("y", -k["tilt"])
    clip = Clip("flap", T); tucked = [(-16, 66, 0), (0, -58, 0), (0, 74, 0)]
    def wide(t): return float(smooth(.24, .42, t) * (1 - smooth(end - .02, end + .16, t)))
    def rise(t): return float(smooth(.12, .40, t) * (1 - smooth(end + .02, end + .42, t)))
    dense = [.24 + i / (f * k["keys"]) for i in range(int((end + .18 - .24) * f * k["keys"]) + 2)]
    for t in [0.0, *dense, T]:
        s, joints = stroke(k, ((t - start) * f) % 1); o = wide(t)
        mixed = [tuple(mix(a, b, o) for a, b in zip(q, j)) for q, j in zip(tucked, joints[:3])]
        for bone, q in wings(mixed).items(): clip.turns.setdefault(bone, []).append((t, seat @ q @ seat.inverted()))
        shake = o * k["shake"] * sin(s - .3); b = -k["stretch"] * rise(t) - shake
        for bone, q in (("p_body", pose(pitch=b)), ("p_neck", pose(pitch=-b * .55)), ("p_head", pose(pitch=-b * .45))): clip.turns.setdefault(bone, []).append((t, q))
    for t in (end + .30, end + .44): 
        for bone, c in (("p_body", -1.0), ("p_neck", .55), ("p_head", .45)): clip.turns[bone].insert(-1, (t, pose(pitch=c * k["stretch"] * rise(t))))
    w = end + .5
    clip.turns["p_tail"] = [(0, pose()), (.2, pose()), (.42, pose(pitch=k["fan"])), (end, pose(pitch=k["fan"])), (w, pose())] + [(w + .08 * i, pose(yaw=(9 if i % 2 else -9))) for i in range(1, 5)] + [(w + .42, pose()), (T, pose())]
    for s in "lr": clip.sizes[f"wing_{s}1"] = [(t, (x, x, x)) for t, x in ((0, 0), (.22, 0), (.28, 1), (end + .11, 1), (end + .17, 0), (T, 0))]
    clip.sizes["fold"] = [(t, (x, x, x)) for t, x in ((0, 1), (.24, 1), (.29, 0), (end + .11, 0), (end + .16, 1), (T, 1))]
    return clip

def still(*args, **kw):
    clip = stand(*args, **kw); clip.sizes = {}
    return clip

# ---------- ニワトリ（白い体、赤いとさか） ----------
def chicken():
    white, shade, red = "e3dfd4", "bdb8ac", "a0483f"
    scale = lambda a, b, n, m: smooth(.78, 1, (a * n + .5 * (np.floor(b * m) % 2)) % 1)
    def body(u, v):
        c = np.broadcast_to(rgb(white), (len(u), 3))
        c = over(c, "d3c6a8", smooth(.26, .34, u) * (1 - smooth(.46, .56, u)) * (.35 + .4 * noise(u * 30, v * 26, 3)))      # 首の羽は少しクリーム色
        c = over(c, shade, scale(u, v, 15, 9) * smooth(.46, .56, u) * .45); c = over(c, shade, smooth(.72, 1, v) * .3)
        c = over(c, red, spot(u, v, .155, .50, .058, .36, .35)); c = over(c, "ddd6c6", spot(u, v, .225, .52, .018, .09) * .9)    # 顔と耳たぶ
        c = over(c, "b39a55", 1 - smooth(.095, .108, u)); c = over(c, "7f6c3d", (1 - smooth(.09, .1, u)) * spot(v, v, .54, .54, .05, .05) * .6)
        return eye(c, u, v, (.158, .40), .011, "b3702f")
    def wing(t, c):
        b = over(np.broadcast_to(rgb(white), (len(t), 3)), shade, quills(t, c, .52, 8, 5) * .75)
        return over(b, shade, rows(c, (.25, .45)) * (1 - smooth(.5, .7, t)) * .6)
    def fold(a, b):
        c = over(np.broadcast_to(rgb(white), (len(a), 3)), shade, scale(a, b, 7, 5) * (1 - smooth(.45, .55, a)) * .6)
        return over(c, "aaa598", smooth(.8, 1, (b * 5 + a * .6) % 1) * smooth(.42, .55, a) * .7)
    def tail(r, c): return over(np.broadcast_to(rgb(white), (len(r), 3)), "a8a396", smooth(.75, 1, (c * 4 + .1) % 1) * .7)
    def leg(a, b): return over(np.broadcast_to(rgb("b59a4c"), (len(a), 3)), red, smooth(.58, .64, a))
    walker = dict(y=.036, hip=(-.012, .172), ankle=(-.046, .088), foot=(.004, .009), thigh=.034, shin=.0050, toe=.046)
    return dict(ja="ニワトリ", rough=.9, painters=dict(body=body, top=wing, under=wing, fold=fold, tail=tail, tailunder=tail, leg=leg),
        body=[(0, .180, .343, .180, .343, 0), (.05, .169, .3525, .167, .3405, .0052), (.10, .151, .3590, .152, .3350, .0100), (.17, .130, .3730, .139, .3250, .0185), (.24, .106, .3750, .127, .3140, .0215),
              (.32, .082, .3520, .121, .2900, .0240), (.37, .064, .3260, .122, .2610, .0305), (.42, .042, .3000, .124, .2280, .0410), (.48, .012, .2770, .122, .1880, .0550), (.56, -.030, .2620, .106, .1420, .0710),
              (.70, -.088, .2560, .030, .1080, .0780), (.85, -.136, .2620, -.074, .1380, .0570), (1, -.162, .2700, -.138, .1920, .0260)],
        neck=(.47, .37, .275), share=(.290, .372, .470),
        tail=dict(root=.024, tip=.034, shape=(.165, .170, .150), arch=.088, tent=True), tail_at=(-.128, 0, .232), tail_dir=(-.80, 0, .60),
        folded=dict([("from", .44), ("to", .93), ("upper", (.95, .62, .50, .46)), ("lower", (1.75, 1.95, 1.80, 1.45)), ("bulge", .09), ("leave", .55), ("tip", (-.168, .046, .222)), ("spread", (-.010, -.010, .046))]),
        comb=dict(thick=.0042, top=[(.163, .356), (.153, .384), (.145, .374), (.134, .401), (.126, .386), (.113, .404), (.106, .386), (.091, .396), (.080, .368)],
                  low=[(.160, .350), (.152, .354), (.145, .359), (.134, .365), (.126, .368), (.113, .370), (.106, .370), (.096, .366), (.086, .358)], wattle=(.139, .0095, .331, .036, .0105)),
        leg=walker, shoulder=(.050, .226), tilt=6,
        wing=dict(table=[(.038, .055, -.085), (.10, .072, -.105), (.17, .082, -.104), (.24, .070, -.098), (.30, .036, -.086), (.345, -.012, -.062)], half=.345, joints=(.045, .115, .190, .27), stations=(.038, .07, .105, .14, .175, .21, .25, .30, .345), z=0),
        clips=lambda leg, joints: [
            walk(dict(seconds=.84, keys=20, stance=.60, speed=.36, lift=.042, curl=55, ahead=-.008, drop=.012, bob=.0045, hold=.58, when=.42, neck=.105, poise=0, roll=3.0, yaw=3.5, wag=1.5), leg),
            peck(dict(seconds=4.6, lean=51, nose=76, touch=.004, **{"raise": .045}, beats=[(0, 0, "up", 0), (.2, 0, "up", 0), (.62, 1, "lift", 0), (.72, 1, "touch", 0), (.84, 1, "lift", 0), (.98, 1, "touch", 0), (1.12, 1, "lift", 0), (1.24, 1, "lift", 22), (1.55, 1, "lift", 22), (1.66, 1, "touch", 14), (1.78, 1, "lift", 14),
                (1.92, 1, "touch", 14), (2.06, 1, "lift", 0), (2.2, 1, "lift", 0), (2.62, 0, "up", 0), (2.95, 0, "up", 0), (3.05, 0, "up", 34), (3.6, 0, "up", 34), (3.7, 0, "up", -30), (4.3, 0, "up", -30), (4.4, 0, "up", 0), (4.6, 0, "up", 0)]), joints),
            flap(dict(seconds=3.2, rate=5.0, times=6, keys=8, tilt=6, stretch=30, shake=3.0, fan=10, duty=.50, up=58, down=36, fold=(24, 56, 60), reach=12, hand=(5, 26), tip=(0, 0), elbow=4, twist=(6, 4, 10, 0))),
            still(6.5, looks([(0, 0, 0, 2), (.7, 0, 40, 0), (1.5, 14, 30, 8), (2.1, 0, -10, -4), (2.9, 0, -52, 2), (3.8, -14, -34, 10), (4.5, 0, 8, 0), (5.4, 0, 0, 2)], .09),
                  neck=[(0, 0, 0, 0), (2.1, 0, 0, 0), (2.22, 0, 0, -9), (3.8, 0, 0, -9), (3.95, 0, 0, 4), (4.5, 0, 0, 4), (4.62, 0, 0, 0)], tail=[(0, 0, 0, 0), (4.6, 0, 0, 0), (4.7, 0, 0, 7), (4.9, 0, 0, 0)])])

# ---------- ハト（ドバト） ----------
def pigeon():
    def body(u, v):
        n = noise(u * 34, v * 22, 5)
        c = np.broadcast_to(rgb("8b939c"), (len(u), 3)); c = over(c, "a7adb3", smooth(.72, .84, u) * (1 - smooth(.30, .45, v)) * .8)              # 腰は淡い
        c = over(c, "4c5560", 1 - smooth(.29, .34, u))                                                                  # 頭は濃い灰
        neck = smooth(.27, .33, u) * (1 - smooth(.50, .58, u))
        c = over(c, "4b6a60", neck * .85); c = over(c, "6a5470", neck * smooth(.38, .46, u + .05 * n) * .8)                 # 首は緑から紫のつや
        c = over(c, "55636a", neck * smooth(.6, .9, n) * .4)
        c = over(c, "34383d", 1 - smooth(.095, .106, u)); c = over(c, "cfcfcb", spot(u, v, .098, .28, .020, .26) * .95)            # くちばしと白い鼻こぶ
        return eye(c, u, v, (.168, .41), .012, "b4632c", "77828b")
    def wing(t, c):
        b = over(np.broadcast_to(rgb("a3a9b0"), (len(t), 3)), "6d757e", smooth(.46, .66, t) * .8)
        for x in (.60, .82): b = over(b, "2d3035", spot(c, c, x, x, .055, .055) * (1 - smooth(.42, .50, t)) * .95)             # 2本の黒い帯
        return over(b, "4a5057", quills(t, c, .46, 9, 6) * .5)
    def under(t, c): return over(over(np.broadcast_to(rgb("c4c8cb"), (len(t), 3)), "8d949b", smooth(.5, .8, c) * .5), "5d646c", smooth(.80, .95, t) * .7)
    def fold(a, b):
        c = np.broadcast_to(rgb("a1a8af"), (len(a), 3))
        for x in (.47, .66): c = over(c, "2b2e33", spot(a, b, x + .10 * (b - .5), .62, .030, .50, .3) * .95)
        return over(over(c, "4f565e", smooth(.76, .84, a)), "8a9199", smooth(.8, 1, (a * 9 + .5 * (np.floor(b * 5) % 2)) % 1) * (1 - smooth(.38, .44, a)) * .5)
    def tail(r, c): return over(np.broadcast_to(rgb("7f8790"), (len(r), 3)), "303439", smooth(.72, .80, r) * .9)
    walker = dict(y=.021, hip=(-.012, .086), ankle=(-.034, .042), foot=(.004, .0055), thigh=.019, shin=.0031, toe=.027)
    return dict(ja="ハト", rough=.75, painters=dict(body=body, top=wing, under=under, fold=fold, tail=tail, tailunder=tail, leg=flat("9a5a54")),
        body=[(0, .1130, .1950, .1130, .1950, 0), (.05, .1045, .2015, .1035, .1940, .0022), (.10, .0920, .2055, .0930, .1910, .0046), (.17, .0800, .2165, .0865, .1840, .0110), (.24, .0640, .2195, .0785, .1760, .0142),
              (.32, .0475, .2080, .0735, .1590, .0162), (.37, .0370, .1930, .0735, .1400, .0215), (.42, .0250, .1790, .0745, .1190, .0300), (.48, .0060, .1660, .0710, .0960, .0390), (.56, -.0230, .1510, .0560, .0720, .0460),
              (.70, -.0720, .1240, .0020, .0520, .0440), (.85, -.1120, .1010, -.0560, .0580, .0290), (1, -.1390, .0850, -.1130, .0660, .0150)],
        neck=(.46, .37, .280), share=(.295, .372, .465),
        tail=dict(root=.014, tip=.030, shape=(.100, .099, .094), arch=.006), tail_at=(-.124, 0, .078), tail_dir=(-.94, 0, -.34),
        folded=dict([("from", .43), ("to", .97), ("upper", (.78, .44, .24, .18)), ("lower", (1.75, 1.95, 1.72, 1.2)), ("bulge", .09), ("leave", .56), ("tip", (-.200, .011, .0620)), ("spread", (.004, -.004, .014))]),
        leg=walker, shoulder=(.030, .150), tilt=30,
        wing=dict(table=[(.018, .038, -.052), (.07, .054, -.066), (.12, .070, -.064), (.155, .074, -.056), (.21, .062, -.050), (.27, .032, -.046), (.31, -.002, -.040), (.33, -.024, -.036)], half=.33, joints=(.024, .080, .155, .24), stations=(.018, .045, .075, .105, .135, .165, .20, .245, .29, .33), z=0),
        clips=lambda leg, joints: [
            walk(dict(seconds=.46, keys=20, stance=.60, speed=.34, lift=.017, curl=50, ahead=.003, drop=.0035, bob=.0022, hold=.60, when=.40, neck=.058, poise=0, roll=3.5, yaw=3.5, wag=1.2), leg),
            peck(dict(seconds=4.0, lean=36, nose=70, touch=.003, **{"raise": .024}, beats=[(0, 0, "up", 0), (.15, 0, "up", 0), (.48, 1, "lift", 0), (.56, 1, "touch", 0), (.66, 1, "lift", 0), (.78, 1, "touch", 0), (.88, 1, "lift", 0), (1.0, 1, "touch", 0), (1.12, 1, "lift", 18), (1.4, 1, "lift", 18), (1.5, 1, "touch", 12), (1.6, 1, "lift", 12),
                (1.72, 1, "touch", 12), (1.84, 1, "lift", 0), (2.2, 0, "up", 0), (2.6, 0, "up", 0), (2.68, 0, "up", 40), (3.1, 0, "up", 40), (3.18, 0, "up", -26), (3.7, 0, "up", -26), (3.78, 0, "up", 0), (4.0, 0, "up", 0)]), joints),
            flap(dict(seconds=2.8, rate=6.5, times=8, keys=8, tilt=30, stretch=14, shake=2.6, fan=20, duty=.50, up=66, down=34, fold=(24, 58, 64), reach=12, hand=(6, 28), tip=(0, 0), elbow=4, twist=(6, 4, 10, 0))),
            still(6, looks([(0, 0, 0, 2), (.6, 0, 36, 0), (1.3, 10, 58, 6), (2.0, 0, 4, -2), (2.8, 0, -48, 2), (3.7, -12, -24, 12), (4.4, 0, 0, 0), (5.2, 0, 0, 2)], .08),
                  neck=[(0, 0, 0, 0), (2.0, 0, 0, 0), (2.1, 0, 0, -10), (2.8, 0, 0, -10), (2.92, 0, 0, 0)], tail=[(0, 0, 0, 0), (4.4, 0, 0, 0), (4.5, 0, 0, 6), (4.7, 0, 0, 0)])])

GROUND = {"chicken": chicken, "pigeon": pigeon}

def make_ground(name):
    fresh(); k = GROUND[name](); skin = material(name, paint(k["painters"]), k["rough"]); shape = Body(k["body"]); w = Weave()
    shape.weave(w, lambda u: ramp(u, k["share"], ("p_head", "p_neck2", "p_neck", "p_body"), (.035, .035, .05)), .95)
    first = len(w.p); weave_folded(w, shape, k["folded"])
    for i in range(first, len(w.p)): w.w[i] = {"fold": 1.0}
    d = np.array(k["tail_dir"], float); d /= np.linalg.norm(d)
    weave_tail(w, k["tail"], {"p_tail": 1.0}, k["tail_at"], d, (d[2], 0, -d[0])); weave_walker(w, k["leg"])
    if "comb" in k: weave_comb(w, k["comb"])
    (x0, z0), a = k["shoulder"], radians(k["tilt"])
    seat = lambda p: (x0 + p[0] * cos(a) - p[2] * sin(a), p[1], z0 + p[0] * sin(a) + p[2] * cos(a))
    wing = dict(k["wing"], seat=seat, bones=("wing_{}1", "wing_{}1", "wing_{}2", "wing_{}3", "wing_{}3"))
    weave_wing(w, wing, 1); weave_wing(w, wing, -1)
    t = np.array(wing["table"], float); edge = pchip(t[:, 0], t[:, 1:]); j = wing["joints"]
    def joint(y, c): le, te = edge(y)[0]; return seat((mix(le, te, c), y, 0))
    at = [joint(j[0], .3), joint(j[1], .35), joint(j[2], .12)]
    leg = k["leg"]; hip = np.array([leg["hip"][0], 0, leg["hip"][1]]); n1, n2, h = (shape.centre(u) for u in k["neck"]); tip = np.array([k["body"][0][1], 0, k["body"][0][2]])
    bones = [("root", None, (0, 0, 0)), ("stand", "root", (0, 0, 0)), ("p_body", "stand", hip), ("p_neck", "p_body", n1), ("p_neck2", "p_neck", n2), ("p_head", "p_neck2", h), ("p_tail", "p_body", k["tail_at"]), ("fold", "p_body", (x0 - .03, 0, z0 - .02))]
    for s, sign in (("l", 1), ("r", -1)):
        for i, p in enumerate(at): bones.append((f"wing_{s}{i+1}", f"wing_{s}{i}" if i else "p_body", (p[0], sign * p[1], p[2])))
        for i, q in enumerate(("hip", "ankle", "foot")): bones.append((f"leg_{s}{i+1}", f"leg_{s}{i}" if i else "stand", (leg[q][0], sign * leg["y"], leg[q][1])))
    clips = k["clips"](leg, [p[[0, 2]] for p in (hip, n1, n2, h, tip)])
    armature(name, bones, clips, [(w.object(name + "_perch", skin), w)]); write(name)
    with open(os.path.join(ROOT, "raw", name + ".json"), "w") as f: json.dump({"speed": clips[0].speed}, f)
    log(name, "vertices", len(w.p), "bones", len(bones))
