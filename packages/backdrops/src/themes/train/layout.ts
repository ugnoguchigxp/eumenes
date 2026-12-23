import { createRandom } from "../../parts/backdrop-gl";
import type { District } from "../../parts/buildings/kinds";
import { layBlocks, type Lot } from "../../parts/buildings/town";
import { mix, reliefAt, type LineEvent, type Route } from "./route";

/**
 * The town along the line (../../parts/buildings/town.ts), laid out for the whole line in stretches of
 * `CELL` metres, a district to each: a building may stand across a chunk's edge, and the town has
 * no seam every chunk.
 */
export const CELL = 480;
/** Metres from the line to the furthest block. */
const BACK = 330;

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
	if (u < 0.38) return roll < 0.85 ? "suburb" : "works";
	if (u < 0.6) {
		if (station) return "shopping";
		return roll < 0.55
			? "dense"
			: roll < 0.75
				? "shopping"
				: roll < 0.88
					? "works"
					: "office";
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

function layCell(route: Route, cell: number): Lot[] {
	const from = cell * CELL;
	const random = createRandom(mix(route.seed + 101, cell));
	return layBlocks({
		from,
		to: from + CELL,
		district: districtOf(route, from, random),
		// Along the viaduct runs a street, wider now so the nearest walls breathe a little.
		front: [16, 25],
		back: BACK,
		urban: route.urbanity,
		random,
	});
}

/** The plots whose middle lies in [from, to), laid out once per cell and kept for a while. */
export function createLayout(route: Route) {
	const cells = new Map<number, Lot[]>();
	function cellLots(cell: number) {
		let lots = cells.get(cell);
		if (!lots) {
			lots = layCell(route, cell);
			cells.set(cell, lots);
			if (cells.size > 12) cells.delete(cells.keys().next().value!);
		}
		return lots;
	}
	return {
		lots(from: number, to: number) {
			const out: Lot[] = [];
			for (let cell = Math.floor(from / CELL); cell * CELL < to; cell++)
				for (const lot of cellLots(cell)) {
					const middle = (lot.x0 + lot.x1) / 2;
					if (middle >= from && middle < to) out.push(lot);
				}
			return out;
		},
		district(x: number) {
			return cellLots(Math.floor(x / CELL))[0]?.district ?? "country";
		},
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
