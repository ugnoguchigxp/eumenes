/** The lifts under the shaft: each a tube of glass on a frame of steel, and a cabin that comes down it from the ring's axis and goes up again. */
import { Sign, type Side, type Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import { tones, type Draft } from "./frame";
import { Kind, LIFT, accents } from "./kinds";

/** Metres from the shaft's middle to a lift's, along the way and across it. */
export const OFF = 3.9;
/** What a part goes with, in place of a board's sign: the cabin, or one of the doors' two leaves. The lift's number is added. */
export const Rides = { cabin: 100, left: 110, right: 120 } as const;
/** How wide the way in is. */
const DOOR = 1.2;
/** A board's flag, in twentieths: chevrons for its pictogram (../megacity/signs.ts). */
const CHEVRONS = 7;

/**
 * When a cabin is where. `cabinAt`: metres above the hall's floor; `doorsAt`: how far its doors are
 * open. Each lift has its own time for a round, so that some are down while others are up.
 */
export const liftGlsl = /* glsl */ `
float liftRound(int i) {
	return fract(uClock / (62.0 + 7.0 * float(i)) + 0.29 * float(i));
}
float cabinAt(int i) {
	float t = liftRound(i);
	float x = clamp((t - 0.42) / 0.26, 0.0, 1.0) - clamp((t - 0.72) / 0.28, 0.0, 1.0);
	return 320.0 * x * x * x * (x * (6.0 * x - 15.0) + 10.0);
}
float doorsAt(int i) {
	float t = liftRound(i);
	return smoothstep(0.02, 0.05, t) * (1.0 - smoothstep(0.37, 0.4, t));
}
`;
/** For the vertices of all that is built in the ring: what rides moves in `p`. */
export const rideGlsl = /* glsl */ `
	if (aRoad.w > ${Rides.cabin - 0.5}) {
		int part = int(aRoad.w + 0.5) - ${Rides.cabin};
		int which = part - part / 10 * 10;
		if (part < 10) {
			// (Out of the hall it is the shaft's own picture that shows it: shaftUp, ./wall-glsl.ts.)
			float h = cabinAt(which);
			p.y += h;
			if (h > 20.0) p = vec3(0.0);
		} else p.z += (part < 20 ? -1.0 : 1.0) * ${(DOOR / 2 - 0.04).toFixed(2)} * doorsAt(which);
	}
`;

/** Puts something on each of an octagon's sides, `apart` metres from its middle: `yaw` turns a box along it. The fifth side looks back along the way. */
function sidesOf(
	s: number,
	u: number,
	apart: number,
	put: (s: number, u: number, yaw: number, k: number) => void,
) {
	for (let k = 0; k < 8; k++) {
		const a = (k * Math.PI) / 4;
		put(s + Math.cos(a) * apart, u + Math.sin(a) * apart, a + Math.PI / 2, k);
	}
}
const sideOf = (apart: number) => 2 * apart * Math.tan(Math.PI / 8);
const FRONT = 4;

/** What rides: a floor with a lamp under it, a rail to hold on to, a panel of buttons, and a ceiling that is all light. */
function cabin(d: Draft, s: number, u: number, which: number) {
	const rides = { sign: Rides.cabin + which };
	const disc = (
		h: number,
		wide: number,
		high: number,
		tint: Tint = tones.grey,
	) => d.round(s, u, h, [wide, high, wide], Kind.metal, tint, rides);
	d.round(s, u, 0.07, [1.5, 0.03, 1.5], Kind.lamp, tones.warm, rides);
	disc(0.1, 2.34, 0.1, tones.dark);
	disc(0.2, 2.2, 0.02, tones.pale);
	d.round(s, u, 2.45, [1.3, 0.03, 1.3], Kind.lamp, soft, rides);
	disc(2.48, 2.34, 0.12, tones.white);
	// Above it what it hangs by.
	d.box(s, u, 2.6, [0.34, 0.26, 1.7], Kind.metal, tones.dark, rides);
	disc(2.86, 0.5, 0.16, tones.grey);
	sidesOf(s, u, 1.06, (x, z, yaw, k) => {
		const at = { ...rides, yaw };
		const wide = sideOf(1.06);
		if (k === FRONT) return;
		const beside = Math.abs(k - FRONT) === 1;
		d.box(x, z, 0.22, [wide, 0.16, 0.04], Kind.metal, tones.dark, at);
		if (beside) return;
		// Panels to the height of one's hips, and the rail above them.
		d.box(x, z, 0.38, [wide - 0.04, 0.62, 0.03], Kind.metal, wood, at);
		d.box(x, z, 1.08, [wide, 0.05, 0.06], Kind.metal, tones.white, at);
	});
	for (let k = 0; k < 8; k++) {
		const a = ((k + 0.5) * Math.PI) / 4;
		const [x, z] = [s + 1.12 * Math.cos(a), u + 1.12 * Math.sin(a)];
		d.box(x, z, 0.2, [0.05, 2.26, 0.05], Kind.metal, tones.pale, {
			...rides,
			yaw: a,
		});
	}
	const panel = [s - 0.62, u + 0.86] as const;
	const turned = { ...rides, yaw: -Math.PI / 4 };
	d.box(...panel, 0.95, [0.3, 0.72, 0.05], Kind.metal, tones.dark, turned);
	d.box(...panel, 1.2, [0.18, 0.34, 0.07], Kind.lamp, accents.clinic, turned);
}
const wood = [0.4, 0.345, 0.29] as const;
const soft = [0.62, 0.56, 0.46] as const;

/** The way in: jambs into which two leaves of glass slide, a hood with a lamp under it, a board over it, and a post to call the lift by. */
function doorway(d: Draft, s: number, u: number, side: Side, which: number) {
	const face = s - 1.5;
	for (const across of [-1, 1] as const) {
		const jamb = u + across * (DOOR / 2 + 0.3);
		d.box(face, jamb, 0.06, [0.24, 2.6, 0.6], Kind.metal, tones.white);
		// A line of light up each, on the side of the door.
		d.box(
			face - 0.13,
			u + across * (DOOR / 2 + 0.06),
			0.2,
			[0.03, 2.3, 0.04],
			Kind.lamp,
			accents.lift,
		);
		d.box(
			face,
			u + (across * DOOR) / 4,
			0.21,
			[0.04, 2.33, DOOR / 2],
			Kind.glass,
			tones.grey,
			{ flag: LIFT, sign: (across < 0 ? Rides.left : Rides.right) + which },
		);
	}
	d.box(face, u, 2.54, [0.3, 0.62, 2.4], Kind.metal, tones.white);
	d.box(
		face - 0.17,
		u - 0.2,
		2.66,
		[0.05, 0.38, 1.5],
		Kind.sign,
		accents.lift,
		{
			sign: Sign.head,
			flag: CHEVRONS / 20,
		},
	);
	// Up and down, each a bent stroke of light on a dark plate.
	d.box(
		face - 0.16,
		u + 0.86,
		2.66,
		[0.04, 0.38, 0.54],
		Kind.metal,
		tones.dark,
	);
	for (const [i, way] of [1, -1].entries())
		for (const half of [-1, 1])
			d.box(
				face - 0.185,
				u + 0.73 + i * 0.26 + half * 0.045,
				2.83,
				[0.09, 0.045, 0.04],
				Kind.lamp,
				accents.lift,
				{ yaw: Math.PI / 2, shear: -half * way * 0.9 },
			);
	d.box(face - 0.45, u, 3.16, [1.2, 0.08, 2.7], Kind.metal, tones.pale);
	d.box(face - 0.5, u, 3.13, [0.7, 0.03, 2.2], Kind.lamp, tones.day);
	// Before it the floor is ribbed, for feet to find the way.
	d.box(face - 0.75, u, 0, [1.2, 0.02, DOOR + 0.5], Kind.metal, tones.dark);
	for (let k = 0; k < 4; k++)
		d.box(
			face - 0.35 - k * 0.26,
			u,
			0.02,
			[0.1, 0.012, DOOR + 0.3],
			Kind.metal,
			tones.pale,
		);
	const post = [face - 0.75, u + side * 1.35] as const;
	d.box(...post, 0, [0.16, 1.08, 0.2], Kind.metal, tones.dark);
	d.box(...post, 1.08, [0.22, 0.04, 0.26], Kind.metal, tones.white);
	d.box(
		post[0] - 0.09,
		post[1],
		0.78,
		[0.02, 0.2, 0.1],
		Kind.lamp,
		accents.clinic,
	);
}

/** One of the four, under a ceiling `high` above the floor; `side`: that of the way it stands on. */
export function liftAt(
	d: Draft,
	s: number,
	u: number,
	side: Side,
	which: number,
	high: number,
) {
	const apart = 1.42;
	const [wide, tiers] = [sideOf(apart), 4];
	const from = 3.2;
	const tier = (high - from) / (tiers - 1);
	// Its foot is level with the floor, but for a line of light round it.
	d.round(s, u, 0, [3.5, 0.03, 3.5], Kind.lamp, accents.lift);
	d.round(s, u, 0, [3.36, 0.06, 3.36], Kind.metal, tones.grey);
	for (let t = 0; t < tiers; t++) {
		// (Glass this near the floor would be taken for a window in it: ./frame.ts.)
		const [low, tall] = t ? [from + (t - 1) * tier, tier] : [0.24, from - 0.24];
		sidesOf(s, u, apart, (x, z, yaw, k) => {
			if (t || k !== FRONT)
				d.box(x, z, low, [wide, tall, 0.04], Kind.glass, tones.grey, {
					flag: LIFT,
					yaw,
				});
			if (!t && k !== FRONT)
				d.box(x, z, 0.06, [wide + 0.05, 0.2, 0.14], Kind.metal, tones.white, {
					yaw,
				});
			// The band between two tiers: a flat hoop, and a thinner one that stands out.
			d.box(
				x,
				z,
				low + tall - 0.14,
				[wide + 0.05, 0.24, 0.12],
				Kind.metal,
				tones.white,
				{ yaw },
			);
			d.box(
				x + (x - s) * 0.05,
				z + (z - u) * 0.05,
				low + tall - 0.05,
				[wide + 0.1, 0.05, 0.08],
				Kind.metal,
				tones.grey,
				{ yaw },
			);
		});
	}
	// Posts at its corners; behind, the two rails the cabin runs on, held at every band.
	const corner = apart / Math.cos(Math.PI / 8);
	for (let k = 0; k < 8; k++) {
		const a = ((k + 0.5) * Math.PI) / 4;
		d.box(
			s + corner * Math.cos(a),
			u + corner * Math.sin(a),
			0.06,
			[0.11, high - 0.06, 0.11],
			Kind.metal,
			tones.pale,
			{ yaw: a },
		);
	}
	for (const across of [-1, 1]) {
		const rail = u + across * 1.27;
		d.box(s, rail, 0.06, [0.05, high, 0.12], Kind.metal, tones.dark);
		d.box(s, rail, 0.06, [0.16, high, 0.03], Kind.metal, tones.grey);
		for (let t = 0; t < tiers; t++)
			d.box(
				s,
				rail + across * 0.06,
				from + t * tier - 0.12,
				[0.34, 0.16, 0.12],
				Kind.metal,
				scale(tones.dark, 0.9),
			);
	}
	cabin(d, s, u, which);
	doorway(d, s, u, side, which);
	d.hold(s - 0.6, u, 4.6, 3.6);
	d.foot(s, u, [3.2, 3.2, 1.2], tones.pale);
	d.glow(side, s - 1.5, s + 1.5, 0.2, 3, tones.warm, 0.35);
}
