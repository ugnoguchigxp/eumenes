/** How the ground floors along a side are cut into shops, and what is within each of them. */
import {
	Shop,
	inks,
	wallAt,
	type District,
	type Road,
	type ShopKind,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { stallsBetween } from "./market";
import { randomOf } from "./writer";

/** One house's plot along a stretch: between which `s`, and how far off its wall stands. */
export type Lot = {
	from: number;
	to: number;
	/** Of its wall, to the right of the road's middle. */
	u: number;
	/** Metres of `s` that one metre along the wall is. */
	stretch: number;
};
/** A stretch's side cut into plots. In a bend, none so wide that its chord leaves the arc. */
export function lotsOf(road: Road, seg: Stretch, side: Side): Lot[] {
	const u = side * wallAt(seg.district, seg.open, side);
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
const open: Record<District, number> = {
	avenue: 0.8,
	backstreet: 0.5,
	market: 0.92,
	quay: 0.6,
};
export type Bay = {
	col: number;
	cols: number;
	/** What it is: a shop, or for one that is shut, a shutter, a machine room or an alley's mouth. */
	as: "shop" | "shutter" | "plant" | "alley";
	/** A stall stands before some of it. */
	stall: boolean;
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
	const bays: Bay[] = [];
	for (let col = 0; col < cols;) {
		const rest = cols - col;
		let across = 3 + Math.floor(random() * 3);
		if (rest <= 5 && (rest < 6 || across >= rest)) across = rest;
		else if (rest - across < 3) across = rest - 3;
		// Metres of the bay that each stall hides.
		const hidden = stalls.map(
			(o) =>
				(Math.min(sOf(col + across), o.s + o.half / lot.stretch) -
					Math.max(sOf(col), o.s - o.half / lot.stretch)) *
				lot.stretch,
		);
		const shop = across >= 3 && random() < open[seg.district];
		const roll = random();
		const stall = hidden.some((m) => m > 0);
		let as: Bay["as"] = "shutter";
		// A stall that covers much of a front has it shut.
		if (shop && !hidden.some((m) => m > 1.6)) as = "shop";
		// Only a market's street is broken up by alleys and machine rooms.
		else if (!shop && seg.district === "market" && across >= 3 && !stall)
			as = roll < 0.4 ? "alley" : roll < 0.7 ? "shutter" : "plant";
		bays.push({ col, cols: across, as, stall });
		col += across;
	}
	return { cols, wide, cell, bays };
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
	[Shop.clinic]: [0.6, 0.77, 0.76],
	[Shop.lodging]: [0.82, 0.6, 0.66],
};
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
 * a kind in a row.
 */
export function nextKind(
	seed: number,
	lot: Lot,
	side: Side,
	col: number,
	seen: ShopKind[],
) {
	const random = randomOf(seed, Math.round(lot.from * 16), side, col, 8);
	let kind = drawKind(random());
	if (seen.length === 2 && seen[0] === kind && seen[1] === kind)
		kind = drawKind(random(), kind);
	seen.push(kind);
	if (seen.length > 2) seen.shift();
	return kind;
}
