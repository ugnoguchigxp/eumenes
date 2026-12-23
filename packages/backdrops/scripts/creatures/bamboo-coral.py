"""竹サンゴ（深海）：黒い節と白い枝。燭台のように横へ出て上を向く。bun make.ts bamboo-coral"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

rng = np.random.default_rng(58)
WHITE, BLACK = V(0.83, 0.80, 0.73), V(0.07, 0.062, 0.056)
m = Mesh()

def ring(p, way, r, c):
    ids = m.loop(np.asarray(p, float), way, r, 3, V(0.83, 0.55, 0.1), phase=rng.random() * 0.4)
    m.paint(ids, [c] * 3)
    return ids

def limb(through, thick, root_thick):
    """Internodes between the nodes in `through`: white, then a short swollen band of black horn."""
    through = [np.asarray(p, float) for p in through]
    way = norm(through[1] - through[0])
    last = ring(through[0], way, root_thick, BLACK)
    for i, (a, b) in enumerate(zip(through, through[1:])):
        way = norm(b - a)
        bow = V(rng.random() - 0.5, rng.random() - 0.5, 0) * 0.012
        r = thick * (1 - 0.08 * i)
        end = i == len(through) - 2
        long = np.linalg.norm(b - a)
        one = ring(a + way * long * 0.09 + bow, way, r, WHITE * (0.95 + 0.08 * rng.random()))
        two = ring(b - way * (long * 0.07 + 0.022) + bow, way, r * 0.92, WHITE * (0.95 + 0.1 * rng.random()))
        m.band(last, one, way); m.band(one, two, way)
        if end:
            apex = m.point(b + way * thick * 1.2, WHITE)
            m.fan(two, apex)
        else:
            ahead = norm(way + norm(through[i + 2] - b))
            swell = ring(b - way * 0.019, way, r * 1.55, BLACK)
            last = ring(b + ahead * 0.014, ahead, r * 1.45, BLACK)
            m.band(two, swell, way); m.band(swell, last, way)

stem = [V(0, 0, 0), V(0.012, 0.0, 0.27), V(-0.014, 0.015, 0.55), V(0.006, -0.005, 0.93)]
limb(stem, 0.024, 0.052)
limb([stem[1], V(-0.29, 0.10, 0.48), V(-0.35, 0.13, 0.82)], 0.020, 0.028)
limb([stem[1], V(0.22, -0.10, 0.40), V(0.31, -0.14, 0.84)], 0.020, 0.028)
limb([stem[2], V(0.17, 0.12, 0.66), V(0.20, 0.17, 0.96)], 0.018, 0.026)
limb([stem[2], V(-0.14, -0.14, 0.69), V(-0.18, -0.18, 1.0)], 0.018, 0.026)
limb([stem[1], V(0.02, 0.19, 0.38), V(0.04, 0.27, 0.66)], 0.018, 0.026)
P = np.array(m.p)
m.c = list(np.clip(np.array(m.c) * (1 + 0.07 * grain(P, 9)[:, None] + 0.09 * cloud(P, 9, 0.12)[:, None]) * (0.7 + 0.3 * smooth(0.0, 0.4, P[:, 2]))[:, None], 0, 1))
done("bamboo-coral", m, shade=0.15, rough=0.7)
