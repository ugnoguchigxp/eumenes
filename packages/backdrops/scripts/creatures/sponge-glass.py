"""ガラス海綿（カイロウドウケツ風）：斜めの格子の、向こうが透ける筒。bun make.ts sponge-glass"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_kit import *

N, ROWS = 9, 7                         # holes round, rows of holes
FIRST, STEP = 0.14, 0.118              # height of the first row, and between rows
radius = pchip([(0, 0.055), (0.14, 0.085), (0.5, 0.135), (0.85, 0.172), (1.0, 0.158)])
rng = np.random.default_rng(91)
m = Mesh()

def at(a, z, fat=1.0):
    r = float(radius(np.clip(z, 0, 1))) * fat
    return V(r * math.cos(a) + 0.17 * z * z, r * math.sin(a), z)

d = math.pi / N                        # half the way from hole to hole
holes = []
for j in range(ROWS):
    row = []
    for i in range(N):
        a = TAU * i / N + (j % 2) * d + 0.11 * j
        z = FIRST + j * STEP
        wa, hz = d * 0.69, STEP * 0.71
        row.append({k: m.point(at(a + da + (rng.random() - 0.5) * 0.05, z + dz + (rng.random() - 0.5) * 0.012))
                    for k, da, dz in (("L", -wa, 0), ("B", 0, -hz), ("R", wa, 0), ("T", 0, hz))})
    holes.append(row)

for j in range(ROWS - 1):
    for i in range(N):
        a = holes[j][i]
        right = holes[j + 1][(i + j % 2) % N]
        left = holes[j + 1][(i + j % 2 - 1) % N]
        m.face(a["R"], right["B"], right["L"], a["T"])          # the strut up and to the right
        m.face(a["T"], left["R"], left["B"], a["L"])            # and up to the left
        if j + 2 < ROWS:
            above = holes[j + 2][i]
            m.face(a["T"], right["L"], above["B"], left["R"])   # where they cross
# The foot: the lattice gathers into a short stalk.
below = [v for h in holes[0] for v in (h["L"], h["B"], h["R"])]
foot = [m.point(at(TAU * i / N, 0.0, 1.35)) for i in range(N)]
m.band(foot, below, V(0, 0, 1))
# The mouth: a collar standing out, and the sieve over it.
above_row = holes[ROWS - 2]
top = []
for i in range(N):
    h = holes[ROWS - 1][i]
    k = i if (ROWS - 1) % 2 == 0 else (i + 1) % N      # the lower hole that stands between this one and the next
    top += [h["L"], h["T"], h["R"], above_row[k]["T"]]
crown = FIRST + (ROWS - 1) * STEP + STEP * 0.71
collar = [m.point(at(TAU * i / 9, crown + 0.035 + 0.012 * (i % 2), 1.02)) for i in range(9)]
lip = [m.point(at(TAU * i / 9, crown + 0.062 + 0.016 * (i % 2), 1.22)) for i in range(9)]
m.band(top, collar, V(0, 0, 1))
m.band(collar, lip, V(0, 0, 1))
sieve = m.point(at(0, crown + 0.06, 0))
m.fan(collar, sieve)

P = np.array(m.p)
col = mix(V(0.55, 0.54, 0.49), V(0.84, 0.86, 0.85), smooth(0.02, 0.45, P[:, 2]))
col = mix(col, V(0.93, 0.93, 0.90), smooth(0.86, 1.02, P[:, 2]))
col = tint(col, P, 97, patch=0.11, speck=0.1, warm=0.03)
col[sieve] *= 0.42
col[collar] *= 0.84
m.c = list(col)
done("sponge-glass", m, shade=0.15, rough=0.5, double=True)
