"""葉状サンゴ：らせんに重なる波打った板。bun make.ts coral-plate"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

# start angle, span, height of its root, reach, rise toward the rim, phase of its waves
PLATES = [(0.0, 3.0, 0.00, 0.54, 0.13, 0.4), (2.15, 2.8, 0.085, 0.49, 0.18, 2.6), (4.25, 2.7, 0.18, 0.41, 0.22, 4.4), (6.45, 2.6, 0.29, 0.30, 0.23, 1.3)]

def place(plate, t, s, drop):
    a0, span, z0, reach, rise, phase = plate
    a = a0 + (s - 0.5) * span * (0.45 + 0.55 * t) + span / 2
    side = 2 * s - 1
    # Scalloped, the ends drawn in round.
    r = 0.012 + reach * t * (1 - 0.42 * side ** 4) * (1 + 0.11 * math.sin(s * 15 + phase * 2) * t * t)
    z = z0 * float(smooth(0.05, 0.55, t)) + rise * t ** 1.5 + 0.07 * (s - 0.5) * t + 0.047 * math.sin(s * 10.5 + phase) * t * t
    return V(r * math.cos(a), r * math.sin(a), z - drop)

def strip(mesh, a, b):
    """Triangles between two open rows of any lengths."""
    i = j = 0
    while i < len(a) - 1 or j < len(b) - 1:
        if j >= len(b) - 1 or (i < len(a) - 1 and (i + 1) / (len(a) - 1) <= (j + 1) / (len(b) - 1)):
            mesh.face(a[i], a[i + 1], b[j]); i += 1
        else:
            mesh.face(a[i], b[j + 1], b[j]); j += 1

def build(top_t, under_t, across, pale=1.0):
    """top_t / under_t: the rows from root to rim. Rows run anticlockwise seen from above."""
    m = Mesh()
    body, rim, under, root = V(0.50, 0.40, 0.47), V(0.80, 0.72, 0.68), V(0.50, 0.41, 0.42), V(0.38, 0.31, 0.32)
    for n, plate in enumerate(PLATES):
        top, low = [], []
        for t, _ in top_t:
            row = []
            for k in range(across):
                s = k / (across - 1)
                ridge = 0.009 * (1 if k % 2 else -1) * min(1.0, t * 1.5) * (t < 0.97)
                c = mix(root, body, smooth(0.05, 0.6, t))
                c = mix(c, rim, pale * smooth(0.8, 1.0, t))
                if t < 0.97:
                    c = c * (1.11 if k % 2 else 0.9)
                if 0.4 < t < 0.7:
                    c = c * 0.86   # a growth band
                row.append(m.point(place(plate, t, s, -ridge), c))
            top.append(row)
        for t, thick in under_t:
            low.append([m.point(place(plate, t, k / (across - 1), thick), mix(under, rim * 0.82, smooth(0.8, 1.0, t))) for k in range(across)])
        for inner, outer in zip(top, top[1:]):
            strip(m, outer, inner)
        for inner, outer in zip(low, low[1:]):
            strip(m, outer[::-1], inner[::-1])
        strip(m, low[-1], top[-1])                                # the lip
        strip(m, [r[0] for r in low], [r[0] for r in top])        # the two sides
        strip(m, [r[-1] for r in top], [r[-1] for r in low])
    P = np.array(m.p)
    m.c = list(tint(np.array(m.c), P, 52, patch=0.11, speck=0.085, warm=0.04))
    return m

near = build([(0.08, 0), (0.5, 0), (0.83, 0), (1.0, 0)], [(0.08, 0.065), (0.6, 0.06), (0.99, 0.035)], 11)
far = build([(0.08, 0), (1.0, 0)], [(0.97, 0.05)], 5, pale=0.4)
done("coral-plate", near, far, shade=0.3)
