/** What is put on a house (./house.ts) and before it: chimneys, balconies, lanterns, pipes, wheels, shop fronts, and what people have left at the wall. */
import type { Side, Tint } from "../megacity/kinds";
import type { Lot } from "../megacity/shops";
import { scale } from "../megacity/writer";
import { heightOf } from "./heights";
import {
	Bay,
	Kind,
	LANTERN_HIGH,
	LANTERN_OUT,
	inks,
	type BayKind,
	type Town,
} from "./kinds";
import { cafe, stand } from "./wares";

/** A house as it stands. */
export type House = {
	draft: Town;
	side: Side;
	lot: Lot;
	bend: number;
	/** Where `x` metres from its middle along the wall is along the road. */
	at: (x: number) => number;
	/** How far from the road's middle something `metres` before the wall is. */
	out: (metres: number) => number;
	/** As wide as something must be at `u` to span `width` of the wall. */
	wide: (width: number, u: number) => number;
	/** Metres along the wall, up to the eaves, and to a bay. */
	long: number;
	tall: number;
	cell: number;
	floors: number;
	count: number;
	/** The middle of the `i`th bay, or with a half less or more its edges. */
	bayAt: (i: number) => number;
	/** The joint after the `i`th bay from the left as one faces the house, which is how the shader counts them. */
	jointAt: (i: number) => number;
	bays: readonly BayKind[];
	stone: Tint;
	random: () => number;
	has: {
		works: boolean;
		turret: boolean;
		pipes: boolean;
		/** The one higher up: at which joint, over which storey; 0 if there is none. */
		lantern: { joint: number; floor: number };
	};
};
/** What doors are painted with. */
const doors: readonly Tint[] = [
	[0.2, 0.27, 0.22],
	[0.27, 0.15, 0.12],
	[0.16, 0.2, 0.24],
	[0.25, 0.17, 0.11],
];
export const isDoor = (bay: BayKind) => bay === Bay.door || bay === Bay.entry;
/** What people go in by, before which nothing may stand. */
export const isWay = (bay: BayKind) => isDoor(bay) || bay === Bay.passage;
export const pick = <T>(list: readonly T[], random: () => number) =>
	list[Math.floor(random() * list.length)]!;

/** Puts all of it there. */
export function dress(house: House) {
	light(house);
	roofs(house);
	balconies(house);
	lanterns(house);
	if (house.has.works) works(house);
	else if (house.has.pipes) pipes(house);
	shopfronts(house);
	before(house);
}
/** What its windows give, for the light in the street. */
function light(house: House) {
	const { draft, side, lot, count, bays } = house;
	const shops = bays.filter((bay) => bay === Bay.shop).length / count;
	draft.glow(
		side,
		lot.from + 0.4,
		lot.to - 0.4,
		0.6,
		3.3,
		inks.amber,
		0.36 + 0.42 * shops,
	);
	draft.glow(
		side,
		lot.from + 0.8,
		lot.to - 0.8,
		heightOf(1) + 0.5,
		heightOf(1) + 2.6,
		inks.amber,
		0.24,
	);
	draft.glow(side, lot.from + 1, lot.to - 1, 9, 14, inks.amber, 0.1);
}

function roofs(house: House) {
	const { draft, at, out, long, tall, floors, count, bayAt, stone, random } =
		house;
	for (let i = floors & 1; i < count; i += 2)
		draft.box(
			at(bayAt(i)),
			out(-0.75),
			tall + 0.1,
			[1.15, 2, 1.3],
			Kind.dormer,
			scale(stone, 1.05),
		);
	const chimneys = 2 + Math.floor(random() * 2);
	for (let i = 0; i < chimneys; i++) {
		const x = ((i + 0.2 + random() * 0.6) / chimneys - 0.5) * long * 0.9;
		const thick = 0.55 + random() * 0.35;
		draft.round(
			at(x),
			out(-2.2 - random() * 2),
			tall + 1.5,
			[thick, 4 + random() * 3.5, thick],
			Kind.chimney,
			random() < 0.4 ? inks.brass : scale(inks.copper, 0.8),
		);
	}
	// Someone has a fire going.
	if (random() < 0.3) draft.vent(at(0), out(-3), tall + 5.5, 5);
}

