/** Things built of boxes that stand in more than one of the ring's rooms: joints, wheels, dials, arms, cabinets. */
import { Sign, type Side, type Tint } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import { tones, type Draft } from "./frame";
import { Kind, Tube } from "./kinds";

/** Something round that lies on its side: `wide` across, `deep` metres along the way, or across it. Its end is plain, or a wheel's or a dial's. */
function lying(
	d: Draft,
	[s, u, h]: readonly [s: number, u: number, middle: number],
	wide: number,
	deep: number,
	along: boolean,
	tint: Tint,
	flag: number = Tube.plain,
) {
	d.box(
		s,
		u,
		h - wide / 2,
		along ? [deep, wide, wide] : [wide, wide, deep],
		Kind.pipe,
		tint,
		{ flag, seed: hash(Math.round(s * 10), Math.round(u * 10)) % 997 },
	);
}
/** A valve's wheel on its spindle, seen as one walks the way; `h`: its middle. */
export function wheel(
	d: Draft,
	s: number,
	u: number,
	h: number,
	wide: number,
	tint: Tint,
) {
	lying(d, [s, u, h], wide, wide * 0.09, true, tint, Tube.wheel);
	lying(d, [s + wide * 0.2, u, h], wide * 0.16, wide * 0.4, true, tones.dark);
}
/** A dial on what stands beside the way: it looks across it. */
export function dial(d: Draft, s: number, u: number, h: number, wide: number) {
	lying(d, [s, u, h], wide, 0.08, false, tones.dark, Tube.dial);
}
/** A valve's wheel that lies flat over its pipe, on a spindle that goes down `down` metres. */
export function handwheel(
	d: Draft,
	s: number,
	u: number,
	h: number,
	wide: number,
	down: number,
	tint: Tint,
) {
	d.round(s, u, h - down, [0.09, down + 0.06, 0.09], Kind.metal, tones.pale);
	ringed(d, [s, u, h], wide / 2, 10, [0.07, 0.07], Kind.metal, tint);
	d.box(s, u, h, [wide, 0.05, 0.06], Kind.metal, tint);
	d.box(s, u, h, [0.06, 0.05, wide], Kind.metal, tint);
}
/** A flat ring of straight pieces round a place. */
export function ringed(
	d: Draft,
	[s, u, h]: readonly [s: number, u: number, foot: number],
	apart: number,
	count: number,
	[high, deep]: readonly [high: number, deep: number],
	kind: number,
	tint: Tint,
) {
	const long = 2 * apart * Math.tan(Math.PI / count) + deep * 0.4;
	for (let k = 0; k < count; k++) {
		const a = (k * 2 * Math.PI) / count;
		d.box(
			s + Math.cos(a) * apart,
			u + Math.sin(a) * apart,
			h,
			[long, high, deep],
			kind,
			tint,
			{ yaw: a + Math.PI / 2 },
		);
	}
}
/** A cabinet of gauges as wide as `wide`, its face to the way: a door on either side of a board, dials, slots, and its cables up out of its top. */
export function cabinet(
	d: Draft,
	s: number,
	u: number,
	wide: number,
	high: number,
	tint: Tint,
	lamp: Tint,
) {
	const side = Math.sign(u);
	const face = (out: number) => u - side * (0.55 + out);
	const on = (
		x: number,
		h: number,
		[long, up, deep]: readonly [number, number, number],
		colour: Tint,
		kind: number = Kind.metal,
		sign?: number,
	) =>
		d.box(
			s + x * wide,
			face(deep / 2),
			h * high,
			[long, up, deep],
			kind,
			colour,
			sign === undefined ? {} : { sign },
		);
	d.box(s, u, 0, [wide, high, 1.1], Kind.metal, tint);
	d.box(
		s,
		u - side * 0.02,
		0,
		[wide + 0.06, 0.14, 1.16],
		Kind.metal,
		tones.dark,
	);
	d.box(s, u, high, [wide + 0.08, 0.08, 1.18], Kind.metal, scale(tint, 0.8));
	// Its board above, and the desk below it.
	on(-0.1, 0.56, [wide * 0.62, high * 0.27, 0.06], lamp, Kind.sign, Sign.wide);
	on(0, 0.38, [wide * 0.94, 0.07, 0.34], scale(tint, 0.72));
	for (let k = 0; k < 6; k++)
		on(
			-0.38 + k * 0.1,
			0.38 + 0.075 / high,
			[0.07, 0.03, 0.2],
			k % 3 === 1 ? lamp : k % 3 ? tones.pale : tones.cool,
			k % 3 === 1 ? Kind.lamp : Kind.metal,
		);
	for (const [k, h] of [0.77, 0.62, 0.48].entries())
		dial(d, s + 0.36 * wide, face(0.04), h * high + 0.1, k ? 0.3 : 0.4);
	// Its doors, with slots, a handle and a gap between them.
	for (const x of [-0.24, 0.24]) {
		on(x, 0.06, [wide * 0.44, high * 0.28, 0.035], scale(tint, 1.06));
		for (let k = 0; k < 4; k++)
			on(
				x,
				0.09 + (k * 0.07) / high,
				[wide * 0.3, 0.025, 0.05],
				scale(tint, 0.5),
			);
		on(x * 0.24, 0.17, [0.035, 0.26, 0.09], tones.dark);
	}
	for (let i = 0; i < 4; i++)
		on(
			-0.36 + i * 0.09,
			0.9,
			[0.08, 0.05, 0.05],
			i % 2 ? lamp : tones.cool,
			Kind.lamp,
		);
	for (const x of [-0.3, -0.18, 0.28])
		d.round(
			s + x * wide,
			u + side * 0.2,
			high,
			[0.12, 3.1 - Math.min(high, 2.9) + 0.4, 0.12],
			Kind.pipe,
			x < -0.2 ? tones.dark : x < 0 ? tones.orange : tones.grey,
		);
}
/** An arm on its foot, folded some way: it has stopped where it was. Two cheeks to its shoulder, a joint at every bend, its hoses beside it. */
export function arm(
	d: Draft,
	s: number,
	u: number,
	towards: Side,
	roll: number,
) {
	const tint: Tint = [0.69, 0.51, 0.27];
	const lean = 0.35 + roll * 0.45;
	const front = -Math.sign(u);
	const joint = (x: number, h: number, wide: number, deep: number) => {
		lying(d, [x, u, h], wide, deep, false, tones.dark);
		lying(d, [x, u, h], wide * 0.62, deep + 0.1, false, tones.pale);
	};
	d.box(s, u, 0, [1.5, 0.14, 1.5], Kind.metal, tones.grey);
	for (const x of [-0.6, 0.6])
		for (const y of [-0.6, 0.6])
			d.round(s + x, u + y, 0.14, [0.11, 0.07, 0.11], Kind.metal, tones.dark);
	d.round(s, u, 0.14, [1.1, 0.3, 1.1], Kind.metal, tones.dark);
	d.round(s, u, 0.44, [0.92, 0.44, 0.92], Kind.metal, tint);
	d.box(s - 0.42 * towards, u, 0.62, [0.5, 0.44, 0.5], Kind.metal, tones.grey);
	const [shoulder, elbow, reach] = [1.16, 2.86, 1.5];
	const at = s + 0.2 * towards;
	for (const y of [-0.23, 0.23]) {
		d.box(s + 0.06 * towards, u + y, 0.8, [0.62, 0.5, 0.1], Kind.metal, tint);
		// (It leans a little to where it works.)
		d.box(
			at,
			u + y * 0.8,
			shoulder - 0.1,
			[0.3, elbow - shoulder + 0.2, 0.09],
			Kind.metal,
			tint,
		);
	}
	d.box(
		at,
		u,
		shoulder + 0.3,
		[0.16, elbow - shoulder - 0.6, 0.3],
		Kind.metal,
		tones.dark,
	);
	joint(at, shoulder, 0.56, 0.62);
	joint(at, elbow, 0.5, 0.56);
	// The forearm: a stout half, a slim one, and a hose along them.
	const fore = (
		from: number,
		to: number,
		thick: number,
		deep: number,
		off: number,
		lift: number,
		colour: Tint,
	) => {
		const x = (from + to) / 2;
		d.box(
			at + x * towards,
			u + off,
			elbow - x * lean - thick / 2 + lift,
			[to - from, thick, deep],
			Kind.metal,
			colour,
			{ shear: -lean * towards },
		);
	};
	fore(-0.42, 0.75, 0.34, 0.3, 0, 0, tint);
	fore(-0.5, -0.36, 0.4, 0.36, 0, 0, tones.dark);
	fore(0.75, reach, 0.2, 0.2, 0, 0, tint);
	fore(0.7, 0.79, 0.28, 0.26, 0, 0, tones.grey);
	fore(-0.2, reach - 0.1, 0.06, 0.06, front * 0.2, 0.17, tones.dark);
	const [end, low] = [at + reach * towards, elbow - reach * lean];
	joint(end, low, 0.3, 0.34);
	d.round(end, u, low - 0.42, [0.17, 0.32, 0.17], Kind.metal, tones.pale);
	d.round(end, u, low - 0.5, [0.34, 0.09, 0.34], Kind.metal, tones.dark);
	d.round(end, u, low - 0.3, [0.2, 0.05, 0.2], Kind.lamp, tones.cool);
	for (const x of [-0.13, 0.13])
		d.box(end + x, u, low - 0.76, [0.05, 0.28, 0.14], Kind.metal, tones.pale);
}
