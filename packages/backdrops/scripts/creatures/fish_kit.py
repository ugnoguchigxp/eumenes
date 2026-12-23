"""群れの魚に共通の体。輪郭（背・腹・幅）から筒を編み、ひれは厚みのない板。左右は同じ絵を使う。骨は5本以内。"""
import math
from lib import *
from rig import *
from pieces import Sheet

def fish(name, o, sheet=None):
    fresh(".")
    back, belly, wide = pchip(o["back"]), pchip(o["belly"]), pchip(o["wide"])
    end = o["wide"][-1][0]
    s = sheet or Sheet(o.get("picture", (128, 128)), rough=o.get("rough", 0.38), normal=False, double=True, glow="glow" in o)
    X = lambda t: 0.5 - np.asarray(t, float)
    # ---- bones: the front half stiff, the rest a chain to the tail ----
    R = Rig()
    J = o["joints"]                                   # where the chain bends, head to tail
    R.bone("body", None, (float(X(J[0])), 0, 0))
    chain = ["body"] + R.chain("tail", "body", [(float(X(j)), 0, 0) for j in J[1:]])
    def spine(P):
        return dict(zip(chain, share(0.5 - P[:, 0], [0.0] + J[1:], 0.5)))
    held = lambda P, u, v: spine(P)
    # ---- body ----
    def body(u, v):
        t = u * end; a = 2 * np.pi * v                # v 0 the back, 0.5 the belly
        up = np.cos(a); side = np.sin(a)
        h = np.where(up >= 0, back(t), belly(t))
        w = wide(t) * np.sign(side) * np.abs(side) ** o.get("square", 0.9)
        return np.stack([X(t), w, up * h], axis=1)
    ex, ey, er = o["eye"]
    def body_colour(P, u, v):
        t = u * end; high = np.where(P[:, 2] >= 0, P[:, 2] / np.maximum(back(t), 1e-4), P[:, 2] / np.maximum(belly(t), 1e-4))   # 1 back .. -1 belly
        c = o["skin"](P, t, high)
        gill = np.exp(-((t - o["gill"] - 0.028 * (1 - high ** 2)) / 0.006) ** 2) * (np.abs(high) < 0.75)
        c = c * (1 - 0.30 * gill)[:, None]
        mouth = np.exp(-((P[:, 2] - o["mouth"][1] + (t * 0.35)) / 0.005) ** 2) * (t < o["mouth"][0])
        c = c * (1 - 0.55 * mouth)[:, None]
        r = np.hypot(t - ex, P[:, 2] - ey) / er
        c = mix(c, np.array(o.get("iris", (0.70, 0.68, 0.58)), float), 1 - smooth(0.92, 1.05, r))
        c = mix(c, np.array([0.045, 0.05, 0.06]), 1 - smooth(0.60, 0.72, r))
        return mix(c, np.array([0.82, 0.86, 0.88]), np.exp(-(((t - ex + er * 0.22) / (er * 0.22)) ** 2) - ((P[:, 2] - ey - er * 0.28) / (er * 0.22)) ** 2) * 0.85)
    rings = np.array(o["rings"]) / end
    glow = o.get("glow")
    s.add(body, len(rings), o["round"], (0.0, 0.42, 1.0, 1.0), held, body_colour, us=rings, mirror=True, cap=(True, True), far=(np.array(o["far"]) / end, 4),
          glow=(lambda P, u, v: glow(P, u * end)) if glow else None)
    # ---- fins ----
    fin_c = np.array(o["fin"], float); ray = o.get("rays", 14)
    def fin_colour(dark):
        def f(P, u, v):
            c = mix(fin_c, np.array(o.get("fin_edge", o["fin"]), float), smooth(0.55, 1.0, v))
            return c * (1 - 0.22 * smooth(0.2, 0.9, np.cos(u * ray * 2 * np.pi)) * smooth(0.05, 0.3, v))[:, None]
        return f
    if "tail" in o:
        span, fork, at, root = o["tail"]
        def tail(u, v):
            q = 2 * u - 1; a = np.abs(q)              # u top tip .. bottom tip, v from the root out
            x_end = 1.0 - fork * (1 - a ** 1.25)
            t = at + (x_end - at) * v ** (1.0 / 1.0)
            z = q * (root + (span - root) * v ** o.get("tail_curve", 0.8))
            return np.stack([X(t), 0 * u, z], axis=1)
        s.add(tail, o.get("tail_mesh", (7, 3))[0], o.get("tail_mesh", (7, 3))[1], (0.0, 0.0, 0.32, 0.38), held, fin_colour(0), closed=False, far=(5, 2))
    def strip(t0, t1, h0, h1, sign, rake, n, shape):
        def f(u, v):
            t = t0 + (t1 - t0) * u
            root = back(t) if sign > 0 else belly(t)
            h = (h0 + (h1 - h0) * u) * shape(u)
            return np.stack([X(np.minimum(t + rake * v * h, 1.0)), 0 * u, sign * (root * 0.90 + h * v)], axis=1)
        return f
    for i, (t0, t1, h0, h1, sign, rake, n) in enumerate(o["strips"]):
        shape = o.get("strip_shape", lambda u: 1 - 0.0 * u)
        s.add(strip(t0, t1, h0, h1, sign, rake, n, lambda u: np.minimum(1.0, 0.35 + 4 * u) * np.minimum(1, 0.30 + 3.0 * (1 - u))), n, 2, (0.36, 0.20, 0.68, 0.38), held, fin_colour(0), closed=False,
              paint=i == 0, far=(3, 2) if (t1 - t0) * max(h0, h1) > o.get("far_fin", 0.012) else None)
    for i, (t0, z0, long, wide_, down, out, back_) in enumerate(o["pairs"]):
        for sg in (1, -1):
            def paddle(u, v, sg=sg, t0=t0, z0=z0, long=long, wide_=wide_, down=down, out=out, back_=back_):
                # u across the fin, v from its root out.
                d = unit([-back_, sg * out, -down])
                # Its width lies in the plane of the flank, across the way it points.
                a = unit(np.cross(d, [0, 1, 0])); a = a if a[0] > 0 or (abs(a[0]) < 0.35 and a[2] > 0) else -a
                w = wide_ * (0.5 - u) * (0.45 + 0.55 * np.sin(np.pi * np.clip(v, 0, 1) * 0.75))
                t = np.full(u.shape, t0)
                root = np.stack([X(t), np.broadcast_to(sg * float(wide(t0)) * 0.80 * math.sqrt(max(0.05, 1 - (z0 / (float(back(t0)) if z0 > 0 else float(belly(t0)))) ** 2)), t.shape), np.full(t.shape, z0)], axis=1)
                return root + a * w[:, None] + d * (long * v * (1 - 0.35 * u))[:, None]
            s.add(paddle, 2, 3 if long > 0.1 else 2, (0.72, 0.20, 1.0, 0.38), held, fin_colour(0), closed=False, paint=(i == 0 and sg > 0), far=None)
    # ---- motion: a wave that grows towards the tail ----
    amp0, amp1, waves, power = o["beat"]
    A = lambda t: amp0 + (amp1 - amp0) * np.clip((t - 0.15) / 0.85, 0, 1) ** power
    stops = J + [1.0]
    def swim(t):
        rest = np.array([[0.5 - j, 0, 0] for j in stops])
        aim = rest.copy(); aim[:, 1] = [A(j) * math.sin(t - 2 * math.pi * waves * (j - J[0])) for j in stops]
        own = follow(rest, aim, "z")
        out = {n: Pose(rot=q) for n, q in zip(chain, own)}
        out["body"].loc = (0, aim[0, 1], 0)
        return out
    s.finish(name, R, [Clip("swim", o["seconds"], 16, swim)])

def countershade(top, side, low, noise=9.0, seed=2, edge=(0.15, 0.75), under=(-0.75, -0.1)):
    """Dark back, middle flank, pale belly, their borders uneven."""
    top, side, low = (np.array(c, float) for c in (top, side, low))
    def f(P, t, high):
        n = fbm(P * np.array([noise, noise * 2, noise * 2]), seed, 3)
        h = high + 0.22 * n
        c = mix(side, top, smooth(edge[0], edge[1], h))
        c = mix(low, c, smooth(under[0], under[1], h))
        scales = 0.5 + 0.5 * np.sin(P[:, 0] * 260 + np.sin(P[:, 2] * 300) * 1.2)
        return c * (1 + 0.05 * n + 0.05 * (scales - 0.5))[:, None]
    return f