/** One balcony from `from` to `to` along the wall, on brackets under every bay's edge. */
function balcony(
	house: House,
	h: number,
	from: number,
	to: number,
	reach: number,
) {
	const { draft, bend, at, out, wide, cell, stone, random } = house;
	const x = (from + to) / 2;
	const slab = out(reach / 2);
	draft.box(
		at(x),
		slab,
		h - 0.14,
		[wide(to - from, slab), 0.14, reach],
		Kind.stone,
		scale(stone, 1.1),
		{ bend },
	);
	draft.box(
		at(x),
		out(reach - 0.05),
		h,
		[wide(to - from, out(reach)), 0.98, 0.035],
		Kind.railing,
		inks.iron,
		{ bend },
	);
	for (const end of [from + 0.02, to - 0.02])
		draft.box(at(end), slab, h, [0.035, 0.98, reach], Kind.railing, inks.iron);
	for (let k = from + 0.3; k < to; k += cell)
		draft.shop(
			at(k),
			out(reach * 0.36),
			h - 0.6,
			[0.16, 0.46, reach * 0.74],
			Kind.cornice,
			scale(stone, 1.05),
		);
	if (random() < 0.45)
		for (let k = from + cell / 2; k < to; k += cell)
			if (random() < 0.7)
				draft.box(
					at(k),
					out(reach + 0.08),
					h + 0.5,
					[Math.min(1.1, (to - from) * 0.8), 0.46, 0.26],
					Kind.flowers,
					scale(inks.wood, 0.8 + random() * 0.4),
				);
}

function balconies(house: House) {
	const { long, floors, count, cell, bayAt, random, has } = house;
	const edge = long / 2 - 0.12;
	if (!has.works && !has.turret && random() < 0.7)
		balcony(house, heightOf(1) + 0.08, -edge, edge, 0.8);
	if (floors > 4 && !has.turret && random() < 0.7)
		balcony(house, heightOf(floors - 1) + 0.05, -edge, edge, 0.65);
	else
		for (let i = 0; i < count; i++)
			if (random() < 0.36)
				balcony(
					house,
					heightOf(2) + 0.35,
					bayAt(i) - cell / 2 + 0.3,
					bayAt(i) + cell / 2 - 0.3,
					0.5,
				);
}

/** A lantern on an arm from the wall. */
function lantern(
	house: House,
	x: number,
	h: number,
	reach: number,
	size: number,
) {
	const { draft, side, at, out } = house;
	draft.box(
		at(x),
		out(reach / 2),
		h + 0.62 * (size / 0.3),
		[0.035, 0.035, reach],
		Kind.iron,
		inks.iron,
	);
	draft.round(
		at(x),
		out(reach),
		h,
		[size, size * 2, size],
		Kind.lantern,
		inks.amber,
	);
	draft.glow(
		side,
		at(x) - 0.28,
		at(x) + 0.28,
		h - 0.3,
		h + 0.75,
		inks.amber,
		1,
	);
}

/** Between every other two bays, and one higher up: there the wall is lit by them (./house-glsl.ts). */
function lanterns(house: House) {
	const { count, jointAt, has } = house;
	for (let i = 1; i < count; i += 2)
		lantern(house, jointAt(i), LANTERN_HIGH - 0.23, LANTERN_OUT, 0.3);
	const { joint, floor } = has.lantern;
	if (floor)
		lantern(house, jointAt(joint), heightOf(floor) + 1.9, LANTERN_OUT, 0.27);
}

