/** The gate in a hall's wall by which the machines go out: its frame, the door that parts in the middle, and the tunnel to the outer door. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import type { Gate } from "./bays";
import { railing, sides } from "./built";
import {
	BEYOND,
	DEEP,
	GATE,
	HIGH,
	Kind,
	MARKED,
	OUTER,
	Out,
	WALL,
	inks,
	type Hangar,
} from "./kinds";

const FULL = DEEP + HIGH;
const TOP = GATE.high - DEEP;
/** How thick the frame and the walls beside it are, along the way and away from it. */
const JAMB = { wide: 1.8, deep: 2.2 } as const;
/** Metres that the door's upper half hangs down when it is open; the lower one has gone into the floor. */
const HANGS = 2.2;
/** From frame to frame in the tunnel. */
const FRAMES = 8;
/** The window across the outer door, from the gantry's level. */
const SLIT = { low: -2.6, high: -0.9, half: 5 } as const;

/** The wall of the block that begins at `s0`, on the gate's side. */
export function gateway(d: Hangar, s0: number, { side, open }: Gate) {
	const s = s0 + BLOCK / 2;
	const at = (u: number) => side * u;
	const random = randomOf(d.road.seed, s, side, 97);
	const beside = BLOCK / 2 - GATE.half - JAMB.wide;
	const pale = scale(inks.wall, 1.25);
	for (const way of sides) {
		const jamb = s + way * (GATE.half + JAMB.wide / 2);
		d.box(
			jamb,
			at(WALL + 0.2),
			-DEEP,
			[JAMB.wide, GATE.high + 1.6, JAMB.deep],
			Kind.beam,
			inks.steel,
		);
		// Stripes up along the opening, at the front and within.
		d.box(
			s + way * (GATE.half + 0.35),
			at(WALL - JAMB.deep / 2 + 0.18),
			-DEEP,
			[0.7, GATE.high + 0.7, 0.12],
			Kind.stripe,
			inks.hazard,
		);
		d.box(
			s + way * (GATE.half + 0.02),
			at(WALL + 0.2),
			-DEEP,
			[0.1, GATE.high, JAMB.deep - 0.4],
			Kind.beam,
			scale(inks.steel, 0.8),
		);
		// Beside it plain wall, with what works the door on it.
		const middle = s + way * (BLOCK / 2 - beside / 2);
		d.box(middle, at(WALL + 0.5), -DEEP, [beside, FULL, 0.4], Kind.wall, pale, {
			flag: Out.side,
		});
		d.box(
			s + way * (BLOCK / 2 - 0.3),
			at(WALL + 0.05),
			-DEEP,
			[0.6, FULL, 0.7],
			Kind.beam,
			inks.steel,
		);
		for (const [k, r, tint] of [
			[-1, 0.34, inks.dark],
			[-0.45, 0.2, inks.copper],
			[0.05, 0.16, inks.steel],
		] as const)
			d.round(
				middle + k,
				at(WALL + 0.1),
				-DEEP,
				[r, FULL - 2, r],
				Kind.pipe,
				tint,
			);
		d.box(
			middle + 0.6,
			at(WALL - 0.05),
			-DEEP + 0.9,
			[1, 1.7, 0.6],
			Kind.crate,
			inks.pale,
		);
		d.box(
			middle + 0.6,
			at(WALL - 0.05),
			-0.7,
			[1.1, 1.5, 0.6],
			Kind.crate,
			random() < 0.5 ? inks.blue : inks.green,
		);
		// Its two warning lamps.
		d.box(
			s + way * (GATE.half + 0.9),
			at(WALL - 1.1),
			TOP + 1.9,
			[0.8, 0.2, 0.8],
			Kind.beam,
			inks.dark,
		);
		d.box(
			s + way * (GATE.half + 0.9),
			at(WALL - 1.1),
			TOP + 2.1,
			[0.5, 0.5, 0.5],
			Kind.lamp,
			inks.amber,
		);
	}
	// What lies behind the walls of the blocks before and after ends here.
	const behind = OUTER - WALL - 0.3;
	for (const [edge, flag] of [
		[s0 + 0.2, Out.on],
		[s0 + BLOCK - 0.2, Out.back],
	] as const)
		d.box(
			edge,
			at(OUTER - behind / 2),
			-DEEP,
			[0.4, FULL, behind],
			Kind.wall,
			scale(inks.wall, 0.8),
			{ flag },
		);
	d.box(
		s,
		at(WALL + 0.2),
		TOP,
		[2 * GATE.half, 1.6, JAMB.deep],
		Kind.beam,
		inks.steel,
	);
	d.box(
		s,
		at(WALL - JAMB.deep / 2 + 0.18),
		TOP,
		[2 * GATE.half, 0.7, 0.12],
		Kind.stripe,
		inks.hazard,
	);
	// Over it a walk along the wall, and a board with marks that nobody can read.
	const above = TOP + 1.6;
	d.box(
		s,
		at(WALL + 0.5),
		above,
		[2 * (GATE.half + JAMB.wide), HIGH - above, 0.4],
		Kind.wall,
		pale,
		{ flag: Out.side },
	);
	d.box(
		s,
		at(WALL - 0.4),
		11.08,
		[BLOCK, 0.12, 2.2],
		Kind.plate,
		scale(inks.plate, 0.8),
	);
	railing(d, s0, s0 + BLOCK, at(WALL - 1.5), 11.2, {
		every: 2.7,
		thick: 0.07,
		tint: inks.ochre,
		goesOn: true,
	});
	d.box(s, at(WALL + 0.1), 12.9, [10, 1.8, 0.3], Kind.beam, inks.pale, {
		flag: MARKED,
	});
	d.box(s, at(WALL - 0.2), 15, [6, 0.12, 0.4], Kind.lamp, inks.lamp);

	innerDoor(d, s, side, open);
	if (open) tunnel(d, s, side);
}

