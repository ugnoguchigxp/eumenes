"""Smooth swing recovery against the planted-foot trajectory using leg IK."""

import numpy as np
from scipy.optimize import minimize


def swing(ankle, hip, t, off, floor, pole, upper, lower):
    # Ignore the duplicate end key for cyclic differences. Lock all stance
    # samples to the rolling sole. Only the height and advance of the swing foot
    # can move. Regularize acceleration, including across heel strike and toe-off.
    free = np.flatnonzero(t[:-1] > off)

    def knee(p):
        v = p - hip[:-1]
        dist = np.maximum(1, np.linalg.norm(v, axis=1, keepdims=True))
        e = v / dist
        a = (upper**2 - lower**2 + dist**2) / (2 * dist)
        b = pole - (e * pole).sum(1, keepdims=True) * e
        out = (
            hip[:-1]
            + a * e
            + b
            * np.sqrt(np.maximum(0.1, upper**2 - a * a))
            / np.linalg.norm(b, axis=1, keepdims=True)
        )
        return out

    def dd(p):
        return np.roll(p, 1, axis=0) - 2 * p + np.roll(p, -1, axis=0)

    def score(delta):
        p = ankle[:-1].copy()
        p[free, 1:] += delta.reshape(-1, 2)
        # Position anchors, ankle acceleration, knee acceleration, change of knee acceleration.
        q = dd(p)
        k = dd(knee(p))
        e = np.roll(k, -1, axis=0) - k
        val = (
            delta @ delta / 25
            + (q * q).sum() * 0.05
            + (k * k).sum() * 0.4
            + (e * e).sum() * 0.35
        )
        grad_k = dd(0.4 * k - 0.35 * dd(k))
        jac = []
        for v in np.eye(3)[1:] * 0.001:
            jac.append(((knee(p + v) - knee(p - v)) * grad_k).sum(1) / 0.002)
        grad = (0.05 * dd(q)[:, 1:] + np.column_stack(jac))[free].ravel() + delta / 25
        return val / 2, grad

    bounds = [
        b
        for j in free
        for b in [(max(-18, floor[j] - ankle[j, 1] + 0.01), 18), (-18, 18)]
    ]
    fit = minimize(
        score,
        np.zeros(len(bounds)),
        jac=True,
        method="L-BFGS-B",
        bounds=bounds,
        options={"maxiter": 600, "ftol": 1e-10},
    )
    assert fit.success, fit.message
    ankle[free, 1:] += fit.x.reshape(-1, 2)
    ankle[-1] = ankle[0]
    return ankle
