/** One block of a hall: its floor and its walls, what hangs below its ceiling, and the ends that close it. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import type { Gate } from "./bays";
import { railing, sides } from "./built";
import { gateway } from "./gate";
import {
	BACK,
	DECK_HALF,
	DEEP,
	DOOR,
	HIGH,
	Kind,
	LAMPS,
	MARKED,
	OUTER,
	Out,
	STOREY,
	WALL,
	inks,
	type Hangar,
} from "./kinds";

/** Metres from column to column. */
const COLUMNS = 8;
const FULL = DEEP + HIGH;
/** Metres along the wall that a flight of stairs takes from floor to floor. */
const STAIRS = 6.6;
/** The floors in the walls, from the gantry's level. */
const storeys = [1, 2, 3, 4].map((n) => n * STOREY - DEEP);
/** From the hall's beginning, in metres: its cranes. What moves below them has the hall's whole height. */
const CRANES = [21, 81];
/** Whether something that is `at` metres into the hall belongs to the block from `s0` to `s1`. */
const within = (s: number, s0: number, s1: number) => s >= s0 && s < s1;

/** The gantry: what carries its deck, its edges, its railings with a gap at each bay's own short bridge. */
export function deck(
	d: Hangar,
	s0: number,
	s1: number,
	gaps: readonly { side: Side; s: number }[],
	first: boolean,
) {
	const middle = (s0 + s1) / 2;
	const length = s1 - s0;
	d.box(
		middle,
		0,
		-0.5,
		[length, 0.42, 2 * DECK_HALF - 0.2],
		Kind.beam,
		inks.dark,
	);
	for (const side of sides) {
		d.box(
			middle,
			side * (DECK_HALF + 0.04),
			-0.62,
			[length, 0.68, 0.14],
			Kind.beam,
			inks.steel,
		);
		d.box(
			middle,
			side * (DECK_HALF - 0.32),
			0.004,
			[length, 0.012, 0.44],
			Kind.grating,
			inks.dark,
		);
		const own = gaps
			.filter((gap) => gap.side === side && gap.s + 1 > s0 && gap.s - 1 < s1)
			.sort((a, b) => a.s - b.s);
		// (Seen from out there, before the hall's end, nothing reaches through that.)
		let from = first ? s0 + 0.2 : s0;
		for (const { s } of [...own, { s: s1 + 1 }]) {
			const to = Math.min(s - 1, s1);
			if (to - from > 0.3)
				railing(d, from, to, side * (DECK_HALF - 0.02), 0, {
					thick: 0.11,
					collars: true,
					goesOn: to === s1,
				});
			from = s + 1;
		}
	}
	for (let s = s0 + 2; s < s1; s += 4)
		d.box(s, 0, -1, [0.3, 0.5, 2 * DECK_HALF - 0.4], Kind.beam, inks.steel);
	// It stands on pairs of legs, a brace between them.
	const legs = first ? s0 + 1 : s0;
	for (const side of sides) {
		d.box(
			legs,
			side * 1.9,
			-DEEP,
			[0.5, DEEP - 0.6, 0.5],
			Kind.beam,
			inks.steel,
		);
		d.box(legs, side * 1.9, -DEEP, [1, 0.12, 1], Kind.beam, inks.dark);
	}
	for (const h of [-4.6, -8.8])
		d.box(legs, 0, h, [0.24, 0.3, 3.4], Kind.beam, inks.steel);
}

