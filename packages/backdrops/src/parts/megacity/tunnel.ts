/**
 * Where a street that lies open ends at the houses of a narrow one, what ran beside it goes on
 * below them: the carriageway and the elevated road into tunnels, a canal under low vaults.
 */
import {
	BARE,
	Bore,
	Kind,
	Sign,
	VIADUCT,
	inks,
	liesOpen,
	sections,
	type Side,
	type Stretch,
	type Tint,
	WHARF,
} from "./kinds";
import type { Draft } from "./writer";

/** Half of what is left between two bores, for the elevated road's pillars. */
const PIER = 1.8;
/** How far the frame round them stands out from the wall. */
const DEEP = 1.4;
const guides: readonly Tint[] = [
	[0.2, 0.4, 0.36],
	[0.24, 0.34, 0.48],
];

/**
 * What lay open on `side` of `seg` goes on under the houses past its end at `b`; `into`: which way
 * along the road `seg` lies from there.
 */
export function tunnels(
	draft: Draft,
	seg: Stretch,
	side: Side,
	b: number,
	into: Side,
) {
	const { right, far, beyond } = sections[seg.district];
	const canal = beyond === "canal";
	const floor = canal ? -1.7 : -0.16;
	const top = canal ? 2.5 : 5.2;
	const wall = (
		out: number,
		[from, to]: readonly [number, number],
		foot: number,
		head: number,
		thick: number,
	) =>
		draft.box(
			b + into * (out + thick / 2),
			side * ((from + to) / 2),
			foot,
			[thick, head - foot, to - from],
			Kind.wall,
			inks.concrete,
			{ from: b, flag: BARE },
		);
	const first = right + (canal ? 0.66 : 0.55);
	const last = far - WHARF;
	const bores = [
		[first, VIADUCT - PIER],
		[VIADUCT + PIER, last],
	] as const;
	// What shows of it from the narrow street, and what stands between the bores and beside them.
	wall(0, [right + 0.1, last + 0.6], floor - 1.3, top + 1.6, 0.3);
	wall(0.3, [right + 0.1, last + 0.6], top, top + 1.6, DEEP);
	for (const post of [
		[right + 0.1, first],
		[VIADUCT - PIER, VIADUCT + PIER],
		[last, last + 0.6],
	] as const)
		wall(0.3, post, floor - 1.3, top, DEEP);
	const face = b + into * (0.3 + DEEP);
	for (const [i, [from, to]] of bores.entries()) {
		const u = side * ((from + to) / 2);
		const wide = to - from;
		draft.box(
			b + into * 0.4,
			u,
			floor,
			[0.2, top - floor, wide],
			Kind.tunnel,
			inks.concrete,
			{ from: b, flag: canal ? Bore.canal : Bore.road },
		);
		draft.box(
			face + into * 0.03,
			u,
			top + 0.02,
			[0.06, 0.2, wide],
			Kind.metal,
			inks.rail,
			{ from: b },
		);
		for (const share of wide > 9 ? [-0.27, 0.27] : [0])
			draft.box(
				face - into * 0.5,
				u + share * wide,
				top - 0.1,
				[0.3, 0.1, 2.6],
				Kind.lamp,
				inks.warm,
				{ from: b },
			);
		if (!canal)
			draft.box(
				face + into * 0.08,
				u,
				top + 0.36,
				[0.14, 1.05, 4.6],
				Kind.sign,
				guides[i]!,
				{ from: b, sign: Sign.head, flag: 1 },
			);
	}
	if (!canal) {
		// The pavement over there ends at a door.
		const door = side * (far - 1.8);
		const turn = (into * side * Math.PI) / 2;
		const at = b + into * 0.12;
		draft.prop("door", at, door, 0, { turn: -turn, tint: [0.3, 0.34, 0.39] });
		draft.prop("sconce", at, door, 2.26, { turn: -turn, tint: inks.warm });
	}
}

/** The elevated road beside `seg` goes on through the houses past its end at `b`. */
export function throughHouses(
	draft: Draft,
	seg: Stretch,
	b: number,
	into: Side,
) {
	const u = seg.open * VIADUCT;
	const [foot, high] = [11.9, 4.3];
	draft.box(
		b + into * 0.1,
		u,
		foot,
		[0.2, high, 6.9],
		Kind.tunnel,
		inks.concrete,
		{ from: b },
	);
	const frame = (
		off: number,
		h: number,
		size: readonly [number, number, number],
	) =>
		draft.box(b + into * 0.45, u + off, h, size, Kind.wall, inks.concrete, {
			from: b,
			flag: BARE,
		});
	for (const edge of [-3.75, 3.75]) frame(edge, 10.4, [0.9, 6.5, 0.6]);
	frame(0, foot + high, [0.9, 0.8, 8.1]);
}

/** Whether what lies open on `side` of `seg` lies open there in `other` as well. */
export const goesOn = (seg: Stretch, other: Stretch, side: Side) =>
	liesOpen(sections[other.district], other.open, side) &&
	sections[other.district].beyond === sections[seg.district].beyond;
