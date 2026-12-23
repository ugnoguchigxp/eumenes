"""カニ。とげのある幅広い甲羅、立った目、はさみ、関節で折れた歩脚4対。
bun make.ts crab で作る。
正面が +X、足元が原点、脚の差し渡しが1。walk：左へ横歩き（脚は左右それぞれ 1・3 番と 2・4 番の組）。idle：はさみと目を小さく動かす。"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from benthos_kit import *
fresh(".")
s = Parts(rough=0.45)

shell = rgb(0.64, 0.33, 0.24)
shell_dark = rgb(0.44, 0.22, 0.19)
pale = rgb(0.80, 0.66, 0.52)
tipc = rgb(0.20, 0.11, 0.11)

def stitch(a, b):
    """Triangles between two closed outlines of different numbers of points, a outside b, both
    anticlockwise seen from above; faces point up. Indices are into a then b."""
    na, nb = len(a), len(b)
    ang = lambda p: np.unwrap(np.arctan2(p[:, 1], p[:, 0]))
    A, B = ang(np.asarray(a)), ang(np.asarray(b))
    A = np.append(A, A[0] + 2 * np.pi); B = np.append(B, B[0] + 2 * np.pi)
    i = j = 0; out = []
    while i < na or j < nb:
        if j >= nb or (i < na and A[i + 1] <= B[j + 1]):
            out.append((i % na, (i + 1) % na, na + j % nb)); i += 1
        else:
            out.append((i % na, na + (j + 1) % nb, na + j % nb)); j += 1
    return out

# ---------- the carapace ----------
# the left half of the rim, from between the eyes round to the middle of the back: (x, y, z, how pale)
HALF = [(0.150, 0.026, 0.205, 0.5), (0.122, 0.066, 0.196, 0.0), (0.160, 0.112, 0.200, 0.9), (0.104, 0.150, 0.190, 0.1),
        (0.112, 0.212, 0.190, 1.0), (0.052, 0.208, 0.186, 0.1), (0.030, 0.270, 0.184, 1.0), (-0.042, 0.212, 0.184, 0.0),
        (-0.122, 0.142, 0.186, 0.15)]
rim_pts = [(0.138, 0.0, 0.200, 0.2)] + HALF + [(-0.142, 0.0, 0.190, 0.1)] + [(x, -y, z, p) for x, y, z, p in reversed(HALF)]
rim = np.array([p[:3] for p in rim_pts])
rim_c = np.array([mix(shell_dark * 1.1, pale, p[3]) for p in rim_pts])
MID = [(0.098, 0.0, 0.262, shell), (0.080, 0.078, 0.268, shell_dark), (0.022, 0.150, 0.250, shell * 1.08),
       (-0.072, 0.100, 0.250, shell_dark), (-0.092, 0.0, 0.248, shell * 1.05), (-0.072, -0.100, 0.250, shell_dark),
       (0.022, -0.150, 0.250, shell * 1.08), (0.080, -0.078, 0.268, shell_dark)]
mid = np.array([p[:3] for p in MID]); mid_c = np.array([p[3] for p in MID])
top = V(0.004, 0.0, 0.272)
faces = stitch(rim, mid)
n, m = len(rim), len(mid)
faces += [(n + j, n + (j + 1) % m, n + m) for j in range(m)]
verts = np.concatenate([rim, mid, top[None, :]])
s.part(verts, faces, mottled(np.concatenate([rim_c, mid_c, [shell * 1.12]]), verts, 0.16, 16, 7), "body")
# underside: its own rim so the edge stays crisp
low = np.array([(0.118, 0.0, 0.150), (0.090, 0.110, 0.128), (-0.008, 0.160, 0.125), (-0.095, 0.085, 0.128),
                (-0.108, 0.0, 0.140), (-0.095, -0.085, 0.128), (-0.008, -0.160, 0.125), (0.090, -0.110, 0.128)])
faces = [tuple(reversed(f)) for f in stitch(rim, low)]
m = len(low)
faces += [(n + (j + 1) % m, n + j, n + m) for j in range(m)]
verts = np.concatenate([rim, low, [(0.0, 0.0, 0.112)]])
under_c = np.concatenate([rim_c * 0.9, np.tile(pale * 0.86, (m, 1)), [pale * 0.8]])
under_c[n] = shell_dark * 0.55; under_c[n + 1] = shell_dark * 0.9; under_c[n + 7] = shell_dark * 0.9    # the mouth
s.part(verts, faces, under_c, "body")

def pyramid(at, up, size, colour, bone, around=3, spin=0.0):
    rr = rings_along(np.array([at, np.asarray(at) + np.asarray(up)]), [size, 0], around, spin=spin)
    v, f = loft(rr, orient=False)
    s.part(v, f, ring_colours(rr, [colour * 0.8, colour * 1.1]), bone)
for x, y, z in [(0.070, 0.038, 0.262), (0.070, -0.038, 0.262), (-0.040, 0.066, 0.258), (-0.040, -0.066, 0.258)]:
    pyramid(V(x, y, z - 0.008), V(0.008, 0, 0.030), 0.022, mix(shell, pale, 0.55), "body")

# ---------- eyes on stalks ----------
EYE = {}
for side, sg in (("L", 1), ("R", -1)):
    root, head = V(0.118, sg * 0.068, 0.198), V(0.168, sg * 0.084, 0.285)
    rr = rings_along(np.array([root, head]), [0.022, 0.016], 3)
    v, f = loft(rr, orient=False)
    s.part(v, f, ring_colours(rr, [shell_dark, pale * 0.95]), "eyes")
    r = 0.025; c = head + V(0.004, sg * 0.002, 0.016)
    belt = np.array([c + V(r, 0, 0), c + V(0, r, 0), c + V(-r, 0, 0), c + V(0, -r, 0)])
    v, f = loft([(c - V(0, 0, r))[None, :], belt, (c + V(0, 0, r))[None, :]])
    s.part(v, f, rgb(0.045, 0.04, 0.045), "eyes")
    g = norm(V(1, sg * 0.55, 0.75))
    u = norm(np.cross(g, V(0, 0, 1))); w = np.cross(u, g)
    o = c + g * r * 0.80
    tri = np.array([o + u * 0.007, o + w * 0.008, o - u * 0.007])
    if np.cross(tri[1] - tri[0], tri[2] - tri[0]) @ g < 0:
        tri = tri[::-1]
    s.part(tri, [(0, 1, 2)], rgb(0.80, 0.85, 0.88), "eyes")
    EYE[side] = root

# ---------- claws ----------
CLAW = {}
for side, sg in (("L", 1), ("R", -1)):
    big = 1.10 if side == "R" else 1.0            # one claw a little heavier
    M = lambda p: V(p[0], sg * p[1], p[2])
    shoulder, elbow = M((0.080, 0.165, 0.160)), M((0.165, 0.310, 0.180))
    rr = rings_along(np.array([shoulder, elbow]), [0.034, 0.042], 4, spin=math.pi / 4)
    v, f = loft(rr)
    s.part(v, f, ring_colours(rr, [shell_dark, shell]), {"body": np.r_[np.ones(4), np.zeros(4)], f"claw{side}": np.r_[np.zeros(4), np.ones(4)]})
    wrist, palm, base = elbow + M((0.002, -0.012, 0.0)), M((0.250, 0.245, 0.166)), M((0.300, 0.160, 0.148))
    end = M((0.318, 0.132, 0.143))
    rr = rings_along(np.array([wrist, palm, base, end]), [0.036, (0.050 * big, 0.072 * big), (0.040 * big, 0.052 * big), 0], 5, spin=math.pi / 2)
    v, f = loft(rr)
    lift = lambda c: np.array([c * (1.14 if math.sin(2 * math.pi * j / 5 + math.pi / 2) > 0.5 else 0.92) for j in range(5)])
    s.part(v, f, ring_colours(rr, [shell_dark, lift(shell), lift(mix(shell, pale, 0.35)), pale]), f"claw{side}")
    d = norm(M((0.075, -0.085, 0.0)))                                       # the way the fingers point
    for part, z0, z1, bone in (("fixed", -0.030, -0.020, f"claw{side}"), ("moving", 0.036, 0.004, f"finger{side}")):
        a = base + V(0, 0, z0 * big) - d * 0.006
        b = base + d * 0.082 * big + V(0, 0, (z0 * 0.9 + (0.020 if part == "moving" else -0.008)) * big)
        c = base + d * 0.142 * big + V(0, 0, z1 * big)
        rr = rings_along(np.array([a, b, c]), [0.025 * big, 0.016 * big, 0], 3, spin=(-math.pi / 2 if part == "fixed" else math.pi / 2))
        v, f = loft(rr)
        s.part(v, f, ring_colours(rr, [mix(shell, pale, 0.5), mix(shell_dark, tipc, 0.5), tipc]), bone)
    CLAW[side] = dict(shoulder=shoulder, finger=base + V(0, 0, 0.028), axis=norm(np.cross(d, V(0, 0, 1))), sg=sg)

# ---------- four pairs of walking legs ----------
HIP_Y, HIP_Z, KNEE_Y, KNEE_Z = 0.165, 0.148, 0.335, 0.268
LEGS = [(0.042, 0.100, 0.138, 0.170, 0.455), (-0.006, 0.008, 0.018, 0.024, 0.500),
        (-0.056, -0.092, -0.118, -0.140, 0.490), (-0.100, -0.188, -0.250, -0.300, 0.430)]
for side, sg in (("L", 1), ("R", -1)):
    for i, (x0, x1, x2, x3, reach) in enumerate(LEGS):
        group = "A" if i % 2 == 0 else "B"
        hip, knee = V(x0, sg * HIP_Y, HIP_Z), V(x1, sg * KNEE_Y, KNEE_Z)
        ankle, tip = V(x2, sg * (KNEE_Y + 0.6 * (reach - KNEE_Y)), 0.140), V(x3, sg * reach, 0.0)
        all_rings = rings_along(np.array([hip, knee, ankle, tip]), [(0.020, 0.028), (0.024, 0.034), (0.016, 0.019), 0], 4, spin=math.pi / 4)
        rr = all_rings[:2]                             # the knee ring is shared in place, so the joint stays shut
        v, f = loft(rr)
        upper = {"body": np.r_[np.ones(4), np.zeros(4)], f"hip{side}{group}": np.r_[np.zeros(4), np.ones(4)]}
        s.part(v, f, ring_colours(rr, [shell_dark, mix(shell, pale, 0.25)]), upper)
        rr = all_rings[1:]
        v, f = loft(rr)
        s.part(v, f, ring_colours(rr, [shell * 0.95, mix(shell, pale, 0.6), tipc]), f"knee{side}{group}")

k, shift = fit(s, 1.0)
at = lambda p: np.asarray(p, float) * k + shift
R = Rig()
R.bone("body", None, at((0, 0, 0.18)))
R.bone("eyes", "body", at((EYE["L"] + EYE["R"]) / 2))
for side, sg in (("L", 1), ("R", -1)):
    R.bone(f"claw{side}", "body", at(CLAW[side]["shoulder"]))
    R.bone(f"finger{side}", f"claw{side}", at(CLAW[side]["finger"]))
    for g in "AB":
        R.bone(f"hip{side}{g}", "body", at((0, sg * HIP_Y, HIP_Z)))
        R.bone(f"knee{side}{g}", f"hip{side}{g}", at((0, sg * KNEE_Y, KNEE_Z)))

PHASE = {("L", "A"): 0.0, ("L", "B"): math.pi, ("R", "A"): math.pi, ("R", "B"): 0.0}
def walk(t):
    out = {"body": Pose(rot=turn("x", 0.030 * math.sin(t)), loc=(0, 0.012 * math.sin(t + 0.6), 0.010 * math.cos(2 * t)))}
    for side, sg in (("L", 1), ("R", -1)):
        for g in "AB":
            p = t + PHASE[side, g]
            lift = max(math.sin(p), 0.0)
            along = -math.cos(p)                       # where the foot is, to the left (+) or right of its rest
            hip = sg * (0.30 * lift) - 0.05 * along
            out[f"hip{side}{g}"] = Pose(rot=turn("x", hip - 0.03 * sg * math.sin(t)))
            out[f"knee{side}{g}"] = Pose(rot=turn("x", 0.30 * along - sg * 0.10 * lift))
        out[f"claw{side}"] = Pose(rot=turn("y", 0.07 * math.sin(2 * t + sg)) @ turn("z", 0.05 * math.sin(t)))
    return out

def rest(t):
    out = {"body": Pose(loc=(0, 0, 0.006 * math.sin(t)), rot=turn("y", 0.015 * math.sin(t + 0.8)))}
    for side, sg in (("L", 1), ("R", -1)):
        p = t + (0 if sg > 0 else 2.4)
        pick = float(smooth(0.0, 1.0, math.sin(p)))          # one claw at a time picks and lifts
        out[f"claw{side}"] = Pose(rot=turn("y", -0.30 * pick) @ turn("z", -sg * 0.16 * math.sin(p - 0.7)))
        out[f"finger{side}"] = Pose(rot=turn(CLAW[side]["axis"], 0.05 + 0.40 * max(math.sin(2 * p), 0)))
    out["eyes"] = Pose(rot=turn("z", 0.20 * math.sin(2 * t)) @ turn("y", 0.14 * math.sin(t + 2.0)))
    return out

s.finish("crab", R, [Clip("walk", 1.2, 8, walk), Clip("idle", 4.0, 10, rest)], far=False, shade=0.40)