/** Metres from a bay's middle that its opening and what frames it take of the wall; a shop's front takes it all. */
const openAs: Readonly<Record<BayKind, number>> = {
	[Bay.window]: 0.72,
	[Bay.shop]: Number.POSITIVE_INFINITY,
	[Bay.door]: 0.77,
	[Bay.shutter]: 1.17,
	[Bay.low]: 0.95,
	[Bay.entry]: 0.85,
	[Bay.passage]: 1.17,
};
/** Risers up the front, over the ledges and away under the eaves; one of them leaks. */
function pipes(house: House) {
	const { draft, at, out, long, tall, cell, bays, random } = house;
	const end = random() < 0.5 ? -1 : 1;
	const free = cell / 2 - openAs[bays.at(end < 0 ? 0 : -1)!];
	const many = 1 + Math.floor(random() * 3);
	for (let i = 0; i < many; i++) {
		const off = 0.18 + i * 0.2;
		const x = end * (long / 2 - off);
		const thick = 0.13 + random() * 0.05;
		const tint = i % 2 ? inks.brass : inks.copper;
		const top = tall - 0.8 - i * 0.4;
		// (Before a door or a window none goes down: it comes out of the wall over the ground floor.)
		const foot = off + thick / 2 < free ? 0 : 4.15;
		draft.round(
			at(x),
			out(0.2),
			foot,
			[thick, top - foot, thick],
			Kind.brass,
			tint,
		);
		for (let h = foot + 1.4 + i * 0.3; h < top; h += 2.9)
			draft.round(
				at(x),
				out(0.2),
				h,
				[thick * 1.5, 0.12, thick * 1.5],
				Kind.brass,
				scale(tint, 0.85),
			);
	}
	if (random() < 0.45)
		draft.vent(at(end * (long / 2 - 0.18)), out(0.45), 4.5 + random() * 3, 2.2);
}

/** An opening in the first floor, framed in stone, and in it what drives the house: two wheels, their axles and a rod between them. */
function works(house: House) {
	const { draft, at, out, long, count, jointAt, stone, random } = house;
	// (Over a joint of two bays: the lanterns hang at the others.)
	const over = jointAt(2 * Math.round(count / 4 + 0.01));
	const lean = (over || random() - 0.5) < 0 ? 1 : -1;
	const x = over + lean * 0.75;
	const foot = heightOf(1) + 0.1;
	const big = 2.3;
	const small = big * 0.62;
	const [w, high] = [4.1, 2.95];
	draft.box(at(x), out(0.06), foot, [w, high, 0.1], Kind.engine, inks.iron);
	for (const end of [-1, 1])
		draft.box(
			at(x + end * (w / 2 + 0.14)),
			out(0.16),
			foot,
			[0.32, high, 0.36],
			Kind.stone,
			scale(stone, 1.14),
		);
	for (const [h, thick] of [
		[foot - 0.24, 0.26],
		[foot + high - 0.02, 0.34],
	] as const)
		draft.box(
			at(x),
			out(0.2),
			h,
			[w + 0.8, thick, 0.44],
			Kind.stone,
			scale(stone, 1.2),
		);
	const wheels = [
		{ x: x - lean * 0.75, h: foot + 0.32, size: big, flag: 1, d: 0.2 },
		{
			x: x - lean * 0.75 + lean * big * 0.72,
			h: foot + 0.62 + big * 0.3,
			size: small,
			flag: -1,
			d: 0.2,
		},
	] as const;
	for (const wheel of wheels) {
		draft.box(
			at(wheel.x),
			out(wheel.d),
			wheel.h,
			[wheel.size, wheel.size, 0.09],
			Kind.gear,
			wheel.flag > 0 ? inks.brass : inks.copper,
			{ flag: wheel.flag },
		);
		// (Its axle, from the wall through its middle.)
		draft.box(
			at(wheel.x),
			out(0.2),
			wheel.h + wheel.size / 2 - 0.07,
			[0.14, 0.14, 0.34],
			Kind.brass,
			inks.iron,
		);
	}
	// One shaft along the wall drives them, the same for all the houses of a street: it goes on into
	// the next one at either end. An upright one brings its turning up to the great wheel.
	const [line, axis] = [foot + 0.2, out(0.47)];
	draft.round(
		at(0),
		axis,
		line,
		[long - 0.3, 0.09, 0.09],
		Kind.rod,
		inks.brass,
	);
	const up = at(wheels[0].x);
	draft.round(
		up,
		out(0.36),
		line,
		[0.08, wheels[0].h + big / 2 - line, 0.08],
		Kind.brass,
		inks.brass,
	);
	draft.round(
		up,
		out(0.36),
		line - 0.06,
		[0.3, 0.2, 0.3],
		Kind.brass,
		inks.cast,
	);
	// It turns in bearings that the wall holds, and leaves the house through a box at each end.
	for (let k = 0; k <= count; k++) {
		const end = k === 0 || k === count;
		const x = (k / count - 0.5) * (long - 0.36);
		draft.box(
			at(x),
			out(0.27),
			line - (end ? 0.14 : 0.05),
			end ? [0.36, 0.38, 0.56] : [0.12, 0.19, 0.56],
			Kind.brass,
			inks.cast,
		);
	}
}

