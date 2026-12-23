/**
 * What one walks towards: a large lit advertisement where the way bends off and a house shuts the
 * view, and one over the gate at a district's end.
 */
import { frame } from "./dressing";
import type { Front } from "./ground";
import {
	Kind,
	Sign,
	inks,
	liesOpen,
	sections,
	wallAt,
	type Road,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import type { Grid } from "./pipes";
import { hash, randomOf, scale, type Draft, type Tone } from "./writer";

/** Their colours, with much grey in each, for they are large; all of them shine as a whole. */
const onHouses: readonly Tint[] = [
	[0.78, 0.76, 0.74],
	[0.66, 0.37, 0.58],
	[0.68, 0.3, 0.27],
	[0.3, 0.5, 0.52],
];
const overGates: readonly Tint[] = [
	[0.72, 0.54, 0.28],
	[0.34, 0.48, 0.62],
	[0.76, 0.75, 0.76],
];
function toneFor(colours: readonly Tint[], ...keys: number[]): Tone {
	const colour = colours[hash(...keys, 83) % colours.length]!;
	return { colour, flag: 1, mean: scale(colour, 0.85) };
}

/** Of a board over a gate at `s`, and of others as large. */
export const gateTone = (seed: number, s: number) =>
	toneFor(overGates, seed, s);

/**
 * Where one who comes straight along the road looks at the wall, once the road turns away at
 * `bend.from`: the `s` there, and on which side.
 */
export function sightEnd(road: Road, bend: Stretch) {
	const side: Side = bend.bend > 0 ? -1 : 1;
	const wall = wallAt(bend.district, bend.open, side);
	const first = road.at(bend.from);
	for (let s = bend.from; s < bend.from + 60; s++) {
		const p = road.at(s);
		const turned = p.heading - first.heading;
		const [x, z] = [p.x - first.x, p.z - first.z];
		// How far the wall there has come across the line one looks along.
		const across = z * Math.cos(first.heading) - x * Math.sin(first.heading);
		if (Math.abs(across) >= wall * Math.cos(turned)) return { s, side };
	}
	return undefined;
}
/** Whether the way that leads to a bend ends, to the eye, on the house from `from` to `to` on `side`. */
function shutsView(road: Road, side: Side, from: number, to: number) {
	return road.stretches(Math.max(0, from - 60), to).some((seg) => {
		if (!seg.bend) return false;
		const end = sightEnd(road, seg);
		return end?.side === side && end.s >= from && end.s < to;
	});
}

/** On a house that shuts the view: an advertisement as wide as the house, over its shops. */
export function facingBoard(front: Front, grid: Grid, extra: () => number) {
	const { draft, side, lot, bend, near, half } = front;
	const { cols, cell, take, sAt, hAt, out, free } = grid;
	if (!near || !shutsView(draft.road, side, lot.from, lot.to)) return;
	const across = Math.min(cols, 8);
	const up = Math.max(3, Math.min(5, Math.round((across * cell * 0.55) / 1.7)));
	const col = Math.floor((cols - across) / 2);
	const row = 4;
	if (!free(col, row, across, up)) return;
	take(col, row, across, up);
	const at = sAt(col, across);
	const wide = across * cell - 0.3;
	const board = toneFor(onHouses, draft.road.seed, Math.round(lot.from), side);
	draft.box(
		at,
		out(0.6),
		hAt(row) + 0.1,
		[wide, up * 1.7 - 0.2, 0.4],
		Kind.sign,
		board.colour,
		{ sign: Sign.wide, flag: board.flag, bend },
	);
	const reach = half(across);
	const [low, high] = [hAt(row), hAt(row + up)];
	draft.glow(side, at - reach, at + reach, low, high, board.mean, 1);
	frame(front, at, wide, low, high, extra);
}

/** Over the gate where the district after `before` begins: it faces whoever comes to it. */
export function gateBoard(draft: Draft, before: Stretch, seg: Stretch) {
	const { road } = draft;
	const s = seg.from;
	const random = randomOf(road.seed, s, 84);
	// It keeps off the boards on the houses, and may reach out where the street lies open.
	const [left, right] = ([-1, 1] as const).map((side) =>
		Math.min(
			...[before, seg].map(({ district, open }) =>
				liesOpen(sections[district], open, side)
					? sections[district].right + 3
					: wallAt(district, open, side) - 1.9,
			),
		),
	) as [number, number];
	const wide = left + right;
	const middle = (right - left) / 2;
	const tall = wide * (0.44 + random() * 0.12);
	const low = 7.6;
	const board = gateTone(road.seed, s);
	draft.box(s - 0.6, middle, low, [0.42, tall, wide], Kind.sign, board.colour, {
		sign: Sign.wide,
		flag: board.flag,
	});
	for (const share of [-0.32, 0.32])
		draft.box(
			s - 0.6,
			middle + share * wide,
			6.9,
			[0.3, low - 6.9, 0.3],
			Kind.metal,
			inks.dark,
		);
	for (const side of [-1, 1] as Side[])
		draft.glow(side, s - 7, s - 0.6, low, low + tall, board.mean, 0.4);
}
