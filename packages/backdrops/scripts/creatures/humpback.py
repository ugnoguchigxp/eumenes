"""ザトウクジラ。blender --background --factory-startup --python humpback.py -- [shape|full]

One unit long. In Blender: +X to the head (snout at +0.5, fluke notch near -0.5), +Z up, +Y to
its left; glTF turns that to +Y up. `s` below is the distance from the snout, 0..1.
shape: the reduced meshes with bones and motion, without pictures. full: with the baked pictures.
"""
import sys, os, math
import numpy as np
import bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from rig import *
from finish import finish

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGE = argv[0] if argv else "full"
fresh(".")

# ---------------- the outline (shares of the body's length) ----------------
TOP = pchip([(0, -0.004), (0.004, 0.006), (0.012, 0.013), (0.03, 0.021), (0.08, 0.034), (0.13, 0.046),
             (0.17, 0.060), (0.20, 0.064), (0.24, 0.066), (0.30, 0.078), (0.38, 0.089), (0.46, 0.092),
             (0.54, 0.086), (0.60, 0.082), (0.635, 0.084), (0.665, 0.087), (0.70, 0.074), (0.76, 0.058),
             (0.82, 0.044), (0.88, 0.032), (0.925, 0.022), (0.955, 0.013), (0.975, 0.008)])
BOTTOM = pchip([(0, -0.012), (0.004, -0.032), (0.012, -0.046), (0.03, -0.060), (0.07, -0.079), (0.12, -0.096),
                (0.18, -0.114), (0.25, -0.126), (0.33, -0.130), (0.42, -0.124), (0.50, -0.110), (0.58, -0.092),
                (0.66, -0.071), (0.74, -0.051), (0.82, -0.036), (0.88, -0.027), (0.925, -0.019), (0.955, -0.012),
                (0.975, -0.008)])
WIDE = pchip([(0, 0.0), (0.004, 0.022), (0.012, 0.037), (0.03, 0.053), (0.07, 0.071), (0.12, 0.084),
              (0.18, 0.099), (0.25, 0.107), (0.33, 0.109), (0.42, 0.102), (0.50, 0.090), (0.58, 0.071),
              (0.66, 0.054), (0.74, 0.037), (0.82, 0.024), (0.88, 0.016), (0.925, 0.013), (0.955, 0.016),
              (0.975, 0.016)])
# Where the cross-section is widest: high in the head (the lower jaw is the wide part), lower aft.
WIDEST = pchip([(0, -0.008), (0.03, -0.004), (0.12, 0.004), (0.2, 0.0), (0.33, -0.014), (0.5, -0.010),
                (0.7, 0.0), (0.975, 0.0)])
# How square the section is above and below its widest line: 2 an ellipse, less a keel.
N_TOP = pchip([(0, 2.2), (0.15, 2.5), (0.3, 2.2), (0.6, 2.0), (0.75, 1.75), (0.9, 1.55), (0.975, 1.9)])
N_BOTTOM = pchip([(0, 2.1), (0.3, 2.25), (0.6, 2.0), (0.75, 1.75), (0.9, 1.55), (0.975, 1.9)])
BODY_END = 0.975
# The mouth's line, seen from the side (height by s): a low arch that turns down before the eye.
MOUTH = pchip([(0, -0.008), (0.02, 0.0), (0.06, 0.010), (0.11, 0.017), (0.15, 0.015), (0.18, 0.004),
               (0.20, -0.014), (0.215, -0.030)])
EYE = (0.212, -0.012)
FLIPPER_ROOT_S = 0.292

def body_point(s, theta):
    """The skin at s, theta round it (0 its left side, pi/2 the back, -pi/2 the belly)."""
    s = np.asarray(s, float); theta = np.asarray(theta, float)
    c = np.cos(theta); sn = np.sin(theta)
    top = sn >= 0
    n = np.where(top, N_TOP(s), N_BOTTOM(s))
    zc = WIDEST(s)
    high = np.where(top, TOP(s) - zc, zc - BOTTOM(s))
    y = np.sign(c) * np.abs(c) ** (2 / n) * WIDE(s)
    z = zc + np.sign(sn) * np.abs(sn) ** (2 / n) * high
    x, y, z = np.broadcast_arrays(0.5 - s, y, z)
    return np.stack([x, y, z], axis=-1)

