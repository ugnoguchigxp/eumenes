"""イカとダイオウイカに共通の体。外套（縮む）、ひれ（波が走る）、頭と目、漏斗、腕8本、触腕2本。

体長1、外套の先が +X（泳ぐ向き）、腕は後ろへ流れる。1本ずつ長さ、曲がり、遅れを変えて、束がそろって動かないようにする。
"""
import math
from lib import *
from rig import *
from pieces import Sheet, round_piece

def squid(name, sheet, o):
    """o: 種類ごとの数（species の file を参照）。"""
    MANTLE, HEAD = pchip(o["mantle"]), pchip(o["head"])
    M, H0, H1, ROOT = o["collar"], o["head_from"], o["head_to"], o["arms_from"]
    skin_colour, pale, dark = (np.array(c, float) for c in o["colours"])
    R = Rig()
    R.bone("body", None, (0.5 - M * 0.72, 0, 0))
    R.bone("mantle1", "body", (0.5 - M * 0.38, 0, 0)); R.bone("mantle2", "body", (0.5 - M * 0.80, 0, 0))
    FIN = {}
    f0, f1, fout = o["fin"]
    FS = [f0 + (f1 - f0) * k for k in (0.2, 0.52, 0.84)]
    for side, sg in (("L", 1), ("R", -1)):
        FIN[side] = [R.bone(f"fin{side}{i + 1}", "body", (0.5 - s, sg * float(MANTLE(s)) * 0.8, 0)) for i, s in enumerate(FS)]
    R.bone("head", "body", (0.5 - H0 - 0.01, 0, 0))

    def spots(P, seed=3):
        """The skin's pigment: small dots over cloudy patches."""
        cloud = fbm(P * o["cloud"], seed, 3)
        dots = smooth(0.62, 0.80, vnoise(P * o["dots"], seed + 5))
        return cloud, dots
    def paint(P, belly=0.0):
        cloud, dots = spots(P)
        under = smooth(0.4, -0.8, P[:, 2] / np.maximum(np.hypot(P[:, 1], P[:, 2]), 1e-5))
        c = mix(skin_colour, pale, np.clip(0.25 + 0.45 * under + 0.35 * cloud + belly, 0, 1))
        return mix(c, dark, 0.55 * dots * (1 - 0.6 * under) + 0.10 * smooth(0.1, 0.5, cloud))
    skin_bumps = lambda P, u, v: 0.0012 * o["rough"] * fbm(P * o["cloud"] * 2.2, 9, 3)

    # ---- the mantle: a torpedo with an open, turned-in collar behind ----
    s_of = lambda u: np.interp(u, [0, 0.90, 0.955, 1.0], [0, M, M + 0.004, M - 0.03])
    r_of = lambda u: np.where(u <= 0.90, MANTLE(s_of(u)), np.interp(u, [0.90, 0.955, 1.0], [float(MANTLE(M)), float(MANTLE(M)) * 0.90, float(MANTLE(M)) * 0.70]))
    body = round_piece(lambda u: np.stack([0.5 - s_of(u), 0 * u, 0 * u], axis=1), lambda u: (r_of(u) * 1.05, r_of(u) * 0.95))
    # round_piece takes the ring's direction from the axis; the turned-in lip would flip it, so go straight.
    def mantle(u, v):
        a = 2 * np.pi * v; r = r_of(u)
        return np.stack([0.5 - s_of(u), np.cos(a) * r * 1.05, np.sin(a) * r * 0.95], axis=1)
    def mantle_w(P, u, v):
        s = 0.5 - P[:, 0]
        a, b = share(s, [0.0, M * 0.60], 0.5)
        k = smooth(0.02, M * 0.30, s)
        return {"body": 1 - k, "mantle1": a * k, "mantle2": b * k}
    rings = o["rings"]
    sheet.add(mantle, len(rings), o["round"], (0.0, 0.0, 0.5, 0.62), mantle_w,
              lambda P, u, v: mix(paint(P), dark * 0.5, smooth(0.93, 0.99, u)), skin_bumps, us=rings, far=([0, 0.14, 0.45, 0.90], 6))

    # ---- fins: thin rhombs that taper to a soft edge ----
    for side, sg in (("L", 1), ("R", -1)):
        def fin(u, v, sg=sg):
            w = np.clip(u, 0, 1)
            lead = f0 + (f1 - f0) * o["fin_lead"] * w ** o["fin_curve"][0]; trail = f1 - (f1 - f0) * o["fin_trail"] * w ** o["fin_curve"][1]
            ang = 2 * np.pi * v; c = (1 - np.cos(ang)) / 2
            s = lead + (trail - lead) * c
            root = MANTLE(np.clip(f0 + (f1 - f0) * (0.12 + 0.76 * c), 0, M)) * 0.62
            y = root + (fout - root) * w * (0.86 + 0.14 * np.sin(np.pi * c))
            z = 0.5 * o["fin_thick"] * (1 - 0.85 * w) * np.sin(ang)
            return np.stack([0.5 - s, sg * y, z], axis=1)
        def fin_w(P, u, v, side=side):
            s = 0.5 - P[:, 0]; k = smooth(0.05, 0.45, u)
            w = {n: x * k for n, x in zip(FIN[side], share(s, [0.0, (FS[0] + FS[1]) / 2, (FS[1] + FS[2]) / 2], 0.5))}
            w["body"] = 1 - k
            return w
        sheet.add(fin, o["fin_mesh"][0], o["fin_mesh"][1], (0.0, 0.64, 0.5, 0.86), fin_w,
                  lambda P, u, v: mix(paint(P), pale, 0.45 * smooth(0.55, 1.0, u)), lambda P, u, v: 0.0010 * np.sin(v * 2 * np.pi * 22) * u * (1 - u), far=(2, 4), paint=sg > 0)

    # ---- head, eyes, funnel ----
    head_s = lambda u: H0 + (H1 - H0) * u
    head = round_piece(lambda u: np.stack([0.5 - head_s(u), 0 * u, 0 * u], axis=1), lambda u: (HEAD(head_s(u)) * 1.12, HEAD(head_s(u)) * 0.95))
    sheet.add(head, 6, o["round"], (0.52, 0.0, 0.76, 0.40), "head", lambda P, u, v: paint(P), skin_bumps, far=(3, 6), cap=(False, True))
    er = o["eye"]; es = o["eye_at"]
    for sg in (1, -1):
        ey = float(HEAD(es)) * 1.12 - er * o["eye_sunk"]
        def eye(u, v, sg=sg):
            # A dome facing outward: u from the pupil's middle to the rim of the lid.
            a = u * np.pi * 0.62; b = 2 * np.pi * v
            return np.stack([0.5 - es + er * np.sin(a) * np.cos(b) * 1.05, sg * (ey + er * np.cos(a) * 0.85), er * 0.12 + er * np.sin(a) * np.sin(b) * 0.95], axis=1)
        def eye_c(P, u, v):
            c = mix(np.array([0.045, 0.05, 0.06]), np.array(o["iris"], float), smooth(0.40, 0.46, u))
            c = mix(c, np.array([0.03, 0.03, 0.035]), smooth(0.66, 0.70, u) * (1 - smooth(0.74, 0.78, u)))
            c = mix(c, paint(P), smooth(0.76, 0.82, u))
            glint = np.exp(-(((u - 0.24) / 0.07) ** 2) - ((v - 0.20) / 0.05) ** 2)
            return mix(c, np.array([0.80, 0.84, 0.86]), glint * 0.8)
        sheet.add(eye, 5, o["eye_round"], (0.78, 0.0, 1.0, 0.40), "head", eye_c, lambda P, u, v: er * 0.10 * np.exp(-((u - 0.80) / 0.05) ** 2), far=(2, 5), paint=sg > 0)
    fr = o["funnel"]
    funnel = round_piece(lambda u: np.stack([0.5 - (H0 - 0.012 + (H1 - H0) * 0.75 * u), 0 * u, -float(HEAD(H0)) * 0.80 - fr * 0.5 * u], axis=1), lambda u: fr * (1.0 - 0.45 * u))
    sheet.add(funnel, 3, 6, (0.52, 0.42, 0.64, 0.62), "head", lambda P, u, v: mix(paint(P, 0.3), dark * 0.4, smooth(0.86, 0.97, u)), far=None)

    # ---- arms and tentacles ----
    LIMBS = []
    def limb(label, angle, length, r0, r1, rings, bones, club=0.0, sway=0.0, far_rings=3, first=False, rect=(0.52, 0.64, 1.0, 0.86), splay=1.0):
        ring_r = o["crown"]
        ca, sa = math.cos(angle), math.sin(angle)
        out = np.array([0, ca, sa * 0.9]); turnw = np.array([0, -sa, ca])
        def line(u):
            # Each leaves the crown a little open, bows, and curls its tip its own way.
            spread = ring_r * (1 + 0.15 * u) + splay * length * (0.13 * u + 0.10 * np.sin(np.pi * u) - 0.05 * u ** 3)
            curl = length * (0.05 * np.sin(np.pi * 1.5 * u + sway) - 0.05 * math.sin(sway)) * u
            return np.stack([0.5 - ROOT - length * u, 0 * u, 0 * u], axis=1) + out * spread[:, None] + turnw * curl[:, None]
        radius = lambda u: (r0 + (r1 - r0) * u ** 0.75) + club * np.exp(-((u - 0.90) / 0.07) ** 2) * smooth(1.0, 0.985, u)
        tube = round_piece(line, radius, spin=angle, up=(0, -sa, ca))
        def paint_arm(P, u, v):
            c = paint(P)
            # The side that faces its neighbours carries the suckers, in two rows.
            inner = np.cos(2 * np.pi * (v - o["inner"]))
            c = mix(c, pale, 0.75 * smooth(0.35, 0.8, inner))
            n = o["suckers"]
            show = smooth(0.55, 0.8, inner) * (smooth(0.0, 0.05, u) if not club else smooth(0.78, 0.84, u))
            cell = np.hypot((u * n) % 1 - 0.5, (np.abs(((v - o["inner"] + 0.5) % 1) - 0.5) * 9.0 - 0.45))
            return mix(c, dark, show * smooth(0.12, 0.2, cell) * (1 - smooth(0.30, 0.40, cell)) * 0.8)
        joints = np.linspace(0, 1, bones + 1)
        names = R.chain(label, "head", line(joints[:-1]))
        def held(P, u, v):
            w = dict(zip(names, share(u, list(joints[:-1]), 0.5)))
            k = smooth(0.0, 0.10, u); w[names[0]] = w[names[0]] * k; w["head"] = 1 - k
            return w
        us = np.linspace(0, 1, rings) if not club else np.concatenate([np.linspace(0, 0.74, rings - 4), [0.82, 0.90, 0.96, 1.0]])
        sheet.add(tube, rings, o["arm_round"], rect, held, paint_arm, far=(far_rings, 3), paint=first, us=us)
        LIMBS.append(dict(names=names, joints=joints, angle=angle, length=length, out=out, turnw=turnw, tentacle=bool(club), sway=sway, line=line))
    for i in range(8):
        angle = (i + 0.5) / 8 * 2 * np.pi
        pair = [0, 1, 2, 3, 3, 2, 1, 0][(i + 2) % 8]
        limb(f"arm{i + 1}_", angle, o["arms"][pair] * (1 + 0.07 * math.sin(i * 2.4)), o["arm_r"][0], o["arm_r"][1], o["arm_mesh"], o["arm_bones"], sway=i * 1.9, first=i == 0, far_rings=o["arm_far"])
    for side, sg in (("L", 1), ("R", -1)):
        limb(f"tentacle{side}", 0.18 if sg > 0 else np.pi - 0.18, o["tentacle"], o["tentacle_r"][0], o["tentacle_r"][1], o["tentacle_mesh"], o["tentacle_bones"],
             club=o["club"], sway=0.6 + sg, first=sg > 0, rect=(0.52, 0.88, 1.0, 1.0), splay=0.55, far_rings=o["arm_far"])

    # ---- motion ----
    def jet(c):
        """How far the mantle is squeezed at c (0..1 of a beat): quickly in, slowly out."""
        c = c % 1.0
        return float(smooth(0.0, 0.20, c) * (1 - smooth(0.22, 0.80, c)))
    def swimming(power, wave, idle):
        def pose(t):
            c = t / (2 * math.pi); q = jet(c)
            out = {"mantle1": Pose(scale=(1 + 0.030 * power * q, 1 - 0.13 * power * q, 1 - 0.13 * power * q)),
                   "mantle2": Pose(scale=(1.0, 1 - 0.24 * power * q, 1 - 0.24 * power * q)),
                   "body": Pose(rot=turn("y", 0.018 * math.sin(t)), loc=(0.030 * power * math.sin(t - 0.9), 0, 0.006 * math.sin(t + 1.0))),
                   "head": Pose(rot=turn("y", -0.03 * math.sin(t - 0.8)), loc=(0.010 * power * q, 0, 0))}
            for side, sg in (("L", 1), ("R", -1)):
                for i, n in enumerate(FIN[side]):
                    # A wave runs back along each fin; at the jet they fold down against the body.
                    a = wave * math.sin(2 * t - 1.9 * i) * (1 - 0.7 * power * q) - 0.55 * power * q
                    out[n] = Pose(rot=turn("x", sg * a) @ turn("y", 0.25 * wave * math.cos(2 * t - 1.9 * i)))
            for k in LIMBS:
                n = len(k["names"]); ax_out = np.cross(k["out"], [1, 0, 0]); ax_out = ax_out / np.linalg.norm(ax_out)
                ax_side = np.cross(k["turnw"], [1, 0, 0]); ax_side = ax_side / np.linalg.norm(ax_side)
                for i, b in enumerate(k["names"]):
                    late = jet(c - 0.10 - 0.13 * i)          # the pull reaches the tip last
                    share_ = 1.0 / n
                    # A turn about ax_out by +a moves the trailing tip outward.
                    opening = (0.34 if not k["tentacle"] else 0.10) * share_ * (1 - 2.0 * power * late) * (1.0 + 0.5 * i)
                    ripple = idle * share_ * (0.45 + 0.35 * i) * math.sin(t - 1.15 * i + k["sway"])
                    side_ = idle * share_ * (0.40 + 0.40 * i) * math.sin(t - 1.05 * i + k["sway"] * 2.3 + 0.7)
                    rot = turn(ax_out, opening + ripple) @ turn(ax_side, side_)
                    out[b] = Pose(rot=rot)
            return out
        return pose
    return R, swimming
