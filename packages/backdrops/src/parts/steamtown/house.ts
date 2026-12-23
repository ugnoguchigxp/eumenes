/** One stone house: its walls, ledges and roof, and what it has on the ground. The rest is in ./front.ts. */
import { across, sectionOf, type Side, type Tint } from "../megacity/kinds";
import type { Lot } from "../megacity/shops";
import { randomOf, scale } from "../megacity/writer";
import { heightOf, ruleFor, storeysWithin } from "./heights";
import { dress, isDoor, isWay, pick, turret, type House } from "./front";
import {
	BAYS,
	BAY_KINDS,
	Bay,
	FOOTING,
	Kind,
	PER_BAY,
	TIMBER,
	UPPER_LANTERN,
	cut,
	inks,
	type BayKind,
	type Town,
	type TownStretch,
} from "./kinds";

/** Metres to a bay, more or less. */
const BAY = 2.15;
/** Metres a house goes back from its front. */
const DEEP = 9;
/** Storeys of the warehouses over the canal where the great wheel stands behind them (./wheel.ts), and the most their roofs rise: it is to be seen. */
const LOW = 3;
const LOW_ROOF = 3.6;
/** What a town's kinds are built far off. */
const farKinds: ReadonlySet<number> = new Set([
	Kind.facade,
	Kind.far,
	Kind.viaduct,
	Kind.stone,
	Kind.gate,
	Kind.vane,
	Kind.gallery,
	Kind.wheel,
]);
const farRounds: ReadonlySet<number> = new Set([
	Kind.turret,
	Kind.dome,
	Kind.spire,
	Kind.glasshouse,
	Kind.holder,
]);
export const townSorts = {
	board: (kind: number) => cut.has(kind),
	far: (kind: number) => farKinds.has(kind),
	farRound: (kind: number) => farRounds.has(kind),
};

type Random = () => number;
export const stoneOf = (random: Random): Tint =>
	scale(pick(inks.stones, random), 0.88 + random() * 0.24);

/** What a house has on the ground, bay by bay from where the road comes from: one door at the least. `trading` is how likely it has shops. */
export function baysOf(
	count: number,
	random: Random,
	trading = 0.66,
): BayKind[] {
	const trades = random() < trading;
	const bays = Array.from({ length: count }, (): BayKind => {
		const roll = random();
		if (trades)
			return roll < 0.72 ? Bay.shop : roll < 0.86 ? Bay.door : Bay.low;
		return roll < 0.4
			? Bay.window
			: roll < 0.6
				? Bay.low
				: roll < 0.8
					? Bay.shutter
					: Bay.entry;
	});
	if (count > 2 && random() < 0.3)
		bays[Math.floor(random() * count)] = Bay.passage;
	if (!bays.some(isDoor))
		bays[bays[0] === Bay.passage ? 1 : 0] = trades ? Bay.door : Bay.entry;
	return bays;
}

/** Where things go on one house's front: `x` metres from its middle along the wall, `out` metres before it. */
function placed(seg: TownStretch, side: Side, lot: Lot) {
	const middle = (lot.from + lot.to) / 2;
	return {
		at: (x: number) => middle + x / lot.stretch,
		out: (metres: number) => lot.u - side * metres,
		/** As wide as something must be at `u` to span `width` of the wall. */
		wide: (width: number, u: number) =>
			(width * (1 - seg.bend * u)) / (1 - seg.bend * lot.u),
	};
}

/** What is put on a house keeps the house's level, that of the road at `middle`, where the road climbs along it. */
function levelled(draft: Town, middle: number): Town {
	const { road } = draft;
	const ground = road.at(middle).y;
	const lift = (s: number) => ground - road.at(s).y;
	return {
		...draft,
		box: (s, u, h, ...rest) => draft.box(s, u, h + lift(s), ...rest),
		round: (s, u, h, ...rest) => draft.round(s, u, h + lift(s), ...rest),
		shop: (s, u, h, ...rest) => draft.shop(s, u, h + lift(s), ...rest),
	};
}

