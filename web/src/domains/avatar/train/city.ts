import { createRandom } from "../backdrop-gl";
import { building, mast, type Plan } from "./buildings";
import { coast } from "./coast";
import { createLayout, within, type Layout, type Lot } from "./layout";
import { createLand, WATER, type Land } from "./land";
import { bridge, tunnel } from "./line";
import { station } from "./station";
import {
	DECK,
	Kind,
	Tree,
	between,
	createWriter,
	tree,
	type Chunk,
	type Writer,
} from "./parts";
import { CHUNK, landscapeAt, mix, type LineEvent, type Route } from "./route";
import { CARDS, trees } from "./trees";

export {
	DECK,
	EYE,
	Kind,
	STRIDE,
	Wall,
	shapes,
	walledKinds,
	type Chunk,
	type Shape,
} from "./parts";

const layouts = new WeakMap<Route, Layout>();
function layoutOf(route: Route) {
	let layout = layouts.get(route);
	if (!layout) {
		layout = createLayout(route);
		layouts.set(route, layout);
	}
	return layout;
}
const lands = new WeakMap<Route, Land>();
/** The land the route crosses, made once per route. */
export function landOf(route: Route) {
	let land = lands.get(route);
	if (!land) {
		land = createLand(route);
		lands.set(route, land);
	}
	return land;
}

/**
 * Whether a lot can be built on: level ground above the water. Among fields only a village's
 * lots are, so no house stands in a paddy.
 */
function buildable(land: Land, lot: Lot) {
	const x = (lot.x0 + lot.x1) / 2;
	const z = (lot.front + lot.back) / 2;
	const column = land.column(x);
	const corners = [lot.front, lot.back, z].map((at) =>
		land.height(x, at, column),
	);
	if (corners.some((h) => h < WATER + 0.3 || Math.abs(h) > 0.8)) return false;
	if (lot.district !== "country") return true;
	const cover = land.cover(x, z, corners[2]!, column);
	return cover.farm < 0.25 || cover.village > 0.4;
}
/** How much a lot lies in a hamlet or a farmstead's yard among the fields (none in the woods). */
function settledAt(land: Land, lot: Lot) {
	const x = (lot.x0 + lot.x1) / 2;
	const z = (lot.front + lot.back) / 2;
	return land.cover(x, z, land.height(x, z)).village;
}

/** Gaps either side of a building and how far it stands back from its street, by district. */
const spacing: Record<
	Lot["district"],
	{ gap: [number, number]; setback: [number, number] }
> = {
	office: { gap: [0.6, 3], setback: [0, 3] },
	shopping: { gap: [0.1, 0.5], setback: [0, 0.3] },
	dense: { gap: [0.4, 1.2], setback: [0.5, 2] },
	redevelop: { gap: [0, 0], setback: [0, 0] },
	suburb: { gap: [1.5, 4], setback: [2, 4] },
	works: { gap: [3, 8], setback: [3, 8] },
	country: { gap: [3, 6], setback: [3, 6] },
};

/**
 * How tall a plot's building may be: by district, taller where the town is denser, and the
 * further back the taller, so the skyline rises behind the near streets.
 */
function floorsFor(lot: Lot, random: () => number) {
	const floors = floorsBy(lot, random);
	// Along the line most buildings are low, so the eye sees over them; now and then a tall one
	// stands right there and fills the window.
	return lot.band === 0 && random() > 0.2
		? Math.max(3, Math.round(floors * 0.6))
		: floors;
}
function floorsBy(lot: Lot, random: () => number) {
	const dense = 0.6 + 0.6 * lot.u;
	const back = Math.min(1, -lot.front / 250);
	switch (lot.district) {
		case "office":
			if (random() < 0.62 - back * 0.25)
				return Math.round(between([4, 9], random) * (0.85 + 0.2 * lot.u));
			return Math.round(
				(between([7, 15], random) + back * between([0, 14], random)) * dense,
			);
		case "shopping":
			return Math.round(between([3, 7], random) * (0.85 + 0.2 * lot.u));
		case "dense":
			return Math.round(
				between([4, 9], random) + back * between([0, 6], random),
			);
		case "suburb":
			return Math.round(between([3, 6], random));
		default:
			return 3;
	}
}

/** Where the town makes way: rivers and their banks, and the hill round a tunnel near the line. */
function cleared(events: LineEvent[], lot: Lot) {
	return (
		within(events, "river", lot.x0, 14, lot.x1) ||
		(lot.front > -110 && within(events, "tunnel", lot.x0, 50, lot.x1))
	);
}