def build_body():
    nu, nv = 420, 192
    k = np.linspace(0, 1, nu)
    # Closer rings at both ends, where the outline turns fastest.
    s = BODY_END * (0.55 * k + 0.45 * (0.5 - 0.5 * np.cos(np.pi * k)))
    theta = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    pts = body_point(s[:, None], theta[None, :])
    verts, faces = grid_mesh(pts)
    return new_object("body", verts, faces, True)

def build_flipper(sign):
    nu = 120
    u = np.linspace(0, 1, nu)
    length = 0.315
    chord = pchip([(0, 0.060), (0.08, 0.070), (0.25, 0.080), (0.45, 0.077), (0.65, 0.066), (0.82, 0.050),
                   (0.93, 0.032), (0.98, 0.018), (1, 0.006)])(u)
    # The leading edge: a long shallow bow with its row of knobs, each on a scallop.
    knobs = np.maximum(0, np.cos(2 * np.pi * 8.5 * (u - 0.07))) ** 1.5 * smooth(0.12, 0.3, u) * (1 - smooth(0.93, 1, u))
    lead = -0.012 * np.sin(np.pi * u) + 0.050 * u ** 2.2 - 0.0055 * knobs
    trail = lead + chord
    thick = np.maximum(0.004, chord * (0.19 - 0.08 * u))
    along = -0.03 + u * (length + 0.03)          # starts inside the body
    droop = -0.030 * u ** 2                       # the tip hangs a little
    span = unit([-0.46, 0.80 * sign, -0.36])
    back = np.array([-0.985, 0.0, -0.17])
    back = unit(back - span * np.dot(back, span))
    up = np.cross(span, back) * sign
    root = np.array([0.5 - FLIPPER_ROOT_S + 0.022, 0.066 * sign, -0.066])
    le = root + span * along[:, None] + back * lead[:, None] + up * droop[:, None]
    te = root + span * along[:, None] + back * trail[:, None] + up * droop[:, None]
    pts, attr = wing(le, te, thick, up)
    verts, faces = grid_mesh(pts)
    obj = new_object("flipper", verts, faces, True)
    a = np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])
    return obj, a

def build_flukes():
    nu = 241
    q = np.linspace(-1, 1, nu)
    a = np.abs(q)
    span = 0.172
    lead = 0.888 + 0.134 * a ** 1.18
    trail = pchip([(0, 0.972), (0.04, 0.984), (0.12, 0.997), (0.3, 1.006), (0.55, 1.014), (0.8, 1.022),
                   (0.94, 1.027), (1, 1.026)])(a)
    # The ragged trailing edge.
    trail = trail + (0.0035 * np.sin(a * 2 * np.pi * 8.0 + 0.7) + 0.0018 * np.sin(a * 2 * np.pi * 19.0)) * smooth(0.1, 0.25, a) * (1 - smooth(0.85, 0.97, a))
    trail = np.maximum(trail, lead + 0.004)
    thick = np.maximum(0.0042, 0.020 * (1 - a) ** 0.7 + 0.003)
    z = 0.002 - 0.012 * a ** 2
    le = np.stack([0.5 - lead, q * span, z], axis=-1)
    te = np.stack([0.5 - trail, q * span, z - 0.002], axis=-1)
    pts, attr = wing(le, te, thick, [0, 0, 1])
    attr[:, :, 0] = a[:, None]
    verts, faces = grid_mesh(pts)
    obj = new_object("flukes", verts, faces, True)
    return obj, np.concatenate([attr.reshape(-1, 3), [[1, 0.5, 0], [1, 0.5, 0]]])

def build_dorsal():
    nu = 40
    u = np.linspace(0, 1, nu)
    base = TOP(0.665) - 0.008
    lead_s = 0.632 + 0.046 * u ** 0.85
    chord = 0.068 * (1 - u) ** 1.5 + 0.005
    trail_s = lead_s + chord - 0.010 * np.sin(np.pi * u)   # hooked: the trailing edge is hollow
    z = base + 0.036 * u
    le = np.stack([0.5 - lead_s, np.zeros(nu), z], axis=-1)
    te = np.stack([0.5 - trail_s, np.zeros(nu), z - 0.002 * (1 - u)], axis=-1)
    thick = np.maximum(0.0036, 0.016 * (1 - u) ** 1.2)
    pts, attr = wing(le, te, thick, [0, 1, 0])
    verts, faces = grid_mesh(pts)
    return new_object("dorsal", verts, faces, True), np.concatenate([attr.reshape(-1, 3), [[0, 0.5, 0], [1, 0.5, 0]]])

