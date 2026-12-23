"""In-place two-step clips. Y up, +Z forward, angles in degrees, distances in mm."""

import numpy as np
from model import COLLECTIONS, arc, inv, motion, mv, norm, rot, step, unit
from scipy.integrate import cumulative_trapezoid
from scipy.interpolate import CubicHermiteSpline, CubicSpline
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation as Rot
from smooth import swing


def periodic(t, points):
    xx, yy = np.array(points).T
    return CubicSpline(xx, yy, bc_type="periodic")(t % 1)


def hermite(x, points):
    xx, y, d = np.array(points).T
    return CubicHermiteSpline(xx, y, d)(np.clip(x, xx[0], xx[-1]))


def heel_to_toe(shoes, side):
    # Rolling contact of the actual outsole. The vertical clearance is its support
    # function. Its integral is the ankle travel needed to keep contact stationary.
    q = shoes.v[shoes.v[:, 0] * side > 0, 1:] - [102, 14]
    q = q[ConvexHull(q).vertices]
    a = np.linspace(-26, 90, 2321)
    t = np.deg2rad(a)
    height = -np.min(
        np.cos(t[:, None]) * q[:, 0] - np.sin(t[:, None]) * q[:, 1], axis=1
    )
    travel = cumulative_trapezoid(height, t, initial=0)
    travel -= np.interp(0, a, travel)
    return lambda pitch: (np.interp(pitch, a, height), np.interp(pitch, a, travel))


def interp(A, B, t):
    return (
        Rot.from_rotvec(
            Rot.from_matrix(B @ inv(A)).as_rotvec() * np.asarray(t)[..., None]
        ).as_matrix()
        @ A
    )


def make_leg(m, p, r, side, s, t, c, run, shoes):
    root = p["Root"] + p["Hips"]
    turn = r["Hips"]
    hip = root + mv(turn, m.bind["Thigh" + s])
    a, b = m.bind["Shin" + s], m.bind["Foot" + s]
    l1, l2 = norm(a), norm(b)
    d = 2 * c["stepMm"]
    ground = heel_to_toe(shoes, side)
    if run:
        off = 0.375
        rollCurve = [
            (0, -6),
            (0.06, 0),
            (0.145, 0),
            (0.218, 4),
            (0.29, 17),
            (0.34, 36),
            (0.375, 54),
            (0.443, 67),
            (0.55, 62),
            (0.655, 46),
            (0.765, 22),
            (0.86, 0),
            (0.93, -10),
            (1, -6),
        ]
        pitch = periodic(t, rollCurve)
        h, roll = ground(pitch)
        strike = 252
        z = strike - d * t + roll

        def end(x):
            angle = lambda t: periodic(np.array([t]), rollCurve)[0]

            def f(u):
                return strike - d * u + ground(angle(u))[1]

            return x, f(x), (f(x + 1.0e-4) - f(x - 1.0e-4)) / 2.0e-4

        z = np.where(
            t <= off,
            z,
            hermite(
                t,
                [
                    end(off),
                    (0.485, -448, -440),
                    (0.54, -450, 470),
                    (0.635, -340, 1860),
                    (0.718, -145, 2650),
                    (0.81, 105, 2470),
                    (0.9, 258, 700),
                    (0.939, 274, 0),
                    (1, *end(0)[1:]),
                ],
            ),
        )
        lift = hermite(
            t,
            [
                (off, 0, 0),
                (0.428, 59, 1660),
                (0.5, 179, 1370),
                (0.57, 225, 0),
                (0.674, 149, -1190),
                (0.75, 79, -650),
                (0.853, 38, -280),
                (0.948, 21, -340),
                (1, 0, 0),
            ],
        )
    else:
        off = 0.585
        pitch = periodic(
            t,
            [
                (0, -13),
                (0.09, 0),
                (0.17, 0),
                (0.268, 0),
                (0.31, 0.8),
                (0.38, 5.8),
                (0.437, 13.5),
                (0.49, 23.5),
                (0.54, 36),
                (off, 51),
                (0.622, 58),
                (0.693, 44),
                (0.76, 22),
                (0.831, 2),
                (0.938, -16),
                (1, -13),
            ],
        )
        h, roll = ground(pitch)
        strike = 308
        z = strike - d * t + roll + d * step(off, 1, t)
        lift = hermite(
            t,
            [
                (off, 0, 0),
                (0.646, 17, 355),
                (0.715, 34, 0),
                (0.81, 21, -62),
                (0.89, 16, -5),
                (0.925, 14, -128),
                (0.977, 7, -237),
                (1, 0, 0),
            ],
        )
    # Internal swing travels just outside the line of support.
    x = side * (
        c["trackMm"] / 2
        + (12 if run else 40) * step(off, 0.785, t) * step(0.97, 0.82, t)
    )
    ankle = np.column_stack([x, h + lift, z])
    ankle = swing(ankle, hip, t, off, h, np.array([side * 0.048, 0, 1]), l1, l2)
    path = ankle - hip
    reach = norm(path)
    axis = unit(path)
    if np.max(reach) > l1 + l2 - 0.5:
        raise ValueError(
            "Stride exceeds the available reach. Reduce step length or hip height."
        )
    along = (l1 * l1 - l2 * l2 + reach**2) / (2 * reach)
    plane = np.broadcast_to(np.array([side * 0.048, 0, 1]), path.shape)
    pole = unit(plane - axis * (axis * plane).sum(1, keepdims=True))
    depth = np.sqrt(np.maximum(0, l1 * l1 - along**2))
    knee = hip + along[:, None] * axis + depth[:, None] * pole
    # No twist around a bent lower leg. The knee tracks in front of the foot.
    thigh = arc(a, knee - hip)
    shin = arc(mv(thigh, b), ankle - knee) @ thigh
    r["Thigh" + s] = inv(turn) @ thigh
    r["Shin" + s] = inv(thigh) @ shin
    r["Foot" + s] = inv(shin) @ rot("x", pitch)
    p["Shin" + s][:] = a
    p["Foot" + s][:] = b
    return knee


