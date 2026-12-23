/**
 * What crosses over the road and runs beside it: wires, bridges between the houses, elevated roads,
 * and at a district's beginning a gate with the houses that close its wider side.
 */
import {
	BARE,
	Kind,
	Sign,
	inks,
	sections,
	wallAt,
	type Side,
	type Stretch,
	type Tint,
	LINES,
	STEP,
	VIADUCT,
	WALKS,
	liesOpen,
	openSides,
} from "./kinds";
import { ENTRY, portal } from "./hall";
import { gateBoard } from "./landmark";
import { goesOn, throughHouses, tunnels } from "./tunnel";
import { hash, randomOf, toneOf, type Draft, type Look } from "./writer";

/** Sagging wires across the road, every 7 m or not at all. */
export function wires(draft: Draft, seg: Stretch, from: number, to: number) {
	// (Over a bridge there is nothing to hang them from.)
	if (draft.coarse || seg.district === "bridge") return;
	const far = sections[seg.district].far;
	const right = sections[seg.district].right;
	const left =
		far && seg.open < 0 ? -right : -wallAt(seg.district, seg.open, -1);
	const end = far && seg.open > 0 ? right : wallAt(seg.district, seg.open, 1);
	for (let s = Math.ceil(from / 7) * 7; s < to; s += 7) {
		const random = randomOf(draft.road.seed, s, 41);
		if (random() < 0.35) continue;
		const y = 5.2 + random() * 6;
		const sag = 0.5 + random() * 0.7;
		const parts = 6;
		const width = (end - left) / parts;
		const hang = (t: number) => y - 4 * sag * t * (1 - t);
		for (let i = 0; i < parts; i++) {
			const [a, b] = [hang(i / parts), hang((i + 1) / parts)];
			draft.box(
				s + (i / parts - 0.5) * 2,
				left + width * (i + 0.5),
				(a + b) / 2,
				[width * 1.02, 0.045, 0.045],
				Kind.cable,
				inks.dark,
				{ yaw: Math.PI / 2, shear: (b - a) / width },
			);
		}
	}
}

/** What shows of a walk from below: struts, two pipes and a thin strip lamp. */
function underside(draft: Draft, s: number, y: number, across: number) {
	for (const u of [-across / 4, 0, across / 4])
		draft.box(s, u, y - 0.07, [2.3, 0.07, 0.08], Kind.metal, inks.dark);
	for (const [off, tint] of [
		[-0.75, inks.rust],
		[0.7, inks.concrete],
	] as const)
		draft.box(s + off, 0, y - 0.2, [0.11, 0.11, across], Kind.pipe, tint);
	draft.box(s, 0, y - 0.13, [0.07, 0.04, across * 0.7], Kind.lamp, inks.warm);
}

/** Walks from house to house over a closed street. */
export function bridges(draft: Draft, seg: Stretch, from: number, to: number) {
	const { closed, right, far } = sections[seg.district];
	// A neon street lies open to the sky over its boards.
	if (far || seg.district === "neon") return;
	const across = closed + right;
	// (None within 5 m of where the district begins: a gate stands there.)
	const first = Math.max(from, seg.from + 5);
	for (let s = Math.ceil(first / WALKS) * WALKS; s < to; s += WALKS) {
		const y = 7 + randomOf(draft.road.seed, s, 9)() * 5;
		const thick = seg.district === "market" ? 0.12 : 0.35;
		draft.box(s, 0, y, [2.2, thick, across], Kind.metal, inks.concrete);
		if (seg.district === "market") underside(draft, s, y, across);
		for (const end of [-1, 1])
			draft.box(
				s + end,
				0,
				y + 1.1,
				[0.07, 0.07, across],
				Kind.metal,
				inks.rail,
			);
		draft.box(s - 1.15, 0, y + 0.05, [0.08, 0.1, 1.6], Kind.lamp, inks.warm);
		draft.cover(s - 1.2, s + 1.2, 0.7);
	}
}

const cloths: Tint[] = [
	[0.52, 0.5, 0.48],
	[0.34, 0.38, 0.45],
	[0.45, 0.31, 0.31],
	[0.31, 0.32, 0.33],
	[0.47, 0.43, 0.33],
];
/** Washing hung out across a back street. */
export function washing(draft: Draft, seg: Stretch, from: number, to: number) {
	if (seg.district !== "backstreet" || draft.coarse) return;
	const { closed, right } = sections.backstreet;
	for (let s = Math.ceil(from / LINES) * LINES; s < to; s += LINES) {
		const random = randomOf(draft.road.seed, s, 45);
		if (random() < 0.35) continue;
		const y = 5.6 + random() * 5;
		const across = closed + right;
		draft.box(s, 0, y, [0.02, 0.02, across], Kind.cable, inks.dark);
		let u = -closed + 0.5 + random() * 1.2;
		while (u < right - 0.8) {
			const wide = 0.35 + random() * 0.45;
			const tall = 0.45 + random() * 0.6;
			const cloth = cloths[Math.floor(random() * cloths.length)]!;
			draft.box(
				s,
				u + wide / 2,
				y - tall,
				[0.03, tall, wide],
				Kind.cloth,
				cloth,
			);
			u += wide + 0.08 + (random() < 0.25 ? 0.9 : 0);
		}
	}
}