/** One bay of a wall between two columns, from `s` on: its floors, and what stands and hangs there. The hall's `first` column stands clear of its end. */
function wall(d: Hangar, s: number, side: Side, first: boolean) {
	const random = randomOf(d.road.seed, s, side, 71);
	const span = (from: number, to: number) => from + random() * (to - from);
	const u = side * WALL;
	const middle = s + COLUMNS / 2;
	const column = first ? s + 1 : s;
	for (const k of [-0.45, 0.45])
		d.box(column + k, u, -DEEP, [0.1, FULL, 1], Kind.beam, inks.steel);
	d.box(
		column,
		u,
		-DEEP,
		[0.84, FULL, 0.12],
		Kind.beam,
		scale(inks.steel, 0.85),
	);
	const lower = [-DEEP, ...storeys];
	// (All along the hall the same floors have a duct.)
	const ducts = lower.map((_, i) => (i + (side > 0 ? 1 : 0)) % 2 === 0);
	// Braces between the columns: one bay in two, on every other floor.
	const braced = Math.round(s / COLUMNS) % 2;
	for (const [i, h] of lower.entries()) {
		const top = lower[i + 1] ?? HIGH;
		const high = top - h;
		if ((i + braced) % 2 && high > 4)
			for (const way of [-1, 1])
				d.box(
					middle,
					u + side * 0.55,
					h + high / 2 - 0.12,
					[COLUMNS, 0.24, 0.14],
					Kind.beam,
					scale(inks.steel, 0.9),
					{ shear: (way * (high - 0.5)) / COLUMNS },
				);
		// Pipes and trays lengthwise under each floor.
		for (let k = 0; k < 3; k++) {
			const r = span(0.1, 0.34);
			d.box(
				middle,
				u + side * span(0.9, 5),
				top - span(0.9, 1.6),
				[COLUMNS, r, r],
				Kind.tube,
				random() < 0.2 ? inks.copper : random() < 0.5 ? inks.steel : inks.dark,
			);
		}
		if (random() < 0.5)
			d.box(
				middle,
				u + side * span(1.2, 3),
				top - 1.5,
				[COLUMNS, 0.7, 0.9],
				Kind.beam,
				scale(inks.steel, 0.8),
			);
		// Lamps: a long one deep inside, a small one right below the floor's edge.
		if (random() < 0.8)
			d.box(
				middle + span(-1.6, 1.6),
				u + side * span(1.4, 4.4),
				top - 0.75,
				[1.9, 0.1, 0.42],
				Kind.lamp,
				random() < 0.4 ? inks.warm : inks.lamp,
			);
		if (random() < 0.55)
			d.box(
				s + span(1.2, 6.8),
				u - side * 1.1,
				top - 0.62,
				[0.7, 0.09, 0.24],
				Kind.lamp,
				random() < 0.6 ? inks.warm : inks.lamp,
			);
		// A tray for cables and a duct in front of the columns.
		d.box(
			middle,
			u - side * 0.78,
			top - 0.9,
			[COLUMNS, 0.14, 0.46],
			Kind.grating,
			inks.steel,
		);
		if (ducts[i])
			d.box(
				middle,
				u - side * 0.72,
				top - 1.55,
				[COLUMNS, 0.46, 0.46],
				Kind.tube,
				inks.steel,
			);
		// A box of switches on the column, and what goes up from it.
		if (random() < 0.6)
			d.box(
				column + span(-0.12, 0.12),
				u - side * 0.6,
				h + 1.1,
				[0.6, span(0.7, 1.2), 0.24],
				Kind.crate,
				random() < 0.4 ? inks.pale : inks.blue,
			);
		// Now and then a flight of stairs up to the next floor.
		if (high > 4 && i && random() < 0.16) {
			const shear = high / STAIRS;
			const at = u - side * 0.62;
			d.box(
				middle,
				at,
				h + high / 2 - 0.1,
				[STAIRS, 0.1, 0.8],
				Kind.grating,
				inks.steel,
				{ shear },
			);
			for (const k of [-0.42, 0.42]) {
				d.box(
					middle,
					at + k,
					h + high / 2 - 0.16,
					[STAIRS, 0.26, 0.05],
					Kind.beam,
					inks.ochre,
					{ shear },
				);
				d.box(
					middle,
					at + k,
					h + high / 2 + 0.9,
					[STAIRS, 0.06, 0.06],
					Kind.tube,
					inks.ochre,
					{ shear },
				);
			}
		}
		// What is kept there: rows of cases and cabinets, some of them pale, a room with a window.
		if (random() < 0.24) {
			d.box(
				middle,
				u + side * 4.6,
				h,
				[5.6, 3.1, 2.4],
				Kind.wall,
				scale(inks.wall, 1.3),
			);
			d.box(
				middle + span(-0.8, 0.8),
				u + side * 3.36,
				h + 1.15,
				[2.8, 1.2, 0.08],
				Kind.pane,
				inks.warm,
			);
			continue;
		}
		let at = s + 0.9;
		while (at < s + COLUMNS - 1.4) {
			const [most, high_, deep] = [
				span(0.7, 2.3),
				span(0.7, 2.6),
				span(0.7, 1.7),
			];
			const w = Math.min(most, s + COLUMNS - 0.4 - at);
			const tint = random();
			const own =
				tint < 0.26
					? inks.pale
					: tint < 0.38
						? inks.green
						: tint < 0.5
							? inks.blue
							: tint < 0.56
								? inks.rust
								: inks.dark;
			if (random() < 0.82) {
				const out = u + side * (random() < 0.5 ? span(1.3, 2) : span(2.6, 4.6));
				d.box(at + w / 2, out, h, [w, high_, deep], Kind.crate, own);
				if (random() < 0.3)
					d.box(
						at + w / 2,
						out,
						h + high_,
						[w * 0.7, span(0.3, 0.8), deep * 0.8],
						Kind.crate,
						scale(own, 0.85),
					);
			}
			at += w + span(0.1, 0.6);
		}
	}
	for (const h of storeys) {
		d.box(
			middle,
			side * (OUTER + WALL - 1.6) * 0.5,
			h - 0.12,
			[COLUMNS, 0.12, BACK + 1.6],
			Kind.plate,
			scale(inks.plate, 0.8),
		);
		d.box(
			middle,
			side * (WALL - 1.56),
			h - 0.46,
			[COLUMNS, 0.5, 0.1],
			Kind.beam,
			inks.steel,
		);
		d.box(
			column,
			side * (OUTER + WALL - 1.6) * 0.5,
			h - 0.62,
			[0.3, 0.5, BACK + 1.6],
			Kind.beam,
			inks.steel,
		);
		railing(d, first ? s + 0.2 : s, s + COLUMNS, side * (WALL - 1.5), h, {
			every: 2.7,
			thick: 0.07,
			tint: inks.ochre,
			goesOn: true,
		});
	}
	for (const k of [-0.26, 0.02, 0.24])
		d.round(
			column + k,
			u - side * 0.56,
			-DEEP,
			[0.09, FULL, 0.09],
			Kind.pipe,
			k > 0.1 ? inks.copper : inks.dark,
		);
	// Upright: pipes in front of the columns and behind them, and now and then a ladder.
	for (let k = 0; k < 4; k++) {
		const r = span(0.1, 0.42);
		d.round(
			s + span(0.9, 7.2),
			u + side * span(0.2, 5.4),
			-DEEP,
			[r, FULL, r],
			Kind.pipe,
			random() < 0.18 ? inks.copper : random() < 0.5 ? inks.steel : inks.dark,
		);
	}
	if (random() < 0.35) {
		const at = s + span(1.4, 6.4);
		for (const k of [-0.26, 0.26])
			d.box(
				at + k,
				side * (WALL - 1.72),
				-DEEP,
				[0.06, storeys[1]! + DEEP + 1, 0.06],
				Kind.beam,
				inks.ochre,
			);
		for (let h = -DEEP + 0.4; h < storeys[1]! + 0.8; h += 0.42)
			d.box(
				at,
				side * (WALL - 1.72),
				h,
				[0.5, 0.035, 0.035],
				Kind.tube,
				inks.ochre,
			);
	}
}