# ---------------- knobs: where they sit on the skin ----------------
def knob_list():
    k = []  # (centre, radius, height)
    def on(s, theta, r, h):
        for sg in ((1, -1) if abs(math.cos(theta)) > 1e-3 else (1,)):
            th = theta if sg > 0 else math.pi - theta
            k.append((body_point(s, th), r, h))
    # The rostrum: a row down the middle and a row along each edge of the upper jaw.
    for i, s in enumerate([0.022, 0.045, 0.07, 0.097, 0.125, 0.15]):
        on(s, math.pi / 2, 0.0062, 0.0050)
    for i, s in enumerate([0.012, 0.032, 0.056, 0.082, 0.108, 0.134, 0.158]):
        on(s, 0.62 + 0.03 * (i % 2), 0.0058, 0.0046)
    for i, s in enumerate([0.038, 0.066, 0.094, 0.12]):
        on(s, 1.08, 0.0052, 0.0040)
    # The lower jaw: two rows on each side, and a cluster on the chin.
    for i, s in enumerate([0.012, 0.03, 0.052, 0.076, 0.10, 0.126, 0.152, 0.176]):
        on(s, -0.30 - 0.04 * (i % 2), 0.0060, 0.0048)
    for i, s in enumerate([0.02, 0.044, 0.07, 0.098, 0.128]):
        on(s, -0.62, 0.0052, 0.0040)
    for th in (-1.0, -1.25, -math.pi / 2):
        on(0.008, th, 0.0058, 0.0046)
    # Knuckles along the ridge of the tail stock, behind the dorsal fin.
    for s, h in ((0.725, 0.0034), (0.76, 0.0042), (0.795, 0.0036), (0.83, 0.0030), (0.862, 0.0024)):
        k.append((body_point(s, math.pi / 2), 0.0085, h))
    return k
KNOBS = knob_list()

def body_coords(p):
    """For points on (or near) the body: s, height share (0 belly, 1 back), and the angle round the
    lower half (0 the belly's middle, +-pi/2 the widest line)."""
    s = np.clip(0.5 - p[:, 0], 0, BODY_END)
    top, bottom, zc, w = TOP(s), BOTTOM(s), WIDEST(s), np.maximum(WIDE(s), 1e-4)
    share = np.clip((p[:, 2] - bottom) / np.maximum(top - bottom, 1e-4), 0, 1)
    under = np.arctan2(p[:, 1] / w, np.maximum(zc - p[:, 2], 0) / np.maximum(zc - bottom, 1e-4) + 1e-6)
    return s, share, under

def coarse_height(p, part):
    """The large forms pressed into (or raised from) the fused body: jaw, eye, blowholes, knobs."""
    h = np.zeros(len(p))
    body = part == 0
    s, share, under = body_coords(p)
    side = smooth(0.3, 0.75, np.abs(p[:, 1]) / np.maximum(WIDE(s), 1e-4))
    # The jaw: the upper jaw sits narrower than the lower lip, which stands out under the line.
    d = p[:, 2] - MOUTH(s)
    head = (1 - smooth(0.195, 0.22, s)) * smooth(-0.004, 0.012, s)
    h += body * head * side * (-0.0050 * np.exp(-(d / 0.0030) ** 2)
                               + 0.0040 * np.exp(-((d + 0.0085) / 0.0075) ** 2)
                               - 0.0042 * smooth(0.0, 0.006, d) * (1 - smooth(0.012, 0.04, d)))
    # The eye: a low mound with the ball in it.
    r = np.hypot(s - EYE[0], p[:, 2] - EYE[1])
    h += body * side * (0.0032 * np.exp(-(r / 0.0085) ** 2) + 0.0016 * np.exp(-(r / 0.0036) ** 2))
    # The blowholes: a raised guard before them, two slits.
    top = smooth(0.5, 0.9, share)
    h += body * top * 0.0085 * np.exp(-((s - 0.170) / 0.022) ** 2 - (p[:, 1] / 0.022) ** 2)
    h -= body * top * 0.0045 * np.exp(-((s - 0.186) / 0.011) ** 2) * np.exp(-((np.abs(p[:, 1]) - 0.0048) / 0.0022) ** 2)
    # A crest down the middle of the rostrum.
    h += body * top * 0.0025 * np.exp(-(p[:, 1] / 0.006) ** 2) * (1 - smooth(0.13, 0.16, s)) * smooth(0.0, 0.02, s)
    for centre, radius, height in KNOBS:
        d2 = ((p - centre) ** 2).sum(axis=1)
        h += body * height * np.exp(-d2 / (radius * radius * 0.55))
    return h

