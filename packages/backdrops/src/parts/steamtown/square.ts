/** The square: a viaduct over its far side, a glasshouse, and the engine tower that the town's wheels are driven from. Or, instead of tower and viaduct, a gas holder (./sights.ts). */
import type { Side } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import { Kind, inks, type Town, type TownStretch } from "./kinds";
import { dressOf } from "./sights";

/** Metres of the viaduct to each of its arches. */
const ARCH = 12;
/** Metres from the road's middle to the viaduct's. */
const VIADUCT = 24;

/** The arches from `from` to `to`, whole ones and only on the straight. */
function viaduct(
	draft: Town,
	{ from: start, to: end, open }: TownStretch,
	from: number,
	to: number,
) {
	const stone = inks.stones[2];
	const u = open * VIADUCT;
	for (let s = Math.ceil(start / ARCH) * ARCH; s < end - ARCH / 2; s += ARCH) {
		if (s < from || s >= to) continue;
		const mid = s + ARCH / 2;
		draft.box(mid, u, -0.2, [ARCH + 0.02, 11, 3.4], Kind.viaduct, stone);
		draft.box(
			mid,
			u,
			10.8,
			[ARCH + 0.02, 0.4, 3.9],
			Kind.stone,
			scale(stone, 1.2),
		);
		for (const off of [-1.85, 1.85])
			draft.box(mid, u + off, 11.2, [ARCH, 1, 0.04], Kind.railing, inks.iron);
	}
}
function glasshouse(draft: Town, s: number, u: number) {
	draft.round(s, u, -0.2, [11, 0.9, 11], Kind.stone, inks.stones[0]);
	draft.round(s, u, 0.7, [10.4, 6.2, 10.4], Kind.glasshouse, inks.verdigris);
	draft.round(s, u, 6.7, [1.5, 1.6, 1.5], Kind.dome, inks.brass);
	draft.foot(s, u, [9, 9, 6.5], inks.leaf);
	// A low wall between its garden and the street, open in the middle.
	const edge = Math.sign(u) * 5.7;
	for (const off of [-7, -5, -3, 3, 5, 7])
		draft.prop("balustrade", s + off, edge, 0, { tint: inks.stones[0] });
	for (const off of [-1.7, 1.7]) draft.prop("topiary", s + off, edge, 0);
}
/** Metres that the great thing on a straight part of the square stands beyond its middle. */
const HEAD = 14;
const headOf = ({ from, to }: TownStretch) =>
	Math.round((from + to) / 2) + HEAD;
/** Where the engine tower is, if there is one, and how high the airship that is tied to it: its nose is over the road's middle. */
export const engineOf = (seg: TownStretch) =>
	seg.district === "place" && !seg.bend && dressOf(seg).square === "engine"
		? headOf(seg)
		: undefined;
export const MOORED = 37;
/** The rails of a tram that needs no wire, on the open side of the way, and between them what lights it; a plate at either end. */
function rails(draft: Town, seg: TownStretch, from: number, to: number) {
	const { bend, open } = seg;
	const u = open * 1.95;
	const count = bend ? Math.max(1, Math.round((to - from) / 3)) : 1;
	const step = (to - from) / count;
	for (let i = 0; i < count; i++)
		for (const [off, wide, kind] of [
			[-0.5, 0.07, Kind.brass],
			[0, 0.08, Kind.groove],
			[0.5, 0.07, Kind.brass],
		] as const)
			draft.box(
				from + (i + 0.5) * step,
				u + off,
				0,
				[step * (1 - bend * (u + off)) + 0.02, 0.022, wide],
				kind,
				scale(inks.iron, 1.5),
				{ bend },
			);
	const plate = (s: number) => {
		draft.round(s, u, 0, [1.7, 0.03, 1.7], Kind.brass, inks.copper);
		draft.round(
			s,
			u,
			0,
			[1.44, 0.04, 1.44],
			Kind.brass,
			scale(inks.brass, 0.55),
		);
	};
	if (seg.begins && from === seg.from) plate(from);
	if (to === seg.to && draft.road.stretches(to, to + 1)[0]?.begins) plate(to);
}
function engine(draft: Town, s: number, open: Side) {
	const u = open * 17;
	const [stone, other] = [inks.stones[2], inks.stones[1]];
	draft.round(s, u, -0.2, [13, 19, 13], Kind.turret, stone);
	draft.round(s, u, 18.8, [14.2, 3.4, 14.2], Kind.dome, inks.verdigris);
	draft.round(s, u, 20, [8.6, 20, 8.6], Kind.turret, scale(stone, 1.06));
	draft.round(s, u, 40, [9.6, 5, 9.6], Kind.dome, inks.verdigris);
	draft.round(s, u, 44.6, [1.2, 6, 1.2], Kind.spire, inks.brass);
	for (const side of [-1, 1]) {
		draft.round(s - 5, u + side * 6.2, -0.2, [4, 15, 4], Kind.turret, other);
		draft.round(
			s - 5,
			u + side * 6.2,
			14.8,
			[4.7, 3, 4.7],
			Kind.dome,
			inks.verdigris,
		);
	}
	// Its clock, before the wall and towards those who come.
	draft.box(s - 6.55, u, 9.2, [0.5, 5.2, 5.2], Kind.clock, inks.brass);
	for (let i = 0; i < 3; i++)
		draft.round(
			s + 4 + i * 1.6,
			u + open * 4.4,
			18,
			[1.1, 17 - i * 1.5, 1.1],
			Kind.chimney,
			scale(inks.copper, 0.85),
		);
	draft.vent(s - 3, u - open * 6.8, 0.2, 5);
	fan(draft, s, u + open * 4.3, 31, open);
	draft.prop("mooring", s, u - open * 4.2, MOORED - 2.1, {
		size: [1.6, 1.6, 1.6],
	});
}

