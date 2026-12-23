/** How the ground floors along a side are cut into shops, and what is within each of them. */
import { overWater } from "./across";
import {
	LAMPS,
	LINES,
	STEP,
	Shop,
	WALKS,
	across,
	inks,
	liesOpen,
	sectionOf,
	sections,
	wallAt,
	type District,
	type Road,
	type ShopKind,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { stallsBetween } from "./market";
import type { Span } from "./kerb";
import { randomOf, type Draft } from "./writer";

/** One house's plot along a stretch: between which `s`, and how far off its wall stands. */
export type Lot = {
	from: number;
	to: number;
	/** Of its wall, to the right of the road's middle. */
	u: number;
	/** Metres along the wall that one metre of `s` is. */
	stretch: number;
};
/** A stretch's side cut into plots. In a bend, none so wide that its chord leaves the arc. */
export function lotsOf(
	road: Road<string>,
	seg: Stretch<string>,
	side: Side,
): Lot[] {
	const u = side * across(sectionOf(road, seg), seg.open, side);
	const stretch = 1 - seg.bend * u;
	const long = (seg.to - seg.from) * stretch;
	const most = seg.bend
		? Math.min(12, Math.sqrt(8 * Math.abs(1 / seg.bend - u) * 0.25))
		: 12;
	const random = randomOf(road.seed, seg.from, side, 5);
	const count = seg.bend
		? Math.ceil(long / most)
		: Math.max(1, Math.round(long / 10.5));
	const parts = Array.from({ length: count }, () =>
		seg.bend ? 1 : 0.65 + random() * 0.7,
	);
	const all = parts.reduce((a, b) => a + b, 0);
	let at = seg.from;
	return parts.map((part, i) => {
		const from = at;
		at += (part / all) * (seg.to - seg.from);
		return { from, to: i === count - 1 ? seg.to : at, u, stretch };
	});
}

/** Share of the ground floors that are shops. */
const trading: Record<District, number> = {
	avenue: 0.8,
	backstreet: 0.5,
	market: 0.92,
	neon: 0.96,
	quay: 0.6,
	bridge: 0,
	arcade: 0.97,
	station: 0,
};
export type Bay = {
	col: number;
	cols: number;
	/**
	 * What it is: a shop, something shut (./ground.ts, ./shut.ts), a lane through the house (./lane.ts),
	 * or over the water a store on its wharf (./across.ts).
	 */
	as:
		| "shop"
		| "shutter"
		| "plant"
		| "alley"
		| "lane"
		| "ascent"
		| "depot"
		| "store";
	/** A stall stands before some of it. */
	stall: boolean;
};
/** Of the shut bays with room for it, the share that are something else than a shutter. */
const shut: Record<District, [Bay["as"], number][]> = {
	avenue: [
		["alley", 0.25],
		["plant", 0.35],
	],
	backstreet: [
		["ascent", 0.4],
		["alley", 0.15],
		["plant", 0.2],
	],
	market: [
		["alley", 0.4],
		["plant", 0.3],
	],
	neon: [
		["alley", 0.5],
		["ascent", 0.3],
	],
	quay: [
		["depot", 0.65],
		["alley", 0.1],
		["plant", 0.2],
	],
	bridge: [],
	arcade: [],
	station: [],
};
function shutAs(district: District, roll: number): Bay["as"] {
	let left = roll;
	for (const [as, share] of shut[district]) {
		if (left < share) return as;
		left -= share;
	}
	return "shutter";
}
/** Cells that a lane between two halves of a house takes, and how likely a house has one where it can. */
const LANE = 2;
const laned: Record<District, number> = {
	avenue: 0.4,
	backstreet: 0.65,
	market: 0.45,
	neon: 0.35,
	quay: 0.4,
	bridge: 0,
	arcade: 0,
	station: 0,
};
/** Cells across a house's front, and its ground floor's bays: shops, or shut ones. */
export function groundOf(road: Road, seg: Stretch, side: Side, lot: Lot) {
	const random = randomOf(road.seed, Math.round(lot.from * 16), side, 7);
	const wide = (lot.to - lot.from) * lot.stretch;
	const cols = Math.max(1, Math.floor(wide / 1.6));
	const cell = wide / cols;
	const stalls =
		seg.district === "market"
			? stallsBetween(road, lot.from - 4, lot.to + 4).filter(
					(o) => o.side === side,
				)
			: [];
	/** The `s` of a place that many cells along the front. */
	const sOf = (col: number) =>
		(lot.from + lot.to) / 2 + (col * cell - wide / 2) / lot.stretch;
	// Across a wide road or water nothing but shutters can be told apart.
	const near = !liesOpen(sections[seg.district], seg.open, side);
	/** Whether nothing that is put up by its place alone stands or ends from `from` to `to`. */
	const clear = (from: number, to: number) => {
		const none = (every: number, by: number) =>
			Math.floor((to + by) / every) < Math.ceil((from - by) / every);
		const { district, open } = seg;
		// Whether the houses stand further back or forward there: a deep one hides where they step.
		const steps = (at: number) => {
			const p = road.at(Math.max(0, at));
			const by =
				wallAt(p.district, p.open, side) - wallAt(district, open, side);
			return Math.abs(by) >= STEP;
		};
		return (
			// (A bend's houses begin at the stretch's ends, or a gate stands there.)
			from > seg.from + 4 &&
			to < seg.to - 4 &&
			![-45, -24, 24, 45].some((off) => steps((from + to) / 2 + off)) &&
			(side !== seg.open || none(LAMPS, 0.5)) &&
			(sections[district].far || district === "neon" || none(WALKS, 1.3)) &&
			(district !== "backstreet" || none(LINES, 0)) &&
			!stalls.some((o) => o.s + o.half > from && o.s - o.half < to)
		);
	};
	/** The first cell of the house's lane, at least two from either end. */
	const laneAt = () => {
		const places = cols - LANE - 3;
		if (seg.bend || !near || places < 1) return;
		const random = randomOf(road.seed, Math.round(lot.from * 16), side, 12);
		if (random() >= laned[seg.district]) return;
		const first = Math.floor(random() * places);
		for (let i = 0; i < places; i++) {
			const col = 2 + ((first + i) % places);
			if (clear(sOf(col), sOf(col + LANE))) return col;
		}
		return;
	};
	const lane = laneAt();
	const bays: Bay[] = [];
	for (let col = 0; col < cols;) {
		if (col === lane) {
			bays.push({ col, cols: LANE, as: "lane", stall: false });
			col += LANE;
		}
		const rest = (lane !== undefined && col < lane ? lane : cols) - col;
		let across = 3 + Math.floor(random() * 3);
		if (rest <= 5 && (rest < 6 || across >= rest)) across = rest;
		else if (rest - across < 3) across = rest - 3;
		// Metres of the bay that each stall hides.
		const hidden = stalls.map(
			(o) =>
				(Math.min(sOf(col + across), o.s + o.half) -
					Math.max(sOf(col), o.s - o.half)) *
				lot.stretch,
		);
		// No one comes by a shop over the water.
		const water = overWater(seg, side);
		const shop = across >= 3 && random() < trading[seg.district] && !water;
		const roll = random();
		const stall = hidden.some((m) => m > 0);
		let as: Bay["as"] = "shutter";
		// A stall that covers much of a front has it shut.
		if (shop && !hidden.some((m) => m > 1.6)) as = "shop";
		else if (water) as = across >= 3 && roll < 0.7 ? "store" : "shutter";
		else if (!shop && near && across >= 3 && !stall)
			as = shutAs(seg.district, roll);
		bays.push({ col, cols: across, as, stall });
		col += across;
	}
	return { cols, wide, cell, bays };
}

/** Keeps the mouths of the lanes free of whatever else is set down. */
export function mouths(
	draft: Draft,
	stretches: readonly Stretch[],
	{ from, to }: Span,
) {
	const { road } = draft;
	for (const seg of stretches)
		for (const side of [-1, 1] as Side[])
			for (const lot of lotsOf(road, seg, side)) {
				if (lot.to < from || lot.from > to) continue;
				const { bays, cell, cols } = groundOf(road, seg, side, lot);
				const lane = bays.find((bay) => bay.as === "lane");
				if (!lane) continue;
				const middle = (lane.col + lane.cols / 2 - cols / 2) * cell;
				draft.hold(
					(lot.from + lot.to) / 2 + middle,
					lot.u - side * 0.7,
					lane.cols * cell,
					1.4,
				);
			}
}

/** What the shops are, and how often. */
const shares: [ShopKind, number][] = [
	[Shop.eatery, 0.45],
	[Shop.workshop, 0.25],
	[Shop.clinic, 0.15],
	[Shop.lodging, 0.15],
];
/** The colour of each one's lamps: greyed, never a primary. */
export const shopTints: Record<ShopKind, Tint> = {
	[Shop.eatery]: inks.warm,
	[Shop.workshop]: inks.cold,
	[Shop.clinic]: [0.72, 0.79, 0.75],
	[Shop.lodging]: [0.82, 0.6, 0.66],
	[Shop.convenience]: [0.74, 0.8, 0.82],
	[Shop.boutique]: [0.85, 0.79, 0.69],
	[Shop.cafe]: [0.9, 0.68, 0.42],
	[Shop.drugstore]: [0.8, 0.84, 0.76],
};
/** Metres of front from which a shop may be a deep store, and the share of those that are. */
const STORE = 5.6;
const stored: Record<District, number> = {
	avenue: 0.7,
	backstreet: 0.35,
	market: 0.35,
	neon: 0.7,
	quay: 0.3,
	bridge: 0,
	arcade: 0.6,
	station: 1,
};
/** The deep stores, and how often. No one shows gowns in a back street or by the wharves. */
const stores: [ShopKind, number][] = [
	[Shop.convenience, 0.28],
	[Shop.boutique, 0.24],
	[Shop.cafe, 0.26],
	[Shop.drugstore, 0.22],
];
const plain: ReadonlySet<District> = new Set(["backstreet", "quay", "market"]);
function drawStore(roll: number, district: District, not: ShopKind[]) {
	const open = stores.filter(
		([kind]) =>
			!not.includes(kind) && !(kind === Shop.boutique && plain.has(district)),
	);
	let left = roll * open.reduce((sum, [, share]) => sum + share, 0);
	return (open.find(([, share]) => (left -= share) < 0) ?? open[0]!)[0];
}
/** Metres that the opening of a shop in `bay` is wide. */
export const shopWidth = (bay: Bay, cell: number) =>
	Math.min(8.9, bay.cols * cell - 0.5);
function drawKind(roll: number, not?: ShopKind): ShopKind {
	let total = 0;
	for (const [kind, share] of shares) if (kind !== not) total += share;
	let left = roll * total;
	for (const [kind, share] of shares) {
		if (kind === not) continue;
		left -= share;
		if (left < 0) return kind;
	}
	return Shop.eatery;
}
/**
 * The next shop along a side, given the two before it (`seen`, which it joins): never a third of
 * a kind in a row, and no deep store that one of the two is already.
 */
export function nextKind(
	seed: number,
	district: District,
	lot: Lot,
	side: Side,
	bay: Bay,
	cell: number,
	seen: ShopKind[],
) {
	const random = randomOf(seed, Math.round(lot.from * 16), side, bay.col, 8);
	let kind = drawKind(random());
	if (seen.length === 2 && seen[0] === kind && seen[1] === kind)
		kind = drawKind(random(), kind);
	const wide = randomOf(seed, Math.round(lot.from * 16), side, bay.col, 13);
	if (shopWidth(bay, cell) >= STORE && !bay.stall && wide() < stored[district])
		kind = drawStore(wide(), district, seen);
	seen.push(kind);
	if (seen.length > 2) seen.shift();
	return kind;
}