def pleat_field(p):
    """The throat grooves: 0 on a ridge to 1 in a groove, and how strongly they show here."""
    s, share, under = body_coords(p)
    # They fan from the chin and run to the navel; up the sides to under the flipper and the mouth.
    reach = 1.30 - 0.55 * smooth(0.30, 0.56, s)
    show = smooth(0.006, 0.03, s) * (1 - smooth(0.50, 0.585, s)) * (1 - smooth(reach - 0.12, reach, np.abs(under)))
    below_mouth = smooth(0.004, 0.016, MOUTH(np.minimum(s, 0.2)) - p[:, 2]) + smooth(0.19, 0.22, s)
    show *= np.clip(below_mouth, 0, 1)
    count = 13.0   # each side of the middle
    f = (np.abs(under) / 1.30 * count + 0.5) % 1.0
    groove = 1 - smooth(0.0, 0.34, np.abs(f - 0.5) * 2)
    return groove, show

def fine_height(p, part, attr):
    h = np.zeros(len(p))
    body = part == 0
    groove, show = pleat_field(p)
    h -= body * 0.0030 * groove * show
    h += body * 0.0006 * show * (1 - groove)
    # Skin never quite even: slow swells and a fine grain.
    h += 0.0007 * fbm(p * 38.0, 3, 3) + 0.00025 * fbm(p * 220.0, 5, 2)
    # Barnacles: small crowded bumps where they settle.
    h += 0.0016 * barnacles(p, part, attr)
    return h

def barnacles(p, part, attr):
    s, share, under = body_coords(p)
    chin = (part == 0) * (1 - smooth(0.02, 0.07, s)) * (1 - smooth(0.35, 0.6, share))
    knobs = np.zeros(len(p))
    for centre, radius, height in KNOBS[:40]:
        knobs = np.maximum(knobs, np.exp(-((p - centre) ** 2).sum(axis=1) / (radius * radius * 0.5)))
    lead = (part == 1) * (1 - smooth(0.05, 0.16, attr[:, 1])) * smooth(0.15, 0.3, attr[:, 0])
    tips = (part == 2) * smooth(0.72, 0.95, attr[:, 0])
    where = np.clip(chin * 0.9 + knobs * 0.55 * (part == 0) + lead * 0.8 + tips * 0.7, 0, 1)
    cells = vnoise(p * 420.0, 11)
    return smooth(0.66, 0.82, cells) * smooth(0.3, 0.65, where * (0.6 + 0.4 * vnoise(p * 45.0, 13)))

def paint(p, part, attr):
    """Per point: the dark skin's colour (as the screen shows it), how likely the place is white
    (a threshold on it gives one animal's markings), the barnacles, and how deep it lies in a groove."""
    n = len(p)
    s, share, under = body_coords(p)
    body = part == 0
    broad = fbm(p * 7.0, 21, 4)
    mid = fbm(p * 26.0, 22, 4)
    grain = fbm(p * np.array([60.0, 240.0, 240.0]), 23, 3)
    # Dark slate, a little lighter and bluer down the flank; never even.
    tone = 0.185 + 0.05 * (1 - share) * body + 0.030 * broad + 0.022 * mid + 0.010 * grain
    dark = np.stack([tone * 0.93, tone * 1.0, tone * 1.10], axis=-1)
    # Rake marks and scars: thin pale lines, mostly along the body, a few rings.
    lines = np.abs(fbm(p * np.array([9.0, 150.0, 150.0]), 31, 2))
    scratch = (1 - smooth(0.0, 0.035, lines)) * smooth(0.15, 0.5, fbm(p * 5.0, 32, 2))
    rings = np.abs(vnoise(p * 55.0, 33) - 0.5)
    scratch = np.maximum(scratch, (1 - smooth(0.0, 0.012, rings)) * smooth(0.72, 0.8, vnoise(p * 13.0, 34)) * 0.8)
    # White: the throat and belly, less aft; the underside of flippers and flukes.
    edge = 0.34 - 0.10 * smooth(0.3, 0.6, s) - 0.30 * smooth(0.62, 0.82, s)
    white = 0.5 + (edge - share) * 2.6 + 0.20 * broad + 0.10 * mid
    white = np.where(body, white, 0.1)
    fl = part == 1
    under_side = attr[:, 2] < 0
    white = np.where(fl & under_side, 0.92 + 0.05 * mid, white)
    white = np.where(fl & ~under_side, 0.30 + 0.38 * attr[:, 0] + 0.22 * (1 - smooth(0.0, 0.25, attr[:, 1])) + 0.20 * broad + 0.12 * mid, white)
    fk = part == 2
    a, v = attr[:, 0], attr[:, 1]
    below = 0.80 - 0.55 * smooth(0.80, 0.97, a) - 0.50 * smooth(0.70, 0.93, v) - 0.45 * (1 - smooth(0.05, 0.22, a)) + 0.22 * broad + 0.12 * mid
    white = np.where(fk & under_side, below, white)
    white = np.where(fk & ~under_side, 0.12 + 0.1 * broad, white)
    # The eye: dark, in a paler lid.
    r = np.hypot(s - EYE[0], p[:, 2] - EYE[1])
    eye = body * (1 - smooth(0.0028, 0.0040, r)) * smooth(0.5, 0.8, np.abs(p[:, 1]) / np.maximum(WIDE(s), 1e-4))
    lid = body * (1 - smooth(0.004, 0.0075, r)) * (1 - eye)
    dark = dark * (1 - eye[:, None]) + eye[:, None] * np.array([0.03, 0.03, 0.035])
    dark = dark + lid[:, None] * 0.05
    white = white * (1 - eye) * (1 - 0.7 * lid)
    # Inside the mouth's line and the blowholes: dark.
    d = p[:, 2] - MOUTH(s)
    gape = body * (1 - smooth(0.195, 0.22, s)) * np.exp(-(d / 0.0026) ** 2)
    groove, show = pleat_field(p)
    cavity = np.clip(1 - 0.55 * groove * show * body - 0.6 * gape, 0, 1)
    barn = np.maximum(barnacles(p, part, attr), 0.35 * scratch)
    return np.clip(dark, 0, 1), np.clip(white, 0, 1), barn, cavity