export function house(street: Town, seg: TownStretch, side: Side, lot: Lot) {
	const { road, coarse } = street;
	const random = randomOf(road.seed, Math.round(lot.from * 16), side, 206);
	const { bend } = seg;
	const { u } = lot;
	const long = (lot.to - lot.from) * lot.stretch;
	const middle = (lot.from + lot.to) / 2;
	const draft = levelled(street, middle);
	const { at, out, wide } = placed(seg, side, lot);
	const section = sectionOf(road, seg);
	/** Over the water: there no one keeps a shop. */
	const over = section.beyond === "canal" && side === seg.open;
	const timber = seg.district === "ruelle" && random() < 0.7;
	const rule = ruleFor(
		across(section, seg.open, 1) + across(section, seg.open, -1),
	);
	const low = over && !!seg.rare;
	const usual = storeysWithin(rule.wall) - (random() < 0.35 ? 1 : 0);
	const floors = low ? LOW : usual;
	const tall = heightOf(floors);
	// (In a bend the backs of the houses must not cross.)
	const deep =
		bend * side > 0
			? Math.min(DEEP, 1 / Math.abs(bend) - Math.abs(u) - 1)
			: DEEP;
	const stone = stoneOf(random);
	const count = Math.min(BAYS, Math.max(2, Math.floor(long / BAY + 0.5)));
	const cell = long / count;
	const bayAt = (i: number) => (i + 0.5) * cell - long / 2;
	const jointAt = (i: number) => side * (long / 2 - i * cell);
	const bays = baysOf(count, random, over ? 0 : undefined);
	// Where something stands already there is no way in.
	bays.forEach((bay, i) => {
		if (!isWay(bay)) return;
		if (!street.claim(at(bayAt(i)), out(0.35), 1.2, 0.6)) bays[i] = Bay.window;
	});
	// The shader counts them from the left as one faces the house.
	const code = (side < 0 ? bays : [...bays].reverse()).reduceRight<number>(
		(sum, bay) => sum * BAY_KINDS + bay,
		0,
	);
	const has = {
		// (Not where there is a rare sight: that is enough to wonder at.)
		works: !bend && count > 3 && random() < 0.24 && !seg.rare,
		turret: !bend && !timber && random() < 0.4 && !low,
		pipes: random() < 0.75,
		lantern:
			random() < 0.8
				? {
						joint: 1 + Math.floor(random() * (count - 1)),
						floor: 1 + Math.floor(random() * (floors - 1)),
					}
				: { joint: 0, floor: 0 },
	};
	const back = u + (side * deep) / 2;
	draft.box(
		middle,
		back,
		-FOOTING,
		[wide(long, back) + 0.02, tall + FOOTING, deep],
		Kind.facade,
		stone,
		{
			bend,
			flag:
				floors +
				count * PER_BAY +
				(timber ? TIMBER : 0) +
				(has.lantern.joint + 8 * has.lantern.floor) * UPPER_LANTERN,
			sign: code,
		},
	);
	const ledge = (h: number, high: number, reach: number, by: number) =>
		draft.shop(
			middle,
			out(reach / 2 - 0.02),
			h,
			[wide(long, out(reach / 2)) + 0.03, high, reach],
			Kind.cornice,
			scale(stone, by),
			{ bend },
		);
	ledge(heightOf(1) - 0.32, 0.36, 0.42, 1.12);
	ledge(tall - 0.62, 0.66, 0.75, 1.15);
	draft.shop(
		middle,
		back + side * 0.15,
		tall,
		[
			wide(long, back) + 0.02,
			Math.min(rule.arc, low ? LOW_ROOF : 6) * (0.85 + random() * 0.15),
			deep,
		],
		Kind.roof,
		random() < 0.35 ? inks.verdigris : inks.slate,
		{ bend },
	);
	const whole: House = {
		draft,
		side,
		lot,
		bend,
		at,
		out,
		wide,
		long,
		tall,
		cell,
		floors,
		count,
		bayAt,
		jointAt,
		bays,
		stone,
		random,
		has,
	};
	if (has.turret && !has.works) turret(whole);
	if (!coarse) dress(whole);
}
