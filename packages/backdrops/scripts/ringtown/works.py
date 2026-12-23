"""What stands in the station's works: the frame of a tower that algae grow in, from its plinth to the lid
the pipe leaves by. Its glass and what is in it are drawn by ../../src/parts/ringtown/algae-glsl.ts."""
import math

from base import smooth
from kit import TAU, Mesh, Stuff, V, black, chrome, chrome_dark, graphite, ink, steel_light

FLOOR = ("floor",)
SHELL = ink(204, 208, 206, stuff=Stuff.PLASTIC)
SHELL_LOW = ink(150, 156, 158, stuff=Stuff.PLASTIC)
BLUE = ink(92, 122, 140, stuff=Stuff.PLASTIC)
HANDLE = ink(176, 128, 86, stuff=Stuff.PLASTIC)
LIGHT = ink(170, 206, 150, glow=0.87)
READY = ink(150, 206, 170, glow=1.0)

# The glass: how thick it is, and from where to where it stands (../../src/parts/ringtown/making.ts).
GLASS, LOW, HIGH = 0.55, 0.7, 6.9


def flange(m, y, up, bolts=8, sides=18):
    """A ring that holds the glass, its bolts round it; `up`: which way the glass goes on."""
    a, b = (y, y + 0.075) if up > 0 else (y - 0.075, y)
    m.turned((0, 0, 0), [(GLASS + 0.004, a), (0.7, a), (0.7, b), (GLASS + 0.004, b)], sides,
             chrome_dark, smooth=20)
    top = b if up > 0 else a
    bolt = Mesh()
    bolt.turned((0, 0, 0), [(0.02, 0.0), (0.02, 0.02), (0.0, 0.02)], 5, steel_light, smooth=40)
    m.repeat(bolt, [(math.sin(TAU * (i + 0.5) / bolts) * 0.645, top if up > 0 else top - 0.0, math.cos(TAU * (i + 0.5) / bolts) * 0.645,
                     TAU * i / bolts, 0 if up > 0 else math.pi, 1.0, 0.9) for i in range(bolts)])