# ---------------- build ----------------
log("parts")
body = build_body()
parts = [(body, np.zeros((len(body.data.vertices), 3)), 0)]
for sign in (1, -1):
    o, a = build_flipper(sign); parts.append((o, a, 1))
o, a = build_flukes(); parts.append((o, a, 2))
o, a = build_dorsal(); parts.append((o, a, 3))

def coarse(p, part, attr):
    return coarse_height(p, part)

def painted(p, part, attr):
    dark, white, barn, cavity = paint(p, part, attr)
    skin = mix(dark * 1.5, np.array([0.70, 0.71, 0.69]), smooth(0.46, 0.54, white))
    skin = mix(skin, np.array([0.60, 0.58, 0.51]), np.clip(barn, 0, 1))
    return skin * cavity[:, None]

def chart(centre, normal, part, attr):
    # Body: its left and right halves. Each fin: its two faces.
    left = centre[:, 1] >= 0
    upper = attr[:, 2] >= 0
    c = np.where(left, 0, 1)
    c = np.where(part == 1, 2 + left * 2 + upper, c)
    c = np.where(part == 2, 6 + upper, c)
    c = np.where(part == 3, 8 + left, c)
    return c

def uv(p, c, in_part):
    """The picture is twice as wide as it is high. Left two thirds: the body's two halves unrolled,
    snout to tail along the width, belly to back up each half. Right third: strips for the four
    faces of the flippers, the two of the flukes, and the dorsal fin's sides."""
    s = np.clip(0.5 - p[:, 0], 0, BODY_END)
    zc = WIDEST(s)
    high = np.where(p[:, 2] >= zc, TOP(s) - zc, zc - BOTTOM(s))
    around = np.arctan2((p[:, 2] - zc) / np.maximum(high, 1e-4), np.abs(p[:, 1]) / np.maximum(WIDE(s), 1e-4)) / np.pi + 0.5
    U = 0.02 + s / BODY_END * 1.36
    V = np.where(c == 0, 0.515, 0.02) + 0.465 * np.clip(around, 0, 1)
    fl = in_part(1)(p); fk = in_part(2)(p); do = in_part(3)(p)
    f = (c >= 2) & (c <= 5)
    U = np.where(f, 1.42 + 0.56 * fl[:, 0], U); V = np.where(f, 0.012 + 0.125 * (c - 2) + 0.113 * fl[:, 1], V)
    f = (c == 6) | (c == 7)
    q = np.where(p[:, 1] >= 0, fk[:, 0], -fk[:, 0])
    U = np.where(f, 1.42 + 0.56 * (q + 1) / 2, U); V = np.where(f, 0.515 + 0.16 * (c - 6) + 0.148 * fk[:, 1], V)
    f = c >= 8
    U = np.where(f, 1.42 + 0.29 * (c - 8) + 0.26 * do[:, 1], U); V = np.where(f, 0.84 + 0.15 * do[:, 0], V)
    return np.stack([U / 2, V], axis=1)