function shopfronts(house: House) {
	const { draft, bend, at, out, wide, count, cell, bayAt, bays, random, has } =
		house;
	// Shops next to each other are one.
	for (let i = 0; i < count; i++) {
		if (bays[i] !== Bay.shop) continue;
		let to = i;
		while (bays[to + 1] === Bay.shop) to++;
		const x = (bayAt(i) + bayAt(to)) / 2;
		const span = (to - i + 1) * cell;
		draft.box(
			at(x),
			out(0.2),
			3.52,
			[wide(span - 0.2, out(0.2)), 0.5, 0.16],
			Kind.board,
			inks.brass,
			{ bend },
		);
		// (None where a lamp or a clock would stand through it.)
		if (
			!bend &&
			!has.works &&
			random() < 0.42 &&
			draft.free(at(x), out(0.8), span - 0.4, 1.6)
		)
			draft.shop(
				at(x),
				out(0.75),
				2.98,
				[span - 0.5, 0.72, 1.5],
				Kind.awning,
				random() < 0.5 ? [0.33, 0.2, 0.16] : [0.2, 0.27, 0.24],
			);
		i = to;
	}
}

/** Doors, tables before a shop, and along the wall bushes, flowers, barrels and chests: never before a door. */
function before(house: House) {
	const { draft, at, out, long, count, cell, bayAt, bays, random } = house;
	const paint = pick(doors, random);
	/** Whether something of that width stands before this house, and not before the next. */
	const fits = (x: number, wide: number) => Math.abs(x) + wide / 2 < long / 2;
	for (let i = 0; i < count; i++) {
		const bay = bays[i]!;
		const x = bayAt(i);
		if (bay === Bay.entry)
			// (Clear of the wall, which bends where the road does.)
			draft.prop("entrance", at(x), out(0.06), 0, { tint: paint });
		if (isDoor(bay)) {
			// (A bush on either side of it, now and then.)
			if (random() < 0.16)
				for (const end of [-1, 1])
					if (fits(x + end * 1.05, 0.72))
						stand(draft, "topiary", at(x + end * 1.05), out(0.45));
			continue;
		}
		if (bay === Bay.passage) continue;
		const roll = random();
		const off = (random() - 0.5) * Math.max(0, cell - 1.3);
		if (bay === Bay.shop && bays[i + 1] === Bay.shop && roll < 0.34)
			cafe(draft, at(x + cell / 2), out(0.95), random() - 0.5);
		else if (roll < 0.1) stand(draft, "topiary", at(x + off), out(0.46));
		else if (roll < 0.24)
			stand(draft, "trough", at(x), out(0.34), { loose: true });
		else if (roll < 0.35) {
			stand(draft, "barrel", at(x + off), out(0.4));
			if (random() < 0.5 && fits(x + off + 0.68, 0.62))
				stand(draft, "barrel", at(x + off + 0.68), out(0.46));
		} else if (roll < 0.43)
			stand(draft, "chest", at(x + off), out(0.4), { loose: true });
	}
}

/** A round tower that grows out of one of its corners, on a corbel. */
export function turret(house: House) {
	const { draft, at, out, long, tall, stone, random } = house;
	const x = (random() < 0.5 ? -1 : 1) * (long / 2 - 1.5);
	const foot = heightOf(1);
	const top = tall + 1.6 + random() * 2;
	const u = out(0.25);
	const pointed = random() < 0.45;
	draft.round(
		at(x),
		u,
		foot,
		[2.9, top - foot, 2.9],
		Kind.turret,
		scale(stone, 1.04),
	);
	draft.round(at(x), u, foot - 1.25, [2.9, 1.27, 2.9], Kind.corbel, stone);
	draft.round(
		at(x),
		u,
		top,
		[3.25, pointed ? 5 : 2.6, 3.25],
		pointed ? Kind.spire : Kind.dome,
		random() < 0.6 ? inks.verdigris : inks.slate,
	);
	if (!pointed)
		draft.round(at(x), u, top + 2.55, [0.3, 1.5, 0.3], Kind.spire, inks.brass);
}