/** Of the gas holder: metres from its middle to its columns, their height, and how many there are: one before every corner that its lid has when it is seen from afar (./three.ts). */
const RING = 9.7;
const COLUMNS_HIGH = 24;
const COLUMNS = 9;
/** Metres from the road's middle to its own. There is no viaduct where it stands. */
const HOLDER = 16.5;
/** A ring of iron columns, and in it a lid that has risen over them by day, and by night has sunk to a third of that (`Kind.holder`). */
function holder(draft: Town, s: number, open: Side) {
	const u = open * HOLDER;
	const paint = scale(inks.slate, 1.3);
	draft.round(s, u, -0.2, [20.4, 1.5, 20.4], Kind.stone, inks.stones[3]);
	draft.round(s, u, 0.4, [17.6, 12, 17.6], Kind.holder, scale(paint, 0.92), {
		flag: 11.4,
	});
	draft.round(s, u, 9.4, [16.8, 17.8, 16.8], Kind.holder, paint, {
		flag: 17.6,
	});
	for (let i = 0; i < COLUMNS; i++) {
		const turn = (i / COLUMNS) * 2 * Math.PI;
		const at = (reach: number, by = 0) =>
			[
				s + reach * Math.cos(turn + by),
				u + reach * Math.sin(turn + by),
			] as const;
		draft.round(
			...at(RING),
			1.2,
			[0.62, COLUMNS_HIGH - 1.2, 0.62],
			Kind.iron,
			inks.cast,
		);
		draft.round(
			...at(RING),
			COLUMNS_HIGH,
			[0.56, 1, 0.56],
			i % 2 ? Kind.spire : Kind.lantern,
			i % 2 ? inks.brass : inks.amber,
		);
		const half = Math.PI / COLUMNS;
		for (const h of [8, 15.8, COLUMNS_HIGH - 1])
			draft.box(
				...at(RING * Math.cos(half), half),
				h,
				[2 * RING * Math.sin(half), 0.95, 0.24],
				Kind.truss,
				inks.cast,
				{ yaw: turn + half + Math.PI / 2 },
			);
	}
	// What fills it: a pipe over the wall, with its wheel.
	const [on, side] = [s - 11.4, u - open * 3];
	draft.round(on, side, 0, [0.42, 1.9, 0.42], Kind.brass, inks.cast);
	draft.round(on, side, 1.9, [0.8, 0.12, 0.8], Kind.brass, inks.brass);
	draft.vent(on, side, 2, 1.6);
	draft.foot(s, u, [18, 18, 12], paint);
}

/** A fan on an arm that reaches out sideways from a tower's wall at `u`, 9 metres across. */
export function fan(
	draft: Town,
	s: number,
	u: number,
	h: number,
	out: Side,
	from?: { from: number },
) {
	draft.box(
		s,
		u + out * 2.8,
		h - 0.2,
		[0.4, 0.4, 6],
		Kind.iron,
		inks.copper,
		from,
	);
	draft.box(
		s - 0.4,
		u + out * 5.6,
		h - 4.5,
		[0.12, 9, 9],
		Kind.vane,
		inks.wood,
		from,
	);
}

/** What lies in the square, and what stands on the open side of a straight part of it. */
export function square(
	draft: Town,
	seg: TownStretch,
	from: number,
	to: number,
) {
	if (seg.district !== "place") return;
	rails(draft, seg, from, to);
	if (seg.bend) return;
	const { square: head } = dressOf(seg);
	if (head === "engine") viaduct(draft, seg, from, to);
	const middle = Math.round((seg.from + seg.to) / 2);
	// (Each belongs to the block its middle stands in.)
	const within = (s: number) => s >= from && s < to;
	if (within(middle - 10)) glasshouse(draft, middle - 10, seg.open * 12);
	if (within(headOf(seg)))
		(head === "engine" ? engine : holder)(draft, headOf(seg), seg.open);
}