def make_arm(m, p, r, side, s, t, c, run):
    # Aim upper arm from shoulder, then flex the elbow. The elbow is outside the
    # wrist on the forward swing of a run, and the hand is carried across the body.
    uu = 2 * np.pi * t
    phase = np.cos(uu - (0.32 if run else 0.18))
    lag = np.sin(uu - 0.18)
    world = m.world(p, r)
    a, b = m.bind["Forearm" + s], m.bind["Wrist" + s]
    parentR = world["Shoulder" + s][1]
    shoulder = world["UpperArm" + s][0]
    if run:
        swing = 11 + c["armSwing"] * phase
        lower = swing - c["elbow"] - 4 * phase + 3 * lag
        elbowX = side * (183 + 12 * phase + c["armsOutMm"])
        wristX = side * (169 + 69 * phase + 8 * lag + c["armsOutMm"])
    else:
        swing = 6.5 + c["armSwing"] * phase
        lower = swing - c["elbow"] - 4 * phase + 5 * lag
        elbowX = side * (174 + 5 * phase + c["armsOutMm"] * 0.5)
        wristX = side * (269 + 9 * phase - 16 * phase**2 + 6 * lag + c["armsOutMm"])

    def point(dx, ang, L):
        length = np.sqrt(L**2 - dx**2)
        angle = np.deg2rad(ang)
        return np.column_stack([dx, -length * np.cos(angle), -length * np.sin(angle)])

    upper = point(elbowX - shoulder[:, 0], swing, norm(a))
    low = point(wristX - elbowX, lower, norm(b))

    # Use the world sagittal swing after the lateral lift to avoid forearm roll.
    def aim(src, dst, ang):
        return rot("x", ang) @ arc(src, mv(rot("x", -ang), dst))

    ua = aim(a, upper, swing)
    fa = aim(b, low, lower)
    if run:
        wr = (
            rot("y", -side * 12 * (1 - phase) * 0.5)
            @ rot("x", lower - 5 * lag)
            @ rot("z", -side * (24 - 19 * phase - 4 * lag))
        )
    else:
        wr = (
            rot("y", -side * 3 * (1 - phase) * 0.5)
            @ rot("x", lower + 4 * lag)
            @ rot("z", -side * (12.5 - 6 * lag - 3 * phase))
        )
    r["UpperArm" + s] = inv(parentR) @ ua
    r["Forearm" + s] = inv(ua) @ fa
    r["Twist" + s] = rot("y", side * (4 if run else 2) + 0 * t)
    r["Wrist" + s] = inv(fa) @ wr
    r["ElbowFold" + s] = inv(ua) @ interp(ua, fa, 0.5)
    # Relax the fingertips, curling each joint progressively towards the palm.
    for j, digit in enumerate(["Index", "Middle", "Ring", "Little"]):
        for k, curl in enumerate(([35, 57, 31] if run else [7, 12, 6]), 1):
            r[digit + str(k) + s] = rot("z", -side * (curl + 1.5 * j + 0.9 * lag))
    for k in range(1, 4):
        r["Thumb" + str(k) + s] = rot(
            "y", -side * ((14 if run else 6) if k == 1 else 4) + 0 * t
        ) @ rot("z", -side * (9 if run else 4) + 0 * t)