/** The walls of a block, and the ceiling: girders, what runs along them, and the lamps in pairs. A wall with a gate in it has nothing else. */
export function shell(
	d: Hangar,
	s0: number,
	s1: number,
	gates: readonly Gate[],
	first: boolean,
) {
	const middle = (s0 + s1) / 2;
	for (const side of sides) {
		const gate = gates.find((one) => one.side === side);
		if (gate) gateway(d, s0, gate);
		else {
			d.box(
				middle,
				side * (OUTER + 0.2),
				-DEEP,
				// (Over the ceiling's edge: from outside only what lies behind the ship is to be seen.)
				[BLOCK, FULL + 0.4, 0.4],
				Kind.wall,
				scale(inks.wall, 0.8),
				{ flag: Out.side },
			);
			for (let s = s0; s < s1; s += COLUMNS)
				wall(d, s, side, first && s === s0);
		}
		// The cranes' rails.
		d.box(
			middle,
			side * (WALL - 2.1),
			10.1,
			[BLOCK, 0.9, 0.5],
			Kind.beam,
			scale(inks.ochre, 0.8),
		);
		for (let s = s0 + (first ? 1 : 0); s < s1; s += COLUMNS)
			d.box(
				s,
				side * (WALL - 1.05),
				9.76,
				[0.34, 0.34, 2.7],
				Kind.beam,
				inks.steel,
			);
	}
	d.box(middle, 0, HIGH, [BLOCK, 0.3, 2 * OUTER], Kind.wall, inks.dark, {
		flag: Out.up,
	});
	for (let s = s0 + 4; s < s1; s += COLUMNS) {
		for (const h of [HIGH - 0.35, HIGH - 1.85])
			d.box(s, 0, h, [0.5, 0.15, 2 * OUTER], Kind.beam, inks.steel);
		d.box(
			s,
			0,
			HIGH - 1.7,
			[0.1, 1.4, 2 * OUTER],
			Kind.beam,
			scale(inks.steel, 0.7),
		);
	}
	for (let k = -5; k <= 5; k++)
		d.box(
			middle,
			k * 3.4,
			HIGH - 0.9,
			[BLOCK, 0.4, 0.24],
			Kind.beam,
			scale(inks.steel, 0.85),
		);
	for (const [u, h, r, tint] of [
		[-9.2, HIGH - 2.3, 0.5, inks.steel],
		[-8.3, HIGH - 2.2, 0.24, inks.copper],
		[10.4, HIGH - 2.4, 0.7, inks.dark],
		[1.1, HIGH - 2.1, 0.16, inks.steel],
	] as const)
		d.box(middle, u, h, [BLOCK, r, r], Kind.tube, tint);
	for (let s = s0 + LAMPS.every / 2; s < s1; s += LAMPS.every)
		for (const side of sides) {
			for (const k of [-0.62, 0.62])
				d.box(
					s,
					side * LAMPS.aside + k,
					LAMPS.high,
					[1.2, 0.1, 1.1],
					Kind.lamp,
					inks.lamp,
				);
			d.box(
				s,
				side * LAMPS.aside,
				LAMPS.high + 0.1,
				[1.4, 0.22, 2.6],
				Kind.beam,
				inks.dark,
			);
			for (const k of [-0.9, 0.9])
				d.box(
					s,
					side * LAMPS.aside + k,
					LAMPS.high + 0.3,
					[0.06, 1.8, 0.06],
					Kind.beam,
					inks.steel,
				);
		}
}

