"""クダクラゲ。bun make.ts siphonophore

体長1、浮き袋が +X（進む向き）。透ける頂点の色だけで描く。前の方に口の開いた泳鐘が左右交互に並び、
後ろは長い幹の節ごとに、葉のような保護葉、赤みのある栄養体、側枝を持つ細い触手。
頂点の数 _ALONG：泳鐘は頂0〜口の縁1、幹は前0〜後ろ1、触手は付け根0〜先1。
_PART：4 触手、5 泳鐘、6 幹と浮き袋、7 保護葉と栄養体。
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from lib import *
from rig import *
from pieces import Sheet, round_piece

fresh(".")
sheet = Sheet(None, rough=0.35, double=True, blend=True)
TAU = 2 * math.pi

def rgba(colour, alpha):
    """colour (3,) or (n, 3) with alpha (n,) -> (n, 4), in steps so the file packs smaller."""
    alpha = np.round(np.asarray(alpha, float) * 32) / 32
    colour = np.round(np.asarray(colour, float) * 32) / 32
    return np.concatenate([np.broadcast_to(colour, (len(alpha), 3)), alpha[:, None]], axis=1)

def two(a, b, t):
    """Colour a to b by t (one number per point)."""
    a, b = np.array(a, float), np.array(b, float)
    return a + (b - a) * np.asarray(t, float)[:, None]

def part(number, along):
    return {"_ALONG": lambda P, u, v: np.round(np.clip(along(P, u, v), 0, 1) * 15) / 15, "_PART": number}
by_u = lambda P, u, v: u

# ---------------- the stem: one long thread, gently bent ----------------
X0, LENGTH = 0.462, 0.960

def stem(s):
    s = np.asarray(s, float)
    x = X0 - LENGTH * s
    y = 0.030 * np.sin(TAU * 0.95 * s) * smooth(0.05, 0.4, s)
    z = 0.050 * np.sin(TAU * 0.78 * s + 0.35) - 0.017
    return np.stack([x, y, z], axis=1)

def at(s):
    return stem(np.array([s]))[0]

JOINTS = [0.0, 0.19, 0.37, 0.51, 0.65, 0.79, 0.90, 1.0]          # where each bone of the stem begins, and the end
R = Rig()
R.bone("body", None, at(JOINTS[0]))
CHAIN = ["body"] + R.chain("stem", "body", [at(s) for s in JOINTS[1:-1]])

def on_stem(s):
    return dict(zip(CHAIN, share(s, JOINTS[:-1], 0.5)))
stem_s = lambda x: np.clip((X0 - x) / LENGTH, 0, 1)

stem_surface = round_piece(stem, lambda u: 0.0072 - 0.0047 * np.asarray(u, float))
sheet.add(stem_surface, 21, 3, None, lambda P, u, v: on_stem(u),
          lambda P, u, v: rgba(two([0.90, 0.74, 0.66], [0.80, 0.62, 0.62], u), 0.82 - 0.3 * u),
          far=(7, 3), data=part(6, by_u))

# ---------------- the float at the front ----------------
def float_surface(u, v):
    u = np.asarray(u, float); a = TAU * np.asarray(v, float)
    x = 0.502 - 0.052 * u
    r = np.interp(u, [0, 0.16, 0.42, 0.70, 1.0], [0.0, 0.0125, 0.0200, 0.0150, 0.0060])
    c = at(0.0)
    return np.stack([x, c[1] + np.cos(a) * r, c[2] + np.sin(a) * r], axis=1)
sheet.add(float_surface, 5, 7, None, "body",
          lambda P, u, v: rgba(two([0.74, 0.38, 0.34], [0.92, 0.82, 0.76], smooth(0.12, 0.42, u)), 0.90 - 0.34 * smooth(0.2, 0.7, u)),
          far=(3, 4), data=part(6, lambda P, u, v: 0 * u))

# ---------------- the swimming bells: two rows, turn and turn about, the young ones small ----------------
BELL_S = [0.050, 0.088, 0.128, 0.170, 0.213, 0.256, 0.299, 0.342]
PULSE = [R.bone(f"bell{g + 1}", CHAIN[0] if g < 2 else CHAIN[1], (at((BELL_S[2 * g] + BELL_S[2 * g + 1]) / 2)[0] - 0.035,
                0, at((BELL_S[2 * g] + BELL_S[2 * g + 1]) / 2)[2] + 0.004)) for g in range(4)]
for i, s in enumerate(BELL_S):
    side = 1 if i % 2 == 0 else -1
    size = [0.52, 0.64, 0.78, 0.88, 0.96, 1.0, 1.02, 0.98][i]
    base = at(s) + np.array([0.0, side * 0.006, 0.009 if side > 0 else -0.006])
    axis = unit([-0.60, 0.76 * side, 0.28 if side > 0 else -0.12])                 # outwards and astern: the mouth opens that way
    a1 = unit(np.cross([0, 0, 1], axis)); a2 = np.cross(axis, a1)
    L, W = 0.098 * size, 0.041 * size
    def bell(u, v, base=base, axis=axis, a1=a1, a2=a2, L=L, W=W):
        u = np.asarray(u, float); b = TAU * np.asarray(v, float)
        r = W * np.interp(u, [0, 0.16, 0.42, 0.72, 0.90, 1.0], [0.0, 0.60, 0.92, 1.0, 0.90, 0.76])
        ridge = 1 + 0.07 * np.cos(4 * b) * np.sin(np.pi * u)          # the faint ridges of the glass
        return base + axis * (L * u)[:, None] + a1 * (np.cos(b) * r * ridge)[:, None] + a2 * (np.sin(b) * r * ridge * 0.86)[:, None]
    def sac(u, v, base=base, axis=axis, a1=a1, a2=a2, L=L, W=W):
        u = np.asarray(u, float); b = TAU * np.asarray(v, float)
        r = W * np.interp(u, [0, 0.5, 1.0], [0.0, 0.60, 0.46])
        return base + axis * (L * (0.24 + 0.66 * u))[:, None] + a1 * (np.cos(b) * r)[:, None] + a2 * (np.sin(b) * r * 0.86)[:, None]
    g = i // 2
    stem_bone = CHAIN[0] if s < 0.19 else CHAIN[1]
    def held(P, u, v, g=g, stem_bone=stem_bone):
        k = smooth(0.02, 0.30, u)
        return {PULSE[g]: k, stem_bone: 1 - k}
    sheet.add(sac, 3, 6, None, held, lambda P, u, v: rgba(two([0.84, 0.60, 0.62], [0.90, 0.80, 0.82], u), 0.46 - 0.22 * u),
              us=[0, 0.5, 1.0], flip=True, far=None, data=part(5, by_u))
    sheet.add(bell, 5, 8, None, held,
              lambda P, u, v: rgba(two([0.90, 0.72, 0.66], [0.72, 0.80, 0.90], smooth(0.0, 0.18, u)) + 0.18 * smooth(0.7, 1.0, u)[:, None] * np.array([1.0, 0.83, 0.33]),
                                   0.72 - 0.54 * smooth(0.0, 0.5, u) + 0.56 * smooth(0.85, 1.0, u)),          # joined to the stem at its crown
              us=[0, 0.18, 0.46, 0.80, 1.0], far=([0, 0.45, 1.0], 5), data=part(5, by_u))

# ---------------- the groups along the back part of the stem ----------------
NODES = [0.420, 0.487, 0.553, 0.620, 0.688, 0.755, 0.823, 0.892, 0.962]
SWAY = []
for k in range(5):
    mid = (NODES[2 * k] + NODES[min(2 * k + 1, len(NODES) - 1)]) / 2
    parent = CHAIN[max(i for i in range(len(CHAIN)) if JOINTS[i] <= mid)]
    SWAY.append(R.bone(f"sway{k + 1}", parent, at(mid)))

rng = np.random.default_rng(11)
for n, s in enumerate(NODES):
    node = at(s)
    side = 1 if n % 2 == 0 else -1
    fade = 1 - 0.34 * smooth(0.6, 1.0, s)                    # the oldest groups thin out towards the end
    stem_hold = lambda P, u, v, s=s: on_stem(np.full(len(P), s))

    # bracts: two clear leaves arching over the group
    for j, sg in enumerate((side, -side)):
        length = (0.096 if j == 0 else 0.072) * fade
        out = unit([-0.62, 0.66 * sg, 0.44 if j == 0 else 0.12])
        across = unit(np.cross(out, [0, 0, 1])); lift = np.cross(across, out)
        if lift[2] < 0:
            lift = -lift
        def leaf(u, v, node=node, out=out, across=across, lift=lift, length=length):
            u = np.asarray(u, float); e = (np.asarray(v, float) - 0.5) * 2
            w = 0.27 * length * np.sin(np.pi * np.clip(u, 0, 1)) ** 0.7
            mid = node + out * (length * u)[:, None] + lift * (0.22 * length * np.sin(np.pi * u))[:, None]
            return mid + across * (e * w)[:, None] - lift * (np.abs(e) * w * 0.55)[:, None]
        sheet.add(leaf, 4, 3, None, stem_hold,
                  lambda P, u, v: rgba(two([0.74, 0.86, 0.86], [0.88, 0.94, 0.94], np.abs(v - 0.5) * 2), 0.22 + 0.22 * np.abs(v - 0.5) * 2 + 0.16 * smooth(0.8, 1.0, u)),
                  closed=False, us=[0, 0.28, 0.60, 1.0], far=(3, 3) if j == 0 and n % 2 == 0 else None, data=part(7, by_u))

    # the feeding polyp: a small flask hanging from the node
    plen = (0.040 + rng.uniform(-0.006, 0.010)) * fade
    tilt = unit([rng.uniform(-0.55, -0.15), side * rng.uniform(0.15, 0.5), -1.0])
    def polyp_axis(u, node=node, tilt=tilt, plen=plen):
        u = np.asarray(u, float)
        return node + tilt * (plen * u)[:, None] + np.array([-0.012, 0, 0]) * (u ** 2)[:, None]
    polyp = round_piece(polyp_axis, lambda u: fade * np.interp(u, [0, 0.55, 1.0], [0.0028, 0.0095, 0.0]), up=(0, 1, 0))
    sheet.add(polyp, 3, 4, None, stem_hold,
              lambda P, u, v: rgba(two([0.92, 0.70, 0.60], [0.76, 0.36, 0.32], smooth(0.1, 0.7, u)), 0.80 + 0.1 * u),
              us=[0, 0.55, 1.0], far=None, data=part(7, by_u))

    # the fishing line, with its little side threads
    tlen = (rng.uniform(0.17, 0.27)) * fade
    ph = rng.uniform(0, TAU)
    def line_path(u, node=node, tlen=tlen, ph=ph, side=side):
        u = np.asarray(u, float)
        x = node[0] - tlen * (0.20 * u + 0.62 * u * u) + 0.008 * np.sin(7.0 * u + ph) * u
        y = node[1] + side * 0.030 * u + 0.016 * np.sin(8.5 * u + ph * 1.7) * u
        z = node[2] - tlen * (1.04 * u - 0.30 * u * u)
        return np.stack([x, y, z], axis=1)
    def line_surface(u, v, path=line_path, ph=ph):
        u = np.asarray(u, float); tw = 3.0 * u + ph
        w = 0.0088 - 0.0052 * u
        across = np.stack([np.cos(tw), np.sin(tw), 0 * u], axis=1)
        return path(u) + across * ((np.asarray(v, float) - 0.5) * w)[:, None]
    bone = SWAY[n // 2]
    def swung(P, u, v, s=s, bone=bone):
        k = smooth(0.0, 0.55, u)
        w = {name: x * (1 - k) for name, x in on_stem(np.full(len(P), s)).items()}
        w[bone] = k
        return w
    sheet.add(line_surface, 8, 2, None, swung,
              lambda P, u, v: rgba(two([0.96, 0.82, 0.74], [0.86, 0.72, 0.74], u), 0.94 - 0.36 * u),
              closed=False, far=(3, 2) if n % 2 == 0 else None, data=part(4, by_u))
    for j, uu in enumerate((0.34, 0.66)):
        root = line_path(np.array([uu]))[0]
        d = unit([-0.55, (1 if j == 0 else -1) * side * 0.75, -0.42])
        def thread(u, v, root=root, d=d):
            u = np.asarray(u, float)
            p = root + d * (0.030 * u)[:, None] + np.array([0, 0, -0.010]) * (u ** 2)[:, None]
            p = p + np.array([0.7, 0, 0.7]) * ((np.asarray(v, float) - 0.5) * (0.0030 + 0.0055 * smooth(0.6, 1.0, u)))[:, None]
            return p
        def with_line(P, u, v, uu=uu, held=swung):
            return held(P, np.full(len(P), uu), v)
        sheet.add(thread, 2, 2, None, with_line,
                  lambda P, u, v: rgba(two([0.90, 0.78, 0.74], [0.80, 0.42, 0.34], u), 0.55 + 0.35 * u),
                  closed=False, far=None, data=part(4, lambda P, u, v, uu=uu: np.full(len(P), uu)))

# ---------------- motion: the bells beat one after another, a long wave runs down the stem ----------------
def beat(c):
    c = c % 1.0
    return float(smooth(0.0, 0.24, c) * (1 - smooth(0.24, 0.78, c)))

def swimming(t):
    c = t / TAU
    def aim(axis):
        rest = stem(np.array(JOINTS)); out = rest.copy()
        for i, s in enumerate(JOINTS):
            amp = 0.006 + 0.050 * s ** 1.3
            if axis == "y":
                out[i, 2] += amp * math.sin(t - 5.2 * s)
            else:
                out[i, 1] += 0.75 * amp * math.sin(t - 5.2 * s + 1.6)
        return rest, out
    up = follow(*aim("y"), "y"); across = follow(*aim("z"), "z")
    nudge = sum(beat(2 * c - 0.16 * g) for g in range(4)) / 4
    out = {"body": Pose(rot=up[0] @ across[0], loc=(0.012 * nudge - 0.004, 0, 0.006 * math.sin(t)))}
    for name, a, b in zip(CHAIN[1:], up[1:], across[1:]):
        out[name] = Pose(rot=a @ b)
    for g, name in enumerate(PULSE):
        q = beat(2 * c - 0.16 * g)
        out[name] = Pose(scale=(1 - 0.28 * q, 1 + 0.10 * q, 1 - 0.32 * q))
    for k, name in enumerate(SWAY):
        ph = t - 1.25 * k - 1.1
        out[name] = Pose(rot=turn("y", 0.26 * math.sin(ph) + 0.07 * math.sin(2 * ph + 0.8)) @ turn("x", 0.24 * math.sin(ph + 2.0)))
    return out

sheet.finish("siphonophore", R, [Clip("swim", 5.0, 12, swimming)], shade=0)