function plot(
	out: Writer,
	lot: Lot,
	from: number,
	events: LineEvent[],
	land: Land,
) {
	if (cleared(events, lot) || !buildable(land, lot)) return;
	const random = createRandom(lot.seed);
	// Open land between towns: fewer plots built on as the land empties.
	if (lot.u < 0.12 && lot.district !== "country") return;
	// Out in the country most plots are empty, but in a hamlet or a farmstead's yard a farm stands.
	const settled = lot.district === "country" ? settledAt(land, lot) : 0;
	if (lot.district === "country" && random() > (settled > 0.4 ? 0.85 : 0.2)) {
		if (random() < 0.3)
			tree(
				out,
				(lot.x0 + lot.x1) / 2 - from,
				(lot.front + lot.back) / 2,
				random,
				1.2,
			);
		return;
	}
	let front = lot.front;
	// Room for the platform beside a station.
	if (lot.band === 0 && within(events, "station", lot.x0, 30, lot.x1))
		front = Math.min(front, -13);
	const { gap, setback } = spacing[lot.district];
	const left = between(gap, random) / 2;
	const right = between(gap, random) / 2;
	const back = between(setback, random);
	const w = lot.x1 - lot.x0 - left - right;
	const depth = front - lot.back - back;
	if (w < 3 || depth < 4) return;
	// A plot on the line's side stands back from the street in front; one behind, from its back street.
	const d = Math.min(
		depth,
		lot.district === "dense" || lot.district === "suburb" ? 14 : depth,
	);
	const z = lot.rear ? lot.back + back + d / 2 : front - back - d / 2;
	const plan: Plan = {
		x: lot.x0 + left + w / 2 - from,
		z,
		w,
		d,
		floors: floorsFor(lot, random),
		style: lot.style,
		district: lot.district,
		shop:
			!lot.rear &&
			(lot.district === "shopping" ||
				(lot.district !== "suburb" &&
					lot.district !== "country" &&
					lot.band === 0 &&
					random() < 0.4)),
		near: lot.front > -60,
		rear: lot.rear,
	};
	building(out, plan, random);
}

/** Trees along the strip between the viaduct and the first street of town, their crowns at the window. */
function lineTrees(
	out: Writer,
	lots: Lot[],
	from: number,
	random: () => number,
	events: LineEvent[],
	land: Land,
) {
	for (let x = 4; x < CHUNK; x += 8 + random() * 4) {
		const at = from + x;
		const lot = lots.find((l) => l.band === 0 && l.x0 <= at && l.x1 > at);
		if (!lot || lot.front > -10.5) continue;
		// Not over a river, nor anywhere the ground is under water.
		if (within(events, "river", at, 6) || land.height(at, -9) < WATER + 0.4)
			continue;
		const share = {
			office: 0.5,
			redevelop: 0.7,
			suburb: 0.5,
			dense: 0.2,
			shopping: 0.1,
			works: 0.3,
			country: 0.2,
		}[lot.district];
		if (random() < share) {
			const speciesPick = lot.seed % 10;
			const species =
				speciesPick < 4
					? Tree.ginkgo
					: speciesPick < 6
						? Tree.cherry
						: Tree.broad;
			tree(out, x, -9 + (random() - 0.5), random, 1.05, 0, species);
		}
	}
}

/** Clips [from, to) to the open intervals outside the given events. */
function openSpans(
	from: number,
	to: number,
	events: LineEvent[],
	kinds: LineEvent["kind"][],
): [number, number][] {
	const blocked = events
		.filter((e) => kinds.includes(e.kind) && e.end > from && e.start < to)
		.map((e) => [Math.max(from, e.start), Math.min(to, e.end)] as const)
		.sort((a, b) => a[0] - b[0]);
	const spans: [number, number][] = [];
	let cur = from;
	for (const [s, e] of blocked) {
		if (s > cur + 0.5) spans.push([cur, s]);
		cur = Math.max(cur, e);
	}
	if (to > cur + 0.5) spans.push([cur, to]);
	return spans;
}