def reactor(far):
    """1.4 m across, 7.65 m high."""
    m = Mesh()
    if far:
        m.turned((0, 0, 0), [(0.68, 0.0), (0.68, 0.7), (0.0, 0.7)], 10, SHELL, smooth=40)
        m.turned((0, 0, 0), [(0.0, 6.9), (0.68, 6.9), (0.66, 7.25), (0.2, 7.5), (0.13, 7.65), (0.0, 7.65)], 10, SHELL, smooth=40)
        m.turned((0, 0, 0), [(0.605, 3.72), (0.605, 3.8)], 10, chrome_dark, smooth=40)
        return m, dict(planes=FLOOR, reach=0.4)
    # The plinth: a foot of rubber, a shell in two sheets, a band of light under the ring.
    m.turned((0, 0, 0), [(0.64, 0.0), (0.64, 0.05)], 20, black, smooth=60)
    m.turned((0, 0, 0), [(0.68, 0.05), (0.68, 0.308)], 20, SHELL_LOW, smooth=25)
    m.turned((0, 0, 0), [(0.665, 0.308), (0.665, 0.322)], 20, black, smooth=60)
    m.turned((0, 0, 0), [(0.68, 0.322), (0.68, 0.556)], 20, SHELL, smooth=25)
    m.turned((0, 0, 0), [(0.655, 0.556), (0.655, 0.6)], 20, LIGHT, smooth=60)
    m.turned((0, 0, 0), [(0.655, 0.6), (0.68, 0.6), (0.68, 0.625)], 18, SHELL, smooth=25)
    flange(m, 0.625, 1)
    # Its board: a dial, a screen, two keys; a door below with a slot.
    m.box((-0.2, 0.345, 0.62), (0.2, 0.53, 0.715), graphite, chamfer=0.012, skip="-z")
    m.box((-0.175, 0.375, 0.71), (0.02, 0.505, 0.719), black, skip="-z")
    m.box((-0.165, 0.42, 0.715), (-0.05, 0.49, 0.7205), ink(132, 190, 176, glow=0.6), skip="-z")
    for i, high in enumerate((0.034, 0.058, 0.046, 0.066)):
        m.box((-0.036 + 0.013 * i, 0.42, 0.715), (-0.028 + 0.013 * i, 0.42 + high, 0.7205), LIGHT, skip="-z")
    m.turned((0.105, 0.44, 0.712), [(0.058, 0.0), (0.058, 0.016), (0.048, 0.016), (0.0, 0.01)], 10, [chrome, chrome, ink(206, 206, 196, stuff=Stuff.PLASTIC)],
             axis=(0, 0, 1), smooth=30)
    m.box((0.102, 0.434, 0.722), (0.108, 0.478, 0.7245), ink(160, 74, 56, stuff=Stuff.PLASTIC), skip="-z")
    for i, paint in enumerate((READY, HANDLE)):
        m.turned((-0.15 + 0.05 * i, 0.392, 0.715), [(0.013, 0.0), (0.013, 0.007), (0.0, 0.009)], 6, paint, axis=(0, 0, 1), smooth=40)
    # The tap one draws from, beside it: out of the plinth, down, with its lever.
    a = 0.62
    out = V((math.sin(a), 0, math.cos(a)))
    m.turned(out * 0.668 + V((0, 0.43, 0)), [(0.045, 0.0), (0.045, 0.02), (0.0, 0.02)], 8, chrome_dark, axis=out, smooth=30)
    m.tube(smooth([out * 0.68 + V((0, 0.43, 0)), out * 0.76 + V((0, 0.43, 0)), out * 0.8 + V((0, 0.405, 0)), out * 0.805 + V((0, 0.34, 0))], 2), 0.017, 6, chrome,
           cap1=True)
    m.tube([out * 0.735 + V((0, 0.43, 0)), out * 0.735 + V((0, 0.49, 0))], 0.009, 6, chrome)
    m.tube([out * 0.735 + V((0, 0.488, 0)) - V((out.z, 0, -out.x)) * 0.05, out * 0.735 + V((0, 0.488, 0)) + V((out.z, 0, -out.x)) * 0.05], 0.009, 6, HANDLE,
           cap0=True, cap1=True)
    # What feeds it goes back to the wall: two pipes one over the other, a wheel on the upper.
    for y, r, paint in ((0.2, 0.06, BLUE), (0.44, 0.045, SHELL)):
        m.tube([(-0.24, y, -0.6), (-0.24, y, -1.12)], r, 9, paint)
        for z in (-0.68, -0.84):
            m.turned((-0.24, y, z), [(r, 0.0), (r + 0.026, 0.0), (r + 0.026, 0.02)], 9, chrome_dark, axis=(0, 0, -1), smooth=20)
    m.tube([(-0.24, 0.48, -0.77), (-0.24, 0.57, -0.77)], 0.011, 6, chrome)
    m.torus((-0.24, 0.575, -0.77), 0.062, 0.009, 10, 4, HANDLE, axis=(0, 1, 0))
    for k in range(3):
        t = TAU * k / 3
        m.tube([(-0.24, 0.575, -0.77), (-0.24 + math.sin(t) * 0.062, 0.575, -0.77 + math.cos(t) * 0.062)], 0.006, 4, HANDLE)
    # Three rods that bear the lid, and the two clamps that hold the glass between them.
    spots = [TAU * (k + 0.5) / 3 for k in range(3)]
    for t in spots:
        at = (math.sin(t) * 0.655, math.cos(t) * 0.655)
        m.tube([(at[0], 0.69, at[1]), (at[0], HIGH - 0.06, at[1])], 0.017, 5, chrome)
    for y in (2.7, 4.8):
        m.turned((0, y, 0), [(GLASS + 0.006, 0.0), (GLASS + 0.036, 0.0), (GLASS + 0.036, 0.055), (GLASS + 0.006, 0.055)], 18,
                 chrome_dark, smooth=20)
        for t in spots:
            way = V((math.sin(t), 0, math.cos(t)))
            m.beam(way * (GLASS + 0.03) + V((0, y + 0.027, 0)), way * 0.672 + V((0, y + 0.027, 0)), 0.05, 0.04, chrome_dark, caps=True)
    # The lid: its ring, a dome in two steps, a valve that lets the air off, and the pipe's collar.
    flange(m, HIGH + 0.075, -1)
    m.turned((0, 0, 0), [(0.68, 6.975), (0.68, 7.1)], 20, SHELL, smooth=25)
    m.turned((0, 0, 0), [(0.655, 7.1), (0.655, 7.13)], 20, LIGHT, smooth=60)
    m.turned((0, 0, 0), [(0.68, 7.13), (0.66, 7.24), (0.52, 7.36), (0.2, 7.45)], 20, SHELL, smooth=40)
    m.turned((0, 0, 0), [(0.2, 7.44), (0.2, 7.5), (0.142, 7.51), (0.142, 7.65)], 14, chrome_dark, smooth=25)
    m.turned((0.36, 7.4, 0.2), [(0.05, 0.0), (0.05, 0.08), (0.03, 0.09), (0.045, 0.15), (0.0, 0.165)], 8, chrome, smooth=30)
    return m, dict(planes=FLOOR, reach=0.35)


makers = {"reactor": reactor}