/** Metres of road to each bare steel roof in a market. */
const ROOFS = 130;
/**
 * A bare steel roof over part of a market: thin chords, braces and girders borne on the walls.
 * Rain and snow come through it.
 */
export function trusses(draft: Draft, seg: Stretch, from: number, to: number) {
	if (seg.district !== "market" || draft.coarse) return;
	const span = sections.market.closed + sections.market.right;
	const bar = (
		s: number,
		u: number,
		h: number,
		size: readonly [number, number, number],
		look?: Look,
	) => draft.box(s, u, h, size, Kind.metal, inks.dark, look);
	for (let k = Math.floor(from / ROOFS) - 1; k * ROOFS < to; k++) {
		const random = randomOf(draft.road.seed, k, 31);
		const start = k * ROOFS + 20 + random() * 70;
		const length = 20 + random() * 10;
		const y = 9 + random() * 1.8;
		const bays = Math.round(length / 5);
		const bay = length / bays;
		for (let i = 0; i <= bays; i++) {
			const s = start + i * bay;
			if (s < from || s >= to) continue;
			// The chords reach into the walls, set back or not.
			bar(s, 0, y, [0.12, 0.12, span + 1.4]);
			bar(s, 0, y + 1.2, [0.1, 0.1, span / 2]);
			for (const side of [-1, 1]) {
				bar(s, side * (span / 2 - 0.1), y - 1.4, [0.2, 1.4, 0.2]);
				// A brace from the wall up to the top chord, and one down to the middle.
				for (const [a, b, rise] of [
					[span / 2, span / 4, 1.2],
					[span / 4, 0, -1.2],
				] as const)
					bar(s, (side * (a + b)) / 2, y + 0.56, [a - b, 0.08, 0.08], {
						yaw: Math.PI / 2,
						shear: (-side * rise) / (a - b),
					});
			}
		}
		for (let i = 0; i < bays; i++) {
			const s = start + (i + 0.5) * bay;
			if (s < from || s >= to) continue;
			for (const [u, h] of [
				[-span / 2 + 0.15, 0],
				[0, 1.2],
				[span / 2 - 0.15, 0],
			] as const)
				bar(s, u, y + h, [bay * (1 - seg.bend * u), 0.14, 0.14], {
					bend: seg.bend,
				});
		}
	}
}

/** An elevated road that runs along an open street, over there, on its pillars. */
export function viaduct(draft: Draft, seg: Stretch, from: number, to: number) {
	const far = sections[seg.district].far;
	if (!far) return;
	const u = seg.open * VIADUCT;
	const stretch = 1 - seg.bend * u;
	const bend = seg.bend;
	for (let s = Math.ceil(from / 4) * 4; s < to; s += 4) {
		if (stretch <= 0.2) break;
		draft.box(
			s,
			u,
			10.6,
			[4.04 * stretch, 1.3, 7.5],
			Kind.wall,
			inks.concrete,
			{ bend, flag: BARE },
		);
		for (const edge of [-3.7, 3.7])
			draft.box(
				s,
				u + edge,
				11.9,
				[4.04 * (1 - bend * (u + edge)), 0.9, 0.22],
				Kind.parapet,
				inks.concrete,
				{ bend, flag: Math.sign(edge) },
			);
	}
	// Beams under it, and lamps between them.
	if (stretch > 0.2 && !draft.coarse)
		for (let s = Math.ceil(from / 4) * 4; s < to; s += 4) {
			draft.box(s, u, 10.15, [0.5, 0.5, 7], Kind.metal, inks.dark);
			if (s % 12 === 4)
				draft.box(s + 2, u, 10.5, [1.6, 0.1, 0.3], Kind.lamp, inks.warm);
		}
	for (let s = Math.ceil(from / 28) * 28; s < to; s += 28)
		draft.box(s, u, -3, [1.6, 13.8, 2.6], Kind.wall, inks.concrete, {
			flag: BARE,
		});
}

/** High roads that cross the whole city, a hundred and some metres apart. */
export function crossings(draft: Draft, from: number, to: number) {
	const { road } = draft;
	const every = 100 + (hash(road.seed, 3) % 20);
	for (let s = Math.ceil(from / every) * every; s < to; s += every) {
		const random = randomOf(road.seed, s, 21);
		const y = 15.5 + random() * 3;
		const yaw = Math.PI / 2 + (random() - 0.5) * 0.9;
		// (None comes down into a hall, or through the houses at its ends.)
		const near = road.stretches(Math.max(0, s - ENTRY), s + ENTRY);
		if (near.some((seg) => sections[seg.district].roof)) continue;
		const u = 10 * road.at(s).open;
		draft.box(s, u, y, [110, 1.6, 9], Kind.wall, inks.concrete, {
			yaw,
			flag: BARE,
		});
		for (const edge of [-4.4, 4.4])
			draft.box(
				s + edge,
				u,
				y + 1.6,
				[110, 0.9, 0.25],
				Kind.parapet,
				inks.concrete,
				{ yaw, flag: Math.sign(edge), from: s },
			);
		if (road.at(s).district === "market")
			for (const [off, tint] of [
				[-2.6, inks.rust],
				[0.4, inks.dark],
				[2.8, inks.concrete],
			] as const) {
				draft.box(s + off, u, y - 0.25, [110, 0.22, 0.22], Kind.pipe, tint, {
					yaw,
					from: s,
				});
				draft.box(
					s + off * 0.7,
					off * 1.6,
					y - 0.1,
					[0.2, 0.08, 2.4],
					Kind.lamp,
					inks.warm,
					{ from: s },
				);
			}
		draft.cover(s - 4.5, s + 4.5, 0.7);
	}
}

