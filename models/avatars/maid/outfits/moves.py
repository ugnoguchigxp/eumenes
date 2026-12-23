"""What her clips do to the cloth: the legs, the curtsy's hands, the seat. Runs fall.py for each."""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

for k in ("VECLIB_MAXIMUM_THREADS", "OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[k] = "1"
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gait"))
import numpy as np
from io3d import arr, parent, read, skeleton
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial.transform import Slerp

from fall import COLS, ROWS, Cloth, Legs

WALK, RUN = 0.655 * 1.5 * 1000, 0.98 * 2.4 * 1000  # mm a second
# clip: samples, wind, rounds until it repeats
CLIPS = {"motion_walk": (64, WALK, 3), "motion_run": (48, RUN, 4), "motion_lab_turn": (30, 0, 1), "motion_greeting": (84, 0, 1)}


def ease(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def leg_shares(y):
    """Thigh, shin and foot, for stockings, trousers and boot shafts alike."""
    a, b = ease(526, 430, y), ease(160, 66, y)
    return 1 - a, a - b, b


class Figure:
    def __init__(self, file):
        self.g, self.b = read(file)
        g = self.g
        self.clips = {a["name"]: a for a in g["animations"]}
        self.joints = [g["nodes"][i]["name"].removesuffix("_JNT") for i in g["skins"][0]["joints"]]
        self.node = dict(zip(self.joints, g["skins"][0]["joints"]))
        up = parent(g)
        self.above = {k: g["nodes"][up[i]]["name"].removesuffix("_JNT") if i in up else None for k, i in self.node.items()}
        self.rest = {k: v[0][0] * 1000 for k, v in skeleton(g, self.b).items()}

    def period(self, clip):
        a = self.clips[clip]
        return float(max(arr(self.g, self.b, s["input"]).max() for s in a["samplers"]))

    def world(self, clip, t):
        w = {k: (np.array(v) * 1000, np.array(r)) for k, (v, r) in skeleton(self.g, self.b, self.clips[clip], t).items()}
        return closer_hands(w, t) if clip == "motion_greeting" else w

    def carry(self, w, bone, p):
        """Points at rest, taken along by a bone: frames x points x 3."""
        v, r = w[bone]
        return np.einsum("fij,nj->fni", r, p - self.rest[bone]) + v[:, None]


def slerp(a, b, t):
    """From a to b, frame by frame."""
    turn = Rot.from_matrix(np.einsum("fij,fkj->fik", b, a)).as_rotvec()
    return np.einsum("fij,fjk->fik", Rot.from_rotvec(turn * t).as_matrix(), a)


def closer_hands(w, t):
    """The curtsy was made for a wide skirt. Bring both hands in to where this one reaches."""
    t = np.asarray(t, float)
    k = ease(0.85, 1.5, t) * (1 - ease(4.0, 4.95, t))
    lift = ease(1.6, 2.4, t) * (1 - ease(3.4, 4.05, t))
    unit = lambda v: v / np.linalg.norm(v, axis=-1)[..., None]
    for s, side in (("_L", 1), ("_R", -1)):
        a, b, c = (w[n + s][0] for n in ("UpperArm", "Forearm", "Wrist"))
        goal = c + k[:, None] * np.stack([-side * (78 + 24 * lift), -55 - 34 * lift, 0 * t], -1)
        la, lb = np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1)
        d = goal - a
        far = np.minimum(np.linalg.norm(d, axis=1), la + lb - 0.5)
        d = unit(d)
        bend = np.cross(b - a, c - b)
        bend = unit(bend + 1e-6)
        out = np.cross(bend, d)
        along = (la**2 - lb**2 + far**2) / (2 * far)
        high = np.sqrt(np.maximum(la**2 - along**2, 0))
        options = [a + d * along[:, None] + sign * out * high[:, None] for sign in (1, -1)]
        near = np.linalg.norm(options[0] - b, axis=1) <= np.linalg.norm(options[1] - b, axis=1)
        elbow = np.where(near[:, None], *options)
        wrist = a + d * far[:, None]

        def frame(u):
            u = unit(u)
            n = unit(bend - u * (u * bend).sum(-1)[:, None])
            return np.stack([u, n, np.cross(u, n)], -1)
        upper = frame(elbow - a) @ frame(b - a).swapaxes(1, 2)
        lower = frame(wrist - elbow) @ frame(c - b).swapaxes(1, 2)
        eye = np.tile(np.eye(3), (len(t), 1, 1))
        turns = {"UpperArm": upper, "ElbowFold": slerp(upper, lower, 0.5), "Forearm": lower, "Twist": slerp(lower, eye, 0.34), "Wrist": eye}
        moved = {"UpperArm": a, "ElbowFold": elbow, "Forearm": elbow, "Twist": None, "Wrist": wrist}
        shift = wrist - c
        for n, q in turns.items():
            v, r = w[n + s]
            if n == "Twist":
                v = elbow + np.einsum("fij,fj->fi", lower, v - b)
            else:
                v = moved[n]
            w[n + s] = v, q @ r
        for n in [n for n in w if n.endswith(s) and n[:-2].rstrip("123") in ("Thumb", "Index", "Middle", "Ring", "Little")]:
            w[n] = w[n][0] + shift, w[n][1]
    return w


def balls(parts):
    """The legs' outline out of their own meshes."""
    out = []
    for side in (1, -1):
        p = np.concatenate([q for rig, q in parts if rig == "leg" or rig.startswith("boot")])
        p = p[p[:, 0] * side > 0]
        for y in (900, 850, 800, 750, 700, 650, 600, 550, 500, 460, 420, 370, 320, 270, 220, 170, 120):
            q = p[abs(p[:, 1] - y) <= max(14, np.partition(abs(p[:, 1] - y), 90)[90])]
            lo, hi = q.min(0), q.max(0)
            out.append(((np.array([(lo[0] + hi[0]) / 2, y, (lo[2] + hi[2]) / 2])), (hi[2] - lo[2]) / 2, side))
        q = p[p[:, 1] < 60]
        for z in (q[:, 2].min() + 40, q[:, 2].max() - 34):
            out.append((np.array([q[:, 0].mean(), 38, z]), 38, side))
    return out


def centres(figure, w, rest):
    """Where the balls are, frames x balls x 3."""
    out = np.zeros((len(w["Hips"][0]), len(rest), 3))
    for side, s in ((1, "_L"), (-1, "_R")):
        use = np.flatnonzero(rest[:, 0] * side > 0)
        for bone, share in zip(("Thigh", "Shin", "Foot"), leg_shares(rest[use, 1])):
            out[:, use] += figure.carry(w, bone + s, rest[use]) * share[None, :, None]
    return out


def at_time(t0, step, *arrays):
    def f(t):
        x = np.clip((t - t0) / step, 0, len(arrays[0]) - 1.001)
        i = int(x)
        return [a[i] + (a[i + 1] - a[i]) * (x - i) for a in arrays]
    return f


def play(job):
    """One clip: the cloth's shift from rest in the skirt bone's own frame, and what was left inside a leg."""
    file, grid, parts, clip = job
    figure = Figure(file)
    legs = Legs(balls(parts))
    cloth = Cloth(grid)
    if clip == "seated":
        return clip, *seated(figure, cloth, legs)
    count, wind, rounds = CLIPS[clip]
    period = figure.period(clip)
    fine = np.linspace(0, period, int(period * 240) + 1)
    w = figure.world(clip, fine)
    v, r = w["Skirt"]
    shift = v - np.einsum("fij,j->fi", r, figure.rest["Skirt"])
    pose = at_time(0, fine[1], r, shift)
    where = at_time(0, fine[1], centres(figure, w, legs.rest))
    pins = None
    if clip == "motion_greeting":
        tips = {s: (w["Index3" + s][0] + w["Thumb3" + s][0]) / 2 + np.array([0, -14, 0]) for s in ("_L", "_R")}
        hold = at_time(0, fine[1], tips["_L"], tips["_R"])
        nodes = np.arange(ROWS * COLS).reshape(ROWS, COLS)
        row = int(np.argmin(abs(grid[:, 18, 1] - 712)))
        spots = [nodes[row - 1 : row + 2, c - 1 : c + 2].ravel() for c in (18, 54)]
        rest = cloth.rest

        def pins(t):
            k = float(ease(1.42, 1.72, t) * (1 - ease(4.0, 4.25, t)))
            goal = [tip + 0.35 * (rest[n] - rest[n[4]]) for n, tip in zip(spots, hold(t))]
            return np.concatenate(spots), np.concatenate(goal), np.full(18, 0.6 * k)
    times = np.linspace(0, period, count + 1)
    x = cloth.swing((times, period), legs, pose, lambda t: where(t)[0], wind, pins, rounds)
    if rounds > 1:
        x += (x[0] - x[-1])[None] * (np.linspace(0, 1, count + 1) - 0.5)[:, None, None]
    ws = figure.world(clip, times)
    v, r = ws["Skirt"]
    local = np.einsum("fji,fnj->fni", r, x - v[:, None]) + figure.rest["Skirt"] - cloth.rest
    if rounds == 1:
        local *= (ease(0, 0.12, times) * (1 - ease(period - 0.3, period, times)))[:, None, None]
    return clip, times, local, centres(figure, ws, legs.rest)


def seated(figure, cloth, legs):
    """The cockpit: her root is 300 mm lower, so the seat is measured in the frame she was made in."""
    w = figure.world("motion_cockpit_idle", [0.0])
    up = np.array([0, 300.0, 0])
    c = centres(figure, w, legs.rest)[0] + up
    # The lap itself: from hip to hip.
    n = len(legs.rest) // 2
    legs.links = np.r_[legs.links, [(0, n), (1, n + 1)]]
    rest = cloth.rest.reshape(ROWS, COLS, 3)
    a = np.linspace(0, 2 * np.pi, COLS, endpoint=False)
    s = np.r_[np.zeros((1, COLS)), np.cumsum(np.linalg.norm(np.diff(rest, axis=0), axis=-1), axis=0)]
    top = rest[0]

    def path(points):
        p = np.array(points, float)
        run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        return lambda q: np.stack([np.interp(q, run, p[:, 0]), np.interp(q, run, p[:, 1])], -1)
    x = np.zeros_like(rest)
    for j in range(COLS):
        f = (1 + np.cos(a[j])) / 2
        z0 = top[j, 2]
        front = path([(986, z0), (988, z0 + 30), (1000, z0 + 60), (962, 480), (900, 535), (500, 560)])(s[:, j])
        side = path([(986, z0), (950, z0 + 12), (880, 330), (840, 520), (500, 560)])(s[:, j])
        rear = path([(986, z0), (860, -84), (778, -74), (774, 330), (700, 350), (300, 350)])(s[:, j])
        yz = side + (front - side) * max(0, 2 * f - 1) ** 1.0 + (rear - side) * max(0, 1 - 2 * f) ** 1.0
        x[:, j, 1:] = yz
        wide = 1 + 0.10 * np.sin(np.pi * np.clip(s[:, j] / 420, 0, 1))
        x[:, j, 0] = np.clip(rest[:, j, 0] * wide, -226, 226)

    def seat(p):
        p = p.copy()
        on = p[:, 2] < 338
        p[on, 1] = np.maximum(p[on, 1], 771)
        p[:, 0] = np.clip(p[:, 0], -234, 234)
        p[:, 2] = np.maximum(p[:, 2], -96)
        return p
    y, speed = cloth.sit(x.reshape(-1, 3), legs, c, seat)
    return np.array([speed]), (y - cloth.rest)[None], c[None]


def run(file, npz, only=None):
    z = np.load(npz)
    import json
    info = json.loads(str(z["info"]))
    parts = [(o["rig"], z[f"{i}p"].astype(float) * 1000) for i, o in enumerate(info) if o["rig"] == "leg" or o["rig"].startswith("boot")]
    dense = z["cloth"].astype(float)
    grid = dense[:: 56 // (ROWS - 1), :: 288 // COLS]
    names = only or [*CLIPS, "seated"]
    with ProcessPoolExecutor(4) as pool:
        out = {clip: rest for clip, *rest in pool.map(play, [(file, grid, parts, c) for c in names])}
    return dense, grid, out


if __name__ == "__main__":
    import time
    began = time.time()
    dense, grid, out = run(sys.argv[1], sys.argv[2])
    np.savez(sys.argv[3], grid=grid, **{f"{k}.{i}": v for k, o in out.items() for i, v in enumerate(o)})
    for k, (t, d, c) in out.items():
        print(k, d.shape, "largest shift", np.linalg.norm(d, axis=-1).max().round(), "mm", "last speed" if k == "seated" else "", t[-1].round(2))
    print(f"{time.time() - began:.0f} s")