/** Foreground viaduct parapet, catenary poles with brackets/insulators, and overhead wires. */
function lineFurniture(
	out: Writer,
	events: LineEvent[],
	from: number,
	to: number,
) {
	// Low concrete parapet + handrail along open viaduct sections (well below seated eye height).
	for (const [a, b] of openSpans(from, to, events, [
		"tunnel",
		"river",
		"station",
	])) {
		const mid = (a + b) / 2 - from;
		const len = b - a;
		out.put(
			"box",
			[mid, DECK, -3.75, 0],
			[len, 0.85, 0.26, Kind.plain],
			[0.56, 0.56, 0.54],
		);
		out.put(
			"box",
			[mid, DECK + 0.86, -3.75, 0],
			[len, 0.08, 0.14, Kind.plain],
			[0.42, 0.44, 0.46],
		);
	}
	// Contact wire and messenger wire across non-tunnel, non-station spans.
	for (const [a, b] of openSpans(from, to, events, ["tunnel", "station"])) {
		const mid = (a + b) / 2 - from;
		const len = b - a;
		out.put(
			"box",
			[mid, DECK + 5.05, -3.1, 0],
			[len, 0.045, 0.045, Kind.plain],
			[0.24, 0.25, 0.27],
		);
		out.put(
			"box",
			[mid, DECK + 5.65, -3.1, 0],
			[len, 0.04, 0.04, Kind.plain],
			[0.28, 0.29, 0.31],
		);
	}
	// Catenary mast, upper bracket arm, lower steady arm, and ceramic insulator every 50 metres.
	for (let x = Math.ceil(from / 50) * 50; x < to; x += 50)
		if (
			!within(events, "tunnel", x, 2) &&
			!within(events, "river", x, 2) &&
			!within(events, "station", x, 2)
		) {
			const px = x - from;
			out.put(
				"box",
				[px, DECK, -4.6, 0],
				[0.24, 7, 0.24, Kind.plain],
				[0.45, 0.46, 0.48],
			);
			out.put(
				"box",
				[px, DECK + 5.62, -3.85, 0],
				[0.12, 0.12, 1.55, Kind.plain],
				[0.42, 0.44, 0.47],
			);
			out.put(
				"box",
				[px, DECK + 5.05, -3.85, 0],
				[0.08, 0.08, 1.45, Kind.plain],
				[0.44, 0.46, 0.48],
			);
			out.put(
				"box",
				[px, DECK + 5.56, -4.25, 0],
				[0.18, 0.18, 0.22, Kind.plain],
				[0.78, 0.78, 0.75],
			);
		}
}

/** The scenery of chunk `index`: the same route and index always give the same town. */
export function buildChunk(route: Route, index: number): Chunk {
	const from = index * CHUNK;
	const to = from + CHUNK;
	const random = createRandom(mix(route.seed, index + 1000003));
	const out = createWriter();
	const events = route.between(from - 200, to + 200);
	const layout = layoutOf(route);
	const lots = layout.lots(from, to);
	const land = landOf(route);
	for (const lot of lots) plot(out, lot, from, events, land);
	lineTrees(out, layout.lots(from - 60, to + 60), from, random, events, land);
	// Woods near the line, built whole; further back they are cards on the ground (see ground.ts).
	for (const planted of trees(land, from, to, 0, CARDS)) {
		// Near the window the trees are kept lower, so they pass under the view instead of filling it.
		const low = Math.min(1, 0.45 + -planted.z / 140);
		tree(
			out,
			planted.x - from,
			planted.z,
			createRandom(planted.seed),
			(planted.tall * low) / 7,
			planted.y - 0.2,
			planted.species,
		);
	}
	coast(out, land, from, to, random);
	// Now and then a radio tower stands over the far town.
	const middle = from + CHUNK / 2;
	if (
		route.urbanity(middle) > 0.45 &&
		random() < 0.05 &&
		!within(events, "river", middle, 14) &&
		Math.abs(land.height(middle, -310)) < 0.8
	)
		mast(out, CHUNK / 2, -300 - random() * 40, random);

	// The line itself: parapet, poles with arms and wires, and whatever the train is passing.
	lineFurniture(out, events, from, to);
	for (const event of route.between(from - 80, to + 80)) {
		if (event.kind === "tunnel") tunnel(out, event, from, to);
		else if (event.kind === "river") bridge(out, event, from, to);
		else
			station(
				out,
				event,
				from,
				to,
				landscapeAt(
					route.seed,
					(event.start + event.end) / 2,
					route.landscape,
				).kind,
			);
	}
	return {
		index,
		box: Float32Array.from(out.values.box),
		prism: Float32Array.from(out.values.prism),
		cylinder: Float32Array.from(out.values.cylinder),
		blob: Float32Array.from(out.values.blob),
		trees: Float32Array.from(out.trees),
	};
}