/** Metres from the road's middle to where a gate's post stands at most: on the walk, at its edge. */
function walkTo({ district, open }: Stretch, side: Side) {
	const section = sections[district];
	return liesOpen(section, open, side)
		? section.right
		: wallAt(district, open, side);
}
/**
 * Where a district begins, at `seg.from`: a gate over the road; where the street's width steps by
 * much, a house across the wider side to hide the step, and under it the ways on (./tunnel.ts).
 */
export function gate(
	draft: Draft,
	before: Stretch,
	seg: Stretch,
	/** It stands in the block that is being written, and not only near it. */
	own: boolean,
) {
	const { road } = draft;
	const b = seg.from;
	const [left, right] = ([-1, 1] as const).map((side) =>
		Math.min(walkTo(before, side), walkTo(seg, side)),
	) as [number, number];
	const posts = [-left + 0.25, right - 0.25];
	for (const u of posts) draft.hold(b, u, 3, 0.5);
	if (!own) return;
	for (const [g, other, into] of [
		[before, seg, -1],
		[seg, before, 1],
	] as const) {
		const { beyond, right: bank, far, roof } = sections[g.district];
		// (A hall closes its own ends.)
		if (roof) continue;
		const { roof: hall } = sections[other.district];
		for (const side of openSides(g)) {
			if (goesOn(g, other, side)) continue;
			// Under the houses across its end it goes on. Beside a road the water ends at a wall.
			if (hall || !liesOpen(sections[other.district], other.open, side))
				tunnels(draft, g, side, b, into);
			else if (beyond === "canal")
				draft.box(
					b,
					side * ((bank + far + 1) / 2),
					-3,
					[0.5, 3.9, far + 1 - bank],
					Kind.wall,
					inks.concrete,
					{ flag: BARE },
				);
		}
		if (
			far &&
			(hall || !liesOpen(sections[other.district], other.open, g.open))
		)
			throughHouses(draft, g, b, into);
	}
	for (const side of [-1, 1] as Side[]) {
		const was = wallAt(before.district, before.open, side);
		const is = wallAt(seg.district, seg.open, side);
		if (Math.abs(was - is) < STEP) continue;
		const [low, high] = was < is ? [was, is] : [is, was];
		/** Metres past the gate, on the wider side of it. */
		const past = is < was ? 5 : -5;
		const near = low + 5;
		const deep = high + 12 - near;
		draft.box(
			b + past,
			side * (near + deep / 2),
			-4,
			[10, 44 + (hash(road.seed, b, side) % 22), deep],
			Kind.wall,
			inks.concrete,
			{ from: b },
		);
		for (const i of [0, 1]) {
			const board = toneOf(
				(hash(road.seed, b, side, i) % 97) / 97,
				(hash(road.seed, b, side, i + 2) % 97) / 97,
			);
			draft.box(
				b - Math.sign(past) * 0.2,
				side * (low + (i ? 12 : 23)),
				// One beside the elevated road that goes in there, one over it.
				i ? 17.6 : 7.6,
				[0.35, 4.6, 9.2],
				Kind.sign,
				board.colour,
				{ from: b, sign: Sign.wide, flag: board.flag },
			);
		}
	}
	const halls = (
		[
			[before, -1],
			[seg, 1],
		] as const
	).filter(([{ district }]) => sections[district].roof);
	for (const [hall, into] of halls) portal(draft, hall, b, into, [left, right]);
	if (halls.length) return;
	const middle = (right - left) / 2;
	draft.box(
		b,
		middle,
		5.4,
		[3.2, 1.5, left + right],
		Kind.wall,
		inks.concrete,
		{ flag: BARE },
	);
	for (const u of posts)
		draft.box(b, u, 0, [3, 5.4, 0.5], Kind.wall, inks.concrete, { flag: BARE });
	for (const off of [-0.6, 0.6])
		draft.box(b + off, middle, 5.3, [0.2, 0.1, 3], Kind.lamp, inks.warm);
	draft.box(
		b - 1.66,
		middle,
		5.55,
		[0.08, 1.2, 1.2],
		Kind.sign,
		inks.concrete,
		{ sign: Sign.mark, flag: 1 },
	);
	draft.cover(b - 1.6, b + 1.6, 1);
	gateBoard(draft, before, seg);
}