/** It parts in the middle: up, and down into the floor. */
function innerDoor(d: Hangar, s: number, side: Side, open: boolean) {
	const at = (u: number) => side * u;
	const door = WALL + 1.75;
	const half = GATE.high / 2;
	const leaf = (h: number, high: number, edge: number) => {
		d.box(
			s,
			at(door),
			h,
			[2 * GATE.half + 0.6, high, 0.9],
			Kind.shutter,
			scale(inks.steel, 0.95),
			{ flag: open ? BEYOND : Out.side },
		);
		d.box(
			s,
			at(door - 0.5),
			edge,
			[2 * GATE.half, 0.7, 0.14],
			Kind.stripe,
			inks.hazard,
		);
	};
	if (!open) {
		leaf(-DEEP, half, -DEEP + half - 0.75);
		leaf(-DEEP + half + 0.02, half, -DEEP + half + 0.05);
		for (const way of sides)
			for (const k of [0.36, 0.78])
				d.box(
					s + way * GATE.half * k,
					at(door - 0.5),
					-DEEP + 0.4,
					[0.5, GATE.high - 0.8, 0.2],
					Kind.beam,
					scale(inks.steel, 0.9),
				);
		d.box(
			s,
			at(door - 0.52),
			-DEEP + half + 3,
			[7, 1.8, 0.2],
			Kind.beam,
			inks.pale,
			{ flag: MARKED },
		);
		return;
	}
	leaf(TOP - HANGS, HANGS, TOP - HANGS + 0.05);
	d.box(
		s,
		at(door),
		-DEEP + 0.002,
		[2 * GATE.half, 0.02, 1],
		Kind.stripe,
		inks.hazard,
	);
}