def cycle(m, name, raw, c):
    run = name == "run"
    # Retain the original skeleton, two-step cadence and secondary motion as a
    # reference. Phase zero is now the left heel strike instead of mid-swing.
    p, r, u = motion(m, raw)
    t = u / (2 * np.pi)
    n = len(u)
    base = np.arange(n)
    ii = (base + (n - 1) // 4) % (n - 1)
    for k in r:
        r[k] = r[k][ii]
    if run:
        # Ballistic centre of mass between toe-off and the next foot strike.
        k = 9810 / (c["stepsPerSecond"] ** 2 * c["bounceMm"])
        contact = 1 - 0.5 * k * 0.125**2
        hip = hermite(
            (2 * t) % 1,
            [
                (0, contact, -k * 0.125),
                (0.345, 0, 0),
                (0.75, contact, k * 0.125),
                (0.875, 1, 0),
                (1, contact, -k * 0.125),
            ],
        )
    else:
        hip = periodic(
            2 * t,
            [
                (0, 0.1),
                (0.103, 0),
                (0.3, 0.44),
                (0.505, 1),
                (0.693, 0.63),
                (0.87, 0.21),
                (1, 0.1),
            ],
        )
    p["Root"][:] = 0.0
    p["Hips"][:, 1] = c["hipLowMm"] + c["bounceMm"] * hip
    p["Hips"][:, 0] = c["swayMm"] * np.sin(u + (0.45 if run else -0.05))
    yaw = -c["pelvisYaw"] * np.cos(u + 0.13)
    roll = (1.25 if run else 2.3) * np.sin(u + (0.55 if run else 0.12))
    r["Hips"] = rot("y", yaw) @ rot("z", roll)
    lean = c["lean"] + (0.95 if run else 0.48) * np.sin(2 * u - 0.7)
    counter = (8 if run else 5.25) * np.cos(u - 0.28)
    spine = (
        rot("y", 0.38 * (counter + yaw)) @ rot("x", lean * 0.6) @ rot("z", roll * 0.1)
    )
    chest = rot("y", counter) @ rot("x", lean) @ rot("z", -roll * 0.43)
    r["Spine"] = inv(r["Hips"]) @ spine
    r["Chest"] = inv(spine) @ chest
    r["Thorax"][:] = np.eye(3)
    head = (
        rot("y", counter * 0.18)
        @ rot("x", lean * 0.28 + 0.54 * np.sin(2 * u - 1.6))
        @ rot("z", -0.35 * roll)
    )
    neck = interp(chest, head, 0.50)
    r["Neck"] = inv(chest) @ neck
    r["Head"] = inv(neck) @ head
    for k in ["Hair_L", "Hair_R", "Bob", "Ahoge", "Ribbon"]:
        # Retain the Eumenes secondary motion at a smaller amplitude, with a delay
        # for the ends of the hair as the head rises.
        amt = {"Bob": 0.32, "Ahoge": 0.50, "Ribbon": 0.22}.get(k, 0.39)
        lag = {"Bob": 0.12, "Ahoge": 0.095, "Ribbon": 0.07}.get(k, 0.09)
        r[k] = interp(np.eye(3), r[k][(base - round(lag * (n - 1))) % (n - 1)], amt)
    shoes = m.mesh(COLLECTIONS["shoes"])
    knees = {}
    for side, s in [(1, "_L"), (-1, "_R")]:
        x = (t + (0.5 if side < 0 else 0)) % 1
        knees[s] = make_leg(m, p, r, side, s, x, c, run, shoes)
        make_arm(m, p, r, side, s, x, c, run)
        r["Loop" + s] = rot(
            "x", (0.85 if run else 0.45) * np.sin(2 * u - 0.8) + 0.5
        ) @ rot("y", side * 0.48 * np.sin(u - 0.55))
        r["Hem" + s] = rot("x", (-side * np.cos(u + 0.14) * (2 if run else 1.1)))
    r["Skirt"] = rot("y", -yaw * 0.38) @ rot("z", -roll * 0.55)
    r["Ties"] = (
        rot("y", -yaw * 0.41)
        @ rot("x", c["ribbonLift"] + c["ribbonSwing"] * np.sin(2 * u - 1.55))
        @ rot("z", (0.92 if run else 0.68) * np.sin(u - 0.84))
    )
    p["Ties"][:, 2] -= 9 if run else 6
    return p, r, knees, t