/** What goes across the hall over one's head. */
export function overhead(d: Hangar, from: number, s0: number, s1: number) {
	// (Clear of the walks along the walls.)
	const wide = 2 * WALL - 4;
	for (const at of CRANES) {
		const s = from + at;
		if (!within(s, s0, s1)) continue;
		for (const k of [-1.1, 1.1]) {
			for (const [h, high, thick] of [
				[10.9, 1.7, 0.16],
				[10.82, 0.12, 0.6],
				[12.56, 0.12, 0.6],
			] as const)
				d.box(s + k, 0, h, [thick, high, wide], Kind.beam, inks.ochre, {
					flag: MARKED,
				});
			railing(d, -wide / 2, wide / 2, s + k * 1.5, 12.7, {
				every: 2.4,
				thick: 0.06,
				tint: inks.ochre,
				across: true,
			});
		}
		const trolley = (randomOf(d.road.seed, s, 5)() < 0.5 ? -1 : 1) * 9.6;
		d.box(s, trolley, 12.7, [3, 0.9, 2.6], Kind.crate, inks.ochre);
		for (const side of sides)
			d.box(
				s,
				side * (WALL - 2.1),
				10.9,
				[3.4, 0.9, 0.8],
				Kind.beam,
				inks.dark,
			);
		// Its rope, and the block with the hook.
		for (const k of [-0.18, 0.18])
			d.round(s + k, trolley, 5.4, [0.05, 6.4, 0.05], Kind.pipe, inks.dark);
		d.box(s, trolley, 4.6, [0.7, 0.9, 0.42], Kind.stripe, inks.hazard);
		d.round(s, trolley, 4.05, [0.16, 0.6, 0.16], Kind.pipe, inks.steel);
	}
}

/** The great door that closes a hall at `s`, a small one in it, `foot` high, where the way goes through; `inward`: 1 if the hall lies beyond it. */
export function end(d: Hangar, s: number, inward: Side, foot: number) {
	// (A little before all the rest and beyond its edges: seen from out there nothing of the hall shows round it.)
	const at = s + inward * 0.18;
	const beside = OUTER + 0.6 - DOOR.half;
	const put = (u: number, h: number, wide: number, high: number) => {
		if (high > 0)
			d.box(at, u, h, [0.4, high, wide], Kind.shutter, inks.wall, {
				flag: inward > 0 ? Out.back : Out.on,
			});
	};
	for (const side of sides)
		put(side * (DOOR.half + beside / 2), -DEEP, beside, FULL + 0.4);
	put(0, -DEEP, 2 * DOOR.half, foot + DEEP);
	const top = foot + DOOR.high;
	put(0, top, 2 * DOOR.half, HIGH + 0.4 - top);
	// Its frame, a lamp over it, and the ribs that stiffen the whole.
	const face = s + inward * 0.5;
	for (const side of sides)
		d.box(
			face,
			side * (DOOR.half + 0.17),
			foot,
			[0.36, DOOR.high + 0.34, 0.34],
			Kind.stripe,
			inks.hazard,
		);
	d.box(face, 0, top, [0.36, 0.34, 2 * DOOR.half], Kind.stripe, inks.hazard);
	d.box(face, 0, top + 0.55, [0.2, 0.16, 1.1], Kind.lamp, inks.lamp);
	for (let k = -3; k <= 3; k++)
		if (k)
			d.box(face, k * 5.6, -DEEP, [0.36, FULL - 2, 0.5], Kind.beam, inks.steel);
	for (const h of [-DEEP + 5, 6.2, 12.4])
		d.box(face, 0, h, [0.3, 0.44, 2 * WALL], Kind.beam, inks.steel);
}
