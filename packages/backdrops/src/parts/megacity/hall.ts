/**
 * What the two streets within a building (./arcade.ts, ./station.ts) have in common: how long they
 * are, the way in and out below the building's upper floors, galleries and escalators.
 */
import {
	BARE,
	Kind,
	Sign,
	inks,
	sections,
	wallAt,
	type District,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { gateTone } from "./landmark";
import { hash, type Draft, type Look } from "./writer";

/** Metres at either end that lie below the building's upper floors, lower than the hall between them. */
export const ENTRY = 8;
/** Metres from one frame of the hall to the next, and of how many it has at least, and at most so many more. */
const frames: Partial<Record<District, readonly [number, number, number]>> = {
	arcade: [6, 12, 2],
	station: [12, 6, 1],
};
export const frameOf = (district: District) => frames[district]![0];
export function hallLong(district: District, roll: number) {
	const [every, least, more] = frames[district]!;
	return 2 * ENTRY + every * (least + Math.floor(roll * (more + 1)));
}
/** The frames of a hall that begin from `from` to `to`: where each begins, and its number. */
export function framesOf(seg: Stretch, from: number, to: number) {
	const every = frameOf(seg.district);
	const count = Math.round((seg.to - seg.from - 2 * ENTRY) / every);
	return Array.from({ length: count }, (_, i) => ({
		i,
		s: seg.from + ENTRY + i * every,
	})).filter(({ s }) => s >= from && s < to);
}
/** How high the way in is. */
const lintels: Partial<Record<District, number>> = {
	arcade: 7.6,
	station: 6.4,
};

/**
 * The way into a hall at its end `b`, or out of it: a wide mouth with slanted corners, lit all along
 * its edge, the building's upper floors over it and a board that faces whoever comes along. `into`:
 * which way the hall lies from there. `left` and `right`: metres from the middle to its sides.
 */
export function portal(
	draft: Draft,
	hall: Stretch,
	b: number,
	into: Side,
	[left, right]: readonly [number, number],
) {
	const { seed } = draft.road;
	const { district, open } = hall;
	const lintel = lintels[district]!;
	const roof = sections[district].roof!;
	/** `x` metres into the hall. */
	const part = (
		x: number,
		u: number,
		h: number,
		size: readonly [number, number, number],
		kind: number,
		tint: Tint,
		look?: Look,
	) => draft.box(b + into * x, u, h, size, kind, tint, { from: b, ...look });
	const bare = { flag: BARE };
	const [first, last] = ([-1, 1] as const).map(
		(side) => wallAt(district, open, side) + 0.5,
	) as [number, number];
	const [wide, middle] = [first + last, (last - first) / 2];
	const high = 30 + (hash(seed, b, 93) % 14);
	part(
		ENTRY / 2,
		middle,
		lintel,
		[ENTRY, high, wide],
		Kind.wall,
		inks.concrete,
	);
	part(
		ENTRY + 0.15,
		middle,
		lintel,
		[0.3, roof + 2 - lintel, wide],
		Kind.wall,
		inks.concrete,
		bare,
	);
	const [mouth, centre] = [left + right, (right - left) / 2];
	part(
		-0.3,
		centre,
		lintel,
		[0.7, 3.6, mouth + 1.2],
		Kind.wall,
		inks.concrete,
		bare,
	);
	const tube = { warm: inks.warm, cold: inks.cold }[
		district === "station" ? "warm" : "cold"
	];
	for (const side of [-1, 1] as Side[]) {
		const edge = side < 0 ? left : right;
		const wall = side < 0 ? first : last;
		part(
			0,
			side * (edge - 0.2),
			0,
			[1.3, lintel, 0.4],
			Kind.wall,
			inks.concrete,
			bare,
		);
		// (Before a station's tracks it is thin: behind it are the tunnels' mouths, ./station.ts.)
		const thick = sections[district].far && side === open ? 0.24 : 1.2;
		if (wall - edge > 0.7)
			part(
				thick / 2,
				(side * (edge + wall)) / 2,
				-4,
				[thick, lintel + 4.1, wall - edge],
				Kind.wall,
				inks.concrete,
				bare,
			);
		const slant = { yaw: Math.PI / 2, shear: -side };
		const corner = side * (edge - 1.4);
		part(0.98, corner, lintel - 1, [2, 2.2, 3.2], Kind.wall, inks.concrete, {
			...bare,
			...slant,
		});
		part(-0.5, corner, lintel - 1.12, [2, 0.12, 0.16], Kind.lamp, tube, slant);
		part(
			-0.5,
			side * (edge - 0.43),
			0.3,
			[0.16, lintel - 2.35, 0.07],
			Kind.lamp,
			tube,
		);
		draft.glow(
			side,
			Math.min(b, b + into * 4.8),
			Math.max(b, b + into * 4.8),
			2,
			lintel,
			tube,
			0.4,
		);
		for (const x of [2.2, 4.4, 6.6])
			part(
				x,
				centre + side * 1.6,
				lintel - 0.1,
				[1.7, 0.1, 0.2],
				Kind.lamp,
				tube,
			);
	}
	part(-0.5, centre, lintel - 0.12, [0.16, 0.12, mouth - 4.8], Kind.lamp, tube);
	// Outside a large advertisement; within, over the way out, one as high as there is room for.
	const board = gateTone(seed, b);
	// (A station's roof comes down slanted at its side.)
	const across = Math.min(
		into > 0 ? mouth - 0.6 : wide - 4,
		into < 0 && district === "station" ? 8 : 10,
	);
	const [x, low, tall] =
		into > 0
			? [-0.9, lintel + 0.7, across * 0.42]
			: [ENTRY + 0.55, lintel + 0.8, district === "station" ? 2.1 : 4.3];
	const at = into > 0 ? centre : district === "station" ? 0 : middle;
	part(x, at, low, [0.42, tall, across], Kind.sign, board.colour, {
		sign: Sign.wide,
		flag: board.flag,
	});
	part(x, at, low - 0.1, [0.6, 0.1, across + 0.3], Kind.metal, inks.dark);
	const near = b + into * x;
	for (const side of [-1, 1] as Side[])
		draft.glow(side, near - 5, near, low, low + tall, board.mean, 0.4);
}

/** Where the ends of a gallery or a landing are closed off, or an escalator comes up. */
type Gap = { from: number; to: number };
/** A rail as high as one's waist along the edge `u` at the height `y`: posts, two bars and a handrail. */
export function railing(
	draft: Draft,
	u: number,
	y: number,
	from: number,
	to: number,
	gaps: readonly Gap[] = [],
) {
	let at = from;
	for (const gap of [...gaps, { from: to, to }]) {
		const end = Math.min(Math.max(gap.from, from), to);
		if (end - at > 0.3) {
			const [s, long] = [(at + end) / 2, end - at];
			draft.box(s, u, y + 1.02, [long, 0.07, 0.09], Kind.metal, inks.rail);
			for (const h of [0.3, 0.66])
				draft.box(s, u, y + h, [long, 0.04, 0.03], Kind.metal, inks.dark);
			const posts = Math.max(1, Math.round(long / 3));
			for (let i = 0; i < posts; i++)
				draft.box(
					at + ((i + 0.5) / posts) * long,
					u,
					y,
					[0.06, 1.04, 0.06],
					Kind.metal,
					inks.dark,
				);
		}
		at = Math.max(at, Math.min(gap.to, to));
	}
}

/** How steep an escalator is, and how wide with its sides. */
const STEEP = 0.577;
export const ESCALATOR = 1.4;
export const runOf = (rise: number) => rise / STEEP;
/** An escalator about `u` from the ground at `s`, `way` along the road and `rise` metres up: its foot, truss, sides and handrails. */
export function escalator(
	draft: Draft,
	s: number,
	u: number,
	way: Side,
	rise: number,
	line: Tint,
) {
	if (draft.coarse) return;
	const run = runOf(rise);
	const middle = s + (way * run) / 2;
	const slope = { from: middle, shear: way * STEEP };
	const lay = (
		off: number,
		h: number,
		size: readonly [number, number, number],
		kind: number,
		tint: Tint,
	) => draft.box(middle, u + off, rise / 2 + h, size, kind, tint, slope);
	lay(0, -0.62, [run, 0.6, ESCALATOR - 0.1], Kind.metal, inks.concrete);
	lay(0, -0.05, [run, 0.07, ESCALATOR - 0.4], Kind.metal, inks.dark);
	for (const side of [-1, 1]) {
		const off = (side * (ESCALATOR - 0.14)) / 2;
		lay(off, 0, [run, 0.84, 0.05], Kind.metal, [0.46, 0.5, 0.52]);
		lay(off, 0.84, [run + 0.5, 0.07, 0.11], Kind.metal, inks.dark);
		lay(off * 1.05, -0.1, [run, 0.05, 0.05], Kind.lamp, line);
	}
	draft.box(
		s - way * 0.5,
		u,
		0,
		[1, 0.03, ESCALATOR],
		Kind.metal,
		inks.concrete,
	);
	// A post under its upper end.
	draft.box(
		s + way * run * 0.72,
		u,
		0,
		[0.4, rise * 0.72 - 0.5, 0.5],
		Kind.metal,
		inks.dark,
	);
}
