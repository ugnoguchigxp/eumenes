import { createRandom } from "../../parts/backdrop-gl";
import type { District } from "../../parts/buildings/kinds";
import type { Plan } from "../../parts/buildings/plan";
import { layPlant, trades, type Unit } from "../../parts/buildings/plant";
import { planTown } from "../../parts/buildings/plans";
import { layBlocks, type Lot } from "../../parts/buildings/town";
import { EYE, RISE } from "./parts";
import { mix, reliefAt, type LineEvent, type Route } from "./route";

/**
 * The town along the line (../../parts/buildings/town.ts), laid out for the whole line in stretches of
 * `CELL` metres, a district to each: a building may stand across a chunk's edge, and the town has
 * no seam every chunk.
 */
export const CELL = 480;
/** Metres from the line to the furthest block. */
const BACK = 330;
/** Nearer than this, buildings get their small things in geometry. */
const NEAR = 60;

/** A plot and what is built on it, if it has room for anything. */
export type Site = Lot & { plan: Plan | null };

function districtOf(
	route: Route,
	from: number,
	random: () => number,
): District {
	const u = route.urbanity(from + CELL / 2);
	const station = route
		.between(from, from + CELL)
		.some((event) => event.kind === "station");
	const roll = random();
	if (u < 0.18) return "country";
	if (u < 0.38) return "suburb";
	if (u < 0.6) {
		if (station) return "shopping";
		return roll < 0.62 ? "dense" : roll < 0.86 ? "shopping" : "office";
	}
	if (station) return roll < 0.65 ? "shopping" : "office";
	const flatCore =
		reliefAt(route.seed, from + CELL / 2, route.landscape) < 0.22 &&
		route.urbanity(from) >= 0.55 &&
		route.urbanity(from + CELL) >= 0.55;
	if (roll < 0.28) return "office";
	if (roll < 0.6) return "dense";
	if (roll < 0.92) return "shopping";
	return flatCore ? "redevelop" : "dense";
}

function layCell(route: Route, cell: number): Site[] {
	const from = cell * CELL;
	const random = createRandom(mix(route.seed + 101, cell));
	const events = route.between(from - 50, from + CELL + 50);
	const lots = layBlocks({
		from,
		to: from + CELL,
		district: districtOf(route, from, random),
		// Along the viaduct runs a street, wider now so the nearest walls breathe a little.
		front: [16, 25],
		back: BACK,
		urban: route.urbanity,
		random,
	});
	const plans = planTown(lots, {
		near: (lot) => lot.front > -NEAR,
		// Room for the platform beside a station.
		front: (lot) =>
			lot.band === 0 && within(events, "station", lot.x0, 30, lot.x1)
				? Math.min(lot.front, -13)
				: lot.front,
		sight: { eye: EYE, rise: RISE },
	});
	return lots.map((lot, i) => ({ ...lot, plan: plans[i]! }));
}

/** What a cell of factories works at: one trade after another along the line. */
export const tradeOf = (route: Route, cell: number) => {
	const turn = (cell + mix(route.seed + 102, 0)) % trades.length;
	return trades[(turn + trades.length) % trades.length]!;
};

type Laid = { lots: Site[]; units: Unit[] };
/** The plots, and the factories' plant, whose middle lies in [from, to), laid out once per cell and kept for a while. */
export function createLayout(route: Route) {
	const cells = new Map<number, Laid>();
	function laid(cell: number) {
		let found = cells.get(cell);
		if (!found) {
			const from = cell * CELL;
			// A cell is all factories or none, whatever stops in it.
			found =
				route.works(from + CELL / 2) > 0.5
					? {
							lots: [],
							units: layPlant({
								from,
								to: from + CELL,
								trade: tradeOf(route, cell),
								random: createRandom(mix(route.seed + 103, cell)),
							}),
						}
					: { lots: layCell(route, cell), units: [] };
			cells.set(cell, found);
			if (cells.size > 12) cells.delete(cells.keys().next().value!);
		}
		return found;
	}
	function within<Key extends keyof Laid>(
		key: Key,
		from: number,
		to: number,
		middle: (one: Laid[Key][number]) => number,
	) {
		const out: Laid[Key][number][] = [];
		for (let cell = Math.floor(from / CELL); cell * CELL < to; cell++)
			for (const one of laid(cell)[key]) {
				const at = middle(one);
				if (at >= from && at < to) out.push(one);
			}
		return out;
	}
	return {
		lots: (from: number, to: number) =>
			within("lots", from, to, ({ x0, x1 }) => (x0 + x1) / 2),
		units: (from: number, to: number) =>
			within("units", from, to, ({ x }) => x),
	};
}
export type Layout = ReturnType<typeof createLayout>;

/** Whether [a, b] reaches an event of this kind, with some room either side. */
export function within(
	events: LineEvent[],
	kind: LineEvent["kind"],
	a: number,
	room: number,
	b = a,
) {
	return events.some(
		(e) => e.kind === kind && b > e.start - room && a < e.end + room,
	);
}
