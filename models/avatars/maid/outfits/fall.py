"""How the skirt and the coat fall over her legs. A cloth of 72 x 29 points hangs from the hips, is
pushed by the legs of each clip and keeps its size; numpy only. Millimetres, y up, z forward."""
import numpy as np

COLS, ROWS = 72, 29
STEP = 1 / 110
CLEAR = 9.0  # the lining hangs inside


def length(v):
    return np.sqrt((v * v).sum(-1))


class Legs:
    """Each leg as a chain of balls, joined by cones."""

    def __init__(self, balls):
        # (side, y): centre, radius, and the bones that carry it
        self.rest = np.array([b[0] for b in balls])
        self.radius = np.array([b[1] for b in balls], "f")
        self.links = np.array([(i, i + 1) for i in range(len(balls) - 1) if balls[i][2] == balls[i + 1][2]])

    def push(self, x, at, clear=CLEAR):
        """Move the points out of the legs. `at`: the centres now."""
        at = at.astype("f")
        a, b = at[self.links[:, 0]], at[self.links[:, 1]]
        ra = self.radius[self.links[:, 0]]
        rb = self.radius[self.links[:, 1]]
        e = b - a
        size = (e * e).sum(-1)
        along = x @ e.T - (a * e).sum(-1)
        t = np.clip(along / size, 0, 1)
        far = (x * x).sum(-1)[:, None] - 2 * (x @ a.T) + (a * a).sum(-1) - t * (2 * along - t * size)
        deep = ra + (rb - ra) * t + clear - np.sqrt(np.maximum(far, 1e-6))
        worst = deep.argmax(1)
        rows = np.arange(len(x))
        depth = deep[rows, worst]
        hit = np.flatnonzero(depth > 0)
        if len(hit):
            m = worst[hit]
            d = x[hit] - a[m] - e[m] * t[hit, m][:, None]
            x[hit] += d * (depth[hit] / np.maximum(length(d), 1e-6))[:, None]
        return x, np.maximum(depth, 0)


class Cloth:
    def __init__(self, rest):
        """rest: ROWS x COLS x 3, first row at the hips."""
        rest = rest.astype("f")
        self.rest = rest.reshape(-1, 3).copy()
        self.k = np.repeat(np.linspace(0, 1, ROWS), COLS).astype("f")
        # Neighbours are plain slices of the grid; two columns are repeated so that it closes.
        at = slice
        sets = []
        for r in (0, 1):
            sets.append((at(r, ROWS - 1, 2), at(0, COLS), at(r + 1, ROWS, 2), at(0, COLS), 1.0))
        for c in (0, 1):
            sets.append((at(0, ROWS), at(c, COLS, 2), at(0, ROWS), at(c + 1, COLS + 1, 2), 1.0))
        for c in (0, 1):
            sets.append((at(0, ROWS - 1), at(c, COLS, 2), at(1, ROWS), at(c + 1, COLS + 1, 2), 0.3))
            sets.append((at(1, ROWS), at(c, COLS, 2), at(0, ROWS - 1), at(c + 1, COLS + 1, 2), 0.3))
        # Heavy wool does not fold sharply.
        for r in range(4):
            sets.append((at(r, ROWS - 2, 4), at(0, COLS), at(r + 2, ROWS, 4), at(0, COLS), 0.3))
        for r in range(8):
            if r + 4 < ROWS:
                sets.append((at(r, ROWS - 4, 8), at(0, COLS), at(r + 4, ROWS, 8), at(0, COLS), 0.25))
        for c in range(4):
            sets.append((at(0, ROWS), at(c, COLS, 4), at(0, ROWS), at(c + 2, COLS + 2, 4), 0.2))
        g = self.wide(rest)
        self.sets = [(ra, ca, rb, cb, length(g[ra, ca] - g[rb, cb]), stiff) for ra, ca, rb, cb, stiff in sets]
        # Held by the waist and the hips, free below them.
        t = np.clip(self.k / 0.30, 0, 1)
        self.hang = t * t * (3 - 2 * t)

    @staticmethod
    def wide(x):
        return np.concatenate([x, x[:, :2]], 1)

    def hold(self, x):
        g = self.wide(x.reshape(ROWS, COLS, 3))
        for ra, ca, rb, cb, size, stiff in self.sets:
            p, q = g[ra, ca], g[rb, cb]
            d = q - p
            d *= (0.5 * stiff * (1 - size / np.sqrt((d * d).sum(-1) + 1e-9)))[..., None]
            p += d
            q -= d
            if cb.stop > COLS:
                # What the repeated columns felt goes back to the first ones.
                for k in (0, 1):
                    if (COLS + k - cb.start) % (cb.step or 1) == 0 and COLS + k < cb.stop:
                        g[rb, k] = g[rb, COLS + k]
            g[:, COLS:] = g[:, :2]
        return g[:, :COLS].reshape(-1, 3)

    def swing(self, frames, legs, pose, balls, wind=0.0, pins=None, rounds=1, before=0.6, swinging=24.0):
        """frames: how many samples a second apart by `pose`; returns the points at each sample.
        pose(t) -> rotation, shift of the skirt bone; balls(t) -> centres of the legs' balls."""
        times, period = frames
        out = []
        r, s = pose(times[0])
        x = self.rest @ r.T + s
        v = np.zeros_like(x)
        t = times[0] - (before if rounds == 1 else (rounds - 1) * period)
        marks = list(times)
        before_goal = x
        while marks:
            t += STEP
            now = t if rounds == 1 else times[0] + (t - times[0]) % period
            now = max(now, times[0])
            r, s = (q.astype("f") for q in pose(now))
            goal = self.rest @ r.T + s
            # Most of what the hips do carries the cloth along; only the rest makes it swing.
            x = x + 0.7 * (goal - before_goal)
            before_goal = goal
            old = x
            # Its own weight brings it back to where it hangs; the air holds it back.
            v = v + STEP * (swinging * (goal - x) + np.array([0, 0, -wind * 1.3], "f") - 3.2 * v)
            x = x + STEP * v
            centres = balls(now)
            pin = pins(now) if pins else None
            for i in range(7):
                x = self.hold(x)
                x = goal + (x - goal) * self.hang[:, None]
                if pin is not None:
                    where, target, weight = pin
                    x[where] += (target - x[where]) * weight[:, None]
                if i % 3 == 0:
                    x, deep = legs.push(x, centres)
            v = (x - old) / STEP
            # Wool drags on the stocking.
            v = v * np.where(deep > 0.01, 0.9, 0.995).astype("f")[:, None]
            speed = length(v)
            v *= np.minimum(1, 3500 / np.maximum(speed, 1))[:, None]
            while marks and t >= marks[0] - 1e-9:
                marks.pop(0)
                out.append(x.copy())
        return np.array(out)

    def sit(self, start, legs, centres, seat, steps=260):
        """Let the cloth settle over the lap from a first guess."""
        x = start.astype("f")
        v = np.zeros_like(x)
        top = self.k < 1 / (ROWS - 1) * 0.5
        pinned = x[top].copy()
        for n in range(steps):
            old = x
            v = v * 0.93
            v[:, 1] -= 9800 * STEP
            x = x + STEP * v
            for i in range(10):
                x = self.hold(x)
                x[top] = pinned
                if i % 2 == 1:
                    x, _ = legs.push(x, centres, 7.0)
                    x = seat(x)
            v = (x - old) / STEP
            speed = length(v)
            v *= np.minimum(1, 900 / np.maximum(speed, 1))[:, None]
        return x, float(length(v).max())
