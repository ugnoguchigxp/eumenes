"""ハダカイワシ。blender --background --factory-startup --python lanternfish.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fish_kit import *
base = countershade((0.20, 0.23, 0.27), (0.36, 0.38, 0.41), (0.50, 0.52, 0.54), edge=(0.0, 0.7))
def lights(P, t):
    """Rows of light organs: one along the belly's edge, one along the lower flank, a few on the head."""
    h = P[:, 2] / np.maximum(np.interp(t, [0, 0.14, 0.32, 0.55, 0.8, 0.93], [0.03, 0.095, 0.105, 0.068, 0.032, 0.012]), 1e-4)
    row = lambda y, step, off, a, b: np.exp(-((((t - off) % step) - step / 2) / 0.0075) ** 2 - ((h - y) / 0.085) ** 2) * (t > a) * (t < b)
    return np.clip(row(-0.80, 0.045, 0.0, 0.16, 0.84) + row(-0.42, 0.085, 0.02, 0.18, 0.70), 0, 1)
def skin(P, t, high):
    return mix(base(P, t, high), np.array([0.62, 0.72, 0.74]), lights(P, t))
fish("lanternfish", dict(
    back=[(0, 0.026), (0.04, 0.070), (0.14, 0.095), (0.32, 0.100), (0.55, 0.070), (0.8, 0.034), (0.88, 0.026), (0.93, 0.012)],
    belly=[(0, 0.026), (0.04, 0.066), (0.14, 0.095), (0.32, 0.105), (0.55, 0.068), (0.8, 0.032), (0.88, 0.026), (0.93, 0.012)],
    wide=[(0, 0.018), (0.06, 0.050), (0.16, 0.058), (0.36, 0.050), (0.6, 0.032), (0.8, 0.016), (0.93, 0.004)],
    rings=[0, 0.04, 0.11, 0.20, 0.32, 0.46, 0.60, 0.74, 0.85, 0.93], round=8, far=[0, 0.12, 0.38, 0.68, 0.93],
    eye=(0.082, 0.020, 0.042), iris=(0.46, 0.50, 0.50), gill=0.215, mouth=(0.13, 0.010), skin=skin, fin=(0.36, 0.37, 0.39),
    glow=lambda P, t: lights(P, t)[:, None] * np.array([0.20, 0.42, 0.46]),
    tail=(0.120, 0.060, 0.865, 0.026), strips=[(0.40, 0.57, 0.090, 0.045, 1, 0.5, 4), (0.54, 0.74, 0.062, 0.028, -1, 0.6, 3)],
    pairs=[(0.235, -0.035, 0.100, 0.035, 0.35, 0.45, 0.8)],
    far_fin=0.013, joints=[0.28, 0.50, 0.69, 0.87], beat=(0.012, 0.080, 0.95, 1.7), seconds=0.6))