# ---------------- bones and motion ----------------
R = Rig()
AXIS = lambda s: (0.5 - s, 0.0, float(WIDEST(min(s, 0.97))))
R.bone("body", None, AXIS(0.40))
R.bone("head", "body", AXIS(0.24))
TAIL_S = [0.52, 0.64, 0.75, 0.85, 0.925]
TAIL = R.chain("tail", "body", [AXIS(s) for s in TAIL_S])
FLUKE = {}
for side, sg in (("L", 1), ("R", -1)):
    FLUKE[side] = R.bone("fluke" + side, TAIL[-1], (0.5 - 0.965, 0.075 * sg, 0.0))
SPAN = {sg: unit([-0.46, 0.80 * sg, -0.36]) for sg in (1, -1)}
FLIP = {}
for side, sg in (("L", 1), ("R", -1)):
    root = np.array([0.5 - FLIPPER_ROOT_S - 0.012, 0.066 * sg, -0.066])
    FLIP[side] = R.chain("flipper" + side, "body", [root + SPAN[sg] * d for d in (0.0, 0.11, 0.21)])

def weights(p, part, attr):
    s = 0.5 - p[:, 0]
    spine = share(np.where(part == 2, np.minimum(s, 0.95), s), [0.0, 0.30] + TAIL_S)
    w = dict(zip(["head", "body"] + TAIL, spine))
    out = np.where(part == 2, smooth(0.28, 0.75, attr[:, 0]), 0.0)
    for side, sg in (("L", 1), ("R", -1)):
        own = p[:, 1] * sg > 0
        w["fluke" + side] = out * own
        u = np.where((part == 1) & own, attr[:, 0], 0.0)
        hold = np.where((part == 1) & own, smooth(0.02, 0.17, u), 0.0)
        for name, k in zip(FLIP[side], share(u, [0.0, 0.40, 0.70])):
            w[name] = hold * k
    held = sum(w[n] for side in "LR" for n in FLIP[side]) + out
    for n in ["head", "body"] + TAIL:
        w[n] = w[n] * (1 - held)
    return w

SPINE_X = [0.5 - s for s in [0.24, 0.40] + TAIL_S + [1.0]]
def stroke(size, breathe):
    """One beat of the flukes: a slow wave that grows towards the tail, the flippers steering."""
    def pose(t):
        amp = lambda s: size * (0.010 + 0.105 * smooth(0.25, 1.0, s) ** 1.5)
        z = lambda s: amp(s) * math.sin(t - 2.6 * (s - 0.40))
        rest = np.array([[0.5 - s, 0, 0] for s in [0.40] + TAIL_S + [1.0]])
        aim = rest.copy(); aim[:, 2] = [z(s) for s in [0.40] + TAIL_S + [1.0]]
        own = follow(rest, aim, "y")
        out = {"body": Pose(rot=turn("y", 0.35 * size * 0.10 * math.cos(t)) @ own[0], loc=(0, 0, z(0.40))),
               "head": Pose(rot=turn("y", -0.055 * size * math.cos(t + 0.5)))}
        for n, q in zip(TAIL, own[1:]):
            out[n] = Pose(rot=q)
        # The flukes lag behind the tail: they give way to the water on every stroke.
        give = -0.30 * size * math.cos(t - 2.6 * 0.6 - 0.2)
        for side, sg in (("L", 1), ("R", -1)):
            out["fluke" + side] = Pose(rot=turn("y", give * 0.55) @ turn("x", sg * give * 0.35))
            for i, n in enumerate(FLIP[side]):
                lift = breathe * (0.10, 0.07, 0.08)[i] * math.sin(t - 0.6 - 0.7 * i)
                twist = breathe * (0.07, 0.0, 0.0)[i] * math.cos(t - 0.6)
                out[n] = Pose(rot=turn("x", sg * lift) @ turn("y", twist))
        return out
    return pose

finish("humpback", STAGE, parts, coarse, fine_height, painted, chart, uv, R, weights,
       [Clip("swim", 4.0, 16, stroke(1.0, 1.0)), Clip("idle", 8.0, 16, stroke(0.28, 1.5))], near=3300, far=450)
