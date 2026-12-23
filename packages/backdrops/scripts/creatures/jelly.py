"""クラゲ。bun make.ts jelly

体長1、傘の頂が +X（泳ぐ向き）、触手の先が -0.5。透ける頂点の色だけで描く。
傘は外と内の2枚と波形のひだ、内側に四つ葉の生殖腺、下にひだのある口腕4本と細い触手12本。
頂点の数 _ALONG：傘は頂0〜縁1、腕と触手は付け根0〜先1。
_PART：0 傘の外側、1 傘の内側、2 縁のひだ、3 口腕、4 触手、8 生殖腺。
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib import *
from rig import *
from pieces import Sheet

fresh(".")
sheet = Sheet(None, rough=0.35, double=True, blend=True)
TAU = 2 * math.pi

def rgba(colour, alpha):
    """colour (3,) or (n, 3) with alpha (n,) -> (n, 4)."""
    alpha = np.round(np.asarray(alpha, float) * 32) / 32          # in steps, so the file packs smaller
    colour = np.round(np.asarray(colour, float) * 32) / 32
    return np.concatenate([np.broadcast_to(np.asarray(colour, float), (len(alpha), 3)), alpha[:, None]], axis=1)

def part(number, along=lambda P, u, v: u):
    return {"_ALONG": lambda P, u, v: np.round(np.clip(along(P, u, v), 0, 1) * 15) / 15, "_PART": number}

def ring(x, r, v):
    a = TAU * np.asarray(v, float)
    return np.stack([x, np.cos(a) * r, np.sin(a) * r], axis=1)

# ---------------- the bell ----------------
RIM_X, RIM_R = 0.345, 0.192
OUT_R = pchip([(0, 0.0), (0.16, 0.060), (0.34, 0.112), (0.55, 0.160), (0.75, 0.190), (0.90, 0.200), (1.0, RIM_R)])
OUT_X = pchip([(0, 0.500), (0.16, 0.496), (0.34, 0.482), (0.55, 0.452), (0.75, 0.412), (0.90, 0.374), (1.0, RIM_X)])
IN_R = pchip([(0, 0.0), (0.30, 0.080), (0.60, 0.146), (0.85, 0.182), (1.0, RIM_R)])
IN_X = pchip([(0, 0.452), (0.30, 0.445), (0.60, 0.417), (0.85, 0.375), (1.0, RIM_X)])

BELL_PIVOT = 0.425
R = Rig()
R.bone("body", None, (0.36, 0, 0))
R.bone("bell", "body", (BELL_PIVOT, 0, 0))     # the upper flank: squeezes a little
R.bone("rim", "body", (BELL_PIVOT, 0, 0))      # the margin: snaps in and opens slowly
R.bone("skirt", "body", (0.12, 0, 0))          # spreads and gathers what trails below, late
ARM_X = [0.43, 0.20, -0.02]
ARMS = [R.chain("armA", "body", [(x, 0, 0) for x in ARM_X[:2]]), R.chain("armB", "body", [(x, 0, 0) for x in ARM_X[:2]])]
TENT_X = [0.345, 0.08, -0.19]
TENT = [R.chain(f"t{g}_", "body", [(x, 0, 0) for x in TENT_X]) for g in range(3)]

def bell_weights(u):
    a, b, c = share(u, [0.0, 0.34, 0.76], 0.5)
    return {"body": a, "bell": b, "rim": c}

def outer(u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    return ring(OUT_X(u), OUT_R(u) * (1 + 0.012 * np.cos(TAU * 8 * v) * smooth(0.4, 0.9, u)), v)

def canal(v):
    """1 on the eight radial canals."""
    return smooth(0.55, 0.95, np.cos(TAU * 8 * np.asarray(v, float)))

def outer_colour(P, u, v):
    k = canal(v) * smooth(0.12, 0.45, u)
    c = np.array([0.72, 0.80, 0.87]) + (np.array([0.82, 0.68, 0.78]) - np.array([0.72, 0.80, 0.87])) * k[:, None]
    return rgba(c, 0.34 - 0.14 * smooth(0.1, 0.8, u) + 0.20 * k + 0.11 * smooth(0.82, 1.0, u))
sheet.add(outer, 6, 24, None, lambda P, u, v: bell_weights(u), outer_colour, us=[0, 0.22, 0.44, 0.66, 0.84, 1.0],
          far=([0, 0.45, 0.80, 1.0], 8), data=part(0))

def inner(u, v):
    return ring(IN_X(np.asarray(u, float)), IN_R(np.asarray(u, float)), v)
sheet.add(inner, 4, 24, None, lambda P, u, v: bell_weights(u),
          lambda P, u, v: rgba([0.66, 0.70, 0.84], 0.20 - 0.11 * smooth(0.2, 0.9, u)),
          us=[0, 0.36, 0.70, 1.0], flip=True, far=([0, 0.6, 1.0], 8), data=part(1))

def frill(u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    wave = np.cos(TAU * 12 * v)
    x = RIM_X - u * (0.032 + 0.015 * wave)
    r = RIM_R - u * 0.012 + 0.009 * wave * np.sin(np.pi * np.clip(u * 0.8, 0, 1))
    return ring(x, r, v)
sheet.add(frill, 2, 24, None, "rim",
          lambda P, u, v: rgba([0.88, 0.82, 0.88], 0.52 - 0.22 * u), far=None, data=part(2, lambda P, u, v: np.ones(len(P))))

# ---------------- the four-leaf gonads ----------------
for k in range(4):
    a0 = TAU * (k + 0.5) / 4
    def gonad(u, v, a0=a0):
        u = np.asarray(u, float); b = TAU * np.asarray(v, float)
        th = a0 + (u - 0.5) * math.radians(285)            # a horseshoe open towards the middle
        cy = 0.062 * math.cos(a0) + 0.038 * np.cos(th); cz = 0.062 * math.sin(a0) + 0.038 * np.sin(th)
        x = 0.446 - 1.1 * (cy ** 2 + cz ** 2)
        thick = 0.0125 * np.sin(np.pi * np.clip(u * 0.86 + 0.07, 0, 1)) ** 0.7
        return np.stack([x + thick * np.sin(b) * 0.9, cy + thick * np.cos(b) * np.cos(th), cz + thick * np.cos(b) * np.sin(th)], axis=1)
    sheet.add(gonad, 6, 3, None, lambda P, u, v: {"body": np.full(len(P), 0.55), "bell": np.full(len(P), 0.45)},
              lambda P, u, v: rgba([0.76, 0.47, 0.64], 0.74 - 0.10 * np.cos(np.pi * u * 6)),
              far=(3, 3), data=part(8, lambda P, u, v: np.clip(np.hypot(P[:, 1], P[:, 2]) / RIM_R, 0, 1)))

# ---------------- the frilled oral arms ----------------
for k in range(4):
    a = TAU * k / 4
    length = [0.56, 0.50, 0.60, 0.47][k]
    def arm(u, v, a=a, length=length, k=k):
        u = np.asarray(u, float); v = np.asarray(v, float)
        turn_ = a + 0.90 * np.sin(2.6 * u + k) * u                 # each winds its own way
        r = 0.016 + 0.052 * np.sin(np.pi * np.clip(u * 0.78, 0, 1)) + 0.016 * u * np.sin(5.0 * u + k * 2.1)
        mid = np.stack([0.440 - length * u, np.cos(turn_) * r, np.sin(turn_) * r], axis=1)
        side = np.stack([0 * u, -np.sin(turn_), np.cos(turn_)], axis=1)
        out = np.stack([0 * u, np.cos(turn_), np.sin(turn_)], axis=1)
        width = 0.038 * np.sin(np.pi * np.clip(u * 0.82 + 0.10, 0, 1)) * (1 - 0.35 * u)
        e = (v - 0.5) * 2                                          # -1 one edge, 0 the rib, +1 the other
        ruffle = np.sin(u * 19 + e * 1.3 + k) * np.abs(e)
        p = mid + side * (e * width * (1 + 0.28 * np.sin(u * 17 + k + e)))[:, None]
        p = p + out * (ruffle * width * 0.55 + np.abs(e) * width * 0.35)[:, None]
        p[:, 0] += ruffle * 0.007
        return p
    def arm_weights(P, u, v, k=k):
        chain = ARMS[k % 2]
        w = dict(zip(chain, share(u, [0.0, 0.46], 0.5)))
        hold = smooth(0.0, 0.30, u)
        w = {n: x * hold for n, x in w.items()}
        w["body"] = 1 - hold
        return w
    def arm_colour(P, u, v):
        rib = 1 - np.abs(v - 0.5) * 2
        c = np.array([0.90, 0.80, 0.82]) + (np.array([0.80, 0.60, 0.70]) - np.array([0.90, 0.80, 0.82])) * rib[:, None]
        return rgba(c, (0.40 + 0.30 * rib) * (1 - 0.45 * smooth(0.6, 1.0, u)))
    sheet.add(arm, 12, 3, None, arm_weights, arm_colour, closed=False, far=(4, 2), data=part(3))

# ---------------- the tentacles ----------------
rng = np.random.default_rng(7)
N = 12
for i in range(N):
    a = TAU * (i + 0.25) / N
    length = 0.345 + 0.5 - rng.uniform(0.0, 0.13) if i % 4 else 0.845
    ph, ph2, curl = rng.uniform(0, TAU), rng.uniform(0, TAU), rng.uniform(0.6, 1.2)
    def tentacle(u, v, a=a, length=length, ph=ph, ph2=ph2, curl=curl):
        u = np.asarray(u, float); v = np.asarray(v, float)
        turn_ = a + 0.20 * curl * np.sin(5.5 * u + ph) * u
        r = RIM_R * 0.97 - 0.045 * np.sin(np.pi * np.clip(u * 1.1, 0, 1)) * curl + 0.050 * u * u + 0.028 * u * np.sin(10.0 * u + ph2)
        mid = np.stack([RIM_X - 0.004 - length * u, np.cos(turn_) * r, np.sin(turn_) * r], axis=1)
        tw = 2.8 * u + ph
        side = np.stack([0 * u, -np.sin(turn_) * np.cos(tw) + np.cos(turn_) * np.sin(tw), np.cos(turn_) * np.cos(tw) + np.sin(turn_) * np.sin(tw)], axis=1)
        width = 0.0085 - 0.0062 * u ** 0.7
        return mid + side * ((v - 0.5) * width)[:, None]
    group = i % 3
    shift = (0.0, 0.08, -0.07, 0.04)[i % 4]
    def held(P, u, v, group=group, shift=shift):
        chain = TENT[group]
        root = 1 - smooth(0.0, 0.36, u)                  # the roots go with the margin
        spread = 0.60 * np.exp(-(((u - 0.44 - shift) / 0.22) ** 2)) * (1 - root)
        rest = 1 - root - spread
        w = {n: x * rest for n, x in zip(chain, share(u, [0.0, 0.30 + shift, 0.62 + shift], 0.5))}
        w["rim"] = root
        w["skirt"] = spread
        return w
    def thread(P, u, v):
        c = np.array([0.90, 0.78, 0.76]) + (np.array([0.78, 0.66, 0.74]) - np.array([0.90, 0.78, 0.76])) * smooth(0.0, 0.8, u)[:, None]
        return rgba(c, 0.82 - 0.42 * smooth(0.3, 1.0, u))
    sheet.add(tentacle, 11, 2, None, held, thread, closed=False, us=[0, 0.07, 0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.77, 0.88, 1.0],
              far=(4, 2) if i % 2 == 0 else None, data=part(4))

# ---------------- motion: a quick squeeze, a slow opening, and everything below late ----------------
def beat(c):
    c = c % 1.0
    return float(smooth(0.0, 0.27, c) * (1 - smooth(0.29, 0.90, c)))

def swimming(t):
    c = t / TAU
    q = beat(c); late = beat(c - 0.07)
    out = {"body": Pose(loc=(0.030 * beat(c - 0.14) - 0.012, 0, 0)),
           "bell": Pose(scale=(1.0 + 0.24 * q, 1.0 - 0.19 * q, 1.0 - 0.19 * q)),
           "rim": Pose(scale=(1.0 + 0.60 * late, 1.0 - 0.40 * late, 1.0 - 0.40 * late)),
           "skirt": Pose(scale=(1.0 + 0.05 * beat(c - 0.25), 1.0 - 0.24 * beat(c - 0.24) + 0.13 * beat(c - 0.62),
                                1.0 - 0.24 * beat(c - 0.24) + 0.13 * beat(c - 0.62)))}
    for g, chain in enumerate(ARMS):
        for i, n in enumerate(chain):
            ph = t - 1.5 * i + g * 2.2
            out[n] = Pose(rot=turn("y", (0.05 + 0.08 * i) * math.sin(ph)) @ turn("z", (0.05 + 0.08 * i) * math.sin(ph + 1.7)))
    for g, chain in enumerate(TENT):
        for i, n in enumerate(chain):
            ph = t - 1.7 * i + g * TAU / 3
            amp = (0.035, 0.085, 0.135)[i]
            tug = (0.0, -0.05, -0.04)[i] * (beat(c - 0.2 - 0.13 * i) - 0.4)
            ay = amp * math.sin(ph) + tug * math.sin(g * TAU / 3)
            az = amp * math.sin(ph + 1.9) + tug * math.cos(g * TAU / 3)
            out[n] = Pose(rot=turn("y", ay) @ turn("z", az))
    return out

sheet.finish("jelly", R, [Clip("swim", 2.6, 12, swimming)], shade=0)