/** What lies beyond the open door: walls and frames with lamps, the rails, the sled, and the outer door. */
function tunnel(d: Hangar, s: number, side: Side) {
	const at = (u: number) => side * u;
	const [from, to] = [WALL + 1.3, WALL + GATE.long];
	// (The walls end a little beyond the outer door and above the ceiling, which only reach to their middles:
	// they alone are to be seen from out there, and they look like the space behind them.)
	const deep = to + 0.45 - from;
	const middle = at(from + deep / 2);
	for (const way of sides) {
		d.box(
			s + way * (GATE.half + 0.4),
			middle,
			-DEEP,
			[0.4, GATE.high + 0.5, deep],
			Kind.wall,
			inks.wall,
			{ flag: BEYOND + (way > 0 ? Out.on : Out.back) },
		);
		// What runs along it.
		for (const [h, r, tint] of [
			[-DEEP + 1.1, 0.5, inks.steel],
			[-DEEP + 2.1, 0.22, inks.copper],
			[-DEEP + 8.6, 0.7, inks.dark],
			[TOP - 3.4, 0.4, inks.steel],
		] as const)
			d.box(
				s + way * (GATE.half - 0.15),
				middle,
				h,
				[r, r, deep],
				Kind.tube,
				tint,
				{ flag: BEYOND },
			);
	}
	d.box(
		s,
		middle,
		TOP + 0.02,
		[2 * GATE.half + 0.8, 0.4, deep],
		Kind.wall,
		inks.wall,
		{ flag: BEYOND + Out.up },
	);
	d.box(
		s,
		middle,
		-DEEP - 0.4,
		[2 * GATE.half + 0.8, 0.4, deep],
		Kind.track,
		inks.floor,
		{ flag: BEYOND },
	);
	for (let u = WALL + FRAMES; u < to; u += FRAMES) {
		for (const way of sides) {
			d.box(
				s + way * (GATE.half - 0.3),
				at(u),
				-DEEP,
				[1, GATE.high, 0.9],
				Kind.beam,
				inks.steel,
				{ flag: BEYOND },
			);
			d.box(
				s + way * (GATE.half - 0.83),
				at(u - 0.2),
				-DEEP + 3,
				[0.08, 13, 0.28],
				Kind.lamp,
				inks.lamp,
				{ flag: BEYOND },
			);
		}
		d.box(
			s,
			at(u),
			TOP - 0.9,
			[2 * GATE.half - 1.4, 0.9, 0.9],
			Kind.beam,
			inks.steel,
			{ flag: BEYOND },
		);
		d.box(s, at(u - 0.2), TOP - 1, [7, 0.09, 0.28], Kind.lamp, inks.lamp, {
			flag: BEYOND,
		});
	}
	outerDoor(d, s, side, to);
	// What throws the machines out: a sled on the rails, with a shoe for either foot.
	d.box(
		s,
		at(WALL + 6),
		-DEEP + 0.12,
		[8.6, 0.42, 3.2],
		Kind.beam,
		scale(inks.steel, 0.9),
		{ flag: BEYOND },
	);
	for (const way of sides) {
		d.box(
			s + way * 3.36,
			at(WALL + 6.2),
			-DEEP + 0.54,
			[2.5, 0.3, 4.6],
			Kind.beam,
			inks.ochre,
			{ flag: BEYOND },
		);
		d.box(
			s + way * 3.36,
			at(WALL + 8.4),
			-DEEP + 0.84,
			[2.5, 0.9, 0.4],
			Kind.stripe,
			inks.hazard,
			{ flag: BEYOND },
		);
	}
}

/** It is shut, `to` metres off the way: a window goes across it. */
function outerDoor(d: Hangar, s: number, side: Side, to: number) {
	const at = (u: number) => side * u;
	const outer = (h: number, high: number, wide: number, off = 0) =>
		d.box(s + off, at(to), h, [wide, high, 0.8], Kind.shutter, inks.pale, {
			flag: BEYOND + Out.side,
		});
	const all = 2 * GATE.half + 0.8;
	outer(-DEEP, SLIT.low + DEEP, all);
	outer(SLIT.high, TOP - SLIT.high + 0.4, all);
	for (const way of sides)
		outer(
			SLIT.low,
			SLIT.high - SLIT.low,
			all / 2 - SLIT.half,
			way * (all / 4 + SLIT.half / 2),
		);
	d.box(
		s,
		at(to - 0.5),
		SLIT.low - 0.9,
		[all, 0.6, 0.12],
		Kind.stripe,
		inks.hazard,
		{ flag: BEYOND },
	);
}
